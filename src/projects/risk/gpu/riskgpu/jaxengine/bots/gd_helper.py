"""GD's battle odds in their graphable form (`bots/gd_odds.py`'s `GraphableOdds`) and its `AIHelper`
(`bots/gd_helper.py`): the features the personas weigh, each a port of the method of the same
name, over territories named by index arrays `[B, ...]`.

A loop over a territory's neighbours is a fold over its six link slots in link order, keeping the
TypeScript's own comparison (`!(m > v)`, `v > best`), so NaN goes wherever it goes there. Every
float is float64, combined in the TypeScript's order.
"""

from functools import cached_property

import jax.numpy as jnp

from ...blitz_port import INT_MAX
from ...bots.gd_odds import FROUND_09
from ...bots.gd_odds import fround as fround_scalar
from .data import SUPERIOR_REQUIRED, BotData
from .gd_board import GDBoard
from .numeric import I32, at, column, count, div, fround, real, real_dtype, round_half_even

# The Expert multiplier of `GetAttackTurnsLimit`.
EXPERT_ATTACK_TURNS = 0.75


def clamp01(x):
    """GD's `clamp01`: NaN passes through, as GD's compare-and-branch lets it."""
    return jnp.where(0 > x, 0.0, jnp.where(x > 1, 1.0, x))


def cut_off(value, cut: float):
    """`AIHelper.CutOff`."""
    return jnp.where(cut > value, 0.0, clamp01(div(value - cut, 1 - cut)))


class Helper:
    def __init__(self, board: GDBoard, data: BotData, *, hand, conquered_this_turn, attacks_this_turn):
        self.board = board
        self.data = data
        self.capture = data.capture()
        self.me = board.active
        self.hand = hand  # [B, 12], −1 past the hand
        self.conquered_this_turn = conquered_this_turn
        self.attacks_this_turn = attacks_this_turn

    # --- the odds (`GraphableOdds`): exact inside the table, scaled into it past its bound ----------

    def win_chance(self, attack, defend):
        """`winChance(attack, defend)` elementwise, float64; no attackers is no chance."""
        attack, defend = jnp.broadcast_arrays(attack, defend)
        bound = self.data.bound
        most = jnp.maximum(jnp.maximum(attack, defend), 1)
        past = most > bound
        scaled_a = jnp.clip((attack * bound + most // 2) // most, 1, bound)
        scaled_d = jnp.clip((defend * bound + most // 2) // most, 1, bound)
        a = jnp.where(past, scaled_a, jnp.clip(attack, 0, bound))
        d = jnp.where(past, scaled_d, jnp.clip(defend, 0, bound))
        return jnp.where(attack > 0, self.capture[a * (bound + 1) + d], 0.0)

    def ideal_attack_units(self, defend, threshold: float = FROUND_09):
        """`idealAttackUnits(defend, threshold)` elementwise."""
        known = self.data.ideal[threshold]
        bound = self.data.bound
        # ⌊(top·d + ⌊bound/2⌋) / bound⌋ capped at INT_MAX, in 32 bits: with d = q·bound + r it is
        # top·q + ⌊(top·r + ⌊bound/2⌋) / bound⌋.
        top = known[bound]
        q, r = defend // bound, defend % bound
        scaled = jnp.where(q > (INT_MAX - top) // top, INT_MAX, top * q + (top * r + bound // 2) // bound)
        return jnp.where(defend > bound, scaled, known[jnp.clip(defend, 0, bound)])

    # --- the board -------------------------------------------------------------------------------

    def units(self, t):
        return self.board.units(t)

    def owner(self, t):
        return self.board.owner(t)

    def _me(self, t):
        """The bot's seat, shaped as `t`."""
        return jnp.broadcast_to(column(self.me, t), t.shape)

    def _slots(self, t):
        """`t` with a link-slot axis, its neighbours, and which slots hold one."""
        n, valid = self.board.links(t)
        return jnp.broadcast_to(t[..., None], n.shape), n, valid

    def desperate(self):
        """`GetDesperateMode`: nothing captured yet this turn."""
        return self.conquered_this_turn == 0

    def attack_turns_limit(self, multiplier: float, most: float):
        """`GetAttackTurnsLimit(multiplier, max)` at Expert, `[B]`."""
        r = real(self.attacks_this_turn) * EXPERT_ATTACK_TURNS * multiplier
        r = jnp.where(0 > r, 0.0, jnp.where(r > most, most, r))
        return jnp.where(self.conquered_this_turn == 0, 0.0, r)

    # --- battle odds -------------------------------------------------------------------------------

    def battle_success_units(self, a, d, attack_units, ask=None):
        """`GetBattleSuccess(attacker, defender, attackUnits)`, where `ask` holds."""
        skip = (self.units(a) <= 1) | (self.owner(a) == self.owner(d))
        if ask is not None:
            skip = skip | ~ask
        return self.win_chance(jnp.where(skip, 0, attack_units), self.units(d))

    def battle_success(self, a, d, ask=None):
        return self.battle_success_units(a, d, self.units(a) - 1, ask)

    def battle_success_against(self, a, defend_units, ask):
        skip = (self.units(a) <= 1) | ~ask
        return self.win_chance(jnp.where(skip, 0, self.units(a)), defend_units)

    def enemy_slots(self, s):
        s_, n, valid = self._slots(s)
        return s_, n, valid & (self.owner(n) != self.owner(s_))

    def battle_success_min(self, s, units_attack):
        """`GetBattleSuccessMin(territory, unitsAttack)`: 1 with no enemy neighbour."""
        s_, n, enemy = self.enemy_slots(s)
        v = self.battle_success_units(s_, n, jnp.broadcast_to(units_attack[..., None], n.shape), enemy)
        least = jnp.ones(s.shape, real_dtype())
        for k in range(n.shape[-1]):
            least = jnp.where(enemy[..., k] & ~(v[..., k] > least), v[..., k], least)
        return least

    def battle_success_max(self, s):
        """`GetBattleSuccessMax(territory)`: 0 with no enemy neighbour."""
        s_, n, enemy = self.enemy_slots(s)
        v = self.battle_success(s_, n, enemy)
        most = jnp.zeros(s.shape, real_dtype())
        for k in range(n.shape[-1]):
            most = jnp.where(enemy[..., k] & ~(most > v[..., k]), v[..., k], most)
        return most

    # --- continents --------------------------------------------------------------------------------

    def steal_continent_bonus(self, s, t):
        """`GetStealContinentBonus(source, target)`."""
        data = self.data
        owns = self.board.owner_owns_continent(t)
        x = self.battle_success(s, t, owns) * 0.4
        r = jnp.trunc(div(data.continent_bonus[data.continent_of[t]], data.continent_bonus.max())) * 0.4
        x = x + 0.2
        x = x + r
        return jnp.where(owns, clamp01(x), 0.0)

    def chance_continent_loss(self, src):
        """`GetChanceContinentLoss(territory)`."""
        own = self.continent_ownership(self.data.continent_of[src])
        _, n, valid = self._slots(src)
        enemy = jnp.where(valid & (self.owner(n) != self._me(n)), self.units(n), 0).sum(-1, dtype=I32)
        fights = enemy > 0
        loss = (1 - self.battle_success_against(src, jnp.maximum(enemy, 1), fights)) * own
        return jnp.where(fights, loss, 0.0)

    def border_weakness(self, c):
        """`GetBorderWeakness(territory)`."""
        continent_of = self.data.continent_of
        continent = continent_of[c]
        whole = self.board.continent_owner(continent) == self.owner(c)
        ideal = self.ideal_attack_units(self.units(c))
        _, n, valid = self._slots(c)
        outside = valid & (self.owner(n) != self._me(n)) & (continent_of[n] != continent[..., None])
        total = jnp.where(outside, self.units(n), 0).sum(-1, dtype=I32)
        weakness = clamp01(div(total, ideal) * 0.5)
        return jnp.where(whole, weakness, 0.0)

    # --- players -----------------------------------------------------------------------------------

    def chance_eliminate_player_to(self, src, enemy):
        """`GetChanceEliminatePlayerTo(source, enemy)`."""
        board = self.board
        mine = self.owner(src)
        my_c = real(board.countries_owned(mine))
        my_u = real(board.total_units(mine))
        e_c = real(board.countries_owned(enemy))
        e_u = real(board.total_units(enemy))
        units = real(self.units(src))
        a = clamp01(div(my_c - e_c, my_c))
        b = clamp01(div(my_u - e_u, my_u))
        c = clamp01(div(units - e_u, units))
        d = clamp01(div(board.cards(enemy), 5))
        r = b * 1.2
        r = r + a * 0.8
        r = r + c * 1.4
        r = r + d * 0.6
        return jnp.where((e_c >= my_c) | (e_u >= my_u), 0.0, clamp01(r * 0.25))

    def chance_eliminate_player_from(self, src):
        """`GetChanceEliminatePlayerFrom(source)`."""
        s_, n, enemy = self.enemy_slots(src)
        v = self.chance_eliminate_player_to(s_, self.owner(n))
        m = jnp.zeros(src.shape, real_dtype())
        for k in range(n.shape[-1]):
            m = jnp.where(enemy[..., k] & ~(m > v[..., k]), v[..., k], m)
        return m

    def enemy_strength_of(self, src, tgt):
        """`GetEnemyStrength(source, target)`."""
        board = self.board
        ideal = self.ideal_attack_units(self.units(src))
        enemy = self.owner(tgt)
        s = real(jnp.maximum(self.units(tgt), 3))
        s = s + round_half_even(fround(real(board.income(enemy)) * fround_scalar(0.4)))
        cards = board.cards(enemy)
        s = s + jnp.where(cards == 3, 2.0, jnp.where(cards == 4, 4.0, jnp.where(cards == 5, 6.0, 0.0)))
        s = jnp.where(column(board.next_player, enemy) == enemy, round_half_even(s * 1.5), s)
        return clamp01(div(div(s, ideal), 3))

    def enemy_strength(self, src):
        """`GetEnemyStrength(source)`."""
        s_, n, enemy = self.enemy_slots(src)
        v = self.enemy_strength_of(s_, n)
        m = jnp.zeros(src.shape, real_dtype())
        for k in range(n.shape[-1]):
            m = jnp.where(enemy[..., k] & ~(m > v[..., k]), v[..., k], m)
        return m

    def country_power(self, c):
        """`GetCountryPower(territory)` (0/0 when every stack is 1, as GD divides)."""
        board = self.board
        largest = jnp.where(board.countries(self.me), board.armies, 0).max(1)
        return div(self.units(c) - 1, column(largest, c) - 1)

    @cached_property
    def _leading_player(self):
        """`GetLeadingPlayer` `[B]`: the most reinforcements coming, the first in turn order on a
        tie (some seat always has 3 or more)."""
        leader = jnp.full_like(self.me, -1)
        best = jnp.zeros_like(self.me)
        for seat, present in self.board.players():
            income = self.board.income(seat)
            better = present & (income > best)
            leader = jnp.where(better, seat, leader)
            best = jnp.where(better, income, best)
        return leader

    def player_dominance(self, p):
        """`GetPlayerDominance`."""
        half = round_half_even(real(self.board.total_units(p)) * 0.5)
        return real(self.board.income(p)) + half

    @cached_property
    def _leading_player_dominance_ratio(self):
        """`GetLeadingPlayerDominanceRatio` `[B]`."""
        has_first = jnp.zeros(self.me.shape, bool)
        has_second = has_first
        s1 = jnp.full(self.me.shape, -1.0, real_dtype())
        s2 = s1
        for seat, present in self.board.players():
            d = self.player_dominance(seat)
            top = present & (d > s1)
            runner_up = present & ~top & (d > s2)
            has_second = jnp.where(top, has_first, has_second | runner_up)
            s2 = jnp.where(top, s1, jnp.where(runner_up, d, s2))
            has_first = has_first | top
            s1 = jnp.where(top, d, s1)
        return jnp.where(has_first & has_second, clamp01(1 - div(s2, s1)), 0.0)

    def leading_player_enemy_ratio(self, c):
        """`GetLeadingPlayerEnemyRatio(territory)`."""
        leader = self._leading_player.reshape(-1, *([1] * c.ndim))
        _, n, valid = self._slots(c)
        k = count(valid & (self.owner(n) == leader))
        mine = column(self._leading_player == self.me, c)
        return jnp.where(mine, 0.0, clamp01(real(k) * 0.25))

    def focus_leading_player_source(self, c):
        """`CalculateFocusLeadingPlayerSource(territory)`."""
        other = column(self._leading_player != self.me, c)
        dom = column(self._leading_player_dominance_ratio, c)
        er = self.leading_player_enemy_ratio(c)
        return clamp01(jnp.where(other & (er > 0), (dom + dom + er) * 0.5, 0.0))

    def focus_leading_player_target(self):
        """The leading-player term of `GetAttackTargetCountry`, `[B]`."""
        return jnp.where(self._leading_player != self.me, self._leading_player_dominance_ratio, 0.0)

    @cached_property
    def _continent_held(self):
        """The territories of each continent the bot holds `[B, 6]`."""
        mine = self.board.owners == self.me[:, None]
        return count(mine[:, None, :] & self.data.continent_members[None])

    def continent_ownership(self, continent):
        """`GetContinentOwnership(region, me)`: the share of the continent the bot holds."""
        return div(at(self._continent_held, continent), self.data.continent_size[continent])

    @cached_property
    def _picture_owned(self):
        """`[B]`: some card in the hand pictures a territory the bot owns."""
        territory = self.data.card_territory[jnp.maximum(self.hand, 0)]
        pictured = (self.hand >= 0) & (territory >= 0)
        owner = jnp.take_along_axis(self.board.owners, jnp.maximum(territory, 0), 1)
        return (pictured & (owner == self.me[:, None])).any(1)

    def cards_superior_goal(self, units, s, tgt, ask):
        """`ClassicAIHelper.GetCardsSuperiorGoal`."""
        hand_len = count(self.hand >= 0, 1)
        weight = column(jnp.where(self._picture_owned, 3.0, jnp.where(hand_len + 1 >= 3, 4.0, 1.0)), s)
        conquered = column(self.conquered_this_turn > 0, s)
        bs = self.battle_success_units(s, tgt, units, ask & ~conquered)
        score = div(weight * 1 + 10 * bs, weight + 10)
        return jnp.where(conquered, 0.0, cut_off(score, fround_scalar(0.1)))

    def continent_superior_goal(self, units, s, tgt, ask):
        """`ClassicAIHelper.GetContinentSuperiorGoal`: the persona's threshold (0 to 100) clamped to 1
        by the odds search, as GD passes it."""
        data = self.data
        continent = data.continent_of[tgt]
        size = data.continent_size[continent]
        enemy = size - at(self._continent_held, continent)
        own = div(size - enemy + 1, size)
        bs = self.battle_success_units(s, tgt, units, ask)
        ideal = self.ideal_attack_units(self.units(tgt), SUPERIOR_REQUIRED)
        m = clamp01(div(units - ideal, 5))
        score = div(4 * own + 2 * bs + 2 * (1 - m), 8)
        return cut_off(score, fround_scalar(0.55))

    def _best_over_enemies(self, goal, units, s):
        s_, n, enemy = self.enemy_slots(s)
        v = goal(jnp.broadcast_to(units[..., None], n.shape), s_, n, enemy)
        best = jnp.zeros(s.shape, real_dtype())
        for k in range(n.shape[-1]):
            best = jnp.where(enemy[..., k] & (v[..., k] > best), v[..., k], best)
        return best

    def cards_superior_goal_of_enemies(self, units, s):
        """`GetCardsSuperiorGoalOfEnemies(units, source)`."""
        return self._best_over_enemies(self.cards_superior_goal, units, s)

    def continent_superior_goal_of_enemies(self, units, s):
        """`GetContinentSuperiorGoalOfEnemies(units, source)`."""
        return self._best_over_enemies(self.continent_superior_goal, units, s)
