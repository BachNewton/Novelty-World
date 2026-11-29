"""The board and the table as GD's AI reads them (`bots/gd_board.py`), for the seat to move, one row
per game. Territories are named by index arrays of any shape after the batch (`[B]`, `[B, 42]`,
`[B, 42, 6]`), so each method reads as the TypeScript's for one territory.

GD's ties go to the first candidate it visits: territories in `gd_order`, each one's neighbours
in `gd_links` order, and the territories joined to one in breadth-first order from it.
"""

from functools import cached_property

import jax
import jax.numpy as jnp

from ...board import MAX_SEATS, TERRITORIES
from .data import BotData
from .numeric import I32, NONE, arange, at, count, first_true


class GDBoard:
    def __init__(self, data: BotData, *, owner, armies, active, to_place, hand_len, eliminated, turn_order, players,
                 first_round):
        self.data = data
        self.owners = owner  # [B, 42]
        self.armies = armies  # [B, 42]
        self.active = active  # [B]
        self.to_place = to_place  # [B]: the view's `armiesToPlace`
        self.hand_len = hand_len  # [B, 6]
        self.eliminated = eliminated  # [B, 6]
        self.turn_order = turn_order  # [B, 6], −1 past the players
        self.players_count = players  # [B]
        self.first_round = first_round  # [B]: GD's `currentRound == 0`
        self.batch = owner.shape[0]

    def owner(self, t):
        return at(self.owners, t)

    def units(self, t):
        return at(self.armies, t)

    def links(self, t):
        """`GD_LINKS[t]`: the neighbours `[..., 6]` in link order (0 in the padding) and which slots
        hold one."""
        n = self.data.gd_links[t]
        return jnp.maximum(n, 0), n >= 0

    def all_territories(self):
        return jnp.broadcast_to(arange(TERRITORIES), (self.batch, TERRITORIES))

    def countries(self, seat, min_units: int = 1):
        """`countries(seat, minUnits)` as a mask over the territories `[B, 42]` in map order."""
        return (self.owners == seat[:, None]) & (self.armies >= min_units)

    def enemies(self, t):
        """`enemies(t)`: the neighbours in link order and which of them another seat holds."""
        n, valid = self.links(t)
        return n, valid & (self.owner(n) != self.owner(t)[..., None])

    def count_enemies(self, t):
        return count(self.enemies(t)[1])

    @cached_property
    def continent_owners(self):
        """`continentOwner(c)` for every continent `[B, 6]`: the seat holding all of it, or −1."""
        members = self.data.continent_members
        first = first_true(members)[0]
        holder = self.owners[:, first]
        whole = ((self.owners[:, None, :] == holder[:, :, None]) | ~members[None]).all(-1)
        return jnp.where(whole, holder, -1)

    def continent_owner(self, c):
        return at(self.continent_owners, c)

    def owner_owns_continent(self, t):
        return self.continent_owner(self.data.continent_of[t]) == self.owner(t)

    def connected(self, t):
        """`connected(t)` for sources `t [B, S]`: the territories its owner holds that a chain of
        the owner's territories joins to it, less itself, in GD's breadth-first order `[B, S, 41]`
        (−1 after them). Each territory found, in turn, adds all its owner's unfound neighbours at
        once, ranked in link order: the same walk as one at a time, since a territory's neighbours
        are distinct. Entries that add nothing write past the board."""
        batch, sources = t.shape
        rows = arange(batch)[:, None, None]
        cols = arange(sources)[None, :, None]
        owner = self.owner(t)
        owners = jnp.broadcast_to(self.owners[:, None, :], (batch, sources, TERRITORIES))
        # The walk's state is made from `t`, so that inside the play loop's `shard_map` it is typed
        # as varying over the devices from the start, as a loop's carry must be.
        found = jnp.full((batch, sources, TERRITORIES + 1), -1, I32).at[:, :, 0].set(t)
        seen = jnp.zeros_like(found, bool).at[rows[..., 0], cols[..., 0], t].set(True)
        walked = jnp.ones_like(t)

        def visit(i, carry):
            found, seen, walked = carry
            n = self.data.gd_links[jnp.maximum(found[:, :, i], 0)]  # [B, S, 6]
            nc = jnp.maximum(n, 0)
            adds = ((i < walked)[..., None] & (n >= 0) & (jnp.take_along_axis(owners, nc, 2) == owner[..., None])
                    & ~jnp.take_along_axis(seen, nc, 2))
            rank = jnp.cumsum(adds, -1, dtype=I32) - 1
            found = found.at[rows, cols, jnp.where(adds, walked[..., None] + rank, TERRITORIES)].set(nc)
            seen = seen.at[rows, cols, jnp.where(adds, nc, TERRITORIES)].set(True)
            return found, seen, walked + count(adds)

        found, _, _ = jax.lax.fori_loop(0, TERRITORIES, visit, (found, seen, walked))
        return found[:, :, 1:TERRITORIES]

    @cached_property
    def _countries_owned(self):
        return count(self.owners[:, :, None] == arange(MAX_SEATS), 1)  # [B, 6]

    @cached_property
    def _total_units(self):
        """`totalUnits` per seat `[B, 6]`: the armies on the board and, for the seat to move, those
        still to place."""
        seats = arange(MAX_SEATS)
        on_board = jnp.where(self.owners[:, :, None] == seats, self.armies[:, :, None], 0).sum(1, dtype=I32)
        return on_board + jnp.where(seats[None, :] == self.active[:, None], self.to_place[:, None], 0)

    @cached_property
    def _income(self):
        """`income` per seat `[B, 6]`: max(3, ⌊territories / 3⌋), the continents held whole, and
        the first-turn bonus while the turn order hasn't come round."""
        seats = arange(MAX_SEATS)
        income = jnp.maximum(self._countries_owned // 3, 3)
        held = self.continent_owners[:, :, None] == seats  # [B, 6 continents, 6 seats]
        income = income + jnp.where(held, self.data.continent_bonus[None, :, None], 0).sum(1, dtype=I32)
        position = first_true(self.turn_order[:, None, :] == seats[None, :, None])[0]  # [B, 6]
        bonus = self.data.first_turn_bonus[self.players_count[:, None], position]
        return income + jnp.where(self.first_round[:, None], bonus, 0)

    def countries_owned(self, seat):
        return at(self._countries_owned, seat)

    def total_units(self, seat):
        return at(self._total_units, seat)

    def cards(self, seat):
        return at(self.hand_len, seat)

    def income(self, seat):
        return at(self._income, seat)

    @cached_property
    def next_player(self):
        """`nextPlayer()` `[B]`: the seat after the one to move, in turn order, still in the game."""
        at_ = first_true(self.turn_order == self.active[:, None])[0]
        steps = jnp.arange(1, MAX_SEATS + 1, dtype=I32)[None, :]
        live_step = steps <= self.players_count[:, None]
        seats = jnp.take_along_axis(self.turn_order, (at_[:, None] + steps) % self.players_count[:, None], 1)
        eligible = live_step & ~jnp.take_along_axis(self.eliminated, jnp.maximum(seats, 0), 1)
        first = jnp.where(eligible, steps, NONE).min(1)
        chosen = jnp.take_along_axis(seats, jnp.minimum(first - 1, MAX_SEATS - 1)[:, None], 1)[:, 0]
        return jnp.where(first < NONE, chosen, self.active)

    def players(self):
        """`players()`: each turn-order position as (the seat `[B]`, whether the row has it)."""
        return [(jnp.maximum(self.turn_order[:, k], 0), k < self.players_count) for k in range(MAX_SEATS)]
