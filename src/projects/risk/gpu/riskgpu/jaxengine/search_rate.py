"""The JAX search's own rate: how many rows of the network a chip evaluates a second with every seat
searching, at fixed batches and budgets, timed over a fixed number of ticks after a first run that
compiles.

    python -m riskgpu.jaxengine.search_rate --ckpt runs/selfplay/b1/snap-100.pt
        [--games 1024 4096 16384] [--r 2 6 24] [--k 3] [--ticks 16] [--chunks 4] [--out rate.jsonl]
        [any other option of `jaxengine/search.py`]

run from `src/projects/risk/gpu/`. Every seat of every game searches (`record.py`'s `self`
mixture), from fresh deals, so the timed ticks are the opening of the games. Each pairing of a
batch and a budget is one line of `--out`, written as soon as it is read, cheapest first, so a
session cut part way keeps every line it finished; a pairing already in `--out` is not read again,
so the same command goes on where a cut left it. A pairing that runs out of the chip's memory is
written as such: which batch fits is part of the answer.

What a line holds: `rows_per_s`, the rows the network evaluated for the games, their rollouts and
their leaves (`Tally`'s work, the useful rows); `slot_rows_per_s`, the rows each tick pays for
whether busy or not (the real rows and every copy slot, as a fixed-shape step does); the decisions
searched and rollouts launched a second; the pool's share busy; and the first run's seconds, which
are mostly the compile.
"""

import argparse
import json
import os
import sys
import time

import jax.numpy as jnp
import numpy as np

from ..board import Board
from ..selfplay.record import game_seed, searching_seats, table_sizes
from .lockstep import load_tables
from .play import net_of
from .search import Search, add, config_of, empty_totals, parser as search_parser, pool_size, session_devices


def pairing_key(games: int, k: int, r: int) -> str:
    return f"g{games}-k{k}-r{r}"


def done_keys(path: str) -> set[str]:
    if not path or not os.path.exists(path):
        return set()
    with open(path) as f:
        return {json.loads(line)["key"] for line in f if line.strip()}


def pairings(games: list[int], rs: list[int]) -> list[tuple[int, int]]:
    """Cheapest first: a pairing's cost grows with its batch times its budget."""
    return sorted(((g, r) for g in games for r in rs), key=lambda x: (x[0] * x[1], x[0]))


def measure(board, tables, params, search_args: argparse.Namespace, games: int, ticks: int, chunks: int,
            players: list[int], devices) -> dict:
    cfg = config_of(search_args)
    dtype = jnp.float32 if search_args.f32 else jnp.bfloat16
    search = Search(board, tables, cfg, params, None, True, dtype, devices, search_args.pool)
    span = range(games)
    sizes = table_sizes(players, span)
    carry = search.start([game_seed(cfg.seed, g) for g in span], np.asarray(sizes, np.int32),
                         searching_seats("self", sizes, span).numpy(), np.arange(games))
    started = time.time()
    carry, tally, _ = search.run(search.params, search.raw_params, search.tables, carry, ticks, False)
    add(empty_totals(), tally)  # reads the tally back: the first run has finished
    first_s = time.time() - started
    totals = empty_totals()
    started = time.time()
    for _ in range(chunks):
        carry, tally, _ = search.run(search.params, search.raw_params, search.tables, carry, ticks, False)
        add(totals, tally)
    wall = time.time() - started
    work = totals["work"]
    rows = sum(work.values())
    slots = pool_size(carry)
    real_rows = int(carry.real.done.shape[0])
    searched = sum(totals["searched"].values())
    return {"rows_per_s": round(rows / wall), "slot_rows_per_s": round(totals["ticks"] * (real_rows + slots) / wall),
            "searched_per_s": round(searched / wall, 1), "rollouts_per_s": round(totals["rollouts"] / wall, 1),
            "work": work, "searched": searched, "pool_slots": slots, "pool_busy": round(totals["busy"] / max(totals["ticks"] * slots, 1), 4),
            "ticks_timed": totals["ticks"], "wall_s": round(wall, 2), "first_run_s": round(first_s, 1),
            "games_over": int(np.asarray(carry.real.done).sum())}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--games", type=int, nargs="+", default=[1024, 4096, 16384])
    p.add_argument("--r", type=int, nargs="+", default=[2, 6, 24], dest="rs")
    p.add_argument("--k", type=int, default=3)
    p.add_argument("--ticks", type=int, default=16, help="ticks a compiled run plays")
    p.add_argument("--chunks", type=int, default=4, help="runs timed after the first")
    p.add_argument("--players", default="5", help="table sizes, comma-separated, dealt to the games in turn")
    p.add_argument("--out", default="", help="append each pairing's line here")
    args, rest = p.parse_known_args(argv)
    base = search_parser().parse_args(rest + ["--k", str(args.k)])
    players = [int(x) for x in args.players.split(",")]
    board = Board.load("cpu")
    tables = load_tables(base.tables)
    devices = session_devices(base.chips)
    _, params = net_of(base.ckpt, True)
    done = done_keys(args.out)
    for games, r in pairings(args.games, args.rs):
        key = pairing_key(games, args.k, r)
        if key in done:
            continue
        search_args = search_parser().parse_args(rest + ["--k", str(args.k), "--r", str(r)])
        line = {"key": key, "games": games, "k": args.k, "r": r, "ckpt": base.ckpt, "device": str(devices[0]),
                "devices": len(devices), "f32": base.f32, "players": players}
        try:
            line.update(measure(board, tables, params, search_args, games, args.ticks, args.chunks, players, devices))
        except Exception as e:  # noqa: BLE001 -- the chip's memory is a measured limit, written down like a rate
            if "RESOURCE_EXHAUSTED" not in str(e) and "out of memory" not in str(e).lower():
                raise
            line["error"] = "out of memory: " + str(e).splitlines()[0][:300]
        print(json.dumps(line), flush=True)
        if args.out:
            with open(args.out, "a") as f:
                f.write(json.dumps(line) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
