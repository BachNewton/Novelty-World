"""A search's recording made in bulk: `record.py`'s recording, its games played thousands at once:

    python -m riskgpu.selfplay.bulk --ckpt runs/selfplay/t4c/ema100-200.pt --dir runs/search-records/t4c-a
        [--pool 2048] [--games N] [--decisions N] [--hours H] [--stop-hours H] [--resume]
        [--save-minutes 10] [--progress-minutes 5] [record.py's search options]

run from `src/projects/risk/gpu/`.

**What it records** is exactly what `record.py` records under `self`, sample for sample: every seat
is the searcher's net and every seat searches (`search.py`'s search, its candidates, rollouts and
choice unchanged), game g is the deal `record-<seed>-g`, and a sample is `record.Recorder`'s. The
search itself is `search.Searcher`'s; only the loop over the games is this module's.

**Why it is faster.** A search's rollouts run to the searcher's next turn, and the longest of a
step's copies sets how many calls of the net the step takes (about seventy), whatever the batch:
`record.py`'s shard of 512 games pays that for a few thousand copies a step. Here `--pool` games
play at once, so a step's search plays tens of thousands of copies for the same seventy calls, and
a game that ends gives its place to the next game at once, so the pool stays full until the
budget is spent. With `--pool` at least `--games` and no budget hit, a run plays exactly the step
sequence of `record.py`'s one shard of those games, so on one device the samples are the same.

**Shards and saves.** A game's samples are written only once it has ended, so every shard holds
whole games, as `record.py`'s do, and `distil.Recording` (so `qfit.py --data` and `distil.py`)
reads a folder of them unchanged; game g is held out when g % 5 == 4, the same rule. Every
`--save-minutes` the games ended since the last save are written as the next shard (by rename),
then the run's place (every game under way, its samples so far, both generators, the counters) to
`place.pt`, by rename. So a run killed outright leaves a readable recording of every game ended
before its last save, and `--resume` goes on from that save, losing at most the minutes since it;
a shard written after the place it follows is written again whole, with the same games.

**The budget.** New games stop starting at `--games` games, at `--decisions` searched decisions
(counting those of the games under way), or after `--hours` hours of this session; the games under
way then play to their ends (the drain), so every game started is recorded whole and the recording
isn't tilted towards short games. `--stop-hours` (or `--stop-steps`) stops this session outright: it
saves its place and exits, the games under way kept in the place for `--resume`, the recording
holding every game ended so far. Hours are this session's, from its start.
"""

import argparse
import json
import os
import sys
import time
from dataclasses import asdict, fields, replace

import torch

from ..board import MAX_SEATS, Board
from ..data import DATA
from ..options import options
from ..runner import TurnLog
from ..state import LAYOUT, State, new_games
from ..tables import BlitzTables
from .env import scores
from .record import (CONFIDENT, CONFIG, SEARCHED, Recorder, file_hash, game_seed, search_config, search_options, shard_path,
                     shard_seed, summary)
from .search import KINDS, Searcher, Work, game_base

PLACE = "place.pt"
# The crate's decision kinds (`imitate.DECISION_KINDS`) by the search's kinds: reinforce with and
# without a set to trade, and attack.
KIND_OF = {"reinforce": (0, 1), "attack": (2,), "occupy": (3,), "fortify": (4,)}


def bulk_config(args: argparse.Namespace, cfg, net) -> dict:
    """What every shard of a bulk recording is made with: what shapes its games and samples. The
    budget and the batching of the net's work (`chunk`, `max_copies`) are left out, so a resumed run
    may change them."""
    search = {k: v for k, v in asdict(cfg).items() if k not in ("seed", "chunk", "max_copies", "check", "bf16")}
    return {"kind": "bulk", "ckpt": args.ckpt, "ckpt_sha256": file_hash(args.ckpt), "net": net.config(),
            "actions": net.actions, "search": search, "seed": args.seed, "pool": args.pool, "mixture": "self",
            "players": args.players, "raw": "argmax", "skipped": args.skipped, "bf16": cfg.bf16}


def cat_samples(parts: list[dict]) -> dict | None:
    parts = [p for p in parts if p is not None]
    if not parts:
        return None
    return {name: torch.cat([p[name] for p in parts]) for name in parts[0]}


def by_kind(x: dict, mask: torch.Tensor) -> dict:
    kind = x["decision_kind"].to(torch.int64)
    return {name: int((mask & torch.isin(kind, torch.tensor(KIND_OF[name]))).sum()) for name in KINDS}


class Bulk:
    """A pool of games, each played by `searcher` at every seat, refilled with the next game as one
    ends."""

    def __init__(self, searcher: Searcher, board: Board, args: argparse.Namespace, cfg):
        self.sr, self.board, self.args, self.cfg = searcher, board, args, cfg
        self.dev = searcher.device
        self.recorder = Recorder(cfg.k, cfg.r_max or cfg.r, args.skipped, searcher.searchable.cpu(), 0)
        self.ended: list[dict] = []  # games ended since the last shard
        self.pending = None  # samples of games under way, as of the last flush

    # --- the pool -------------------------------------------------------------------------------

    def size_of(self, g: int) -> int:
        return self.args.players[g % len(self.args.players)]

    def fresh(self) -> None:
        p, dev = self.args.pool, self.dev
        first = min(p, self.args.games) if self.args.games else p
        sizes = [self.size_of(g) for g in range(first)] + [self.size_of(0)] * (p - first)
        seeds = [game_seed(self.args.seed, g) for g in range(p)]
        self.s = new_games(seeds, sizes, self.board, dev)
        self.log = TurnLog.empty(p, dev)
        self.places = torch.ones(p, MAX_SEATS, dtype=torch.int64, device=dev)
        self.in_game = self.s.players.to(torch.int64).clone()
        self.decision = torch.zeros(p, dtype=torch.int64, device=dev)
        self.base = torch.tensor([game_base(seed) for seed in seeds], dtype=torch.int64, device=dev)
        self.slot_game = torch.arange(p, dtype=torch.int64, device=dev)
        self.occupied = torch.arange(p, device=dev) < first
        self.started, self.steps, self.wall, self.shards = first, 0, 0.0, 0
        self.work_at_shard, self.rollouts_at_shard = asdict(Work()), 0

    def start(self, rows: torch.Tensor) -> None:
        """Deals the next games into the free slots `rows`."""
        n, dev = rows.shape[0], self.dev
        games = list(range(self.started, self.started + n))
        seeds = [game_seed(self.args.seed, g) for g in games]
        new = new_games(seeds, [self.size_of(g) for g in games], self.board, dev)
        for name in LAYOUT:
            getattr(self.s, name)[rows] = getattr(new, name)
        for f in fields(TurnLog):
            getattr(self.log, f.name)[rows] = 0
        self.places[rows] = 1
        self.in_game[rows] = new.players.to(torch.int64)
        self.decision[rows] = 0
        self.base[rows] = torch.tensor([game_base(seed) for seed in seeds], dtype=torch.int64, device=dev)
        self.slot_game[rows] = torch.tensor(games, dtype=torch.int64, device=dev)
        self.occupied[rows] = True
        self.started += n

    def live(self) -> torch.Tensor:
        return self.occupied & (self.s.phase != 3) & (self.s.turn.to(torch.int64) <= self.cfg.cap)

    def close_ended(self) -> None:
        """Keeps the result of every game that has ended, and frees its slot."""
        done = self.occupied & ~self.live()
        if not bool(done.any()):
            return
        rows = done.nonzero()[:, 0]
        s = self.s.select(rows)
        won = s.phase == 3
        sc = scores(s.players, self.places[rows], s.eliminated, won, self.in_game[rows]).cpu()
        winner = torch.where(won, s.winner.to(torch.int64), -1).cpu()
        for i, g in enumerate(self.slot_game[rows].tolist()):
            self.ended.append({"index": g, "players": int(s.players[i]), "scores": sc[i], "winner": int(winner[i]),
                               "turns": int(s.turn[i])})
        self.occupied[rows] = False

    def may_start(self, session_s: float) -> bool:
        a = self.args
        if a.games and self.started >= a.games:
            return False
        if a.decisions and sum(self.sr.searched.values()) >= a.decisions:
            return False
        return not (a.hours is not None and session_s >= a.hours * 3600)

    # --- one step of every game under way: `Searcher.play`'s step, its seats all searching -------

    def step(self, live: torch.Tensor) -> None:
        sr, s = self.sr, self.s
        o = options(s, self.board)
        idx = live.nonzero()[:, 0]
        sub, so, slog = s.select(idx), o.select(idx), self.log.select(idx)
        x, logits, _, legal = sr.heads(sub, so, slog)
        sr.work.game += idx.shape[0]
        first = sr.policy(x, logits, legal, sub, so, None)
        chosen, detail = sr.choose(sub, so, slog, self.places[idx], self.in_game[idx], self.base[idx],
                                   self.decision[idx], x, logits, legal, first)
        self.recorder.decisions(sub, so, slog, self.slot_game[idx], self.decision[idx], first, chosen, detail)
        moves = torch.zeros(s.batch, 5, dtype=torch.int64, device=self.dev)
        moves[idx] = chosen
        sr.advance(s, self.log, self.places, self.in_game, moves, live)
        self.decision += live.to(torch.int64)
        self.steps += 1

    # --- the disk -------------------------------------------------------------------------------

    def flush(self) -> int:
        """Writes the games ended since the last shard as the next shard; returns its samples."""
        x = cat_samples([self.pending, cat_samples(self.recorder.parts)])
        self.recorder.parts = []
        if not self.ended:
            self.pending = x
            return 0
        ended = sorted(self.ended, key=lambda e: e["index"])
        ids = torch.tensor([e["index"] for e in ended], dtype=torch.int64)
        mine = torch.isin(x["game"].to(torch.int64), ids) if x is not None else None
        assert x is not None and bool(mine.any()), "games ended with no sample kept"
        data = {name: v[mine] for name, v in x.items()}
        self.pending = {name: v[~mine] for name, v in x.items()}
        source = data["source"]
        work = asdict(self.sr.work)
        data["games"] = {"seed": [game_seed(self.args.seed, e["index"]) for e in ended], "index": ids,
                         "players": torch.tensor([e["players"] for e in ended], dtype=torch.int8),
                         "scores": torch.stack([e["scores"] for e in ended]),
                         "winner": torch.tensor([e["winner"] for e in ended], dtype=torch.int64),
                         "turns": torch.tensor([e["turns"] for e in ended], dtype=torch.int32)}
        searched = source == SEARCHED
        # The work and rollouts are the run's since the last shard, games under way included: their
        # totals over a drained recording are exact, a shard's own share of them is not.
        data["meta"] = {"shard": self.shards, "games": len(ended), "searched": by_kind(data, searched),
                        "overruled": by_kind(data, searched & data["overruled"]),
                        # Kept decisions of searched kinds left to the first choice; `record.py`'s count
                        # also holds those with one legal move, which no recording keeps.
                        "skipped": by_kind(data, source == CONFIDENT),
                        "work": {k: work[k] - self.work_at_shard[k] for k in work},
                        "rollouts": self.sr.rollouts - self.rollouts_at_shard,
                        "samples": int(source.shape[0]), "wall_s": round(self.wall, 1), "steps": self.steps}
        target = shard_path(self.args.dir, self.shards)
        torch.save(data, target + ".tmp")
        os.replace(target + ".tmp", target)
        self.shards += 1
        self.ended = []
        self.work_at_shard, self.rollouts_at_shard = work, self.sr.rollouts
        return data["meta"]["samples"]

    def save(self, key: dict) -> None:
        sr = self.sr
        place = {"key": key, "steps": self.steps, "wall": self.wall, "started": self.started, "shards": self.shards,
                 "state": {name: getattr(self.s, name).cpu() for name in LAYOUT},
                 "log": {f.name: getattr(self.log, f.name).cpu() for f in fields(TurnLog)},
                 **{name: getattr(self, name).cpu() for name in ("places", "in_game", "decision", "base", "slot_game",
                                                                 "occupied")},
                 "gen": sr.gen.get_state(), "work": asdict(sr.work), "searched": dict(sr.searched),
                 "overruled": dict(sr.overruled), "skipped": dict(sr.skipped), "rollouts": sr.rollouts,
                 "work_at_shard": self.work_at_shard, "rollouts_at_shard": self.rollouts_at_shard,
                 "pending": self.pending}
        path = os.path.join(self.args.dir, PLACE)
        torch.save(place, path + ".tmp")
        os.replace(path + ".tmp", path)

    def load(self, key: dict) -> None:
        sr, dev = self.sr, self.dev
        place = torch.load(os.path.join(self.args.dir, PLACE), weights_only=False)
        assert place["key"] == key, f"{self.args.dir}'s place was saved by a run made otherwise: {place['key']} against {key}"
        self.s = State(**{name: v.to(dev) for name, v in place["state"].items()})
        self.log = TurnLog(**{name: v.to(dev) for name, v in place["log"].items()})
        for name in ("places", "in_game", "decision", "base", "slot_game", "occupied"):
            setattr(self, name, place[name].to(dev))
        assert self.s.batch == self.args.pool, (self.s.batch, self.args.pool)
        sr.gen.set_state(place["gen"])
        sr.work = Work(**place["work"])
        sr.searched, sr.overruled, sr.skipped = (dict(place[n]) for n in ("searched", "overruled", "skipped"))
        sr.rollouts = place["rollouts"]
        self.steps, self.wall, self.started, self.shards = place["steps"], place["wall"], place["started"], place["shards"]
        self.work_at_shard, self.rollouts_at_shard = place["work_at_shard"], place["rollouts_at_shard"]
        self.pending = place["pending"]

    # --- the run --------------------------------------------------------------------------------

    def run(self, key: dict, resume: bool) -> str:
        """Plays until the budget is spent and every game started has ended (`"done"`), or until
        `--stop-hours` (`"stopped"`)."""
        a = self.args
        if resume:
            self.load(key)
            print(f"resuming: step {self.steps}, {self.started} games started, {self.shards} shards written", flush=True)
        else:
            self.fresh()
        session = time.time()
        last_save = last_note = session
        rows_note = self.rows()
        wall0, steps0 = self.wall, self.steps
        while True:
            now = time.time()
            self.wall = wall0 + now - session
            self.close_ended()
            if self.may_start(now - session):
                free = (~self.occupied).nonzero()[:, 0]
                if a.games:
                    free = free[:max(0, a.games - self.started)]
                if free.numel():
                    self.start(free)
            live = self.live()
            if not bool(live.any()):
                break
            self.step(live)
            now = time.time()
            if now - last_note >= a.progress_minutes * 60:
                rows = self.rows()
                self.note(now - session, (rows - rows_note) / (now - last_note), int(live.sum()))
                last_note, rows_note = now, rows
            if ((a.stop_hours is not None and now - session >= a.stop_hours * 3600)
                    or (a.stop_steps and self.steps - steps0 >= a.stop_steps)):
                self.wall = wall0 + now - session
                self.flush()
                self.save(key)
                print(f"stopped at step {self.steps}: its place is saved, --resume goes on", flush=True)
                return "stopped"
            if now - last_save >= a.save_minutes * 60:
                self.wall = wall0 + now - session
                self.flush()
                self.save(key)
                last_save = now
        self.wall = wall0 + time.time() - session
        self.flush()
        assert self.pending is None or not self.pending["game"].numel(), "samples left of games never ended"
        path = os.path.join(a.dir, PLACE)
        if os.path.exists(path):
            os.remove(path)
        self.note(time.time() - session, None, 0)
        return "done"

    def rows(self) -> int:
        w = self.sr.work
        return w.game + w.rollout + w.leaf

    def note(self, session_s: float, rate: float | None, live: int) -> None:
        w, searched = self.sr.work, sum(self.sr.searched.values())
        mem = torch.cuda.max_memory_allocated() / 2 ** 30 if self.dev == "cuda" else 0.0
        recent = f"{rate:,.0f} rows/s lately, " if rate is not None else ""
        print(f"[{session_s / 3600:.2f} h] step {self.steps}: {searched:,} decisions searched, "
              f"{self.shards} shards; rows of the net {self.rows():,} (rollouts {w.rollout:,}, leaves {w.leaf:,}), "
              f"{recent}{self.rows() / max(self.wall, 1e-9):,.0f} rows/s overall; games {self.started - live:,} ended "
              f"of {self.started:,} started, {live:,} playing; peak allocated {mem:.2f} GB", flush=True)


def parser() -> argparse.ArgumentParser:
    p = search_options(argparse.ArgumentParser(description=__doc__.split("\n\n")[0]))
    p.add_argument("--pool", type=int, default=2048, help="games played at once")
    p.add_argument("--games", type=int, default=0, help="start no game past this many (0: no limit)")
    p.add_argument("--decisions", type=int, default=0, help="start no game once this many decisions are searched (0: none)")
    p.add_argument("--hours", type=float, default=None, help="start no game after this many hours of this session")
    p.add_argument("--stop-hours", type=float, default=None, help="save the place and exit after this many hours")
    p.add_argument("--stop-steps", type=int, default=0, help="save the place and exit after this many steps (0: never)")
    p.add_argument("--save-minutes", type=float, default=10)
    p.add_argument("--progress-minutes", type=float, default=5)
    p.add_argument("--resume", action="store_true", help="go on from the place saved in --dir")
    p.add_argument("--threads", type=int, default=2)
    p.add_argument("--out", default="", help="write the recording's summary as JSON here too")
    return p


def bulk(args: argparse.Namespace, net, board: Board, tables: BlitzTables, cfg, device: str) -> dict:
    os.makedirs(args.dir, exist_ok=True)
    config = json.loads(json.dumps(bulk_config(args, cfg, net)))
    path = os.path.join(args.dir, CONFIG)
    if args.resume:
        assert os.path.exists(os.path.join(args.dir, PLACE)), f"{args.dir} has no place to resume from"
        with open(path) as f:
            theirs = json.load(f)
        assert theirs == config, f"{args.dir} holds a recording made otherwise: {theirs} against {config}"
    else:
        taken = [p for p in os.listdir(args.dir) if p == PLACE or (p.startswith("shard-") and p.endswith(".pt"))]
        assert not taken, f"{args.dir} holds a recording already: --resume to go on with it"
        with open(path, "w") as f:
            json.dump(config, f, indent=1)
    # The search's generators seeded as `record.py`'s first shard's.
    searcher = Searcher(net, board, tables, replace(cfg, seed=shard_seed(args.seed, 0)), device)
    with torch.inference_mode():
        how = Bulk(searcher, board, args, cfg).run(config, args.resume)
    out = summary(args.dir)
    out["ended"] = how
    with open(os.path.join(args.dir, "summary.json"), "w") as f:
        f.write(json.dumps(out, indent=1) + "\n")
    return out


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    device = args.device
    if device == "cuda":
        assert torch.cuda.is_available(), "--device cuda, but no CUDA device: is the GPU there?"
        torch.cuda.set_per_process_memory_fraction(0.92)
        print(f"device: {torch.cuda.get_device_name(device)}", flush=True)
    bf16 = (device == "cuda") if args.bf16 is None else args.bf16
    assert not (bf16 and device == "cpu"), "bfloat16 autocast is for cuda: --no-bf16 on cpu"
    if bf16 and torch.cuda.get_device_capability(device) < (8, 0):
        raise RuntimeError(f"{torch.cuda.get_device_name(device)} has no native bfloat16: run with --no-bf16")
    if args.threads:
        torch.set_num_threads(args.threads)
    cfg = search_config(args, bf16)
    from .ladder import load_net
    board = Board.load(device)
    tables = BlitzTables.load(os.path.join(DATA, "blitz-256"), device)
    tables.scaled_oversize = True
    net = load_net(args.ckpt, board, device)
    out = bulk(args, net, board, tables, cfg, device)
    print(json.dumps({k: v for k, v in out.items() if k != "config"}, indent=1))
    if args.out:
        with open(args.out, "w") as f:
            f.write(json.dumps(out, indent=1) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
