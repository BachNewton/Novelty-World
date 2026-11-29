"""GD's Expert AI for one persona on the JAX engine: the PyTorch port's graphable form
(`bots/gd.py`'s `gd_bot_graphable`), step for step. Each decision is one step of GD's phase loops:
a source, then a target, then an amount, each the persona's top score, the first on a tie in GD's
own orders, the odds from the engine's tables (exact inside the table, scaled into it past its
bound), the draws from the decision's own stream in the TypeScript's order.

Every phase is worked out for every game, each game then taking its own decision kind's move.
"""

from dataclasses import asdict
from types import SimpleNamespace

import jax.numpy as jnp

from ...bots.gd_personas import PERSONAS, WEIGHTS
from ...engine import BLITZ, END_ATTACK, END_TURN, FORTIFY, OCCUPY, PLACE, TRADE
from ...options import KIND_ATTACK, KIND_OCCUPY, KIND_REINFORCE
from ...state import HAND_MAX
from ..engine import Options
from ..obs import TurnLog
from ..state import State, take
from .data import BotData
from .gd_board import GDBoard
from .gd_choice import apply_step_variance, best_card_match, bonus_territory_of, draw, get_choice, iterative_array, random_range
from .gd_helper import Helper
from .gd_persona import BaseScorer, DeployContext, StackerScorer
from .numeric import I32, NONE, arange, count, first_true, move, precision


def weights_of(persona: str) -> dict[str, jnp.ndarray]:
    """A persona's weights (`gd_personas.WEIGHTS`, whole numbers 0 to 100) as int32 scalars, the
    form `gd_base` takes them in."""
    return {name: jnp.asarray(value, I32) for name, value in asdict(WEIGHTS[persona]).items()}


class Turn:
    """What one decision reads: the board as GD reads it, the helper over it and the persona's
    scorer (Stacker's, or the others' with `weights`), on the board `armies` where given (the
    move-in's). `trace` keeps every choice the decision makes, in order, as `(scores, candidates,
    chosen, found)`: the bot ignores it, and `check precision` reads where two precisions part."""

    def __init__(self, data: BotData, s: State, log: TurnLog, seed, weights: dict, stacker: bool, armies=None):
        slots = arange(HAND_MAX)[None, :]
        hand = jnp.take_along_axis(s.hand, s.active[:, None, None], axis=1)[:, 0]
        self.hand = jnp.where(slots < take(s.hand_len, s.active)[:, None], hand, -1)
        self.board = GDBoard(data, owner=s.owner, armies=s.armies if armies is None else armies, active=s.active,
                             to_place=s.reinf_to_place, hand_len=s.hand_len, eliminated=s.eliminated,
                             turn_order=s.turn_order, players=s.players, first_round=s.round == 0)
        helper = Helper(self.board, data, hand=self.hand, conquered_this_turn=log.captured,
                        attacks_this_turn=log.attacks)
        deploy = DeployContext(to_place=self.board.to_place, placed_on=log.placed_on, seed=seed)
        self.scorer = (StackerScorer if stacker else BaseScorer)(SimpleNamespace(**weights), helper, deploy)
        self.data = data
        self.seed = seed
        self.trace: list[tuple] = []

    def moves(self, kind, *fields):
        return move(kind, *fields, batch=self.board.batch)

    def in_gd_order(self, scores, candidates):
        """`getChoice` over territories `[B, 42]` (in map order) visited in GD's order: the territory
        chosen and whether there is one."""
        order = self.data.gd_order
        column, found = self.choose(scores[:, order], candidates[:, order])
        return order[column], found

    def choose(self, scores, candidates, rank=None):
        """`get_choice`, kept in the trace."""
        column, found = get_choice(scores, candidates, rank)
        self.trace.append((scores, candidates, column, found))
        return column, found

    def own_or_first(self, candidates):
        """Every territory `[B, 42]`, with those that aren't candidates replaced by a territory the
        seat owns, so the features are only ever worked out where GD would ask for them."""
        board = self.board
        first = first_true(board.countries(board.active))[0]
        return jnp.where(candidates, board.all_territories(), first[:, None])


def trading_now(s: State, o: Options, log: TurnLog):
    """Whether GD trades at this reinforcement (a trade is due, or it may and hasn't yet)."""
    return o.must_trade | (o.sets.any(-1) & (take(s.hand_len, s.active) >= 3) & (log.traded == 0))


def place(turn: Turn):
    board, scorer, seed = turn.board, turn.scorer, turn.seed
    to_place = board.to_place
    one = jnp.ones_like(to_place)
    amounts, listed, variance = iterative_array(one, to_place)
    scores, draws = scorer.deploy_units_amount(amounts, listed)
    scores = jnp.where((to_place == 1)[:, None] & (amounts == 1), 1.0, scores)
    draws = jnp.where(to_place == 1, 0, draws)
    column, found = turn.choose(scores, listed)
    chosen = jnp.where(found, take(amounts, column), 0)
    amount, draws = apply_step_variance(chosen, one, to_place, variance, seed, draws)

    countries = board.countries(board.active)
    country, found = turn.in_gd_order(scorer.deploy_country(turn.own_or_first(countries), amount), countries)
    # None scores above 0: a random one of the seat's territories, in GD's order.
    in_order = countries[:, turn.data.gd_order]
    pick = random_range(draw(seed, draws), 0, count(in_order))
    nth = in_order & (jnp.cumsum(in_order, 1, dtype=I32) - 1 == pick[:, None])
    fallback = turn.data.gd_order[first_true(nth)[0]]
    return turn.moves(PLACE, jnp.where(found, country, fallback), amount)


def trade(turn: Turn):
    board, data = turn.board, turn.data
    territory = data.card_territory[jnp.maximum(turn.hand, 0)]
    owned = (turn.hand >= 0) & (territory >= 0) & (board.owner(jnp.maximum(territory, 0)) == board.active[:, None])
    cards = best_card_match(data, turn.hand, owned)
    bonus = bonus_territory_of(data, cards, board.active, board.owners)
    return turn.moves(TRADE, cards[:, 0], cards[:, 1], cards[:, 2], bonus)


def attack(turn: Turn):
    """`ClassicAIAttack.ExecuteAction`: the best source, then its best target, blitzed to the end;
    the attack ends when no source, or the source's best target, scores above 0."""
    board, scorer = turn.board, turn.scorer
    sources = board.countries(board.active, 2)
    c = turn.own_or_first(sources)
    source, has_source = turn.in_gd_order(scorer.attack_source(c), sources)
    source = jnp.where(has_source, source, c[:, 0])
    targets, enemy = board.enemies(source)
    column, has_target = turn.choose(scorer.attack_target(source, targets), enemy)
    blitz = turn.moves(BLITZ, source, take(targets, column), 1)
    return jnp.where((has_source & has_target)[:, None], blitz, turn.moves(END_ATTACK))


def move_in_armies(s: State, o: Options):
    """The board as GD has it at a move-in: every surviving attacker still in the source and none
    yet in the captured territory. Games with no move-in pending ask about territory 0."""
    rows = arange(s.active.shape[0])
    frm, to = jnp.maximum(o.occ_from, 0), jnp.maximum(o.occ_to, 0)
    return s.armies.at[rows, frm].set(take(s.armies, frm) + take(s.armies, to)).at[rows, to].set(0)


def occupy(turn: Turn, o: Options):
    """The move-in after a capture, asked on the board `move_in_armies`."""
    frm, to = jnp.maximum(o.occ_from, 0), jnp.maximum(o.occ_to, 0)
    u = turn.board.units(frm)
    low = jnp.minimum(u - 1, 3)
    high = jnp.maximum(low, u - 1)
    amounts, listed, variance = iterative_array(low, high)
    column, found = turn.choose(turn.scorer.attack_move_units_amount(low, high, frm, to, amounts), listed)
    chosen = jnp.where(found, take(amounts, column), 0)
    c, _ = apply_step_variance(chosen, low, high, variance, turn.seed, jnp.zeros_like(low))
    return turn.moves(OCCUPY, jnp.where((c < low) | (c > high), high, c))


def fortify(turn: Turn):
    """`AIFortify.ExecuteAction`: one move, from the best source to the best territory joined to
    it, or none when neither scores above 0."""
    board, scorer, seed = turn.board, turn.scorer, turn.seed
    countries = board.countries(board.active)
    c = turn.own_or_first(countries)
    links, valid = board.links(c)
    joined = (valid & (board.owner(links) == board.active[:, None, None])).any(-1)
    scores = jnp.where((board.units(c) <= 1) | ~joined, 0.0, scorer.fortify_source(c))
    source, has_source = turn.in_gd_order(scores, countries)
    source = jnp.where(has_source, source, c[:, 0])
    order = board.connected(source[:, None])[:, 0]
    target, has_target = turn.choose(scorer.fortify_target(source, board.all_territories()), order < NONE, order)
    most = board.units(source) - 1
    one = jnp.ones_like(most)
    amounts, listed, variance = iterative_array(one, jnp.maximum(most, 1))
    column, found = turn.choose(scorer.fortify_move_units_amount(source, target, amounts), listed)
    chosen = jnp.where(found, take(amounts, column), 0)
    armies, _ = apply_step_variance(chosen, one, most, variance, seed, jnp.zeros_like(most))
    march = turn.moves(FORTIFY, source, target, armies)
    return jnp.where((has_source & has_target)[:, None], march, turn.moves(END_TURN))


def _play(data: BotData, s: State, o: Options, log: TurnLog, seed, weights: dict, stacker: bool):
    turn = Turn(data, s, log, seed, weights, stacker)
    reinforcing = jnp.where(trading_now(s, o, log)[:, None], trade(turn), place(turn))
    kind = o.kind[:, None]
    return jnp.where(kind == KIND_REINFORCE, reinforcing,
                     jnp.where(kind == KIND_ATTACK, attack(turn),
                               jnp.where(kind == KIND_OCCUPY, occupy(Turn(data, s, log, seed, weights, stacker, move_in_armies(s, o)), o),
                                         fortify(turn))))


def gd_base(data: BotData, weights: dict, s: State, o: Options, log: TurnLog, seed: jnp.ndarray) -> jnp.ndarray:
    """Each game's move `[B, 5]` int32 for its seat to move, playing the persona of `weights`
    (`weights_of`; any persona but Stacker, whose scoring is its own); `seed [B]` uint32 is each
    game's stream for this decision."""
    with precision(data.dtype):
        return _play(data, s, o, log, seed, weights, False)


def gd(data: BotData, persona: str, s: State, o: Options, log: TurnLog, seed: jnp.ndarray) -> jnp.ndarray:
    """`gd_base` for `persona`, Stacker included: it plays as Aggressive for good once it has ended
    a turn holding more armies than every other seat together (`log.stacker_swapped`)."""
    assert persona in PERSONAS, persona
    if persona != "stacker":
        return gd_base(data, weights_of(persona), s, o, log, seed)
    with precision(data.dtype):
        swapped = take(log.stacker_swapped, s.active)[:, None]
        return jnp.where(swapped, _play(data, s, o, log, seed, weights_of("aggressive"), False),
                         _play(data, s, o, log, seed, weights_of("stacker"), True))
