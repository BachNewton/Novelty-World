"""The JAX bots held to the PyTorch ports' graphable forms, and their speed.

    python -m riskgpu.jaxengine.bots.check positions [--games 32] [--ticks 400]
    python -m riskgpu.jaxengine.bots.check games [--games 48] [--cap 600]
    python -m riskgpu.jaxengine.bots.check bench [--batch 4096]

run from `src/projects/risk/gpu/`, the checks with `XLA_FLAGS=--xla_cpu_max_isa=AVX` (`ieee`).

`positions`: games at 3 to 6 players whose seats random legal moves and the bots share; at every
decision every bot is asked about every game, and its move must be the PyTorch port's on the same
state, turn log and stream. `games`: whole games with a bot in every seat, the JAX bots on the JAX
engine and the PyTorch ports on the PyTorch engine, from the same seeds and decision streams, every
move and every state compared until each game ends or reaches its cap (a blitz past the table goes
through both engines' scaled approximation). `bench`: each bot's decisions a second, one call (its
options included) over a batch of positions from random-legal games, as context.
"""

import argparse
import json
import sys
import time
from dataclasses import dataclass, field

import jax
import jax.numpy as jnp
import numpy as np
import torch

from ...board import MAX_SEATS, Board
from ...bots.gd import gd_bot_graphable
from ...bots.greedy import greedy_bot
from ...canonical import state_ints
from ...data import best_tables_prefix
from ...engine import step as torch_step
from ...options import options as torch_options
from ...runner import Decision
from ...runner import TurnLog as TorchLog
from ...state import new_games as torch_new_games
from ...tables import BlitzTables
from .. import blitz
from ..actions import decode, legal_main
from ..engine import Rules
from ..obs import TurnLog
from ..state import I32, new_games, seed_states, to_torch
from . import GD_PERSONAS, NAMES, make_bots, seeds_of


def ieee() -> None:
    """Fails unless XLA keeps a float64 multiply and add apart, as PyTorch does: on a CPU with FMA,
    XLA fuses them unless its instruction set is capped below it (`--xla_cpu_max_isa=AVX`, set
    before JAX starts its backend), and the bots then differ from the ports in the last bit."""
    rng = np.random.default_rng(0)
    a, b, c = (rng.standard_normal(4096) for _ in range(3))
    with jax.enable_x64(True):
        fused = np.asarray(jax.jit(lambda a, b, c: a * b + c)(a, b, c))
    if not np.array_equal(fused, a * b + c):
        raise RuntimeError("XLA fuses multiply-adds here: run with XLA_FLAGS=--xla_cpu_max_isa=AVX")


def torch_bots(tables: BlitzTables) -> dict:
    """The PyTorch ports as `bot(decision, mask, seed)`."""
    bots = {"greedy": lambda d, mask, seed: greedy_bot(d, mask, graphable=True)}
    for persona in GD_PERSONAS:
        bots[f"gd-{persona}"] = gd_bot_graphable(persona, tables)
    return bots


def torch_log(log: TurnLog) -> TorchLog:
    return TorchLog(*(torch.from_numpy(np.array(x)) for x in log))


@dataclass
class Report:
    decisions: dict[str, int] = field(default_factory=lambda: {name: 0 for name in NAMES})
    disagreements: list[str] = field(default_factory=list)
    games_ended: int = 0
    games: int = 0

    def summary(self) -> dict:
        return {"decisions": self.decisions, "total": sum(self.decisions.values()), "games": self.games,
                "games_ended": self.games_ended, "disagreements": len(self.disagreements),
                "first": self.disagreements[:10]}


class Bots:
    """Both sides' bots, the JAX ones jitted, and the PyTorch board and tables."""

    def __init__(self, board: Board, tables: BlitzTables):
        self.board, self.tables = board, tables
        self.jax = make_bots(board, tables)
        self.torch = torch_bots(tables)

    def both(self, name, s, log, keys, ts, to, tlog, rows: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """`name`'s move in every game, the JAX bot's from the rows' keys and the PyTorch port's from
        the streams the bot draws from them; the port is asked about `rows` only."""
        ours = np.asarray(self.jax[name](s, log, keys))
        seed = np.asarray(seeds_of(keys))
        idx = torch.from_numpy(np.nonzero(rows)[0])
        sub = Decision(ts.select(idx), to.select(idx), self.board, self.tables, tlog.select(idx), None,
                       torch.zeros(len(idx), MAX_SEATS, dtype=torch.bool), [])
        theirs = np.zeros_like(ours)
        theirs[rows] = self.torch[name](sub, torch.ones(len(idx), dtype=torch.bool),
                                        torch.from_numpy(seed[rows].astype(np.int64))).numpy()
        return ours, theirs


def _describe(name, tick, g, kind, ours, theirs) -> str:
    return f"{name} tick {tick} game {g} kind {kind}: JAX {ours.tolist()}, PyTorch {theirs.tolist()}"


def positions(bots: Bots, rules: Rules, tables: blitz.Tables, games: int, ticks: int, seed: int = 0) -> Report:
    """Every bot asked at every decision of random-legal games whose seats the bots share."""
    players = jnp.asarray([3 + g % 4 for g in range(games)], I32)
    s = jax.jit(new_games)(rules.setup, seed_states([f"jax-bots-{seed}-{g}" for g in range(games)]), players)
    log = TurnLog.empty(games)
    controller = np.random.default_rng(seed).integers(-1, len(NAMES), (games, MAX_SEATS))  # −1: random
    step, options = jax.jit(rules.step), jax.jit(rules.options)
    update = jax.jit(lambda log, before, after, moves, moved: log.update(before, after, moves, moved))

    @jax.jit
    def random_moves(s, o, key):
        legal = legal_main(o)
        k1, k2 = jax.random.split(key)
        main = jnp.argmax(jnp.where(legal, jax.random.gumbel(k1, legal.shape), -jnp.inf), 1)
        return decode(rules, main, jax.random.randint(k2, (games,), 0, 3), s, o)

    key = jax.random.PRNGKey(seed)
    report = Report(games=games)
    for tick in range(ticks):
        live = np.asarray(s.phase) != 3
        if not live.any():
            break
        o = options(s)
        key, k, k_bots = jax.random.split(key, 3)
        keys = jax.random.split(k_bots, games)
        ts, tlog = to_torch(s), torch_log(log)
        to = torch_options(ts, bots.board)
        moves = np.asarray(random_moves(s, o, k))
        acting = controller[np.arange(games), np.asarray(s.active)]
        for i, name in enumerate(NAMES):
            ours, theirs = bots.both(name, s, log, keys, ts, to, tlog, live)
            report.decisions[name] += int(live.sum())
            for g in np.nonzero(live & (ours != theirs).any(1))[0]:
                report.disagreements.append(_describe(name, tick, g, int(o.kind[g]), ours[g], theirs[g]))
            moves = np.where((acting == i)[:, None], ours, moves)
        after, _ = step(tables, s, jnp.asarray(moves))
        log = update(log, s, after, jnp.asarray(moves), jnp.asarray(live))
        s = after
    report.games_ended = int((np.asarray(s.phase) == 3).sum())
    return report


def games(bots: Bots, rules: Rules, tables: blitz.Tables, n: int, cap: int, seed: int = 0, ticks: int | None = None) -> Report:
    """Games with a bot in every seat on both engines in lockstep (module doc), to their end, their
    cap of player-turns, or `ticks` decisions."""
    seeds = [f"jax-bots-game-{seed}-{g}" for g in range(n)]
    players = [3 + g % 4 for g in range(n)]
    s = jax.jit(new_games)(rules.setup, seed_states(seeds), jnp.asarray(players, I32))
    ts = torch_new_games(seeds, players, bots.board, "cpu")
    log, tlog = TurnLog.empty(n), TorchLog.empty(n, "cpu")
    seat_bot = np.random.default_rng(seed).integers(0, len(NAMES), (n, MAX_SEATS))
    step, options = jax.jit(rules.step), jax.jit(rules.options)
    update = jax.jit(lambda log, before, after, moves, moved: log.update(before, after, moves, moved))
    scaled = BlitzTables(**{**vars(bots.tables), "scaled_oversize": True})
    key = jax.random.PRNGKey(seed)
    report = Report(games=n)
    failed = np.zeros(n, bool)
    tick = 0
    while ticks is None or tick < ticks:
        live = (np.asarray(s.phase) != 3) & (np.asarray(s.turn) <= cap) & ~failed
        if not live.any():
            break
        o = options(s)
        to = torch_options(ts, bots.board)
        key, k = jax.random.split(key)
        keys = jax.random.split(k, n)
        acting = seat_bot[np.arange(n), np.asarray(s.active)]
        ours = np.zeros((n, 5), np.int32)
        theirs = np.zeros((n, 5), np.int32)
        for i, name in enumerate(NAMES):
            mine = live & (acting == i)
            if mine.any():
                a, b = bots.both(name, s, log, keys, ts, to, tlog, mine)
                ours[mine], theirs[mine] = a[mine], b[mine]
                report.decisions[name] += int(mine.sum())
        for g in np.nonzero(live & (ours != theirs).any(1))[0]:
            report.disagreements.append(_describe(NAMES[acting[g]], tick, g, int(o.kind[g]), ours[g], theirs[g]))
            failed[g] = True
        moving = live & ~failed
        after, _ = step(tables, s, jnp.asarray(ours), jnp.asarray(~moving))
        log = update(log, s, after, jnp.asarray(ours), jnp.asarray(moving))
        s = after
        before = ts.clone()
        torch_step(ts, torch.from_numpy(theirs).to(torch.int64), bots.board, scaled, done=torch.from_numpy(~moving), legal=to)
        tlog.update(before, ts, torch.from_numpy(theirs).to(torch.int64), torch.from_numpy(moving))
        same = (state_ints(to_torch(s)) == state_ints(ts)).all(1).numpy()
        for name in TorchLog.__dataclass_fields__:
            same &= (np.asarray(getattr(log, name)).reshape(n, -1) == getattr(tlog, name).numpy().reshape(n, -1)).all(1)
        for g in np.nonzero(moving & ~same)[0]:
            report.disagreements.append(f"tick {tick} game {g}: the states or turn logs differ after the move")
            failed[g] = True
        tick += 1
    report.games_ended = int((np.asarray(s.phase) == 3).sum())
    return report


def bench(board: Board, tables: BlitzTables, rules: Rules, jt: blitz.Tables, batch: int, warm: int, repeats: int) -> list[dict]:
    """Each bot's decisions a second: one jitted call over `batch` positions of random-legal games
    `warm` decisions in, at 3 to 6 players, timed over `repeats` calls after one to compile."""
    players = jnp.asarray([3 + g % 4 for g in range(batch)], I32)
    s = jax.jit(new_games)(rules.setup, seed_states([f"bench-{g}" for g in range(batch)]), players)
    log = TurnLog.empty(batch)

    @jax.jit
    def advance(s, log, key):
        def tick(carry, k):
            s, log = carry
            o = rules.options(s)
            legal = legal_main(o)
            k1, k2 = jax.random.split(k)
            main = jnp.argmax(jnp.where(legal, jax.random.gumbel(k1, legal.shape), -jnp.inf), 1)
            moves = decode(rules, main, jax.random.randint(k2, (batch,), 0, 3), s, o)
            after, _ = rules.step(jt, s, moves)
            return (after, log.update(s, after, moves, after.phase >= 0)), None

        (s, log), _ = jax.lax.scan(tick, (s, log), jax.random.split(key, warm))
        return s, log

    s, log = advance(s, log, jax.random.PRNGKey(0))
    keys = jax.random.split(jax.random.PRNGKey(1), batch)
    out = []
    for name, bot in make_bots(board, tables).items():
        t0 = time.perf_counter()
        bot(s, log, keys).block_until_ready()
        compile_s = time.perf_counter() - t0
        t0 = time.perf_counter()
        for _ in range(repeats):
            bot(s, log, keys).block_until_ready()
        seconds = time.perf_counter() - t0
        out.append({"bot": name, "batch": batch, "decisions_per_s": round(batch * repeats / seconds),
                    "first_run_s": round(compile_s, 1)})
        print(json.dumps(out[-1]), flush=True)
    return out


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("what", choices=("positions", "games", "bench"))
    p.add_argument("--games", type=int, default=32)
    p.add_argument("--ticks", type=int, default=400)
    p.add_argument("--cap", type=int, default=600)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--batch", type=int, default=4096)
    p.add_argument("--warm", type=int, default=150)
    p.add_argument("--repeats", type=int, default=5)
    args = p.parse_args(argv)
    torch.set_num_threads(1)
    board = Board.load("cpu")
    tables = BlitzTables.load(best_tables_prefix(), "cpu")
    jt = blitz.Tables.of(blitz.cached_thresholds(best_tables_prefix(), tables))
    rules = Rules(board)
    if args.what == "bench":
        print(json.dumps({"device": str(jax.devices()[0]), "rates": bench(board, tables, rules, jt, args.batch, args.warm,
                                                                         args.repeats)}, indent=1))
        return 0
    ieee()
    bots = Bots(board, tables)
    if args.what == "positions":
        report = positions(bots, rules, jt, args.games, args.ticks, args.seed)
    else:
        report = games(bots, rules, jt, args.games, args.cap, args.seed)
    print(json.dumps(report.summary(), indent=1))
    return 1 if report.disagreements else 0


if __name__ == "__main__":
    sys.exit(main())
