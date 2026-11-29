"""The rollout search (`selfplay/search.py`) on the JAX engine, over every device of the session:

    python -m riskgpu.jaxengine.search --ckpt runs/selfplay/d4/snap-500.pt [--k 3] [--r 6] [--leaf own]
        [--r-max 24 --z-stop 2] [--games 512] [--mixtures one-in] [--raw argmax] [--pool N] [--out s1.json]

run from `src/projects/risk/gpu/`. A measuring tool, as PyTorch's is, and the engine of the recorder
(`record.py` in this folder).

**The same search.** Its arguments, its seating, its candidates (the network's first choice, then
the most likely of the grid of its K most likely main choices by their K most likely amounts, with
`--skip-mass` and a forced move skipped), its leaves, its scores, its adaptive budget (rounds of R
copies of every candidate until the best rival's paired gap has |z| of `--z-stop`, or `--r-max`), its
margin, and every copy's stream and deal of the hidden cards (hashed from the game's seed, the
decision's index, the copy's index and, without common random numbers, the candidate) are
`selfplay/search.py`'s, bit for bit where they are integer work. What differs is the network's own
draws: a real game's raw seats sample from a key of the game's own (from `--seed` and the game's
number), and a copy from that key as its search began, folded with its candidate and copy index, so a
reading is the PyTorch one's in distribution, not draw for draw.

**Games wait for their searches; nothing else waits.** PyTorch plays the batch in lockstep: every
real game waits while the copies of any game's searched decision play to their leaves, so a step
costs the deepest rollout of the batch. Here each real game is a row that plays on while it has no
search under way, and a row whose searching seat must decide hands its copies to the **pool**, a
fixed number of copy slots on its own device, and waits. Every tick, every live copy in the pool
plays a decision and every real game not waiting plays one; a slot freed by a copy reaching its leaf
is taken by the next copies launched, and when a decision's last copy ends its round is read (another
round launched while the budget says so) and the game plays the chosen move. A game's play depends
only on its own seed, seats and searches, never on what else is in the batch, the pool's size or how
the rows are spread over the devices: a copy's draws are its own, a real game's key moves only when
it moves, and its copies' values are kept by candidate and copy index. So a reading's games are the
same whatever `--pool` and `--chips` are, and a search's latency is its own deepest copy, not the
batch's.

**Fixed shapes.** The real games' rows and the pool's slots are fixed arrays; a row waiting and a
slot empty are masked; launches take at most `--pool` / (K x R) rows a tick, the longest-waiting
first. Each device holds its own games and its own pool, so the tick runs on every chip with no
traffic between them. `--pool` (copies a device, default: every row's K x R, so no row ever waits
for slots) trades memory and masked work for launch waits; the output reports both.

**Stopping and going on.** With `--out`, the reading's place (the real games, the pool, the tallies)
is saved beside it (`<out>.resume.npz`) every `--save-minutes`, and `--resume` goes on from it to the
result an unbroken run gives. A save made by a run asked otherwise is refused.
"""

import argparse
import json
import os
import sys
import time
from dataclasses import asdict
from typing import NamedTuple

import jax
import jax.numpy as jnp
import numpy as np
from jax.sharding import PartitionSpec as P

from ..board import CARDS, MAX_SEATS, Board
from ..options import KIND_ATTACK, KIND_OCCUPY, KIND_REINFORCE
from ..selfplay.panel import wilson
from ..selfplay.search import (KIND_NAMES, KINDS, MIXTURES, OTHER_LEAF, OWN_LEAF, SearchConfig, file_digest, game_base,
                               print_table, seating)
from ..state import HAND_MAX
from ..tpu.net import NEG
from .actions import amount_group, decode, legal_amount
from .lockstep import load_tables
from .loop import Loop, sample, scores
from .obs import TurnLog, clock, slots
from .play import net_of
from .rng import next_bits
from .state import I32, State, seed_states, take

F32 = jnp.float32
U32 = jnp.uint32
IDLE, LAUNCH, RUN, READY = 0, 1, 2, 3  # a real game's search: none, waiting for slots, copies playing, move chosen
HIDDEN_TAG = 0xCA4D  # `search.resample_hidden`'s


# --- the copies' streams (`search.py`'s hashes, in native 32-bit arithmetic) ----------------------


def fmix(h):
    """MurmurHash3's 32-bit finalizer (`search._fmix`)."""
    h = h ^ (h >> 16)
    h = h * U32(0x85EBCA6B)
    h = h ^ (h >> 13)
    h = h * U32(0xC2B2AE35)
    return h ^ (h >> 16)


def mix(h, v):
    """`search._mix`: `h` folded with `v`, each uint32."""
    v = jnp.asarray(v).astype(U32) + U32(1)
    return fmix(h ^ (v * U32(0x9E3779B1)))


def copy_streams(base, decision, candidate, copy):
    """`search.copy_streams`: each copy's dice stream, uint32."""
    return mix(mix(mix(base.astype(U32), decision), candidate), copy)


def resample_hidden(s: State, seat, stream) -> State:
    """`search.resample_hidden`: every card `seat` can't see dealt afresh from `stream`, the cards
    outside its hand shuffled by their draws (a draw's order is its 32 bits' order) to the other hands
    at their real sizes, then the deck."""
    n = stream.shape[0]
    rows = jnp.arange(n)

    def draw(st, _):
        t, st = next_bits(st)
        return st, t
    _, t = jax.lax.scan(draw, mix(stream, HIDDEN_TAG), None, length=CARDS)
    own_len = take(s.hand_len, seat)
    own_hand = s.hand[rows, seat]
    held = jnp.arange(HAND_MAX)[None, :] < own_len[:, None]
    own = jnp.zeros((n, CARDS + 1), bool).at[rows[:, None], jnp.where(held, own_hand, CARDS)].set(True)[:, :CARDS]
    cards = jnp.broadcast_to(jnp.arange(CARDS, dtype=I32), (n, CARDS))
    _, _, order = jax.lax.sort((own.astype(U32), t.T, cards), dimension=1, num_keys=2, is_stable=True)
    is_seat = jnp.arange(MAX_SEATS)[None, :] == seat[:, None]
    lens = jnp.where(is_seat, 0, s.hand_len)
    dealt_total = lens.sum(1)
    j = jnp.arange(HAND_MAX)[None, None, :]
    position = (jnp.cumsum(lens, 1) - lens)[:, :, None] + j
    dealt = jnp.take_along_axis(order, jnp.minimum(position, CARDS - 1).reshape(n, -1), 1).reshape(n, MAX_SEATS, HAND_MAX)
    hand = jnp.where(is_seat[:, :, None], s.hand, jnp.where(j < lens[:, :, None], dealt, -1))
    k = jnp.arange(CARDS)[None, :]
    deck = jnp.take_along_axis(order, jnp.minimum(dealt_total[:, None] + k, CARDS - 1), 1)
    return s._replace(hand=hand, deck=jnp.where(k < s.deck_len[:, None], deck, -1))


# --- the evidence of the copies (`search.py`'s) ----------------------------------------------------


def paired_gaps(vals, count):
    """`search.paired_gaps`: `(gap, se)` `[E, K]` from `vals [E, K, W]` of which the first `count [E]`
    were played."""
    v = vals.astype(F32)
    n = count.astype(F32)[:, None]
    used = jnp.arange(v.shape[2])[None, None, :] < count[:, None, None]
    d = jnp.where(used, v - v[:, :1], 0.0)
    gap = d.sum(2) / jnp.maximum(n, 1)
    var = jnp.where(used, (d - gap[:, :, None]) ** 2, 0.0).sum(2) / jnp.maximum(n - 1, 1)
    se = jnp.where(n > 1, jnp.sqrt(var / jnp.maximum(n, 1)), jnp.inf)
    return gap, se


def z_scores(gap, se):
    return jnp.where(gap == 0, 0.0, gap / se)


def undecided(vals, count, ok, same, z_stop: float):
    """`search.undecided`: decisions with a rival whose best paired gap is under `z_stop` in |z|."""
    gap, se = paired_gaps(vals, count)
    rival = ok & ~same
    best = jnp.argmax(jnp.where(rival, gap, -jnp.inf), 1)
    z = z_scores(take(gap, best), take(se, best))
    return rival.any(1) & (jnp.abs(z) < z_stop)


# --- the carry ----------------------------------------------------------------------------------


class Real(NamedTuple):
    """The real games, a row each, and each row's search."""
    s: State
    log: TurnLog
    done: jnp.ndarray  # [B] over, or padding
    key: jnp.ndarray  # [B, 2] the raw seats' draws, split only when the game moves
    places: jnp.ndarray  # [B, 6]
    in_game: jnp.ndarray  # [B]
    decision: jnp.ndarray  # [B] moves the game has played
    base: jnp.ndarray  # [B] uint32, the root of its copies' streams
    searcher: jnp.ndarray  # [B, 6] bool, the seats that search
    status: jnp.ndarray  # [B] IDLE, LAUNCH, RUN or READY
    waited: jnp.ndarray  # [B] ticks waiting for slots
    cand: jnp.ndarray  # [B, K, 5] the candidates' moves, the first the first choice
    cand_ok: jnp.ndarray  # [B, K]
    same: jnp.ndarray  # [B, K] decodes to the first choice's move
    cand_main: jnp.ndarray  # [B, K] the network's main choice
    cand_amount: jnp.ndarray  # [B, K] and amount bucket
    p_main: jnp.ndarray  # [B, K]
    p_amount: jnp.ndarray  # [B, K]
    vals: jnp.ndarray  # [B, K, W] each copy's value
    count: jnp.ndarray  # [B] copies each candidate has had
    remaining: jnp.ndarray  # [B] copies of the round under way still playing
    pick: jnp.ndarray  # [B] the candidate chosen (READY)
    better: jnp.ndarray  # [B] it overrules the first choice (READY)


class Copies(NamedTuple):
    """The pool: copies of the real games playing to their leaves, a slot each."""
    s: State
    log: TurnLog
    places: jnp.ndarray
    in_game: jnp.ndarray
    seat: jnp.ndarray  # the searching seat
    turn0: jnp.ndarray  # its game's turn when the search began
    key: jnp.ndarray  # [P, 2]
    owner: jnp.ndarray  # the real row on this device
    cand: jnp.ndarray  # the candidate
    copy: jnp.ndarray  # the copy's index in the search
    active: jnp.ndarray
    fresh: jnp.ndarray  # its first move, the candidate's, still to play
    first: jnp.ndarray  # [P, 5]


class Carry(NamedTuple):
    real: Real
    pool: Copies


class Tally(NamedTuple):
    """By kind (`KINDS`' values): decisions searched, overruled, skipped; then the copies launched for
    candidates, the trunk rows of the real games, the rollouts and the leaves, the slot-ticks busy,
    the row-ticks waiting for slots, and the ticks."""
    searched: jnp.ndarray
    overruled: jnp.ndarray
    skipped: jnp.ndarray
    rollouts: jnp.ndarray
    game: jnp.ndarray
    rollout: jnp.ndarray
    leaf: jnp.ndarray
    busy: jnp.ndarray
    waits: jnp.ndarray
    ticks: jnp.ndarray


def decision_kind(o) -> jnp.ndarray:
    """`imitate.decision_kind`."""
    reinforce = jnp.where(o.sets.any(-1), 1, 0)
    return jnp.where(o.kind == KIND_REINFORCE, reinforce,
                     jnp.where(o.kind == KIND_ATTACK, 2, jnp.where(o.kind == KIND_OCCUPY, 3, 4))).astype(I32)


class Search:
    """The searcher over a mesh of devices: the jitted, sharded tick and the host's driver."""

    def __init__(self, board: Board, tables, cfg: SearchConfig, params: dict, raw_params: dict | None = None,
                 raw_greedy: bool = True, dtype=jnp.bfloat16, devices=None, pool: int | None = None):
        self.cfg, self.tables = cfg, tables
        self.loop = Loop(board, tables, [], dtype, devices)
        self.rules, self.forward = self.loop.rules, self.loop.forward
        self.devices = self.loop.devices
        self.clock = net_of_clock(params)
        self.raw_same = raw_params is None
        self.raw_clock = self.clock if raw_params is None else net_of_clock(raw_params)
        self.raw_greedy = raw_greedy
        self.params = params
        self.raw_params = params if raw_params is None else raw_params
        self.width = cfg.r_max or cfg.r
        self.leaf_turns = cfg.leaf_turns()
        self.searchable = jnp.asarray([KIND_NAMES[k] in cfg.kinds for k in range(4)])
        self.pool = pool
        self.run = jax.jit(self._run, static_argnums=(4, 5))

    # --- the network --------------------------------------------------------------------------

    def heads(self, p: dict, reads_clock: bool, s: State, log: TurnLog):
        """`(options, legal, trunk, masked logits, value [n, 6])`."""
        o, legal, (node, slot, glob) = self.loop.view(s, log)
        if reads_clock:
            glob = jnp.concatenate([glob, clock(s.turn, self.cfg.cap)], 1)
        x = self.forward.trunk(p, node, slot, glob)
        logits, value = self.forward.heads_main(p, x)
        return o, legal, x, jnp.where(legal, logits, NEG), value

    def choice(self, p: dict, x, z, keys=None):
        """`(main, amount, masked amount logits, amount legal)`: the first choice, or with `keys`
        (`[n, 2, 2]`, the main's and the amount's) a sample."""
        main = jnp.argmax(z, 1) if keys is None else sample(z, keys[:, 0], False)
        alegal = legal_amount(amount_group(main))
        za = jnp.where(alegal, self.forward.amount_buckets(p, x, main), NEG)
        amount = jnp.argmax(za, 1) if keys is None else sample(za, keys[:, 1], False)
        return main, amount, za, alegal

    def candidates(self, p: dict, x, z, s: State, o, first):
        """`search.Searcher.candidates` in the bucket space: `(moves [E, K, 5], ok [E, K], (main,
        amount, p_main, p_amount) [E, K])`."""
        k = self.cfg.k
        e = z.shape[0]
        rows = jnp.arange(e)
        lp_main = jax.nn.log_softmax(z, 1)
        main0 = jnp.argmax(z, 1)
        if k > 1:
            values, top = jax.lax.top_k(z.at[rows, main0].set(NEG), k - 1)
            mains = jnp.concatenate([main0[:, None], top], 1)
            main_ok = jnp.concatenate([jnp.ones((e, 1), bool), values > NEG], 1)
        else:
            mains, main_ok = main0[:, None], jnp.ones((e, 1), bool)
        km = mains.shape[1]
        ka = min(k, 3)
        amounts, amount_ok, la = [], [], []
        for j in range(km):
            alegal = legal_amount(amount_group(mains[:, j]))
            za = jnp.where(alegal, self.forward.amount_buckets(p, x, mains[:, j]), NEG)
            a0 = jnp.argmax(za, 1)
            if ka > 1:
                _, top_a = jax.lax.top_k(za.at[rows, a0].set(NEG), ka - 1)
                a = jnp.concatenate([a0[:, None], top_a], 1)
            else:
                a = a0[:, None]
            amounts.append(a)
            amount_ok.append(jnp.take_along_axis(alegal, a, 1))
            la.append(jnp.take_along_axis(jax.nn.log_softmax(za, 1), a, 1))
        amounts, amount_ok, la = (jnp.stack(v, 1) for v in (amounts, amount_ok, la))  # [E, km, ka]
        joint = jnp.take_along_axis(lp_main, mains, 1)[:, :, None] + la
        ok = main_ok[:, :, None] & amount_ok
        score = jnp.where(ok, joint, -jnp.inf).reshape(e, km * ka).at[:, 0].set(jnp.inf)
        assert km * ka >= k, (km, ka, k)
        _, pick = jax.lax.top_k(score, k)
        cand_ok = jnp.take_along_axis(ok.reshape(e, -1), pick, 1).at[:, 0].set(True)
        cand_main = jnp.take_along_axis(mains, pick // ka, 1)
        cand_amount = jnp.take_along_axis(amounts.reshape(e, -1), pick, 1)
        moves = jax.vmap(lambda m, a: decode(self.rules, m, a, s, o), in_axes=1, out_axes=1)(cand_main, cand_amount)
        moves = moves.at[:, 0].set(first)
        grid = (cand_main, cand_amount, jnp.exp(jnp.take_along_axis(lp_main, cand_main, 1)),
                jnp.exp(jnp.take_along_axis(la.reshape(e, -1), pick, 1)))
        return moves, cand_ok, grid

    def leaf_reached(self, s: State, seat, turn0):
        if self.cfg.leaf == "own":
            # The turn counter moves with the acting seat, so the searcher acting in a later turn is
            # its next turn, however many seats are out.
            return (s.active == seat) & (s.turn > turn0)
        if self.leaf_turns is not None:
            return s.turn - turn0 >= self.leaf_turns
        return jnp.zeros_like(seat, bool)

    # --- one tick of one device's games and copies ----------------------------------------------

    def copies_tick(self, params: dict, tables, pool: Copies, greedy: bool = False):
        """Every live copy plays a decision, or ends at its leaf: `(pool, finished, result, work)`,
        `result` its score for its searching seat where it `finished`. The network samples, or with
        `greedy` plays its first choice."""
        cfg, rules = self.cfg, self.rules
        s = pool.s
        o, _, x, z, value = self.heads(params, self.clock, s, pool.log)
        won = s.phase == 3
        live = pool.active & ~pool.fresh
        final = live & (won | take(s.eliminated, pool.seat) | (s.turn > cfg.cap))
        real = take(scores(s.players, pool.places, s.eliminated, won, pool.in_game), pool.seat)
        leaf = live & ~final & self.leaf_reached(s, pool.seat, pool.turn0)
        _, slot_of_seat = slots(s)
        finished = final | leaf
        result = jnp.where(final, real, take(value, take(slot_of_seat, pool.seat)))
        moving = pool.active & ~finished
        keys = jax.vmap(lambda k: jax.random.split(k, 3))(pool.key)
        main, amount, _, _ = self.choice(params, x, z, None if greedy else keys[:, 1:])
        moves = jnp.where(pool.fresh[:, None], pool.first, decode(rules, main, amount, s, o))
        after, _ = rules.step(tables, s, moves, ~moving)
        newly_out = after.eliminated & ~s.eliminated
        work = ((moving & ~pool.fresh).sum(), leaf.sum(), pool.active.sum())
        pool = pool._replace(s=after, log=pool.log.update(s, after, moves, moving),
                             places=jnp.where(newly_out, pool.in_game[:, None], pool.places),
                             in_game=pool.in_game - newly_out.sum(1).astype(I32),
                             key=jnp.where(moving[:, None], keys[:, 0], pool.key), active=pool.active & ~finished,
                             fresh=pool.fresh & ~moving)
        return pool, finished, result, work

    def launch(self, real: Real, pool: Copies):
        """The waiting rounds, the longest-waiting first, each given K x R free slots while there are
        enough: `(real, pool, copies launched for candidates)`."""
        cfg = self.cfg
        b, n = real.done.shape[0], pool.active.shape[0]
        k, r = cfg.k, cfg.r
        kr = k * r
        most = min(b, n // kr)
        want = real.status == LAUNCH
        priority = jnp.where(want, real.waited * b + (b - 1 - jnp.arange(b)), -1)
        top, rows = jax.lax.top_k(priority, most)
        free = ~pool.active
        allowed = (top >= 0) & ((jnp.arange(most) + 1) * kr <= free.sum())
        rank = jnp.cumsum(free) - 1
        slot_of_rank = jnp.full(n, n, I32).at[jnp.where(free, rank, n)].set(jnp.arange(n, dtype=I32), mode="drop")
        q = jnp.arange(most * kr)
        j, cand, copy = q // kr, (q % kr) // r, q % r
        row = rows[j]
        go = allowed[j] & real.cand_ok[row, cand]
        slot = jnp.where(go, slot_of_rank[q], n)
        s = jax.tree.map(lambda a: a[row], real.s)
        copy = real.count[row] + copy
        stream = copy_streams(real.base[row], real.decision[row], jnp.zeros_like(cand) if cfg.crn else cand, copy)
        s = s._replace(rng=stream)
        if cfg.hidden == "resample":
            s = resample_hidden(s, s.active, stream)
        key = jax.vmap(lambda k, c, i: jax.random.fold_in(jax.random.fold_in(k, c), i))(real.key[row], cand, copy)
        new = Copies(s, jax.tree.map(lambda a: a[row], real.log), real.places[row], real.in_game[row], s.active,
                     real.s.turn[row], key, row.astype(I32), cand.astype(I32), copy.astype(I32), jnp.ones_like(go),
                     jnp.ones_like(go), real.cand[row, cand])
        pool = jax.tree.map(lambda full, part: full.at[slot].set(part, mode="drop"), pool, new)
        started = jnp.zeros(b, bool).at[jnp.where(allowed, rows, b)].set(True, mode="drop")
        n_ok = real.cand_ok.sum(1).astype(I32)
        real = real._replace(status=jnp.where(started, RUN, real.status),
                             remaining=jnp.where(started, n_ok * r, real.remaining),
                             waited=jnp.where(want & ~started, real.waited + 1, 0))
        return real, pool, (started * n_ok * r).sum(), (want & ~started).sum()

    def tick(self, params: dict, raw_params: dict, tables, c: Carry, record: bool):
        cfg, rules = self.cfg, self.rules
        real = c.real
        b = real.done.shape[0]
        rows = jnp.arange(b)

        # The copies play a decision, and the rounds whose last copy ended are read.
        pool, finished, result, (w_rollout, w_leaf, busy) = self.copies_tick(params, tables, c.pool)
        vals = real.vals.at[pool.owner, pool.cand, pool.copy].add(jnp.where(finished, result, 0.0))
        remaining = real.remaining.at[pool.owner].add(-finished.astype(I32))
        ended = (real.status == RUN) & (remaining == 0)
        count = real.count + jnp.where(ended, cfg.r, 0)
        more = jnp.zeros(b, bool)
        if cfg.r_max is not None:
            more = ended & (count < cfg.r_max) & undecided(vals, count, real.cand_ok, real.same, cfg.z_stop)
        means = jnp.where(real.cand_ok, vals.sum(2) / jnp.maximum(count, 1)[:, None], -jnp.inf)
        best = jnp.argmax(means, 1)
        better = take(means, best) > means[:, 0] + cfg.margin
        pick = jnp.where(better, best, 0)
        better = better & (take_move(real.cand, pick) != real.cand[:, 0]).any(1)
        decided = ended & ~more
        real = real._replace(vals=vals, count=count, remaining=remaining,
                             status=jnp.where(more, LAUNCH, jnp.where(decided, READY, real.status)),
                             pick=jnp.where(decided, pick, real.pick), better=jnp.where(decided, better, real.better))

        # The real games decide.
        s, log = real.s, real.log
        o, legal, x, z, _ = self.heads(params, self.clock, s, log)
        main0, a0, za0, alegal0 = self.choice(params, x, z)
        first = decode(rules, main0, a0, s, o)
        p_first = take(jax.nn.softmax(z, 1), main0) * take(jax.nn.softmax(za0, 1), a0)
        forced = (legal.sum(1) == 1) & (alegal0.sum(1) == 1)
        searchable = self.searchable[o.kind]
        go = searchable & ~forced & (p_first < cfg.skip_mass)
        searching = take(real.searcher, s.active)
        keys = jax.vmap(lambda k: jax.random.split(k, 3))(real.key)
        if self.raw_same:
            rx, rz = x, z
        else:
            _, _, rx, rz, _ = self.heads(raw_params, self.raw_clock, s, log)
        if self.raw_same and self.raw_greedy:
            raw = first
        else:
            raw_main, raw_amount, _, _ = self.choice(raw_params, rx, rz, None if self.raw_greedy else keys[:, 1:])
            raw = decode(rules, raw_main, raw_amount, s, o)
        idle = ~real.done & (real.status == IDLE)
        start = idle & searching & go
        plays = idle & ~start
        ready = ~real.done & (real.status == READY)
        moved = plays | ready
        move = jnp.where(ready[:, None], take_move(real.cand, real.pick), jnp.where(searching[:, None], first, raw))

        cand, cand_ok, (cand_main, cand_amount, p_main, p_amount) = self.candidates(params, x, z, s, o, first)

        def started(new, old):
            return jnp.where(start.reshape(-1, *([1] * (old.ndim - 1))), new, old)
        real = real._replace(
            status=jnp.where(start, LAUNCH, jnp.where(ready, IDLE, real.status)), cand=started(cand, real.cand),
            cand_ok=started(cand_ok, real.cand_ok), same=started((cand == first[:, None, :]).all(2), real.same),
            cand_main=started(cand_main, real.cand_main), cand_amount=started(cand_amount, real.cand_amount),
            p_main=started(p_main, real.p_main), p_amount=started(p_amount, real.p_amount),
            vals=started(jnp.zeros_like(real.vals), real.vals), count=started(jnp.zeros_like(real.count), real.count))
        rec = self.record(real, s, log, o, ready, plays & searching & ~go & ~forced, searchable, main0, a0, move) \
            if record else None

        # The waiting rounds take the free slots, then the real games play their moves.
        real, pool, rollouts, waits = self.launch(real, pool)
        after, _ = rules.step(tables, s, move, ~moved)
        newly_out = after.eliminated & ~s.eliminated
        ended_game = moved & ((after.phase == 3) | (after.turn > cfg.cap))
        real = real._replace(s=after, log=log.update(s, after, move, moved),
                             done=real.done | ended_game, key=jnp.where(moved[:, None], keys[:, 0], real.key),
                             places=jnp.where(newly_out, real.in_game[:, None], real.places),
                             in_game=real.in_game - newly_out.sum(1).astype(I32), decision=real.decision + moved)

        kind = o.kind

        def by_kind(mask):
            return jnp.stack([(mask & (kind == k)).sum() for k in range(4)])
        game_rows = idle.sum() + (0 if self.raw_same else (idle & ~searching).sum())
        tally = Tally(by_kind(ready), by_kind(ready & real.better), by_kind(idle & searching & searchable & ~go), rollouts,
                      game_rows, w_rollout, w_leaf, busy, waits, jnp.ones((), I32))
        return Carry(real, pool), tally, rec

    def record(self, real: Real, s: State, log: TurnLog, o, searched, skipped, searchable, main0, a0, move) -> dict:
        """What `record.py` keeps of this tick's decisions of searching seats, with `source` −1 on
        every other row."""
        k = self.cfg.k
        b = searched.shape[0]
        one = jnp.zeros((b, k), bool).at[:, 0].set(True)
        means = jnp.where(real.cand_ok, real.vals.sum(2) / jnp.maximum(real.count, 1)[:, None], 0.0)

        def pick(mine, theirs):
            return jnp.where(searched.reshape(-1, *([1] * (mine.ndim - 1))), mine, theirs)
        source = jnp.where(searched, 0, jnp.where(skipped, jnp.where(searchable, 1, 2), -1))
        return {
            "state": {name: getattr(s, name) for name in State._fields if name not in ("rng", "deck")},
            "log": {"placed_on": log.placed_on, "attacks": log.attacks, "captured": log.captured},
            "decision_kind": decision_kind(o), "decision": real.decision, "source": source,
            "cand_main": pick(real.cand_main, jnp.where(one, main0[:, None], 0)),
            "cand_amount": pick(real.cand_amount, jnp.where(one, a0[:, None], 0)),
            "cand_ok": pick(real.cand_ok, one), "mean": pick(means, jnp.zeros_like(means)),
            "count": pick(jnp.where(real.cand_ok, real.count[:, None], 0), jnp.zeros((b, k), I32)),
            "vals": pick(jnp.where(real.cand_ok[:, :, None], real.vals, 0.0), jnp.zeros_like(real.vals)),
            "same_move": pick(real.same, one), "p_main": pick(real.p_main, jnp.zeros_like(real.p_main)),
            "p_amount": pick(real.p_amount, jnp.zeros_like(real.p_amount)),
            "chosen": jnp.where(searched & real.better, real.pick, 0), "overruled": searched & real.better,
            "move": move,
        }

    def _run(self, params: dict, raw_params: dict, tables, carry: Carry, ticks: int, record: bool):
        def local(params, raw_params, tables, carry):
            def body(carry, _):
                carry, tally, rec = self.tick(params, raw_params, tables, carry, record)
                return carry, (tally, rec)
            carry, (tallies, recs) = jax.lax.scan(body, carry, None, length=ticks)
            return carry, jax.tree.map(lambda t: t.sum(0)[None], tallies), recs

        return jax.shard_map(local, mesh=self.loop.mesh, in_specs=(P(), P(), P(), P("b")),
                             out_specs=(P("b"), P("b"), P(None, "b")))(params, raw_params, tables, carry)

    # --- the host's side ------------------------------------------------------------------------

    def start(self, seeds: list[str], players, searcher: np.ndarray, index: np.ndarray, seed: int | None = None,
              rows: int = 0) -> Carry:
        """Fresh deals of `seeds` (game `index[i]` each, which with `seed`, by default the config's,
        keys its draws), each with its `players` and searching seats `searcher [G, 6]`, padded with
        games that never play to `rows` and to a whole number of rows a device."""
        cfg, d = self.cfg, len(self.devices)
        n = len(seeds)
        seed = cfg.seed if seed is None else seed
        pad = max(rows, n) - n
        pad += (-(n + pad)) % d
        b = n + pad
        players = np.broadcast_to(np.asarray(players, np.int32), (n,))
        seeds = list(seeds) + [seeds[0]] * pad
        players = np.concatenate([players, np.full(pad, players[0], np.int32)])
        searcher = np.concatenate([np.asarray(searcher, bool), np.zeros((pad, MAX_SEATS), bool)])
        index = np.concatenate([np.asarray(index), np.zeros(pad, np.int64)]).astype(np.uint32)
        s = self.loop.deal(seed_states(seeds), jnp.asarray(players))
        k, w = cfg.k, self.width
        zeros = jnp.zeros(b, I32)
        real = Real(s, TurnLog.empty(b), jnp.arange(b) >= n,
                    jax.vmap(lambda i: jax.random.fold_in(jax.random.PRNGKey(seed), i))(jnp.asarray(index)),
                    jnp.ones((b, MAX_SEATS), I32), jnp.asarray(players), zeros,
                    jnp.asarray(np.array([game_base(x) for x in seeds], np.uint32)), jnp.asarray(searcher), zeros, zeros,
                    jnp.zeros((b, k, 5), I32), jnp.zeros((b, k), bool), jnp.zeros((b, k), bool), jnp.zeros((b, k), I32),
                    jnp.zeros((b, k), I32), jnp.zeros((b, k), F32), jnp.zeros((b, k), F32), jnp.zeros((b, k, w), F32),
                    zeros, zeros, zeros, jnp.zeros(b, bool))
        per = self.pool or (b // d) * k * cfg.r
        assert per >= k * cfg.r, f"--pool {per} holds no search's {k} x {cfg.r} copies"
        size = per * d
        filler = jax.tree.map(lambda a: jnp.broadcast_to(a[:1], (size, *a.shape[1:])), s)
        none = jnp.zeros(size, I32)
        pool = Copies(filler, TurnLog.empty(size), jnp.ones((size, MAX_SEATS), I32), none, none, none,
                      jnp.zeros((size, 2), U32), none, none, none, jnp.zeros(size, bool), jnp.zeros(size, bool),
                      jnp.zeros((size, 5), I32))
        return jax.device_put(Carry(real, pool), self.loop.rows)

    def play(self, carry: Carry, chunk: int = 64, progress: bool = False, on_chunk=None, totals: dict | None = None,
             record: bool = False) -> tuple[Carry, dict]:
        """Ticks until every game is over: the carry and the tallies summed over the devices (going on
        from `totals`). `on_chunk(carry, totals, recs)` is called after every chunk of ticks."""
        totals = totals or empty_totals()
        started = time.time() - totals["wall"]
        while not bool(np.asarray(carry.real.done).all()):
            carry, tally, recs = self.run(self.params, self.raw_params, self.tables, carry, chunk, record)
            add(totals, tally)
            totals["wall"] = time.time() - started
            if progress:
                real = carry.real
                done = np.asarray(real.done)
                print(f"  tick {totals['ticks']}: {int((~done).sum())} games running, turn {int(np.asarray(real.s.turn).max())}, "
                      f"{sum(totals['searched'].values())} searched, pool {totals['busy'] / max(totals['ticks'] * pool_size(carry), 1):.0%} busy, "
                      f"{totals['wall']:.0f}s", flush=True)
            if on_chunk is not None:
                on_chunk(carry, totals, recs)
        return carry, totals


def pool_size(carry: Carry) -> int:
    return int(carry.pool.active.shape[0])


def take_move(cand, pick):
    """`cand [B, K, 5]` at each row's `pick`."""
    return jnp.take_along_axis(cand, pick[:, None, None], 1)[:, 0]


def net_of_clock(params: dict) -> bool:
    from ..selfplay.obs import GLOBAL
    return params["glob_in.weight"].shape[1] > GLOBAL


def empty_totals() -> dict:
    return {"searched": {k: 0 for k in KINDS}, "overruled": {k: 0 for k in KINDS}, "skipped": {k: 0 for k in KINDS},
            "rollouts": 0, "work": {"game": 0, "rollout": 0, "leaf": 0}, "busy": 0, "waits": 0, "ticks": 0, "wall": 0.0}


def add(totals: dict, tally: Tally) -> None:
    t = jax.tree.map(lambda x: np.asarray(x).astype(np.int64).sum(0), tally)
    for name in ("searched", "overruled", "skipped"):
        for kind, v in enumerate(getattr(t, name)):
            totals[name][KIND_NAMES[kind]] += int(v)
    totals["rollouts"] += int(t.rollouts)
    for name in ("game", "rollout", "leaf"):
        totals["work"][name] += int(getattr(t, name))
    totals["busy"] += int(t.busy)
    totals["waits"] += int(t.waits)
    totals["ticks"] += int(t.ticks) // len(np.asarray(tally.ticks))


def outcome(carry: Carry, n: int) -> dict:
    """The first `n` rows' winners (−1 capped), turns and every seat's score (`env.scores`)."""
    real = carry.real
    s = real.s
    won = s.phase == 3
    out = {"winner": jnp.where(won, s.winner, -1), "turns": s.turn,
           "scores": scores(s.players, real.places, s.eliminated, won, real.in_game)}
    return {k: np.array(v)[:n] for k, v in out.items()}


# --- the reading ---------------------------------------------------------------------------------


def interleave(spans: list[tuple[str, slice]], total: int) -> np.ndarray:
    """A row order that deals the mixtures' games round-robin, so every device holds its share of
    each (a one-out game, four seats searching, is the dearest)."""
    lists = [list(range(total))[rows] for _, rows in spans]
    order = []
    for i in range(max(len(x) for x in lists)):
        order += [x[i] for x in lists if i < len(x)]
    return np.asarray(order)


class SaveFile:
    """A reading's place, `<out>.resume.npz` beside it: the carry's arrays, and in `meta` what the run
    was asked, the readings already finished and the tallies of the one under way."""

    def __init__(self, path: str, every: float, key: dict):
        self.path, self.every, self.key = path, every, key
        self.last = time.time()
        self.readings: list[dict] = []

    def due(self) -> bool:
        return time.time() - self.last >= self.every

    def save(self, carry: Carry, totals: dict) -> None:
        leaves = jax.tree.leaves(carry)
        meta = json.dumps({"key": self.key, "readings": self.readings, "totals": totals})
        tmp = self.path + ".tmp.npz"
        np.savez(tmp, meta=np.asarray(meta), **{f"a{i}": np.asarray(x) for i, x in enumerate(leaves)})
        os.replace(tmp, self.path)
        self.last = time.time()

    def load(self, like: Carry, sharding) -> tuple[dict, Carry]:
        with np.load(self.path) as z:
            meta = json.loads(str(z["meta"]))
            leaves = [z[f"a{i}"] for i in range(len(z.files) - 1)]
        differ = {k for k in self.key.keys() | meta["key"].keys() if self.key.get(k) != meta["key"].get(k)}
        assert not differ, f"{self.path} was saved by a run asked otherwise: {sorted(differ)}"
        treedef = jax.tree.structure(like)
        for a, b in zip(leaves, jax.tree.leaves(like)):
            assert a.shape == b.shape and a.dtype == b.dtype, (a.shape, a.dtype, b.shape, b.dtype)
        return meta, jax.device_put(jax.tree.unflatten(treedef, [jnp.asarray(x) for x in leaves]), sharding)


def reading(board, tables, cfg: SearchConfig, params: dict, raw_params: dict | None, games: int, mixtures: list[str],
            raw: str, players: int = 5, dtype=jnp.bfloat16, devices=None, pool: int | None = None, chunk: int = 64,
            progress: bool = False, saver: SaveFile | None = None, resume: dict | None = None) -> dict:
    seeds, searcher, spans = seating(mixtures, games, players)
    searcher = searcher.numpy()
    order = interleave(spans, len(seeds))
    search = Search(board, tables, cfg, params, raw_params, raw == "argmax", dtype, devices, pool)
    carry = search.start([seeds[i] for i in order], players, searcher[order], order)
    totals = None
    if resume is not None:
        meta, carry = resume["load"](carry, search.loop.rows)
        totals = meta["totals"]

    def save(carry, totals, recs):
        if saver is not None and saver.due():
            saver.save(carry, totals)
    carry, totals = search.play(carry, chunk, progress, save, totals)
    result = outcome(carry, len(seeds))
    winner = np.empty(len(seeds), np.int64)
    winner[order] = result["winner"]
    out = {"raw": raw}
    for name, rows in spans:
        w = winner[rows]
        decisive = w >= 0
        won = searcher[rows][decisive, w[decisive]]
        d, wins = int(decisive.sum()), int(won.sum())
        par = 1 / players if name == "one-in" else (players - 1) / players
        lo, hi = wilson(wins, d)
        out[name] = {"win": round(wins / max(d, 1), 4), "par": round(par, 4), "interval": (max(0.0, lo), min(1.0, hi)),
                     "decisive": d, "capped": int((~decisive).sum()), "games": int(w.shape[0])}
    searched = sum(totals["searched"].values())
    out["searched"] = {name: {"searched": totals["searched"][name], "overruled": totals["overruled"][name],
                              "overruled_share": round(totals["overruled"][name] / max(totals["searched"][name], 1), 4),
                              "skipped": totals["skipped"][name]} for name in KINDS if name in cfg.kinds}
    out["overruled_share"] = round(sum(totals["overruled"].values()) / max(searched, 1), 4)
    out["rollouts_per_search"] = round(totals["rollouts"] / max(searched, 1), 2)
    work = totals["work"]
    out["work"] = {**work, "total": sum(work.values()), "per_game": round(sum(work.values()) / len(seeds), 1),
                   "per_search": round((work["rollout"] + work["leaf"]) / max(searched, 1), 1)}
    out["pool"] = pool_report(carry, totals, len(search.devices))
    out["wall_s"] = round(totals["wall"], 1)
    out["rollout_decisions_per_s"] = round(work["rollout"] / max(totals["wall"], 1e-9))
    return out


def pool_report(carry: Carry, totals: dict, devices: int) -> dict:
    size = pool_size(carry)
    rows = int(carry.real.done.shape[0])
    return {"slots_per_device": size // devices, "ticks": totals["ticks"],
            "busy": round(totals["busy"] / max(totals["ticks"] * size, 1), 4),
            "row_ticks_waiting_for_slots": round(totals["waits"] / max(totals["ticks"] * rows, 1), 4)}


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--ckpt", required=True)
    p.add_argument("--k", type=int, default=4)
    p.add_argument("--r", type=int, default=8)
    p.add_argument("--leaf", default="own", help="own (the searcher's next decision of a later turn), turn, turns:N or end")
    p.add_argument("--kinds", default="reinforce,attack", help="decision kinds searched, comma-separated, or all")
    p.add_argument("--skip-mass", type=float, default=0.95,
                   help="a first choice with this much probability or more isn't searched (0: search nothing, the control)")
    p.add_argument("--margin", type=float, default=0.02, help="how far a candidate's mean must beat the first choice's")
    p.add_argument("--r-max", type=int, default=None,
                   help="with --z-stop, an undecided decision's candidates get rounds of --r more copies, up to this many")
    p.add_argument("--z-stop", type=float, default=None, help="with --r-max, the |z| of the best rival's gap that decides")
    p.add_argument("--hidden", default="resample", choices=["resample", "real"])
    p.add_argument("--crn", action=argparse.BooleanOptionalAction, default=True,
                   help="candidates share each copy index's stream and deal (common random numbers)")
    p.add_argument("--games", type=int, default=1024, help="games per mixture")
    p.add_argument("--mixtures", default="one-in,one-out")
    p.add_argument("--raw", default="argmax", help="how raw seats play: argmax, sample, or both comma-separated")
    p.add_argument("--raw-ckpt", default="", help="the network the raw seats play (default: --ckpt's)")
    p.add_argument("--cap", type=int, default=600, help="the turn cap in player-turns")
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--pool", type=int, default=None, help="copy slots a device (default: its rows' K x R)")
    p.add_argument("--ticks", type=int, default=64, help="ticks a compiled run plays between the host's checks")
    p.add_argument("--tables", default=None, help="a blitz table's path prefix (default: the largest present)")
    p.add_argument("--f32", action="store_true", help="the network in float32 (default bfloat16)")
    p.add_argument("--chips", type=int, default=0, help="play on the first this many devices (0: all)")
    p.add_argument("--progress", action="store_true")
    p.add_argument("--out", default="")
    p.add_argument("--save-minutes", type=float, default=10,
                   help="with --out, the run's place is saved beside it (<out>.resume.npz) this often")
    p.add_argument("--resume", action="store_true", help="go on from the place saved beside --out")
    return p


def config_of(args: argparse.Namespace) -> SearchConfig:
    kinds = tuple(KINDS) if args.kinds == "all" else tuple(x for x in args.kinds.split(",") if x)
    return SearchConfig(k=args.k, r=args.r, leaf=args.leaf, kinds=kinds, skip_mass=args.skip_mass, margin=args.margin,
                        hidden=args.hidden, crn=args.crn, cap=args.cap, bf16=not args.f32, check=False, seed=args.seed,
                        r_max=args.r_max, z_stop=args.z_stop)


def session_devices(chips: int) -> list:
    devices = jax.devices()
    assert chips <= len(devices), f"--chips {chips} of {len(devices)}"
    return devices[:chips or None]


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    assert args.out or not args.resume, "--resume reads the place saved beside --out: name it"
    cfg = config_of(args)
    mixtures = [m for m in args.mixtures.split(",") if m]
    assert all(m in MIXTURES for m in mixtures), mixtures
    raws = [r for r in args.raw.split(",") if r]
    assert all(r in ("argmax", "sample") for r in raws), raws
    board = Board.load("cpu")
    tables = load_tables(args.tables)
    devices = session_devices(args.chips)
    _, params = net_of(args.ckpt, True)
    raw_params = net_of(args.raw_ckpt, True)[1] if args.raw_ckpt else None
    out = {"ckpt": args.ckpt, "raw_ckpt": args.raw_ckpt or args.ckpt, "engine": "jax", "device": str(devices[0]),
           "devices": len(devices), "config": asdict(cfg), "games": args.games, "mixtures": mixtures, "readings": [],
           "leaf_note": OWN_LEAF if cfg.leaf == "own" else OTHER_LEAF.format(leaf=cfg.leaf)}
    if cfg.hidden == "real":
        out["warning"] = "hidden=real: copies hold the real other hands and deck order (optimistic)"
    saver, saved = None, None
    if args.out:
        asked = {k: v for k, v in vars(args).items() if k not in ("progress", "out", "save_minutes", "resume", "ticks")}
        key = {**asked, "devices": len(devices), "ckpt_sha": file_digest(args.ckpt),
               "raw_ckpt_sha": file_digest(args.raw_ckpt) if args.raw_ckpt else ""}
        saver = SaveFile(args.out + ".resume.npz", args.save_minutes * 60, key)
        if args.resume:
            saved = saver
            with np.load(saver.path) as z:
                saver.readings = out["readings"] = json.loads(str(z["meta"]))["readings"]
            print(f"resuming from {saver.path}: {len(saver.readings)} readings done", flush=True)
        else:
            assert not os.path.exists(saver.path), \
                f"{saver.path} holds a stopped run: --resume to go on with it, or delete it to start again"
            saver.readings = out["readings"]
    for i, raw in enumerate(raws):
        if i < len(out["readings"]):
            assert out["readings"][i]["raw"] == raw, (out["readings"][i]["raw"], raw)
            continue
        resume = {"load": saved.load} if saved is not None and i == len(saved.readings) else None
        out["readings"].append(reading(board, tables, cfg, params, raw_params, args.games, mixtures, raw,
                                       dtype=jnp.float32 if args.f32 else jnp.bfloat16, devices=devices, pool=args.pool,
                                       chunk=args.ticks, progress=args.progress, saver=saver, resume=resume))
    print(json.dumps(out, indent=1))
    print_table(out)
    for r in out["readings"]:
        p = r["pool"]
        print(f"    pool: {p['slots_per_device']} slots a device, {p['busy']:.0%} busy over {p['ticks']} ticks; "
              f"rows waiting for slots {p['row_ticks_waiting_for_slots']:.1%}; "
              f"{r['rollout_decisions_per_s']:,} rollout decisions a second")
    if args.out:
        with open(args.out, "w") as f:
            f.write(json.dumps(out, indent=1) + "\n")
        if os.path.exists(saver.path):
            os.remove(saver.path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
