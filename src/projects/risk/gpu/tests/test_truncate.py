"""A game the cap cuts is unfinished, not a result (`--cap-score truncate`, `riskgpu/selfplay/env.py`,
`ppo.py`), and a net without the clock can start from one that reads it (`--init-clock`,
`riskgpu/selfplay/net.py`).

What would silently spoil a run on them: a survivor of a cut game trained toward a score the game
never gave (the cap's placeholder), a survivor's last decision trained at all, an outcome target or
a statistic read from an unfinished game, the credit before the cut drifting from one seat's chain
worked by hand, and a folded net that doesn't play as its checkpoint did at the folded reading."""

import pytest
import torch

from riskgpu.board import MAX_SEATS, Board
from riskgpu.data import load_best
from riskgpu.selfplay.env import GREEDY, LEARNER, Env, EnvConfig
from riskgpu.selfplay.net import Net, init_from
from riskgpu.selfplay.obs import CLOCK, GLOBAL, NODE, SLOT
from riskgpu.selfplay.ppo import Carry, Outcomes, advantages

# Not a score the `winner` reward gives (±1), so a target shows whether a cut game's placeholder reached it.
OWN = 0.3


class OwnValue(Net):
    """A net whose value for every slot is OWN."""

    def heads_main(self, x):
        logits, value, aux = super().heads_main(x)
        return logits, torch.full_like(value, OWN), aux


@pytest.fixture(scope="module")
def world():
    board = Board.load("cpu")
    tables = load_best("cpu")
    tables.scaled_oversize = True
    return board, tables


def make_env(world, net_cls=Net, cap_score: str = "truncate", horizon: int = 96) -> Env:
    board, tables = world
    torch.manual_seed(5)
    net = net_cls(16, 1, 2, 2, edges=board.edges, adjacency=board.adjacency)
    torch.manual_seed(11)
    # 3-player tables mostly of greedy, cut at 8 to 40 player-turns, and the first deal played
    # through untrained: each rollout then holds games won and games cut.
    cfg = EnvConfig(batch=16, sizes=(3,), size_weights=(1.0,), cap_low=8, cap_high=40, pool=8,
                    snapshots=0, horizon=horizon, bf16=False, cap_learner=1.0, cap_greedy=1.0,
                    reward="winner", cap_score=cap_score)
    env = Env(cfg, board, tables, net, "cpu", seed_prefix="truncate")
    env.kind_probs.zero_()
    env.kind_probs[LEARNER] = 0.25
    env.kind_probs[GREEDY] = 0.75
    env._draw_seats(torch.ones(cfg.batch, dtype=torch.bool))
    for _ in range(2):
        env.run(horizon)
    env.take_stats()
    return env


def reference(buf: dict, boot: torch.Tensor, lam: float) -> tuple[torch.Tensor, torch.Tensor]:
    """GAE one seat's chain at a time, a cut ending the chain on its last decision's own value:
    the advantages, and the decisions that are a cut's last (no target, not trained)."""
    T, B = buf["learner"].shape
    adv = torch.zeros(T, B)
    last = torch.zeros(T, B, dtype=torch.bool)
    for b in range(B):
        for s in range(MAX_SEATS):
            next_v, next_a, pending, cut = boot[b, s], torch.tensor(0.0), torch.tensor(0.0), False
            for t in reversed(range(T)):
                if buf["ended"][t, b]:
                    next_v, next_a, pending = torch.tensor(0.0), torch.tensor(0.0), buf["reward"][t, b, s]
                    cut = bool(buf["truncated"][t, b, s])
                if int(buf["active"][t, b]) == s and buf["learner"][t, b]:
                    advantage = torch.tensor(0.0) if cut else (pending + next_v - buf["value"][t, b]) + lam * next_a
                    last[t, b] = cut
                    adv[t, b] = advantage
                    next_v, next_a, pending, cut = buf["value"][t, b], advantage, torch.tensor(0.0), False
    return adv, last


def test_a_cut_seats_chain_ends_on_its_own_value(world):
    env = make_env(world)
    env.run(96)
    truncated = env.buf["truncated"]
    assert int(truncated.sum()) > 5, "the test saw too few cut games"
    assert bool((env.buf["ended"] & ~truncated.any(2)).any()), "the test saw no game won"
    # Only survivors of a cut game: never a seat of a won game, never a seat already out.
    assert not bool(truncated.any(2)[env.buf["ended"]].logical_and(
        env.buf["reward"][env.buf["ended"]].abs().eq(1).all(1)).any())

    boot = env.bootstrap()
    targets = advantages(env, boot, 0.95)
    adv, last = reference(env.buf, boot, 0.95)
    assert int(last.sum()) > 0
    assert torch.equal(targets["train"], env.buf["learner"] & ~last)
    mine = targets["train"]
    assert torch.allclose(targets["adv"][mine], adv[mine], atol=1e-6)


def test_no_target_reads_a_cut_games_placeholder(world):
    # λ = 0 and one value everywhere: a trained target is OWN or a real score, ±1, never the cut's 0.
    env = make_env(world, OwnValue)
    carry = Carry(env.buf, env.cfg.batch, "cpu")
    seen_cut = 0
    for _ in range(3):
        env.run(96)
        seen_cut += int(env.buf["truncated"].sum())
        targets = advantages(env, None, 0.0, carry=carry)
        ret = targets["ret"][targets["train"]]
        assert ((ret - OWN).abs() < 1e-6).logical_or((ret.abs() - 1).abs() < 1e-6).all(), ret.unique()
        mc = targets["mc"][targets["mc_ok"]]
        assert ((mc.abs() - 1).abs() < 1e-6).logical_or(mc == 0).all()
        carry.hold(env, targets)
    assert seen_cut > 0

    # The same games scored as before: the placeholder is no score, so the old rule sees a cap's.
    env = make_env(world, OwnValue, cap_score="loss")
    env.run(96)
    assert not bool(env.buf["truncated"].any())


def test_an_outcome_entry_of_a_cut_seat_leaves_the_store_untrained(world):
    env = make_env(world)
    outcomes = Outcomes(env.buf, 4000, "cpu", seed=0)
    env.run(96)
    outcomes.store(env.buf, 1.0)
    stored = int(outcomes.used.sum())
    outcomes.resolve(env.buf)
    ready = outcomes.ready.nonzero()[:, 0]
    assert ready.numel() > 0 and int(outcomes.used.sum()) < stored, "nothing was resolved or nothing released"
    assert ((outcomes.target[ready].abs() - 1).abs() < 1e-6).all()


def test_the_statistics_count_no_cut_seat(world):
    env = make_env(world)
    env.run(96)
    st = env.take_stats()
    decided_seats = sum(st["decisive_seats"])
    assert st["capped"] > 0 and sum(st["seats"]) > 0
    # Every seat counted has a score: a winner's +1 or a seat out before the end's −1.
    assert abs(sum(st["score"]) - (2 * sum(st["wins"]) - sum(st["seats"]))) < 1e-6
    assert decided_seats >= sum(st["wins"])


def test_a_net_folded_from_a_clock_checkpoint_plays_as_it_did_at_that_reading(world):
    board, _ = world
    torch.manual_seed(3)
    clocked = Net(16, 1, 2, 2, edges=board.edges, adjacency=board.adjacency, clock=True)
    with torch.no_grad():
        clocked.glob_in.weight[:, GLOBAL:GLOBAL + CLOCK].normal_()
    plain = Net(16, 1, 2, 2, edges=board.edges, adjacency=board.adjacency)
    init_from(plain, {"net": clocked.state_dict()}, clock_at=250)

    torch.manual_seed(4)
    node, slot, glob = torch.randn(5, 42, NODE), torch.randn(5, 6, SLOT), torch.randn(5, GLOBAL)
    with torch.no_grad():
        at = clocked.heads_main(clocked.trunk(node, slot, torch.cat([glob, torch.full((5, CLOCK), 2.5)], 1)))
        folded = plain.heads_main(plain.trunk(node, slot, glob))
        other = clocked.heads_main(clocked.trunk(node, slot, torch.cat([glob, torch.full((5, CLOCK), 0.5)], 1)))
    for x, y in zip(at, folded):
        assert torch.allclose(x, y, atol=1e-5)
    assert not torch.allclose(other[1], folded[1], atol=1e-5), "the clock's weights did nothing to fold"

    with pytest.raises(AssertionError, match="give clock_at"):
        init_from(Net(16, 1, 2, 2, edges=board.edges, adjacency=board.adjacency), clocked.state_dict())
    with pytest.raises(AssertionError, match="has none to fold"):
        init_from(Net(16, 1, 2, 2, edges=board.edges, adjacency=board.adjacency), plain.state_dict(), clock_at=250)
