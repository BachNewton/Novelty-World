"""The bulk recorder (`riskgpu/selfplay/bulk.py`): with its pool holding every game it records
exactly `record.py`'s shard of them, and a run stopped and resumed records every decision of every
game once, the same as an unbroken run."""

import pytest
import torch

from riskgpu.board import Board
from riskgpu.data import load_best
from riskgpu.selfplay import bulk, distil, record
from riskgpu.selfplay.parity import random_net

SEARCH = ["--players", "3", "--k", "2", "--r", "2", "--leaf", "turn", "--cap", "4", "--skip-mass", "0.6", "--skipped",
          "--device", "cpu", "--no-bf16"]


@pytest.fixture(scope="module")
def setup(tmp_path_factory):
    board = Board.load("cpu")
    tables = load_best("cpu")
    tables.scaled_oversize = True
    net = random_net(32, 1, 4, 2, board, seed=3)
    net.requires_grad_(False)
    ckpt = str(tmp_path_factory.mktemp("ckpt") / "net.pt")
    torch.save({"net": net.state_dict(), "config": net.config()}, ckpt)
    return board, tables, net, ckpt


def run_bulk(setup, folder: str, extra: list[str]) -> dict:
    board, tables, net, ckpt = setup
    args = bulk.parser().parse_args(["--ckpt", ckpt, "--dir", folder, *SEARCH, "--threads", "0", *extra])
    return bulk.bulk(args, net, board, tables, record.search_config(args, bf16=False), "cpu")


def by_decision(folder: str) -> dict:
    """Every sample field, its rows ordered by game and decision; the games' results by index."""
    data = distil.Recording(folder)
    key = data.x["game"].to(torch.int64) * 100_000 + data.x["decision"].to(torch.int64)
    assert torch.unique(key).shape[0] == key.shape[0], "a decision recorded twice"
    order = key.argsort()
    return {"x": {k: v[order] for k, v in data.x.items()}, "scores": data.scores}


def same(a: dict, b: dict) -> None:
    assert a["x"].keys() == b["x"].keys()
    for k in a["x"]:
        assert torch.equal(a["x"][k], b["x"][k]), k
    assert torch.equal(a["scores"], b["scores"])


def test_a_pool_holding_every_game_records_what_record_py_records(setup, tmp_path):
    board, tables, net, ckpt = setup
    args = record.parser().parse_args(["--ckpt", ckpt, "--dir", str(tmp_path / "r"), "--games", "4",
                                       "--shard-games", "4", *SEARCH])
    record.record(args, net, board, tables, record.search_config(args, bf16=False), "cpu")
    out = run_bulk(setup, str(tmp_path / "b"), ["--pool", "4", "--games", "4"])
    assert out["games"] == 4 and out["ended"] == "done"
    same(by_decision(str(tmp_path / "r")), by_decision(str(tmp_path / "b")))


def test_a_run_stopped_and_resumed_records_each_decision_once_as_an_unbroken_run_does(setup, tmp_path):
    whole = run_bulk(setup, str(tmp_path / "whole"), ["--pool", "2", "--games", "5"])
    folder = str(tmp_path / "parts")
    first = run_bulk(setup, folder, ["--pool", "2", "--games", "5", "--save-minutes", "0", "--stop-steps", "7"])
    assert first["ended"] == "stopped"
    second = run_bulk(setup, folder, ["--pool", "2", "--games", "5", "--save-minutes", "0", "--resume"])
    assert second["ended"] == "done" and second["games"] == whole["games"] == 5
    assert second["shards"] > 1
    same(by_decision(str(tmp_path / "whole")), by_decision(folder))
