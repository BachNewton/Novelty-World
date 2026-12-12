# Kaggle's week: t4c's exploiters, the hard target read again, and the TPU's hours

Runs in flight and the plan behind them, with every prediction written before its reading: three questions that need a GPU or a TPU and no new code, pushed to Kaggle from the checkout at `f100985b` (the worktree `.claude/worktrees/risk-remote`, branch `claude/kaggle-bulk-tool`; every command below runs from its `src/projects/risk/gpu/`). Nothing here is read yet. A session's row leaves the table when it is fetched, and its reading goes to `learned-bot.md` with the prediction it answers.

## What runs where, and why

Three facts about the tools set the split.

- **A Kaggle GPU session trains runs or reads checkpoints, never both** (`kaggle/launch.py`), and a reading names checkpoints that exist when it is pushed. So an exploiter is trained in one session and read in a later one, on any plan.
- **Only the PyTorch tools seat every bot at its most likely move.** `pairs.py --anchor-argmax` is the table two seated bots make. The JAX pair reading's anchor always samples (`jaxengine/play.py`, `pair_reading`), and so does the JAX trainer's panel, so the TPU can't take these readings.
- **The TPU is the faster trainer by far.** Session for session it does about 24 times a T4 pair's network work (`tpu.md`, the probe), and its PPO ran 200 iterations of the 256x6 recipe in about an hour and a half (`tpu.md`, "t4-tpu"; `runs/tpu/t4-tpu-s2/log.jsonl`: a rollout 17 s, an update 6 s). A T4 took about 200 s an iteration of the 128x4 exploiter (`runs/selfplay/xd0/out.txt`: a rollout at 10,980 steps a second, an update of 105 s), so 75 iterations were a session.

So the one GPU session reads, the TPU trains, and each exploiter's reading at its most likely move is a second GPU session once the TPU's is home (its command is under question 1).

## In flight

| Session | Where | Holds | Ends | Fetch |
|---|---|---|---|---|
| `hd16-hd3-hd4-hd6` (kernel `risk-train-hd16-hd3-hd4-hd6`) | Kaggle, two T4s, full precision | four `pairs` readings of the hard-target net against t4c, every seat at its most likely move: `hd16`, `hd3`, `hd4`, `hd6` | Pushed 12 December 2026, 10:01 UTC. A T4 session starts within minutes to two hours and this one should run about 3.5 hours, so about 14:00 to 16:00 UTC the same day; it is cut 7.5 hours after its start at the latest | `python -m riskgpu.kaggle.launch fetch hd16` (one fetch brings all four) |
| `xt` (kernel `risk-tpu-ppo-xt`) | Kaggle, TPU v5e-8, bf16 | four PPO runs in turn: `xt-s2`, `xt-s3`, `xd-s2`, `t4c-s3` | Pushed 12 December 2026, 10:02 UTC. The TPU's queue has taken 17 to 22 hours (`tpu.md`), so it should start between 03:00 and 08:00 UTC on 13 December and end about 5 hours later, 8.5 at the latest | `python -m riskgpu.tpu.launch fetch xt-s2`, and the same for `xt-s3`, `xd-s2` and `t4c-s3` (each run is fetched by its own name) |

`python -m riskgpu.kaggle.launch status hd16` and `python -m riskgpu.tpu.launch status xt-s2` say where each stands. While `xt` is queued or running the account's one TPU slot is held, and a second TPU push is refused. Both fetches land in the worktree's `gpu/runs/` (`runs/readings/<name>/`, `runs/tpu/<run>/`); what is kept is copied to the main checkout's `gpu/runs/`, since a worktree may be removed.

## 1. How exploitable is t4c?

learned-v4 plays t4c (`runs/selfplay/t4c/ema100-200.pt`) through its lookahead. The stand-in for how exploitable a net is has been a best response: a learner that starts as the net and meets only the net. Against d4-500, 75 iterations of that made xd0, which wins 40.5% [38.3, 42.7] alone among four d4-500 with every seat at its most likely move, and 24.0% [22.1, 25.9] alone among four t4c in the same reading (`runs/readings/xd0-vs-t4c.json`, 4,096 games a pair, par 20%). So an exploiter of the old net barely carries to the new one, and t4c's own is untrained.

**The runs** (`tpu/launch.py ppo`, session `xt`). Each is t4c's recipe (`runs/selfplay/t4c/args.json`) with one change, the league: one frozen net holds the league's one slot and every opponent seat (`--league-fixed <it> --snapshots 1 --snapshot-share 1 --self-share 0 --gd-share 0 --snapshot-cap 1.0`), as xd0 and xd1 were made. 300 iterations each, a snapshot every 25, so the snapshot at 75 is the night xd0 had and the one at 300 is four of them.

- **`xt-s2`, `xt-s3`**: from t4c, meeting only t4c, seeds 2 and 3.
- **`xd-s2`**: the same pipeline against d4-500 (from d4-500, meeting only d4-500, reading the clock as d4-500 does, seed 2). It is the control that makes the number comparable: xd0 was made by an older recipe on another machine, so without it a low reading against t4c could be the pipeline's and not the net's.
- **`t4c-s3`**: t4c's own recipe, unchanged, on seed 3 (from `runs/tpu/big-tpu-2c/best.pt`, 200 iterations). It rides in the session for two reasons given under question 3.

The trainer's own panel reads each learner every 25 iterations at its most likely move against its target sampling (1,024 games). That reading starts above par for a copy: raw t4c reads 21.5% [19.8, 23.4] there (`runs/readings/ctl`). It is the curve, not the answer.

**The answer is a second GPU session**, pushed once the four runs are fetched (4,096 games a reading, about an hour each on a T4 beside another, two at a time):

```
python -m riskgpu.kaggle.launch push --session-hours 8 \
  --read "x2a=pairs --ckpt runs/tpu/xt-s2/snap-75.pt --anchor t4c=runs/selfplay/t4c/ema100-200.pt --anchor-argmax --games 4096 --no-bf16" \
  --read "x3a=pairs --ckpt runs/tpu/xt-s3/snap-75.pt --anchor t4c=runs/selfplay/t4c/ema100-200.pt --anchor-argmax --games 4096 --no-bf16" \
  --read "xda=pairs --ckpt runs/tpu/xd-s2/snap-75.pt --anchor d4-500=runs/selfplay/d4/snap-500.pt --anchor-argmax --games 4096 --no-bf16" \
  --read "x2z=pairs --ckpt runs/tpu/xt-s2/snap-300.pt --anchor t4c=runs/selfplay/t4c/ema100-200.pt --anchor-argmax --games 4096 --no-bf16" \
  --read "x3z=pairs --ckpt runs/tpu/xt-s3/snap-300.pt --anchor t4c=runs/selfplay/t4c/ema100-200.pt --anchor-argmax --games 4096 --no-bf16" \
  --read "xdz=pairs --ckpt runs/tpu/xd-s2/snap-300.pt --anchor d4-500=runs/selfplay/d4/snap-500.pt --anchor-argmax --games 4096 --no-bf16" \
  --read "s3a=pairs --ckpt runs/tpu/t4c-s3/ema100-200.pt --anchor d4-500=runs/selfplay/d4/snap-500.pt --anchor t4c=runs/selfplay/t4c/ema100-200.pt --anchor-argmax --mirror 1024 --games 4096 --no-bf16"
```

The eGPU reads the same pairs in bf16 when it is free, as it read xd0's.

| # | Prediction | Probability |
|---|---|---|
| X1 | All three exploiter runs reach 300 iterations in the session without a fix | 60% |
| X2 | Either xt at 75, alone among four t4c, reads 25% or more: t4c fails the best-response bar of 50 Elo a seat in a night's worth, as d4-500 did | 85% |
| X3 | Either xt at 75 reads 30% or more | 60% |
| X4 | Either xt at 75 reads 37% or more, a seat's step, where xd0 read 40.5% against d4-500 | 30% |
| X5 | One pipeline, two targets: xd-s2 at 75 against d4-500 reads above xt-s2 at 75 against t4c, its interval wholly above the other's, so t4c is the harder net to exploit | 55% |
| X6 | xd-s2 at 75 against d4-500 reads within 5 points of xd0's 40.5%: t4c's recipe on the TPU makes as strong an exploiter as the older one made on a T4 | 50% |
| X7 | Four nights find more than one: the better xt at 300 reads 5 points or more above the same run at 75 | 70% |
| X8 | Each xt at 75, four of it against one t4c, reads under its par of 80% clear of its interval: a specialist, as xd0 is (69.8% against one t4c, 66.0% against one d4-500) | 80% |

X1 is the plan's weak point. The JAX trainer has run on a Kaggle TPU once (`tpu.md`, "t4-tpu"), with greedy and GD seated and six snapshot slots. This league has not run on it anywhere: one frozen net at full capacity, nothing else seated, a panel against a named anchor, and for xd-s2 a learner that reads the clock. It was read through in the code and its arguments passed the trainer's own parser in the dry run. It was not rehearsed, which the `machine-learning` skill asks of anything bound for a day's queue, because nothing was to be started on the laptop. A run that fails doesn't stop the ones after it.

**Read at the fetch, before any pair**: KL (over 0.05 for three iterations running marks a run unread), explained variance, `snap0_unserved` and `longest_wait` (the frozen net at full capacity should leave no row waiting), and how many iterations each run reached. A run cut by its share of the hours keeps its snapshots to the last multiple of 25 and carries on when the same name is pushed again.

**What follows.**

- **X2 holds** (most likely): the seat's net has a hole a night finds, and the question becomes the seat's. Does the lookahead close it? `search.py --ckpt runs/selfplay/t4c/ema100-200.pt --raw-ckpt runs/tpu/xt-s2/snap-75.pt` at learned-v4's settings is S2's reading on this net (four searching t4c against the exploiter alone), and the exploiter exported beside learned-v4 in the crate is the same question in the harness. An exploiter's games against t4c are also replayed and read: what it does is what a person would find.
- **X2 fails with X6 holding**: t4c stands up to a night that broke d4-500, on a pipeline shown to break d4-500. The snapshots at 300 then say whether four nights do.
- **X2 and X6 both fail**: the pipeline is the weaker exploiter-maker, and the question goes back to the T4s on xd0's own path (below), before anything is said about t4c.
- **X7 holds**: a night understates the hole, and "how exploitable" is quoted at 300 from here.

**If the session dies on the new league**, the same two exploiters train on a T4 session by the path xd0 took, about four and a half hours for 75 iterations (the dry run of this command passes):

```
python -m riskgpu.kaggle.launch push xt0 xt1 --no-stop --read-hours 0 --session-hours 8 --run-args xt0="--seed 2" --run-args xt1="--seed 3" -- \
  --iters 75 --init runs/selfplay/t4c/ema100-200.pt --no-obs-turn --league-fixed runs/selfplay/t4c/ema100-200.pt \
  --snapshots 1 --snapshot-share 1 --self-share 0 --gd-share 0 --snapshot-cap 1.0 --snapshot-every 25 --league-pick results \
  --batch 16384 --horizon 64 --sizes 3,4,5,6 --size-weights 0.35,0.2,0.3,0.15 --width 128 --layers 4 --heads 8 --actions buckets \
  --lr 1e-4 --epochs 2 --minibatch 32768 --chunk 1024 --clip 0.2 --lam 0.95 --shaping 0 --bootstrap carry --vf 0.5 --vo 0.25 --aux 0.25 \
  --ent 0.01 --grad-clip 1.0 --deal-spread 30 --serve oldest --learner-cap 0.7 --carry-policy-age 1 --ema 25,100 --outcome-share 0.05 \
  --vz 0.5 --cap-score loss --eval-every 25 --eval-games 256 --eval greedy@3 --ladder-games 0 --panel 0 \
  --pair t4c=runs/selfplay/t4c/ema100-200.pt --pair-games 1024 --ckpt-every 5 --no-bf16
```

## 2. Is the hard target's edge real?

t4c fitted to the search's pick on t4c-a (`distil.py --target hard`, `runs/readings/t4c-hard/net/best.pt`) read 22.2% [20.4, 24.0] alone among four t4c on 2,027 decisive games, every seat at its most likely move, and 81.4% [79.7, 83.1] four against one (`runs/readings/hda`). It is the one reading that left this teacher open (`learned-bot.md`, "87 and 88 read"), and it is one of about a dozen taken in that batch, so a reading two and a half standard errors from par among them is not yet a finding.

**The readings** (session `hd16-hd3-hd4-hd6`, `pairs --anchor-argmax --no-bf16`):

- **`hd16`**: the same pair at 16,384 games, the size t4c-cq was read at on the same deals (`runs/readings/cqa`: 19.8% [19.0, 20.7] of 8,131). Its interval is about 0.9 points either way.
- **`hd3`, `hd4`, `hd6`**: the pair at 3, 4 and 6 players, 4,096 games each, as t4c-cq was read. They take the session's second T4 while hd16 holds the first, so they add no hours: an edge at 5 players that no other table shows is not a seat's.

A pair's deals are fixed by their index (`env.py` seeds a deal by its place in the batch), and at the most likely move a game follows from its deal. So hd16's first 2,048 games alone among four are hda's own, which should repeat its result (449 wins of 2,027 decisive) rather than test it, and the 6,144 after them are the new evidence there. Four against one, hd16 plays deals hda never played, so all of it is new.

| # | Prediction | Probability |
|---|---|---|
| H1 | hd16 alone among four reads above par clear of its interval | 50% |
| H2 | On the deals hda did not play alone (hd16's wins and decisive games less hda's 449 of 2,027), the share is 20.9% or more: at least half the edge, on fresh deals | 40% |
| H3 | hd16 four against one holds par: its interval holds 80% | 65% |
| H4 | At least one of hd3, hd4 and hd6 reads above its par clear of its interval, alone among four | 35% |

**What follows.**

- **H2 holds**: the search's pick teaches t4c something small and real. The next fit is the same target on the recordings on hand (t4c-a, b5 and t4c-b, `learned-bot.md`, "87 and 88 read" and "91 read"), read the same way; a second round recorded on the taught net is the test of the long lever. More recording waits on the search's fix (question 3).
- **H1 holds and H2 fails**: the edge is hda's own deals carried into a larger reading. It counts as level.
- **H1 fails**: neither target teaches t4c on a recording of this size, and this form of the teacher is closed. No recording is made for it.
- **H3 fails upward** with H2 holding: the edge is in both mixtures, and hd3 to hd6 say whether it holds at every table.

## 3. The TPU's hours: train, don't record

The week's 20 TPU hours go to training, and none to a second recording, for four reasons.

- **A recording answers no open question this week.** Whether more recorded decisions are worth having is what question 2 decides, and its answer is home most of a day before a TPU session pushed now leaves the queue (17 to 22 hours, `tpu.md`). The recordings on hand have not been taught from yet in the one form still open.
- **The recorder has two unfixed faults a second reader found** (`win-sooner.md`, "The search passes over a won game" and 2c, both marked scratch there): a leaf can score above a real win, so the search passes over a won game, and a third of the rollouts at a third of attack decisions go to a second copy of the pass. That reader asks for the fix before another recording is made or fitted, and the fix is new code.
- **The exploiters are question 1 itself, and only the TPU fits the control.** Two T4s train two runs to 75 in a session. The TPU has room for both seeds, four times the iterations and the same pipeline against d4-500, which is what makes a number against t4c mean something beside xd0's.
- **t4c's second seed is the base every next recipe change is read against.** t4c stands on one seed. The 256x6 recipe's seeds 2 and 3 read 23.5% and 20.9% alone among four d4-500 on the TPU (`tpu.md`, "t4-tpu"), and t2's two seeds ran 265 and 214 player-turns at their own table (`win-sooner.md`, the length table), so a change of a few points or a few dozen turns can't be told from a seed without it. A time preference in training (`win-sooner.md`, 4a to 4c) is the next such change. It is also the session's one run on a path that has already run on a TPU, so the day in the queue brings something home if the new league fails.

| # | Prediction | Probability |
|---|---|---|
| T1 | t4c-s3 reaches 200 iterations in the session without a fix | 85% |
| T2 | Its average at 200 alone among four d4-500, every seat at its most likely move, reads inside t4c's interval there, 26.2% [24.2, 28.2] (`runs/readings/t4v`) | 45% |
| T3 | Its own table (1,024 games) runs within 30 player-turns of t4c's 198 (`runs/selfplay/t4c/pairs-ema100-argmax.json`) | 55% |

Whichever way they read, the two seeds' gap on each reading is the spread a recipe change must clear there.

**The hours.** The session asks for 8.5 and should use about 5: an exploiter's iteration has not been timed, but its nets are 128x4 (2.2 times the rows a second of 256x6 on a chip, `tpu.md`, the probe's table) with no rule bots beside them, so it should run in under the 23 s the 256x6 league took. Each run has an equal share of the hours left when it starts, about 1.8 for the first. That leaves about 15 TPU hours in the week. What they go to waits on question 2 and on the plan: the time-preference arms that need no build (`--time-discount`, `--self-share`, which the JAX trainer has) are the candidates, each beside a control.

**The GPU's hours.** The readings should use about 3.5 of the week's 30 (hd16 is cqa's size, which took 11,953 s), and the session is cut at 7.5. The exploiters' readings are about 4 more. The rest, and the second session slot, are left to the other work on Kaggle.
