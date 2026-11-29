"""The JAX bots held to the PyTorch ports' graphable forms, and their speed.

    python -m riskgpu.jaxengine.bots.check positions [--games 32] [--ticks 400]
    python -m riskgpu.jaxengine.bots.check games [--games 48] [--cap 600]
    python -m riskgpu.jaxengine.bots.check precision [--games 32] [--ticks 400]
    python -m riskgpu.jaxengine.bots.check bench [--batch 4096] [--dtype float64|float32]

run from `src/projects/risk/gpu/`, the checks with `XLA_FLAGS=--xla_cpu_max_isa=AVX` (`ieee`).

`positions`: games at 3 to 6 players whose seats random legal moves and the bots share; at every
decision every bot is asked about every game, and its move must be the PyTorch port's on the same
state, turn log and stream. `games`: whole games with a bot in every seat, the JAX bots on the JAX
engine and the PyTorch ports on the PyTorch engine, from the same seeds and decision streams, every
move and every state compared until each game ends or reaches its cap (a blitz past the table goes
through both engines' scaled approximation). `precision`: the `positions` games, every bot built in
float32 asked beside its float64 self, which the other checks hold to the ports; each decision they
part on is traced to the first choice where they part (`Turn.trace`), and is a near-tie when
float64 scores the two choices within a relative `NEAR_TIE` of each other. `bench`: each bot's
decisions a second, one call (its options included) over a batch of positions from random-legal
games, as context.
"""

import argparse
import json
import sys
import time
from dataclasses import dataclass, field
from functools import partial

import jax
import jax.numpy as jnp
import numpy as np
import torch

from ...board import MAX_SEATS, Board
from ...bots.gd import gd_bot_graphable
from ...bots.greedy import greedy_bot
from ...canonical import state_ints
from ...data import best_tables_prefix
from ...engine import BLITZ, PLACE
from ...engine import step as torch_step
from ...options import KIND_ATTACK, KIND_FORTIFY, KIND_OCCUPY, KIND_REINFORCE
from ...options import options as torch_options
from ...runner import Decision
from ...runner import TurnLog as TorchLog
from ...state import new_games as torch_new_games
from ...tables import BlitzTables
from .. import blitz
from ..actions import decode, legal_main
from ..engine import Rules
from ..obs import TurnLog
from ..state import I32, new_games, seed_states, take, to_torch
from . import GD_PERSONAS, NAMES, make_bots, seeds_of
from .data import BotData
from .gd import Turn, attack, fortify, move_in_armies, occupy, place, weights_of
from .numeric import precision

DTYPES = {"float64": jnp.float64, "float32": jnp.float32}
NEAR_TIE = 1e-5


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


def random_legal_games(rules: Rules, tables: blitz.Tables, games: int, ticks: int, seed: int, ask) -> int:
    """Games at 3 to 6 players whose seats random legal moves and the bots share, for `ticks`
    decisions. Each decision `ask(tick, s, o, log, keys, live)` returns every bot's move in every
    game (by name, each row from its own key), and the seats the bots hold play theirs. Returns the
    games ended."""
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
    for tick in range(ticks):
        live = np.asarray(s.phase) != 3
        if not live.any():
            break
        o = options(s)
        key, k, k_bots = jax.random.split(key, 3)
        moves = np.asarray(random_moves(s, o, k))
        acting = controller[np.arange(games), np.asarray(s.active)]
        for i, theirs in enumerate(ask(tick, s, o, log, jax.random.split(k_bots, games), live)):
            moves = np.where((acting == i)[:, None], theirs, moves)
        after, _ = step(tables, s, jnp.asarray(moves))
        log = update(log, s, after, jnp.asarray(moves), jnp.asarray(live))
        s = after
    return int((np.asarray(s.phase) == 3).sum())


def positions(bots: Bots, rules: Rules, tables: blitz.Tables, games: int, ticks: int, seed: int = 0) -> Report:
    """Every bot asked at every decision of `random_legal_games`, beside its PyTorch port."""
    report = Report(games=games)

    def ask(tick, s, o, log, keys, live):
        ts, tlog = to_torch(s), torch_log(log)
        to = torch_options(ts, bots.board)
        for name in NAMES:
            ours, theirs = bots.both(name, s, log, keys, ts, to, tlog, live)
            report.decisions[name] += int(live.sum())
            for g in np.nonzero(live & (ours != theirs).any(1))[0]:
                report.disagreements.append(_describe(name, tick, g, int(o.kind[g]), ours[g], theirs[g]))
            yield ours

    report.games_ended = random_legal_games(rules, tables, games, ticks, seed, ask)
    return report


def gd_traces(data: BotData, persona: str, s, o, log, seed) -> dict:
    """Every choice of each kind of GD decision (`Turn.trace`), by kind, for the persona each row
    plays (Stacker's or, once it has swapped, Aggressive's)."""
    def of(weights, stacker):
        traces = {}
        for kind, phase in ((KIND_REINFORCE, place), (KIND_ATTACK, attack), (KIND_FORTIFY, fortify)):
            turn = Turn(data, s, log, seed, weights, stacker)
            phase(turn)
            traces[kind] = turn.trace
        turn = Turn(data, s, log, seed, weights, stacker, move_in_armies(s, o))
        occupy(turn, o)
        traces[KIND_OCCUPY] = turn.trace
        return traces

    with precision(data.dtype):
        if persona != "stacker":
            return of(weights_of(persona), False)
        swapped = take(log.stacker_swapped, s.active)
        return jax.tree.map(lambda a, b: jnp.where(swapped.reshape(-1, *([1] * (a.ndim - 1))), a, b),
                            of(weights_of("aggressive"), False), of(weights_of("stacker"), True))


def parting(exact: list, fast: list, g: int) -> tuple[int, float, float] | None:
    """The first choice of game `g` where the float32 trace parts from the float64 one: its place
    in the trace, and float64's scores of float64's choice and of float32's (0 for no choice)."""
    for i, ((scores, _, chosen, found), (_, _, chosen32, found32)) in enumerate(zip(exact, fast)):
        if (chosen[g], found[g]) != (chosen32[g], found32[g]):
            return i, float(scores[g, chosen[g]]) if found[g] else 0.0, float(scores[g, chosen32[g]]) if found32[g] else 0.0
    return None


def greedy_score(board: Board, s, g: int, move) -> float:
    """The port's float64 score of greedy's choice in a place or blitz `move` of game `g`: the
    armies over the weakest enemy neighbour, or over the target, plus 4 · the share of the
    territory's continent the seat holds."""
    owner, armies, active = np.asarray(s.owner)[g], np.asarray(s.armies)[g], int(np.asarray(s.active)[g])
    members, adjacency = board.continent_members.numpy(), board.adjacency.numpy()
    kind, x, y = int(move[0]), int(move[1]), int(move[2])
    t = x if kind == PLACE else y
    continent = int(board.continent_of[t])
    share = np.float64((owner[members[continent]] == active).sum()) / np.float64(members[continent].sum())
    if kind == PLACE:
        gap = armies[x] - armies[adjacency[x] & (owner != active)].min()
    else:
        assert kind == BLITZ, move
        gap = armies[x] - armies[y]
    return float(np.float64(gap) + 4 * share)


def precision_reading(board: Board, tables: BlitzTables, rules: Rules, jt: blitz.Tables, games: int, ticks: int,
                      seed: int = 0) -> dict:
    """Every bot in float32 beside itself in float64 at every decision of `random_legal_games`, each
    decision they part on traced to its choice (module doc)."""
    exact_bots, fast_bots = make_bots(board, tables, jnp.float64), make_bots(board, tables, jnp.float32)
    tracers = {(p, dtype): jax.jit(partial(gd_traces, BotData(board, tables, dtype), p))
               for p in GD_PERSONAS for dtype in DTYPES.values()}
    out = {name: {"decisions": 0, "differ": 0, "near_ties": 0, "apart": []} for name in NAMES}

    def ask(tick, s, o, log, keys, live):
        kind = np.asarray(o.kind)
        for name in NAMES:
            ours, theirs = np.asarray(exact_bots[name](s, log, keys)), np.asarray(fast_bots[name](s, log, keys))
            differ = np.nonzero(live & (ours != theirs).any(1))[0]
            row = out[name]
            row["decisions"] += int(live.sum())
            row["differ"] += len(differ)
            if len(differ) and name == "greedy":
                for g in differ:
                    a, b = greedy_score(board, s, int(g), ours[g]), greedy_score(board, s, int(g), theirs[g])
                    if abs(a - b) <= NEAR_TIE * max(abs(a), abs(b)):
                        row["near_ties"] += 1
                    else:
                        row["apart"].append(f"tick {tick} game {g}: float64 scores its move {ours[g].tolist()} {a!r}, "
                                            f"float32's {theirs[g].tolist()} {b!r}")
            elif len(differ):
                persona, seeds = name.removeprefix("gd-"), seeds_of(keys)
                with jax.enable_x64(True):
                    exact = jax.tree.map(np.asarray, tracers[persona, jnp.float64](s, o, log, seeds))
                fast = jax.tree.map(np.asarray, tracers[persona, jnp.float32](s, o, log, seeds))
                for g in differ:
                    part = parting(exact[kind[g]], fast[kind[g]], int(g))
                    if part is None:
                        row["apart"].append(f"tick {tick} game {g} kind {kind[g]}: the same choices, another move")
                    elif abs(part[1] - part[2]) <= NEAR_TIE * max(abs(part[1]), abs(part[2])):
                        row["near_ties"] += 1
                    else:
                        row["apart"].append(f"tick {tick} game {g} kind {kind[g]} choice {part[0]}: float64 scores "
                                            f"its choice {part[1]!r}, float32's {part[2]!r}")
            yield ours

    random_legal_games(rules, jt, games, ticks, seed, ask)
    return out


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


def bench(board: Board, tables: BlitzTables, rules: Rules, jt: blitz.Tables, batch: int, warm: int, repeats: int,
          dtype=jnp.float64) -> list[dict]:
    """Each bot's decisions a second, built in `dtype`: one jitted call over `batch` positions of
    random-legal games `warm` decisions in, at 3 to 6 players, timed over `repeats` calls after one
    to compile."""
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
    for name, bot in make_bots(board, tables, dtype).items():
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
    p.add_argument("what", choices=("positions", "games", "precision", "bench"))
    p.add_argument("--games", type=int, default=32)
    p.add_argument("--ticks", type=int, default=400)
    p.add_argument("--cap", type=int, default=600)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--batch", type=int, default=4096)
    p.add_argument("--warm", type=int, default=150)
    p.add_argument("--repeats", type=int, default=5)
    p.add_argument("--dtype", choices=tuple(DTYPES), default="float64")
    args = p.parse_args(argv)
    torch.set_num_threads(1)
    board = Board.load("cpu")
    tables = BlitzTables.load(best_tables_prefix(), "cpu")
    jt = blitz.Tables.of(blitz.cached_thresholds(best_tables_prefix(), tables))
    rules = Rules(board)
    if args.what == "bench":
        rates = bench(board, tables, rules, jt, args.batch, args.warm, args.repeats, DTYPES[args.dtype])
        print(json.dumps({"device": str(jax.devices()[0]), "dtype": args.dtype, "rates": rates}, indent=1))
        return 0
    ieee()
    if args.what == "precision":
        reading = precision_reading(board, tables, rules, jt, args.games, args.ticks, args.seed)
        print(json.dumps({name: {**row, "apart": row["apart"][:10], "apart_count": len(row["apart"])}
                          for name, row in reading.items()}, indent=1))
        return 0
    bots = Bots(board, tables)
    if args.what == "positions":
        report = positions(bots, rules, jt, args.games, args.ticks, args.seed)
    else:
        report = games(bots, rules, jt, args.games, args.cap, args.seed)
    print(json.dumps(report.summary(), indent=1))
    return 1 if report.disagreements else 0


if __name__ == "__main__":
    sys.exit(main())
