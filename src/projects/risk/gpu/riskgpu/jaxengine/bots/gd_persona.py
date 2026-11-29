"""GD's `AIPersona` scoring (`bots/gd_persona.py`): each method scores every game's candidates at
once, a weighted sum of the helper's features in the TypeScript's order, normalised by the method's
maximum. Territories are index arrays; the bot passes only territories its seat owns where the
TypeScript asks about one (an attack's targets excepted).

No seat is a person on the JAX engine, and every persona weighs the human ratio of a fortify at 0,
so that term is left out.
"""

from typing import NamedTuple

import jax.numpy as jnp

from ...bots.gd_odds import fround as fround_scalar
from .gd_choice import draw, unit
from .gd_helper import Helper, clamp01
from .numeric import I32, NONE, arange, at, column, count, div, first_true, fround, real, round_half_even


def normalize_score(score, most):
    """`AIPersona.NormalizeScore`: capped at the maximum, floored at 0, over the maximum."""
    s = jnp.where(score > most, most, score)
    return div(jnp.where(0 >= s, 0.0, s), most)


class DeployContext(NamedTuple):
    to_place: jnp.ndarray  # [B]: GD's `Player.Units`
    placed_on: jnp.ndarray  # [B, 42] bool: `AIDeploy._lastCountries`
    seed: jnp.ndarray  # [B] uint32: the decision's stream, drawn from its start


class BaseScorer:
    """`w`: the persona's weights by name (`gd_personas.Weights`' fields), numbers or traced
    scalars."""

    def __init__(self, w, h: Helper, deploy: DeployContext):
        self.w = w
        self.h = h
        self.deploy = deploy

    def units(self, t):
        return self.h.board.units(t)

    def count_enemies(self, t):
        return self.h.board.count_enemies(t)

    def deploy_country(self, c, units):
        """`GetDeployCountry` for territories `c [B, N]` and the amount `units [B]`."""
        w, h = self.w, self.h
        data = h.data
        enemies = self.count_enemies(c)
        attack = self.units(c) + column(units, c) - 1
        enemy = h.enemy_strength(c)
        elim = h.chance_eliminate_player_from(c)
        cont = h.continent_ownership(data.continent_of[c])
        bw = h.border_weakness(c)
        cards = h.cards_superior_goal_of_enemies(attack, c)
        superior_continent = h.continent_superior_goal_of_enemies(attack, c)
        lead = h.focus_leading_player_source(c)
        s = cards * w.card_bonus
        s = s + superior_continent * w.continent_bonus
        s = s + cont * w.deploy_continent_ownership
        s = s + bw * w.deploy_border_weakness
        s = s + enemy * w.deploy_enemy_strength
        s = s + elim * w.eliminate_player
        s = s + lead * w.focus_leading_player
        placed_on = self.deploy.placed_on
        # GD counts an enemy once for each placed-on territory it borders, so the count can exceed
        # the enemies and miss the discount.
        bordering = count(placed_on[:, :, None] & data.adjacency[None], 1)  # [B, 42]
        _, n, enemy_slot = h.enemy_slots(c)
        k = jnp.where(enemy_slot, at(bordering, n), 0).sum(-1, dtype=I32)
        s = jnp.where(at(placed_on, c), div(s, 1.5), jnp.where(k == enemies, div(s, fround_scalar(1.85)), s))
        s = jnp.where(0 > s, 0.0, s)
        most = (w.card_bonus + w.continent_bonus + w.deploy_continent_ownership + w.deploy_border_weakness
                + w.deploy_enemy_strength + w.eliminate_player + w.focus_leading_player)
        return jnp.where(enemies == 0, 0.0, normalize_score(s, most))

    def deploy_units_amount(self, amounts, listed):
        """`GetDeployUnitsAmount` for every amount `[B, K]`, each drawing its own ideal (the k-th
        amount the k-th draw), and the draws that takes."""
        to_place = self.deploy.to_place[:, None]
        k = jnp.broadcast_to(arange(amounts.shape[1]), amounts.shape)
        r = fround(1.5 + unit(draw(self.deploy.seed, k)) * 0.5)
        ideal = jnp.ceil(fround(div(to_place, r)))
        ideal = jnp.where(to_place <= 3, real(to_place), ideal)
        d = clamp01(div(jnp.abs(amounts - ideal), ideal))
        return normalize_score(clamp01(1 - d), 1), count(listed, 1)

    def attack_source(self, c):
        """`GetAttackSourceCountry`: 0 below the success threshold (the desperate one until the
        turn's first capture)."""
        w, h = self.w, self.h
        co = h.continent_ownership(h.data.continent_of[c])
        loss = h.chance_continent_loss(c)
        elim = h.chance_eliminate_player_from(c)
        bs_max = h.battle_success_max(c)
        sup_c = h.cards_superior_goal_of_enemies(self.units(c) - 1, c)
        sup_k = h.continent_superior_goal_of_enemies(self.units(c) - 1, c)
        es = h.enemy_strength(c)
        threshold = column(self.threshold(), c)
        focus = h.focus_leading_player_source(c)
        turns = column(h.attack_turns_limit(20, 150), c)
        s = sup_c * w.card_bonus
        s = s + sup_k * w.continent_bonus
        s = s + co * w.attack_from_continent_ownership
        s = s + (100 - w.risky) * bs_max
        s = s + elim * w.eliminate_player
        s = s + focus * w.focus_leading_player
        s = s - loss * w.attack_continent_loss
        s = s - es * w.attack_enemy_strength
        s = s - turns
        s = jnp.where(0 > s, 0.0, s)
        return jnp.where(clamp01(div(threshold, 100)) > bs_max, 0.0, normalize_score(s, self.attack_source_max()))

    def threshold(self):
        """The attack's success threshold `[B]`: the desperate one until the turn's first capture."""
        w = self.w
        return jnp.where(self.h.desperate(), real(w.attack_success_desperate_threshold), real(w.attack_success_threshold))

    def attack_source_max(self):
        w = self.w
        return (w.card_bonus + w.continent_bonus + w.attack_from_continent_ownership + (100 - w.risky)
                + w.eliminate_player + w.focus_leading_player)

    def attack_target(self, source, c):
        """`GetAttackTargetCountry` for one source `[B]` and targets `c [B, N]`."""
        w, h = self.w, self.h
        src = jnp.broadcast_to(source[:, None], c.shape)
        co = h.continent_ownership(h.data.continent_of[c])
        elim = h.chance_eliminate_player_to(src, h.board.owner(c))
        bs = h.battle_success(src, c)
        steal = h.steal_continent_bonus(src, c)
        threshold = column(self.threshold(), c)
        es = h.enemy_strength_of(src, c)
        lead = column(h.focus_leading_player_target(), c)
        s = co * w.attack_to_continent_ownership
        s = s + elim * w.eliminate_player
        s = s + (100 - w.risky) * bs
        s = s + steal * w.continent_bonus
        s = s + lead * w.focus_leading_player
        s = s - es * w.attack_enemy_strength
        s = jnp.where(0 >= s, 0.0, s)
        most = w.attack_to_continent_ownership + w.eliminate_player + (100 - w.risky) + w.continent_bonus + w.focus_leading_player
        return jnp.where(clamp01(div(threshold, 100)) > bs, 0.0, normalize_score(s, most))

    def attack_move_units_amount(self, low, high, source, target, amounts):
        """`GetAttackMoveUnitsAmount`: the move-in split by the threat at each end."""
        h = self.h
        n_s = real(self.count_enemies(source))
        n_t = real(self.count_enemies(target))
        bw_s = h.border_weakness(source)
        bw_t = h.border_weakness(target)
        es_s = h.enemy_strength(source)
        es_t = h.enemy_strength(target)
        bw_s = jnp.where(jnp.isnan(bw_s), 0.0, bw_s)
        w_t = bw_t * 5 + 5 * n_t + es_t * 10
        total = 5 * n_s + bw_s * 5 + es_s * 10 + w_t
        span = real(high - low)
        ideal = div(w_t, total) * span + low
        diff = amounts - round_half_even(ideal)[:, None]
        f = 1 - div(jnp.abs(diff), span[:, None])
        f = clamp01(f)
        f = jnp.where(jnp.isnan(f), 1.0, f)
        return normalize_score(f, 1)

    def fortify_source(self, c):
        """`GetFortifySourceCountry`."""
        w, h = self.w, self.h
        power = h.country_power(c)
        no_enemy_power = jnp.where(self.count_enemies(c) == 0, power * 0.5 + 0.5, 0.0)
        bw = h.border_weakness(c)
        es = h.enemy_strength(c)
        raw = (power * w.fortify_unit_count + no_enemy_power * w.fortify_no_enemies_power
               - bw * w.fortify_border_weakness - es * w.fortify_enemy_strength)
        return normalize_score(raw, w.fortify_unit_count + w.fortify_no_enemies_power)

    def fortify_end(self, t, attack_units):
        """One end's score in `GetFortifyTargetCountry`."""
        w, h = self.w, self.h
        _, n, enemy = h.enemy_slots(t)
        enemy_owner = h.board.owner(n)
        cont = h.continent_ownership(h.data.continent_of[t])
        bw = h.border_weakness(t)
        elim = h.chance_eliminate_player_from(t)
        es = h.enemy_strength(t)
        first = jnp.take_along_axis(enemy_owner, first_true(enemy)[0][..., None], -1)
        several = (enemy & (enemy_owner != first)).any(-1)
        elim = jnp.where(several, 0.0, elim)
        bs = h.battle_success_min(t, attack_units)
        return (cont * w.fortify_continent_ownership + bw * w.fortify_border_weakness + elim * w.eliminate_player
                + (100 - w.risky) * bs + es * w.fortify_enemy_strength)

    def fortify_target(self, source, t):
        """`GetFortifyTargetCountry` for one source `[B]` and targets `t [B, N]`: 0 unless the target
        beats the source when the source faces enemies itself."""
        w = self.w
        src = source[:, None]
        score = self.fortify_end(t, self.units(t) + self.units(src) - 2)
        faces = self.count_enemies(src) > 0
        source_score = jnp.where(faces, self.fortify_end(src, self.units(src) - 1), 0.0)
        most = w.fortify_continent_ownership + w.fortify_border_weakness + w.eliminate_player + (100 - w.risky) + w.fortify_enemy_strength
        return jnp.where(source_score >= score, 0.0, normalize_score(score, most))

    def fortify_move_units_amount(self, source, target, amounts):
        """`GetFortifyMoveUnitsAmount`: the armies split in proportion to the threat at each end."""
        h = self.h
        max_move = real(self.units(source) - 1)
        s_es = h.enemy_strength(source)
        t_es = h.enemy_strength(target)
        s_bw = h.border_weakness(source)
        t_bw = h.border_weakness(target)
        t_threat = t_bw + t_es
        total = s_bw + s_es + t_threat
        ideal = div(t_threat, total) * max_move
        diff = jnp.abs(ideal[:, None] - amounts)
        raw = 1 - div(diff, max_move[:, None])
        return normalize_score(raw, 1)


class StackerScorer(BaseScorer):
    """`StackerAIPersona`: everything it places, moves in or fortifies with onto one stack, attacks
    only from near-certain sources, and the base attack target scoring."""

    def deploy_country(self, c, units):
        h = self.h
        interior = real(self.count_enemies(c) == 0)
        s = h.country_power(c) * 3 + h.enemy_strength(c) + h.border_weakness(c) - interior * 3
        return normalize_score(s, 3 + 1 + 1)

    def deploy_units_amount(self, amounts, listed):
        whole = real(amounts == self.deploy.to_place[:, None])
        return normalize_score(whole, 1), jnp.zeros_like(self.deploy.to_place)

    def attack_source(self, c):
        h = self.h
        power = h.country_power(c)
        smax = h.battle_success_max(c)
        threshold = column(self.threshold(), c)
        limit = column(h.attack_turns_limit(fround_scalar(0.45), 3), c)
        return jnp.where(clamp01(div(threshold, 100)) > smax, 0.0, normalize_score(power + smax - limit, 1 + 1))

    def attack_move_units_amount(self, low, high, source, target, amounts):
        return normalize_score(real(amounts == high[:, None]), 1)

    def fortify_source(self, c):
        """The most powerful territory joined to each source, the first in breadth-first order on a
        tie, and its power less itself if it faces no enemy."""
        h = self.h
        order = h.board.connected(c)  # [B, N, 42]
        p = h.country_power(h.board.all_territories())[:, None, :]
        positive = (order < NONE) & (p > 0)
        max_p = jnp.where(positive, p, 0.0).max(-1, keepdims=True)
        tied = positive & (p == max_p)
        best, has_best = first_true(tied & (order == jnp.where(tied, order, NONE).min(-1, keepdims=True)))
        max_p = max_p[..., 0]
        interior_p = jnp.where(has_best & (self.count_enemies(best) == 0), max_p, 0.0)
        s = max_p * 5 + h.country_power(c) - interior_p * 5
        return normalize_score(s, 5 + 1)

    def fortify_target(self, source, t):
        h = self.h
        src = source[:, None]
        target = h.country_power(t) * fround_scalar(1.8) + h.enemy_strength(t) + h.border_weakness(t)
        frm = h.country_power(src) * fround_scalar(1.8) + h.enemy_strength(src) + h.border_weakness(src)
        blocked = (self.count_enemies(src) > 0) & (frm >= target)
        score = jnp.where(blocked, 0.0, normalize_score(target, fround_scalar(1.8) + 1 + 1))
        return jnp.where(self.count_enemies(t) == 0, 0.0, score)

    def fortify_move_units_amount(self, source, target, amounts):
        return normalize_score(real(amounts == (self.units(source) - 1)[:, None]), 1)
