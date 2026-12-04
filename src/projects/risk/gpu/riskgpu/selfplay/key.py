"""A key of fixed positions for reading a search without playing games (`ideas/learned-bot.md`, the
night's readings; the `machine-learning` skill's `references/ruler.md`, readings on fixed positions):

    python -m riskgpu.selfplay.key build --data runs/search-records/e2 --ckpt runs/selfplay/d0/snap-300.pt
        [--n 4000] [--k 6] [--r 48] [--seed 1] --out runs/readings/key-e2/key.pt
    python -m riskgpu.selfplay.key read --key runs/readings/key-e2/key.pt [--out key-read.json]

run from `src/projects/risk/gpu/`. A measuring tool: it trains nothing and plays no game to its end.

**The key** (`build`). Searched decisions sampled from a recording's held-out games (every fifth
game, `distil.py`'s rule), each searched again on the GPU far harder than any setting that will be
read on it: the net's K most likely moves (`search.py`'s candidates), R copies of each under common
random numbers, every seat sampled from the net to the searcher's next turn and scored there by the
net's value. One rollout gives two readings of its candidate: that value at the searcher's next
turn (the full rollout, `search.py`'s `own` leaf), and the value read on the way, where the
searcher's own turn has just ended, from the next seat's view (its `turn` leaf). Each copy's count
of net rows to each leaf is kept, since that is what a search pays.

**A reading** (`read`). A search at some setting (candidates k, rollouts r, the margin a rival
must beat the first choice by, which leaf) is played on the key by drawing its r rollouts a
candidate from one half of the key's and choosing as `search.py` chooses; its pick is scored on the
other half's full rollouts, which it never saw, as the pick's mean less the first choice's. So the
score is unbiased for the pick's value by the full rollout, a search's noise and its margin cost it
what they cost in play, and nothing is counted twice. Halves are swapped and draws repeated; the
interval is 95%, by bootstrap over games. `rows` is what the setting pays a searched decision: its
copies times the mean rows a copy plays to its leaf.

What it is not: the judge. The key's scores are the net's own value after a round of the net's own
play, so a gain here is a gain in the search's terms; games against opponents the net doesn't model
decide what it is worth.
"""

import argparse
import json
import os
import sys
import time

import numpy as np
import torch

from ..board import Board
from ..data import DATA
from ..options import options
from ..runner import TurnLog
from ..rng import xmur3
from ..state import LAYOUT, State
from ..tables import BlitzTables
from .distil import Recording, cap_of, counted
from .env import KEPT, scores
from .ladder import load_net
from .net import masked
from .obs import slots
from .search import SearchConfig, Searcher, copy_states


class KeySearcher(Searcher):
    """`search.py`'s searcher, its rollout reading both leaves and counting its rows."""

    def rollout_both(self, s: State, log: TurnLog, places, in_game, seat, turn0, first, dead):
        """`(own, turn, rows_own, rows_turn)` `[N]`: each copy's score for `seat` at the searcher's
        next turn and where its own turn ended (the real score where the game ended first), and the
        rows of the net it played to each."""
        cfg, dev = self.cfg, self.device
        n = s.batch
        own = torch.zeros(n, dtype=torch.float32, device=dev)
        turn = torch.full((n,), float("nan"), dtype=torch.float32, device=dev)
        rows_own = torch.zeros(n, dtype=torch.int32, device=dev)
        rows_turn = torch.zeros(n, dtype=torch.int32, device=dev)
        home = torch.arange(n, device=dev)
        self.advance(s, log, places, in_game, first, ~dead)
        open_ = ~dead
        turn_open = ~dead  # copies whose turn leaf is still to be read
        while True:
            rows = torch.arange(s.batch, device=dev)
            won = s.phase == 3
            final = open_ & (won | s.eliminated[rows, seat] | (s.turn.to(torch.int64) > cfg.cap))
            if bool(final.any()):
                real = scores(s.players, places, s.eliminated, won, in_game)[rows, seat]
                own[home[final]] = real[final]
                ended_first = final & turn_open
                turn[home[ended_first]] = real[ended_first]
                turn_open = turn_open & ~final
            later = open_ & ~final & (s.turn.to(torch.int64) > turn0)
            own_leaf = later & (s.active.to(torch.int64) == seat)
            turn_leaf = later & turn_open
            need = own_leaf | turn_leaf
            if bool(need.any()):
                at = need.nonzero()[:, 0]
                sub = s.select(at)
                _, _, value, _ = self.heads(sub, options(sub, self.board), log.select(at))
                self.work.leaf += at.shape[0]
                _, slot_of_seat = slots(sub)
                ar = torch.arange(at.shape[0], device=dev)
                v = value.float()[ar, slot_of_seat[ar, seat[at]]]
                is_own, is_turn = own_leaf[at], turn_leaf[at]
                own[home[at[is_own]]] = v[is_own]
                turn[home[at[is_turn]]] = v[is_turn]
                turn_open = turn_open & ~turn_leaf
            open_ = open_ & ~final & ~own_leaf
            if not bool(open_.any()):
                return own, turn, rows_own, rows_turn
            if int(open_.sum()) * 2 < s.batch:
                keep = open_.nonzero()[:, 0]
                s, log = s.select(keep), log.select(keep)
                places, in_game, seat, turn0, home = places[keep], in_game[keep], seat[keep], turn0[keep], home[keep]
                turn_open = turn_open[keep]
                open_ = torch.ones(keep.shape[0], dtype=torch.bool, device=dev)
            o = options(s, self.board)
            at = open_.nonzero()[:, 0]
            sub, so = s.select(at), o.select(at)
            x, logits, _, legal = self.heads(sub, so, log.select(at))
            self.work.rollout += at.shape[0]
            rows_own[home[at]] += 1
            rows_turn[home[at[turn_open[at]]]] += 1
            moves = torch.zeros(s.batch, 5, dtype=torch.int64, device=dev)
            moves[at] = self.policy(x, logits, legal, sub, so, self.gen)
            self.advance(s, log, places, in_game, moves, open_)

    def score_both(self, s: State, log: TurnLog, places, in_game, base, decision, cand, cand_ok, r: int):
        """`[E, K, R]` each: every copy's two scores and its rows to each leaf (scores NaN where the
        candidate isn't one)."""
        cfg, dev = self.cfg, self.device
        e, k = s.batch, cfg.k
        seat = s.active.to(torch.int64)
        cs = copy_states(s, seat, base, decision, k, r, cfg.hidden, cfg.crn)
        game = torch.arange(e, device=dev).repeat_interleave(k * r)
        clog = log.select(game)
        cplaces, cin_game = places[game].clone(), in_game[game].clone()
        dead = ~cand_ok.repeat_interleave(r, 1).reshape(-1)
        first = cand.repeat_interleave(r, 1).reshape(-1, 5)
        own, turn, rows_own, rows_turn = self.rollout_both(cs, clog, cplaces, cin_game, seat[game],
                                                           s.turn.to(torch.int64)[game], first, dead)
        nan = float("nan")
        shape = (e, k, r)
        return (torch.where(dead, nan, own).view(shape), torch.where(dead, nan, turn).view(shape),
                rows_own.view(shape), rows_turn.view(shape))


def build(args) -> int:
    assert torch.cuda.is_available(), "the key is built on the GPU: is it there?"
    dev = "cuda"
    torch.cuda.set_per_process_memory_fraction(0.5)
    data = Recording(args.data)
    game = data.sample_game()
    pool = torch.nonzero(counted(data.x["source"]) & data.held_out[game])[:, 0]
    g = torch.Generator().manual_seed(args.seed)
    pick = pool[torch.randperm(len(pool), generator=g)[:args.n]].sort().values
    board = Board.load(dev)
    tables = BlitzTables.load(os.path.join(DATA, "blitz-256"), dev)
    tables.scaled_oversize = True
    net = load_net(args.ckpt, board, dev)
    cap = cap_of(data.configs[0])
    cfg = SearchConfig(k=args.k, r=6, leaf="own", kinds=("reinforce", "attack"), skip_mass=0.95, margin=0.02,
                       hidden="resample", crn=True, cap=cap, bf16=True, check=True, seed=args.seed)
    searcher = KeySearcher(net, board, tables, cfg, dev)
    per = max(1, args.copies // (args.k * args.r))
    print(f"{args.data}: {len(pool):,} held-out searched decisions in {int(torch.unique(game[pool]).shape[0])} games; "
          f"keying {len(pick):,}, {args.k} candidates by {args.r} rollouts, {per} decisions a batch", flush=True)
    out = {name: [] for name in ("vals", "vals_turn", "rows", "rows_turn", "cand_main", "cand_amount", "cand_ok",
                                 "same_as_first", "p_main", "p_amount")}
    started, done = time.time(), 0
    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    with torch.inference_mode():
        for at in range(0, len(pick), per):
            idx = pick[at:at + per]
            n = len(idx)
            f = {name: data.x[name][idx].to(dev) for name in KEPT}
            f["armies"] = f["armies"].to(torch.int32)
            f["rng"] = torch.zeros(n, dtype=torch.int64, device=dev)
            f["deck"] = torch.full((n, LAYOUT["deck"][0][0]), -1, dtype=torch.int8, device=dev)
            s = State(**{name: f[name] for name in LAYOUT})
            log = TurnLog.empty(n, dev)
            log.placed_on = data.x["placed_on"][idx].to(dev).clone()
            log.attacks = data.x["attacks"][idx].to(dev).clone()
            log.captured = data.x["captured"][idx].to(dev).clone()
            o = options(s, board)
            x, logits, _, legal = searcher.heads(s, o, log)
            first = searcher.policy(x, logits, legal, s, o, None)
            cand, cand_ok, grid = searcher.candidates(s, o, x, masked(logits, legal), first)
            places = torch.ones(n, 6, dtype=torch.int64, device=dev)
            in_game = s.players.to(torch.int64) - s.eliminated.sum(1)
            base = torch.tensor([xmur3(f"key|{args.seed}|{int(i)}") for i in idx], dtype=torch.int64, device=dev)
            decision = data.x["decision"][idx].to(dev).to(torch.int64)
            own, turn, rows_own, rows_turn = searcher.score_both(s, log, places, in_game, base, decision, cand, cand_ok, args.r)
            out["vals"].append(own.half().cpu())
            out["vals_turn"].append(turn.half().cpu())
            out["rows"].append(rows_own.to(torch.int16).cpu())
            out["rows_turn"].append(rows_turn.to(torch.int16).cpu())
            out["cand_main"].append(grid["main"].cpu())
            out["cand_amount"].append(grid["amount"].cpu())
            out["cand_ok"].append(cand_ok.cpu())
            out["same_as_first"].append((cand == first[:, None, :]).all(2).cpu())
            out["p_main"].append(grid["p_main"].float().cpu())
            out["p_amount"].append(grid["p_amount"].float().cpu())
            done += n
            work = searcher.work.rollout + searcher.work.leaf
            el = time.time() - started
            print(f"{done}/{len(pick)} decisions, {el:.0f} s, rows {work:,} ({work / el:,.0f}/s)", flush=True)
            key = {name: torch.cat(v) for name, v in out.items()}
            key.update({"idx": pick[:done], "game": game[pick[:done]], "k": args.k, "r": args.r, "seed": args.seed,
                        "data": args.data, "ckpt": args.ckpt, "cap": cap, "wall_s": el, "rows_total": work})
            torch.save(key, args.out + ".tmp")
            os.replace(args.out + ".tmp", args.out)
    return 0


# --- reading a search on the key -----------------------------------------------------------------


def by_game(gain: np.ndarray, game: np.ndarray, rng: np.random.Generator, draws: int = 1000) -> list[float]:
    ids, inverse = np.unique(game, return_inverse=True)
    total = np.bincount(inverse, weights=gain, minlength=len(ids))
    count = np.bincount(inverse, minlength=len(ids)).astype(np.float64)
    pick = rng.integers(0, len(ids), size=(draws, len(ids)))
    boots = total[pick].sum(1) / count[pick].sum(1)
    low, high = np.quantile(boots, [0.025, 0.975])
    return [float(gain.mean()), float(low), float(high)]


def play(choose: torch.Tensor, truth: torch.Tensor, ok: torch.Tensor, same: torch.Tensor, k: int, margin: float):
    """`(gain [N], overruled [N])`: the pick of a search whose candidates' means are `choose [N, K]`
    (the first `k` of them), scored on `truth [N, K]`."""
    usable = ok[:, :k] & ~torch.isnan(choose[:, :k])
    m = torch.where(usable, choose[:, :k], -torch.inf)
    best = m.argmax(1)
    better = m.gather(1, best[:, None])[:, 0] > m[:, 0] + margin
    pick = torch.where(better, best, 0)
    pick = torch.where(same.gather(1, pick[:, None])[:, 0], 0, pick)
    gain = truth.gather(1, pick[:, None])[:, 0] - truth[:, 0]
    return torch.where(pick > 0, torch.nan_to_num(gain), 0.0), pick > 0


def read(args) -> int:
    key = torch.load(args.key, weights_only=False)
    vals = {"own": key["vals"].float(), "turn": key["vals_turn"].float()}
    ok, same, game = key["cand_ok"], key["same_as_first"], key["game"].numpy()
    n, kk, rr = vals["own"].shape
    half = rr // 2
    halves = (torch.arange(0, half), torch.arange(half, rr))
    rows_per = {"own": float(key["rows"].float()[ok].mean()), "turn": float(key["rows_turn"].float()[ok].mean())}
    gen = torch.Generator().manual_seed(args.seed)
    rng = np.random.default_rng(args.seed)
    print(f"{args.key}: {n:,} decisions in {len(np.unique(game))} games, {kk} candidates, {rr} rollouts; a copy plays "
          f"{rows_per['own']:.1f} rows to the searcher's next turn and {rows_per['turn']:.1f} to its own turn's end")

    def setting(k: int, r: int, margin: float, leaf: str) -> dict:
        gains, rates = [], []
        for a, b in (halves, halves[::-1]):
            truth = vals["own"][:, :, b].mean(2)
            for _ in range(1 if r >= half else args.draws):
                cols = a if r >= half else a[torch.randperm(half, generator=gen)[:r]]
                gain, over = play(vals[leaf][:, :, cols].mean(2), truth, ok, same, k, margin)
                gains.append(gain)
                rates.append(over.float())
        gain = torch.stack(gains).mean(0).numpy()
        return {"k": k, "r": min(r, half), "margin": margin, "leaf": leaf, "gain": by_game(gain, game, rng),
                "overrules": float(torch.stack(rates).mean()), "rows": k * min(r, half) * rows_per[leaf]}

    grid = [(k, r, m, leaf) for leaf in ("own", "turn") for k in range(2, kk + 1) for r in (2, 4, 6, 12, half)
            for m in (0.0, 0.02)]
    out = {"key": args.key, "decisions": n, "rows_per_copy": rows_per, "settings": []}
    print(f"{'leaf':5s} {'k':>2s} {'r':>3s} {'margin':>6s} {'gain a decision [95%]':>32s} {'overrules':>9s} {'rows':>7s}")
    for k, r, m, leaf in grid:
        s = setting(k, r, m, leaf)
        out["settings"].append(s)
        g = s["gain"]
        print(f"{leaf:5s} {k:2d} {s['r']:3d} {m:6.2f}   {g[0]:+.5f} [{g[1]:+.5f}, {g[2]:+.5f}] {s['overrules']:9.3f} {s['rows']:7.0f}",
              flush=True)
    if args.out:
        with open(args.out, "w") as f:
            f.write(json.dumps(out, indent=1) + "\n")
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = p.add_subparsers(dest="task", required=True)
    b = sub.add_parser("build")
    b.add_argument("--data", required=True, help="a search's recording (record.py)")
    b.add_argument("--ckpt", required=True, help="the net the recording was made on")
    b.add_argument("--n", type=int, default=4000, help="decisions keyed")
    b.add_argument("--k", type=int, default=6)
    b.add_argument("--r", type=int, default=48)
    b.add_argument("--copies", type=int, default=50000, help="copies played at once")
    b.add_argument("--seed", type=int, default=1)
    b.add_argument("--out", required=True)
    r = sub.add_parser("read")
    r.add_argument("--key", required=True)
    r.add_argument("--draws", type=int, default=8, help="draws of a setting's rollouts from each half")
    r.add_argument("--seed", type=int, default=1)
    r.add_argument("--out", default="")
    args = p.parse_args(argv)
    return build(args) if args.task == "build" else read(args)


if __name__ == "__main__":
    sys.exit(main())
