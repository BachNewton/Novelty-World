"""The PPO trainer's targets (`selfplay/ppo.py`'s `advantages`, `Carry` and `Outcomes`) in JAX, for
the trainer on the TPU (`ppo.py` in this folder): the same estimator, on a buffer of the same layout,
number for number.

**The buffer** is `selfplay/env.py`'s, by name: per tick and row (`[T, B]`), the acting seat
(`active`) and its game's player-turn (`turn`), whether the learner decided there (`learner`) and
its slot-0 value (`value`), whether the game ended there (`ended`) with its seats' scores (`reward`,
`[T, B, 6]`) and which of them a cap cut short (`truncated`), and the game it belongs to
(`game_id`). Each function works on any set of rows, every row on its own, so the trainer runs it on
each device's rows inside `shard_map` and a test runs it on PyTorch's whole buffer.

**A sample** is a buffer step `(t, b)`, or with the carry a held decision as step `T + seat`, as in
`Carry.at`: the trainer's tables stack the buffer's `[T, B]` and the carry's `[6, B]` along the
first axis.

**The outcome store** keeps a fixed number of entries per device (the trainer's `--outcome-store`
split over its devices), each waiting on a game of a row of that device, and overwrites a device's
oldest entries when it is full. Its random draws are given to it (`u`), so it changes no game.
"""

from typing import NamedTuple

import jax
import jax.numpy as jnp

from ..board import MAX_SEATS

F32 = jnp.float32
I32 = jnp.int32
SEATS = jnp.arange(MAX_SEATS)


def at_seat(x: jnp.ndarray, seat: jnp.ndarray) -> jnp.ndarray:
    """`x[b, seat[b]]` of a `[B, 6]` array."""
    return jnp.take_along_axis(x, seat[:, None], axis=1)[:, 0]


def by_slot(values: jnp.ndarray, seat_of_slot: jnp.ndarray) -> jnp.ndarray:
    """`[N, 6]` by seat → by slot, 0 where the slot is absent (`ppo.by_slot`)."""
    out = jnp.take_along_axis(values, jnp.maximum(seat_of_slot, 0), axis=1)
    return jnp.where(seat_of_slot >= 0, out, 0.0)


class Carry(NamedTuple):
    """Each learner seat's pending decision (`ppo.Carry`): `fields` the sample's fields by name,
    `[6, B, ...]`, `held` and `age` `[6, B]`."""
    fields: dict
    held: jnp.ndarray
    age: jnp.ndarray


def empty_carry(fields: dict) -> Carry:
    """A carry holding nothing, its fields shaped as the buffer's `[T, B, ...]` ones."""
    zeros = {name: jnp.zeros((MAX_SEATS, *x.shape[1:]), x.dtype) for name, x in fields.items()}
    batch = next(iter(fields.values())).shape[1]
    return Carry(zeros, jnp.zeros((MAX_SEATS, batch), bool), jnp.zeros((MAX_SEATS, batch), I32))


def advantages(buf: dict, carry: Carry, lam: float, lam_turn: float | None) -> dict:
    """`ppo.advantages` with the carry (`--bootstrap carry`), without shaping: GAE over each seat's
    chain of learner decisions, a link decaying by `lam` inside a turn and by `lam_turn` (when given)
    across a turn's end; a chain still open at the rollout's end held back (`hold`), a held decision
    whose successor this rollout reached completed (`complete`), a cut seat's last decision ending
    its chain untrained, and the outcome targets (`mc`, `mc_ok`) of games that ended. Every `[T + 6,
    B]` output is the buffer's steps, then the held decisions by seat."""
    batch = buf["ended"].shape[1]

    def link(turn, next_turn):
        return lam if lam_turn is None else jnp.where(turn == next_turn, lam, lam_turn)

    def body(c, x):
        next_v, next_a, next_turn, pending, final, final_ok, open_, cut = c
        ended, reward, truncated, a, v, mine, turn = x
        e = ended[:, None]
        cut = jnp.where(e, truncated, cut)
        next_v = jnp.where(e, 0.0, next_v)
        next_a = jnp.where(e, 0.0, next_a)
        pending = jnp.where(e, reward, pending)
        final = jnp.where(e, reward, final)
        final_ok = jnp.where(ended, ~truncated.any(1), final_ok)
        delta = at_seat(pending, a) + at_seat(next_v, a) - v
        advantage = delta + link(turn, at_seat(next_turn, a)) * at_seat(next_a, a)
        # Only the learner's own decisions are links in a seat's chain; other rows pass through.
        mine_at = (SEATS[None, :] == a[:, None]) & mine[:, None]
        open_ = open_ & ~e
        last = mine & at_seat(open_, a)
        advantage = jnp.where(last, 0.0, advantage)
        open_ = open_ & ~mine_at
        last_cut = mine & at_seat(cut, a)
        advantage = jnp.where(last_cut, 0.0, advantage)
        cut = cut & ~mine_at
        next_v = jnp.where(mine_at, v[:, None], next_v)
        next_a = jnp.where(mine_at, advantage[:, None], next_a)
        next_turn = jnp.where(mine_at, turn[:, None], next_turn)
        pending = jnp.where(mine_at, 0.0, pending)
        return (next_v, next_a, next_turn, pending, final, final_ok, open_, cut), (advantage, last, last_cut, final, final_ok)

    zeros = jnp.zeros((batch, MAX_SEATS), F32)
    init = (zeros, zeros, jnp.zeros((batch, MAX_SEATS), buf["turn"].dtype), zeros, zeros, jnp.zeros(batch, bool),
            jnp.ones((batch, MAX_SEATS), bool), jnp.zeros((batch, MAX_SEATS), bool))
    xs = tuple(buf[k] for k in ("ended", "reward", "truncated", "active", "value", "learner", "turn"))
    (next_v, next_a, next_turn, pending, final, final_ok, open_, cut), (adv, hold, cut_last, mc, mc_ok) = \
        jax.lax.scan(body, init, xs, reverse=True)

    # The held decisions: at step 0 each one's game is still the row's, so the chain's state there
    # (by seat, `[B, 6]`, turned to `[6, B]`) is what follows it.
    complete = carry.held & ~open_.T & ~cut.T
    v_c = carry.fields["value"]
    adv_c = pending.T + next_v.T - v_c + link(carry.fields["turn"], next_turn.T) * next_a.T
    adv_c = jnp.where(complete, adv_c, 0.0)
    return {"adv": jnp.concatenate([adv, adv_c]), "ret": jnp.concatenate([adv + buf["value"], adv_c + v_c]),
            "mc": jnp.concatenate([mc, jnp.broadcast_to(final[None], (MAX_SEATS, *final.shape))]),
            "mc_ok": jnp.concatenate([mc_ok, jnp.broadcast_to(final_ok[None], (MAX_SEATS, batch))]),
            "train": jnp.concatenate([buf["learner"] & ~hold & ~cut_last, complete]), "hold": hold,
            "complete": complete, "cut": carry.held & cut.T}


def hold(carry: Carry, fields: dict, active: jnp.ndarray, targets: dict) -> tuple[Carry, dict]:
    """`Carry.hold`: drops the decisions just trained and those a cut left with no successor, ages
    the rest and holds this rollout's newly pending ones (`fields` the buffer's, `[T, B, ...]`).
    Returns the carry and its readings, with `twice`, the rows where a seat would hold two pending
    decisions at once, which the caller refuses."""
    trained = targets["complete"]
    ages = jnp.where(trained, carry.age, 0)
    readings = {"carried": targets["hold"].sum(), "carried_trained": trained.sum(), "carried_age_sum": ages.sum(),
                "carried_age_max": ages.max()}
    held = carry.held & ~(trained | targets["cut"])
    age = carry.age + held
    batch = active.shape[1]
    # The newly held decision of each seat and row, at most one: the step it was taken at.
    new = targets["hold"][None] & (active[None] == SEATS[:, None, None])
    has = new.any(1)
    step = jnp.argmax(new, 1)
    rows = jnp.arange(batch)[None, :]
    out = {name: jnp.where(has.reshape(*has.shape, *([1] * (x.ndim - 2))), x[step, rows], carry.fields[name])
           for name, x in fields.items()}
    readings["twice"] = (held & has).sum()
    return Carry(out, held | has, jnp.where(has, 1, age)), readings


class Store(NamedTuple):
    """`ppo.Outcomes`' entries on one device: each a decision's `fields`, its row, acting seat and
    game, its target once ready, the rollout it was taken in, its insertion order; and the store's
    counts of rollouts and insertions (`[1]`, one per device)."""
    fields: dict
    row: jnp.ndarray
    seat: jnp.ndarray
    game: jnp.ndarray
    target: jnp.ndarray
    born: jnp.ndarray
    order: jnp.ndarray
    used: jnp.ndarray
    ready: jnp.ndarray
    rollouts: jnp.ndarray
    inserted: jnp.ndarray


def empty_store(fields: dict, capacity: int) -> Store:
    """An empty store of `capacity` entries, its fields shaped as the buffer's `[T, B, ...]` ones."""
    def zeros(dtype):
        return jnp.zeros(capacity, dtype)
    return Store({name: jnp.zeros((capacity, *x.shape[2:]), x.dtype) for name, x in fields.items()},
                 zeros(I32), zeros(I32), zeros(I32), zeros(F32), zeros(I32), zeros(I32), zeros(bool), zeros(bool),
                 jnp.zeros(1, I32), jnp.zeros(1, I32))


def store(st: Store, fields: dict, buf: dict, u: jnp.ndarray, share: float) -> tuple[Store, jnp.ndarray]:
    """`Outcomes.store`: the learner decisions whose draw `u [T, B]` falls under `share` copied in,
    in the buffer's order (steps, then rows); past the capacity the earliest are dropped, and a full
    store overwrites its oldest entries. Returns the store and how many were dropped."""
    T, B = buf["learner"].shape
    capacity = st.used.shape[0]
    take = (buf["learner"] & (u < share)).reshape(-1)
    n = take.sum()
    rank = jnp.cumsum(take) - 1
    first = jnp.maximum(n - capacity, 0)
    kept = take & (rank >= first)
    count = n - first
    # Free slots first, in slot order, then the used ones, oldest first.
    slots = jnp.lexsort((jnp.where(st.used, st.order, jnp.arange(capacity)), st.used))
    over = jnp.maximum(count - (~st.used).sum(), 0)
    j = rank - first
    slot = jnp.where(kept, slots[jnp.clip(j, 0, capacity - 1)], capacity)

    def put(field, values):
        return field.at[slot].set(values.reshape(T * B, *values.shape[2:]), mode="drop")
    rollouts = st.rollouts + 1
    flat_rows = jnp.broadcast_to(jnp.arange(B, dtype=I32)[None], (T, B))
    st = Store({name: put(st.fields[name], x) for name, x in fields.items()},
               put(st.row, flat_rows), put(st.seat, buf["active"].astype(I32)), put(st.game, buf["game_id"].astype(I32)),
               st.target, put(st.born, jnp.broadcast_to(rollouts[0], (T, B))),
               put(st.order, (st.inserted[0] + j).reshape(T, B).astype(I32)), put(st.used, jnp.ones((T, B), bool)),
               put(st.ready, jnp.zeros((T, B), bool)), rollouts, st.inserted + count)
    return st, first + over


def resolve(st: Store, buf: dict) -> tuple[Store, jnp.ndarray]:
    """`Outcomes.resolve`: every waiting entry whose game ended in the rollout made ready, its target
    its seat's score there, and one whose seat the cap cut short released untrained. A row's k-th
    end in the rollout ends the game it began the rollout in plus k. Returns the store and the
    count of entries waiting on a game their row ended before this rollout, which the caller refuses."""
    ended = buf["ended"]
    waiting = st.used & ~st.ready
    k = st.game - buf["game_id"][0][st.row]
    early = (waiting & (k < 0)).sum()
    now = waiting & (k < ended.sum(0)[st.row])
    count = jnp.cumsum(ended, 0)
    tick = jnp.argmax(ended[:, st.row] & (count[:, st.row] == (k + 1)[None]), 0)
    final = buf["reward"][tick, st.row, st.seat]
    unfinished = now & buf["truncated"][tick, st.row, st.seat]
    now = now & ~unfinished
    st = st._replace(used=st.used & ~unfinished, ready=(st.ready & ~unfinished) | now,
                     target=jnp.where(now, final, st.target))
    return st, early


def release_ready(st: Store) -> Store:
    """The ready entries leave the store: an update has trained them."""
    return st._replace(used=st.used & ~st.ready, ready=jnp.zeros_like(st.ready))
