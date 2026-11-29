"""The JAX bots (`riskgpu/jaxengine/bots/`) move as the PyTorch ports' graphable forms do, which
`test_greedy.py`, `test_gd.py` and `test_gd_graphable.py` hold to the TypeScript bots:

- on the positions of random-legal games at 3 to 6 players whose seats the bots share, every bot
  asked at every decision, with the same turn log and stream, makes the port's move;
- games with a bot in every seat play in lockstep on the two engines, the JAX bots on the JAX
  engine and the ports on the PyTorch engine, every move and every state equal;
- seated in the play loop (`loop.py`'s `Bot`), on their own rows or every row, they play legal
  moves to each game's end.

`python -m riskgpu.jaxengine.bots.check` runs both at length (whole games to their end).
"""

import numpy as np
import pytest

jax = pytest.importorskip("jax")
import jax.numpy as jnp  # noqa: E402

from riskgpu.board import MAX_SEATS, Board  # noqa: E402
from riskgpu.data import best_tables_prefix  # noqa: E402
from riskgpu.tables import BlitzTables  # noqa: E402
from riskgpu.jaxengine import blitz  # noqa: E402
from riskgpu.jaxengine.bots import NAMES, make_bots  # noqa: E402
from riskgpu.jaxengine.bots.check import Bots, games, ieee, positions  # noqa: E402
from riskgpu.jaxengine.engine import Rules  # noqa: E402
from riskgpu.jaxengine.loop import Bot, Loop  # noqa: E402

# One batch size for every test, so each bot compiles once for the checks.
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


def test_the_bots_seated_in_the_play_loop_play_legal_moves_to_each_games_end(setup):
    bots, rules, tables = setup
    illegal = []

    def checked(move):
        def checked_move(s, log, keys):
            moves = move(s, log, keys)
            jax.debug.callback(lambda ok: illegal.append(int((~np.asarray(ok)).sum())),
                               rules.legal_move(s, rules.options(s), moves))
            return moves
        return checked_move

    caps = (None, 0.5, None, 0.5, None)
    loop = Loop(bots.board, tables, [Bot(checked(move), cap) for move, cap in zip(make_bots(bots.board, bots.tables).values(), caps)],
                jnp.float32)
    controller = np.random.default_rng(3).integers(0, len(NAMES), (BATCH, MAX_SEATS))
    g = loop.start([f"jax-bots-loop-{i}" for i in range(BATCH)], [3 + i % 4 for i in range(BATCH)], controller, 600, 5)
    g, totals = loop.play_out([None] * len(NAMES), g)
    assert bool(np.asarray(g.done).all())
    assert illegal and sum(illegal) == 0
    assert (np.asarray(g.s.winner) >= 0).sum() >= BATCH - 2, "bot-only tables end in a win"
