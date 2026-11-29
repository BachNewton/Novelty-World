"""GD's choice helpers (`bots/gd_choice.py`) and its choice of set (`bots/gd_cards.py`), and the
bot's own random stream.

GD's `random()` is `createRng(seed).next()` from each decision's seed. mulberry32's state only
adds a constant each step, so the k-th draw of a stream is read directly from its seed: a
decision's draws are numbered in the order the TypeScript makes them, and each is read by its
number. A draw is kept as the 32 bits t behind r = t / 2^32, so `randomRange`'s ⌊r·n⌋ is the exact
integer ⌊t·n / 2^32⌋ in either float type, and never reaches n.
"""

import jax.numpy as jnp

from ..engine import _compact
from ..rng import GOLDEN, below, next_bits
from .data import BotData
from .numeric import I32, NONE, arange, count, div, exact, first_true, real, round_half_even

# `GetIterativeArray` never lists more than 100 amounts.
AMOUNTS = 100


def draw(seed: jnp.ndarray, k) -> jnp.ndarray:
    """The k-th `random()` (from 0) of each stream `seed [B]` uint32, as its 32 bits t (uint32);
    `k` is a number, `[B]` or `[B, N]`, and t has `k`'s shape after the batch."""
    k = jnp.asarray(k).astype(jnp.uint32)
    lanes = seed.reshape(-1, *([1] * max(0, k.ndim - 1)))
    t, _ = next_bits(lanes + k * jnp.uint32(GOLDEN))
    return t


def unit(t: jnp.ndarray) -> jnp.ndarray:
    """The draw r in [0, 1) as a float: t / 2^32 exactly in float64; in float32 its top 24 bits,
    which can't round up to 1."""
    if exact():
        return real(t) * 2.0**-32
    return real(t >> 8) * 2.0**-24


def get_choice(scores: jnp.ndarray, candidates: jnp.ndarray, rank: jnp.ndarray | None = None) -> tuple[jnp.ndarray, jnp.ndarray]:
    """`getChoice` over each row's candidates `[B, N]`, visited in column order or by `rank` (each
    candidate's place in GD's order, distinct): the first scoring the row's highest score above 0,
    else the first scoring NaN. Returns the column (0 where none) and whether there is one."""
    if rank is None:
        rank = jnp.broadcast_to(arange(scores.shape[-1]), scores.shape)
    positive = candidates & (scores > 0)
    top = jnp.where(positive, scores, -jnp.inf).max(-1, keepdims=True)
    best = jnp.where(positive & (scores == top), rank, NONE).min(-1, keepdims=True)
    nan = jnp.where(candidates & jnp.isnan(scores), rank, NONE).min(-1, keepdims=True)
    chosen = jnp.where(best < NONE, best, nan)
    return first_true(candidates & (rank == chosen))


def iterative_array(start: jnp.ndarray, end: jnp.ndarray) -> tuple[jnp.ndarray, jnp.ndarray, jnp.ndarray]:
    """`iterativeArray(start, end)` per row: the amounts `[B, 100]`, which of them are listed, and
    the variance `[B]`."""
    diff = end - start
    i = arange(AMOUNTS)[None, :]
    every = (diff + 1 <= AMOUNTS)[:, None]
    step = div(diff, 99)
    spread = round_half_even(real(i) * step[:, None]).astype(I32) + start[:, None]
    spread = spread.at[:, 0].set(start).at[:, AMOUNTS - 1].set(end)
    amounts = jnp.where(every, start[:, None] + i, spread)
    listed = jnp.where(every, i < (diff + 1)[:, None], True)
    variance = jnp.where(every[:, 0], 0, jnp.trunc(jnp.floor(step * 0.5)).astype(I32))
    return amounts, listed, variance


def random_range(t: jnp.ndarray, low, high) -> jnp.ndarray:
    """`randomRange` from the draw t: `low + Math.floor(r * (high - low))`, for a range under 2^16."""
    return low + below(t, high - low)


def apply_step_variance(value, low, high, variance, seed, k) -> tuple[jnp.ndarray, jnp.ndarray]:
    """`applyStepVariance`, drawing the k-th `random()` where the variance is positive. Returns the
    amount and the count of draws made after it."""
    t = draw(seed, k)
    jitter = jnp.where(value <= low, value + random_range(t, 0, variance),
                       jnp.where(value >= high, value - random_range(t, 0, variance),
                                 value + random_range(t, -variance, variance)))
    jittered = jnp.where(jitter < low, low, jnp.where(jitter > high, high, jitter))
    varies = variance > 0
    plain = jnp.where(value == 0, low, value)
    return jnp.where(varies, jittered, plain), k + varies


# --- GD's choice of set ---------------------------------------------------------------------------

# GD's card kinds: A infantry, B cavalry, C artillery (the board's symbols 0, 1, 2), W wild.
A, B, C, W = 0, 1, 2, 3


def kind_of(data: BotData, cards: jnp.ndarray) -> jnp.ndarray:
    """Each card's kind, −1 for an empty hand slot (−1)."""
    symbol = data.card_symbol[jnp.maximum(cards, 0)]
    return jnp.where(cards < 0, -1, jnp.where(symbol < 0, W, symbol))


def _pattern(x: int, y: int, z: int) -> jnp.ndarray:
    return jnp.asarray([[x, y, z]], I32)


def best_card_match(data: BotData, hand: jnp.ndarray, owned: jnp.ndarray) -> jnp.ndarray:
    """The set GD's AI trades from `hand [B, 12]` (−1 past its end), in GD's order, as card indices
    `[B, 3]`. `owned [B, 12]`: the card pictures a territory the trader owns."""
    kind = kind_of(data, hand)

    def n_of(k: int) -> jnp.ndarray:
        return count(kind == k)

    a, b, c, w = n_of(A), n_of(B), n_of(C), n_of(W)
    kinds = (a > 0).astype(I32) + (b > 0) + (c > 0)

    def col(condition):
        return condition[:, None]

    two_kinds = jnp.where(col(c == 0), _pattern(A, B, W), jnp.where(col(b == 0), _pattern(A, W, C), _pattern(W, B, C)))
    one_kind = jnp.where(col(a > 0), _pattern(A, W, W), jnp.where(col(b > 0), _pattern(W, B, W), _pattern(W, W, C)))
    p1, p2, p3, p4 = kinds == 3, (kinds == 2) & (w >= 1), (kinds == 1) & (w >= 2), w >= 3
    pattern = jnp.where(col(p1), _pattern(A, B, C), jnp.where(col(p2), two_kinds, jnp.where(col(p3), one_kind, _pattern(W, W, W))))
    troops = jnp.where(p1 | p2 | p3 | p4, 10, 0)
    for k, value in ((C, 8), (B, 6), (A, 4)):
        n = n_of(k)
        better = (value > troops) & ((n >= 3) | ((n == 2) & (w >= 1)) | ((n == 1) & (w >= 2)) | (w >= 3))
        mine = jnp.where(col(n >= 3), _pattern(k, k, k), jnp.where(col(n == 2), _pattern(k, k, W),
                         jnp.where(col(n == 1), _pattern(k, W, W), _pattern(W, W, W))))
        pattern = jnp.where(col(better), mine, pattern)
        troops = jnp.where(better, value, troops)
    return _cards_by_type(hand, kind, owned, jnp.broadcast_to(pattern, (hand.shape[0], 3)))


def _cards_by_type(hand, kind, owned, pattern) -> jnp.ndarray:
    """`GetCardsFromArrayByType`."""
    batch = hand.shape[0]
    rows = arange(batch)
    in_set = jnp.zeros_like(owned)
    picked = []
    for p in range(3):
        at, found = first_true((kind == pattern[:, p, None]) & ~in_set)
        in_set = in_set.at[rows, at].set(in_set[rows, at] | found)
        picked.append(at)
    picked = jnp.stack(picked, 1)  # hand positions, in the set's order
    picked_kind = jnp.take_along_axis(kind, picked, 1)
    picked_owned = (picked_kind != W) & jnp.take_along_axis(owned, picked, 1)
    owned_count = count(picked_owned)

    removed = jnp.zeros((batch, 3), bool)
    added = jnp.zeros((batch, 3), I32)
    adds = jnp.zeros_like(removed)

    # None owned: swap the first card that can be for an owned card of its kind.
    swapped = owned_count != 0
    for p in range(3):
        at, found = first_true(~in_set & (kind == picked_kind[:, p, None]) & owned)
        ok = ~swapped & (picked_kind[:, p] != W) & found
        removed = removed.at[:, p].set(removed[:, p] | ok)
        added = added.at[:, p].set(jnp.where(ok, at, added[:, p]))
        adds = adds.at[:, p].set(adds[:, p] | ok)
        swapped = swapped | ok

    # Two or more owned: swap owned cards for unowned ones of their kind until one is left.
    owned_now = owned_count
    added_cards = jnp.zeros_like(owned)
    for p in range(3):
        at, found = first_true(~in_set & ~added_cards & (kind != W) & (kind == picked_kind[:, p, None]) & ~owned)
        ok = (owned_count >= 2) & (owned_now != 1) & picked_owned[:, p] & found
        added_cards = added_cards.at[rows, at].set(added_cards[rows, at] | ok)
        removed = removed.at[:, p].set(removed[:, p] | ok)
        added = added.at[:, p].set(jnp.where(ok, at, added[:, p]))
        adds = adds.at[:, p].set(adds[:, p] | ok)
        owned_now = owned_now - ok

    order = _compact(jnp.concatenate([picked, added], 1), jnp.concatenate([~removed, adds], 1))[:, :3]
    return jnp.take_along_axis(hand, jnp.maximum(order, 0), 1)


def bonus_territory_of(data: BotData, cards: jnp.ndarray, seat: jnp.ndarray, owner: jnp.ndarray) -> jnp.ndarray:
    """The territory a set `[B, 3]` gives its +2: the first card in the set's order picturing one
    `seat` owns, or −1."""
    territory = data.card_territory[cards]
    owns = (territory >= 0) & (jnp.take_along_axis(owner, jnp.maximum(territory, 0), 1) == seat[:, None])
    at, found = first_true(owns)
    return jnp.where(found, jnp.take_along_axis(territory, at[:, None], 1)[:, 0], -1)
