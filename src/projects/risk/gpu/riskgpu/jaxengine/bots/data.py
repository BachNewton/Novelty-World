"""What the bots read besides the state: the board as GD and greedy read it, and GD's odds, built
once on the host (as the PyTorch `GraphableOdds` builds them)."""

import jax.numpy as jnp
import numpy as np
import torch

from ...board import Board
from ...bots.gd_odds import FROUND_09, GraphableOdds
from ...bots.gd_personas import PERSONAS, WEIGHTS
from ...tables import BlitzTables
from .numeric import F64, I32

# The thresholds GD's odds search is asked about: GD's own 0.9, and the one `continentSuperiorGoal`
# passes, each persona's success threshold (0 to 100) clamped to 1, which is 1 for every persona.
_REQUIRED = {min(1.0, max(0.0, float(WEIGHTS[p].attack_success_threshold))) for p in PERSONAS}
assert len(_REQUIRED) == 1, _REQUIRED
SUPERIOR_REQUIRED = _REQUIRED.pop()
THRESHOLDS = (FROUND_09, SUPERIOR_REQUIRED)


class BotData:
    def __init__(self, board: Board, tables: BlitzTables):
        def arr(t, dtype=I32):
            return jnp.asarray(t.cpu().numpy(), dtype)

        self.adjacency = arr(board.adjacency, bool)
        self.adjacent = arr(board.adjacent)  # [42, 6] map ADJACENCY order, −1 padded
        self.edges = arr(board.edges)
        self.continent_of = arr(board.continent_of)
        self.continent_members = arr(board.continent_members, bool)
        self.continent_bonus = arr(board.continent_bonus)
        self.continent_size = self.continent_members.sum(-1, dtype=I32)
        self.card_territory = arr(board.card_territory)
        self.card_symbol = arr(board.card_symbol)
        self.gd_order = arr(board.gd_order)
        self.gd_links = arr(board.gd_links)  # [42, 6] GD's link order, −1 padded
        self.first_turn_bonus = arr(board.first_turn_bonus)
        self.bound = tables.bound
        self._capture = tables.capture.cpu().numpy().astype(np.float64)
        odds = GraphableOdds(tables, THRESHOLDS)
        every = torch.arange(tables.bound + 1, device=tables.capture.device)
        self.ideal = {th: arr(odds.ideal_attack_units(every, th)) for th in THRESHOLDS}  # [bound + 1] each

    def capture(self) -> jnp.ndarray:
        """The table's capture chances `[(bound + 1)^2]`, float64: made inside the computation being
        traced (under `enable_x64`), so it is float64 there whatever the caller's precision."""
        return jnp.asarray(self._capture, F64)
