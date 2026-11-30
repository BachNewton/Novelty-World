"""A sharp net's phase end weighed against acting at all (`net.choose_main`): it ends only when
ending is likelier than every other legal choice summed. Fiddly where it could go wrong: the end
choice of either phase, a row where only the end is legal, and rows it must leave as plain argmax."""

import math

import torch

from riskgpu.selfplay.actions import ATTACK, END_ATTACK, END_TURN, FORTIFY, MAIN
from riskgpu.selfplay.net import NEG, choose_main


def row(choices: dict[int, float]) -> torch.Tensor:
    z = torch.full((MAIN,), NEG)
    for i, p in choices.items():
        z[i] = math.log(p)
    return z


def test_a_sharp_net_ends_a_phase_only_when_ending_outweighs_acting():
    attacks = {ATTACK + k: 0.74 / 5 for k in range(5)} | {ATTACK + 2: 0.18}
    z = torch.stack([
        row(attacks | {END_ATTACK: 0.26}),  # the end is the likeliest choice, acting likelier summed
        row({ATTACK: 0.2, ATTACK + 1: 0.2, END_ATTACK: 0.6}),  # ending outweighs acting
        row({FORTIFY + 3: 0.3, FORTIFY + 7: 0.3, END_TURN: 0.4}),  # the turn's end, outweighed
        row({END_TURN: 1.0}),  # nothing else legal
        row({ATTACK + 4: 0.7, ATTACK + 9: 0.3}),  # no end on offer
    ])
    assert z.argmax(1)[0] == END_ATTACK
    assert choose_main(z, greedy=True, weigh_ends=True).tolist() == [ATTACK + 2, END_ATTACK, FORTIFY + 3, END_TURN, ATTACK + 4]
    assert torch.equal(choose_main(z, greedy=True), z.argmax(1))


def test_the_jax_loop_weighs_ends_as_pytorch_does():
    import jax.numpy as jnp

    from riskgpu.jaxengine.loop import choose_main as jax_choose_main

    g = torch.Generator().manual_seed(0)
    z = torch.randn(512, MAIN, generator=g) * 3
    z[torch.rand(512, MAIN, generator=g) < 0.97] = NEG  # a few legal choices a row, the ends among them
    z[:128, END_ATTACK] = torch.randn(128, generator=g) + 7  # ends either side of the weighing's line
    z[128:256, END_TURN] = torch.randn(128, generator=g) + 7
    z[256:260] = NEG
    z[256:260, END_TURN] = 0.0  # only the end legal
    got = jax_choose_main(jnp.asarray(z.numpy()), None, True, True)
    assert got.tolist() == choose_main(z, greedy=True, weigh_ends=True).tolist()
