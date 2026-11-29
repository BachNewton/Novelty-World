"""The league's fixed bots on the JAX engine: `greedy` and GD's four Expert personas, ports of the
PyTorch bots' graphable forms (`bots/greedy.py`, `bots/gd.py`'s `gd_bot_graphable`), move for move.

    bots = make_bots(board, tables, jnp.float32)  # tables: the PyTorch `BlitzTables`, read once on the host
    moves = bots["gd-stacker"](s, log, keys)  # the play loop's `Bot(move, cap)` hook (`loop.py`)

A bot is a pure function of the games' state, their turn so far and one PRNG key per row
(`keys [n, 2]`), returning each game's move `[n, 5]` int32 for its seat to move. It reads only what
that seat may know, as the PyTorch ports do, and works on any batch, so the loop hands it just the
rows it plays. Each row's stream for the decision (`seed [n]` uint32, GD's jitter; greedy draws
nothing) comes from that row's own key (`seeds_of`), so a game never depends on the batch's layout.
`NAMES` is the self-play league's order of these kinds (`selfplay/env.py`: greedy, then
`GD_PERSONAS`).

The bots come jitted. Defensive, Continental and Aggressive are one function of their weights
(`gd_base`, the weights traced), so they compile once between them, and a caller may serve all
three personas' rows in one call with `gd_base` and `weights_of`.

The bots compute in the float type they are built for (`numeric.precision`). In float64, the
default, they compute as the ports and the TypeScript do, inside `jax.enable_x64` whatever the
caller's precision, and match the ports bit for bit where each float operation is rounded on its
own. XLA on a CPU with FMA fuses a multiply and an add into one rounding unless its instruction set
is capped below FMA (`--xla_cpu_max_isa=AVX`, as the tests and `check` run); a backend that fuses
them can break a near-tie the other way, never a rule. A TPU emulates float64 in software, so the
league there builds them in float32, every number in 32 bits: the same legal play, a persona's
near-ties broken either way (`check precision` reads how often).
"""

from collections.abc import Callable
from functools import partial

import jax
import jax.numpy as jnp

from ...board import Board
from ...bots.gd_personas import PERSONAS
from ...tables import BlitzTables
from ..engine import Rules
from ..obs import TurnLog
from ..state import State
from .data import BotData
from .gd import gd, gd_base, weights_of
from .greedy import greedy

GD_PERSONAS = PERSONAS
NAMES = ("greedy", *(f"gd-{p}" for p in GD_PERSONAS))

Move = Callable[[State, TurnLog, jnp.ndarray], jnp.ndarray]


def seeds_of(keys: jnp.ndarray) -> jnp.ndarray:
    """Each row's stream for this decision, `[n]` uint32, from its own key."""
    return jax.vmap(lambda k: jax.random.bits(k, (), jnp.uint32))(keys)


def make_bots(board: Board, tables: BlitzTables, dtype=jnp.float64) -> dict[str, Move]:
    data, rules = BotData(board, tables, dtype), Rules(board)

    def persona(weights, s, log, keys):
        return gd_base(data, weights, s, rules.options(s), log, seeds_of(keys))

    base = jax.jit(persona)
    bots: dict[str, Move] = {"greedy": jax.jit(lambda s, log, keys: greedy(data, s, rules.options(s)))}
    for p in GD_PERSONAS:
        bots[f"gd-{p}"] = (jax.jit(lambda s, log, keys: gd(data, "stacker", s, rules.options(s), log, seeds_of(keys)))
                           if p == "stacker" else partial(base, weights_of(p)))
    return bots
