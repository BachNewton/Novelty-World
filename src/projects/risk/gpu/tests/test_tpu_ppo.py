"""The TPU trainer end to end (`riskgpu/tpu/ppo.py`), tiny, on the CPU: a league of the learner, its
snapshots, an anchor and greedy, with the carry, the outcome store and the moving averages, on one
device and on eight. What would waste a TPU session: a run that can't write a record with the PyTorch
trainer's keys, a snapshot the PyTorch tools can't load, a run that doesn't resume where it stopped,
or a batch that doesn't spread over a session's eight chips."""

import json
import os
import subprocess
import sys

import pytest
import torch

pytest.importorskip("jax")

from riskgpu.board import Board  # noqa: E402
from riskgpu.selfplay.ladder import load_net  # noqa: E402
from riskgpu.selfplay.parity import random_net  # noqa: E402

GPU = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Keys every iteration writes, with the PyTorch trainer's meanings, and the rates.
EVERY = ("iter", "steps", "rollout_s", "update_s", "steps_per_s", "decisions_per_s", "samples_per_s", "lr", "explained",
         "games", "capped", "turns", "unserved", "longest_wait", "pg", "v", "vo", "aux", "ent", "kl", "clip", "samples",
         "carried", "carried_trained", "outcome_ready", "outcome_waiting", "outcome_dropped", "carried_value_only",
         "learner_unserved", "learner_decision_share", "greedy_unserved", "greedy_decision_share", "snap0_decision_share")
# Keys an iteration writes once games have ended, and been dealt again.
ENDED = ("learner_score", "learner_score_undiscounted", "learner_win", "learner_seats", "greedy_seats", "snap0_seats",
         "fresh_value", "ended_first_value", "outcome_bias", "vz", "carried_age")


def recipe(tmp, name: str) -> list[str]:
    board = Board.load("cpu")
    for path, seed in (("init.pt", 1), ("anchor.pt", 2)):
        if not os.path.exists(os.path.join(tmp, path)):
            torch.save(random_net(16, 1, 2, 4, board, seed=seed).state_dict(), os.path.join(tmp, path))
    return ["--name", name, "--dir", os.path.join(tmp, name), "--batch", "16", "--horizon", "16", "--cap-low", "2",
            "--cap-high", "4", "--width", "16", "--layers", "1", "--heads", "2", "--epochs", "2", "--minibatch", "48",
            "--chunk", "16", "--init", os.path.join(tmp, "init.pt"), "--league-fixed", os.path.join(tmp, "anchor.pt"),
            "--self-share", "0.4", "--snapshot-share", "0.4", "--snapshots", "2", "--snapshot-every", "1",
            "--ckpt-every", "1", "--outcome-share", "0.5", "--outcome-store", "4000", "--ema", "2", "--deal-spread", "1",
            "--cap-score", "loss", "--time-discount", "0.9", "--lam-turn", "0.8", "--no-bf16", "--seed", "3"]


def records(folder: str) -> list[dict]:
    with open(os.path.join(folder, "log.jsonl")) as f:
        return [json.loads(line) for line in f]


def test_a_run_logs_snapshots_and_resumes(tmp_path):
    from riskgpu.tpu.ppo import main
    tmp = str(tmp_path)
    args = recipe(tmp, "one")
    assert main([*args, "--iters", "3"]) == 0
    assert main([*args, "--iters", "4", "--resume"]) == 0
    log = records(os.path.join(tmp, "one"))
    assert [r["iter"] for r in log] == [1, 2, 3, 4]
    missing = [k for k in EVERY if any(k not in r for r in log)] + [k for k in ENDED if all(k not in r for r in log)]
    assert not missing, missing
    folder = os.path.join(tmp, "one")
    board = Board.load("cpu")
    for name in ("snap-4.pt", "ema2-4.pt"):
        load_net(os.path.join(folder, name), board, "cpu")
    latest = torch.load(os.path.join(folder, "latest.pt"), weights_only=False)
    assert latest["iteration"] == 4 and len(latest["league"]) == 4
    assert torch.equal(latest["net"]["glob_in.weight"], torch.load(os.path.join(folder, "snap-4.pt"), weights_only=False)["glob_in.weight"])
    assert int(latest["opt"]["state"][0]["step"]) > 0


def test_a_run_spreads_over_eight_devices(tmp_path):
    """In a process of its own, since JAX's device count is fixed when it starts."""
    env = {**os.environ, "XLA_FLAGS": f"{os.environ.get('XLA_FLAGS', '')} --xla_force_host_platform_device_count=8",
           "JAX_PLATFORMS": "cpu", "PYTHONPATH": GPU}
    args = recipe(str(tmp_path), "eight")
    done = subprocess.run([sys.executable, "-m", "riskgpu.tpu.ppo", *args, "--iters", "2", "--require", "cpu"], cwd=GPU,
                          env=env, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr[-3000:]
    assert "over 8 x" in done.stdout
    log = records(os.path.join(str(tmp_path), "eight"))
    assert [r["iter"] for r in log] == [1, 2]
