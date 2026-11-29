"""The JAX bots (`riskgpu/jaxengine/bots/`) move as the PyTorch ports' graphable forms do, which
`test_greedy.py`, `test_gd.py` and `test_gd_graphable.py` hold to the TypeScript bots:

- on the positions of random-legal games at 3 to 6 players whose seats the bots share, every bot
  asked at every decision, with the same turn log and stream, makes the port's move;
- games with a bot in every seat play in lockstep on the two engines, the JAX bots on the JAX
  engine and the ports on the PyTorch engine, every move and every state equal;
- float32 greedy's integer scores order every score up to 100,000 armies as the port's float64
  scores do, but where float64's last bit splits a tie;
- GD's walk through a seat's territories (`connected`, dense keys in place of the ports' list)
  orders every territory as the ports' walk does, from every source;
- seated in the play loop (`loop.py`'s `Bot`), on their own rows or every row, built in float64 or
  in float32 (the TPU league's), they play legal moves to each game's end.

`python -m riskgpu.jaxengine.bots.check` runs both at length (whole games to their end).
"""

import numpy as np
import pytest
import torch

jax = pytest.importorskip("jax")
import jax.numpy as jnp  # noqa: E402

from riskgpu.board import MAX_SEATS, TERRITORIES, Board  # noqa: E402
from riskgpu.bots.gd_board import GDBoard as TorchGDBoard  # noqa: E402
from riskgpu.data import best_tables_prefix  # noqa: E402
from riskgpu.tables import BlitzTables  # noqa: E402
from riskgpu.jaxengine import blitz  # noqa: E402
from riskgpu.jaxengine.bots import NAMES, make_bots  # noqa: E402
from riskgpu.jaxengine.bots.check import Bots, games, ieee, positions  # noqa: E402
from riskgpu.jaxengine.bots.data import BotData  # noqa: E402
from riskgpu.jaxengine.bots.gd_board import GDBoard  # noqa: E402
from riskgpu.jaxengine.bots.numeric import NONE  # noqa: E402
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


def test_greedys_integer_scores_order_as_the_ports_float64_but_where_it_splits_a_tie(setup):
    data = BotData(setup[0].board, setup[0].tables)
    sizes = np.asarray(data.continent_size)
    armies = torch.arange(-100_000, 100_001, dtype=torch.int64)
    keys, scores = [], []
    for size, unit in {(int(s), int(u)) for s, u in zip(sizes, np.asarray(data.share_unit))}:
        for held in range(size + 1):
            share = torch.tensor(held, dtype=torch.float64) / torch.tensor(size, dtype=torch.float64)
            keys.append(armies * data.share_scale + held * unit)
            scores.append(armies.to(torch.float64) + 4 * share)
    keys, order = torch.cat(keys).sort(stable=True)
    scores = torch.cat(scores)[order]
    apart = keys[1:] != keys[:-1]
    assert bool((scores[1:][apart] > scores[:-1][apart]).all())


def test_gds_walk_orders_every_territory_as_the_ports_walk_from_every_source(setup):
    bots = setup[0]
    rng = np.random.default_rng(4)
    # Two to six seats, one of them often holding most of the board, so walks run long and short.
    seats = rng.integers(2, 7, 64)
    weights = [np.r_[rng.uniform(1, 8), np.ones(n - 1)] for n in seats]
    owner = np.stack([rng.choice(n, TERRITORIES, p=w / w.sum()) for n, w in zip(seats, weights)]).astype(np.int32)
    t = np.broadcast_to(np.arange(TERRITORIES, dtype=np.int32), owner.shape)
    zeros, players = np.zeros(len(owner), np.int32), np.zeros((len(owner), MAX_SEATS), np.int32)
    fields = dict(armies=np.ones_like(owner), active=zeros, to_place=zeros, hand_len=players,
                  eliminated=players.astype(bool), turn_order=players, players=zeros + 6, first_round=zeros.astype(bool))
    data = BotData(bots.board, bots.tables)
    keys = np.asarray(jax.jit(lambda o, t: GDBoard(data, owner=o, **fields).connected(t))(owner, t))
    theirs = TorchGDBoard(bots.board, owner=torch.from_numpy(owner), graphable=True,
                          **{k: torch.from_numpy(np.asarray(v)) for k, v in fields.items()}).connected(torch.from_numpy(t).long())[0]
    for b, s in np.ndindex(*t.shape):
        joined = keys[b, s] < NONE
        ours = np.flatnonzero(joined)[np.argsort(keys[b, s][joined])].tolist()
        assert ours == [x for x in theirs[b, s].tolist() if x >= 0], (b, s)
    assert max(len(np.flatnonzero(k < NONE)) for k in keys.reshape(-1, TERRITORIES)) > 30


@pytest.mark.parametrize("dtype", [jnp.float64, jnp.float32], ids=["float64", "float32"])
def test_the_bots_seated_in_the_play_loop_play_legal_moves_to_each_games_end(setup, dtype):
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
    loop = Loop(bots.board, tables, [Bot(checked(move), cap) for move, cap in zip(make_bots(bots.board, bots.tables, dtype).values(), caps)],
                jnp.float32)
    controller = np.random.default_rng(3).integers(0, len(NAMES), (BATCH, MAX_SEATS))
    g = loop.start([f"jax-bots-loop-{i}" for i in range(BATCH)], [3 + i % 4 for i in range(BATCH)], controller, 600, 5)
    g, totals = loop.play_out([None] * len(NAMES), g)
    assert bool(np.asarray(g.done).all())
    assert illegal and sum(illegal) == 0
    assert (np.asarray(g.s.winner) >= 0).sum() >= BATCH - 2, "bot-only tables end in a win"
