"""The play loop on the JAX engine, the piece its readings, trainer and search are built on: a batch
of games spread over every device of the session, every tick one decision per game, each seat's
move from its controller, and what a trainer keeps of the tick.

**The batch over every chip.** The games' batch axis is split over a one-axis mesh of the devices,
and the tick runs on each device's own games (`shard_map`), the networks' parameters and the blitz
tables replicated: one compiled program advances every chip's games with no traffic between chips.
Every random draw a network or `Uniform` makes is its row's own (each row carries a key, split every
tick), so a game's moves never depend on how the batch is laid out: the same seeds play the same
games on one device or on eight.

**Each controller serves only its own rows**, as `selfplay/env.py`'s service does, in fixed shapes.
A controller with a capacity (`cap`, a share of each device's rows) runs only on the rows whose
acting seat it controls, gathered into a buffer of that size on the device that holds them: the
rows that have waited longest first, ties to the lowest row (`env.py`'s `oldest`), its choices
scattered back. A row due past the capacity waits the tick, its game untouched, and is counted as
unserved by its controller. A controller without a capacity (`cap=None`) runs on every row in
place: the cost of a capacity of the whole batch, and the same games. A wait only delays a game,
so a reading's odds are the same at any capacity; while no row waits, so are its games.

**Controllers.** `Net`: a bucket-space network's raw policy, its sample or its most likely move.
`Uniform`: uniformly random among the legal choices. `Bot`: any pure JAX function of the gathered
games' state, turn so far and per-row keys to their moves (greedy, GD's personas). Each seat of each
game names its controller by index; a `Net`'s parameters are the run's argument, in the same place
in a list (`None` for the others).

**The record** (`run(..., record=True)`): per tick and row what `env.py`'s buffer keeps: the state
and the turn so far before the move (from which `view` and `clock` rebuild the observation and the
legal choices), the cap, the acting controller, whether it moved, the choice with its
log-probability and the acting net's value, and whether the game ended there with its seats' scores
(`scores`) and board shares.
"""

import math
from typing import Callable, NamedTuple

import jax
import jax.numpy as jnp
import numpy as np
from jax.sharding import Mesh, NamedSharding
from jax.sharding import PartitionSpec as P

from ..board import MAX_SEATS, Board
from ..tpu.net import NEG, Forward, constants
from .actions import END_ATTACK, END_TURN, amount_group, decode, legal_amount, legal_main
from .engine import Options, Rules
from .obs import TurnLog, clock, observe
from .state import I32, State, new_games, seed_states, take

F32 = jnp.float32


class Net(NamedTuple):
    clock: bool  # reads the turns left before its game's cap
    greedy: bool  # plays its most likely move rather than a sample
    cap: float | None = None  # the most rows it runs on a tick, a share of each device's batch
    weigh_ends: bool = False  # greedy: ends a phase only when ending outweighs acting (`choose_main`)


class Uniform(NamedTuple):
    cap: float | None = None


class Bot(NamedTuple):
    move: Callable  # (State, TurnLog, keys [n, 2]) -> moves [n, 5] int32, pure JAX
    cap: float | None = None


class Scoring(NamedTuple):
    """`env.scores`' choices."""
    reward: str = "win"
    cap_score: str = "survivors"
    time_discount: float = 1.0


class Games(NamedTuple):
    s: State
    log: TurnLog
    controller: jnp.ndarray  # [B, 6] each seat's controller
    cap: jnp.ndarray  # [B] the turn cap
    done: jnp.ndarray  # [B] bool
    key: jnp.ndarray  # [B, 2] each row's own key
    waited: jnp.ndarray  # [B] ticks in a row the row has waited past its controller's capacity
    places: jnp.ndarray  # [B, 6] each eliminated seat's place
    in_game: jnp.ndarray  # [B] seats still in the game


class Tally(NamedTuple):
    """By device: the decisions applied, the rows left waiting by controller, the longest wait."""
    decisions: jnp.ndarray  # [D]
    unserved: jnp.ndarray  # [D, controllers]
    longest_wait: jnp.ndarray  # [D]


class Record(NamedTuple):
    s: State  # before the move
    log: TurnLog  # before the move
    cap: jnp.ndarray
    controller: jnp.ndarray  # the acting seat's
    moved: jnp.ndarray  # bool: served this tick
    main: jnp.ndarray
    amount: jnp.ndarray
    logp: jnp.ndarray  # the choice's log-probability under the acting net or Uniform (0 for a bot)
    value: jnp.ndarray  # the acting net's value of its own slot (0 for any other controller)
    ended: jnp.ndarray  # bool: the game ended at this tick
    reward: jnp.ndarray  # [B, 6] each seat's score where the game ended, 0 elsewhere
    share: jnp.ndarray  # [B, 6] each seat's board share after the move (the auxiliary target)


def scores(players, places, eliminated, won, in_game, reward: str = "win", cap_score: str = "survivors", turn=None,
           time_discount: float = 1.0) -> jnp.ndarray:
    """`[B, 6]` float32: `env.scores`, each seat's score for a game that just ended."""
    n = players.astype(F32)[:, None]
    present = jnp.arange(MAX_SEATS)[None, :] < players[:, None]

    def score(p):
        p = p.astype(F32)
        if reward == "place":
            return 1 - 2 * (p - 1) / (n - 1)
        if reward == "winner":
            return jnp.where(p <= 1, 1.0, -1.0)
        return jnp.where(p <= 1, 1.0, -(p - 2) / (n - 2))

    if cap_score == "loss":
        survivors = jnp.full(eliminated.shape, -1.0, F32)
    elif cap_score == "truncate":
        survivors = jnp.zeros(eliminated.shape, F32)
    elif cap_score == "survivors":
        survivors = jnp.maximum(score(jnp.broadcast_to(in_game[:, None], eliminated.shape)) - 0.5, -1)
    else:
        raise ValueError(f"cap_score is 'survivors', 'loss' or 'truncate', not {cap_score!r}")
    out = jnp.where(won[:, None], score(places), jnp.where(eliminated, score(places), survivors))
    if time_discount != 1.0:
        assert 0 < time_discount < 1 and turn is not None, "a time discount below 1 is above 0 and reads the game's length"
        factor = jnp.exp(turn.astype(F32) * (math.log(time_discount) / 100))
        out = jnp.where(won[:, None] & ~eliminated, out * factor[:, None], out)
    return jnp.where(present, out, 0.0)


def board_share(s: State) -> jnp.ndarray:
    """`[B, 6]`: half the territories' share and half the armies' (`env.py`'s auxiliary target)."""
    mine = (s.owner[:, None, :] == jnp.arange(MAX_SEATS)[None, :, None]).astype(F32)
    armies = s.armies.astype(F32)
    return 0.5 * mine.mean(-1) + 0.5 * (mine * armies[:, None, :]).sum(-1) / armies.sum(1, keepdims=True)


def sample(z, keys, greedy: bool):
    """Each row's most likely choice, or a sample from its own key (Gumbel-max)."""
    if greedy:
        return jnp.argmax(z, 1)
    noise = jax.vmap(lambda k: jax.random.gumbel(k, z.shape[1:]))(keys)
    return jnp.argmax(z + noise, 1)


def choose_main(z, keys, greedy: bool, weigh_ends: bool):
    """The main choice, `net.choose_main`: with `weigh_ends`, a most likely move ends its phase only
    when ending is likelier than every other legal choice summed, and otherwise plays the most likely
    of those."""
    if not (greedy and weigh_ends):
        return sample(z, keys, greedy)
    z = z.astype(F32)
    total = jax.nn.logsumexp(z, 1)
    ending = jnp.zeros(z.shape[0], bool)
    acting = z
    for end in (END_ATTACK, END_TURN):
        ending |= (z[:, end] > NEG / 2) & (z[:, end] - total >= -math.log(2))
        acting = acting.at[:, end].set(NEG)
    any_act = acting.max(1) > NEG / 2
    return jnp.where(ending | ~any_act, jnp.argmax(z, 1), jnp.argmax(acting, 1))


def decide(forward: Forward, c: Net | Uniform, params, node, slot, glob, legal, k_main, k_amount):
    """`(main, amount, logp, value)` of a network (`net.act`) or of `Uniform`; `glob` carries the
    clock for a net that reads it."""
    if isinstance(c, Uniform):
        z = jnp.where(legal, 0.0, NEG)
        main = sample(z, k_main, False)
        za = jnp.where(legal_amount(amount_group(main)), 0.0, NEG)
        value, greedy = jnp.zeros(z.shape[0], F32), False
    else:
        x = forward.trunk(params, node, slot, glob)
        logits, v = forward.heads_main(params, x)
        z = jnp.where(legal, logits, NEG)
        main = choose_main(z, k_main, c.greedy, c.weigh_ends)
        za = jnp.where(legal_amount(amount_group(main)), forward.amount_buckets(params, x, main), NEG)
        value, greedy = v[:, 0], c.greedy
    amount = sample(za, k_amount, greedy)
    logp = take(jax.nn.log_softmax(z, 1), main) + take(jax.nn.log_softmax(za, 1), amount)
    return main, amount, logp, value


def put(full, rows, ok, part):
    """`part` written over `full` at `rows` (every row where `rows` is None) where `ok` holds."""
    mask = ok.reshape(-1, *([1] * (full.ndim - 1)))
    if rows is None:
        return jnp.where(mask, part, full)
    return full.at[rows].set(jnp.where(mask, part, full[rows]))


def pick(need, waited, cap: float | None):
    """`(rows, ok)`: the rows a controller runs on this tick, and which of them are due. Without a
    capacity every row in place (`rows` None); with one, a fixed number of rows, the due rows that
    have waited longest first, ties to the lowest row."""
    if cap is None:
        return None, need
    b = need.shape[0]
    capacity = min(b, max(1, int(cap * b)))
    priority = jnp.where(need, waited * b + (b - 1 - jnp.arange(b)), -1)
    top, rows = jax.lax.top_k(priority, capacity)
    return rows, top >= 0


class Loop:
    """The rules, the tables, the controllers and the mesh, and the jitted, sharded run."""

    def __init__(self, board: Board, tables, controllers: list, dtype=jnp.bfloat16, devices=None,
                 scoring: Scoring = Scoring()):
        self.rules = Rules(board)
        self.tables = tables
        self.controllers = list(controllers)
        self.scoring = scoring
        self.forward = Forward(constants(board.edges.numpy(), board.adjacency.numpy()), dtype)
        self.devices = list(devices or jax.devices())
        self.mesh = Mesh(np.array(self.devices), ("b",))
        self.rows = NamedSharding(self.mesh, P("b"))
        self.run = jax.jit(self._run, static_argnums=(3, 4))
        self.deal = jax.jit(lambda seeds, players: new_games(self.rules.setup, seeds, players))

    def view(self, s: State, log: TurnLog) -> tuple[Options, jnp.ndarray, tuple]:
        """`(options, legal [B, MAIN], (node, slot, glob))`, the glob without the clock (`clock`)."""
        o = self.rules.options(s)
        return o, legal_main(o), observe(self.rules, s, o, log)

    def tick(self, params: list, tables, g: Games, record: bool):
        """One decision per game of one device's rows: `(games, tally, record or None)`."""
        rules, s = self.rules, g.s
        b = g.done.shape[0]
        o, legal, (node, slot, glob) = self.view(s, g.log)
        live = ~g.done & (s.phase != 3)
        acting = take(g.controller, s.active)
        keys = jax.vmap(lambda k: jax.random.split(k, 4))(g.key)
        key, k_main, k_amount, k_bot = (keys[:, i] for i in range(4))

        main = jnp.zeros(b, I32)
        amount = jnp.zeros(b, I32)
        logp = jnp.zeros(b, F32)
        value = jnp.zeros(b, F32)
        moved = jnp.zeros(b, bool)
        by_bot = jnp.zeros(b, bool)
        bot_moves = jnp.zeros((b, 5), I32)
        for i, (c, p) in enumerate(zip(self.controllers, params)):
            rows, ok = pick(live & (acting == i), g.waited, c.cap)

            def sub(x, rows=rows):
                return x if rows is None else jax.tree.map(lambda a: a[rows], x)
            if isinstance(c, Bot):
                bot_moves = put(bot_moves, rows, ok, c.move(sub(s), sub(g.log), sub(k_bot)).astype(I32))
                by_bot = put(by_bot, rows, ok, True)
            else:
                seen = jnp.concatenate([glob, clock(s.turn, g.cap)], 1) if isinstance(c, Net) and c.clock else glob
                m, a, lp, v = decide(self.forward, c, p, sub(node), sub(slot), sub(seen), sub(legal), sub(k_main),
                                     sub(k_amount))
                main, amount = put(main, rows, ok, m.astype(I32)), put(amount, rows, ok, a.astype(I32))
                logp, value = put(logp, rows, ok, lp), put(value, rows, ok, v)
            moved = put(moved, rows, ok, True)

        moves = jnp.where(by_bot[:, None], bot_moves, decode(rules, main, amount, s, o))
        after, _ = rules.step(tables, s, moves, ~moved)
        newly_out = after.eliminated & ~s.eliminated
        places = jnp.where(newly_out, g.in_game[:, None], g.places)
        in_game = g.in_game - newly_out.sum(1).astype(I32)
        won = after.phase == 3
        ended = live & (won | (after.turn > g.cap))
        unserved = live & ~moved
        waited = jnp.where(unserved, g.waited + 1, 0)
        tally = Tally(moved.sum(), jnp.stack([(unserved & (acting == i)).sum() for i in range(len(self.controllers))]),
                      waited.max())
        out = g._replace(s=after, log=g.log.update(s, after, moves, moved), done=g.done | ended, key=key, waited=waited,
                         places=places, in_game=in_game)
        if not record:
            return out, tally, None
        sc = self.scoring
        reward = scores(after.players, places, after.eliminated, won, in_game, sc.reward, sc.cap_score, after.turn,
                        sc.time_discount)
        return out, tally, Record(s, g.log, g.cap, acting, moved, main, amount, logp, value, ended,
                                  jnp.where(ended[:, None], reward, 0.0), board_share(after))

    def _run(self, params: list, g: Games, tables, ticks: int, record: bool):
        def local(params, g, tables):
            def body(carry, _):
                g, total = carry
                g, t, rec = self.tick(params, tables, g, record)
                total = Tally(total.decisions + t.decisions, total.unserved + t.unserved,
                              jnp.maximum(total.longest_wait, t.longest_wait))
                return (g, total), rec

            # shard_map types a value by whether it varies over the devices, and a scan's carry must
            # keep its type: a constant zero would not vary, and the summed tally does.
            zero = g.waited.sum() * 0
            total = Tally(zero, jnp.zeros(len(self.controllers), zero.dtype) + zero, zero)
            (g, total), recs = jax.lax.scan(body, (g, total), None, length=ticks)
            return g, jax.tree.map(lambda x: x[None], total), recs

        return jax.shard_map(local, mesh=self.mesh, in_specs=(P(), P("b"), P()),
                             out_specs=(P("b"), P("b"), P(None, "b")))(params, g, tables)

    def start(self, seeds: list[str], players, controller: np.ndarray, cap, key: int) -> Games:
        """Fresh deals, laid out over the devices: `players` and `cap` per game or one for all."""
        batch = len(seeds)
        assert batch % len(self.devices) == 0, f"{batch} games don't split over {len(self.devices)} devices"
        players = jnp.broadcast_to(jnp.asarray(players, I32), (batch,))
        s = self.deal(seed_states(seeds), players)
        g = Games(s, TurnLog.empty(batch), jnp.asarray(controller, I32), jnp.broadcast_to(jnp.asarray(cap, I32), (batch,)),
                  jnp.zeros(batch, bool), jax.random.split(jax.random.PRNGKey(key), batch), jnp.zeros(batch, I32),
                  jnp.ones((batch, MAX_SEATS), I32), players)
        return jax.device_put(g, self.rows)

    def play_out(self, params: list, g: Games, chunk: int = 64, most: int = 40000) -> tuple[Games, dict]:
        """Ticks until every game is over (or `most` ticks), and the tally summed over the devices."""
        totals = {"ticks": 0, "decisions": 0, "unserved": [0] * len(self.controllers), "longest_wait": 0}
        while not bool(g.done.all()) and totals["ticks"] <= most:
            g, t, _ = self.run(params, g, self.tables, chunk, False)
            totals["ticks"] += chunk
            totals["decisions"] += int(t.decisions.sum())
            totals["unserved"] = [a + int(b) for a, b in zip(totals["unserved"], np.asarray(t.unserved).sum(0))]
            totals["longest_wait"] = max(totals["longest_wait"], int(t.longest_wait.max()))
        return g, totals

