"""The PPO update (`selfplay/ppo.py`'s `update`) in JAX, data-parallel over every chip: the same
losses, clipping, coefficients, gradient clip and Adam as the PyTorch trainer, on samples whose
observations and legal choices are rebuilt from their kept states (`jaxengine/obs.py`).

**A minibatch is each chip's own samples.** The buffer, the carry and the outcome store stay on the
chip whose rows they hold, so a chip trains only its own samples and nothing but the gradient and a
few sums crosses between chips. Each epoch every chip shuffles its samples and splits them into the
same number of minibatches as PyTorch would make of all of them (`⌈n / --minibatch⌉`), so a
minibatch is a random share of every chip's samples: the same draw as PyTorch's, stratified by chip.
Its advantages are normalised over the whole minibatch, every chip's together. The parameters, the
optimiser's state and the moving averages are replicated; the gradient is summed over the chips.

**A chunk** (`--chunk`, split over the chips) is PyTorch's: the rows a forward and backward pass
takes at once, the gradient summed over a minibatch's chunks. As in PyTorch, the slot losses (`vo`,
`aux`) are normalised within a chunk and weighted by its share of the minibatch's rows, so a run reads
as a PyTorch run at the same `--chunk`. A minibatch is padded to whole chunks, the padding masked out,
so the update compiles for a few shapes only.

**Each minibatch also trains its share of the ready outcome entries** (`--vz`), the value alone, as
PyTorch's does. A loss or gradient that isn't finite leaves the weights as they were and stops every
later step of the update, and the caller raises `NonFinite` with where it happened.
"""

from typing import NamedTuple

import jax
import jax.numpy as jnp
import numpy as np
from jax.sharding import Mesh
from jax.sharding import PartitionSpec as P

from ..board import CARDS, MAX_SEATS, TERRITORIES
from ..jaxengine.actions import amount_group, legal_amount, legal_main
from ..jaxengine.engine import Rules
from ..jaxengine.obs import TurnLog, clock, observe, slots
from ..jaxengine.state import State, take
from ..selfplay.ppo import CARRIED, NonFinite
from .net import NEG, Forward
from .targets import by_slot
from .train import adamw

F32 = jnp.float32
# What a sample keeps of its decision: what its observation is rebuilt from and what it is trained on.
SAMPLE = tuple(CARRIED)
TERMS = ("pg", "v", "vo", "aux", "ent", "kl", "clip")


def state_of(fields: dict) -> tuple[State, TurnLog]:
    """The kept state and turn so far of the samples in `fields`; the random stream, the deck order
    and GD's bookkeeping are never read again."""
    n = fields["players"].shape[0]
    kept = {name: fields[name] for name in State._fields if name not in ("rng", "deck")}
    s = State(**kept, rng=jnp.zeros(n, jnp.uint32), deck=jnp.full((n, CARDS), -1, jnp.int32))
    return s, TurnLog(fields["attacks"], fields["captured"], fields["placed_on"], jnp.zeros(n, jnp.int32),
                      jnp.zeros((n, MAX_SEATS), bool))


def inputs(rules: Rules, fields: dict, reads_clock: bool):
    """`(state, legal [n, MAIN], node, slot, glob)` of the samples, the glob with the clock for a
    net that reads it."""
    s, log = state_of(fields)
    o = rules.options(s)
    node, slot, glob = observe(rules, s, o, log)
    if reads_clock:
        glob = jnp.concatenate([glob, clock(s.turn, fields["cap"])], 1)
    return s, legal_main(o), node, slot, glob


def evaluate(forward: Forward, rules: Rules, params: dict, fields: dict, reads_clock: bool):
    """`net.evaluate`: `(logp, entropy, value [n, 6], aux [n, 6], state)` of the samples' own
    decisions."""
    s, legal, node, slot, glob = inputs(rules, fields, reads_clock)
    x = forward.trunk(params, node, slot, glob)
    logits, value = forward.heads_main(params, x)
    aux = forward.lin(params, "aux", x[:, TERRITORIES:TERRITORIES + MAX_SEATS])[..., 0].astype(F32)
    main, amount = fields["main"].astype(jnp.int32), fields["amount"].astype(jnp.int32)
    lp = jax.nn.log_softmax(jnp.where(legal, logits, NEG), 1)
    entropy = -jnp.where(legal, jnp.exp(lp) * lp, 0.0).sum(1)
    amount_legal = legal_amount(amount_group(main))
    la = jax.nn.log_softmax(jnp.where(amount_legal, forward.amount_buckets(params, x, main), NEG), 1)
    entropy = entropy - jnp.where(amount_legal, jnp.exp(la) * la, 0.0).sum(1)
    return take(lp, main) + take(la, amount), entropy, value, aux, s


def slot0(forward: Forward, rules: Rules, params: dict, fields: dict, reads_clock: bool) -> jnp.ndarray:
    _, _, node, slot, glob = inputs(rules, fields, reads_clock)
    return forward.heads_main(params, forward.trunk(params, node, slot, glob))[1][:, 0]


class Coefs(NamedTuple):
    """The update's recipe (`ppo.py`'s arguments)."""
    clip: float
    vf: float
    vo: float
    aux: float
    ent: float
    vz: float
    grad_clip: float
    limit: int  # --carry-policy-age, 0: no limit
    aux_steps: int
    horizon: int
    reads_clock: bool


class Steps:
    """The jitted, sharded pieces of the update over a mesh of `devices`: `step`, one optimizer step
    of one minibatch, and `values`, slot 0's value at some of the outcome store's entries."""

    def __init__(self, rules: Rules, forward: Forward, devices: list, coefs: Coefs, chunk: int):
        self.devices = list(devices)
        assert chunk % len(self.devices) == 0, f"--chunk {chunk} doesn't split over {len(self.devices)} devices"
        self.chunk = chunk // len(self.devices)
        mesh = Mesh(np.array(self.devices), ("b",))
        rows, every = P(None, "b"), P()
        self.step = jax.jit(jax.shard_map(self._step(rules, forward, coefs), mesh=mesh,
                                          in_specs=(every,) * 6 + (rows, rows, rows, P("b"), P("b"), P("b"), P("b"), P("b"), P("b")),
                                          out_specs=every), donate_argnums=(0, 1, 2))
        c, reads_clock = self.chunk, coefs.reads_clock

        def values(params, fields, idx, ok):
            def body(_, x):
                part = {k: v[x] for k, v in fields.items()}
                return None, slot0(forward, rules, params, part, reads_clock)
            _, v = jax.lax.scan(body, None, idx.reshape(-1, c))
            return v.reshape(-1)

        self.values = jax.jit(jax.shard_map(values, mesh=mesh, in_specs=(every, P("b"), P("b"), P("b")),
                                            out_specs=P("b")))

    def _step(self, rules: Rules, forward: Forward, k: Coefs):
        c = self.chunk

        def step(params, opt, ema, stopped, lr, ema_rate, table, tg, ahead, store, target, mb, mb_ok, share, share_ok):
            """One minibatch on one chip's rows: `table` and `tg` (the targets and `age`) `[T + 6, b,
            ...]`, `ahead` (`share`, `game_id`) `[T, b, ...]`, the store's fields and targets `[C,
            ...]`, the minibatch's and the share's local sample indices with their masks."""
            Tc, b = table["value"].shape[:2]
            T = k.horizon

            def flat(d):
                return {name: x.reshape(Tc * b, *x.shape[2:]) for name, x in d.items()}
            tab, tgf = flat(table), flat(tg)
            n_mb = jax.lax.psum(mb_ok.sum(), "b").astype(F32)
            adv_mb = tgf["adv"][mb]
            mean = jax.lax.psum(jnp.where(mb_ok, adv_mb, 0.0).sum(), "b") / n_mb
            spread = jax.lax.psum(jnp.where(mb_ok, (adv_mb - mean) ** 2, 0.0).sum(), "b") / (n_mb - 1)
            std = jnp.sqrt(spread) + 1e-8

            def chunk_loss(p, idx, ok):
                rows = {name: x[idx] for name, x in tab.items()}
                logp, entropy, value, aux, s = evaluate(forward, rules, p, rows, k.reads_clock)
                seat_of_slot, _ = slots(s)
                present = seat_of_slot >= 0
                t, j = idx // b, idx % b
                adv = (tgf["adv"][idx] - mean) / std
                mc = by_slot(tgf["mc"][idx], seat_of_slot)
                mc_ok = (tgf["mc_ok"][idx] & ok)[:, None] & present
                mc_ok = mc_ok.at[:, 0].set(False)
                # A held decision's step is past the buffer (`t` ≥ T), so it has no look-ahead.
                ahead_t = jnp.minimum(t + k.aux_steps, T - 1)
                aux_ok = ((t + k.aux_steps) < T) & (ahead["game_id"][ahead_t, j] == ahead["game_id"][jnp.minimum(t, T - 1), j])
                aux_target = by_slot(ahead["share"][ahead_t, j], seat_of_slot)
                aux_mask = (aux_ok & ok)[:, None] & present
                logp_then = rows["logp"]
                ratio = jnp.exp(logp - logp_then)
                pg_rows = -jnp.minimum(ratio * adv, jnp.clip(ratio, 1 - k.clip, 1 + k.clip) * adv)
                if k.limit:
                    pg_rows = jnp.where(tgf["age"][idx] <= k.limit, pg_rows, 0.0)
                n_chunk = jax.lax.psum(ok.sum(), "b").astype(F32)
                n_mc = jnp.maximum(jax.lax.psum(mc_ok.sum(), "b"), 1).astype(F32)
                n_aux = jnp.maximum(jax.lax.psum(aux_mask.sum(), "b"), 1).astype(F32)
                weight = n_chunk / n_mb
                terms = jnp.stack([
                    jnp.where(ok, pg_rows, 0.0).sum() / n_mb,
                    jnp.where(ok, (value[:, 0] - tgf["ret"][idx]) ** 2, 0.0).sum() / n_mb,
                    (((value - mc) ** 2) * mc_ok).sum() / n_mc * weight,
                    (((aux - aux_target) ** 2) * aux_mask).sum() / n_aux * weight,
                    jnp.where(ok, entropy, 0.0).sum() / n_mb,
                    jnp.where(ok, logp_then - logp, 0.0).sum() / n_mb,
                    jnp.where(ok & (jnp.abs(ratio - 1) > k.clip), 1.0, 0.0).sum() / n_mb,
                ])
                loss = terms[0] + k.vf * terms[1] + k.vo * terms[2] + k.aux * terms[3] - k.ent * terms[4]
                return loss, terms

            n_share = jax.lax.psum(share_ok.sum(), "b").astype(F32)

            def share_loss(p, idx, ok):
                part = {name: x[idx] for name, x in store.items()}
                err = jnp.where(ok, (slot0(forward, rules, p, part, k.reads_clock) - target[idx]) ** 2, 0.0).sum()
                err = err / jnp.maximum(n_share, 1)
                return k.vz * err, err

            # The gradient of the replicated parameters comes back summed over the chips: shard_map
            # transposes their implicit broadcast to each chip into a sum.
            def accumulate(fn):
                def body(acc, x):
                    grads, sums = acc
                    (_, aux), g = jax.value_and_grad(fn, has_aux=True)(params, *x)
                    return (jax.tree.map(jnp.add, grads, g), sums + aux), None
                return body

            def local_zeros(shape):
                return jax.lax.pcast(jnp.zeros(shape, F32), ("b",), to="varying")
            zeros = jax.tree.map(jnp.zeros_like, params)
            (grads, sums), _ = jax.lax.scan(accumulate(chunk_loss), (zeros, local_zeros(len(TERMS))),
                                            (mb.reshape(-1, c), mb_ok.reshape(-1, c)))
            (grads, vz), _ = jax.lax.scan(accumulate(share_loss), (grads, local_zeros(())),
                                          (share.reshape(-1, c), share_ok.reshape(-1, c)))
            sums = jax.lax.psum(sums, "b")
            vz = jax.lax.psum(vz, "b")
            new, new_opt, norm = adamw(params, opt, grads, lr, 0.0, k.grad_clip, eps=1e-5)
            finite = jnp.concatenate([jnp.isfinite(sums), jnp.isfinite(vz)[None], jnp.isfinite(norm)[None]])
            go = finite.all() & ~stopped

            def keep(a, b_):
                return jax.tree.map(lambda x, y: jnp.where(go, x, y), a, b_)
            params_out = keep(new, params)
            ema_out = {h: keep(jax.tree.map(lambda avg, w: avg + (w - avg) * ema_rate[h], avg_h, new), avg_h)
                       for h, avg_h in ema.items()}
            return (params_out, keep(new_opt, opt), ema_out, stopped | ~finite.all(),
                    {"terms": sums, "vz": vz, "has_share": n_share > 0, "finite": finite, "norm": norm})

        return step


def split(order: list[np.ndarray], parts: int, chunk: int, least: int = 0) -> list[tuple[np.ndarray, np.ndarray]]:
    """Each chip's samples in `order` (its local indices, shuffled) split into `parts` nearly equal
    minibatches, as `ppo.minibatches` splits PyTorch's; each minibatch `(indices, ok)` over every
    chip, `[chips × rows]`, every chip's part padded to the same whole number of chunks, and to at
    least `least` rows."""
    pieces = [np.array_split(o, parts) for o in order]
    rows = max(chunk, least, -(-max(len(p) for chip in pieces for p in chip) // chunk) * chunk)
    out = []
    for i in range(parts):
        idx = np.zeros((len(order), rows), np.int32)
        ok = np.zeros((len(order), rows), bool)
        for d, chip in enumerate(pieces):
            part = chip[i]
            idx[d, :len(part)] = part
            ok[d, :len(part)] = True
        out.append((idx.reshape(-1), ok.reshape(-1)))
    return out


def local_order(mask: np.ndarray, chips: int, rng: np.random.Generator | None) -> list[np.ndarray]:
    """Each chip's flat local indices where `mask` holds (`[N, B]` with the rows split over the
    chips along its second axis, or `[C]` split along its first), shuffled by `rng` when given."""
    if mask.ndim == 1:
        parts = [np.flatnonzero(m) for m in np.split(mask, chips)]
    else:
        parts = [np.flatnonzero(m) for m in np.split(mask, chips, axis=1)]
    return [p[rng.permutation(len(p))] if rng is not None else p for p in parts]


def update(steps: Steps, state: dict, data: dict, train: np.ndarray, ready: np.ndarray, epochs: int, minibatch: int,
           lr: float, rng: np.random.Generator, orders: list | None = None) -> dict:
    """`ppo.update`: `epochs` passes over the samples `train` marks (`[T + 6, B]`), each in `⌈n /
    minibatch⌉` minibatches, each with its share of the outcome entries `ready` marks (`[C]`).
    `state` holds `params`, `opt` and `ema` and is updated in place; `data` the tables `step` reads.
    `orders` replaces the shuffles: per epoch, `(each chip's samples, each chip's entries)` in order.
    Returns the losses as `ppo.update` logs them; raises `NonFinite` where one wasn't finite."""
    chips = len(steps.devices)
    n = int(train.sum())
    assert n != 1, "one sample has no advantage spread to normalise by"
    parts = max(1, -(-n // minibatch)) if n else 0
    stats, where = [], []
    stopped = jnp.zeros((), bool)
    # Each optimizer step moves an average toward the weights by 1 / (h × the iteration's steps).
    rates = {h: jnp.float32(1 / (int(h) * epochs * parts)) for h in state["ema"]} if parts else {}
    lr = jnp.float32(lr)
    for epoch in range(epochs if n else 0):
        samples, entries = orders[epoch] if orders is not None else (local_order(train, chips, rng),
                                                                     local_order(ready, chips, rng))
        shares = split(entries, parts, steps.chunk)
        # A chip's part of a minibatch is at most about `minibatch / chips` rows, so padded to that the
        # step compiles once, and only a part past it adds a shape.
        least = -(-min(n, minibatch) // (chips * steps.chunk)) * steps.chunk
        for i, (idx, ok) in enumerate(split(samples, parts, steps.chunk, least)):
            sh, sh_ok = shares[i]
            state["params"], state["opt"], state["ema"], stopped, out = steps.step(
                state["params"], state["opt"], state["ema"], stopped, lr, rates, data["table"],
                data["targets"], data["ahead"], data["store"], data["target"], idx, ok, sh, sh_ok)
            stats.append(out)
            where.append({"epoch": epoch, "minibatch": i, "minibatch_size": int(ok.sum())})
    stats = jax.device_get(stats)
    names = list(TERMS) + ["vz", "gradient"]
    for s, at in zip(stats, where):
        if not s["finite"].all():
            raise NonFinite({"term": [names[i] for i, f in enumerate(s["finite"]) if not f], **at,
                             "grad_norm": float(s["norm"])}, {})
    count = len(stats)
    out = {name: float(sum(s["terms"][i] for s in stats)) / max(count, 1) for i, name in enumerate(TERMS)}
    out["samples"] = n
    shared = [float(s["vz"]) for s in stats if s["has_share"]]
    if shared:
        out["vz"] = sum(shared) / len(shared)
    return out
