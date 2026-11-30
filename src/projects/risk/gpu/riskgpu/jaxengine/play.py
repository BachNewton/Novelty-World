"""Readings and rates on the JAX engine's play loop (`loop.py`), over every device of the session.

    python -m riskgpu.jaxengine.play pair --ckpt A.pt --anchor B.pt [--games 1024] [--argmax] [--cap 0.6]
    python -m riskgpu.jaxengine.play mirror --ckpt A.pt [--games 1024]
    python -m riskgpu.jaxengine.play bench [--ckpt A.pt [--anchor B.pt]] [--batch 8192 32768] [--ticks 64]

run from `src/projects/risk/gpu/`. `pair` is the panel's head-to-head reading (`selfplay/panel.py`,
`ppo.PairEval`): the network alone among four copies of the anchor on half the fixed 5-player deals,
the lone seat rotated, the reverse on the rest, the anchor always sampling; its win share of the
decisive games against par, with a 95% Wilson interval. Each network runs only on its own seats'
rows, up to `--cap` of each device's games a tick (`none`: every row, in place). `mirror` is the
stall's health reading: five copies of the network each playing its most likely move, and the share
of games that reach the cap of 600 player-turns. The deals are the PyTorch panel's own (the same
seeds on the same stream), the moves the networks' own draws.

`bench` counts decisions a second over the whole session and per device: the engine alone with
uniformly random legal moves, the network in every seat, or with `--anchor` the pair reading's
seating with each network on its own rows. Its batch is the session's, split over the devices.
`--chips N` plays on the first N devices only.
"""

import argparse
import json
import sys
import time

import jax
import jax.numpy as jnp
import numpy as np

from ..board import MAX_SEATS, Board
from ..selfplay.obs import GLOBAL
from ..selfplay.panel import reading, wilson
from ..tpu.convert import load
from .lockstep import load_tables
from .loop import Loop, Net, Uniform

PAIR_CAP = 0.6


def net_of(path: str, greedy: bool, cap: float | None = None, weigh_ends: bool = False) -> tuple[Net, dict]:
    params = load(path)
    return (Net(clock=params["glob_in.weight"].shape[1] > GLOBAL, greedy=greedy, cap=cap, weigh_ends=weigh_ends),
            {k: jnp.asarray(v) for k, v in params.items()})


def pair_seats(games: int, players: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """`(game [games], mine [games, players], controller [games, 6])` by row: the network (0) alone
    among the anchor's (1) seats in the first half of the games, the lone seat rotated, and the
    reverse in the rest. The two halves alternate row by row, so every device holds both mixtures
    and each network's share of a device's rows is the same everywhere."""
    assert games % 2 == 0, f"a pair reading's {games} games split into two mixtures"
    half = games // 2
    game = np.arange(games).reshape(2, half).T.reshape(-1)
    lone = (game % players)[:, None] == np.arange(players)[None, :]
    mine = np.where((game < half)[:, None], lone, ~lone)
    controller = np.zeros((games, MAX_SEATS), np.int32)
    controller[:, :players] = np.where(mine, 0, 1)
    return game, mine, controller


def service(totals: dict) -> dict:
    """The share of the decisions due that waited a tick, by controller, and the longest wait."""
    due = totals["decisions"] + sum(totals["unserved"])
    return {"ticks": totals["ticks"], "decisions": totals["decisions"],
            "waited": [round(u / max(due, 1), 4) for u in totals["unserved"]], "longest_wait": totals["longest_wait"]}


def pair_reading(board, tables, ckpt: str, anchor: str, games: int, greedy: bool, cap: float | None = PAIR_CAP,
                 players: int = 5, seed: int = 0, dtype=jnp.bfloat16, devices=None, weigh_ends: bool = False) -> dict:
    me, p_me = net_of(ckpt, greedy, cap, weigh_ends)
    them, p_them = net_of(anchor, False, cap)
    loop = Loop(board, tables, [me, them], dtype, devices)
    game, mine, controller = pair_seats(games, players)
    g = loop.start([f"pair-2-{i}" for i in game], players, controller, 600, seed)
    g, totals = loop.play_out([p_me, p_them], g)
    winner = np.asarray(g.s.winner)
    decisive = winner >= 0
    won = np.zeros(games, bool)
    won[decisive] = mine[decisive, winner[decisive]]
    out = {"cap": cap, "service": service(totals)}
    one_in = game < games // 2
    for name, rows, par in (("one-in", one_in, 1 / players), ("one-out", ~one_in, 1 - 1 / players)):
        n = int(decisive[rows].sum())
        out[name] = {**reading(int(won[rows].sum()) / max(n, 1), n, par), "capped": int((~decisive[rows]).sum())}
    return out


def mirror_reading(board, tables, ckpt: str, games: int, players: int = 5, seed: int = 0, dtype=jnp.bfloat16,
                   devices=None, weigh_ends: bool = False) -> dict:
    me, params = net_of(ckpt, True, weigh_ends=weigh_ends)
    loop = Loop(board, tables, [me], dtype, devices)
    g = loop.start([f"mirror-2-{i}" for i in range(games)], players, np.zeros((games, MAX_SEATS), np.int32), 600, seed)
    g, _ = loop.play_out([params], g)
    capped = int((np.asarray(g.s.winner) < 0).sum())
    return {"games": games, "capped": round(capped / games, 4), "interval": wilson(capped, games),
            "turns": round(float(np.asarray(g.s.turn).mean()), 1)}


def bench(board, tables, ckpt: str | None, anchor: str | None, batches: list[int], ticks: int, repeats: int,
          cap: float | None = PAIR_CAP, dtype=jnp.bfloat16, devices=None) -> list[dict]:
    """Decisions a second at each batch (the session's, over every device), over `repeats` runs of
    `ticks` ticks after one to compile, every game at 5 players from a fresh deal; the decisions
    counted are the moves applied."""
    if anchor:
        assert ckpt, "--anchor benches a pair: give --ckpt too"
        me, p_me = net_of(ckpt, False, cap)
        them, p_them = net_of(anchor, False, cap)
        controllers, params = [me, them], [p_me, p_them]
    elif ckpt:
        me, p_me = net_of(ckpt, False)
        controllers, params = [me], [p_me]
    else:
        controllers, params = [Uniform()], [None]
    loop = Loop(board, tables, controllers, dtype, devices)
    n_dev = len(loop.devices)
    out = []
    for batch in batches:
        controller = pair_seats(batch, 5)[2] if anchor else np.zeros((batch, MAX_SEATS), np.int32)
        g = loop.start([f"bench-{i}" for i in range(batch)], 5, controller, 600, 0)
        t0 = time.perf_counter()
        g, tally, _ = loop.run(params, g, tables, ticks, False)
        tally.decisions.block_until_ready()
        compile_s = time.perf_counter() - t0
        decisions = unserved = 0
        seconds = 0.0
        for _ in range(repeats):
            t0 = time.perf_counter()
            g, tally, _ = loop.run(params, g, tables, ticks, False)
            decisions += int(tally.decisions.sum())
            seconds += time.perf_counter() - t0
            unserved += int(tally.unserved.sum())
        rate = decisions / seconds
        out.append({"batch": batch, "devices": n_dev, "batch_per_device": batch // n_dev, "ticks": ticks * repeats,
                    "decisions": decisions, "decisions_per_s": round(rate), "decisions_per_s_per_device": round(rate / n_dev),
                    "waited": round(unserved / max(decisions + unserved, 1), 4), "first_run_s": round(compile_s, 1)})
        print(json.dumps(out[-1]), flush=True)
    return out


def cap_arg(text: str) -> float | None:
    return None if text == "none" else float(text)


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = p.add_subparsers(dest="what", required=True)
    pair = sub.add_parser("pair")
    pair.add_argument("--ckpt", required=True)
    pair.add_argument("--anchor", required=True)
    pair.add_argument("--argmax", action="store_true", help="the network plays its most likely move")
    mirror = sub.add_parser("mirror")
    mirror.add_argument("--ckpt", required=True)
    b = sub.add_parser("bench")
    b.add_argument("--ckpt", default="")
    b.add_argument("--anchor", default="", help="bench the pair reading's seating, each network on its own rows")
    b.add_argument("--batch", type=int, nargs="+", default=[1024], help="the session's batch, split over the devices")
    b.add_argument("--ticks", type=int, default=64)
    b.add_argument("--repeats", type=int, default=3)
    for q in (pair, b):
        q.add_argument("--cap", type=cap_arg, default=PAIR_CAP,
                       help="each network's rows a tick, a share of each device's games ('none': every row, in place)")
    for q in (pair, mirror):
        q.add_argument("--games", type=int, default=1024)
        q.add_argument("--weigh-ends", action="store_true",
                       help="the network's most likely move ends a phase only when ending outweighs acting (`loop.choose_main`)")
    for q in (pair, mirror, b):
        q.add_argument("--tables", default=None)
        q.add_argument("--f32", action="store_true", help="the network in float32 (default bfloat16)")
        q.add_argument("--chips", type=int, default=0, help="play on the first this many devices (0: all)")
        q.add_argument("--out", default="")
    return p


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    board = Board.load("cpu")
    tables = load_tables(args.tables)
    dtype = jnp.float32 if args.f32 else jnp.bfloat16
    devices = jax.devices()
    assert args.chips <= len(devices), f"--chips {args.chips} of {len(devices)}"
    devices = devices[:args.chips or None]
    result = {"device": str(devices[0]), "devices": len(devices), "what": args.what}
    if args.what == "pair":
        result |= {"ckpt": args.ckpt, "anchor": args.anchor, "argmax": args.argmax, "weigh_ends": args.weigh_ends,
                   **pair_reading(board, tables, args.ckpt, args.anchor, args.games, args.argmax, args.cap, dtype=dtype,
                                  devices=devices, weigh_ends=args.weigh_ends)}
    elif args.what == "mirror":
        result |= {"ckpt": args.ckpt, "weigh_ends": args.weigh_ends,
                   **mirror_reading(board, tables, args.ckpt, args.games, dtype=dtype, devices=devices,
                                    weigh_ends=args.weigh_ends)}
    else:
        result |= {"ckpt": args.ckpt or None, "anchor": args.anchor or None,
                   "rates": bench(board, tables, args.ckpt or None, args.anchor or None, args.batch, args.ticks,
                                  args.repeats, args.cap, dtype, devices)}
    text = json.dumps(result, indent=1)
    print(text)
    if args.out:
        with open(args.out, "w") as f:
            f.write(text + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
