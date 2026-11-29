"""The TPU trainer's targets (`riskgpu/tpu/targets.py`) against the PyTorch trainer's own
(`selfplay/ppo.py`'s `advantages`, `Carry` and `Outcomes`) on the same buffers: rollouts of the
PyTorch environment with cut games (`--cap-score truncate`), games ending mid-rollout, held decisions
crossing several rollouts, both λs, and an outcome store that fills and overwrites its oldest.

What would silently spoil a TPU run read beside a PyTorch one: an advantage, return or outcome
target that differs, a decision trained that PyTorch wouldn't train (or the reverse), a held decision
kept, aged or dropped otherwise, and an outcome entry resolved against another game or seat. Beside
them, the one-seat-at-a-time reference of `test_truncate.py`, ported to the carry, as a check of
the JAX targets that doesn't go through PyTorch's vectorised code."""

import numpy as np
import pytest
import torch

jax = pytest.importorskip("jax")
import jax.numpy as jnp  # noqa: E402

from riskgpu.board import MAX_SEATS, Board  # noqa: E402
from riskgpu.data import load_best  # noqa: E402
from riskgpu.selfplay.env import GREEDY, LEARNER, Env, EnvConfig  # noqa: E402
from riskgpu.selfplay.net import Net  # noqa: E402
from riskgpu.selfplay.ppo import CARRIED, STORED, Carry, Outcomes, advantages, value_health  # noqa: E402
from riskgpu.tpu import targets as jt  # noqa: E402
from riskgpu.tpu.ppo import value_health as host_value_health  # noqa: E402

T, B, ROLLOUTS = 48, 16, 6
LAM, LAM_TURN, SHARE = 0.95, 0.7, 0.5
TARGET_KEYS = ("ended", "reward", "truncated", "active", "value", "learner", "turn", "game_id")


def to_jax(x: torch.Tensor) -> jnp.ndarray:
    a = x.numpy()
    if a.dtype.kind in "iu":
        a = a.astype(np.int32)
    return jnp.asarray(a)


def as_np(x) -> np.ndarray:
    return x.numpy() if isinstance(x, torch.Tensor) else np.asarray(x)


@pytest.fixture(scope="module")
def rollouts():
    """Each rollout's buffer, the PyTorch targets on it, its carry after `hold`, and for each of two
    outcome stores (one that overflows in a rollout, one that fills over several) the draws it made,
    its entries after `store` and `resolve`, and what it dropped. Every other rollout an update is
    taken to have trained the ready entries (`release`)."""
    board = Board.load("cpu")
    tables = load_best("cpu")
    tables.scaled_oversize = True
    torch.manual_seed(5)
    net = Net(16, 1, 2, 2, edges=board.edges, adjacency=board.adjacency)
    torch.manual_seed(11)
    cfg = EnvConfig(batch=B, sizes=(3, 4, 5, 6), size_weights=(0.5, 0.2, 0.15, 0.15), cap_low=6, cap_high=40, pool=8,
                    snapshots=0, horizon=T, bf16=False, cap_learner=1.0, cap_greedy=1.0, reward="win",
                    cap_score="truncate", time_discount=0.9)
    env = Env(cfg, board, tables, net, "cpu", seed_prefix="tpu-targets")
    env.kind_probs.zero_()
    env.kind_probs[LEARNER] = 0.2
    env.kind_probs[GREEDY] = 0.8
    env._draw_seats(torch.ones(B, dtype=torch.bool))
    carry = Carry(env.buf, B, "cpu")
    stores = {cap: Outcomes(env.buf, cap, "cpu", seed=3) for cap in (60, 2000)}
    out = []
    for r in range(ROLLOUTS):
        env.run(T)
        buf = {k: v.clone() for k, v in env.buf.items()}
        targets = advantages(env, None, LAM, carry=carry, lam_turn=LAM_TURN)
        record = {"buf": buf, "targets": {k: v.clone() for k, v in targets.items()}, "stores": {},
                  "health": value_health(env, targets), "size_index": env.size_index.numpy(), "sizes": cfg.sizes}
        learner = buf["learner"]
        for cap, outcomes in stores.items():
            draws = torch.rand(int(learner.sum()), generator=torch.Generator().set_state(outcomes.generator.get_state()))
            u = torch.ones(T, B)
            u[learner] = draws
            dropped = outcomes.store(buf, SHARE)
            outcomes.resolve(buf)
            entries = {k: getattr(outcomes, k).clone() for k in ("row", "seat", "game", "target", "born", "order",
                                                                   "used", "ready")}
            entries["fields"] = {k: v.clone() for k, v in outcomes.fields.items()}
            release = r % 2 == 1
            if release:
                outcomes.release(outcomes.ready.nonzero()[:, 0])
            record["stores"][cap] = {"u": u, "dropped": dropped, "entries": entries, "release": release}
        carry.hold(env, targets)
        record["carry"] = {"held": carry.held.clone(), "age": carry.age.clone(),
                           "fields": {k: v.clone() for k, v in carry.fields.items()}}
        out.append(record)
    return out


def jax_buf(buf: dict) -> dict:
    return {k: to_jax(buf[k]) for k in TARGET_KEYS}


def test_the_targets_and_the_carry_are_pytorchs(rollouts):
    cut_seen = held_seen = complete_seen = ended_seen = 0
    carry = jt.empty_carry({k: to_jax(rollouts[0]["buf"][k]) for k in CARRIED})
    for record in rollouts:
        buf, theirs = record["buf"], record["targets"]
        ours = jax.jit(jt.advantages, static_argnums=(2, 3))(jax_buf(buf), carry, LAM, LAM_TURN)
        for k in ("train", "hold", "complete", "cut", "mc_ok"):
            np.testing.assert_array_equal(np.asarray(ours[k]), as_np(theirs[k]), err_msg=k)
        for k in ("adv", "ret", "mc"):
            np.testing.assert_allclose(np.asarray(ours[k]), as_np(theirs[k]), rtol=1e-5, atol=1e-6, err_msg=k)
        fields = {k: to_jax(buf[k]) for k in CARRIED}
        carry, readings = jax.jit(jt.hold)(carry, fields, to_jax(buf["active"]), ours)
        assert int(readings["twice"]) == 0
        mine = record["carry"]
        np.testing.assert_array_equal(np.asarray(carry.held), as_np(mine["held"]))
        held = as_np(mine["held"])
        np.testing.assert_array_equal(np.asarray(carry.age)[held], as_np(mine["age"])[held])
        for k in CARRIED:
            np.testing.assert_array_equal(np.asarray(carry.fields[k])[held], as_np(mine["fields"][k])[held].astype(
                np.asarray(carry.fields[k]).dtype), err_msg=k)
        cut_seen += int(theirs["cut"].sum()) + int(buf["truncated"].sum())
        held_seen += int(theirs["hold"].sum())
        complete_seen += int(theirs["complete"].sum())
        ended_seen += int(buf["ended"].sum())
    assert cut_seen and held_seen and complete_seen and ended_seen > B, (cut_seen, held_seen, complete_seen, ended_seen)


@pytest.mark.parametrize("capacity", [60, 2000])
def test_the_outcome_store_is_pytorchs(rollouts, capacity):
    first = rollouts[0]["buf"]
    st = jt.empty_store({k: to_jax(first[k]) for k in STORED}, capacity)
    store, resolve = jax.jit(jt.store, static_argnums=(4,)), jax.jit(jt.resolve)
    readied = dropped_seen = 0
    for record in rollouts:
        buf, theirs = record["buf"], record["stores"][capacity]
        jb = jax_buf(buf)
        st, dropped = store(st, {k: to_jax(buf[k]) for k in STORED}, jb, jnp.asarray(theirs["u"].numpy()), SHARE)
        st, early = resolve(st, jb)
        assert int(early) == 0
        assert int(dropped) == theirs["dropped"]
        e = theirs["entries"]
        used = as_np(e["used"])
        np.testing.assert_array_equal(np.asarray(st.used), used)
        np.testing.assert_array_equal(np.asarray(st.ready), as_np(e["ready"]))
        for k in ("row", "seat", "game", "born", "order"):
            np.testing.assert_array_equal(np.asarray(getattr(st, k))[used], as_np(e[k])[used], err_msg=k)
        ready = as_np(e["ready"])
        np.testing.assert_allclose(np.asarray(st.target)[ready], as_np(e["target"])[ready], rtol=1e-6)
        for k in ("owner", "armies", "turn", "placed_on", "cap"):
            np.testing.assert_array_equal(np.asarray(st.fields[k])[used], as_np(e["fields"][k])[used], err_msg=k)
        readied += int(ready.sum())
        dropped_seen += theirs["dropped"]
        if theirs["release"]:
            st = jt.release_ready(st)
    # The small store overwrites its entries; the large one keeps them until their games end.
    assert dropped_seen > 0 if capacity == 60 else (readied > 0 and dropped_seen == 0)


def reference(buf: dict, held: np.ndarray, held_value: np.ndarray, held_turn: np.ndarray):
    """GAE one seat's chain at a time with the carry: a chain still open at the rollout's end holds
    its last decision (no target, not trained, the decisions before it bootstrapping from its
    value), a cut ends a chain on its last decision's own value, and a decision held from before
    completes on what follows it at step 0. `(adv [T + 6, B], train [T + 6, B])`."""
    learner, active, value, turn = (as_np(buf[k]) for k in ("learner", "active", "value", "turn"))
    ended, reward, truncated = (as_np(buf[k]) for k in ("ended", "reward", "truncated"))
    adv = np.zeros((T + MAX_SEATS, B), np.float64)
    train = np.zeros((T + MAX_SEATS, B), bool)
    for b in range(B):
        for s in range(MAX_SEATS):
            next_v = next_a = pending = 0.0
            next_turn, cut, open_ = 0, False, True
            for t in reversed(range(T)):
                if ended[t, b]:
                    next_v, next_a, pending = 0.0, 0.0, float(reward[t, b, s])
                    cut, open_ = bool(truncated[t, b, s]), False
                if active[t, b] == s and learner[t, b]:
                    lam = LAM if turn[t, b] == next_turn else LAM_TURN
                    if open_ or cut:
                        advantage = 0.0
                    else:
                        advantage = pending + next_v - value[t, b] + lam * next_a
                        train[t, b] = True
                    adv[t, b] = advantage
                    next_v, next_a, pending, next_turn = float(value[t, b]), advantage, 0.0, int(turn[t, b])
                    cut = open_ = False
            if held[s, b] and not open_ and not cut:
                lam = LAM if held_turn[s, b] == next_turn else LAM_TURN
                adv[T + s, b] = pending + next_v - held_value[s, b] + lam * next_a
                train[T + s, b] = True
    return adv, train


def test_the_targets_are_the_one_seat_at_a_time_reference(rollouts):
    carry = jt.empty_carry({k: to_jax(rollouts[0]["buf"][k]) for k in CARRIED})
    for record in rollouts:
        buf = record["buf"]
        ours = jt.advantages(jax_buf(buf), carry, LAM, LAM_TURN)
        adv, train = reference(buf, np.asarray(carry.held), np.asarray(carry.fields["value"]),
                               np.asarray(carry.fields["turn"]))
        np.testing.assert_array_equal(np.asarray(ours["train"]), train)
        np.testing.assert_allclose(np.asarray(ours["adv"])[train], adv[train], rtol=1e-5, atol=1e-5)
        carry, _ = jt.hold(carry, {k: to_jax(buf[k]) for k in CARRIED}, to_jax(buf["active"]), ours)


def test_the_value_readings_are_pytorchs(rollouts):
    """`fresh_value` and `ended_explained` (the log's readings of the head against real outcomes)."""
    seen = set()
    for record in rollouts:
        buf, theirs = record["buf"], record["targets"]
        active = as_np(buf["active"]).astype(np.int64)
        mc_seat = np.take_along_axis(as_np(theirs["mc"])[:T], active[..., None], 2)[..., 0]
        ours = host_value_health(as_np(buf["value"]), as_np(buf["learner"]), active, as_np(buf["game_id"]), mc_seat,
                                 as_np(theirs["mc_ok"])[:T], record["size_index"], record["sizes"], np.zeros(B, bool))
        assert ours.keys() == record["health"].keys()
        for k, v in record["health"].items():
            assert ours[k] == pytest.approx(v, rel=1e-5, abs=1e-6), k
        seen |= set(ours)
    assert {"fresh_value", "ended_explained"} <= seen
