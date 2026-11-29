"""The JAX bots (`riskgpu/jaxengine/bots/`) move as the PyTorch ports' graphable forms do, which
`test_greedy.py`, `test_gd.py` and `test_gd_graphable.py` hold to the TypeScript bots:

- on the positions of random-legal games at 3 to 6 players whose seats the bots share, every bot
  asked at every decision, with the same turn log and stream, makes the port's move;
- games with a bot in every seat play in lockstep on the two engines, the JAX bots on the JAX
  engine and the ports on the PyTorch engine, every move and every state equal.

`python -m riskgpu.jaxengine.bots.check` runs both at length (whole games to their end).
"""

import pytest

jax = pytest.importorskip("jax")

from riskgpu.board import Board  # noqa: E402
from riskgpu.data import best_tables_prefix  # noqa: E402
from riskgpu.tables import BlitzTables  # noqa: E402
from riskgpu.jaxengine import blitz  # noqa: E402
from riskgpu.jaxengine.bots import NAMES  # noqa: E402
from riskgpu.jaxengine.bots.check import Bots, games, ieee, positions  # noqa: E402
from riskgpu.jaxengine.engine import Rules  # noqa: E402

# One batch size for both tests, so each bot compiles once.
BATCH = 16


@pytest.fixture(scope="module")
def setup():
    board = Board.load("cpu")
    tables = BlitzTables.load(best_tables_prefix(), "cpu")
    ieee()
    return Bots(board, tables), Rules(board), blitz.Tables.of(blitz.cached_thresholds(best_tables_prefix(), tables))


def test_every_bot_moves_as_its_pytorch_port_on_random_legal_positions(setup):
    report = positions(*setup, games=BATCH, ticks=60)
    print(report.summary())
    assert report.disagreements == []
    assert all(report.decisions[name] > 500 for name in NAMES)


def test_games_with_a_bot_in_every_seat_play_in_lockstep_on_both_engines(setup):
    report = games(*setup, n=BATCH, cap=600, ticks=120)
    print(report.summary())
    assert report.disagreements == []
    assert all(report.decisions[name] > 50 for name in NAMES)
