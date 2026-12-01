"""PPO in a league on the JAX play loop, over every chip of a TPU (`ideas/tpu.md`): the PyTorch
trainer (`selfplay/ppo.py`) ported, so a run here is read beside a PyTorch run of the same recipe.

    python -m riskgpu.tpu.ppo --name t0 [--resume] [--session-hours 8] [--require tpu] [<ppo.py's recipe>]

run from `src/projects/risk/gpu/`. Output goes to `runs/tpu/<name>/`: `log.jsonl` (one record per
iteration with the PyTorch trainer's keys and meanings), `args.json`, and PyTorch checkpoints every
PyTorch tool reads: `snap-<iter>.pt` and `ema<h>-<iter>.pt` (plain state dicts) and `latest.pt`
(the PyTorch trainer's, its optimizer state PyTorch's Adam's), which `--resume` continues from.

**The same algorithm and targets, not the same random stream.** An iteration is a rollout of
`--horizon` ticks of the whole batch on the play loop (`jaxengine/loop.py`), each controller on its
own rows; the targets of `targets.py` (GAE over each learner seat's own decisions with `--lam` and
`--lam-turn`, the carry, the outcome store, `--cap-score truncate`, `--time-discount`); and the
update of `update.py` (PPO epochs over minibatches, observations rebuilt from the kept states, the
same losses, clipping and Adam), each chip training its own rows' samples. Each is held to the PyTorch
trainer's on the same buffer by `test_tpu_targets.py` and `test_tpu_update.py`.

**What differs, and why it doesn't change what is read.** The loop doesn't replace a game that ends;
the trainer does, between rollouts, so a game ends at most once a row a rollout and its row sits idle
for the rest of it (about one rollout in a game's twenty). A fresh game's first decisions are read for
`fresh_value` at the start of the rollout it was dealt for, where PyTorch reads them inside it. The
outcome store is split over the chips, each overwriting its own oldest entries when full. Every
controller serves its rows by the longest wait (`--serve oldest`, the only service here). The
learner, its snapshots and the anchors play the bucket action space without the graph inputs, the
only space the JAX engine has.

**The league** is `league_mix`'s: the learner's copies, the snapshot slots (the anchors of
`--league-fixed` for good, then the pool and the run's own snapshots), GD's four personas and greedy
in what is left, each seat drawn by share and the learner in one seat of every game. Greedy and GD
are the JAX ports (`jaxengine/bots/`), by name, at env.py's capacities.

**The panel in the run** (`--panel N`, every `--eval-every`): the learner at its most likely move one-in
and one-out against `--panel-anchor` and its argmax mirror's cap rate, on the PyTorch panel's deals
(`jaxengine/play.py`), keyed as the PyTorch log keys them ("argmax d4-500 one-in", "argmax mirror
capped"). The PyTorch trainer's evaluations against the rule bots, its ladder and its head-to-head
pairs are not read here.
"""

import argparse
import json
import math
import os
import random
import sys
import time
from functools import partial
from typing import NamedTuple

import jax
import jax.numpy as jnp
import numpy as np
import torch
from jax.sharding import NamedSharding
from jax.sharding import PartitionSpec as P

from ..board import MAX_SEATS, Board
from ..data import DATA, best_tables_prefix
from ..jaxengine import blitz
from ..jaxengine.engine import Rules
from ..jaxengine.loop import Bot, Loop, Net, Scoring, scores
from ..jaxengine.obs import TurnLog
from ..jaxengine.state import I32, new_games, seed_states
from ..selfplay.env import GD, GD_PERSONAS, GREEDY, LEARNER, SNAPSHOT, EnvConfig
from ..selfplay.net import Net as TorchNet
from ..selfplay.net import clock_of, init_from, shape_of, space_of
from ..selfplay.ppo import (KIND_NAMES, STORED, NonFinite, check_pool, league_label, league_mix, league_pool,
                            resolve_recipe, save_checkpoint, seat_league, summarize)
from ..selfplay.verdict import panel_readings, verdict
from ..tables import BlitzTables
from . import targets as tg
from .convert import from_torch, to_torch
from .net import Forward, constants
from .update import SAMPLE, Coefs, Steps, local_order, split, update

GPU = os.path.dirname(DATA)
RUNS = os.path.join(GPU, "runs", "tpu")
F32 = jnp.float32


# --- the league --------------------------------------------------------------------------------


def rule_bots(board: Board, tables: BlitzTables, dtype: str) -> dict:
    """Greedy and GD's personas by name (`jaxengine/bots/`), computing in `dtype`: float64 is the
    PyTorch ports' own arithmetic, which a TPU emulates at a fraction of its speed."""
    from ..jaxengine.bots import make_bots
    return make_bots(board, tables) if dtype == "float64" else make_bots(board, tables, dtype=getattr(jnp, dtype))


def cap_of(share: float) -> float | None:
    """A controller's capacity: a share of each device's rows, or every row, run in place, at 1."""
    return None if share >= 1 else share


class Seat(NamedTuple):
    """A controller of the loop: its league kind (`env.py`'s numbering) and the loop's controller."""
    kind: int
    controller: object


def learner_shaped(path: str, config: dict) -> dict:
    """A league entry (the run's own snapshot, or a pool net) as a net of the learner's shape, as
    PyTorch loads it into its snapshot slots (`init_from`)."""
    net = TorchNet(**config)
    init_from(net, torch.load(os.path.join(GPU, path), map_location="cpu", weights_only=False))
    return from_torch(net.state_dict())


def anchor(path: str) -> tuple[bool, dict]:
    """An anchor of `--league-fixed`, a net of its own shape: `(reads the clock, parameters)`."""
    state = torch.load(path, map_location="cpu", weights_only=False)
    state = state.get("net", state)
    assert space_of(state) == "buckets", f"{path}: the JAX play loop has only the bucket action space"
    return clock_of(state), from_torch(state)


# --- the rollout's buffer and readings ---------------------------------------------------------


def buffer(rec, final, game_id: jnp.ndarray, truncate: bool) -> tuple[dict, jnp.ndarray]:
    """`env.py`'s buffer from the loop's record of a rollout (`[T, B]` per tick and row), with the
    games as they stand at its end (`final`): a game ends at most once a row a rollout, and stays as
    it ended. Returns the buffer and each row's seats a cap cut short (`[B, 6]`)."""
    s, log = rec.s, rec.log
    buf = {name: getattr(s, name) for name in s._fields}
    buf.update(attacks=log.attacks, captured=log.captured, placed_on=log.placed_on, cap=rec.cap, main=rec.main,
               amount=rec.amount, logp=rec.logp, value=rec.value, ended=rec.ended, reward=rec.reward, share=rec.share)
    buf["learner"] = rec.moved & (rec.controller == 0)
    buf["game_id"] = game_id[None] + jnp.cumsum(rec.ended, 0) - rec.ended
    present = jnp.arange(MAX_SEATS)[None, :] < final.players[:, None]
    cut = (final.phase != 3)[:, None] & present & ~final.eliminated & truncate
    buf["truncated"] = rec.ended[..., None] & cut[None]
    return buf, cut


def openings(buf: dict, opened: jnp.ndarray, first_value: jnp.ndarray):
    """Each seat's slot-0 value at its first learner decision of its game (`env.py`'s `first_value`),
    from the rollout's decisions: `(opened, first_value)` `[B, 6]`."""
    mine = buf["learner"][..., None] & (buf["active"][..., None] == jnp.arange(MAX_SEATS))
    has = mine.any(0)
    first = jnp.take_along_axis(buf["value"][..., None], jnp.argmax(mine, 0)[None], 0)[0]
    return opened | has, jnp.where(has & ~opened, first, first_value)


@partial(jax.jit, static_argnums=1)
def by_controller(rec, controllers: int) -> jnp.ndarray:
    """The decisions each controller of the loop made in a rollout."""
    return (rec.moved[..., None] & (rec.controller[..., None] == jnp.arange(controllers))).sum((0, 1))


def explained(t: dict) -> jnp.ndarray:
    """1 − Var(ret − v) / Var(ret) over the samples trained (`ppo.py`'s `explained`)."""
    m = t["train"]
    n = m.sum()

    def var(x):
        mean = jnp.where(m, x, 0.0).sum() / n
        return jnp.where(m, (x - mean) ** 2, 0.0).sum() / (n - 1)
    return 1 - var(t["adv"]) / jnp.maximum(var(t["ret"]), 1e-8)


def value_health(value, learner, active, game_id, mc_seat, mc_ok, size_index, sizes, fresh0) -> dict:
    """`ppo.value_health` on the host, `[T, B]` arrays: `mc_seat` the outcome target at the acting
    seat, `fresh0 [B]` the rows whose game was dealt for this rollout (a game dealt inside it, as
    PyTorch deals them, is read from `game_id`)."""
    T, B = value.shape
    rows = np.arange(B)
    seen = np.zeros((B, MAX_SEATS), bool)
    fresh = fresh0.copy()
    total = np.zeros(len(sizes))
    count = np.zeros(len(sizes))
    for t in range(T):
        if t > 0:
            dealt = game_id[t] != game_id[t - 1]
            fresh |= dealt
            seen &= ~dealt[:, None]
        a = active[t]
        mine = learner[t]
        first = mine & fresh & ~seen[rows, a]
        seen[rows, a] |= mine
        np.add.at(total, size_index, np.where(first, value[t], 0.0).astype(np.float64))
        np.add.at(count, size_index, first)
    out = {}
    if count.sum() > 0:
        out["fresh_value"] = float(total.sum() / count.sum())
        out["fresh_n"] = int(count.sum())
        for k, players in enumerate(sizes):
            if count[k] > 0:
                out[f"fresh_value_{players}"] = float(total[k] / count[k])
    ended = learner & mc_ok
    y = mc_seat[ended].astype(np.float64)
    if y.size > 1 and float(y.var(ddof=1)) > 0:
        v = value[ended].astype(np.float64)
        out["ended_explained"] = float(1 - (y - v).var(ddof=1) / y.var(ddof=1))
        out["ended_n"] = int(y.size)
    return out


def rollout_stats(end: dict, kinds_count: int, unserved: np.ndarray, longest_wait: int, sizes: tuple) -> dict:
    """`env.take_stats` of one rollout from the games that ended in it, as they ended (`end`, host
    arrays by row): every seat by its controller kind, a seat the cap cut short counted nowhere."""
    ended, won = end["ended"], end["won"]
    present = np.arange(MAX_SEATS)[None, :] < end["players"][:, None]
    counted = ended[:, None] & present & ~end["cut"]
    winner = (np.arange(MAX_SEATS)[None, :] == end["winner"][:, None]) & won[:, None]

    def by_kind(weight):
        return np.bincount(end["kinds"].reshape(-1), weights=np.asarray(weight, np.float64).reshape(-1),
                           minlength=kinds_count).tolist()
    learner_seats = counted & (end["kinds"] == LEARNER)
    decided = learner_seats & end["opened"]
    size_score = np.zeros(len(sizes))
    size_seats = np.zeros(len(sizes))
    np.add.at(size_score, end["size_index"], (learner_seats * end["reward"]).sum(1))
    np.add.at(size_seats, end["size_index"], learner_seats.sum(1))
    out = {"seats": by_kind(counted), "wins": by_kind(counted & winner), "score": by_kind(counted * end["reward"]),
           "games": float(ended.sum()), "capped": float((ended & ~won).sum()), "turns": float(end["turn"][ended].sum()),
           "decisive_seats": by_kind((ended & won)[:, None] & present), "unserved": unserved.tolist(),
           "longest_wait": longest_wait, "overflow": 0, "first_value": float((decided * end["first_value"]).sum()),
           "first_n": float(decided.sum()), "sizes": list(sizes), "size_score": size_score.tolist(),
           "size_seats": size_seats.tolist()}
    if "plain" in end:
        out["score_undiscounted"] = by_kind(counted * end["plain"])
    return out


# --- checkpoints -------------------------------------------------------------------------------


def torch_adam(params: dict, opt: dict, lr: float) -> dict:
    """The optimizer's state as PyTorch's Adam keeps it (`ppo.py`'s `latest.pt`), its parameters in
    `Net.parameters()` order."""
    net = TorchNet(**shape_of(to_torch(params)))
    names = [name for name, _ in net.named_parameters()]
    adam = torch.optim.Adam(net.parameters(), lr=lr, eps=1e-5)
    sd = adam.state_dict()
    step = float(opt["t"])
    if step:
        sd["state"] = {i: {"step": torch.tensor(step), "exp_avg": torch.from_numpy(np.asarray(opt["m"][k]).copy()),
                           "exp_avg_sq": torch.from_numpy(np.asarray(opt["v"][k]).copy())} for i, k in enumerate(names)}
    adam.load_state_dict(sd)
    return adam.state_dict()


def from_torch_adam(params: dict, sd: dict) -> dict:
    net = TorchNet(**shape_of(to_torch(params)))
    names = [name for name, _ in net.named_parameters()]
    if not sd["state"]:
        zeros = {k: np.zeros_like(v) for k, v in params.items()}
        return {"m": zeros, "v": dict(zeros), "t": np.float32(0)}
    state = [sd["state"][i] for i in range(len(names))]
    return {"m": {k: s["exp_avg"].numpy() for k, s in zip(names, state)},
            "v": {k: s["exp_avg_sq"].numpy() for k, s in zip(names, state)}, "t": np.float32(float(state[0]["step"]))}


def host(tree) -> dict:
    return jax.tree.map(np.asarray, tree)


# --- the run -------------------------------------------------------------------------------------


class Run:
    """The batch over the devices, its league and the jitted pieces of an iteration."""

    def __init__(self, args, board: Board, devices: list, ttables: BlitzTables, jtables, config: dict):
        self.args, self.board, self.devices = args, board, devices
        self.D = len(devices)
        B = args.batch
        assert B % self.D == 0, f"--batch {B} doesn't split over {self.D} devices"
        self.b = B // self.D
        self.jtables = jtables
        self.rows = NamedSharding(jax.sharding.Mesh(np.array(devices), ("b",)), P("b"))
        self.every = NamedSharding(self.rows.mesh, P())
        self.by_tick = NamedSharding(self.rows.mesh, P(None, "b"))
        self.dtype = jnp.bfloat16 if args.bf16 else jnp.float32
        self.config = config
        self.rules = Rules(board)
        self.scoring = Scoring(args.reward, args.cap_score, args.time_discount)
        self.sizes = tuple(int(x) for x in args.sizes.split(","))
        weights = np.array([float(x) for x in args.size_weights.split(",")])
        # Every device holds the same mix of table sizes, laid out as env.py lays out its batch.
        counts = np.floor(weights / weights.sum() * self.b).astype(int)
        counts[0] += self.b - counts.sum()
        self.size_index = np.tile(np.repeat(np.arange(len(self.sizes)), counts), self.D)
        self.players = jax.device_put(jnp.asarray(np.array(self.sizes)[self.size_index], I32), self.rows)
        self.kinds_count = SNAPSHOT + args.snapshots
        self.kind_names = KIND_NAMES + [f"snap{k}" for k in range(args.snapshots)]
        self.bots = None
        self.slot_params: list = [None] * args.snapshots
        self.slot_clock = [config["clock"]] * args.snapshots
        self.seats: list[Seat] = []
        self.loop = None
        self.kind_probs = np.zeros(self.kinds_count)
        self.ttables = ttables

    # -- the controllers --------------------------------------------------------------------------

    def build(self, greedy: bool, active: int) -> None:
        """The loop for the learner, greedy (where it takes a share), GD's personas (where they do)
        and the first `active` snapshot slots."""
        args = self.args
        seats = [Seat(LEARNER, Net(self.config["clock"], False, args.learner_cap))]
        if greedy or args.gd_share > 0:
            if self.bots is None:
                self.bots = rule_bots(self.board, self.ttables, args.bot_dtype)
        if greedy:
            seats.append(Seat(GREEDY, Bot(self.bots["greedy"], cap_of(args.greedy_cap))))
        if args.gd_share > 0:
            caps = [float(x) for x in args.gd_caps.split(",")]
            assert len(caps) == len(GD_PERSONAS), f"--gd-caps is one share for each of {', '.join(GD_PERSONAS)}"
            seats += [Seat(GD + k, Bot(self.bots[f"gd-{p}"], cap_of(caps[k]))) for k, p in enumerate(GD_PERSONAS)]
        seats += [Seat(SNAPSHOT + k, Net(self.slot_clock[k], False, args.snapshot_cap)) for k in range(active)]
        self.seats = seats
        self.loop = Loop(self.board, self.jtables, [s.controller for s in seats], self.dtype, self.devices, self.scoring)
        table = np.full(self.kinds_count, -1, np.int32)
        for i, s in enumerate(seats):
            table[s.kind] = i
        self.kind_to_controller = jnp.asarray(table)

    def params(self, learner: dict) -> list:
        return [learner if s.kind == LEARNER else (self.slot_params[s.kind - SNAPSHOT] if s.kind >= SNAPSHOT else None)
                for s in self.seats]

    # -- dealing ----------------------------------------------------------------------------------

    def draw(self, key, kind_probs):
        """`env._draw_seats`: every seat's controller kind by `kind_probs`, the learner in one seat
        below the table's size, and the game's turn cap."""
        B = self.args.batch
        k1, k2, k3 = jax.random.split(key, 3)
        cdf = jnp.cumsum(kind_probs)
        u = jax.random.uniform(k1, (B, MAX_SEATS)) * cdf[-1]
        others = jnp.minimum(jnp.searchsorted(cdf, u, side="right"), cdf.shape[0] - 1)
        seat = jnp.floor(jax.random.uniform(k2, (B,)) * self.players).astype(I32)
        kinds = jnp.where(jnp.arange(MAX_SEATS)[None, :] == seat[:, None], LEARNER, others).astype(I32)
        span = self.args.cap_high + 1 - self.args.cap_low
        cap = self.args.cap_low + jnp.minimum(jnp.floor(jax.random.uniform(k3, (B,)) * span).astype(I32), span - 1)
        return kinds, cap

    def renew(self, g, kinds, game_id, opened, mask, key, kind_probs, kind_to_controller):
        """The games of the rows in `mask` replaced by fresh deals, their seats and caps drawn again."""
        k1, k2 = jax.random.split(key)
        fresh = new_games(self.rules.setup, jax.random.bits(k1, (self.args.batch,), jnp.uint32), self.players)
        new_kinds, cap = self.draw(k2, kind_probs)
        kinds = jnp.where(mask[:, None], new_kinds, kinds)
        m = mask[:, None]
        empty = TurnLog.empty(self.args.batch)
        log = TurnLog(*(jnp.where(mask.reshape(-1, *([1] * (a.ndim - 1))), e, a) for a, e in zip(g.log, empty)))
        g = g._replace(s=g.s.where(mask, fresh), log=log, controller=kind_to_controller[kinds],
                       cap=jnp.where(mask, cap, g.cap), done=g.done & ~mask, waited=jnp.where(mask, 0, g.waited),
                       places=jnp.where(m, 1, g.places), in_game=jnp.where(mask, self.players, g.in_game))
        return g, kinds, game_id + mask, opened & ~m

    def start(self, key: int, prefix: str):
        args = self.args
        kinds, cap = jax.jit(self.draw)(jax.random.PRNGKey(key), jnp.asarray(self.kind_probs, F32))
        g = self.loop.start([f"{prefix}-{i}" for i in range(args.batch)], np.asarray(self.players),
                            np.asarray(self.kind_to_controller[kinds]), np.asarray(cap), key)
        return g, jax.device_put(kinds, self.rows)


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--name", required=True)
    p.add_argument("--dir", default=None, help="the run's folder (default runs/tpu/<name>)")
    p.add_argument("--resume", action="store_true")
    p.add_argument("--hours", type=float, default=48.0)
    p.add_argument("--iters", type=int, default=10**9)
    p.add_argument("--batch", type=int, default=16384, help="the games, split over the devices")
    p.add_argument("--horizon", type=int, default=64)
    p.add_argument("--sizes", default="3,4,5,6")
    p.add_argument("--size-weights", default="0.35,0.2,0.3,0.15")
    p.add_argument("--cap-low", type=int, default=EnvConfig.cap_low, help="the least turn cap a game is dealt")
    p.add_argument("--cap-high", type=int, default=EnvConfig.cap_high, help="the most turn cap a game is dealt")
    p.add_argument("--width", type=int, default=128)
    p.add_argument("--layers", type=int, default=4)
    p.add_argument("--heads", type=int, default=8)
    p.add_argument("--actions", default="buckets", choices=["buckets"], help="the JAX engine plays the bucket space only")
    p.add_argument("--lr", type=float, default=3e-4)
    p.add_argument("--lr-end", type=float, default=None, help="anneal the learning rate linearly to this over --iters")
    p.add_argument("--epochs", type=int, default=3)
    p.add_argument("--minibatch", type=int, default=8192)
    p.add_argument("--chunk", type=int, default=8192,
                   help="rows a forward and backward pass takes at once, over every chip; its slot losses are "
                        "normalised within it, as PyTorch's --chunk")
    p.add_argument("--clip", type=float, default=0.2)
    p.add_argument("--lam", type=float, default=0.95)
    p.add_argument("--lam-turn", type=float, default=None)
    p.add_argument("--shaping", type=float, default=0.0, choices=[0.0], help="not ported: the win alone")
    p.add_argument("--bootstrap", default=None, choices=["carry"], help="the carry, the only bootstrap here")
    p.add_argument("--carry-policy-age", type=int, default=None)
    p.add_argument("--cap-score", default=None, choices=["loss", "survivors", "truncate"])
    p.add_argument("--serve", default=None, choices=["oldest"], help="the longest wait first, the loop's only service")
    p.add_argument("--deal-spread", type=int, default=None)
    p.add_argument("--time-discount", type=float, default=None)
    p.add_argument("--obs-turn", action=argparse.BooleanOptionalAction, default=None)
    p.add_argument("--obs-graph", action=argparse.BooleanOptionalAction, default=None,
                   help="refused: the JAX engine doesn't observe the graph inputs")
    p.add_argument("--outcome-share", type=float, default=None)
    p.add_argument("--outcome-store", type=int, default=1_000_000, help="split over the devices")
    p.add_argument("--vz", type=float, default=0.5)
    p.add_argument("--vf", type=float, default=0.5)
    p.add_argument("--vo", type=float, default=0.25)
    p.add_argument("--aux", type=float, default=0.25)
    p.add_argument("--ent", type=float, default=0.01)
    p.add_argument("--grad-clip", type=float, default=1.0)
    p.add_argument("--reward", default="win", choices=["win", "place", "winner"])
    p.add_argument("--self-share", type=float, default=0.2)
    p.add_argument("--snapshot-share", type=float, default=0.0)
    p.add_argument("--gd-share", type=float, default=0.0)
    p.add_argument("--snapshot-every", type=int, default=50)
    p.add_argument("--snapshots", type=int, default=4)
    p.add_argument("--learner-cap", type=float, default=EnvConfig.cap_learner)
    p.add_argument("--snapshot-cap", type=float, default=EnvConfig.cap_snapshot)
    p.add_argument("--greedy-cap", type=float, default=EnvConfig.cap_greedy,
                   help="the most rows greedy runs on a tick, a share of each device's rows (1: every row, in place); "
                        "every row a capacity holds costs the bot's price each tick, due or not")
    p.add_argument("--gd-caps", default=",".join(str(c) for c in EnvConfig.cap_gd),
                   help="each GD persona's capacity, as --greedy-cap, in the order " + ",".join(GD_PERSONAS))
    p.add_argument("--bot-dtype", default="float64", choices=["float64", "float32"],
                   help="the arithmetic greedy and GD compute in: float64 is the ports' own, which a TPU emulates slowly")
    p.add_argument("--league-fixed", default="")
    p.add_argument("--league-pool", default="")
    p.add_argument("--league-pick", default="recent", choices=["recent", "results"])
    p.add_argument("--ema", default="")
    p.add_argument("--eval-every", type=int, default=25, help="the panel's cadence")
    p.add_argument("--panel", type=int, default=0, help="read the panel every --eval-every iterations on this many games a check")
    p.add_argument("--panel-anchor", default="d4-500=runs/selfplay/d4/snap-500.pt", help="label=checkpoint")
    p.add_argument("--init", default=None)
    p.add_argument("--init-clock", type=float, default=None)
    p.add_argument("--ckpt-every", type=int, default=25)
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--bf16", action=argparse.BooleanOptionalAction, default=True,
                   help="the networks in bfloat16 as autocast runs them (the PyTorch trainer's default); "
                        "--no-bf16 for float32 at the highest matmul precision")
    p.add_argument("--session-hours", type=float, default=None)
    p.add_argument("--stop-when", default="never", choices=["never", "flat", "falling"])
    p.add_argument("--stop-key", default="")
    p.add_argument("--tables", default=None, help="a blitz table's path prefix (default: the largest present)")
    p.add_argument("--require", default=None, choices=["tpu", "gpu", "cpu"], help="fail unless JAX finds this platform")
    p.add_argument("--chips", type=int, default=0, help="play and train on the first this many devices (0: all)")
    return p


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    assert args.stop_when == "never" or (args.stop_key and args.panel), "--stop-when reads --stop-key on the panel: give both"
    devices = jax.devices()
    if args.require:
        assert devices[0].platform == args.require, f"--require {args.require}, but JAX found {devices[0].platform}: {devices}"
    assert args.chips <= len(devices), f"--chips {args.chips} of {len(devices)}"
    devices = devices[:args.chips or None]
    torch.manual_seed(args.seed)
    random.seed(args.seed)
    out_dir = args.dir or os.path.join(RUNS, args.name)
    os.makedirs(out_dir, exist_ok=True)
    stopped_path = os.path.join(out_dir, "stopped.txt")
    if os.path.exists(stopped_path):
        os.remove(stopped_path)
    latest = os.path.join(out_dir, "latest.pt")
    ck = torch.load(latest, map_location="cpu", weights_only=False) if args.resume and os.path.exists(latest) else None
    resolve_recipe(args, None if ck is None else ck.get("args", {}))
    assert not args.obs_graph, "the JAX engine doesn't observe the graph inputs (--obs-graph)"
    assert args.deal_spread >= 0, "--deal-spread is a count of rollouts"
    assert 0 < args.time_discount <= 1, "--time-discount is a factor in (0, 1]"
    assert 0 <= args.outcome_share <= 1 and args.outcome_store > 0, "--outcome-share is a share; --outcome-store a count"
    pool = league_pool(args.league_pool, None if ck is None else ck.get("args", {}))
    args.league_pool = ",".join(pool)
    horizons = [int(x) for x in args.ema.split(",") if x]
    assert all(h > 0 for h in horizons) and len(set(horizons)) == len(horizons), "--ema is distinct horizons in iterations"
    fixed = [x for x in args.league_fixed.split(",") if x]
    assert len(fixed) <= args.snapshots, "the league's anchors need a slot each: give --snapshots at least as many"
    assert args.lr_end is None or args.iters < 10**9, "--lr-end anneals over --iters: give it"

    board = Board.load("cpu")
    prefix = args.tables or best_tables_prefix()
    ttables = BlitzTables.load(prefix, "cpu")
    ttables.scaled_oversize = True
    jtables = blitz.Tables.of(blitz.cached_thresholds(prefix, ttables))
    config = {"width": args.width, "layers": args.layers, "heads": args.heads, "ff_mult": 4, "actions": "buckets",
              "clock": args.obs_turn, "graph": False}
    run = Run(args, board, devices, ttables, jtables, config)
    every = run.every

    iteration, steps_done, league, record_of, trained_s = 0, 0, list(pool), {}, 0.0
    if ck is None:
        check_pool(pool, config)
        net = TorchNet(**config, edges=board.edges, adjacency=board.adjacency)
        if args.init:
            init_from(net, torch.load(args.init, map_location="cpu", weights_only=False), args.init_clock)
            print(f"initialised from {args.init}" + (f", its clock fixed at {args.init_clock:g} turns left"
                                                     if args.init_clock is not None else ""), flush=True)
        params = from_torch(net.state_dict())
        opt = {"m": {k: np.zeros_like(v) for k, v in params.items()}, "v": {k: np.zeros_like(v) for k, v in params.items()},
               "t": np.float32(0)}
        ema = {h: {k: v.copy() for k, v in params.items()} for h in horizons}
    else:
        params = from_torch(ck["net"])
        opt = from_torch_adam(params, ck["opt"])
        iteration, steps_done, trained_s = ck["iteration"], ck["steps"], ck["trained_s"]
        league = [p.replace("\\", "/") for p in ck["league"]]
        record_of = {p.replace("\\", "/"): r for p, r in ck.get("record_of", {}).items()}
        kept = ck.get("ema", {})
        ema = {h: from_torch(kept[h]) if h in kept else {k: v.copy() for k, v in params.items()} for h in horizons}
        print(f"resumed {args.name} at iteration {iteration}, {trained_s / 3600:.2f} h trained", flush=True)
    with open(os.path.join(out_dir, "args.json"), "w") as f:
        json.dump(vars(args), f, indent=1)
    state = {"params": jax.device_put({k: jnp.asarray(v) for k, v in params.items()}, every),
             "opt": jax.device_put(jax.tree.map(jnp.asarray, opt), every),
             "ema": jax.device_put({h: {k: jnp.asarray(v) for k, v in e.items()} for h, e in ema.items()}, every)}
    n_params = sum(v.size for v in params.values())

    for k, path in enumerate(fixed):
        run.slot_clock[k], p = anchor(path)
        run.slot_params[k] = jax.device_put({n: jnp.asarray(v) for n, v in p.items()}, every)
    # Greedy's share only shrinks as the snapshot slots fill, so it is seated for the run if it has one now.
    greedy = bool(league_mix(run.kinds_count, args.self_share, args.snapshot_share, args.gd_share, len(fixed),
                             args.snapshots, len(league))[0][GREEDY] > 0)
    slot_paths: list[str] = []
    active = [-1]

    def set_league() -> None:
        probs, anchors, own = league_mix(run.kinds_count, args.self_share, args.snapshot_share, args.gd_share, len(fixed),
                                         args.snapshots, len(league))
        chosen = seat_league(league, own, args.league_pick, record_of)
        slot_paths[:] = chosen
        for k, path in enumerate(chosen):
            run.slot_params[anchors + k] = jax.device_put({n: jnp.asarray(v) for n, v in learner_shaped(path, config).items()},
                                                          every)
        run.kind_probs = probs.numpy().astype(np.float64)
        assert greedy or run.kind_probs[GREEDY] == 0, "greedy takes a share the run didn't seat it for"
        if anchors + len(chosen) != active[0]:
            active[0] = anchors + len(chosen)
            run.build(greedy, active[0])

    set_league()
    seed_key = jax.random.fold_in(jax.random.PRNGKey(args.seed), iteration)
    g, kinds = run.start(int(jax.random.randint(seed_key, (), 0, 2**31 - 1)), f"{args.name}-{iteration}")
    game_id = jax.device_put(jnp.zeros(args.batch, I32), run.rows)
    opened = jax.device_put(jnp.zeros((args.batch, MAX_SEATS), bool), run.rows)
    first_value = jax.device_put(jnp.zeros((args.batch, MAX_SEATS), F32), run.rows)
    fresh = np.ones(args.batch, bool)
    truncate = args.cap_score == "truncate"

    renew = jax.jit(run.renew)
    make_buffer = jax.jit(buffer, static_argnums=(3,))
    open_seats = jax.jit(openings)
    targets_of = jax.jit(tg.advantages, static_argnums=(2, 3))
    explained_of = jax.jit(explained)
    hold = jax.jit(tg.hold)
    sample_names = list(SAMPLE)

    def ended_games(rec, final, kinds_now, opened_now, first_value_now) -> dict:
        reward = rec.reward.sum(0)
        out = {"ended": rec.ended.any(0), "won": final.s.phase == 3, "players": final.s.players,
               "winner": final.s.winner, "eliminated": final.s.eliminated, "turn": final.s.turn, "reward": reward,
               "kinds": kinds_now, "opened": opened_now, "first_value": first_value_now}
        if args.time_discount != 1.0:
            out["plain"] = scores(final.s.players, final.places, final.s.eliminated, final.s.phase == 3, final.in_game,
                                  args.reward, args.cap_score)
        return out
    ended_games = jax.jit(ended_games)

    steps = Steps(run.rules, Forward(constants(board.edges.numpy(), board.adjacency.numpy()), run.dtype), devices,
                  Coefs(args.clip, args.vf, args.vo, args.aux, args.ent, args.vz, args.grad_clip, args.carry_policy_age,
                        EnvConfig.aux_steps, args.horizon, config["clock"]), args.chunk)
    carry = None
    store = None
    rng = np.random.default_rng([args.seed, iteration])

    def key(purpose: int):
        return jax.random.fold_in(jax.random.fold_in(jax.random.PRNGKey(args.seed), iteration), purpose)

    def outcome_store(buf):
        """The store, empty, its entries split over the devices, and its jitted, sharded steps."""
        mesh = run.rows.mesh
        capacity = max(1, args.outcome_store // run.D) if args.outcome_share > 0 else 1
        fields = {n: buf[n] for n in STORED}
        local = {n: jax.ShapeDtypeStruct((x.shape[0], run.b, *x.shape[2:]), x.dtype) for n, x in fields.items()}

        st = jax.jit(jax.shard_map(lambda: tg.empty_store(local, capacity), mesh=mesh, in_specs=(), out_specs=P("b")))()

        def put(st, fields, buf, k, share):
            u = jax.random.uniform(jax.random.fold_in(k, jax.lax.axis_index("b")), buf["learner"].shape)
            st, dropped = tg.store(st, fields, buf, u, share)
            st, early = tg.resolve(st, buf)
            return st, dropped[None], early[None]
        put = jax.jit(jax.shard_map(put, mesh=mesh, in_specs=(P("b"), P(None, "b"), P(None, "b"), P(), P()),
                                    out_specs=(P("b"), P("b"), P("b"))))
        return st, put

    def spread_deals() -> None:
        """`env.spread`: `--deal-spread` rollouts neither kept nor trained, each game of the first deal
        replaced by a fresh one at the start of a rollout drawn uniformly among them, unless it has
        ended by then, so the first rollouts trained on hold games at every stage."""
        nonlocal g, kinds, game_id, opened, first_value, fresh
        cut_at = np.random.default_rng([args.seed, iteration, 1]).integers(0, args.deal_spread, args.batch)
        first = np.asarray(game_id).copy()
        ended = None
        for k in range(args.deal_spread):
            mask = jax.device_put(jnp.asarray((cut_at == k) & (np.asarray(game_id) == first)), run.rows)
            g, kinds, game_id, opened = renew(g, kinds, game_id, opened, mask, key(100 + k),
                                              jnp.asarray(run.kind_probs, F32), run.kind_to_controller)
            g, _, rec = run.loop.run(run.params(state["params"]), g, run.jtables, args.horizon, True)
            buf, _ = make_buffer(rec, g.s, game_id, truncate)
            opened, first_value = open_seats(buf, opened, first_value)
            ended = rec.ended.any(0)
            g, kinds, game_id, opened = renew(g, kinds, game_id, opened, ended, key(200 + k),
                                              jnp.asarray(run.kind_probs, F32), run.kind_to_controller)
            print(f"spread rollout {k + 1} of {args.deal_spread} at {time.time() - session_started:.0f}s", flush=True)
        fresh = np.asarray(ended)

    session_started = time.time()
    if args.deal_spread:
        spread_deals()
        print(f"spread the deals over {args.deal_spread} untrained rollouts in {time.time() - session_started:.0f}s",
              flush=True)
    log_path = os.path.join(out_dir, "log.jsonl")
    headline = panel_readings(log_path, args.stop_key) if args.stop_key else []
    started = time.time() - trained_s
    print(f"{args.name}: batch {args.batch} x horizon {args.horizon} over {run.D} x {devices[0].device_kind}, "
          f"{n_params:,} weights, {'bf16' if args.bf16 else 'f32'}", flush=True)

    def save_latest() -> None:
        p = host(state["params"])
        weights = to_torch(p)
        save_checkpoint({"net": weights, "opt": torch_adam(p, host(state["opt"]), float(lr)), "iteration": iteration,
                         "steps": steps_done, "league": league, "record_of": record_of, "args": vars(args),
                         "trained_s": time.time() - started, "devices": run.D,
                         "ema": {h: to_torch(host(e)) for h, e in state["ema"].items()}}, weights, latest)

    lr = args.lr
    stopped = ""
    while iteration < args.iters and time.time() - started < args.hours * 3600:
        if args.session_hours is not None and time.time() - session_started > args.session_hours * 3600:
            stopped = "session"
            break
        t0 = time.time()
        if args.lr_end is not None:
            lr = args.lr + (args.lr_end - args.lr) * iteration / args.iters
        g, tally, rec = run.loop.run(run.params(state["params"]), g, run.jtables, args.horizon, True)
        buf, cut = make_buffer(rec, g.s, game_id, truncate)
        opened, first_value = open_seats(buf, opened, first_value)
        if carry is None:
            carry = jax.jit(tg.empty_carry, out_shardings=run.by_tick)({n: buf[n] for n in sample_names})
            store, put = outcome_store(buf)
        targets = targets_of(buf, carry, args.lam, args.lam_turn)
        health = {}
        explained_now = float(explained_of(targets))
        h = jax.device_get({"value": buf["value"], "learner": buf["learner"], "active": buf["active"],
                            "game_id": buf["game_id"], "mc_ok": targets["mc_ok"][:args.horizon],
                            "mc_seat": jnp.take_along_axis(targets["mc"][:args.horizon], buf["active"][..., None], 2)[..., 0]})
        health.update(value_health(h["value"], h["learner"], h["active"], h["game_id"], h["mc_seat"], h["mc_ok"],
                                   run.size_index, run.sizes, fresh))
        if args.outcome_share > 0:
            store, dropped, early = put(store, {n: buf[n] for n in STORED}, buf, key(1), args.outcome_share)
            assert int(early.sum()) == 0, "an entry waits on a game its row ended in an earlier rollout"
            health.update(outcome_readings(steps, state["params"], store), outcome_dropped=int(dropped.sum()))
        ready = np.asarray(store.ready)
        train = np.asarray(targets["train"])
        ages = np.asarray(carry.age)
        jax.block_until_ready(targets["adv"])
        t1 = time.time()
        data = {"table": {n: jnp.concatenate([buf[n], carry.fields[n]]) for n in sample_names},
                "targets": {**{n: targets[n] for n in ("adv", "ret", "mc", "mc_ok")},
                            "age": jnp.concatenate([jnp.zeros_like(buf["turn"]), carry.age])},
                "ahead": {"share": buf["share"], "game_id": buf["game_id"]}, "store": store.fields, "target": store.target}
        try:
            losses = update(steps, state, data, train, ready, args.epochs, args.minibatch, lr, rng)
        except NonFinite as stop:
            stop.report["iteration"] = iteration + 1
            with open(os.path.join(out_dir, "nonfinite.json"), "w") as f:
                json.dump(stop.report, f, indent=1)
            print(f"stopped: non-finite {', '.join(stop.report['term'])} in iteration {iteration + 1}'s update "
                  f"(nonfinite.json): {json.dumps(stop.report)}", file=sys.stderr, flush=True)
            return 1
        if args.carry_policy_age:
            losses["carried_value_only"] = int((train[args.horizon:] & (ages > args.carry_policy_age)).sum())
        if "vz" in losses:
            store = jax.jit(tg.release_ready)(store)
        carry, readings = hold(carry, {n: buf[n] for n in sample_names}, buf["active"], targets)
        readings = jax.device_get(readings)
        assert int(readings["twice"]) == 0, "a seat held two pending decisions at once"
        health.update(carried=int(readings["carried"]), carried_trained=int(readings["carried_trained"]))
        if readings["carried_trained"]:
            health.update(carried_age=float(readings["carried_age_sum"]) / int(readings["carried_trained"]),
                          carried_age_max=int(readings["carried_age_max"]))
        jax.block_until_ready(state["params"])
        t2 = time.time()
        iteration += 1
        steps_done += args.batch * args.horizon

        end = jax.device_get(ended_games(rec, g, kinds, opened, first_value))
        end.update(cut=np.asarray(cut), size_index=run.size_index)
        unserved = np.zeros(run.kinds_count)
        for i, s in enumerate(run.seats):
            unserved[s.kind] = float(np.asarray(tally.unserved)[:, i].sum())
        stats = rollout_stats(end, run.kinds_count, unserved, int(np.asarray(tally.longest_wait).max()), run.sizes)
        decisions = int(np.asarray(tally.decisions).sum())
        made = np.asarray(by_controller(rec, len(run.seats)))
        first_own = SNAPSHOT + (len(fixed) if args.snapshot_share > 0 else 0)
        for k, path in enumerate(slot_paths):
            record_of.setdefault(path, [0.0, 0.0])
            record_of[path][0] += stats["wins"][first_own + k]
            record_of[path][1] += stats["decisive_seats"][first_own + k]
        ended_rows = jax.device_put(jnp.asarray(end["ended"]), run.rows)
        g, kinds, game_id, opened = renew(g, kinds, game_id, opened, ended_rows, key(2), jnp.asarray(run.kind_probs, F32),
                                          run.kind_to_controller)
        fresh = end["ended"].copy()
        assert not bool((run.kind_to_controller[kinds] < 0).any()), "a seat of a kind the loop has no controller for"
        record = {"iter": iteration, "steps": steps_done, "time": time.time(), "rollout_s": t1 - t0, "update_s": t2 - t1,
                  "steps_per_s": args.batch * args.horizon / (t1 - t0), "decisions_per_s": decisions / (t1 - t0),
                  "samples_per_s": losses["samples"] * args.epochs / (t2 - t1), "params": n_params, "lr": lr,
                  "explained": explained_now, **health, **summarize(stats, run.kind_names), **losses}
        # Each seated controller's share of the decisions made and the decisions it left waiting, so
        # a run's capacities can be cut to what its league needs.
        for i, seat in enumerate(run.seats):
            name = run.kind_names[seat.kind]
            record[f"{name}_decision_share"] = float(made[i]) / max(decisions, 1)
            record.setdefault(f"{name}_unserved", 0)
        if iteration % args.snapshot_every == 0:
            path = os.path.join(out_dir, f"snap-{iteration}.pt")
            p = host(state["params"])
            save_checkpoint(to_torch(p), to_torch(p), path)
            for hz, e in state["ema"].items():
                weights = to_torch(host(e))
                save_checkpoint(weights, weights, os.path.join(out_dir, f"ema{hz}-{iteration}.pt"))
            league.append(os.path.relpath(path, GPU).replace("\\", "/"))
            set_league()
            g = g._replace(controller=jax.jit(lambda t, k: t[k])(run.kind_to_controller, kinds))
        if iteration % args.eval_every == 0:
            record["league"] = [league_label(p) for p in slot_paths]
            if args.panel:
                record["panel"] = panel(run, state["params"], args, out_dir)
                if args.stop_key:
                    headline.append(record["panel"][args.stop_key])
                    record["verdict"] = verdict(headline)
        if iteration % args.ckpt_every == 0:
            save_latest()
        with open(log_path, "a") as f:
            f.write(json.dumps(record) + "\n")
        brief = {k: (round(v, 3) if isinstance(v, float) else v) for k, v in record.items()
                 if k in ("iter", "steps_per_s", "decisions_per_s", "samples_per_s", "update_s", "learner_score",
                          "learner_score_undiscounted", "learner_win", "greedy_score", "gd-stacker_score", "capped",
                          "turns", "ent", "kl", "clip", "explained", "fresh_value", "ended_first_value", "ended_explained",
                          "outcome_bias", "v", "vz", "unserved", "longest_wait", "samples")}
        print(json.dumps(brief), flush=True)
        if "panel" in record:
            print("  panel", json.dumps({k: v.get("win", v.get("share")) for k, v in record["panel"].items()}), flush=True)
        if "verdict" in record:
            print(f"  verdict on {args.stop_key}: {record['verdict']}", flush=True)
            if record["verdict"] in {"never": (), "flat": ("flat", "falling"), "falling": ("falling",)}[args.stop_when]:
                stopped = record["verdict"]
                break
    save_latest()
    if stopped:
        print(f"stopped: {stopped}", flush=True)
        with open(stopped_path, "w") as f:
            f.write(f"{stopped} at iteration {iteration}\n")
    return 0


def outcome_readings(steps: Steps, params, store: tg.Store) -> dict:
    """`Outcomes.readings`: slot 0 against real outcomes on the ready entries, before the update
    trains on them; the bias split at the median of how many rollouts an entry waited."""
    ready, used = np.asarray(store.ready), np.asarray(store.used)
    out = {"outcome_ready": int(ready.sum()), "outcome_waiting": int((used & ~ready).sum())}
    if not ready.any():
        return out
    chips = len(steps.devices)
    (idx, ok), = split(local_order(ready, chips, None), 1, steps.chunk)
    v = np.asarray(steps.values(params, store.fields, idx, ok))[ok].astype(np.float64)
    y = np.asarray(store.target)[ready].astype(np.float64)
    out["outcome_mse"] = float(((v - y) ** 2).mean())
    out["outcome_bias"] = float(v.mean() - y.mean())
    waited = np.argsort(int(np.asarray(store.rollouts)[0]) - np.asarray(store.born)[ready], kind="stable")
    half = len(waited) // 2
    for name, part in (("late", waited[:half]), ("early", waited[half:])):
        if len(part):
            out[f"outcome_bias_{name}"] = float(v[part].mean() - y[part].mean())
    return out


def panel(run: Run, params, args, out_dir: str) -> dict:
    """The learner at its most likely move one-in and one-out against `--panel-anchor` (always
    sampling), and its argmax mirror's cap rate, keyed and valued as the PyTorch panel's readings."""
    from ..jaxengine.play import mirror_reading, pair_reading
    from .convert import save
    label, anchor_path = args.panel_anchor.split("=", 1)
    path = os.path.join(out_dir, "panel.pt")
    save(path, host(params))
    pair = pair_reading(run.board, run.jtables, path, os.path.join(GPU, anchor_path), args.panel, True, dtype=run.dtype,
                        devices=run.devices)
    mirror = mirror_reading(run.board, run.jtables, path, args.panel, dtype=run.dtype, devices=run.devices)
    os.remove(path)
    out = {f"argmax {label} {side}": {k: pair[side][k] for k in ("win", "par", "interval", "decisive")}
           for side in ("one-in", "one-out")}
    out["argmax mirror capped"] = {"share": mirror["capped"], "interval": mirror["interval"], "games": mirror["games"],
                                   "turns": mirror["turns"]}
    return out


if __name__ == "__main__":
    sys.exit(main())
