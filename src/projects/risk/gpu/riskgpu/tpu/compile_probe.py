"""Compiles the PPO trainer's rollout without playing it, and reports what the compile cost.

    python -m riskgpu.tpu.compile_probe --seats all [--limit-gib 48] [--chips N] <tpu/ppo.py's recipe>

run from `src/projects/risk/gpu/`. The rollout is `jaxengine/loop.py`'s `run` as `tpu/ppo.py` calls it
(`--horizon` ticks, recording), with the controllers `--seats` names: the learner alone (`learner`),
with the snapshot slots (`nets`), with greedy and GD's personas (`bots`), or with both (`all`, the
trainer's league). The weights are a fresh net's of the recipe's shape, since a compile reads shapes
only. Printed, and written to `--out`: the lowered program's size, the seconds to lower and to
compile, and the process's peak resident memory. A compile that passes `--limit-gib` is stopped
there and reported as such, so one variant's blowup can't take the host with it.
"""

import argparse
import json
import os
import sys
import threading
import time

import jax
import jax.numpy as jnp
import numpy as np

from ..board import Board
from ..data import best_tables_prefix
from ..jaxengine import blitz
from ..selfplay.net import Net as TorchNet
from ..selfplay.ppo import resolve_recipe
from ..tables import BlitzTables
from .convert import from_torch
from .ppo import Run
from .ppo import parser as ppo_parser

SEATS = ("learner", "nets", "bots", "all")
GIB = 2 ** 30


def resident(field: str) -> float:
    """This process's `VmRSS` (now) or `VmHWM` (its peak), in GiB; on Windows, which has no `/proc`,
    psutil's resident set and peak working set."""
    if os.path.exists("/proc/self/status"):
        with open("/proc/self/status") as f:
            return next(int(line.split()[1]) * 1024 for line in f if line.startswith(field + ":")) / GIB
    import psutil
    info = psutil.Process().memory_info()
    return (info.peak_wset if field == "VmHWM" else info.rss) / GIB


def guard(limit: float, report: dict) -> None:
    """Ends the process once its memory passes `limit`, saying how far the compile had got."""
    while True:
        now = resident("VmRSS")
        if now > limit:
            print(json.dumps({**report, "exceeded_gib": limit, "rss_gib": round(now, 1),
                              "at_s": round(time.time() - report["started"])}), flush=True)
            os._exit(3)
        time.sleep(1)  # the sampling interval is the guard's resolution, not a wait on anything


def parser() -> argparse.ArgumentParser:
    p = ppo_parser()
    p.description = __doc__.split("\n\n")[0]
    for action in p._actions:
        if action.dest == "name":
            action.required, action.default = False, "probe"
    p.add_argument("--seats", required=True, choices=SEATS)
    p.add_argument("--limit-gib", type=float, default=48.0, help="stop the compile once the process holds this much")
    p.add_argument("--out", default="")
    return p


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    resolve_recipe(args, None)
    devices = jax.devices()
    if args.require:
        assert devices[0].platform == args.require, f"--require {args.require}, but JAX found {devices[0].platform}"
    devices = devices[:args.chips or None]
    report = {"seats": args.seats, "device": devices[0].device_kind, "chips": len(devices),
              "batch_per_chip": args.batch // len(devices), "horizon": args.horizon, "started": time.time()}
    threading.Thread(target=guard, args=(args.limit_gib, report), daemon=True).start()

    if args.seats in ("learner", "nets"):
        args.gd_share = 0.0
    greedy = args.seats in ("bots", "all")
    active = args.snapshots if args.seats in ("nets", "all") else 0
    board = Board.load("cpu")
    prefix = args.tables or best_tables_prefix()
    ttables = BlitzTables.load(prefix, "cpu")
    ttables.scaled_oversize = True
    jtables = blitz.Tables.of(blitz.cached_thresholds(prefix, ttables))
    config = {"width": args.width, "layers": args.layers, "heads": args.heads, "ff_mult": 4, "actions": "buckets",
              "clock": args.obs_turn, "graph": False}
    run = Run(args, board, devices, ttables, jtables, config)
    net = TorchNet(**config, edges=board.edges, adjacency=board.adjacency)
    params = jax.device_put({k: jnp.asarray(v) for k, v in from_torch(net.state_dict()).items()}, run.every)
    run.slot_params = [params] * args.snapshots
    run.build(greedy, active)
    seated = [s.kind for s in run.seats]
    run.kind_probs = np.isin(np.arange(run.kinds_count), seated).astype(np.float64)
    report["controllers"] = [run.kind_names[k] for k in seated]
    g, _ = run.start(args.seed, "probe")
    print(json.dumps({k: v for k, v in report.items() if k != "started"}), flush=True)

    t0 = time.time()
    lowered = run.loop.run.lower(run.params(params), g, run.jtables, args.horizon, True)
    report.update(lower_s=round(time.time() - t0, 1), program_chars=len(lowered.as_text()),
                  rss_after_lower_gib=round(resident("VmRSS"), 1), stage="compiling")
    print(json.dumps({k: v for k, v in report.items() if k != "started"}), flush=True)
    t0 = time.time()
    lowered.compile()
    report.update(compile_s=round(time.time() - t0, 1), peak_gib=round(resident("VmHWM"), 1), stage="compiled")
    del report["started"]
    text = json.dumps(report)
    print(text, flush=True)
    if args.out:
        with open(args.out, "w") as f:
            f.write(text + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
