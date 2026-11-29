"""The rollout search on the JAX engine (`riskgpu/jaxengine/search.py`): its integer work (the copies'
streams, the deal of the hidden cards) is PyTorch's bit for bit, its evidence and candidates are
PyTorch's; a copy is the game it claims to be, move for move; no copy holds what its searching seat
can't see; and a game's play doesn't depend on the pool it waits in."""

import numpy as np
import pytest
import torch

jax = pytest.importorskip("jax")
import jax.numpy as jnp  # noqa: E402

from riskgpu.board import CARDS, MAX_SEATS, Board  # noqa: E402
from riskgpu.data import best_tables_prefix, load_best  # noqa: E402
from riskgpu.runner import TurnLog as TorchLog  # noqa: E402
from riskgpu.selfplay import search as torch_search  # noqa: E402
from riskgpu.selfplay.parity import random_net  # noqa: E402
from riskgpu.selfplay.search import SearchConfig, Searcher, game_base, seating  # noqa: E402
from riskgpu.state import LAYOUT  # noqa: E402
from riskgpu.state import new_games as torch_new_games  # noqa: E402
from riskgpu.tpu.convert import from_torch as params_of  # noqa: E402
from riskgpu.jaxengine import blitz  # noqa: E402
from riskgpu.jaxengine import search  # noqa: E402
from riskgpu.jaxengine.actions import decode  # noqa: E402
from riskgpu.jaxengine.loop import Loop, Uniform  # noqa: E402
from riskgpu.jaxengine.state import from_torch, to_torch  # noqa: E402

KINDS = ("reinforce", "attack", "occupy", "fortify")


@pytest.fixture(scope="module")
def board():
    return Board.load("cpu")


@pytest.fixture(scope="module")
def tables():
    return blitz.Tables.of(blitz.cached_thresholds(best_tables_prefix()))


@pytest.fixture(scope="module")
def net(board):
    return random_net(32, 1, 4, 2, board, seed=3)


@pytest.fixture(scope="module")
def params(net):
    return {k: jnp.asarray(v) for k, v in params_of(net.state_dict()).items()}


def u32(values) -> np.ndarray:
    return np.asarray(values, np.uint64).astype(np.uint32)


def dealt_hands(board, seeds, players):
    """Fresh deals in which every seat holds cards from the top of the deck."""
    s = torch_new_games(seeds, players, board, "cpu")
    for g in range(len(seeds)):
        top = 0
        for seat, n in enumerate([3, 2, 4, 1, 0, 5][: int(s.players[g])]):
            s.hand[g, seat, :n] = s.deck[g, top:top + n]
            s.hand_len[g, seat] = n
            top += n
        rest = s.deck[g, top:].clone()
        s.deck[g] = -1
        s.deck[g, : CARDS - top] = rest
        s.deck_len[g] = CARDS - top
    return s


def torch_log(log) -> TorchLog:
    n = log.attacks.shape[0]
    return TorchLog(torch.from_numpy(np.array(log.attacks)), torch.from_numpy(np.array(log.captured)),
                    torch.from_numpy(np.array(log.placed_on)), torch.zeros(n, dtype=torch.int32),
                    torch.zeros(n, MAX_SEATS, dtype=torch.bool))


def test_the_copies_streams_and_their_deal_are_pytorchs(board):
    rng = np.random.default_rng(0)
    n = 4096
    base, decision, cand, copy = (rng.integers(0, 2**32, n) for _ in range(4))
    decision, cand, copy = decision % 5000, cand % 8, copy % 64
    ours = search.copy_streams(jnp.asarray(u32(base)), jnp.asarray(decision), jnp.asarray(cand), jnp.asarray(copy))
    theirs = torch_search.copy_streams(*(torch.from_numpy(x.astype(np.int64)) for x in (base, decision, cand, copy)))
    np.testing.assert_array_equal(np.asarray(ours).astype(np.int64), theirs.numpy())

    seeds = [f"deal-{i}" for i in range(24)]
    s = dealt_hands(board, seeds, [3, 4, 5, 6] * 6)
    seat = torch.tensor([i % int(s.players[i]) for i in range(24)])
    stream = torch.from_numpy(rng.integers(0, 2**32, 24))
    mine = search.resample_hidden(from_torch(s), jnp.asarray(seat.numpy(), jnp.int32), jnp.asarray(u32(stream.numpy())))
    theirs = s.clone()
    torch_search.resample_hidden(theirs, seat, stream)
    for name in ("hand", "deck", "hand_len", "deck_len"):
        np.testing.assert_array_equal(np.asarray(getattr(mine, name)), getattr(theirs, name).numpy(), err_msg=name)
    assert not np.array_equal(np.asarray(mine.deck), s.deck.numpy())


def test_the_evidence_of_the_copies_is_pytorchs():
    rng = np.random.default_rng(1)
    e, k, w = 512, 3, 24
    # Values in eighths, so every sum is exact and both sides round alike.
    vals = rng.integers(-8, 9, (e, k, w)) / 8
    vals[:40] = vals[:40, :1]  # copies with no spread
    count = rng.choice([1, 2, 6, 12, 24], e)
    ok = rng.random((e, k)) < 0.8
    ok[:, 0] = True
    same = rng.random((e, k)) < 0.15
    same[:, 0] = True
    mine = search.paired_gaps(jnp.asarray(vals, jnp.float32), jnp.asarray(count))
    theirs = torch_search.paired_gaps(torch.tensor(vals, dtype=torch.float32), torch.from_numpy(count))
    for a, b in zip(mine, theirs):
        np.testing.assert_allclose(np.asarray(a), b.numpy(), rtol=1e-6)
    np.testing.assert_allclose(np.asarray(search.z_scores(*mine)), torch_search.z_scores(*theirs).numpy(), rtol=1e-6)
    for z_stop in (1.0, 2.0):
        ours = search.undecided(jnp.asarray(vals, jnp.float32), jnp.asarray(count), jnp.asarray(ok), jnp.asarray(same),
                                z_stop)
        theirs = torch_search.undecided(torch.tensor(vals, dtype=torch.float32), torch.from_numpy(count),
                                        torch.from_numpy(ok), torch.from_numpy(same), z_stop)
        np.testing.assert_array_equal(np.asarray(ours), theirs.numpy())
        assert 0 < int(theirs.sum()) < e


def view_of(srch: search.Search, params, s, log):
    """`(options, legal, trunk, masked logits, first choice's move)` as the searcher's tick sees them."""
    @jax.jit
    def look(s, log):
        o, legal, x, z, _ = srch.heads(params, srch.clock, s, log)
        main0, a0, _, _ = srch.choice(params, x, z)
        return o, legal, x, z, decode(srch.rules, main0, a0, s, o)
    return look(s, log)


def test_the_candidates_are_pytorchs(board, tables, net, params):
    """On positions of random-legal games, every kind of decision among them."""
    games = 48
    loop = Loop(board, tables, [Uniform()], jnp.float32)
    g = loop.start([f"cand-{i}" for i in range(games)], np.array([3, 4, 5, 6] * 12), np.zeros((games, MAX_SEATS)), 600, 2)
    _, _, rec = loop.run([None], g, tables, 120, True)
    picks = [(t, b) for t in range(0, 120, 7) for b in range(games)]
    t_idx, b_idx = np.array([p[0] for p in picks]), np.array([p[1] for p in picks])
    s = jax.tree.map(lambda a: a[t_idx, b_idx], rec.s)
    log = jax.tree.map(lambda a: a[t_idx, b_idx], rec.log)
    live = np.asarray(s.phase) != 3
    s, log = jax.tree.map(lambda a: a[live], s), jax.tree.map(lambda a: a[live], log)

    cfg = SearchConfig(k=3, r=2, kinds=KINDS)
    srch = search.Search(board, tables, cfg, params, dtype=jnp.float32)
    o, legal, x, z, first = view_of(srch, params, s, log)
    cand, ok, grid = jax.jit(srch.candidates)(params, x, z, s, o, first)

    ts, tlog = to_torch(s), torch_log(log)
    with torch.inference_mode():
        searcher = Searcher(net, board, load_best("cpu"), cfg, "cpu")
        to = torch_search.options(ts, board)
        tx, tlogits, _, tlegal = searcher.heads(ts, to, tlog)
        tfirst = searcher.policy(tx, tlogits, tlegal, ts, to, None)
        tcand, tok, tgrid = searcher.candidates(ts, to, tx, torch_search.masked(tlogits, tlegal), tfirst)
    np.testing.assert_array_equal(np.asarray(first), tfirst.numpy())
    ok = np.asarray(ok)
    np.testing.assert_array_equal(ok, tok.numpy())
    np.testing.assert_array_equal(np.asarray(cand)[ok], tcand.numpy()[ok])
    for mine, name in zip(grid, ("main", "amount", "p_main", "p_amount")):
        np.testing.assert_allclose(np.asarray(mine)[ok], tgrid[name].numpy()[ok], rtol=1e-4, atol=1e-6, err_msg=name)
    kinds = np.asarray(o.kind)
    assert {0, 1, 2, 3} <= set(kinds[ok[:, 1:].any(1)].tolist()), "a kind with no searchable rival"
    assert ok.sum() > 2 * len(ok)


def launched(srch: search.Search, s, cand):
    """The copies of every game of `s`, its candidates `cand [B, K, 5]` all live, as the pool holds
    them: `(real, pool)`."""
    b = cand.shape[0]
    seeds = [f"launch-{i}" for i in range(b)]
    carry = srch.start(seeds, np.asarray(s.players), np.ones((b, MAX_SEATS), bool), np.arange(b))
    real = carry.real._replace(s=s, status=jnp.full(b, search.LAUNCH, jnp.int32), cand=cand,
                               cand_ok=jnp.ones(cand.shape[:2], bool))
    real, pool, _, _ = jax.jit(srch.launch)(real, carry.pool)
    assert bool((real.status == search.RUN).all())
    return seeds, real, pool


def test_a_copy_is_the_game_it_claims_move_for_move(board, tables, net, params):
    """With the real hidden cards and each copy's own stream, a copy of a fresh 5-player deal played
    to its own leaf by the network's first choices is the PyTorch copy, state for state, and its
    value is the PyTorch copy's."""
    cfg = SearchConfig(k=2, r=2, leaf="own", kinds=KINDS, hidden="real", cap=600)
    srch = search.Search(board, tables, cfg, params, dtype=jnp.float32)
    b = 4
    seeds = [f"launch-{i}" for i in range(b)]
    s = srch.loop.deal(jnp.asarray(np.array([torch_search.xmur3(x) for x in seeds], np.uint32)), jnp.full(b, 5, jnp.int32))
    log = search.TurnLog.empty(b)
    o, _, x, z, first = view_of(srch, params, s, log)
    cand, _, _ = jax.jit(srch.candidates)(params, x, z, s, o, first)
    _, real, pool = launched(srch, s, cand)

    tick = jax.jit(lambda pool: srch.copies_tick(params, tables, pool, greedy=True))
    with torch.inference_mode():
        searcher = Searcher(net, board, load_best("cpu"), cfg, "cpu")
        ts = to_torch(s)
        k, r = cfg.k, cfg.r
        seat = ts.active.to(torch.int64)
        base = torch.tensor([game_base(x) for x in seeds])
        cs = torch_search.copy_states(ts, seat, base, torch.zeros(b, dtype=torch.int64), k, r, "real", True)
        n = cs.batch
        game = torch.arange(b).repeat_interleave(k * r)
        clog = TorchLog.empty(n, "cpu")
        places, in_game = torch.ones(n, MAX_SEATS, dtype=torch.int64), cs.players.to(torch.int64).clone()
        cseat, turn0 = seat[game], cs.turn.to(torch.int64).clone()
        searcher.advance(cs, clog, places, in_game, torch.from_numpy(np.array(cand)).reshape(b, k, 5)
                         .repeat_interleave(r, 1).reshape(-1, 5).to(torch.int64), torch.ones(n, dtype=torch.bool))
        pool, finished, result, _ = tick(pool)
        open_ = torch.ones(n, dtype=torch.bool)
        out = torch.zeros(n)
        steps = 0
        while bool(open_.any()):
            for name in LAYOUT:
                np.testing.assert_array_equal(np.asarray(getattr(pool.s, name)).astype(np.int64),
                                              getattr(cs, name).numpy().astype(np.int64), err_msg=f"{name} at {steps}")
            rows = torch.arange(n)
            won = cs.phase == 3
            final = open_ & (won | cs.eliminated[rows, cseat] | (cs.turn.to(torch.int64) > cfg.cap))
            out[final] = torch_search.scores(cs.players, places, cs.eliminated, won, in_game)[rows, cseat][final]
            leaf = open_ & ~final & (cs.active.to(torch.int64) == cseat) & (cs.turn.to(torch.int64) > turn0)
            if bool(leaf.any()):
                at = leaf.nonzero()[:, 0]
                out[at] = searcher.leaf_values(cs.select(at), clog.select(at), cseat[at])
            open_ = open_ & ~final & ~leaf
            pool, finished, result, _ = tick(pool)
            done_now = np.asarray(finished)
            np.testing.assert_array_equal(done_now, (final | leaf).numpy(), err_msg=f"finished at {steps}")
            np.testing.assert_allclose(np.asarray(result)[done_now], out.numpy()[done_now], rtol=1e-5, atol=1e-5)
            if bool(open_.any()):
                at = open_.nonzero()[:, 0]
                sub, so = cs.select(at), torch_search.options(cs.select(at), board)
                xx, lg, _, lgl = searcher.heads(sub, so, clog.select(at))
                moves = torch.zeros(n, 5, dtype=torch.int64)
                moves[at] = searcher.policy(xx, lg, lgl, sub, so, None)
                searcher.advance(cs, clog, places, in_game, moves, open_)
            steps += 1
    assert steps > 40 and not bool(np.asarray(pool.active).any())


def test_no_copy_holds_what_its_searching_seat_cant_see(board, tables, params):
    """Two games alike in all their searching seat can see, the other hands, the deck's order and the
    stream (the real future dice) apart: every copy of the one is the copy of the other."""
    cfg = SearchConfig(k=2, r=3, kinds=KINDS)
    srch = search.Search(board, tables, cfg, params, dtype=jnp.float32)
    seeds = [f"hide-{i}" for i in range(6)]
    a = dealt_hands(board, seeds, [5] * 6)
    b = a.clone()
    for g in range(6):
        me = int(a.active[g])
        hidden = [int(c) for seat in range(5) if seat != me for c in a.hand[g, seat, : int(a.hand_len[g, seat])]]
        hidden += a.deck[g, : int(a.deck_len[g])].tolist()
        shuffled = torch.tensor(hidden)[torch.randperm(len(hidden), generator=torch.Generator().manual_seed(g))]
        at = 0
        for seat in range(5):
            if seat != me:
                n = int(a.hand_len[g, seat])
                b.hand[g, seat, :n] = shuffled[at:at + n]
                at += n
        b.deck[g, : int(a.deck_len[g])] = shuffled[at:]
        b.rng[g] = (int(a.rng[g]) * 7 + 13) % 2**32
    assert not torch.equal(a.deck, b.deck) and not torch.equal(a.hand, b.hand)
    cand = jnp.zeros((6, 2, 5), jnp.int32)
    pools = [launched(srch, from_torch(x), cand)[2] for x in (a, b)]
    for name in LAYOUT:
        np.testing.assert_array_equal(np.asarray(getattr(pools[0].s, name)), np.asarray(getattr(pools[1].s, name)), name)
    np.testing.assert_array_equal(np.asarray(pools[0].key), np.asarray(pools[1].key))
    assert bool(np.asarray(pools[0].active).sum() == 6 * 2 * 3)


def play(srch: search.Search, seeds, searcher):
    carry = srch.start(seeds, 5, searcher, np.arange(len(seeds)))
    carry, totals = srch.play(carry, chunk=32)
    return carry, totals


def test_a_games_play_is_the_same_whatever_pool_it_waits_in(board, tables, params):
    """A pool too small for every waiting search makes games wait longer for their copies, and
    changes nothing else: every game, every search's values and every tally of what was played."""
    seeds, searcher, _ = seating(["one-in", "one-out"], 2, 5)
    cfg = SearchConfig(k=2, r=2, leaf="own", kinds=("reinforce", "attack"), skip_mass=2.0, cap=6, r_max=6, z_stop=2.0)
    runs = []
    for pool in (None, 8):
        srch = search.Search(board, tables, cfg, params, raw_greedy=False, dtype=jnp.float32, pool=pool)
        runs.append(play(srch, seeds, searcher.numpy()))
    (wide, t_wide), (narrow, t_narrow) = runs
    for a, b in zip(jax.tree.leaves(wide.real), jax.tree.leaves(narrow.real)):
        np.testing.assert_array_equal(np.asarray(a), np.asarray(b))
    for name in ("searched", "overruled", "skipped", "rollouts", "work"):
        assert t_wide[name] == t_narrow[name], name
    assert t_narrow["waits"] > 0 == t_wide["waits"]
    assert sum(t_wide["searched"].values()) > 20 and t_wide["rollouts"] > sum(t_wide["searched"].values()) * 2 * 2
    assert sum(t_wide["overruled"].values()) > 0


def test_one_candidate_plays_exactly_as_the_raw_networks_first_choice(board, tables, params):
    """The copies leave the real games untouched: searching one candidate plays the games the
    first choice plays."""
    seeds, searcher, _ = seating(["one-in"], 3, 5)
    one = SearchConfig(k=1, r=1, leaf="own", kinds=KINDS, skip_mass=2.0, cap=7)
    control = SearchConfig(k=1, r=1, leaf="own", kinds=KINDS, skip_mass=0.0, cap=7)
    searched, t_searched = play(search.Search(board, tables, one, params, raw_greedy=False, dtype=jnp.float32), seeds,
                                searcher.numpy())
    raw, t_raw = play(search.Search(board, tables, control, params, raw_greedy=False, dtype=jnp.float32), seeds,
                      searcher.numpy())
    assert sum(t_searched["searched"].values()) > 20 and t_searched["work"]["rollout"] > 0
    assert sum(t_raw["searched"].values()) == 0
    for a, b in zip(jax.tree.leaves(searched.real.s), jax.tree.leaves(raw.real.s)):
        np.testing.assert_array_equal(np.asarray(a), np.asarray(b))


def test_a_jax_recording_is_read_as_a_pytorch_one(board, tables, net, tmp_path):
    """Its shards hold `record.py`'s fields in its types; `distil.py` and `tpu/prepare.py` read it;
    every sample's state rebuilds to the decision the search saw (the network's first choice there is
    the first candidate), and its target decodes to the move it played."""
    from riskgpu.jaxengine import record as jax_record
    from riskgpu.selfplay import distil
    from riskgpu.selfplay import record as torch_record
    from riskgpu.selfplay.actions import decode as torch_decode
    from riskgpu.tpu.prepare import Source

    ckpt = str(tmp_path / "net.pt")
    torch.save({"net": net.state_dict(), "config": net.config()}, ckpt)
    common = ["--ckpt", ckpt, "--games", "5", "--shard-games", "4", "--players", "3", "--k", "2", "--r", "2", "--leaf",
              "turn", "--cap", "4", "--skip-mass", "0.6", "--skipped"]
    mine = str(tmp_path / "jax")
    args = jax_record.parser().parse_args([*common, "--dir", mine, "--f32"])
    args.players = [3]
    out = jax_record.record(args, board, tables)
    theirs = str(tmp_path / "torch")
    targs = torch_record.parser().parse_args([*common, "--dir", theirs, "--device", "cpu", "--no-bf16"])
    cfg = torch_record.search_config(targs, bf16=False)
    with torch.inference_mode():
        torch_record.record(targs, net, board, load_best("cpu"), cfg, "cpu")
    a = torch.load(torch_record.shard_path(mine, 0), weights_only=False)
    b = torch.load(torch_record.shard_path(theirs, 0), weights_only=False)
    assert a.keys() == b.keys() and a["games"].keys() == b["games"].keys() and b["meta"].keys() <= a["meta"].keys()
    for name in a:
        if name not in ("games", "meta"):
            assert (a[name].dtype, a[name].shape[1:]) == (b[name].dtype, b[name].shape[1:]), name
    for name, v in a["games"].items():
        if torch.is_tensor(v):
            assert (v.dtype, v.shape) == (b["games"][name].dtype, b["games"][name].shape), name

    data = distil.Recording(mine)
    assert out["games"] == 5 and out["shards"] == 2 and data.n == out["samples"]
    source = data.x["source"]
    assert int((source == torch_record.SEARCHED).sum()) == out["searched"] > 0
    assert {int(v) for v in source.unique()} == {torch_record.SEARCHED, torch_record.CONFIDENT,
                                                 torch_record.UNSEARCHED_KIND}
    assert int(data.x["overruled"].sum()) == out["overruled"] > 0
    rebuilt = data.inputs(torch.arange(data.n), board, "cpu", net.clock)
    assert torch.equal(torch_decode(rebuilt["main"], rebuilt["amount"], rebuilt["s"], rebuilt["o"], board),
                       data.x["move"].to(torch.int64))
    with torch.inference_mode():
        x = net.trunk(rebuilt["node"], rebuilt["slot"], rebuilt["glob"])
        logits, _, _ = net.heads_main(x)
        main0 = torch_search.masked(logits, rebuilt["legal"]).argmax(1)
        za, _, _ = torch_search.amount_choice(net, x, main0)
    assert torch.equal(main0, data.x["cand_main"][:, 0].to(torch.int64))
    assert torch.equal(za.argmax(1), data.x["cand_amount"][:, 0].to(torch.int64))
    searched = source == torch_record.SEARCHED
    assert bool((data.x["count"][searched][data.x["cand_ok"][searched]] == 2).all())
    prepared = Source("distil", mine, None, 1.0, False).chunk(0, data.n, board)
    assert len(prepared["main"]) == data.n


def test_a_reading_resumed_from_its_saved_place_ends_as_an_unbroken_one(board, tables, params, tmp_path):
    seeds, searcher, _ = seating(["one-in"], 2, 5)
    cfg = SearchConfig(k=2, r=2, leaf="own", kinds=("reinforce", "attack"), skip_mass=2.0, cap=5)
    srch = search.Search(board, tables, cfg, params, raw_greedy=False, dtype=jnp.float32)
    unbroken, whole = play(srch, seeds, searcher.numpy())
    saver = search.SaveFile(str(tmp_path / "place.npz"), 0, {"asked": 1})

    class Stopped(Exception):
        pass

    def stop(carry, totals, recs):
        if totals["ticks"] >= 64:
            saver.save(carry, totals)
            raise Stopped
    carry = srch.start(seeds, 5, searcher.numpy(), np.arange(len(seeds)))
    with pytest.raises(Stopped):
        srch.play(carry, 32, on_chunk=stop)
    meta, carry = search.SaveFile(saver.path, 0, {"asked": 1}).load(carry, srch.loop.rows)
    resumed, totals = srch.play(carry, 32, totals=meta["totals"])
    assert sum(whole["searched"].values()) > 0 and whole["ticks"] > 64
    for a, b in zip(jax.tree.leaves(unbroken), jax.tree.leaves(resumed)):
        np.testing.assert_array_equal(np.asarray(a), np.asarray(b))
    for name in ("searched", "overruled", "skipped", "rollouts", "work", "ticks", "busy"):
        assert whole[name] == totals[name], name
    with pytest.raises(AssertionError, match="asked otherwise"):
        search.SaveFile(saver.path, 0, {"asked": 2}).load(carry, srch.loop.rows)
