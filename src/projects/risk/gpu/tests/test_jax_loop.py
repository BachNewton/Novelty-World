"""The JAX play loop (`riskgpu/jaxengine/loop.py`): a controller run only on its own rows plays the
games it plays run on every row; a row past a capacity waits untouched, the longest-waiting first;
the batch spread over eight devices plays the games one device plays, with no traffic between them;
and a game's scores are `env.scores`."""

import os
import subprocess
import sys

import numpy as np
import pytest
import torch

jax = pytest.importorskip("jax")
import jax.numpy as jnp  # noqa: E402

from riskgpu.board import MAX_SEATS, Board  # noqa: E402
from riskgpu.data import best_tables_prefix  # noqa: E402
from riskgpu.selfplay.env import scores as torch_scores  # noqa: E402
from riskgpu.selfplay.parity import random_net  # noqa: E402
from riskgpu.tpu.convert import from_torch  # noqa: E402
from riskgpu.jaxengine import blitz  # noqa: E402
from riskgpu.jaxengine.loop import Loop, Net, Uniform, scores  # noqa: E402

GPU = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BATCH = 48
TICKS = 40


def tiny_params(board, seed: int, clock: bool) -> dict:
    net = random_net(32, 2, 4, 2, board, seed=seed, clock=clock)
    return {k: jnp.asarray(v) for k, v in from_torch(net.state_dict()).items()}


def league(board, tables, caps, devices=None):
    """A sampling clock net, a greedy net and `Uniform`, at 3 to 6 players: `(loop, params, games)`."""
    loop = Loop(board, tables, [Net(True, False, caps[0]), Net(False, True, caps[1]), Uniform(caps[2])], jnp.float32,
                devices)
    params = [tiny_params(board, 3, True), tiny_params(board, 4, False), None]
    controller = np.random.default_rng(0).integers(0, 3, (BATCH, MAX_SEATS))
    players = np.array([3, 4, 5, 6] * (BATCH // 4))
    caps_of_games = np.random.default_rng(1).integers(150, 601, BATCH)
    g = loop.start([f"loop-{i}" for i in range(BATCH)], players, controller, caps_of_games, 7)
    return loop, params, g


def leaves(tree) -> list[np.ndarray]:
    return [np.asarray(x) for x in jax.tree.leaves(tree)]


@pytest.fixture(scope="module")
def board():
    return Board.load("cpu")


@pytest.fixture(scope="module")
def tables():
    return blitz.Tables.of(blitz.cached_thresholds(best_tables_prefix()))


def test_a_controller_on_its_own_rows_plays_the_games_it_plays_on_every_row(board, tables):
    """A capacity of every row gathers each controller's rows and scatters its choices back, and no
    row ever waits, so the games, choices and their odds are those of running on every row in place."""
    runs = []
    for caps in ((None, None, None), (1.0, 1.0, 1.0)):
        loop, params, g = league(board, tables, caps)
        g, tally, rec = loop.run(params, g, tables, TICKS, True)
        assert int(tally.unserved.sum()) == 0
        runs.append((g, rec))
    (g_all, rec_all), (g_own, rec_own) = runs
    for a, b in zip(leaves((g_all, rec_all)), leaves((g_own, rec_own))):
        np.testing.assert_array_equal(a, b)
    moved = np.asarray(rec_all.moved)
    assert moved.sum() > BATCH * TICKS * 0.9
    assert {0, 1, 2} <= set(np.asarray(rec_all.controller)[moved].tolist())


def test_a_row_past_capacity_waits_untouched_the_longest_waiting_served_first(board, tables):
    loop, params, g = league(board, tables, (0.25, 0.25, 0.25))
    capacity = int(0.25 * BATCH)
    g, tally, rec = loop.run(params, g, tables, TICKS, True)
    moved, controller = np.asarray(rec.moved), np.asarray(rec.controller)
    ended_before = np.concatenate([np.zeros((1, BATCH), int), np.asarray(rec.ended).cumsum(0)[:-1]])
    due = (np.asarray(rec.s.phase) != 3) & (ended_before == 0)
    waited = np.zeros(BATCH, int)
    longest = 0
    states = [np.asarray(x) for x in rec.s]
    for t in range(TICKS):
        for c in range(3):
            mine = due[t] & (controller[t] == c)
            served = mine & moved[t]
            assert served.sum() == min(capacity, mine.sum()), (t, c)
            if served.any() and (mine & ~moved[t]).any():
                assert waited[served].min() >= waited[mine & ~moved[t]].max(), (t, c)
        if t + 1 < TICKS:
            still = due[t] & ~moved[t]
            for x in states:
                np.testing.assert_array_equal(x[t + 1][still], x[t][still])
        waited = np.where(due[t] & ~moved[t], waited + 1, 0)
        longest = max(longest, waited.max())
    assert int(tally.unserved.sum()) == int((due & ~moved).sum()) > 0
    assert int(tally.longest_wait.max()) == longest


def test_a_games_scores_are_the_environments(board):
    rng = np.random.default_rng(5)
    n = 256
    players = rng.integers(3, 7, n)
    eliminated = (rng.random((n, MAX_SEATS)) < 0.4) & (np.arange(MAX_SEATS)[None] < players[:, None])
    in_game = players - eliminated.sum(1)
    places = np.where(eliminated, rng.integers(2, 7, (n, MAX_SEATS)), 1)
    won = rng.random(n) < 0.5
    turn = rng.integers(1, 601, n)
    for reward in ("win", "place", "winner"):
        for cap_score in ("survivors", "loss", "truncate"):
            for discount in (1.0, 0.9):
                ours = scores(jnp.asarray(players, jnp.int32), jnp.asarray(places, jnp.int32), jnp.asarray(eliminated),
                              jnp.asarray(won), jnp.asarray(in_game, jnp.int32), reward, cap_score,
                              jnp.asarray(turn, jnp.int32), discount)
                theirs = torch_scores(torch.from_numpy(players), torch.from_numpy(places), torch.from_numpy(eliminated),
                                      torch.from_numpy(won), torch.from_numpy(in_game), reward, cap_score,
                                      torch.from_numpy(turn), discount)
                np.testing.assert_allclose(np.asarray(ours), theirs.numpy(), rtol=1e-6, atol=1e-6)


def test_the_games_are_the_same_on_one_device_and_on_eight():
    """Run in a process of its own (this file as a script), since JAX's device count is fixed when it starts."""
    env = {**os.environ, "XLA_FLAGS": "--xla_force_host_platform_device_count=8", "JAX_PLATFORMS": "cpu",
           "PYTHONPATH": GPU}
    done = subprocess.run([sys.executable, os.path.abspath(__file__)], cwd=GPU, env=env, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr[-3000:]
    assert "8 devices: the same games" in done.stdout


def sharded_games_are_unsharded_ones():
    board = Board.load("cpu")
    tables = blitz.Tables.of(blitz.cached_thresholds(best_tables_prefix()))
    devices = jax.devices()
    assert len(devices) == 8, devices
    runs = []
    for on in (devices[:1], devices):
        loop, params, g = league(board, tables, (None, 1.0, 1.0), on)
        g, tally, rec = loop.run(params, g, tables, TICKS, True)
        assert int(tally.unserved.sum()) == 0
        assert len(g.s.armies.sharding.device_set) == len(on)
        runs.append((g, rec))
        hlo = loop.run.lower(params, g, tables, TICKS, True).compile().as_text()
        for collective in ("all-gather", "all-reduce", "all-to-all", "collective-permute", "reduce-scatter"):
            assert collective not in hlo, f"{collective} in the step on {len(on)} devices"
    for a, b in zip(leaves(runs[0]), leaves(runs[1])):
        # A device's smaller batch may round a log-probability's last bit otherwise; every move,
        # state and choice is the same.
        if np.issubdtype(a.dtype, np.floating):
            np.testing.assert_allclose(a, b, rtol=1e-6, atol=1e-6)
        else:
            np.testing.assert_array_equal(a, b)
    print("8 devices: the same games")


if __name__ == "__main__":
    sharded_games_are_unsharded_ones()
