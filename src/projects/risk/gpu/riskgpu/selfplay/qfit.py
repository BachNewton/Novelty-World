"""Can a net learn what a search sees? (`ideas/learned-bot.md`, q1.)

    python -m riskgpu.selfplay.qfit --data runs/search-records/e2 --ckpt runs/selfplay/d0/snap-300.pt
        [--key runs/readings4/rep-e2.pt] [--epochs 8] [--out qfit.json] [--save-head head.pt]

run from `src/projects/risk/gpu/`. A measuring tool: it trains nothing that plays.

A recording of a search (`record.py`) holds, for every searched decision, the net's candidates and
each one's mean score over a few rollouts. One such mean is too noisy to copy a choice from: at six
rollouts four of the search's five overrules are noise. But a function fitted to the means across a
million positions averages that noise away, as a value head does across games, if the gaps between
candidates are something the position determines at all. This fits one and reads it.

**The fit.** The checkpoint's trunk is frozen. A small head scores a candidate from the trunk's
global token, the acting seat's token, the candidate's own territories' tokens (a placement's
territory, an attack's source and target) and the candidate's kind, amount and the policy's own
probabilities of it. It is trained on the gap between each rival candidate's recorded mean and the
first choice's, as the difference of its two scores. `--features prior` drops every token, leaving
what a rule on the policy's own probabilities and the kind of move could know: the control that
says whether a gain comes from reading the position. `--features trunk` trains a copy of the trunk
with the head (at `--trunk-lr`), which says how much of a shortfall is the frozen features'.

**The readings.** The head's pick at a decision is the rival it scores highest, if that is above
the first choice by more than a threshold, and otherwise the first choice.

- On held-out games of the recording (every fifth, `distil.py`'s rule), the pick's gain is the
  recorded mean of the pick less the first choice's. Those means are noisy and they are unbiased
  for a picker that never saw them, so over a hundred thousand decisions they read a gain to a few
  ten-thousandths of a game's score. This is the reading with the power.
- On a key (`--key`, `runs/readings4/repeat.py`'s output: decisions searched again at many
  rollouts), the pick's gain on the key's own rollouts. The key's games are kept out of the fit.

Intervals are 95%, by bootstrap over games.
"""

import argparse
import json
import sys
import time

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from ..board import TERRITORIES, Board
from .actions import ATTACK, EDGES, END_ATTACK, END_TURN, FORTIFY, PAIRS, TRADE
from .distil import Recording, counted
from .ladder import load_net

THRESHOLDS = (0.0, 0.005, 0.01, 0.02, 0.03)
PRIOR = 10  # a candidate's features that aren't tokens: kind (5), amount (3), the policy's two log probabilities


def candidate_features(net, t: torch.Tensor, main: torch.Tensor, amount: torch.Tensor, p_main: torch.Tensor,
                       p_amount: torch.Tensor) -> torch.Tensor:
    """`[N, K, 2 * width + PRIOR]` from the trunk `t [N, 49, width]`: each candidate's territories'
    tokens (zeros where it has none), then what isn't a token."""
    n, k = main.shape
    rows = torch.arange(n, device=t.device)[:, None].expand(n, k)
    terr = t[:, :TERRITORIES]
    place = main < TRADE
    trade = main == TRADE
    attack = (main >= ATTACK) & (main < END_ATTACK)
    end = main == END_ATTACK
    fortify = (main >= FORTIFY) & (main < END_TURN)
    edge = (main - ATTACK).clamp(0, EDGES - 1)
    pair = (main - FORTIFY).clamp(0, PAIRS - 1)
    src = torch.where(place, main, torch.where(attack, net.edges[edge, 0], torch.where(fortify, pair // TERRITORIES, 0)))
    dst = torch.where(attack, net.edges[edge, 1], torch.where(fortify, pair % TERRITORIES, 0))
    src_tok = terr[rows, src] * (place | attack | fortify)[..., None]
    dst_tok = terr[rows, dst] * (attack | fortify)[..., None]
    kind = torch.stack([place, trade, attack, end, ~(place | trade | attack | end)], -1).to(t.dtype)
    amt = F.one_hot(amount.clamp(0, 2), 3).to(t.dtype)
    lp = torch.stack([p_main.clamp(min=1e-6).log(), p_amount.clamp(min=1e-6).log()], -1).to(t.dtype)
    return torch.cat([src_tok, dst_tok, kind, amt, lp], -1)


def features(net, t: torch.Tensor, main: torch.Tensor, amount: torch.Tensor, p_main: torch.Tensor,
             p_amount: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
    """`(state [N, 2 * width], cand [N, K, 2 * width + PRIOR])` in half precision, what a head reads,
    from the trunk's tokens `t` and the candidates as the search's grid holds them: the one path for
    the fit's rows and for a head picking in play (`search.py --head`)."""
    t = t.float()
    state = torch.cat([t[:, -1], t[:, TERRITORIES]], 1).half()
    cand = candidate_features(net, t, main.to(torch.int64), amount.to(torch.int64), p_main.float(), p_amount.float())
    return state, cand.half()


@torch.no_grad()
def extract(net, data: Recording, idx: torch.Tensor, board: Board, device: str, chunk: int, cands: dict | None = None):
    """`(state [N, 2 * width], cand [N, K, 2 * width + PRIOR])` in half precision on the device, for
    samples `idx`; `cands` replaces the recording's candidates (a key's own, row for row)."""
    states, feats = [], []
    for at in range(0, idx.shape[0], chunk):
        part = idx[at:at + chunk]
        b = data.inputs(part, board, device, net.clock)
        with torch.autocast("cuda", dtype=torch.bfloat16):
            t = net.trunk(b["node"], b["slot"], b["glob"])
        x = b["x"] if cands is None else {k: v[at:at + chunk].to(device) for k, v in cands.items()}
        state, cand = features(net, t, x["cand_main"], x["cand_amount"], x["p_main"], x["p_amount"])
        states.append(state)
        feats.append(cand)
    return torch.cat(states), torch.cat(feats)


class Head(nn.Module):
    def __init__(self, width: int, tokens: bool, hidden: int = 512):
        super().__init__()
        self.width, self.tokens = width, tokens
        inputs = 4 * width + PRIOR if tokens else PRIOR
        self.net = nn.Sequential(nn.Linear(inputs, hidden), nn.ReLU(), nn.Linear(hidden, hidden // 2), nn.ReLU(),
                                 nn.Linear(hidden // 2, 1))

    def forward(self, state: torch.Tensor, cand: torch.Tensor) -> torch.Tensor:
        """`[N, K - 1]`: each rival's score less the first choice's."""
        if self.tokens:
            x = torch.cat([state[:, None].expand(-1, cand.shape[1], -1), cand], -1)
        else:
            x = cand[..., 2 * self.width:]
        f = self.net(x.float())[..., 0]
        return f[:, 1:] - f[:, :1]


def save_head(path: str, head: Head, meta: dict) -> None:
    torch.save({"head": head.state_dict(), "width": head.width, "tokens": head.tokens,
                "hidden": head.net[0].out_features, **meta}, path)


def load_head(path: str, device: str) -> Head:
    saved = torch.load(path, map_location=device, weights_only=False)
    head = Head(saved["width"], saved["tokens"], saved["hidden"]).to(device)
    head.load_state_dict(saved["head"])
    return head.eval().requires_grad_(False)


def picks(pred: torch.Tensor, ok: torch.Tensor, threshold: float) -> torch.Tensor:
    """`[N]`: the candidate picked, 0 the first choice."""
    p = torch.where(ok, pred, -torch.inf)
    best = p.argmax(1)
    return torch.where(p.gather(1, best[:, None])[:, 0] > threshold, best + 1, 0)


def by_game(gain: np.ndarray, game: np.ndarray, rng: np.random.Generator, draws: int = 1000) -> list[float]:
    """`[mean, low, high]` of a per-decision `gain`, the interval by bootstrap over `game`."""
    ids, inverse = np.unique(game, return_inverse=True)
    total = np.bincount(inverse, weights=gain, minlength=len(ids))
    count = np.bincount(inverse, minlength=len(ids)).astype(np.float64)
    pick = rng.integers(0, len(ids), size=(draws, len(ids)))
    boots = total[pick].sum(1) / count[pick].sum(1)
    low, high = np.quantile(boots, [0.025, 0.975])
    return [float(gain.mean()), float(low), float(high)]


@torch.no_grad()
def predict(head: Head, state: torch.Tensor, cand: torch.Tensor, chunk: int = 65536) -> torch.Tensor:
    return torch.cat([head(state[at:at + chunk], cand[at:at + chunk]) for at in range(0, state.shape[0], chunk)])


def fit(state, cand, gap, ok, width: int, tokens: bool, epochs: int, batch: int, lr: float, seed: int,
        hidden: int = 512, decay: float = 1e-4, each_epoch=None) -> Head:
    torch.manual_seed(seed)
    head = Head(width, tokens, hidden).to(state.device)
    opt = torch.optim.AdamW(head.parameters(), lr=lr, weight_decay=decay)
    n = state.shape[0]
    steps = epochs * math_ceil(n, batch)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=lr, total_steps=steps, pct_start=0.05)
    for _ in range(epochs):
        order = torch.randperm(n, device=state.device)
        for at in range(0, n, batch):
            i = order[at:at + batch]
            pred = head(state[i], cand[i])
            loss = (((pred - gap[i]) ** 2) * ok[i]).sum() / ok[i].sum().clamp(min=1)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            sched.step()
        if each_epoch is not None:
            each_epoch(head.eval())
            head.train()
    return head.eval()


def math_ceil(n: int, d: int) -> int:
    return -(-n // d)


def fit_through(net, data: Recording, idx: torch.Tensor, board: Board, device: str, epochs: int, batch: int,
                lr: float, trunk_lr: float, seed: int, hidden: int, decay: float, each_epoch=None):
    """`(net, head)`: a copy of `net` whose trunk was trained with the head, on samples `idx`."""
    import copy
    torch.manual_seed(seed)
    net = copy.deepcopy(net).train()
    head = Head(net.width, True, hidden).to(device)
    trunk = [q for name, q in net.named_parameters() if name.split(".")[0] in ("node_in", "slot_in", "glob_in", "identity", "blocks", "ln")]
    opt = torch.optim.AdamW([{"params": head.parameters(), "lr": lr}, {"params": trunk, "lr": trunk_lr}], weight_decay=decay)
    steps = epochs * math_ceil(idx.shape[0], batch)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=[lr, trunk_lr], total_steps=steps, pct_start=0.05)
    g = torch.Generator().manual_seed(seed)
    for _ in range(epochs):
        order = idx[torch.randperm(idx.shape[0], generator=g)]
        for at in range(0, order.shape[0], batch):
            part = order[at:at + batch]
            b = data.inputs(part, board, device, net.clock)
            with torch.autocast("cuda", dtype=torch.bfloat16):
                t = net.trunk(b["node"], b["slot"], b["glob"])
            t = t.float()
            x = b["x"]
            state = torch.cat([t[:, -1], t[:, TERRITORIES]], 1)
            cand = candidate_features(net, t, x["cand_main"].to(torch.int64), x["cand_amount"].to(torch.int64),
                                      x["p_main"].float(), x["p_amount"].float())
            gap, ok = x["mean"][:, 1:] - x["mean"][:, :1], x["cand_ok"][:, 1:] & x["cand_ok"][:, :1]
            loss = (((head(state, cand) - gap) ** 2) * ok).sum() / ok.sum().clamp(min=1)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            sched.step()
        if each_epoch is not None:
            each_epoch(net.eval(), head.eval())
            net.train()
            head.train()
    return net.eval(), head.eval()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--data", required=True, help="a search's recording (record.py)")
    p.add_argument("--ckpt", required=True, help="the net the recording was made on: its trunk is the features")
    p.add_argument("--key", default="", help="repeat.py's output: decisions of --data searched again at many rollouts")
    p.add_argument("--features", default="tokens,prior",
                   help="the heads fitted: tokens (the frozen trunk's), prior (none of it), trunk (the trunk trained too)")
    p.add_argument("--trunk-lr", type=float, default=3e-5, help="the trunk's rate under --features trunk")
    p.add_argument("--trunk-batch", type=int, default=8192)
    p.add_argument("--epochs", type=int, default=8)
    p.add_argument("--batch", type=int, default=16384)
    p.add_argument("--lr", type=float, default=1e-3)
    p.add_argument("--hidden", type=int, default=512, help="the head's first hidden width (its second is half)")
    p.add_argument("--decay", type=float, default=1e-4, help="the head's weight decay")
    p.add_argument("--chunk", type=int, default=8192)
    p.add_argument("--limit", type=int, default=0, help="at most this many training decisions (0: all)")
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--out", default="")
    p.add_argument("--save-head", default="", help="keep the tokens head's weights here, for `search.py --head`")
    args = p.parse_args(argv)
    assert not args.save_head or "tokens" in args.features.split(","), "--save-head keeps the tokens head"
    assert torch.cuda.is_available(), "qfit runs on the GPU: is it there?"
    device = "cuda"
    started = time.time()
    board = Board.load(device)
    net = load_net(args.ckpt, board, device).eval()
    data = Recording(args.data)
    game = data.sample_game()
    searched = counted(data.x["source"]) & data.x["cand_ok"][:, 1]
    key = torch.load(args.key, weights_only=False) if args.key else None
    key_games = torch.unique(game[key["idx"]]) if key is not None else torch.empty(0, dtype=torch.int64)
    in_key_game = torch.isin(game, key_games)
    held = searched & data.held_out[game] & ~in_key_game
    train = searched & ~data.held_out[game] & ~in_key_game
    train_idx, held_idx = torch.nonzero(train)[:, 0], torch.nonzero(held)[:, 0]
    if args.limit and train_idx.shape[0] > args.limit:
        g = torch.Generator().manual_seed(args.seed)
        train_idx = train_idx[torch.randperm(train_idx.shape[0], generator=g)[:args.limit]].sort().values
    print(f"{args.data}: {int(searched.sum()):,} searched decisions; fit on {train_idx.shape[0]:,}, held out "
          f"{held_idx.shape[0]:,} in {int(torch.unique(game[held_idx]).shape[0])} games"
          + (f", the key's {key_games.shape[0]} games kept out" if key is not None else ""), flush=True)

    def targets(idx: torch.Tensor):
        mean, ok = data.x["mean"][idx].to(device), data.x["cand_ok"][idx].to(device)
        return mean[:, 1:] - mean[:, :1], ok[:, 1:] & ok[:, :1]

    tr_state, tr_cand = extract(net, data, train_idx, board, device, args.chunk)
    he_state, he_cand = extract(net, data, held_idx, board, device, args.chunk)
    tr_gap, tr_ok = targets(train_idx)
    he_gap, he_ok = targets(held_idx)
    print(f"features in {time.time() - started:.0f} s", flush=True)
    if key is not None:
        cands = {k: key[k] for k in ("cand_main", "cand_amount", "p_main", "p_amount")}
        key_state, key_cand = extract(net, data, key["idx"], board, device, args.chunk, cands)
        vals = key["vals"].float().to(device)
        key_gap = (vals[:, 1:] - vals[:, :1]).mean(2)
        key_ok = (key["cand_ok"][:, 1:] & ~key["same_as_first"][:, 1:]).to(device)
    rng = np.random.default_rng(args.seed)
    he_game = game[held_idx].numpy()
    # The held-out games in two halves: a setting is chosen on A and read on B.
    half_a = (he_game // 5) % 2 == 0
    out = {"data": args.data, "ckpt": args.ckpt, "key": args.key, "fit": int(train_idx.shape[0]),
           "held_out": int(held_idx.shape[0]), "epochs": args.epochs, "hidden": args.hidden, "decay": args.decay,
           "lr": args.lr, "heads": {}}
    for name in [f for f in args.features.split(",") if f]:
        assert name in ("tokens", "prior", "trunk"), name
        if name == "trunk":
            def through_epoch(n, h, count=[0]):
                count[0] += 1
                st, cd = extract(n, data, held_idx, board, device, args.chunk)
                pr = predict(h, st, cd)
                ex = 1 - float((((pr - he_gap) ** 2) * he_ok).sum() / ((he_gap ** 2) * he_ok).sum())
                pk = picks(pr, he_ok, 0.01)
                gg = torch.where(pk > 0, he_gap.gather(1, (pk - 1).clamp(min=0)[:, None])[:, 0], 0.0).cpu().numpy()
                print(f"  trunk epoch {count[0]}: held-out explained {ex:+.4f}; gain over 0.010 on half A {gg[half_a].mean():+.5f}", flush=True)

            tuned, head = fit_through(net, data, train_idx, board, device, args.epochs, args.trunk_batch, args.lr,
                                      args.trunk_lr, args.seed, args.hidden, args.decay, through_epoch)
            he_state, he_cand = extract(tuned, data, held_idx, board, device, args.chunk)
            n_fit = min(held_idx.shape[0], train_idx.shape[0])
            tr_state, tr_cand = extract(tuned, data, train_idx[:n_fit], board, device, args.chunk)
            if key is not None:
                key_state, key_cand = extract(tuned, data, key["idx"], board, device, args.chunk, cands)
        def each_epoch(h, count=[0]):
            count[0] += 1
            pr = predict(h, he_state, he_cand)
            ex = 1 - float((((pr - he_gap) ** 2) * he_ok).sum() / ((he_gap ** 2) * he_ok).sum())
            pk = picks(pr, he_ok, 0.01)
            g = torch.where(pk > 0, he_gap.gather(1, (pk - 1).clamp(min=0)[:, None])[:, 0], 0.0).cpu().numpy()
            print(f"  {name} epoch {count[0]}: held-out explained {ex:+.4f}; gain over 0.010 on half A {g[half_a].mean():+.5f}", flush=True)

        if name != "trunk":
            head = fit(tr_state, tr_cand, tr_gap, tr_ok, net.width, name == "tokens", args.epochs, args.batch, args.lr,
                       args.seed, args.hidden, args.decay, each_epoch)
            if name == "tokens" and args.save_head:
                save_head(args.save_head, head, {"data": args.data, "ckpt": args.ckpt, "seed": args.seed,
                                                 "fit": int(train_idx.shape[0])})
        pred = predict(head, he_state, he_cand)
        zero = float(((he_gap ** 2) * he_ok).sum() / he_ok.sum())
        mse = float((((pred - he_gap) ** 2) * he_ok).sum() / he_ok.sum())
        tr_pred = predict(head, tr_state[:he_state.shape[0]], tr_cand[:he_state.shape[0]])
        tr_n = tr_pred.shape[0]
        tr_mse = float((((tr_pred - tr_gap[:tr_n]) ** 2) * tr_ok[:tr_n]).sum() / tr_ok[:tr_n].sum())
        tr_zero = float(((tr_gap[:tr_n] ** 2) * tr_ok[:tr_n]).sum() / tr_ok[:tr_n].sum())
        r = {"held_out_explained": 1 - mse / zero, "fit_explained": 1 - tr_mse / tr_zero, "thresholds": {}}
        print(f"\n{name}: the gaps' variance explained, held out {r['held_out_explained']:+.4f}, on the games fitted "
              f"{r['fit_explained']:+.4f}", flush=True)
        for th in THRESHOLDS:
            pick = picks(pred, he_ok, th)
            gain = torch.where(pick > 0, he_gap.gather(1, (pick - 1).clamp(min=0)[:, None])[:, 0], 0.0)
            g = gain.cpu().numpy()
            row = {"overrules": float((pick > 0).float().mean()), "held_out_gain": by_game(g, he_game, rng),
                   "half_a": by_game(g[half_a], he_game[half_a], rng), "half_b": by_game(g[~half_a], he_game[~half_a], rng)}
            line = (f"  over {th:.3f}: overrules {row['overrules']:.3f}; held-out gain {row['held_out_gain'][0]:+.5f} "
                    f"[{row['held_out_gain'][1]:+.5f}, {row['held_out_gain'][2]:+.5f}] (half A {row['half_a'][0]:+.5f}, "
                    f"half B {row['half_b'][0]:+.5f} [{row['half_b'][1]:+.5f}, {row['half_b'][2]:+.5f}])")
            if key is not None:
                kp = picks(predict(head, key_state, key_cand), key_ok, th)
                kg = torch.where(kp > 0, key_gap.gather(1, (kp - 1).clamp(min=0)[:, None])[:, 0], 0.0)
                row["key_overrules"] = float((kp > 0).float().mean())
                row["key_gain"] = by_game(kg.cpu().numpy(), game[key["idx"]].numpy(), rng)
                line += (f"; on the key overrules {row['key_overrules']:.3f}, gain {row['key_gain'][0]:+.5f} "
                         f"[{row['key_gain'][1]:+.5f}, {row['key_gain'][2]:+.5f}]")
            r["thresholds"][str(th)] = row
            print(line, flush=True)
        out["heads"][name] = r
    out["wall_s"] = time.time() - started
    print(f"\n{out['wall_s']:.0f} s", flush=True)
    if args.out:
        with open(args.out, "w") as f:
            f.write(json.dumps(out, indent=1) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
