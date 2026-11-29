"""Recording the JAX search's choices as training targets, in `selfplay/record.py`'s shards, which
`selfplay/distil.py` and `tpu/prepare.py` read unchanged:

    python -m riskgpu.jaxengine.record --ckpt runs/selfplay/b1/snap-100.pt --dir runs/search-records/b1-jax
        [--games 4096] [--shard-games 1024] [--mixture self] [--players 5] [--k 3] [--r 6]
        [--r-max 24 --z-stop 2] [--skipped] [--pool N] [--out record.json]

run from `src/projects/risk/gpu/`. The arguments, the seating, the deals (`record-<seed>-<game>`),
the shards (game g in shard g // `--shard-games`, each written whole once its games end, a shard
already there skipped, so the same command resumes a stopped recording), what a sample keeps and
the summary are `selfplay/record.py`'s; the search is `jaxengine/search.py`'s, over every device of
the session. A shard is a function of its own games and the shard's seed alone, as there.

`recording.json` holds `record.py`'s config and the engine (`jax`) and the network's precision, so a
folder holds one engine's shards: the two search alike in distribution, not draw for draw.
"""

import argparse
import json
import os
import sys
import time
from types import SimpleNamespace

import jax.numpy as jnp
import numpy as np
import torch

from ..board import Board
from ..selfplay.env import KEPT
from ..selfplay.net import shape_of
from ..selfplay.record import (CONFIG, MIXTURES, game_seed, recording_config, searching_seats, shard_path,
                               shard_seed, summary, table_sizes)
from ..state import LAYOUT
from .lockstep import load_tables
from .play import net_of
from .search import Search, config_of, empty_totals, outcome, session_devices

# A sample's fields beside its state, in `record.py`'s types.
TYPES = {"decision_kind": torch.int8, "decision": torch.int32, "cand_main": torch.int16, "cand_amount": torch.int8,
         "cand_ok": torch.bool, "mean": torch.float32, "count": torch.int16, "vals": torch.float16,
         "same_move": torch.bool, "p_main": torch.float32, "p_amount": torch.float32, "chosen": torch.int8,
         "overruled": torch.bool, "move": torch.int16, "source": torch.int8}
LOG_TYPES = {"placed_on": torch.bool, "attacks": torch.int32, "captured": torch.int32}


def samples(recs: dict, first_game: int, games: int) -> dict[str, torch.Tensor]:
    """The decisions a chunk's ticks kept (`source` ≥ 0), in `record.py`'s fields and types."""
    source = np.asarray(recs["source"])
    t, row = np.nonzero((source >= 0) & (np.arange(source.shape[1])[None, :] < games))

    def at(x):
        return torch.from_numpy(np.ascontiguousarray(np.asarray(x)[t, row]))
    out = {name: at(recs["state"][name]).to(LAYOUT[name][1]) for name in KEPT}
    out["armies"] = out["armies"].to(torch.int16)
    out.update({name: at(recs["log"][name]).to(dtype) for name, dtype in LOG_TYPES.items()})
    out.update({name: at(recs[name]).to(dtype) for name, dtype in TYPES.items()})
    out["game"] = torch.from_numpy(row + first_game).to(torch.int32)
    return out


def record_shard(search: Search, shard: int, shard_games: int, games: int, seed: int, mixture: str, players: list[int],
                 chunk: int, progress: bool = False) -> dict:
    """Plays shard `shard`'s games and returns what its file holds."""
    span = range(shard * shard_games, min(games, (shard + 1) * shard_games))
    sizes = table_sizes(players, span)
    seeds = [game_seed(seed, g) for g in span]
    carry = search.start(seeds, np.asarray(sizes, np.int32), searching_seats(mixture, sizes, span).numpy(),
                         np.asarray(span), seed=shard_seed(seed, shard), rows=shard_games)
    parts = []

    def keep(carry, totals, recs):
        parts.append(samples(recs, span.start, len(span)))
    started = time.time()
    carry, totals = search.play(carry, chunk, progress, keep, empty_totals(), record=True)
    data = {name: torch.cat([p[name] for p in parts]) for name in parts[0]}
    assert len(data["game"]), "a shard with no decision kept"
    result = outcome(carry, len(span))
    data["games"] = {"seed": seeds, "index": torch.tensor(list(span)), "players": torch.tensor(sizes, dtype=torch.int8),
                     "scores": torch.from_numpy(result["scores"]).float(),
                     "winner": torch.from_numpy(result["winner"]).to(torch.int64),
                     "turns": torch.from_numpy(result["turns"]).to(torch.int32)}
    data["meta"] = {"shard": shard, "games": len(span), "searched": totals["searched"], "overruled": totals["overruled"],
                    "skipped": totals["skipped"], "work": totals["work"], "rollouts": totals["rollouts"],
                    "samples": int(len(data["game"])), "wall_s": round(time.time() - started, 1), "engine": "jax",
                    "ticks": totals["ticks"], "pool_busy": round(totals["busy"] / max(totals["ticks"] *
                                                                                     int(carry.pool.active.shape[0]), 1), 4)}
    return data


def record(args: argparse.Namespace, board: Board, tables) -> dict:
    cfg = config_of(args)
    os.makedirs(args.dir, exist_ok=True)
    _, params = net_of(args.ckpt, True)
    net = SimpleNamespace(config=lambda: shape_of(params), actions=shape_of(params)["actions"])
    config = {**recording_config(args, cfg, net), "engine": "jax", "f32": args.f32}
    config = json.loads(json.dumps(config))  # as a reload reads it: lists, not tuples
    path = os.path.join(args.dir, CONFIG)
    if os.path.exists(path):
        with open(path) as f:
            theirs = json.load(f)
        assert theirs == config, f"{args.dir} holds a recording made otherwise: {theirs} against {config}"
    else:
        with open(path, "w") as f:
            json.dump(config, f, indent=1)
    devices = session_devices(args.chips)
    search = Search(board, tables, cfg, params, None, args.raw == "argmax", jnp.float32 if args.f32 else jnp.bfloat16,
                    devices, args.pool)
    started = time.time()
    shards = -(-args.games // args.shard_games)
    for shard in range(shards):
        target = shard_path(args.dir, shard)
        if os.path.exists(target):
            continue
        if args.hours is not None and time.time() - started > args.hours * 3600:
            print(f"stopped on the hours (--hours {args.hours}) before shard {shard} of {shards}", flush=True)
            break
        data = record_shard(search, shard, args.shard_games, args.games, args.seed, args.mixture, args.players,
                            args.ticks, args.progress)
        torch.save(data, target + ".tmp")
        os.replace(target + ".tmp", target)
        print(json.dumps(data["meta"]), flush=True)
    return summary(args.dir)


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--ckpt", required=True)
    p.add_argument("--dir", required=True, help="the recording's folder: its shards and recording.json")
    p.add_argument("--games", type=int, default=4096)
    p.add_argument("--shard-games", type=int, default=1024, help="games a shard plays at once")
    p.add_argument("--mixture", default="self", choices=MIXTURES)
    p.add_argument("--players", default="5", help="table sizes, comma-separated, dealt to the games in turn")
    p.add_argument("--raw", default="argmax", choices=["argmax", "sample"], help="how raw seats play under one-in")
    p.add_argument("--skipped", action="store_true", help="also keep the decisions the search skipped (`source` 1, 2)")
    p.add_argument("--k", type=int, default=3)
    p.add_argument("--r", type=int, default=6)
    p.add_argument("--leaf", default="own")
    p.add_argument("--kinds", default="reinforce,attack")
    p.add_argument("--skip-mass", type=float, default=0.95)
    p.add_argument("--margin", type=float, default=0.02)
    p.add_argument("--r-max", type=int, default=None, help="with --z-stop, the adaptive budget (`search.py`)")
    p.add_argument("--z-stop", type=float, default=None)
    p.add_argument("--hidden", default="resample", choices=["resample", "real"])
    p.add_argument("--crn", action=argparse.BooleanOptionalAction, default=True)
    p.add_argument("--cap", type=int, default=600)
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--hours", type=float, default=None, help="start no shard once this many hours have passed")
    p.add_argument("--pool", type=int, default=None, help="copy slots a device (default: its rows' K x R)")
    p.add_argument("--ticks", type=int, default=64, help="ticks a compiled run plays between the host's checks")
    p.add_argument("--tables", default=None, help="a blitz table's path prefix (default: the largest present)")
    p.add_argument("--f32", action="store_true", help="the network in float32 (default bfloat16)")
    p.add_argument("--chips", type=int, default=0, help="play on the first this many devices (0: all)")
    p.add_argument("--progress", action="store_true")
    p.add_argument("--out", default="", help="write the recording's summary as JSON here too")
    return p


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    args.players = [int(x) for x in args.players.split(",") if x]
    assert args.players and all(3 <= n <= 6 for n in args.players), args.players
    out = record(args, Board.load("cpu"), load_tables(args.tables))
    text = json.dumps(out, indent=1)
    print(text)
    if args.out:
        with open(args.out, "w") as f:
            f.write(text + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
