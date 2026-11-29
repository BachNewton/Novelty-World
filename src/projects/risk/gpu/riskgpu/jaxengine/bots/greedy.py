"""`greedy` on the JAX engine: the PyTorch port's graphable form (`bots/greedy.py`), step for step,
so it is exact as that port is (every score an integer plus `4 * share` in float64, every tie the
first maximum in the TypeScript's candidate order).

Built in float32 it computes no float at all: a score times L, the continent sizes' least common
multiple, is an integer, exact in 32 bits. That orders the scores as float64 does, but where
float64's last bit splits two equal scores (`tests/test_jax_bots.py` holds this over every score
up to 100,000 armies), so float32 greedy parts from float64 only on such a tie."""

import jax
import jax.numpy as jnp

from ...board import TERRITORIES
from ...engine import BLITZ, END_ATTACK, END_TURN, FORTIFY, OCCUPY, PLACE, TRADE
from ...options import KIND_ATTACK, KIND_FORTIFY, KIND_OCCUPY, KIND_REINFORCE
from ..engine import Options
from ..state import State, take
from .data import BotData
from .numeric import I32, NONE, arange, at, count, div, exact, first_max, first_true, move, precision, real


def dfs_order(data: BotData, own: jnp.ndarray, start: jnp.ndarray, live: jnp.ndarray) -> jnp.ndarray:
    """`fortifyDestinations(start)`'s order `[B, 42]`: each own territory's position in the
    depth-first walk (`dfs_order_graphable`: every pop pushes its own, unreached neighbours at once,
    in `ADJACENCY` order), `NONE` for the rest and for `start`; only the games in `live` walk.
    Entries that push nothing write to a spare column past the board."""
    batch = own.shape[0]
    rows = arange(batch)[:, None]
    spare = TERRITORIES
    # The walk's state is made `_like` its inputs, so that inside the play loop's `shard_map` it is
    # typed as varying over the devices from the start, as a loop's carry must be.
    reached = jnp.zeros((batch, TERRITORIES + 1), bool).at[rows[:, 0], start].set(live)
    order = jnp.full_like(reached, NONE, I32)
    stack = jnp.zeros((batch, TERRITORIES + 2), I32).at[:, 0].set(start)
    depth = live.astype(I32)
    walked = jnp.zeros_like(depth)

    def pop(_, carry):
        reached, order, stack, depth, walked = carry
        popping = depth > 0
        depth = depth - popping
        n = data.adjacent[take(stack, depth)]  # [B, 6]
        nc = jnp.maximum(n, 0)
        push = popping[:, None] & (n >= 0) & at(own, nc) & ~at(reached, nc)
        rank = jnp.cumsum(push, 1, dtype=I32) - 1
        target = jnp.where(push, nc, spare)
        reached = reached.at[rows, target].set(push)
        order = order.at[rows, target].set(jnp.where(push, walked[:, None] + rank, NONE))
        stack = stack.at[rows, jnp.where(push, depth[:, None] + rank, TERRITORIES + 1)].set(nc)
        pushed = count(push)
        return reached, order, stack, depth + pushed, walked + pushed

    _, order, *_ = jax.lax.fori_loop(0, TERRITORIES, pop, (reached, order, stack, depth, walked))
    return order[:, :TERRITORIES]


def greedy(data: BotData, s: State, o: Options) -> jnp.ndarray:
    """Each game's move `[B, 5]` int32 for its seat to move."""
    with precision(data.dtype):
        return _greedy(data, s, o)


def _greedy(data: BotData, s: State, o: Options) -> jnp.ndarray:
    batch = s.active.shape[0]
    rows = arange(batch)
    own = s.owner == s.active[:, None]
    armies = s.armies
    enemy_border = data.adjacency[None] & ~own[:, None, :]  # [B, t, n]: n borders t and isn't ours
    has_enemy = enemy_border.any(-1)

    # `continentShares` × 4, each territory's continent's: in float64 4 · held / size, in float32
    # the integer 4 · held · L / size.
    held = count(own[:, None, :] & data.continent_members[None])
    if exact():
        shares = 4 * div(held, data.continent_size[None])[:, data.continent_of]  # [B, 42]
    else:
        shares = (held * data.share_unit[None])[:, data.continent_of]

    def score(armies, territories):
        """`armies + 4 * share` of the territories' continents: float64, or × L as an integer."""
        return (real(armies) if exact() else armies * data.share_scale) + shares[:, territories]

    def moves(kind, *fields):
        return move(kind, *fields, batch=batch)

    # reinforce: the first set, else everything on `stackTerritory`.
    trading = o.sets.any(-1)
    cards = jnp.take_along_axis(o.set_cards, first_true(o.sets)[0][:, None, None], axis=1)[:, 0]  # [B, 3]
    choices = (cards >= 0) & (cards < TERRITORIES) & at(own, jnp.clip(cards, 0, TERRITORIES - 1))
    bonus = jnp.where(count(choices) > 1, take(cards, first_true(choices)[0]), -1)
    trade = moves(TRADE, cards[:, 0], cards[:, 1], cards[:, 2], bonus)
    weakest = jnp.where(enemy_border, armies[:, None, :], NONE).min(-1)
    front, any_front = first_max(score(jnp.where(has_enemy, armies - weakest, 0), arange(TERRITORIES)), own & has_enemy)
    place = moves(PLACE, jnp.where(any_front, front, first_true(own)[0]), o.to_place)
    reinforce = jnp.where(trading[:, None], trade, place)

    # attack: blitz the best edge where the attacker has 2 more armies, else end the phase.
    frm, to = data.edges[:, 0], data.edges[:, 1]
    gap = armies[:, frm] - armies[:, to]
    edge, found = first_max(score(gap, to), (o.attack_dice > 0) & (gap >= 2))
    attack = jnp.where(found[:, None], moves(BLITZ, frm[edge], to[edge], 1), moves(END_ATTACK))

    # occupy: everything, unless the territory left behind faces an enemy: then half of what can.
    lo, hi = o.occ_min, o.occ_max
    exposed = take(has_enemy, jnp.maximum(o.occ_from, 0))
    occupy = moves(OCCUPY, jnp.where(exposed, jnp.maximum(lo, (lo + hi + 1) // 2), hi))

    # fortify: the most armies from a territory facing no enemy to one that does. The score is the
    # source's, so the first maximum is the first such source in map order, then its first such
    # destination in depth-first order.
    most = o.fortify_max
    idle = (most > 0) & ~has_enemy[:, :, None] & has_enemy[:, None, :]
    source, found = first_max(armies - 1, idle.any(-1))
    walking = found & (o.kind == KIND_FORTIFY)
    order = dfs_order(data, own, source, walking)
    reached = jnp.where(idle[rows, source], order, NONE)
    destination = first_true(reached == reached.min(-1, keepdims=True))[0]
    marched = moves(FORTIFY, source, destination, most[rows, source, destination])
    fortify = jnp.where(walking[:, None], marched, moves(END_TURN))

    kind = o.kind[:, None]
    return jnp.where(kind == KIND_REINFORCE, reinforce, jnp.where(kind == KIND_ATTACK, attack,
                     jnp.where(kind == KIND_OCCUPY, occupy, fortify)))
