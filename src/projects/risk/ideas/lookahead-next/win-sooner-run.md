# Winning sooner: the first training run

The brief and the plan for one run, written to the `machine-learning` skill before the run's readings: a net trained to win sooner without winning less. It builds the third lever of `win-sooner.md` (beside this doc: the diagnosis and the levers), the hidden cap drawn at a constant chance every turn. Nothing here is read yet; every prediction below was written before the session started.

## The brief

- **The goal.** The owner's direction: a bot that wins in 50 turns is better than one that wins in 250, so of two bots that win as often the sooner one is the better bot. His ruling stands: no net reads the turn cap, and a sooner win is paid by the reward.
- **The judge.** Game length resolves in a few hundred games; wins at the margin take thousands. So the lengths are the run's headline and the wins are held to "not worse".
- **What exists.** t4c's average (`gpu/runs/selfplay/t4c/ema100-200.pt`), the net learned-v4 plays through: its own 5-player table takes 198 player-turns where learned-v3.1's takes 397 (`pairs.py --mirror 1024`, each run's `pairs-*.json`), and alone among four greedy it takes 81 where learned-v3.1 takes 52 (`lookahead-v1.md`, "Its games' length"). The trainer, t4c's recipe, and the fixed deals every reading is taken on.
- **The class.** Reinforcement learning from a strong start, one term of the reward changed. Its usual trap is the one this line has met three times: a reward that pays for anything but the goal is learned at once (`learned-bot.md`: the placement credit, the scored cap, the win discounted by the game's length).

## The recipe, and why this lever

**One arm beside its control: the cap drawn at a constant chance every turn.** t4c's cap is hidden and drawn evenly from 150 to 600 player-turns, and a game it cuts is a loss for every seat still in it. To the net that is a chance each turn that the game ends with nobody winning, but the chance is nothing before turn 150. A win at turn 52 and a win at turn 81 are then worth the same, +1, and nothing in the reward prefers the sooner one. With `--cap-half-life 300` a game still going is cut with the same chance after every turn, 0.23%, from the first, and stopped at 600: 80% of games are still going at turn 100, 63% at 200, 25% at 600. A seat's expected score from any position is then (its score + 1) × (1 − h)^(turns to its end) − 1, its result discounted from where it stands. A win 100 turns off is worth 0.59 where a win now is worth 1; a win at turn 52 is worth 0.78 from the first turn and one at turn 81 0.66. That is "the win discounted from now", the option the record priced at days of building for a second value head (`learned-bot.md`, "What pays for breaking a stall"), for the price of a distribution: the one value head learns the discounted value as it learns any outcome. It pays a losing seat nothing for delay, since a seat out before a cut keeps its place and a seat still in when the cut comes loses.

**The league's mix is not an arm.** The other lever weighed was more attacking bots in the league, since d4-500 is the net that puts them away fast. The two runs' leagues are the same: 15% of opponent seats the learner, 35% the snapshot slots (the same two anchors, six slots, picked by results), 35% GD's personas and greedy the 15% left (`gpu/runs/selfplay/d4/args.json`, `t4c/args.json`). Their training games ran the same length too, 104 player-turns (d4 over iterations 401 to 500, t4c over 101 to 200, each run's `log.jsonl`). So the mix is not what made t4c the slower of the two against attackers, and raising it would be a change with no evidence behind it. What differs between the two recipes is what pays for an end: d4-500 read a clock and scored a cut game's survivors by place; t4c reads none and scores a cut a loss. Why d4-500 is the faster alone among four greedy is not known from this (inferred: its clock), and the ruling rules the clock out whatever the answer.

**The constant chance is the one lever on record that prices the turns before 150**, which is where the games against attacking bots are played: t4c's training games end at 104 player-turns on average, and greedy wins 2.3% of the decisive games it sits in and GD's personas 0.7% to 1.5% (`t4c/log.jsonl`, iterations 101 to 200). At 104 turns a half-life of 300 cuts about a fifth of the training games (inferred from the mean: 1 − 2^(−103/300) = 21%). That is the lever's price: a fifth of the outcomes are noise, a loss dealt to a seat whatever it did.

**What it gives up.** The even draw's chance a turn is 1 in (601 − turn) once past 150: it passes 0.23% at turn 168 and is 0.33% at 300 and 1% at 500. So a half-life of 300 presses harder than t4c's cap up to about turn 170 and less hard after it: at turn 300, finishing in 50 more turns instead of 100 is worth about half what it was. A table that never ends is still cut by 600 and still a loss for every seat, so the stall keeps its penalty; what is weaker is the hurry in a long middle game. The reading that watches it is the own table's share capped and its length.

## Built

- **`--cap-half-life`** (`env.drawn_caps`), off by default: each game's cap from the one random draw it always took, so the default draw is the even one to the bit and no other draw moves. A game always plays its first turn, is cut after each turn with the same chance, and never runs past 600. It is a choice of the recipe, so a resumed run keeps the one it was trained with, and it is refused for a net that reads the clock, which would see the draw. `tests/test_stall_levers.py` holds each of those.
- **The readings a length run needs, in the trainer**, so a session reads them without the panel: `--mirror` (the learner's own table at every evaluation), `--pair-argmax` (the head-to-head tests with every seat at its most likely move), and the evaluator's games' mean length beside its wins.
- **`pairs.py --greedy`**: a checkpoint alone among greedy bots, its wins and its games' length, so one tool reads the whole ruler below; a session's `report` prints each reading's length where it kept one.

## The run

Two runs on one Kaggle T4 session, a GPU each, in full precision (a T4 has no bfloat16):

- **t5c, the control**: t4c's recipe (`t4c/args.json`) continued from t4c's average at 200 for 72 iterations. Its league holds the two anchors and starts its other four slots from t4c's last four snapshots (125, 150, 175 and 200) as its pool. Snapshots every 18, so each reading has its checkpoint.
- **t5h, the arm**: the same, with `--cap-half-life 300`. One change.

A control is needed beside the arm and not t4c itself: the continuation differs from t4c in its precision, its fresh optimizer and its league's start, each of which may move the net by itself. The two runs share their arguments and nothing random: a run's deals are keyed by its name, so the pair is one arm and one control, not a paired sample.

From `src/projects/risk/gpu/`:

```bash
python -m riskgpu.kaggle.launch push t5h t5c --no-stop --read-hours 0.75 --run-args t5h="--cap-half-life 300" -- \
  --no-bf16 --iters 72 --seed 2 --batch 16384 --horizon 64 --lr 1e-4 --epochs 2 --minibatch 32768 --chunk 1024 \
  --bootstrap carry --carry-policy-age 1 --cap-score loss --serve oldest --deal-spread 30 --outcome-share 0.05 \
  --self-share 0.15 --snapshot-share 0.35 --gd-share 0.35 --snapshots 6 --snapshot-every 18 --learner-cap 0.7 \
  --league-fixed runs/imitate/imit-1/best.pt,runs/selfplay/sw128b/snap-450.pt --league-pick results \
  --league-pool runs/selfplay/t4c/snap-125.pt,runs/selfplay/t4c/snap-150.pt,runs/selfplay/t4c/snap-175.pt,runs/selfplay/t4c/snap-200.pt \
  --init runs/selfplay/t4c/ema100-200.pt --ema 25,100 --ckpt-every 5 --ladder-games 0 \
  --eval-every 18 --eval greedy@5 --eval-games 256 --mirror 512 \
  --pair t4c=runs/selfplay/t4c/ema100-200.pt --pair-games 1024 --pair-argmax
```

The session has no plateau stop (`--no-stop`): a continuation from a trained net is expected to read flat in wins, and the question is its length. It reads no panel: on a T4 the panel's thirteen checks take 1,000 to 2,100 seconds a reading (the skill's `references/budget.md`), a fifth of the session, where the three readings that decide this run take about a tenth.

## The ruler

Every reading is on fixed 5-player deals at a cap of 600, every net at its most likely move, the lengths in player-turns over all the table's games.

| Reading | In training, the raw net every 18 iterations | After, each arm's average (`ema25-72.pt`) |
|---|---|---|
| Its own table: mean length, share capped | `--mirror 512` | `pairs.py --mirror 1024` |
| Alone among four greedy: wins, mean length | `--eval greedy@5`, 256 games | `pairs.py --greedy 1024` |
| Against t4c's average, every seat at its most likely move: alone among four, and four against one | `--pair ... --pair-argmax`, 512 games each | `pairs.py --anchor t4c=... --anchor-argmax --games 4096` |

The reading after the session, from `src/projects/risk/gpu/` once the run folders are fetched, for `t5h` and then `t5c` (minutes each on the eGPU; `--no-bf16` because the nets were trained in full precision; the tool's peak on the card at this size is not on record, so its claim here is a guess for `nvidia-smi` to correct on the first run):

```bash
node ../../../../scripts/slot.mjs cores:2+egpu:4 -- python -m riskgpu.selfplay.pairs --ckpt runs/selfplay/t5h/ema25-72.pt \
  --anchor t4c=runs/selfplay/t4c/ema100-200.pt --anchor-argmax --games 4096 --mirror 1024 --greedy 1024 --no-bf16 \
  --out runs/selfplay/t5h/pairs-ema25-72.json
```

**What it can see.**

- **Wins.** At 4,096 games the lone seat's interval is about ±1.8 points round 20%, inside the shares ±30 Elo a seat gives (17.4% to 22.9%). Each average is read against par, as the bar reads a pair (the Risk `CLAUDE.md`, "A bar read on the GPU"): worse is an interval wholly below par, which a fall of about two points shows. Two averages compared by whether their intervals overlap would pass a fall of up to 3.5 points, about 40 Elo a seat, so that is not the test. The in-training pairs, 512 games a mixture, read to about ±3.5 points: enough for the kill rule, not for the verdict.
- **Length alone among four greedy.** The bar is the gap that exists: 81 against 52, a third. The control's four readings on the same 256 deals give the spread from checkpoint to checkpoint, which is not known yet.
- **Length of its own table.** Sampling error is small, and the spread between nets of one recipe is not: t4c's own snapshots read 188, 163, 159 and 235 player-turns at iterations 50 to 200 (512 games each, `t4c/log.jsonl`), and t2's two seeds' averages 265 and 214 (each run's `pairs-*-argmax.json`). One arm against one control can't call a difference of a quarter by its averages alone: that is the size two seeds differ by. So the own table is read twice: the two averages on 1,024 games, and the four pairs of in-training readings, arm beside control at the same iteration. A difference both show is called; one only the averages show waits for the second seed.

The largest effect the change could plausibly have is well above that: the three changes of the cut's score on record moved a table's length by a factor of two (`win-sooner.md`, the table of mirrors).

## Predictions

| # | Prediction | Confidence |
|---|---|---|
| W1 | Alone among four greedy, t5h's games are at least 15% shorter than t5c's (the readings at 54 and 72 averaged), both winning 95% or more | 65% |
| W2 | t5h's average's own table is at least a quarter shorter than t5c's average's, and its raw net's is shorter than the control's at each of the last three in-training readings | 30% |
| W3 | t5h's average is not worse than t4c's average: its interval is not wholly below par alone among four of it (20%), nor four against one (80%) | 60% |
| W4 | The control stays t4c: t5c's average reads par within its interval in both mixtures against t4c's average, and its own table within 50 turns of 198 | 70% |
| W5 | t5h's average's own table reaches the cap in under 3% of its games (t4c's average: 0.7%), the weaker hurry past turn 170 bringing no stall back | 75% |
| W6 | It works: W1, W2, W3 and W5 all hold | 20% |

The reasons behind the numbers. W1 is the likeliest: against bots that attack the learner wins nearly every game, so a sooner end costs it nothing and the new reward pays for it directly. W2 is the doubtful one: among strong equals the wait has a reason (the seat that attacks first weakens itself for the seats that watch), a table of its own kind is rare in training (about 2% of 5-player tables, inferred from the league's shares), its games run past the turn where this cap presses less than t4c's, and 72 iterations is a third of what t2 was given. W3 is where sooner may cost wins: a time preference is a willingness to take a worse chance now.

## Kill rule

A non-finite loss stops a run by itself. At the fetch, an arm is not pushed again if its KL ran over 0.05 for three iterations running, if its lone seat among four t4c read under 12% at both of its last two readings (two readings clear of par), or if alone among four greedy it won under 90%.

## Cost

One T4 session of the week's 30 hours, about 9 hours by this estimate. A T4's only measured iteration is stage 2's recipe, 296 s (k1: 111 s of rollout and 185 s of update, `gpu/runs/selfplay/k1/log.jsonl`). On the 4070 t4c's recipe, with its carry and its outcome store, takes 1.1 times that recipe's rollout and 1.2 to 1.3 times its update (t1, t2s3 and t3 against s2-2, each run's `log.jsonl`), so about 357 s on a T4 (inferred). Then: ten minutes to set up, an hour to spread the deals (30 rollouts), 72 iterations in 7.1 hours, and four readings of about ten minutes with both runs reading at once (inferred from the panel's time a check; a 1,024-game pair at every seat's most likely move has not been timed on a T4). The trainer's own cap is 10.1 hours of the session's 11 (`--read-hours 0.75`: a run started under the cap may still finish an iteration and its reading), so the estimate has about an hour to spare, and a session slower than that stops both runs short of 72 with their checkpoints kept, inside 11 hours, for the same push to resume. The answer is a day away: the session, then the reading of the averages.

## What follows

- **W1, W2 and W3 hold**: the pair is pushed again to 200 iterations, a second seed of both beside it, and the average is read on the length tables of `win-sooner.md` and from the two logged won positions. The first net of this line that is a candidate by a length rule, which is the owner's to set.
- **W1 holds and W2 fails, wins held**: the reward teaches finishing a weaker table and does not reach the wait among equals in 72 iterations. The next arm is more tables of its own kind under the same cap (`--self-share 0.4`), since a reward can only pay at a table the learner meets; the pair still runs on to 200 beside it.
- **Neither length moves**: a half-life of 300 is too gentle or 72 iterations too few. The steeper arm below (150) says which.
- **W5 fails**: the long tables stall again under the weaker late chance, and the cap that keeps both is the even draw with the constant chance added to it, a build of a line.
- **W3 fails**: sooner costs wins in training. A half-life of 600 is read before the line is dropped, and the search's own fixes (`win-sooner.md`, lever 2) carry the goal meanwhile.
- **W4 fails**: the continuation itself moves the net, and every difference above is read against t5c alone, never against t4c.

A net trained this way also changes what the lookahead reads (inferred, not a prediction of this run): its value of a position already carries the discount, so a won position reads under 1 and a game won inside a rollout, scored 1, reads above a pass.

## Rehearsed

The trainer's own main ran both runs' commands on the CPU at a tiny size (a batch of 64 games, a horizon of 16), since the session's GPU is hours away and the eGPU was taken: the arm through its spread, two iterations, its three readings, a checkpoint and a resume for a third iteration; the control through one iteration. Every step ended clean. In the arm's first rollout a game was cut at turn 7, and in the control's none ended, as the two caps say. The readings came out in the log's shape: alone among four greedy 8 wins of 8 in 92 player-turns, the pair against t4c's average in both mixtures, and its own table at 221 player-turns with none capped. They are four to ten games each and say nothing about the nets. The launcher's dry run then checked the session's arguments and its bundle (nine files, 160 MB).

What the rehearsal could not show: the step captured as a CUDA graph with the new draw in it, the session's memory, and its rate.

## The arm for the eGPU

The same recipe at a half-life of 150, in full precision so it is read against the session's control. Its chance a turn is 0.46%, at or above the even draw's until turn 384, so it takes nothing away where the long tables are and cuts about 38% of games by turn 104. It says whether the lever's effect grows with its dose and where wins start to pay for it, which decides the next arm whichever way the session reads. From `src/projects/risk/gpu/`, in the background from PowerShell:

```bash
node ../../../../scripts/slot.mjs cores:3+egpu:11 -- python -u -m riskgpu.selfplay.ppo --name t5h150 --cap-half-life 150 \
  --no-bf16 --iters 72 --seed 2 --batch 16384 --horizon 64 --lr 1e-4 --epochs 2 --minibatch 32768 --chunk 1024 \
  --bootstrap carry --carry-policy-age 1 --cap-score loss --serve oldest --deal-spread 30 --outcome-share 0.05 \
  --self-share 0.15 --snapshot-share 0.35 --gd-share 0.35 --snapshots 6 --snapshot-every 18 --learner-cap 0.7 \
  --league-fixed runs/imitate/imit-1/best.pt,runs/selfplay/sw128b/snap-450.pt --league-pick results \
  --league-pool runs/selfplay/t4c/snap-125.pt,runs/selfplay/t4c/snap-150.pt,runs/selfplay/t4c/snap-175.pt,runs/selfplay/t4c/snap-200.pt \
  --init runs/selfplay/t4c/ema100-200.pt --ema 25,100 --ckpt-every 5 --ladder-games 0 \
  --eval-every 18 --eval greedy@5 --eval-games 256 --mirror 512 \
  --pair t4c=runs/selfplay/t4c/ema100-200.pt --pair-games 1024 --pair-argmax
```

Its hours are an estimate, not a measurement: the recipe runs at 72 to 78 s an iteration in bf16 on the card (t1, t2s3 and t3, each run's `log.jsonl`), so 72 iterations with their spread and readings are about two hours there, and full precision on the 4070 has not been run. Whether full precision fits the card at this batch is not known either: the trainer stops itself at 11 GB, which is the claim.

## Not verified

- The T4's rate on this recipe and the readings' time are taken from other runs; the session's own log replaces them.
- The mirror's spread between nets is read from four snapshots of one run and one pair of seeds, and the greedy table's spread between checkpoints is not known until the control reads it, so W1's 15% may sit inside it.
- Why d4-500 beats greedy tables faster than t4c is inferred, not measured.
