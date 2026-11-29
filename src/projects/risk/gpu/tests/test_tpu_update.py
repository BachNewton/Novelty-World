"""The TPU trainer's update (`riskgpu/tpu/update.py`) against the PyTorch trainer's (`selfplay/ppo.py`'s
`update`) on the same batch: the same weights, the same samples in the same minibatches and chunks
(buffer steps and held decisions, some past the policy age), the same outcome entries, in float32.

What would silently spoil a TPU run read beside a PyTorch one: a loss term computed or weighted
otherwise (the slot losses are normalised per chunk, as PyTorch's are), an observation or legal mask
rebuilt otherwise from a kept state, a different gradient clip or Adam step, or a moving average
moved otherwise. Each would show here as a loss term or a weight after two optimizer steps."""

import types

import numpy as np
import pytest
import torch

jax = pytest.importorskip("jax")
import jax.numpy as jnp  # noqa: E402

from riskgpu.board import Board  # noqa: E402
from riskgpu.data import load_best  # noqa: E402
from riskgpu.jaxengine.engine import Rules  # noqa: E402
from riskgpu.selfplay.env import GREEDY, LEARNER, Env, EnvConfig  # noqa: E402
from riskgpu.selfplay.parity import random_net  # noqa: E402
from riskgpu.selfplay.ppo import STORED, Averages, Carry, Outcomes, advantages, update  # noqa: E402
from riskgpu.tpu.convert import from_torch  # noqa: E402
from riskgpu.tpu.net import Forward, constants  # noqa: E402
from riskgpu.tpu.update import SAMPLE, TERMS, Coefs, Steps  # noqa: E402
from riskgpu.tpu.update import update as jax_update  # noqa: E402

T, B, CHUNK, SEED = 48, 16, 40, 77
ARGS = types.SimpleNamespace(epochs=1, chunk=CHUNK, clip=0.2, vf=0.5, vo=0.25, aux=0.25, ent=0.01, grad_clip=1.0,
                             carry_policy_age=1, vz=0.5)


def to_jax(x: torch.Tensor) -> jnp.ndarray:
    a = x.numpy()
    return jnp.asarray(a.astype(np.int32) if a.dtype.kind in "iu" else a)


def test_one_update_is_pytorchs():
    board = Board.load("cpu")
    tables = load_best("cpu")
    tables.scaled_oversize = True
    net = random_net(16, 1, 2, 2, board, seed=5)
    torch.manual_seed(11)
    cfg = EnvConfig(batch=B, sizes=(3, 4, 5, 6), size_weights=(0.25, 0.25, 0.25, 0.25), cap_low=6, cap_high=24, pool=8,
                    snapshots=0, horizon=T, bf16=False, cap_learner=1.0, cap_greedy=1.0, cap_score="truncate")
    env = Env(cfg, board, tables, net, "cpu", seed_prefix="tpu-update")
    env.kind_probs.zero_()
    env.kind_probs[LEARNER] = 0.5
    env.kind_probs[GREEDY] = 0.5
    env._draw_seats(torch.ones(B, dtype=torch.bool))
    carry = Carry(env.buf, B, "cpu")
    outcomes = Outcomes(env.buf, 2000, "cpu", seed=3)
    for r in range(4):
        env.run(T)
        targets = advantages(env, None, 0.95, carry=carry)
        outcomes.store(env.buf, 0.5)
        outcomes.resolve(env.buf)
        if r < 3:
            carry.hold(env, targets)
    train, ready, ready_mask = targets["train"], outcomes.ready.nonzero()[:, 0], outcomes.ready.numpy().copy()
    n = int(train.sum())
    assert ready.numel() > 4 and int((carry.held & (carry.age > 1)).sum()) > 0, "too few outcome entries or stale held decisions"
    ARGS.minibatch = -(-n // 2)

    # The JAX side's inputs, taken before PyTorch's update moves anything.
    params = {k: jnp.asarray(v) for k, v in from_torch(net.state_dict()).items()}
    data = {"table": {k: jnp.concatenate([to_jax(env.buf[k]), to_jax(carry.fields[k])]) for k in SAMPLE},
            "targets": {**{k: to_jax(targets[k]) for k in ("adv", "ret", "mc", "mc_ok")},
                        "age": jnp.concatenate([jnp.zeros((T, B), jnp.int32), to_jax(carry.age)])},
            "ahead": {"share": to_jax(env.buf["share"]), "game_id": to_jax(env.buf["game_id"])},
            "store": {k: to_jax(outcomes.fields[k]) for k in STORED}, "target": to_jax(outcomes.target)}
    torch.manual_seed(SEED)
    perm = train.nonzero()[torch.randperm(n)]
    entries = ready[torch.randperm(ready.numel(), generator=torch.Generator().set_state(outcomes.generator.get_state()))]
    orders = [([(perm[:, 0] * B + perm[:, 1]).numpy()], [entries.numpy()])]

    opt = torch.optim.Adam(net.parameters(), lr=3e-4, eps=1e-5)
    averages = Averages(net, [2])
    torch.manual_seed(SEED)
    theirs = update(net, opt, env, targets, ARGS, carry, averages, outcomes)

    steps = Steps(Rules(board), Forward(constants(board.edges.numpy(), board.adjacency.numpy()), jnp.float32),
                  jax.devices()[:1], Coefs(ARGS.clip, ARGS.vf, ARGS.vo, ARGS.aux, ARGS.ent, ARGS.vz, ARGS.grad_clip,
                                           ARGS.carry_policy_age, cfg.aux_steps, T, False), CHUNK)
    state = {"params": params, "opt": {"m": jax.tree.map(jnp.zeros_like, params), "v": jax.tree.map(jnp.zeros_like, params),
                                        "t": jnp.float32(0)}, "ema": {2: jax.tree.map(jnp.copy, params)}}
    ours = jax_update(steps, state, data, train.numpy(), ready_mask, 1, ARGS.minibatch, 3e-4, np.random.default_rng(0),
                      orders)

    assert ours["samples"] == theirs["samples"] == n
    for k in (*TERMS, "vz"):
        np.testing.assert_allclose(ours[k], theirs[k], rtol=2e-4, atol=1e-6, err_msg=k)
    for k, v in net.state_dict().items():
        np.testing.assert_allclose(np.asarray(state["params"][k]), v.numpy(), rtol=1e-5, atol=1e-6, err_msg=k)
        np.testing.assert_allclose(np.asarray(state["ema"][2][k]), averages.states[2][k].numpy(), rtol=1e-5, atol=1e-6,
                                   err_msg=f"ema {k}")
