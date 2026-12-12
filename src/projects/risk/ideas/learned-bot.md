# The learned Risk bot: the plan

The design doc for the one line of Risk bots that learn. It is written to the `machine-learning` skill (`.claude/skills/machine-learning/`): the brief first, then the ruler, then the approach, then the plan of the next run with its predictions. It consolidates what the self-play, distillation and learned-evaluation lines found and says what they add up to. Those docs (`gpu-engine.md`, `self-play-league.md`, `distilled-v7.md`, `student-v1.md`, `rule-bot-v8.md`) stay as the record of their measurements; where their next-step sections differ from this doc, this doc is the plan. The direction is decided, and stage 1 has run: its report is under the first night's predictions.

## The loop: how the learned bot keeps improving

Every session that works on the learned bot starts here and follows this, whichever session started the runs. The rest of this doc is the record the loop writes to; the `machine-learning` skill is the method each box is done by.

```mermaid
flowchart TD
    S([Session starts]) --> R["Read 'Where the line stands',<br/>its measurements before its conclusions,<br/>and re-derive the number the plan rests on"]
    R --> C[Collect: fetch every run in flight,<br/>read each against its predictions,<br/>mark held or failed in this doc]
    C --> T{Is the trainer trusted?<br/>fresh_value near learner_score,<br/>calibrate.py not worse than a board-share fit}
    T -- no --> D[Find the defect by the cheapest test<br/>and fix it with a control run.<br/>Nothing else trains on a trainer that fails this]
    D --> C
    T -- yes --> B{Did a checkpoint beat the anchor?<br/>sharp reading, interval clear of par,<br/>one-in and one-out}
    B -- yes --> H[Export, parity test, gauntlet on Actions<br/>against the seated learned bot and rule-v7.1]
    H --> P{Clears its seating bar?}
    P -- yes --> Seat[Seat it as a new version, rerun the ratings,<br/>make it the panel's anchor]
    Seat --> K
    P -- no --> K
    B -- no --> F{Flat at two sharp readings?}
    F -- no, climbing --> K[Keep the recipe: a seed pair on,<br/>read at each doubling of samples]
    K --> Q
    F -- yes --> A[Audit, with no machine: who sits in its training seats,<br/>how its targets are built, what its health numbers are read against,<br/>and what it gives up on fixed positions against a long search]
    A --> G{Which lever does the audit<br/>size at a seat's step?}
    G -- search: the net with a search<br/>beats the net alone --> X[The search is the bot: its budget curve,<br/>its runtime, its gauntlet. Then its choices,<br/>checked for noise, distilled into the net]
    G -- capacity: a larger net fits<br/>its teacher much better --> N[Imitate again with the larger net,<br/>then train on from it]
    G -- a defect in the trainer<br/>or the ruler --> D
    G -- nothing is sized yet --> M[Size them on fixed positions first:<br/>key.py on the net's own positions,<br/>the size sweep on one recording]
    G -- all sized, none a seat's step --> O[Brief the owner: the causes still open,<br/>what each test costs, stop or change the representation]
    N --> V
    X --> V
    M --> V
    V[A second reader on the plan: a fresh agent given the logs<br/>and the question, never the conclusion] --> Q
    Q[Queue each run for the decision it changes, on the machine<br/>that answers soonest, its predictions written here first<br/>and its command rehearsed before any queue of hours] --> E(["Session ends: 'Where the line stands' is current,<br/>and every run in flight is in the table below"])
```

The rules the chart rests on:

- **A run exists only if this doc says so.** Before a push, its plan and predictions are written here; after it, the table below names it, where it runs and the command that fetches it. A session that finds a run in the table fetches it before anything else.
- **Trust comes before strength.** The trainer's own explained variance is agreement with its own targets and has misled a diagnosis once. A recipe is trusted while `fresh_value` (the value on fresh deals) sits near `learner_score` in its log and `calibrate.py` on its checkpoint explains more of the real outcome than a fit on territory and army share does. A recipe that fails either is repaired before its strength is read.
- **Progress is one reading.** Sampling and argmax, alone among four of the anchor and four against one, at 4,096 games, read on the same deals. The anchor is the seated learned bot's checkpoint; a new seat moves it.
- **Flat means an audit, then a lever of a seat's size, never more hours and never the next arm.** Two sharp readings within their interval of the anchor end a recipe. What follows is read before it is run: the trainer's logs and code, and what the net gives up on fixed positions against a long search (`python -m riskgpu.selfplay.key`, which builds a key of its positions and reads any search setting on it; `qfit.py` reads whether a net can learn what the search sees). A run is then given to the lever those readings size at a seat's step.
- **A run earns its night by the decision it changes.** Its plan says what each outcome changes, and that the reading can see the effect: one run a side at 4,096 games resolves about three points alone among four, 25 to 30 Elo a seat, where a seat's step is 150. Arms that could only ever add a few points are not what a night is for.
- **This doc's conclusions are claims.** "Where the line stands" gives each with its evidence, and a session re-derives the one its plan rests on before building on it. A conclusion that redirects the line, and the plan of any run longer than an evening, is first read by a fresh agent given the run folders and the question and not the conclusion. A finding in the trainer or the ruler marks every reading taken through it as unverified in the same change.
- **A question goes to the machine that answers soonest.** Modal and the eGPU start in minutes; Kaggle's TPU queue is most of a day, so it gets only runs whose first iterations have already been seen. Independent arms run side by side, and while anything is in flight the session works what needs no machine.
- **One change a run, beside its control,** on the same seed and session, so a host's precision or speed is never the difference.
- **Seating is the owner's ruling.** A checkpoint that clears the bar its design fixes before the gauntlet (`src/projects/risk/CLAUDE.md`, "Measuring bots") is a candidate for the seat, kept ready on a branch of its own. Everything else at a fork is briefed to the owner in the skill's form.
- **A new seat is one a person would feel** (the owner's ruling). A candidate is put forward for a seat, and gauntleted for one, only when its edge over the seated best is a step a player would notice in play, not one only thousands of games resolve. The working bar is the size of the steps so far: about 150 Elo a seat or more on the GPU's reading against the seated bot at its most likely move, in both mixtures (alone among four, 37% of games where par is 20%; learned-v2 was about 270 over learned-v1, learned-v3 about 190 over learned-v2). A smaller gain is kept in the base recipe and built on until it adds up to one.
- **The recipe has a limit.** Every arm so far is one change to the same PPO league on the same 128x4 net. The arms still open on m1's base are its second seed, the graph inputs and the league's mix, one a run; if together they don't reach the bar a new seat must clear, the recipe is spent, and the next step is a change of method (the net inside the search, stage 3, or a larger net with the games to feed it), briefed to the owner as a fork.
- **A reading that beats its control needs a second seed** before it is called a gain: two seeds of one recipe have read 0.4 to 3.8 points apart alone among four d4-500, and the trainer's own 256-game panel orders nothing closer than about 10.
- **After every `risk:import`, read `git diff --stat`.** The import's merge keeps only the ladder records of the code as it is now, so one made after an edit in a seated bot's import closure drops that bot's records without saying so; `git checkout` the cache and `risk:ratings -- --carry` puts them back on the code now.
- **A gauntlet on Actions is checked for its pace before it is waited on.** A long one's rounds grow, and GitHub has run one at two jobs at a time: its eighth round alone was twenty hours.
- **A gauntlet plays its field before its candidate, wherever the field's games aren't kept.** It fits its Elo over the field too, so on new seeds or a new table size its first rounds are the field's bots against each other: 570 of one run's first 670 games, with rule-v7.1's search in every one, and 25 for each pairing it was started to read. A seat's verdicts at a table are read first by fixed-size runs in the crate, a tenth of the cost a game, against the crate's twin of the opponent once paired games show the twin is the bot (the same deals played against each, the same games); the gauntlet is kept for the Elo, started where the field's games are kept, and its report can be made from the games it has (`--games-from` with `--max`).
- **A reading is sized in games before it is waited on.** An SPRT at a seat's step wants a hundred to two hundred games a pairing, a seat in WebAssembly plays a game of four searchers in twenty minutes of a runner's core, and a round is as slow as its slowest shard: the product was a day, found three hours in.
- **The quota is the session's to spend** (the owner's ruling): how Kaggle's hours and Modal's credit are used, up to their limits, is decided by the session working the loop, without asking. The owner is briefed at a fork of method or goal, not on a spend.
- **Spend what expires.** Kaggle's hours are lost at the week's refresh (`kaggle quota`): a week with no gate to test trains the current recipe's seed pair on. Modal's credit is for tests of an hour or two that decide a gate, and for a night the owner wants read by morning.

**Runs in flight.** Removed from here once fetched and read.

| Run | Where | Decides | Fetch |
|---|---|---|---|
| hd16, hd3, hd4, hd6 | Kaggle, one T4 session, pushed from `.claude/worktrees/risk-remote` | whether the hard target's two points alone are real (`ideas/lookahead-next/kaggle-week.md`) | from that checkout's `gpu/`: `python -m riskgpu.kaggle.launch fetch hd16` |
| xt-s2, xt-s3, xd-s2, t4c-s3 | Kaggle's TPU, one session after its queue | how exploitable t4c is by a best response of its own, beside a control against d4-500 (`kaggle-week.md`) | from the same `gpu/`: `python -m riskgpu.tpu.launch fetch <run>`, once each |
| t5h, t5c | Kaggle, one T4 session, pushed from `.claude/worktrees/win-sooner` (branch `claude/win-sooner-recipe`) | whether a cap drawn at the same chance every turn trains a net that wins sooner without winning less (`win-sooner-run.md` on that branch) | from that checkout's `gpu/`: `python -m riskgpu.kaggle.launch fetch t5h` |

All three were still queued on Kaggle seven hours after their push, which is longer than a GPU session has queued before: if they have not started, push them again.

A remote run is pushed from a checkout at a pushed commit, since a session clones the commit from GitHub: its record is in that checkout's `gpu/runs/`, the fetch commands run from its `gpu/`, and what they bring back is copied here before the checkout is removed.

**Not run, and not next.** What the next session runs is on the state page below. These were once queued and are left as they are, each for its reason:

- **The rest of t4c-a.** The recording holds 1,454 ended games, 859,559 searched decisions in 29 shards; its fits ("85 and 86 read") were made on the first 1,231 games' 689,020. It stopped when the eGPU dropped off its link and went on for forty minutes more, and 974 games are still under way in `runs/search-records/t4c-a/place.pt`, the long ones the fits lack. They finish, and are recorded, with the card: from `gpu/`, `node ../../../../scripts/slot.mjs cores:2+egpu:7 -- python -u -m riskgpu.selfplay.bulk --ckpt runs/selfplay/t4c/ema100-200.pt --dir runs/search-records/t4c-a --pool 2048 --skipped --seed 2 --resume --hours 0 --stop-hours 5`. Worth it only when a fit wants more of this recording (the state page says none does yet). A copy of t4c-a and e2 sits on Modal's volume `risk-q2-t4c`, for cents a month, and can be deleted.
- **p81** (prediction 82: the short rollout in games, on the copy net whose value was fitted to every seat). Paused at 1,096 steps with 45,736 decisions searched and 35 of its 512 games decided, which is no reading. Its question was put to the second key first, where the short rollout reads about zero (prediction 81 failed), so it goes on only when the eGPU has nothing else to do: from `gpu/`, `node ../../../../scripts/slot.mjs cores:2+egpu:4 -- python -u -m riskgpu.selfplay.search --ckpt runs/tpu/big-tpu-2c/best.pt --k 3 --r 24 --leaf turn --mixtures one-in --games 512 --cap 350 --progress --out runs/readings/p81-copy-turn/search.json --resume`, which goes on from the place saved beside its output. Beside two other jobs it searched 2 to 3 decisions a second; a reading of its kind searches about 100,000.
- **S1 and S2** (predictions 25 and 26: the search on d4-500 among its own kind, and four searching d4-500 against an exploiter). The question S1 asked is answered on a better net and a reading that finishes (p70, p71, p73), so it is not rerun; its saved place (`runs/readings3/s1-k3r6-256.json.resume.pt`) is from older code and can be deleted. S2's question, whether a search closes what an exploiter finds, is still unread and waits on the searching bot.
- **The panels of h0c at 100 and 200, of xd1, yb0 and yb1, and of the averaged s2-2 checkpoint.** All are readings of raw nets of a recipe the state page calls spent.
- **The eGPU trainer's speed changes for the 256 × 6 net** (a static compile of full chunks, a chunk of 768, the CUDA memory fraction). The larger net is not the base, so they wait until a run needs it. The note for whoever makes them: the brief that proposed 0.87 says 0.92 lets Windows spill the card's memory into system memory without an error, and the comment beside that setting in `ppo.py` says 0.92 is what makes the allocator raise instead; settle which before changing it, and measure each change by a paired ratio or a count of work.

## Where the line stands

The state page: what is measured, what is inferred from it, what is open, and what the next session does. It is rewritten as the line moves and is never a history. The readings behind it are in the section after it, in `ideas/lookahead-v1.md` and in the older record below; anything here that can't be traced to one of them is a note, not a finding (the `machine-learning` skill's `references/record.md`).

**In a paragraph.** The seated best is learned-v4: t4c's net playing through a rollout search over its own choices, built as a bot in the native crate (`ideas/lookahead-v1.md`) and played at a table as WebAssembly on the server. Against learned-v3.1 it is better at seven of eight tables and level at the eighth (alone at 3 players): a seat's step alone among four and about half of one in numbers. Its own table ends in about half the turns (176 player-turns against 392 at 5 players, 0.45 [0.39, 0.54] of the length), which the owner counts as strength: of two bots that win as often, the one that wins sooner is the better. Sooner is not sooner everywhere: against bots that attack it takes thirty turns longer than learned-v3.1 to put them away, and a table that mixes it with learned-v3.1 or a patient person is unread. Behind it, the raw recipe is as strong as it makes a net that plays its first choice: nothing trained since d4-500 reads a seat's step over it alone, because a net can't order its own best few moves from the outcomes it learns from, and a lookahead can. The search's settings are read out alone among four. In numbers, six rollouts read a seat's step against learned-v3.1 in the crate and no gain against the raw t4c on the GPU engine, two readings that don't yet disagree, so what six rollouts buy is unresolved. The search as the net's teacher is small as tried: a head fitted to recorded searches is worth a point or four in wins, the net taught toward the search's completed values reads level with itself, and the net taught toward the search's pick reads two points over par alone on one reading, being repeated. The search has a defect at the end of a won game: a rollout's win scores exactly 1 and a leaf's value a little over it, so a pass can outscore the attack that wins; its fix is a switch, unread. What is being built and read is under "What the next session does".

**Measured.** Intervals are 95%. "Alone among four" is one seat among four copies of another bot at a 5-player table, par 20%; "in numbers" is four against one, par 80%. A seat's step, about 150 Elo a seat, is 37% alone and 90% in numbers.

| | Reading | Where |
|---|---|---|
| Every raw net trained since d4-500, alone among four d4-500 | 17% to 30%. Raw t4c alone among four learned-v3.1 at cap 600: 27.7% [24.0, 31.8], +74 Elo a seat | the log below; `lookahead-v1.md`, "Milestone 3, read" |
| The net's first choice against its next two (d0-300, 500 decisions at 48 rollouts) | the best of the three at 38% of decisions, where chance is 33% | "What a lookahead finds" |
| The search as a native bot at 5 players in the harness, three candidates by 6 rollouts, unbounded | better than learned-v3.1 and rule-v7.1 in both mixtures: alone 38.5% [29.9, 47.9], in numbers 94.2% [89.1, 97.1] | `lookahead-v1.md`, "Milestone 3, read" |
| The search's settings, each alone among four learned-v3.1, about 500 games an arm | rollouts a candidate: 1, 34.9%; 2, 37.9%; 6, 39.0%; 12, 42.1%. Six candidates, 38.7%. Attacks alone searched, 34.1%. Bounded at 16 searches a turn and 600 rows a search, 35.9% on the unbounded bot's deals and 40.9% on fresh ones; with occupy and fortify searched too, 34.4%; two rounds deep, 33.8% where the bounded bot read 35.3% on the same deals | `lookahead-v1.md`, "Milestone 3, read", "The second batch", "The search's own settings, past the seat" |
| learned-v4 (2 rollouts, bounded) against learned-v3.1, alone | 3 players 36.3% [31.8, 41.2] (par 33.3%); 4 players 35.9% [31.4, 40.8] (par 25%); 5 players 37.2% [34.8, 39.7] on 1,521 games; 6 players 35.5% [30.8, 40.5] (par 16.7%) | `lookahead-v1.md`, "The seat: learned-v4" |
| The same, in numbers | 3 players 80.6% [74.6, 85.5] (par 66.7%); 4 players 85.0% [79.4, 89.3] (par 75%); 5 players 86.4% [83.7, 88.6] on 762 games; 6 players 91.9% [86.5, 95.3] (par 83.3%) | the same |
| Six rollouts at 5 players, bounded at 16 searches a turn and 1,800 rows a search | alone 38.7% [34.6, 43.0] (unbounded 39.0%); in numbers 94.5% [90.4, 96.9] on the deals where learned-v4's two rollouts read 87.4%, and 319 of 338 with the unbounded bot's harness games. Its turn on a runner's core: mean about 6 s, the longest 158 s | `lookahead-v1.md`, "32 read" |
| The crate's twin of learned-v3.1 (d4-500, weighing ends, in the crate's net) against the real one in the harness | 36 games played against each: the same 36 games, move for move | `lookahead-v1.md`, "The stand-in is learned-v3.1" |
| A searched turn's cost at learned-v4's settings | natively on a runner's core: median about 1 s, nine in ten under 5 to 6 s, the longest 50 s (476 s before the bound); about two and a half times that in WebAssembly. A harness game of four of it in WebAssembly takes a runner's core about twenty minutes | `lookahead-v1.md`, "The turn's bound", "Milestone 4" |
| How long a 5-player table takes, in player-turns, every seat the same bot | learned-v3.1: 392 on 150 games in the crate, 2 capped (397 on the GPU engine's 1,024). learned-v4: 176 on the first 24 of those deals, none capped, 0.45 [0.39, 0.54] of learned-v3.1's. The raw t4c: 214 on the same 24 deals, 198 on the GPU engine's 1,024, so most of the halving is the net's, and the search's share (0.82 [0.67, 1.02] of the raw net's table) is not settled by 24 games. From two seats left to the end the raw t4c takes 14 turns, and from a seat holding two thirds of the board 46. Tables mixing learned-v4 with learned-v3.1 are unread | `lookahead-v1.md`, "Its games' length"; the games are in `gpu/runs/readings/len-native/` |
| How long it takes to beat four greedy, alone at 5 players | learned-v3.1 wins 99 of 100 in 52 player-turns; learned-v4 30 of 30 in 84; the raw t4c 98 of 100 in 81 | the same |
| A net taught toward its recorded searches (t4c on t4c-a), every seat at its most likely move | toward the search's completed values: 19.8% [19.0, 20.7] and 79.9% [79.0, 80.7] on 16,384 games, level at every table of 3 to 6. Toward the search's pick: 22.2% [20.4, 24.0] and 81.4% [79.7, 83.1] on 4,096, 2.3 points [0.3, 4.3] over the other arm alone, its tables capping 5.4 times as often four against one | "87 and 88 read" |
| Rollouts in numbers on the GPU engine, four searchers against one raw t4c | two rollouts 88.2% of 255, six 88.3% of 256 on the same deals: +0.05 points [−5.5, +5.6] | "89 read, 90 unread" |
| xd0, the best response trained against d4-500, every seat at its plain most likely move | alone among four d4-500 40.5% [38.3, 42.7]; alone among four raw t4c 24.0% [22.1, 25.9]. Four of it against one: a lone d4-500 wins 34.0%, a lone t4c 30.2%. So its edge alone carries to t4c at a fifth of its size; how exploitable t4c is by a best response of its own is unread | `gpu/runs/readings/xd0-vs-t4c.json` |
| The host's function CPU, read from its dashboard on 2026-12-12 before learned-v4 had played a table there | 1 h 33 min of the plan's 4 h over the last 30 days, all of it this site's. The window rolls: a day's use stops counting 30 days later | `ideas/lookahead-next/where-it-runs.md` |
| The search's budget on 8,000 fixed positions (d0-300's), in thousandths of a game's score a searched decision | three candidates by 6 rollouts 2.63; six by 6, 4.09; three by 24, 3.84. The tool's margin of 0.02 costs 0.16 at 6 rollouts. A twentieth of the decisions hold three quarters of the gain; attacks carry 71% of it | "The key read" |
| A rollout ended at the searcher's own turn's end | no gain in games (17.0% [13.5, 21.2] on t4c); below zero on d0-300's key; about zero on the key of a copy net whose value was fitted to every seat | p72, the two keys |
| A head fitted to recorded searches, read on held-out search games, in thousandths a searched decision | d0-300 (e2): 0.30, 0.48, 0.62 at 121,000, 242,000 and 484,152 decisions. t4c (t4c-a, the games that had ended): 0.74, 0.91, 1.09 at 121,000, 242,000 and 484,000. A seed moves it 0.04 to 0.15 | q1; "85 and 86 read" |
| The same heads as pickers with no search, alone among four raw copies, 2,048 games beside a control on the same deals | d0-300: 22.1% [20.3, 23.9] where the control read 18.4%. t4c: 23.4% [21.5, 25.3] where the control read 21.8% | "84 read"; "85 and 86 read" |
| What recording a search costs | `bulk.py`: about 250,000 searched decisions an hour on the eGPU with 2,048 games in step, where `record.py`'s run of e2 made 7,000 | "A recording of t4c at three times e2's size" |
| The TPU's trainer against the eGPU's | the same strength on the same recipe and seed | `tpu.md`, "t4-tpu" |
| The expert's logged tables | six of six against rule bots; one of five with learned-v2 or learned-v3 at the table | the brief |

**Inferred**, each from the measurements it names, with how far it goes.

- **The raw recipe is spent, for now.** From the first two rows and one rollout's noise (0.065 at the median on a gap that is rarely over 0.02): policy gradient meets a position once with one move, so it can't see these gaps, and no change to reward, league, inputs or size bears on that.
- **The search's settings are spent on this net, alone among four.** From the settings' row: one rollout to twelve spans 7 points, and nothing else tried (twice the candidates, more kinds of decision, twice the depth) moves the reading outside its noise. The search is worth 80 to 110 Elo over the raw net, and half of learned-v4's edge over learned-v3.1 is the newer net's own.
- **A budget read in one mixture is not the budget for the other, and what six rollouts buy in numbers is unresolved.** From the six-rollout row: alone among four, two rollouts keep nine tenths of six's gain; in numbers, on the same deals in the crate against learned-v3.1, they keep about half (87.4% against 94.5%, 7 points with a standard error of 3, and the harness's 94.2% beside it). On the GPU engine against the raw t4c the two read the same on 256 games. The two readings differ by 1.7 standard errors and a gain of 3.5 points fits both; four things differ between them (the engine's searcher, the bound on a turn, the precision, the opponent). A seat's budget is read in both mixtures, against the seated best, before it is fixed.
- **The search passes over a win in hand.** From a recount of t4c-a (`ideas/lookahead-next/win-sooner.md`, checked again in `second-reading.md`): at 5,987 decisions where the first choice won the game in all six rollouts, the search played the pass at 74.9%, because a won rollout scores exactly 1 and a leaf's value reads a little over it. With two seats left the searching leader passed on 54% of its turns where the raw net passes on 16%. The same scoring is in the crate's bot; how much it costs the seated bot, whose turn is bounded and whose confident decisions are not searched, is unread.
- **The search's gain doesn't lean on opponents it models.** From the gauntlets: better against learned-v3.1, a sibling of its net, and against rule-v7.1, a bot from outside the line that its rollouts never play. People are unread.
- **A key of fixed positions doesn't order budgets in games.** On the key six candidates keep half as much again as three; in games they read level at twice the rows. The key scores a pick by the net's own value after a round of its own play, so it is kept for questions about single decisions, and a budget is chosen in games.
- **The search's three candidates are often one idea in three sizes, so what it has been choosing between is narrower than its settings say.** Read from the code, not from a run: a candidate is one of the likeliest (choice, amount) cells, a choice carries up to three amounts (a placement of all, half or one of the armies left; an attack as a blitz, a blitz to half, or one battle), and one choice usually holds most of the probability. So the same territory or the same attack can fill two or three of the slots, a placement overruled to "half" makes another decision that is searched again (the searching bot made about four times the raw net's placement decisions), and "six candidates read level with three" may be six cells holding few new ideas. It is the flaw the weigh-ends pick mended in the raw net, one level up.
- **A small head fitted to recorded searches is a small lever in wins.** From the pickers: 3.7 points over its control on d0-300 and 1.6 on t4c, where t4c's head gains nearly twice as much a decision on held-out search games. More data raises the gain a decision at a steady 0.17 a doubling on both nets and has not shown in games; the held-out decisions come from games where every seat plays the search's choice, which are not the positions a picker among raw nets meets.
- **A guess, not a finding: what separates a net's best moves shows only after the other seats have answered.** It fits the short rollout gaining nothing on either key. But a key scores every pick by the full rollout's own value, so the full rollout is judged there on its own terms.

**Open.**

- What six rollouts buy in numbers, read against learned-v4 itself (the runners' batch).
- Whether the hard target's two points alone are real (hd16, 16,384 games on Kaggle), which decides what more recorded searches are worth.
- How exploitable t4c is: xd0 was trained against d4-500 alone, so its reading is carry-over. Exploiters trained against t4c, with a control against d4-500 on the same pipeline, are queued on the TPU.
- Whether a net can be trained to win sooner without winning less, and to put attacking bots away as fast as d4-500 does (`ideas/lookahead-next/win-sooner.md`).
- Where a searching bot runs. It plays on the server; the site had used 1 h 33 min of the host's 4 hours before it was seated. What the server's CPU goes on is being built as a tool of its own, and the bot natively on the host and on a player's device as two ways to spend less of it (`ideas/lookahead-next/where-it-runs.md`).
- What the search is worth against people, how long a table takes that mixes learned-v4 with learned-v3.1 or a patient person, and learned-v4 against rule-v7.1 at 6 players.
- A league of strong nets on the repaired trainer. k3's reading, that the weak opponents hold the policy up, predates the repair.

**What the next session does, in order.** Each item is in flight on its own branch or host, none landed; each is read before it merges, and what it finds is written here.

1. **Finish the runners' batch** (`claude/lk-arms`, pushed; `ideas/lookahead-next/arms-batch.md` on it holds every arm's prediction). Its first three runs are read, 140 games each at 5 players: six rollouts, bounded, alone among four learned-v4 win 25.0% (35 of 140, standard error 3.7, par 20%), and a lone learned-v4 among four of them wins 16.4% (23 of 140), so six rollouts read about 45 Elo a seat over learned-v4 in both mixtures with par inside each interval: not a seat's step. A table of five learned-v4 took 189 player-turns on those 140 deals. Not yet played: the finishing switch in both its forms (a won rollout scored at the top of the search's scale, or every leaf clamped), distinct candidates, whole placements and the tree at three rollouts. An arm a seat's step over learned-v4 in both mixtures is the next seat's candidate; an arm that only ends won games sooner at level strength is a fix of learned-v4, seated in its place. The kill as a candidate (`ideas/lookahead-next/expert-games.md`: learned-v4 took none of seven cheap kills in the logged turns) is not built: its branch `claude/lk-kill` holds nothing of its own.
   The proposals behind the batch: four second readers' proposals are in `ideas/lookahead-next/` (the search's design, the vocabulary of moves, teaching the net, what the plan misses), written without being shown each other's, each with its own predictions. What they put first:
   - **Spend rollouts by stakes, before any tree** (two readers): a rollout or two for every candidate, the rest only where that first pass shows a gap worth resolving. A twentieth of the decisions hold three quarters of the gain, and rollouts are what the in-numbers bar is missed by, so it is the one design that could clear the bar at learned-v4's cost, on the server.
   - **A tree's maximum is sound only after a placement.** After a battle every sampled world shows a different result, and a maximum taken inside one world chooses with knowledge the bot never has. The tree worth a reading is whole placements, each with its opening attack, as flat candidates on shared worlds.
   - **In a rollout the searcher's own seat plays its first choice**, not a sample (two readers); **a phase's end is always a candidate**, and choices are ranked with their amounts summed out, since a choice with three amounts splits its mass three ways and the end keeps all of its own.
   - **Amounts are answered on fixed positions, not in games**: eight amounts at 48 rollouts on recorded move-ins, blitzes and fortifies, half an hour of the eGPU a kind. The move-in is the gap likeliest to matter ("all but a garrison"), and at 1 to 2 points it is under what a game arm resolves.
   - **Step 4's fit as written would most likely read level and close the teacher on a test that could not see it** (two readers). Its form is two arms of `distil.py --init` t4c with `--vf 0`: `--target completed-q`, and the hard target on the head's cross-fitted pick, read first on held-out decisions beside the head's 1.07 thousandths and in games only at 0.8 or more. The pickers are read against par (20% by symmetry: +2.1 points on d0-300, +3.4 on t4c), not against a control that carries its own sampling error.
   - **A bot worker of ours on an always-on machine, before any player's device**: it needs no fallback, no claim and no trust in a stranger's device, and plays the native build. Whether the Oracle machine, or a free Arm shape there, can carry a six-rollout turn is a bench run on it.
   - **A small net for the rollouts' play**, since about 95% of a search's rows are every seat's sampled play inside rollouts.

   The four builds are each on a branch, its worktree under `.claude/worktrees/`, nothing pushed. Each is finished, tested and merged, or dropped, before anything is read with it; each reading's prediction is written first.
   - `claude/lk-whole-placement`: built, the crate's 53 lib tests pass. `"placement":"plan"` makes the candidates whole placements (the net's own placement of every army left, then every army on each of its next likeliest territories), in `placement.rs`. On five capped games it searched 61 placements where the step search searched 83, at the same rows a turn (429 against 415). No strength reading.
   - `claude/lk-distinct-candidates`: built, the bot's five tests pass (the crate's whole suite not run). `"candidates":"ideas"` makes each slot a different main choice at its own likeliest amount, and `"amounts":true` runs a second round over the winner's other amounts on the same worlds, in `candidates.rs`. With both off the bot's moves are the base's, move for move, over a 30-turn game. It moved the rollout loop into a method of its own, so it conflicts with the other two branches' hooks in `mod.rs`: merge it first. No strength reading.
   - `claude/lk-tree`: built, the bot's five tests pass (the crate's whole suite not run). `"tree":2` gives a candidate a second choice point at the searcher's own next decision, in `tree.rs`, only where the candidate's move has no dice and every world shows the same board, each branch averaged over the worlds before the best is taken: the sound form above. On five capped games 57% of first candidates branched, and `{"r":2,"tree":2}` cost 1,008 rows a turn where `{"r":6}` cost 1,544, so equal cost is near three rollouts with the tree against six without. No strength reading.
   - `claude/teach-net`: built and run once, no games and no test. `riskgpu/selfplay/teach.py` trains the whole net toward the softmax of the candidates' recorded means (temperature 0.02), held to its own policy on every decision. On t4c-a (1,260,783 decisions, two epochs, 146 s of the eGPU; report and checkpoint in `gpu/runs/readings/t1-teach/`), on held-out games the taught net's likeliest candidate gains 0.55 thousandths a searched decision over the first choice [0.47, 0.63], where t4c's own likeliest gains 0.26 and the head read 1.07 on the recording's first 1,231 games; 13.9% of its likeliest candidates moved, and the second epoch added nothing. That is under the 0.8 the teaching reader asks before any game, so its two arms on `distil.py` are read beside it first. `--value-weight` was never run above 0.
2. **Fetch Kaggle's week** (`ideas/lookahead-next/kaggle-week.md`): hd16, the hard target at 16,384 games and at 3, 4 and 6 players; and the TPU's exploiters of t4c beside their control against d4-500 and a second seed of t4c's recipe. Their readings at every seat's most likely move are a second GPU session after the TPU's fetch.
3. **The net that wins sooner** (`claude/win-sooner-recipe`, `ideas/lookahead-next/win-sooner-run.md`): the recipe, its arms and its ruler, which reads length beside wins.
4. **Land the builders' work, one at a time.** Each is on its own branch with its worktree under `.claude/worktrees/`; a commit that begins `wip` is what its builder held when it was cut off, unreviewed and unverified.
   - The server's CPU as a tool of its own (`claude/server-cpu`, pushed, one commit on the live line): a meter every server entry point reports to and a Server CPU tool in Tools. Its table is in the database. Typecheck, lint and the unit tests pass; the e2e suite, which it reaches whole, has not run, and it has not been tried on a deployment. Landing it is the e2e run, a look at its preview, and a push.
   - The bot natively on the host (`claude/learned-v4-native`, wip): a Linux build of the crate as the seat's player, with a proof file of its moves against the WebAssembly module's. Whether the proof is complete is unread.
   - A bot's decisions computed on a player's device (`claude/risk-device-bots`): its first stage committed, a trial of it wip.
   - A seat played from the terminal (`claude/risk-llm-play`): `npm run risk:play`, committed; one model lost two games with it, another's game was cut off.
   - A game replayed on the game screen (`claude/risk-replay`, wip): its first scenario ran in a browser before its builder was cut off.
5. **Take what the table says**: the logged games against people (`ideas/lookahead-next/expert-games.md`) and the models' games against learned-v4 (`llm-vs-bots.md`, `llm-vs-bots-opus.md`): the first of them lost both its games one against three, swept each time it got ahead, and found continents held by single armies, bots losing stacks to each other in even fights, and every bot trading its cards in the same round.

Not next: another setting of the search read alone among four, more recorded decisions for the head, another arm of the raw PPO recipe, or a gauntlet started before its games are counted.

**The owner's direction for the search**, to be built and read in this order of cost:

- **A candidate is an idea, not a size of one.** Each slot holds a different choice; how much is settled inside it.
- **A placement is one decision.** It has no dice in it, so the bot weighs the final boards it can make with the armies it has, as the rule bots' planners do, and plays the best, never one bucket at a time. Attacks stay step by step, because each battle's dice are news.
- **The net's vocabulary is coarser than a person's** (three amounts for everything, a rule for the card set), and a strong bot works round it by chaining steps. The search can try moves the net can't say (an exact move-in, a blitz stopped at a chosen number): if they win more, the next net is given a richer vocabulary.
- **A tree against repeats at equal cost**: branch again at the bot's own next decision, read beside more rollouts on the same rows, alone and in numbers, since the two mixtures disagreed about rollouts.
- **A won game is finished**: learned-v4's first choice is the plain likeliest entry, not the weigh-ends pick, and from the two logged won positions it ends the game in 13 and 8 of its turns, as learned-v3.1 does in 12 and 7 (`lookahead-v1.md`, "Where it stands").

**The owner's rulings that bind this line.** A new seat is a step a player would feel, and seating is his. A sooner win is the better win: of two bots that win as often, the one whose games end sooner is the better bot, so a version's games are read for their length beside its win share. A bot that searches is built in Rust, not TypeScript. The budget is free compute only, and the host's monthly allowance of function CPU is read from its usage in play, never assumed to be a limit a seat must fit. Rehearsals and training are both fine on Colab's free tier (`docs/colab.md` has the clause and its cost). Quota within those limits is the session's to spend.

## The readings behind it: the search, the teacher and the key

What "Where the line stands" rests on, each reading with the prediction written before it. Its figures up to q1 were re-derived by a second reader who was given the run folders and not the account of them, and what that reader found wrong was put right.

**The plateau is real, for one thing: a raw net trained by this PPO recipe.** Every candidate since d4-500 (the rungs, the league's arms, the average, the reward, the credit, the outcome targets, the cap's score, the graph inputs, the larger net on two substrates and two seeds) reads 17% to 30% alone among four d4-500 at its most likely move, where a seat needs about 37% and as much four against one. The highest, g0-300, was level four against one and read under learned-v3 on the field. Against rule-v7.1 the four candidates read (+421 to +457) sit within a standard error and a half of learned-v3's +447 ± 18.

**What a lookahead finds in the raw net.** 500 searched decisions of d0-300, from 101 games of one shard of e2's recording, were searched again at 48 rollouts a candidate (`runs/readings4/rep_analyze.py` on `rep-e2.pt`, local). Intervals are 95%, by bootstrap over games:

| | |
|---|---|
| The net's first choice against its next two | no better on average: a rival reads better at half of them, and the first is the best of the three at 38% of decisions, where chance is 33% |
| Decisions where a rival is truly better by more than 0.02 of a game's score | 6.4% [2.6, 8.3]; by more than 0.05, 1.3% [0.2, 3.6] |
| Where the gain is | nothing is at stake at about 60% of searched decisions, and the top fifth carry 85% [77, 92] of it: about a dozen corrections a game of 0.03 to 0.04 each. The tail rests on 10 to 25 decisions, so a rare larger error can't be excluded |
| What picking the best of the three is worth | at least 0.0052 [0.0035, 0.0070] a searched decision, which is what 24 rollouts and no margin keep on rollouts they didn't choose on. The third candidate adds more than the second, so three is not where it ends |
| What the search at 6 rollouts and a margin of 0.02 keeps | 0.0035 [0.0021, 0.0050] |
| One rollout's noise on the gap between two candidates | 0.065 at the median, 0.125 root mean square; the candidates' shared dice remove about a sixth of it |
| The search at 6 rollouts overrules | 30.6% [28.0, 33.3] of decisions, where it would overrule 27.6% if every candidate were worth the same. 18% [12, 27] of its overrules are true by the margin, and a second search repeats one 32% of the time, where noise alone gives 18% |
| The nets distilled from those overrules (e2, e2b), read on the 48-rollout scores | 0.0001 and −0.0001 a decision over the net they started from |

So among its own three best moves the net's order says almost nothing, and what a lookahead adds is a dozen modest corrections a game. They add up to the search's readings in games: a lone searcher made 48 searched decisions a game on s2-2-150 and 136 on b1-100, and its win shares there (30.8% [28.0, 33.7] and 40.8% [37.8, 43.9] alone among four of its own raw net) come to 0.0034 and 0.0023 a decision, inside the interval above. Policy gradient hasn't found these corrections because it can't see them: it meets a position once, with one move, and the gaps between a net's best moves are a third of one rollout's noise or less. No change to the reward, the league, the inputs or the size bears on that, and none moved it.

**Two levers fit this, and the record hasn't told them apart.**

- **The lookahead at the table**: the net plays through its search. It needs nothing learned, and it costs 440 to 540 rows of the net a searched decision, at three or four searched decisions a turn.
- **The lookahead as the teacher**: the net is trained on what the search sees, and plays alone as it does now. The e-runs are no reading of this: their labels were wrong four times in five where they differed from the net, so a perfect fit of them plays the net's own move. It needs targets that are right where they differ, and it needs the gaps to be something a net can learn from the position at all, which nothing has measured.

If the gaps can be learned, the second gives a raw net the step at no cost in play, and the first then stacks on it. If they can't, only the search at the table has it. q1 below reads which.

**What isn't read about the search as a bot.** Its two finished game readings are both alone among raw copies of the searcher's own net, which is the opponent its rollouts model, and one of them is under a seat's step. It has never been read four against one, which a seat's bar asks, nor against an opponent its rollouts don't model: an exploiter shows a share alone among four can be bought by learning one frozen net (xd0: 41% alone among four d4-500, 64% four against one where par is 80%). S1's 38% on d4-500 is the 43 wins among the 111 games that had ended when it stopped, with 143 still playing, so it is no reading of size. And the last seat's step of about 190 on a reading of this kind measured 69 on the ladder. A seat is judged where seats are: both mixtures, opponents outside the searcher's own model, and the harness.

**Why the searching bot is built in Rust** (the owner's ruling: a bot that searches is not built in TypeScript). One decision of the net takes 119 ms on the TypeScript export, and a searching seat asks for 50,000 to 300,000 of them a game: hours a game, where the same arithmetic (about 41 million multiply-adds a decision) is a few milliseconds in compiled code. The native crate already had what the search stands on: the engine, exact against the reference; the worlds a seat may build from its view (`native/src/sim.rs`); native-v2's reply search; games on Actions; and the seam that seats a native bot at the TypeScript harness's tables (`serve.rs`, `eval/native/`). One crate, two builds: native for measuring, on the laptop and Actions, and WebAssembly for playing, in the server's function or on the player's device (the Oracle machine, at one core and a gigabyte, can't carry it). The two builds must make the same move, so the pass keeps one order of sums on both. The seated bots stay as they are, frozen in TypeScript; their tables in a gauntlet run at their speed. `ideas/lookahead-v1.md` is that bot's doc.

**q1, on the eGPU.** e2's recording holds 605,896 searched decisions of d0-300 (1.14 million samples with the decisions its search skipped), each with its three candidates' mean scores over 6 rollouts: too noisy to copy a choice from, and enough to fit a function to, since a fit averages the noise across positions as a value head does across games. A small head on d0-300's frozen trunk (the acting seat's token, the candidate's territories' tokens and the candidate's own features in, the candidate's score out) is fitted to every candidate's recorded mean, with the 101 games of the 48-rollout key held out, and its pick among the three candidates is read on the key.

| # | Prediction | Confidence |
|---|---|---|
| 76 | The head's pick gains 0.002 a searched decision or more over the net's first choice on the 48-rollout key (the 6-rollout search itself keeps 0.0035; e2's distilled net 0.0001) | 50% |

What follows. 76 holds: what the lookahead sees can be learned, and step 3's teaching run is planned before any bot is built round a search. Under 0.001, with the head fitting its training games no better than the held-out ones: the frozen trunk doesn't carry what the gaps depend on, and the fit is repeated with the trunk trained as well before the lever is closed. Between the two: the key is too small to say, and it is grown (a few thousand decisions at 24 rollouts, which the eGPU plays in one batch) before anything is decided on it.

**q1 read: what the lookahead sees can be learned from the position, and this fit is short of data.** `python -m riskgpu.selfplay.qfit` (kept in the package), 13 seconds on the eGPU, its outputs in `runs/readings/q1/`. The head was fitted on 484,152 searched decisions and read two ways: on the key, and on 62,769 held-out decisions in 103 games, where the pick's gain is its recorded mean less the first choice's. Those means are noisy and they are unbiased for a picker that never saw them, so the held-out reading is far the sharper of the two.

| Head | Picks a rival scored above the first choice by | Overrules | Held-out gain a decision | On the key |
|---|---|---|---|---|
| the trunk's tokens | anything | 59.6% | +0.00058 [0.00023, 0.00094] | +0.0025 [0.0007, 0.0043] |
| | 0.005 | 17.3% | +0.00058 [0.00037, 0.00079] | +0.0019 [0.0007, 0.0032] |
| | 0.010 | 7.6% | +0.00052 [0.00037, 0.00067] | +0.0008 [−0.0003, 0.0021] |
| no tokens: the move's kind, its amount and the policy's own probabilities | anything | 44.6% | +0.00032 [0.00004, 0.00058] | +0.0013 [0.0000, 0.0026] |
| | 0.005 | 0.2% | +0.00001 [−0.00002, 0.00004] | 0 |

Its data curve, at 0.005 on the held-out games, beside the share of the recorded gaps' variance it explains there:

| Decisions fitted | 30,000 | 60,000 | 121,000 | 242,000 | 484,152 |
|---|---|---|---|---|---|
| Held-out gain | −0.00029 | −0.00009 | +0.00026 | +0.00027 | +0.00058 |
| Explained, held out | −2.1% | −0.6% | +0.5% | +0.7% | +1.1% |

76 **held on its letter** on the key (0.0025 with every rival picked) and the size it read there is not the one to believe: the held-out games, with over a hundred times the decisions, read 0.0006. The key is 500 early decisions of 101 games and reads high. What stands: the head learns something real (its interval is clear of zero on each half of the held-out games), and part of it from the board: a head without the trunk's tokens gets about half as much when it may pick any rival it scores higher, and nothing once it must clear 0.005, where the full head keeps its gain. At this much data it keeps about a quarter of what the 6-rollout search keeps on the larger key (0.0024). Its curve has only begun to rise: nothing under 100,000 decisions, level from 121,000 to 242,000, twice as much at 484,152, on one seed a size. It explains 6.9% of the gaps' variance on the games it was fitted on and 1.1% on the others, so it is short of data, not of a signal to find. A smaller head and a heavier weight decay read the same. The thresholds, the epochs and these variants were all read on the same held-out games, a mild selection the intervals don't carry.

What follows. The teacher is a real lever and, on this much data, a small one. This fit had 8.7 million rollouts. In the one setting tried, a copy of the trunk trained beside the head (`--features trunk`, four epochs, the trunk at a rate of 3e-5), the held-out gain reads the same, 0.00054 [0.00037, 0.00073] at 0.005 and 0.00071 [0.00045, 0.00102] with every rival picked, at 1.35% of the gaps' variance explained. How far more rollouts go is what the curve on five seeds, below, was run to read; the head explains about a hundredth of the gaps' variance where the labels' noise leaves 14% to 26% of it to explain. Spreading the same rollouts thinner over more positions is worth little: by the key's variances (a true gap's root mean square 0.020 to 0.029, one paired rollout's noise 0.121), 2 rollouts a candidate in place of 6 buy 10% to 20% more a rollout. Meanwhile the search at the table keeps four times what this head does.

**The curve on five seeds a size.** The same fit at four sizes, five seeds each, read on all 121,744 held-out decisions (204 games, the same for every fit), in thousandths of a game a searched decision (`runs/readings/q1/seed<seed>-n<size>.json`, a few minutes on the eGPU). A seed draws the size's decisions, nested from one size to the next, and starts the head and its batches; at the full size every seed fits the same decisions.

| Decisions fitted | 60,000 | 121,000 | 242,000 | 484,152 |
|---|---|---|---|---|
| Held-out gain, every rival picked: the five seeds' mean | −0.11 | +0.30 | +0.48 | +0.62 |
| The seeds' spread (sd) | 0.10 | 0.15 | 0.10 | 0.06 |
| The same at the 0.005 threshold | +0.11 | +0.37 | +0.46 | +0.62 |
| At 0.010 | +0.19 | +0.32 | +0.44 | +0.59 |
| Explained, held out | −0.4% | +0.4% | +0.6% | +1.1% |

The gain rises with the data by more than a seed moves it at every threshold (from the smallest size to the largest, nine to fourteen of the seeds' standard errors), and no plateau shows. Its shape is not settled. A doubling adds 0.41, 0.18 and 0.14 with every rival picked (the first a recovery from below zero), 0.26, 0.09 and 0.16 at 0.005, and 0.13, 0.12 and 0.15 at 0.010: a straight line in the data's logarithm and one slowly flattening can't be told apart. The last doubling alone is two to three standard errors, and one seed gained nothing from it.

A second reader, given the files and not this account, extended it three ways: a straight line through the three largest sizes; increments that shrink by a quarter to a half each doubling; and through the variance explained, which the gain follows as about 5.8 times its square root. Twice the data reads 0.73 (0.60 to 0.90) and eight times 0.95 (0.70 to 1.30). The 6-rollout search keeps 2.63 [2.22, 3.03] on the key with no margin; only the straight line reaches it, eleven to sixteen doublings on. So the curve can't say what would match the search, only that eight times e2 falls well short of it.

What weakens the curve. Every fit ran eight epochs at a batch of 16,384, so the sizes took 32, 64, 120 and 240 steps and the small fits are under-trained: it mixes data with training. One set of held-out games reads all twenty fits, and its own sampling error (0.13 to 0.25) is in no seed's spread. A seed's sizes are nested and share their starting weights, so these are five curves, not twenty points. With every rival picked, a head with no view of the board gained 0.32 on the one seed it was fitted, so only the thresholds' rows show a reading of the position. And the variance explained has a ceiling near 19%: four fifths of a 6-rollout gap's second moment is noise. The single-seed curve above had read the last doubling as twice what these five seeds do.

**The head as a picker, in games.** What the curve can't say is what a gain a decision is worth in wins. So the head is seated with no search: d0-300 plays its first choice unless q1's head, fitted on all of e2, puts another of the recording's three candidates more than 0.005 above it, at every reinforce and attack decision the recording would have searched. It is read alone among four raw d0-300 at 5 players, cap 350, 2,048 games, every raw seat at its most likely move, on the eGPU. The same seat with a threshold nothing clears is the raw net and reads par, which checks the table.

| # | Prediction | Confidence |
|---|---|---|
| 84 | The picker's share is above par clear of its interval; and 22% or more, half of what its quarter of the search's gain a decision gives if wins follow in proportion (the tool's search kept 2.4 thousandths a decision and read 35.8% in games, so 0.6 gives 24%) | 60%; 45% |

What follows. Both hold: a gain a decision on held-out games shows in wins about in proportion, the seeded curve's sizes can be read as wins, and a bulk recording is costed and briefed (plan step 3). The first holds alone: the gain is real and under half its proportion, and a recording is costed against that. Neither: the teacher is closed on this recipe.

**84 read: both held, and the gain in wins is about in proportion.** `search.py --head` (the head scores the candidates in place of the rollouts, its rows built by the function `qfit.py` fits with; `runs/readings/p84-head-picker/`), seed 1's head on all of e2, in bf16 as e2 was recorded, both runs on the same 2,048 deals:

| | Wins of decisive | Share | Capped |
|---|---|---|---|
| The picker, threshold 0.005 | 445 of 2,016 | 22.1% [20.3, 23.9] | 32 |
| The same seat with a threshold nothing clears | 371 of 2,017 | 18.4% [16.8, 20.1] | 31 |

The picker overruled 18.9% of the 257,209 decisions it considered (17.2% on qfit's held-out decisions). The control overruled none, and on 64 of the deals ended every game in the raw net's final state, so it is the raw net; it reads under par by nearly two of its standard errors, which five identical seats should not, and no cause was found (the lone seat sat in three of the five seats one game more than in the other two). Against par the picker is 2.1 points up; against its own control on the same deals, 3.7 (standard error 1.3 as if unpaired). Proportion asked for 4: the search's 2.4 thousandths a decision read 15.8 points over par, and the head's 0.65 [0.50, 0.81] on held-out decisions is 27% of that. The head's picks agreed with qfit's on 19,981 of 20,000 held-out decisions rebuilt through the play path.

**A recording of t4c at three times e2's size, made in a night.** 84 says a head's gain a decision shows in wins, so what more data buys is worth a night. `python -m riskgpu.selfplay.bulk` records what `record.py` does (every seat t4c's average, every seat searching three candidates by 6 rollouts and playing the search's choice, as e2 was made) with about 2,048 games in step, a finished game's slot refilled at once: the same search, its rollouts batched tens of thousands at a time, about 250,000 searched decisions an hour on the eGPU where e2's run made 7,000. With every game in the pool from the start it records `record.py`'s recording bit for bit (4,430 searched decisions, every field), and a run stopped and resumed records each decision once. The night's run is `runs/search-records/t4c-a/` (deals of its own, seed 2), stopped after eight and a half hours; its games held out are every fifth, as e2's.

| # | Prediction | Confidence |
|---|---|---|
| 85 | A head fitted as q1's on t4c-a, five seeds a size, read on its held-out games at a threshold of 0.005: the mean gain rises with each doubling from 242,000 to 968,000 decisions; and at 968,000 it is 0.75 thousandths a searched decision or more (d0-300's curve, extended as a straight line in the data's logarithm, reads 0.77 there) | 75%; 45% |
| 86 | The full-size head as a picker with no search, alone among four raw t4c, 2,048 games beside its control on the same deals: 4 points or more above the control (84 read 3.7 on a third of the data) | 50% |

What follows. Both of 85 hold: data buys this gain steadily, a week of Kaggle's hours at this rate records about ten times e2, and the next step is that recording and a net taught from it. 85's first half fails (flat from 484,000): this fit is spent whatever the data, and what is taught changes before more is recorded (the policy itself, or labels of more rollouts). 86 reads what the larger head is worth in wins on the net that is seated.

**85 and 86 read: the curve rises on t4c, and its picker shows little in games.** The eGPU dropped off its link six and a half hours into the recording (the run died on the garbage its last step read; nothing was written after its 08:07 save). t4c-a holds the 1,231 games that had ended, 689,020 searched decisions, 550,976 of them in the 988 games fitted and 138,044 in the 243 held out; the 1,197 games under way are in its `place.pt` and go on with `--resume --hours 0` when the card is back. The games that had ended are the shorter ones, so this is not e2's kind of sample, and the fit and the picker were run on a rented A10 on Modal (30 cents; `runs/readings/q2-t4c/`), where the same fit of e2 reads as the eGPU's to the fourth digit of the variance explained.

| Decisions fitted | 60,000 | 121,000 | 242,000 | 484,000 | 550,976 |
|---|---|---|---|---|---|
| Held-out gain at 0.005, thousandths a searched decision (mean of five seeds, their spread) | 0.39 (0.11) | 0.74 (0.06) | 0.91 (0.07) | 1.09 (0.04) | 1.07 (0.07) |
| Gaps' variance explained, held out | −0.5% | 1.3% | 2.0% | 2.8% | 2.9% |

85 **held as far as the recording goes**: each doubling from 121,000 adds 0.17 or 0.18, the pace d0-300's curve had, at a level nearly twice d0-300's (0.62 at 484,152), and 0.75 is passed at 242,000; the 968,000 it named was not recorded.

86 **failed**: the full-size head as a picker, alone among four raw t4c, won 446 of 1,907 decisive games, 23.4% [21.5, 25.3], where its control on the same deals won 412 of 1,888, 21.8% [20.0, 23.7]: 1.6 points over, with a standard error of 1.4, where 4 were asked (141 and 160 of the 2,048 games capped at 350). So on t4c a head worth 1.1 thousandths a decision on held-out search games is worth one or two points in wins, where d0-300's at 0.65 read 3.7: taken together the two pickers gain about 2.6 points, some 25 Elo, and proportion does not hold from one net to the other. The held-out decisions come from games where every seat plays the search's choice and, here, from the shorter games; a picker among raw nets meets other positions.

What follows: a small head fitted to recorded searches is real and small in wins on either net, and more recorded data moves its gain a decision without yet showing in games. The recording is not scaled up on this recipe. What is taught changes first (the net's own policy and value trained toward the search's results, on the positions it will play), tried small, before a week of hours is given to it.

**Two things the older record reads as closed.**

- **A league of strong nets.** k3's reading, that the league's weak opponents hold the policy up, was taken on the trainer before its bootstrap was repaired, in a league of two anchors and the run's own snapshots, and has not been repeated. In t4c's last fifty iterations 38% of all seats are greedy and GD's personas, which win one seat in a hundred, 9% the two old anchors, and 18% the run's own snapshots: a table of four strong opponents, the panel's table, is under one training table in a hundred. The value head carries that league: among its equals d4-500's value reads about 0.2 above the outcome through the middle of its range (`runs/readings4/value/calibrate-d4-500-mirror.log`). On the repaired trainer this arm is untested.
- **How long a search's reading takes.** S1's nights went to the clock nets' late game, where a rollout of one round is hundreds of steps: its leading game's first 350 player-turns took an hour and its next 250 about six more, and at twelve hours 143 of its 256 games were still playing. With the cap at 300 to 350 a reading is an evening's (prediction 73: under two hours for 512 games at 6 rollouts on an A10; 4.4 hours for 384 games at 24 on a T4). A larger batch is cheaper a row: p70 ran 5,700 rows of the net a second at 512 games with one searcher a table, and the key's build 23,400 with 24,000 copies at once. How much more a reading's games or rollouts cost at a reading's size is not measured. A timing first taken for it (the same 12 player-turns at 1,024 games in 1.27 times the 128-game time, and 24 rollouts in 1.08 times 6) was of runs so short that their start-up was most of them; by their own marginal cost a row, 1,024 games at 24 rollouts would take about twice as long as 256 at 6, not the same.

**The search on today's nets: p70 to p73.** The searcher is t4c's average at 200 (`runs/selfplay/t4c/ema100-200.pt`), three candidates, alone among four raw nets at their most likely move, the cap at 350 player-turns (300 against d4-500, whose clock then counts down from 300).

| # | Prediction | Confidence |
|---|---|---|
| 70 | p70: at 6 rollouts, alone among four raw t4c, the search wins 30% or more of decisive games; and 37% or more, a seat's step | 75%; 45% |
| 71 | p71: alone among four raw d4-500 the search reads above the same seat playing raw on the same deals (p71-raw) by more than the two intervals' overlap; and 35% or more | 70%; 50% |
| 72 | The search overrules t4c's first choice at 25% to 35% of searched decisions, as on every net before it | 80% |
| 73 | p70 and p71 each finish 512 games inside two and a half hours on an A10 | 65% |
| 74 | p73: at 24 rollouts the search reads 3 points or more above p70's 6 | 50% |
| 75 | p72: with the rollout ended at the searcher's own turn's end, at 24 rollouts, the search keeps half or more of p73's gain over par | 35% |

What follows. 70 and 71 hold: a gain is there on today's nets, against a net the search doesn't model as well as its own; the line goes on to q1 and to the readings a seat is judged on (four against one, opponents outside the line), not to a seat. 70 holds and 71 fails: the gain leans on the search modelling every opponent as itself, and it is read with the opponents' own net as the model before anything is built. 70 fails under 25%: what the search gains a decision doesn't add up in games on today's nets, and the repeat reading is taken on t4c itself before anything else. 70 between 25% and 30%, or failing while 71 holds: nothing is concluded, and the reading is taken again at more games and two dozen rollouts. 75 holds: the short rollout is the play-time search's first candidate; it fails: the value for another seat's view is fitted to every seat's real outcome before the short rollout is read again.

What these five readings can't carry, set down before any is read. At 512 games a share is known to about four points, so 30% and 37% are not told apart, and 74's three points and 75's half lie inside the noise of a difference between two such readings: they are read as directions. 72's "as on every net before it" is wrong for d4-500, which S1's search overruled at 14.4% of its decisions. The cap of 300 makes d4-500 an opponent other than the seated one, whose clock counts down from 600; p71's raw control read 15.5% [12.2, 19.3] there with 111 of its 512 games cut, where the same pair at a cap of 600 reads 26.5%. And all five are one mixture, among two nets of one line.

**p70 and p71 read: the search's gain is there on today's best net, and against a net it doesn't model.** 512 games each on an A10 in bf16, the searcher alone among four raw nets at their most likely move (`runs/readings/p70-t4c-own`, `p71-t4c-d4`, `p71-t4c-d4-raw`):

| The searcher is t4c's average, three candidates, 6 rollouts | Wins of decisive games (par 20%) | Elo a seat, by the Luce reading | Cut at the cap | Overrules |
|---|---|---|---|---|
| among four raw t4c, cap 350 | 35.8% [31.7, 40.2] of 483 | +139 [+107, +172] | 29 of 512 | 18.7% |
| among four raw d4-500, cap 300 | 31.4% [27.2, 35.9] of 433 | +105 [+70, +140] | 79 | 19.4% |
| the same seat playing raw among four d4-500, cap 300 | 15.5% [12.2, 19.3] of 401 | −54 | 111 | |

- 70 **held** at 30% and **failed** at 37%, on a reading that can't tell the two apart: 37% lies inside its interval.
- 71 **held** on its first half, with no overlap at all: sixteen points over the raw control at the same table, about 160 Elo a seat, as large as against its own kind. Its second half **failed** (35% or more): the raw seat starts well under par at this cap.
- 72 **failed**: the search overruled t4c's first choice at 19% of searched decisions, not 25% to 35%. With d4-500's 14.4% that is two sharper nets overruled less than the 30% of the nets before them.
- 73 **held**: 1.87 and 1.84 hours.

What it says: on the best raw net there is, a search of three candidates and six rollouts reads about a seat's step alone among four, and nothing in it shows that gain leaning on its opponents being copies of itself: about 159 Elo over the raw seat among d4-500 (give or take 60), 139 among its own kind. That comparison is loose: d4-500 is a sibling of the searcher's net, the caps differ, and the search changed how many games were cut (79 against the raw seat's 111). What it doesn't say is what a seat's bar asks: both readings are alone among four, among nets of one line, at a short cap, and at 512 games. By "What follows", the line goes on to those readings. Four searchers against one raw net, and a searcher among an exploiter's kind, can be read on a GPU; a bot the line never met (rule-v7.1) can only be read in the harness, which is the Rust bot's first use.

**p72 and p73 read: more rollouts read higher, and the short rollout gains nothing.** 384 games each on a T4 in full precision, the searcher alone among four raw t4c, cap 350 (`runs/readings/p73-t4c-r24`, `p72-t4c-turn`):

| Three candidates, 24 rollouts | Wins of decisive games (par 20%) | Elo a seat | Overrules | Rows of the net a searched decision |
|---|---|---|---|---|
| the rollout to the searcher's next turn | 41.9% [36.9, 47.0] of 363 | +184 [+148, +220] | 11.1% | 1,335 |
| the rollout ended at the searcher's own turn's end | 17.0% [13.5, 21.2] of 359 | −35 | 10.4% | 474 |
| (p70: 6 rollouts, to the next turn) | 35.8% [31.7, 40.2] of 483 | +139 | 18.7% | 374 |

- 74 **held** on the point, six points over p70 where three were asked, and is a direction, as set down: 45 Elo more, give or take 49, between two readings that also differ in precision and in games. It doesn't contradict what the repeat reading says more rollouts should do.
- 75 **failed**: 17.0% [13.5, 21.2], the point under par and par inside the interval, so in games the short rollout gains nothing and may cost. The tool's own note names one suspect: the searcher's prospects are read from another seat's view, a slot the trainer barely fits. The keys below read it further. The bot pays for the full round: about 1,300 rows of the net a searched decision at 24 rollouts.

**The night's readings on the eGPU: four against one, and the search's budget on a key of fixed positions.** The owner gave the machine until 09:00.

- **p77, four searchers against one.** Four searching t4c (three candidates, 6 rollouts) against one raw d4-500 at its most likely move, 256 games, cap 350, beside the same four playing raw on 1,024 games (`runs/readings/p77-out`, `p77-out-raw`). The four playing raw read 79.9% [77.2, 82.4] of 911 decisive, 113 games capped: par. The search was stopped at 1,438 steps with 155 of its 256 games decided, which is no reading, since the games decided first are not a sample of the rest, and it was not gone on with: lookahead-v1's four against one raw t4c (88.7% [85.6, 91.2], `ideas/lookahead-v1.md`) reads the question on the bot that would be seated. 77 is unread.
- **The key** (`python -m riskgpu.selfplay.key`): 4,000 searched decisions from e2's held-out games, d0-300's six most likely moves each, 48 rollouts a candidate to the searcher's next turn, with each rollout's value also read where the searcher's own turn ends. A search at any setting (candidates, rollouts, margin, where the rollout ends) is then read on it by drawing its rollouts from one half and scoring its pick on the other, in minutes and with no new games.

| # | Prediction | Confidence |
|---|---|---|
| 77 | p77: the four searchers read above the same four playing raw by more than the two intervals' overlap; and win 90% or more of decisive games, a seat's step in numbers | 75%; 50% |
| 78 | On the key, candidates four to six add a quarter or more to what picking the best of three is worth | 55% |
| 79 | On the key, 6 rollouts with no margin keep more than 6 rollouts with the margin of 0.02 | 70% |
| 80 | On the key, a rollout ended at the searcher's own turn's end, at 24 rollouts, keeps half or more of what the full rollout keeps at 24, for a fifth of its rows or less | 35% |

| 81 | On a second key, built with big-tpu-2c (the 128x4 copy of d4-500, whose value was fitted to every seat's real outcome as a copy's is), the short rollout at 24 rollouts keeps half or more of what the full rollout keeps: the reading 80 takes on d0-300, whose other seats' values PPO barely fits | 45% |
| 82 | p81: big-tpu-2c searching with the short rollout (three candidates, 24 rollouts), alone among four raw big-tpu-2c, cap 350, reads above par clear of its interval, where p72, the same search on t4c, read 17.0% | 45% |

| 83 | Six candidates by 6 rollouts with no margin, alone among four raw t4c, cap 350 (the setting the key says to read next): 4 points or more above the same table's three candidates by 6; and 42% or more. Not read on the eGPU: it could not finish inside the night beside p77, and lookahead-v1 plays the same arm on Actions (`ideas/lookahead-v1.md`, its predictions 15 and 16), which is where it is read: 1.1 points over three by 6, so 15 failed there | 60%; 45% |

81 and 82 ask whether p72's failure is the short rollout's or the value's it was scored with. A copy is trained on every seat's final score at every decision (`imitate.py`'s `rebuild`), so big-tpu-2c is a net of this size with exactly the value the short rollout needs, already on disk. Both hold: the short rollout works once the value is fitted to every seat, the next net is trained with that target (PPO's outcome store for every seat, not the deciding one alone), and the bot and the teaching recording both pay a fifth of the rows. Both fail: the short rollout's fault is not the value's fitting, and the full round stays.

What follows. 77's first half failing: the search's gain is a lone seat's and not a table's, and the Rust bot's four-against-one gauntlet is read before anything else is built on it. 78 holds: the bot searches five or six candidates and the teaching recording keeps six. 79 holds: the margin goes from the bot's defaults. 80 holds: the short rollout is the bot's first setting and the recording's, at five times the positions for the same rows; it fails: the value is fitted to every seat's outcome before the short rollout is tried again, and the bot pays for the full round.

**The key read: the search's budget, on 8,000 fixed positions.** Built in 50 minutes on the eGPU beside p77 (69.8 million rows of the net at 23,400 a second; `runs/readings/key-e2/`). A copy plays 29.0 rows to the searcher's next turn and 6.5 to its own turn's end. What each setting's pick gains a searched decision over d0-300's first choice, in thousandths of a game's score, scored on rollouts the setting never saw:

| Candidates | 2 rollouts | 6 rollouts | 24 rollouts | Rows a searched decision at 6 |
|---|---|---|---|---|
| 2 | 0.66 | 1.23 | 1.77 | 348 |
| 3 | 1.58 | 2.63 [2.22, 3.03] | 3.84 [3.39, 4.32] | 523 |
| 4 | 1.95 | 3.22 | 4.78 | 697 |
| 5 | 1.97 | 3.59 | 5.32 | 871 |
| 6 | 2.22 | 4.09 [3.60, 4.61] | 5.99 [5.42, 6.62] | 1,045 |
| 3, with the margin of 0.02 (the tool's default) | 1.60 | 2.43 [2.08, 2.83] | 3.35 [2.89, 3.80] | 523 |
| 3, the rollout ended at the searcher's own turn's end | −1.12 | −1.25 | −1.30 [−1.86, −0.74] | 117 |
| 6, the rollout ended at the searcher's own turn's end | −3.20 | −3.40 | −3.44 [−4.28, −2.68] | 234 |

- 78 **held**: at 24 rollouts six candidates keep 5.99 where three keep 3.84, over half as much again, and the sixth still adds as much as the fifth. The net's fourth to sixth choices hold moves better than its first three.
- 79 **held**: on the same positions the margin costs 0.16 [0.09, 0.24] at three candidates by 6 rollouts and 0.49 [0.38, 0.60] at 24 (the second reader's paired differences), and nothing at 2 rollouts. It throws away more good overrules than bad ones.
- 80 **failed**, as p72 did in games: scored at the end of the searcher's own turn, the search's pick is worse than the net's first choice, and worse the more candidates it has to go wrong on. The short rollout costs 22% of the rows and is worth less than nothing with this net's value.

What the table says about spending rows. From about 18 rollouts a decision up, a search is better widened than deepened: at about 1,045 rows a decision six candidates by 6 rollouts keep 0.83 [0.50, 1.17] more than three by 12, and at about 2,090 six by 12 keep 1.41 [1.05, 1.79] more than three by 24, on the same positions. At 12 rollouts a decision the two are level (six by 2, 2.22; three by 4, 2.21). The gain is in few decisions: at three by 6 a hundredth of them hold over a third of it, a twentieth three quarters, and the other three quarters of the decisions lose a little between them. Attacks carry 71% of it, and a game's first third twice its last. The one pair of settings read on the key and in games (three candidates at 24 rollouts against 6: 1.38 times as much on the key, 1.32 times the Elo, the second known only to between 0.9 and 1.7) doesn't contradict the key's scale and can't confirm it. So the setting to read next in games is six candidates, 6 rollouts and no margin: twice the default's rows for about 1.7 times its gain on the key. What the key can't say is what any of it is worth against opponents the net doesn't model: its scores are d0-300's own value after a round of d0-300's own play.

**The second key read: a value fitted to every seat takes the harm out of the short rollout, and leaves it nothing to gain.** big-tpu-2c on 3,000 of the same held-out positions, six candidates by 24 rollouts (`runs/readings/key-e2-copy/`; a copy plays 26.1 rows to its next turn, 5.3 to its own turn's end):

| big-tpu-2c, thousandths of a game a searched decision | Three candidates | Six candidates |
|---|---|---|
| the full rollout, 12 rollouts | 6.66 [5.51, 7.85] | 12.63 [11.21, 14.25] |
| the rollout ended at its own turn's end, 12 rollouts | 0.30 [−0.92, 1.68] | 0.47 [−1.20, 2.10] |
| the same with the margin of 0.02 | 0.58 [−0.77, 1.81] | 1.01 [−0.49, 2.49] |

81 **failed**: the short rollout keeps under a tenth of the full one's gain, and its interval holds zero. Where d0-300's value chose worse than no search, this net's chooses no worse; the two nets differ in more than how their value was fitted (one is a copy, with the clock; the other was trained on by PPO), so which difference takes the harm out isn't shown. Neither finds what the full rollout finds. One reading of that, a guess until a reading in games bears it out (p81): what separates a net's best moves shows only after the other seats have answered. A key scores a pick by the full rollout's own value, so here the full rollout is judged on its own terms. (The two keys' levels aren't to be compared, only each key's rows with each other: these are another net's positions.)

**The remote batch: the teaching arms, and rollouts in numbers on the GPU.** Two questions that need a GPU and no new code, on Kaggle's and Modal's idle hours.

The teaching arms are step 4's: t4c trained on t4c-a (1,454 games) by `distil.py --init` with `--vf 0`, once toward `--target completed-q` (t4c-cq) and once toward the search's pick (t4c-hard, e2's recipe on this net), each then read by `pairs.py` at 4,096 games against t4c, alone among four and four against one, every seat at its most likely move. In full precision, as a T4 trains.

The rollout arms put the bar's missed mixture on the GPU: four searchers (three candidates, the `own` leaf) against one raw t4c at its most likely move, at two rollouts, at six, and with the GPU search's sequential budget (`--r 2 --r-max 6 --z-stop 1.5`: rounds of two more rollouts while the best rival's gap is under 1.5 standard errors). That budget is not the readers' budget by stakes: it spends where the evidence is thin, where theirs spends where a first pass shows a gap. It is the one adaptive budget already built, so it is read first. Each arm's rows a search are in its output, so the arms are compared at their cost.

| # | Prediction | Confidence |
|---|---|---|
| 87 | t4c-cq keeps under 0.5 thousandths a searched decision held out, and alone among four t4c reads inside 20% give or take 2 points | 65% |
| 88 | t4c-hard reads no better than t4c-cq alone among four: their intervals overlap | 75% |
| 89 | Four searchers against one raw t4c: six rollouts read 4 points or more above two, the two pushes together | 60% |
| 90 | The sequential budget reads at least half way from two rollouts to six, at under two thirds of six's rows a search | 35% |
| 91 | t4c-b, the JAX recorder's first session on Kaggle's TPU (t4c's search on itself, shards of 4,096 games, seed 3, up to 16,384 games): at least one shard comes home | 50% |

What follows. 87 fails upward (0.8 or more held out, or above par clear of its interval): one round can be put into the net, and the next run is a second round recorded on the taught net. 87 holds: the arm with the head's pick as its label is the last form of this teacher worth a fit. 89 fails: the gain of rollouts in numbers is the opponent's (learned-v3.1 in the crate), not the rollouts', and the six-rollout seat is read again before it is built for. 90 holds: a budget by evidence goes into the crate before the tree or the player's device. 91 holds: a week's TPU hours record about ten times t4c-a, and the shards join t4c-a for whichever teaching arm holds. 91 fails: the session's log names the fault (a compile on Kaggle's libtpu is the usual one), and the recorder is rehearsed on Colab's chip before it is pushed again (`docs/colab.md`).

**87 and 88 read: the completed-q target teaches t4c nothing, and the hard target's two points are unrepeated.** Both arms fitted t4c to t4c-a, 291 of its games held out. Their first reading (`runs/readings/t4c-cq`, `t4c-hard`, 2,048 games a mixture) had the arm at its most likely move and raw t4c's seats sampling theirs, which is `pairs.py` without `--anchor-argmax`. A net at its most likely move beats its own sampling copies whatever it was taught, so every arm was read again with every seat at its most likely move, beside a control (`runs/readings/ctl`, `cqa`, `hda`, `cq3`, `cq4`, `cq6`, `cqv`, `t4v`): one Kaggle T4 session in full precision, 4,096 games a reading and 16,384 for cqa, pushed from the branch `claude/kaggle-bulk-tool`, which makes `bulk.py` a Kaggle reading tool (`docs/kaggle.md`), so a session can record a search at the eGPU's batch sizes, teach on it and read the result as one chain. Its predictions were written before it ran:

| # | Prediction | Confidence |
|---|---|---|
| 92 | ctl: raw t4c at its most likely move, alone among four sampling t4c, reads 21.5% or more: the first table's shares are the pick's edge, not the teaching's | 60% |
| 93 | cqa: t4c-cq reads level with raw t4c, both intervals holding par | 65% |
| 94 | b5 (`bulk.py` recording t4c's search on itself on a T4 for ten hours, seed 5, 1,024 games in step) brings home 200,000 searched decisions or more | 55% |

| Reading | Alone among four (par) | Four against one (par) | Capped |
|---|---|---|---|
| Against sampling t4c: raw t4c, the control (ctl) | 21.5% [19.8, 23.4] of 2,038 (20%) | 81.0% [79.3, 82.7] of 2,033 (80%) | 10, 15 |
| t4c-cq (`--target completed-q`) | 22.0% [20.2, 23.8] of 2,030 | 82.6% [80.8, 84.1] of 2,034 | 18, 14 |
| t4c-hard (`--target hard`) | 22.3% [20.6, 24.2] of 2,033 | 81.5% [79.7, 83.2] of 1,995 | 15, 53 |
| Against t4c at its most likely move: t4c-cq (cqa) | 19.8% [19.0, 20.7] of 8,131 | 79.9% [79.0, 80.7] of 8,127 | 61, 65 |
| t4c-hard (hda) | 22.2% [20.4, 24.0] of 2,027 | 81.4% [79.7, 83.1] of 1,961 | 21, 87 |
| t4c-cq at 3 players (cq3) | 33.3% [31.3, 35.4] of 2,016 (33.3%) | 67.2% [65.1, 69.2] of 1,988 (66.7%) | 32, 60 |
| t4c-cq at 4 (cq4) | 23.9% [22.1, 25.8] of 2,033 (25%) | 74.8% [72.8, 76.6] of 2,005 (75%) | 15, 43 |
| t4c-cq at 6 (cq6) | 17.9% [16.2, 19.6] of 1,999 (16.7%) | 82.8% [81.1, 84.4] of 2,002 (83.3%) | 49, 46 |
| Against d4-500 at its plain most likely move, learned-v3's pick: t4c-cq (cqv) | 27.1% [25.1, 29.1] of 1,925 (20%) | 84.3% [82.7, 85.8] of 2,009 (80%) | 123, 39 |
| raw t4c (t4v) | 26.2% [24.2, 28.2] of 1,912 | 84.1% [82.4, 85.6] of 1,986 | 136, 62 |

- 87 **held**: t4c-cq keeps 0.4 thousandths a searched decision held out [0.3, 0.4], and against t4c it holds par in both mixtures at every table of 3 to 6.
- 88 **held**, narrowly, and the hard target is the arm with something in it: alone among four its interval clears par by 0.4 points and overlaps t4c-cq's by 0.3; four against one it holds par, and its tables cap 5.4 times as often as t4c-cq's there. By a test of the difference it reads 2.3 points [0.3, 4.3] over the completed-q arm alone. Held out it plays the search's move at 13.6% of the decisions the search overruled, where t4c-cq does at 7.8%. Two points alone on 2,027 games is a reading to repeat at cqa's size before anything is built on it.
- 92 **held**, at its mark: the control reads what the two arms read, so the first table's shares were the pick's.
- 93 **held**.
- 94 **held**: b5 brought home 923 ended games and 600,319 searched decisions in 42 shards (`runs/readings/b5/rec`, 484 MB) from ten hours of one T4: about 60,000 searched decisions an hour, a quarter of the eGPU's rate, so a week's 30 hours record about two of t4c-a. Its ended games ran 181 player-turns on average, with the long ones still under way when it stopped.
- **Raw t4c against d4-500**, every seat at its plain most likely move: +60 Elo a seat alone and +48 in numbers, a third of a seat's step in both, on a net with no lookahead. `pairs.py --weigh-ends` reaches only the checkpoint's seats, so d4-500 here plays learned-v3's pick; against learned-v3.1's own pick the crate reads 27.7% alone.

What follows. The completed-q target teaches t4c nothing on a recording of this size. What is left of this teacher is the hard target's two points, read again at 16,384 games (hd16, on Kaggle), and its amount (t4c-a, b5 and t4c-b together are about three times t4c-a) before another form of it.

**89 read, 90 unread.** Four searchers (three candidates, the `own` leaf) against one raw t4c at its most likely move:

| | Two rollouts | Six rollouts |
|---|---|---|
| Seed 1, 256 games, a Kaggle T4 (`runs/readings/knum-r2`, `knum-r6`) | 88.2% [83.7, 91.6] of 255 | 88.3% [83.8, 91.7] of 256 |
| Seed 2, 384 games, Modal's A10 (`runs/readings/num-r2`, `num-r6`) | 87.4% [83.7, 90.4] of 382 | cut at its four hours, its place saved |
| Trunk rows a search; searched decisions overruled | 130; 27% | 379; 19% |

89 **failed** by its letter, on the one push that read (the other's six-rollout arm was cut): on the same deals six rollouts read 0.05 points above two [−5.5, +5.6], an interval that holds the 4 points the prediction asked for, so the reading could not have told. Beside it the crate read 7.0 points against learned-v3.1 (188 of 199 against 174 of 199 on the same deals, standard error 2.9). The two differ by 1.7 standard errors, and one gain of 3.5 points fits both; were the gap real, four things differ between them: the engine's searcher, the bound on a turn, the precision and the opponent. So what six rollouts buy in numbers is unresolved, and the six-rollout bot is read against learned-v4 itself on the runners before anything is built for it. The sequential budget (90) was cut on both hosts before it read in wins (Modal's at 2.5 hours, about half its decisions searched; Kaggle's at the session's end): by then it had spent 13.2 rollouts a searched decision, where two rollouts spend 6 and six spend 18, so 90's cost (under two thirds of six's) is failing at 73% whatever it would read. A cut reading keeps its place (`search.json.resume.pt` beside its output) and goes on with `search.py --resume` under the arguments its key holds, on the eGPU or on Modal's next month of credit: this month's is spent to within $3 of the cap.

**91 read.** t4c-b came home with one shard (`runs/tpu/t4c-b`, 2.5 GB): 4,096 games played to their end by five searching seats (three candidates, six rollouts), 3 of them capped, 3,270,654 searched decisions, nearly four times t4c-a. 91 **held**. The shard took the session's hours (it stopped on them before the second of four), about half a million searched decisions an hour, twice the eGPU's rate, so a week's 20 TPU hours record about ten of t4c-a. Its games ran 204 player-turns on average, the first length of a table of searchers that is not cut short by a stop: a shard is a fixed set of games played out.

## The brief

1. **The goal.** The owner's ruling: a bot that masters the game, whose skill keeps rising as it is trained, until with enough training it beats any person. Not a bot better than rule-v7.1: v7.1 is the strongest hand-written bot, and the one expert who plays here beats it every time. As a measurement that goal is two curves and a judge. The first curve is strength against a fixed panel as a function of training compute, and the claim it has to keep making is that no ceiling is in sight: each doubling of samples gains on the panel by more than the interval. The second is the budget curve at play time, the same bot at several search budgets, because a bot that has mastered a game gets stronger when it thinks longer, and one that doesn't has stopped learning the game and started learning its opponents. The judge is people, the expert first, in logged games; a person reads a win share to about ±20 points in twenty games, so the panel carries the daily reading and must span up to and past the strongest things that exist here (rule-v7.1, native-v2, vulture-v1 as the model of the expert's play) and be shown to order bots as the expert's results do. The milestones (`gpu-engine.md`, and "Beyond M4" below) are rungs on that ladder; M4, better than v7.1 at every table in both mixtures, is one of them and not the goal.
2. **Who judges.** The harness (`risk:gauntlet`, on GitHub Actions for anything at v7.1's cost) is the judge of any bar that seats a rule bot. A bar among nets and the ported bots is judged on the GPU at full precision, as the Risk `CLAUDE.md` says ("A bar read on the GPU"). Every other reading on the GPU is a proxy, and which proxy orders checkpoints as the harness does is itself measured before it is trusted (stage 0). The real judge after that is people: bot-only play is blind to what they do (`rule-bot-v9.md`, `vulture-v1.md`). The expert won all six of his logged tables against rule bots, rule-v7.1's among them. At his five logged tables with learned-v2 or learned-v3 he won one (WZDD, six seats, four of them people) and a learned bot won the other four, one of them alone against three learned-v3 (59XQ). Five games read nothing by themselves, but the learned bots are the first he doesn't always beat.
3. **What exists.** More than any learner here has used:
   - **Engines.** The reference engine (TypeScript, the one real games play on; 300, 210 and 150 greedy games a second at 3, 4 and 6 players on the pool). The native engine (Rust, exact against the reference, about a hundred times the games per game; `native-port.md`). The GPU engine (PyTorch, bit-exact against the reference on every fixture, 45,000 to 127,000 decisions a second on the RTX 4070 with the training step captured as one CUDA graph; `gpu-engine.md`).
   - **Teachers.** rule-v7.1, seated, the one to beat: v6.1's planner with a search over its opponents' sampled replies, about 2.5 seconds a turn, stall-free. native-v2 with `execute`, stronger than v7.1 at every table on train seeds at a tenth of the turn time, and not yet a teacher: it stalls in mirrors because it doesn't close games out, the native line's open bug (`roadmap.md`).
   - **Learners and pipelines.** net-v1 (`bots/net-v1/`): a transformer over the board's tokens, 128 wide, 4 layers, trained by PPO on the GPU engine from random weights; its best checkpoint, sw128b-450, is better than rule-v6 one-in and one-out and worse than rule-v7.1 (−64 win Elo, outlasting it without finishing). The trainer (`gpu/riskgpu/selfplay/`), its league, its export to TypeScript with a parity test, its mixed-table ladder and its noise-scale tool. student-v1 and its distillation pipeline (`eval/distill.ts`, `bots/rule-v8/train/distill.py`): v7's placement search copied into a small net over v6's candidates, keeping about a fifth of the teacher's edge at 10⁵ labels and gaining about five points a doubling. The position recorder and a game-record recorder (`risk:gpu-fixtures`) that keeps any TypeScript bot's games as seed and moves, which the GPU engine replays move for move.
   - **The ruler.** The harness: a game a pure function of seed and seating, both mixtures at every table, the Luce par, an SPRT as a pair of one-sided tests, a ladder played to a precision, a cache, and Actions' runners sharding a run into the same report a local run prints (`docs/actions.md`).
4. **The structure.** Three to six players; stochastic (dice, the deal); mild hidden information (other hands' cards, counts public); about 1,200 decisions in a 5-player game; a factored action (1,978 main choices and an amount bucket; `gpu/riskgpu/selfplay/actions.py`); a terminal reward, the win; no negotiation. The class is the skill's "three or more players, stochastic, long horizon": no equilibrium a single policy converges to, strength relative to the population it is read in, and a stalling equilibrium a real attractor.
5. **The budget.** Nights of 6 to 12 hours, a few at a time; the RTX 4070 for training; GitHub Actions' free runners (twenty 4-core machines at once, Linux, six hours a job) for every CPU job that splits into independent games: recordings, labels, gauntlets, ladders, native games; the laptop's 14 workers only for what the workflow can't carry or must answer in minutes. The CPU work runs on Actions while the GPU trains, so neither waits for the other. The owner wants a number every morning.
6. **Done, and not done.** There is no done: a line whose strength keeps rising with the compute it is given keeps earning nights, and is seated at each milestone it passes (which needs the runtime ruling below), so players feel every step. What ends it as a finding is a ceiling that holds: a curve that no change to the improvement operator, the league or the representation lifts, read on the panel over several nights. Each stage names its own kill reading; the line stops when a confirmed cause's fix is outside the budget the owner will give, never on "it didn't improve".

## What the record settles for this line

The measurements are in `self-play-league.md`, `gpu-engine.md`, `distilled-v7.md`, `rule-bot-v8.md` and `bot-log.md`. What they add up to, in the skill's terms:

- **The ruler read a ceiling and a moving field.** Training was read against GD's personas (500 to 700 Elo below the target, won at 70 to 90%) and on ladders among the run's own checkpoints (which moved a net by about 70 Elo between fields). Progress toward the target was read only in rare harness runs of hours each. Every "held" and "failed" in the self-play record was read against one run, never against the spread between two seeds of the same recipe, which is unknown.
- **The learner never met the target's class.** The league held greedy, GD's personas and the run's own nets; the rule bots can't be batched onto the GPU, so nothing of v6's or v7's play was ever in a training game. That is a bias between the training objective and the ruler's, the cheapest explanation of "stronger among nets, weaker against the target" and untested.
- **From scratch reached the planner's class in two nights, then wandered.** sw128b went from random weights to three times par against GD by iteration 225 and to better-than-v6 at 450; after that the checkpoints scatter (375 at −3, 450 at +95, 575 at −139, 825 at −45 on one ladder). Colder updates slowed the drift without stopping it, a longer cold run wandered, the gradient's noise scale was 1.8 million decisions against steps of a few thousand, and a shaping reward on army share taught stalling within 25 iterations. A cold run read at matched samples that doesn't climb says the expected gradient isn't pointing up the ruler, and the two causes above are exactly that.
- **The value head was never read.** Its explained variance was not logged, so whether the baseline was one is unknown.
- **Imitation was named and never run.** The design's arm 2, a warm start from the strongest bot, was set aside for "from scratch first, as the owner asked". The record doesn't show the owner was told that starting from the strongest existing policy is the standard practice in every comparable system (`risk-bot-ai.md` collects the Risk record: every from-scratch self-play attempt at this game failed or plateaued, at any compute). The fork is re-presented below.
- **Distillation carries edge and climbs with data.** student-v1 beat rule-v6 at 3 to 5 players on holdout seeds (+20 Elo) and was even at 6; its full-board students were still gaining about five points of the teacher's edge per doubling at 10⁵ labels, and the breakdown-feature students had flattened at 16%. So the raw board holds more of v7's judgement than v6's terms, given data.
- **An evaluation fit on one population carries it in.** rule-v8's net beat v6's hand evaluation on held-out log loss and played worse in numbers: among copies of the recording's bots, holding back wins.
- **Search is the improvement operator here.** v7's reply search is the largest gain the project has measured (+115 to +130 Elo over its planner), native-v2's is larger again, and both are capped by their candidates: v6.1's best four placements are near-copies, so more replies sharpen a choice between alike moves and can't add a better one.

## Mastery, and what stands between it and the method

Said once, as the skill asks of any ruling that reaches past what standard practice can promise, and then built to. No Risk program has shown expert play against good people at any compute (`risk-bot-ai.md`); the systems whose strength rose with compute until it passed every human were two-player and perfect-information (AlphaZero's line), and in the multiplayer alliance game closest to Risk, pure self-play converged to play that people beat (DORA), while what reached the top of human ladders was search anchored to a model of human play learned from tens of thousands of human games (Diplodocus, Cicero). So three things decide whether this goal is reachable here, and the plan is shaped by them:

- **The improvement operator is search.** Strength as a function of compute comes from a loop in which search makes better decisions than the net and the net learns them (expert iteration); it does not come from policy gradient alone, which here reached the planner's class and wandered. The size of the net and the budget of the search are then the knobs that compute buys, and both are re-measured at every order of magnitude of data.
- **Strength is relative to the table.** A bot that masters play among bots can lose to a person who plays differently, as every rule bot did at every table. So the league and the panel carry human-style play (vulture-v1 and its successors, imitated into the GPU league once the bot is at the rule bots' class), the bot is checked against best responses trained against its frozen self (the multiplayer stand-in for exploitability), and every logged human game is data: the expert's games are the test set, and a learned model of human play is the anchor once there are enough of them (six exist; the systems above used tens of thousands).
- **The judge is slow.** People read a win share to ±20 points in twenty games, so mastery is claimed on the proxies and confirmed in logged games over months, never the other way round.

## The direction

By the skill's decision procedure (`references/assessment.md`, "Choosing the approach"): a baseline exists, the engines exist and are fast enough, and **a strong teacher exists**, so the learner starts from an imitation of it, measures the student's ceiling against the teacher's own consistency, and improves from there. The improvement operator this game has rewarded is search, and the search's ceiling is its candidates, which is what a learned policy exists to lift. So the line is **expert iteration anchored on the strongest bot**: imitate it, improve on it, put the improvement inside the search, repeat, each iteration spending more compute for more strength. The imitation is a floor and not a ceiling: the systems that passed every human started from an imitation of humans and left it behind by search and self-play. From-scratch policy gradient stops being the main line; the same trainer is stage 2's improvement step from the warm start, judged on the ruler like any other.

### Stage 0: the ruler

Before any training is read, the reading is fixed:

- **A fixed panel on the GPU**, read on every checkpoint with the same deals, sampling as the bot plays, 1,024 games each (about ±3 points), both mixtures: GD Defensive at 5 players (the floor), net-v1 sw128b-450 (the planner's class), and the imitation net from stage 1 (the target's class), through the trainer's `--pair` checks. Progress is read on this panel only; ladders among a run's own checkpoints are read within one ladder and decide nothing.
- **The harness, on a schedule.** The exported best checkpoint against rule-v6.1 and rule-v7.1 at 5 players, both mixtures, on Actions, every few hundred iterations rather than every checkpoint: hours each, so they are planned, not skipped; and once the bot is at v7.1's class, against vulture-v1 (a native bot, seated through the native seam) and native-v2, the strongest things here. Once three checkpoints have both readings, the panel is kept only if it orders them as the harness does; as the bot climbs past a panel member, a stronger one is added and the old reading kept going, so the curve stays comparable.
- **The spread between seeds.** The first run of any new recipe is a pair of seeds; a one-change run is judged against their difference, not against one run.
- **Health, every iteration**: the value head's explained variance (added to the trainer's log), KL, clip fraction, entropy, capped and stalled rates, mean turns, per-opponent in-training win share, samples per second. The recipe's health table is in the skill's `references/recipes.md`.

### Stage 1: imitation of rule-v7.1

The first night. It answers the cheapest open question with the biggest consequence: **can this observation, this network and this action space copy v7.1-class play at all?** Its product is three things at once: the imitation ceiling (the skill's cause 4 test), a warm start that plays at the target's class from its first self-play iteration, and a stand-in for the target's class the GPU league can seat, since the real v7.1 can't be batched. The plan is in "The first night" below.

### Stage 2: improve from the warm start

PPO from the imitation net, with the imitation net pinned in the league beside sw128b-450 and GD's personas, the stage-0 panel, the win reward alone, and the cold recipe pf4 settled on (minibatch 32,768 in chunks, 2 epochs, learning rate 1e-4 falling). Two seeds first, read at matched samples. Its predictions are written when it starts; its kill reading is the pair against the imitation net falling below the start by more than the interval twice, which says the update is destroying what imitation gave (the learning rate, or the league), and sends the run to the diagnosis before another night. Each night's best checkpoint is exported and read in the harness against rule-v7.1 on Actions.

### Stage 3: the net inside the search, the engine of the goal

The stage the goal lives in: the loop whose every iteration turns compute into strength, and whose two curves (strength against training compute, strength against search budget) are the goal's measurement. Two routes, decided after stage 2's first harness read, with a fork briefing then:

- **The net as the search's candidate proposer and leaf.** native-v2's search with its candidates drawn from the policy head's most likely placements instead of v6.1's top four, and its leaf valued by the value head. This lifts the one ceiling every search here has hit, runs where the native search runs, and needs a forward pass in Rust (a small transformer, straightforward) plus a seat for a Rust bot.
- **A batched reply search on the GPU engine.** Every candidate played out over sampled replies with the net in every seat, thousands of games at once, the candidate of the best mean value chosen; the search's choices then distilled back into the policy (expert iteration on the GPU). The loop the assets were built for, and the larger build.

Whichever route, the improvement operator is measured before it is trusted: search-with-net must beat net-alone and the search-alone on the panel, or more iterations teach nothing (the skill's cause 7). From here the net's size is re-swept at each order of magnitude of data, since the sweep that chose 128×4 was read at a data scale the loop will leave behind, and the search budget curve is read at every iteration, since a bot that stops gaining from more search has stopped learning the game.

### Stage 4: people

The anchor and the judge. The expert's logged games are the test set from the first stage on (`risk:export`, `risk:agreement`: how often the bot makes his moves, by decision kind, beside every bot's). vulture-v1 is the model of his play until a learned one exists; it joins the league as an imitation net once the bot is at the rule bots' class, so training meets his style, and the harness reads the bot alone among vulture-v1s and vulture-v1 alone among the bot. A best response trained against the frozen bot (one night of the trainer with the bot pinned in every other seat) reads how exploitable it is, which win share against fixed bots never certifies. Beating the expert is read in his games, many of them: at a true win share near par-plus-twenty, twenty games can't tell it from par, and the site's logged games accrue at the pace people play.

### Beyond M4

The rungs past `gpu-engine.md`'s milestones, each fixed before the run that reads it:

| | Pass |
|---|---|
| **M5** | the curve has no ceiling in sight: over three doublings of training compute on one recipe, each gains on the fixed panel by more than its interval; and the budget curve rises: the bot at four times its search budget is better than itself by the gauntlet's margin |
| **M6** | better than native-v2 at its chosen switches at every table, both mixtures, once native-v2 closes its games; better than vulture-v1 alone among four of it and in numbers against one; a best response trained against the frozen bot for a night gains under 50 Elo a seat |
| **M7** | better than the expert in his logged games: a win share above par at a size the interval excludes par from, counted as the games accrue |

### Seating

A learned bot that passes M4 is seated as any bot is, after a ruling on its runtime: the TypeScript export of net-v1 fits a real turn (about 119 milliseconds a decision on one loaded core), and a bot that needs the native search needs the Rust seat the native line hasn't decided (`native-v2.md`, "Seating is a separate step").

**learned-v1 is seated** (`bots/learned-v1/`): net-v1's network with the weight set s2-2-150, playing its most likely move, on the TypeScript export at net-v1's cost, a runtime the owner ruled acceptable. Its export passed the parity test, and the game server bundles its weights. On the seatable ladder it rates 1694 (greedy 1000), first of every seatable bot and 64 above rule-v7.1, so it is the lobby's default (`bot-log.md`, "learned-v1 seated"). Later learned bots are seated beside it the same way, each a version of its own.

**learned-v2 is seated** (`bots/learned-v2/`): the weight set b1-100, iteration 100 of the first run with the carried bootstrap, playing its most likely move. On the seatable ladder it rates 1964, 252 above learned-v1 and first of every seatable bot, so it is the lobby's default and the panel's anchor (`bot-log.md`, "learned-v2 seated"). Tables of several learned-v2s sometimes reach the turn cap, which learned-v1's never did: the stall the c-runs are testing.

**learned-v3 is seated** (`bots/learned-v3/`): the weight set d4-500, iteration 500 of the first run with the clock, playing its most likely move. It is better than learned-v2 alone and in numbers on train and holdout seeds (alone among four, 44.7% and 48.4%), better than rule-v7.1 at all eight tables, and at tables of several of it against one rule-v7.1 it caps 9 of 383 games, as learned-v2's do. Its provisional Elo is 2152 ± 20, 188 above learned-v2's, so it is the lobby's default and the panel's anchor from here; the seatable ladder's Elo replaces the provisional one when it is imported (`bot-log.md`, "learned-v3 seated"). Its clock reads zero from turn 600 on in a game with no cap. Alone at a table it plays on soundly there; a table of several of it against one other bot now and then doesn't close (2 of 221 such games still running at 2,400 turns, where the best net without a clock left 1 of 389).

## The first night

The plan of the stage-1 run, in the skill's shape (`references/recipes.md`, "The plan before a run").

- **Hypothesis.** net-v1's observation and network, trained to copy rule-v7.1's decisions, reach an agreement with it that is a large fraction of the teacher's own consistency, and the copy plays at the planner's class.
- **Change.** There is no base run: this is the first imitation. What it is judged against is the teacher's agreement with itself across search budgets on the same positions, which is read beside it.

### What it builds

- **The teacher is native-v2 at its baseline**, v7.1's search on the native planner at v6.1's settings (`native-v2.md`): the same class as rule-v7.1 (it agrees with v7.1 on nine decisions in ten and matched v7's gain over v6.1 natively), at a tenth of the turn time, and stall-free where it is recorded (0.8% capped in 5-player mirrors; 1.8% at 6 players, where the recording is small). Not rule-v7.1, which the crate can't play and which costs eight times the runner time for the same class; not `execute`, which is stronger than v7.1 and stalls, so a copy of it would learn not to close games (it becomes the teacher once it does). rule-v7.1 stays the yardstick: the harness reads the imitation net against it whichever bot taught it.
- **The recording.** The teacher's games as game records, by the crate's `risk-native play` (`native/src/record.rs`: seed, every move, and the hashes the GPU replays against), on GitHub Actions' `native-play` tool (`docs/actions.md`, "Game records"): one recorder per core on twenty machines, each on its own run of seeds, the files gathered into one artifact and downloaded into `gpu/runs/records/native-v2/` in the main checkout (ignored by git, never in a worktree). Seatings, each a run of the workflow: the teacher in every seat at 5 players (seeds `imit-5m`, 3,200 games); two teachers among native v6.1 (`native-v2~{"replies":0}`), GD Defensive and GD Stacker at 5 players (`imit-5x`, 8,000), so its decisions cover both the positions its own class reaches and the ones the league's bots produce; mirrors at 6 and 3 players (`imit-6m`, 1,200; `imit-3m`, 3,200) and two teachers among GD at 4 (`imit-4x`, 4,000), so the net has seen every table. About 20,000 games and on the order of thirteen million teacher decisions, recorded in an evening with the laptop's CPU free; more is one more run away. A mirror game is dear where the search's replies seat more opponents: on the laptop a 3-player mirror takes 2 seconds and a 5-player mixed game 5, a 5-player mirror about a minute and a 6-player mirror two and a half, and a runner's core is slower again, so a machine's share is sized well inside the six-hour job limit, since a recorder writes its file only when its games are done. Every seating replays exactly on the GPU engine, checked before the runs were started. The GPU replays each record in lockstep; a record whose replay diverges (a blitz on one of the rare inputs where the runners' `pow` differs from the laptop's) is cut at the divergence, counted and reported.
- **The trainer**, `riskgpu.selfplay.imitate`, a new module beside `ppo.py`. It replays the records on the GPU engine as `lockstep.py` does, a batch of games at a time, and at every decision of a teacher's seat builds the observation (`obs.py`'s `observe`, with the turn-log tensors the runner keeps during play derived from the moves being replayed) and the target: the main choice from the move (a territory, the trade, an edge, end-attack, a move-in bucket, a pair, end-turn) and the amount bucket. A teacher amount that no bucket expresses exactly (v6.1 places the plan's own allocation and blitzes keeping the fewest armies that are as sure as all, neither of which is "all", "half" or "one") is mapped to the nearest bucket and flagged, and the flagged share is reported by kind: it is a measurement of the action space, not noise. The loss is cross-entropy over the legal main choices, cross-entropy over the amount where the group has buckets, and the value head fitted to the seat's score in the recorded game (the win reward's), so the warm start carries a baseline too. Held out by game: a recording's shard k is held out when k % 5 is 4, a fifth of the games, none split. Trained to the held-out plateau (the rate cut when a read on a fixed sample of held-out decisions stalls, training stopped when it stays stalled) with the best kept by held-out main agreement; the states are kept on the host (15.5 million decisions in about 6 GB) and the observations rebuilt from them on the GPU each minibatch, as PPO's update does. Tested first on the committed fixtures (`gpu/fixtures/rule-4p.jsonl.gz` holds rule bots' games), so the pipeline reads end to end before the night's data lands.
- **The reads.**
  - Held-out agreement with the teacher by decision kind (place, trade, attack, end-attack, move-in, fortify, end-turn) and overall, with intervals by bootstrap over games; the turn-start placement apart, since that is the search's own decision and every other is v6.1's.
  - The data curve: the same at a quarter, a half and all of the games.
  - The teacher's own consistency on the placement, read on the same positions by the crate's `agree`: native-v2 as the base and `native-v2~{"replies":32}` as the candidate on the base's own games. That is the ceiling the placement agreement is read against; on every other kind the ceiling is 100%, since every decision but the turn's first placement is the planner's.
  - The stage-0 panel on the GPU: the imitation checkpoint, sampling, against GD Defensive and against sw128b-450, one-in and one-out at 5 players, 1,024 games each (the trainer's evaluation classes, with a small entry point if it has none that reads a checkpoint without training).
  - The export (`riskgpu.selfplay.export`) as `net-v1~{"weights":"imit-1"}`, the parity test, and the harness one-in screen among four rule-v6.1 at 5 players on the laptop (about a thousand games in under an hour on the pool at the net's cost); one-out, and the 5-player read against rule-v7.1, on Actions the next day.

### The night's queue

The recording runs on Actions before the night (`gh` on the owner's own account), so its artifacts are ready when the night starts. The night's first job is reading them: each of the five runs checked for success (a lost machine only shrinks its recording; a failed run is read before anything is trained on it), each run's `risk-records` artifact downloaded into the records folder, and a sample of the records replayed in lockstep on the GPU engine. The imitation trainer is built and tested on the committed fixtures, then trained on the records by one PowerShell script, launched in the background from PowerShell (never Git Bash), its output redirected into the run's folder, with the data curve read at a sixteenth, a quarter, a half and all of the games. Every job that expects the eGPU asserts the device at its start and fails loudly otherwise, and the laptop stays on its charger. The laptop's CPU is taken only for the morning's reads (the agreement tool and the one-in screen, an hour or two on the pool); permission for that is the owner's "overnight run", written into the brief of any agent that runs this.

### Predictions

| # | Prediction | Confidence |
|---|---|---|
| 1 | Held-out main-choice agreement with the teacher over all its decisions reaches 60% or more at the full recording. | 65% |
| 2 | The curve is still climbing: agreement on all the games is above agreement on half of them by more than its interval. | 55% |
| 3 | On turn-start placements, the net agrees with the teacher at least half as often as the teacher at 32 replies agrees with itself at 8. | 50% |
| 4 | The buckets express fewer than 70% of the teacher's placement amounts and fewer than 40% of its attack amounts exactly. | 60% |
| 5 | On the GPU panel, the imitation net alone among four GD Defensive at 5 players wins 40% or more of decisive games (par 20%). | 55% |
| 6 | In the harness, `net-v1~{"weights":"imit-1"}` alone among four rule-v6.1 at 5 players is not worse (even or better at ±30 Elo a seat). | 35% |

### The first night's report

**In one paragraph.** The copy works, and the way it plays decides its strength. imit-1 makes the teacher's choice on 64.8% of held-out decisions. Played as net-v1 plays (sampling its moves), it is worse than rule-v6.1 alone among four of them: −136 win Elo. Played by its most likely move, it is better than rule-v6.1 by +110 win Elo, more than sw128b-450's +46 and about v7's own gain over its planner. But the same argmax copy stalls among its own copies, 4 of 10 five-player mirrors capped, where the teacher capped none of 160. Predictions 1 and 5 held; 3, 4 and 6 failed. 2 wasn't read that night: a second seed of the full run came out 2.1 points lower, more than the data curve's top gap, because of how the trainer's schedule cut its rate. Re-read the next night on a fixed schedule, it held, by half a point a doubling ("The day after", below). The argmax copy is better than rule-v6.1 one-out too, and even with rule-v7.1 one-in. It is worse than v7.1 one-out, where its copies stall. The next night is stage 2, from imit-1.

**What ran.** Five recordings on Actions, every machine of each succeeded: run 42405066556 (`imit-5m`, 3,200 games), 42400208888 (`imit-5x`, 8,000), 42405064040 (`imit-6m`, 1,200), 42400215077 (`imit-3m`, 3,200), 42400217997 (`imit-4x`, 4,000). Two earlier runs at the first sizes (5-player mirrors at `--count 150`, 6-player at 50) were cancelled and replaced by these. That makes 19,600 games, 18.96 million moves and 15.53 million teacher decisions. A sample of 245 games, one file per seating, replayed exactly in `lockstep.py`. The extraction then replayed every game on the GPU engine, comparing the state's hash every 32 decisions and at the end: **none diverged, none was cut**, in 20 minutes on the eGPU.

The trainer is `riskgpu.selfplay.imitate` (extract, train, read), with the stage-0 panel as `riskgpu.selfplay.panel`. 3,920 games (3.12 million decisions) are held out. The runs were imit-1 on all 15,680 training games and imit-1-f2, -f4 and -f16 on a half, a quarter and a sixteenth of them, each capped at 100 million samples. The full and the half both reached the cap still climbing, at 7.8 and 14.8 epochs; the quarter and the sixteenth stopped at their plateaus. In the morning, imit-1-s2 ran the full recipe again on seed 2. Every interval below is 95%: by bootstrap over games for agreement, Wilson for win shares.

**Held-out agreement with the teacher** (imit-1). "Main" is the choice of move and place; "move" is the whole move, its amount included.

| Teacher's move | Decisions | Main | Move |
|---|---|---|---|
| all | 3,119,327 | **64.8% [64.6, 65.0]** | 49.4% [49.2, 49.6] |
| turn-start placement (the search's own decision) | 305,750 | 41.5% [41.2, 41.8] | 28.0% [27.7, 28.3] |
| other placement | 100,510 | 70.4% [70.1, 70.7] | 65.0% [64.7, 65.4] |
| trade | 91,926 | 97.7% [97.6, 97.8] | 82.9% [82.7, 83.2] |
| attack | 1,259,710 | 65.2% [64.9, 65.5] | 33.8% [33.4, 34.2] |
| end the attack | 292,724 | 72.7% [72.4, 72.9] | the same |
| move in | 774,929 | 74.2% [74.0, 74.5] | 72.9% [72.6, 73.2] |
| fortify | 266,956 | 40.2% [40.0, 40.5] | 35.2% [35.0, 35.4] |
| end the turn | 26,822 | 59.5% [58.2, 61.0] | the same |

By seating, main agreement falls with the table: 72.4% at 3 players, 69.5% at 4 (two teachers among GD), 67.2% in the 5-player mixed games, 62.0% and 61.5% in the 5- and 6-player mirrors.

**The data curve**, main agreement on all held-out decisions:

| Training games | Main | Turn-start placement | Value head's explained variance |
|---|---|---|---|
| 980 (a sixteenth) | 56.5% [56.3, 56.8] | 35.4% [35.1, 35.6] | 40.5% |
| 3,920 (a quarter) | 61.5% [61.3, 61.7] | 39.5% [39.2, 39.7] | 41.3% |
| 7,840 (a half) | 63.1% [62.9, 63.3] | 40.6% [40.3, 40.8] | 41.9% |
| 15,680 (all) | 64.8% [64.6, 65.0] | 41.5% [41.2, 41.8] | 42.2% |

| 15,680 (all), seed 2 (`imit-1-s2`) | 62.7% [62.5, 62.9] | 40.2% [40.0, 40.5] | 41.9% |

At face value that is 2.5 points a doubling at the small end and 1.6 at the top. **The seed pair says the top of the curve isn't read yet.** `imit-1-s2` is the full recipe again on seed 2, allowed past the cap. It tracked imit-1 within 0.4 points at matched steps until the plateau rule cut its rate at step 9,500, on a read's noise. imit-1's first cut came at 19,500. Seed 2 then stopped at its plateau, at 90 million samples and 62.7%, 2.1 points under imit-1 and below the half-data run, whose first cut also came early (step 10,000). The spread between two seeds of this recipe is larger than the gap between half the data and all of it, and it comes from the trainer's schedule (a rate cut after two reads without a gain on a monitor sample whose own noise is about the late gains' size), not from the data. The fix is the standard one: a fixed schedule over a set sample budget, the held-out read only choosing the checkpoint. Then the half and the full are re-read on two seeds each. The value head explains 42% of the variance of a seat's final score on held-out games, so stage 2 starts with a baseline, which the from-scratch runs never measured.

**The teacher's own consistency**, read by the crate's `agree` on 40 held-out 5-player mirror games, the same 7,211 turn-start placements the net was read on. (`agree` gained the turn-start tally and the off-path rule `agree-log` already had: once the bot answers a reinforce phase's decision otherwise than recorded, the phase's later decisions aren't asked.)

| On the same positions | Turn-start placement, whole move |
|---|---|
| native-v2 at 32 replies, against its own choice at 8 | 65.0% [63.8, 66.2] |
| native-v2 at 0 replies (v6.1's planner) | 33.4% [32.5, 34.3] |
| imit-1 | 25.7% [24.3, 27.0] (the territory alone: 39.7% [38.3, 41.2]) |

Every attack, move-in and fortify the teacher makes is its planner's, deterministic: 100% at 32 replies as at 0. So the ceiling on every decision but the turn-start placement is 100%, and the net reaches about two thirds of it.

**The action space.** The buckets can't express 22.0% [21.9, 22.1] of the teacher's held-out moves: 11.7% [11.6, 11.8] of placements, 14.8% [14.6, 15.1] of trades (another set or bonus than the trade rule's), 45.8% [45.4, 46.2] of attacks, 4.2% of move-ins and 5.9% of fortifies. The attacks are all blitzes. Battles are always expressed: the teacher's fewer dice are always the most it may roll. In the 5-player mirrors, 57% of its blitzes keep back a count of armies that is neither one nor half the source, mostly seven or more. That is where the move agreement on attacks falls from 65% to 34%.

**The panel**, on the GPU at 5 players, 1,024 games each. It reads par on its own calibration: sw128b-450 against itself, one-in 20.7% [17.4, 24.4] (par 20%), one-out 82.0% [78.5, 85.1] (par 80%). sw128b-450 alone among GD Defensive wins 69.7% [66.8, 72.5].

| imit-1 | Sampling | Argmax |
|---|---|---|
| alone among four GD Defensive (par 20%) | 81.5% [79.0, 83.7] | 94.0% [92.4, 95.3], none capped |
| alone among four sw128b-450 (par 20%) | 13.7% [11.0, 16.9] | 29.3% [25.5, 33.4] |
| four against one sw128b-450 (par 80%) | 75.6% [71.7, 79.1] | 91.1% [88.3, 93.3], 5.5% capped |

**The harness.** imit-1 is exported as the net-v1 weight set `imit-1`. The parity test passed on a fixture of its own (4 games on the reference engine, all 736 network decisions within the test's tolerance, every move the same); the fixture isn't kept, since the committed fixtures already hold the network's code and the exporter. On train seeds, 5 players, alone among four rule-v6.1, by the gauntlet's SPRT (±30 Elo a seat):

- `net-v1~{"weights":"imit-1"}` (sampling): **worse**, 10.2% [6.8, 15.2] of 205 decisive games against par 20%, win Elo −136, finishing-order Elo −52, mean place 3.30, none capped.
- `net-v1~{"weights":"imit-1","pick":"argmax"}`: **better**, 32.0% [25.5, 39.2] of 175 decisive games, win Elo +110, finishing-order Elo +111, mean place 2.38, none capped.

**A replayed game.** Five argmax copies at one table (`risk:trace --mirror`). The traced game ended in 71 player-turns: a capture every turn, no idle turn, armies on the board kept to 50 or 60 and the cards cycling, the winner taking five continents. The survey of 10 such games tells the other half: 4 capped [Wilson 17%, 69%], the decided ones 279 turns on average, 409 armies on the board at turn 100. The teacher's 5-player mirrors capped 0 of 160, median 203 turns. Among rule-v6.1 the copy closes its games; among copies of itself it often doesn't, as net-v1's from-scratch checkpoints didn't when they played argmax.

**The predictions.**

| # | Reading | |
|---|---|---|
| 1 | 64.8% [64.6, 65.0] | **held** |
| 2 | on the plateau rule, all 64.8% [64.6, 65.0] against half 63.1% [62.9, 63.3], inside the seeds' 2.1-point spread; re-read on a fixed schedule, all 64.0% and 63.9% against half 63.4% and 63.3%, on two seeds each | **held**, on the re-read ("The day after", below): all is above half by 0.55 points on each seed, outside the reads' intervals and four times the seeds' spread, though at a sixth of the three points a doubling the plan set for another recording |
| 3 | 25.7% [24.3, 27.0] against half of 65.0%, 32.5% | **failed**: the net copies the search's own decision worse than v6.1's planner does (33.4%) |
| 4 | the buckets express 88.3% of placements and 54.2% of attacks | **failed**: they express more than predicted; the misses are blitz keeps, 57% of mirror blitzes |
| 5 | 81.5% [79.0, 83.7] (94.0% argmax) | **held** |
| 6 | sampling: worse, −136 win Elo | **failed** as written; the argmax copy is better, +110 |

**What it rules out.** The copy learned two thirds of the decisions and came out stronger than v6.1, from the raw board on net-v1 as it stands, so the observation and the network can learn the game. That is not the same as ruling out cause 4: the action space can't express 22% of the teacher's moves, so it caps how well any net on it can play, and nothing here measured where that cap is. (Read at the time as ruling cause 4 out; corrected once stage 2 had plateaued.) The rule for "6 fails while 1 holds" (a DAgger round, on the reading that the copy learned the wrong decisions) doesn't apply. The argmax read shows its most likely moves win; what loses is sampling from a copy that is unsure on a third of its decisions, over hundreds of decisions a game. The next step is stage 2 from imit-1: 1 holds, and the copy is already past v6.1, which is what a warm start needs. Whether more data pays is still open, since prediction 2 isn't read. But even the face-value slope, 1.6 points a doubling, is under the plan's three, so no second recording round until the curve is re-read. Prediction 4's rule (a count head) is not triggered as written. The blitz keeps are still the action space's one large miss, and a candidate once stage 2 has read.

**Two rulings for the line, from these readings.** How a learned bot plays (sampling, argmax, or a temperature between) is a measured choice per checkpoint, never fixed by a past one's result: argmax stalled the from-scratch nets and makes this copy strong. So every panel read of stage 2 is taken both ways. And the stall is a health reading of every checkpoint: the argmax copy's mirror cap rate, beside its strength.

**The next night: stage 2's seed pair from imit-1.** PPO (`ppo.py --init` from imit-1's weights), with imit-1 pinned in the league beside sw128b-450 and GD's personas, the win reward alone and pf4's cold recipe, two seeds. PPO samples and is paid only for the win, and a capped game scores below placing behind the survivors, so it attacks both of the copy's faults at once: sampling's noise and argmax's stall. Predictions, read at matched samples on the panel each 25 iterations:

| # | Prediction | Confidence |
|---|---|---|
| 1 | By the night's end, the sampled learner alone among four sw128b-450 reaches par (20%) or more, from 13.7%. | 60% |
| 2 | The argmax learner alone among four GD Defensive stays at 90% or more throughout: PPO doesn't unlearn the copy. | 65% |
| 3 | The argmax learner's 5-player mirror cap rate falls below 20%, from 40%. | 45% |
| 4 | The two seeds' best checkpoints are within 30 win Elo of each other on the panel's pair read. | 55% |

The kill reading is the plan's: the pair against imit-1 falling below the start by more than its interval twice. Then the update is destroying what imitation gave, and the standard fix, a KL penalty toward the imitation policy (AlphaStar's), is the diagnosis's first test. Before it, two things that take the GPU or the runners for hours, not a night:
- the reads the plan leaves for Actions: the argmax copy one-out among rule-v6.1, and one-in and one-out against rule-v7.1, at 5 players;
- the imitation trainer on a fixed schedule, with the half and the full re-read on two seeds each. That gives prediction 2 its reading and gives stage 2 a known spread for the imitation it starts from.

**Is another night worth it?** Yes. One night took the learned line from below the planner's class to a copy that beats rule-v6.1 by more than any net here has, and stage 2 is the first time policy improvement starts from the target's class.

#### The day after: the Actions reads and the curve on a fixed schedule

**The argmax copy one-out among rule-v6.1** (Actions run 42461754595, train seeds, 5 players, brought in by `risk:import`). Four `net-v1~{"weights":"imit-1","pick":"argmax"}` against one rule-v6.1 read **better**. The copies won 92.0% [86.8, 95.3] of 162 decisive games against a par of 80% (149 to 13), at win Elo +183 and finishing-order Elo +92, with the lone v6.1's mean place 2.99. But 48 of the 210 games (22.9%) reached the cap. Four copies at one table stall nearly as often as five, while the copy alone among four v6.1 never capped. So the stall belongs to the copy's own play meeting itself, not to the table.

**Against rule-v7.1, one-in and one-out** (run 42461757380, train seeds, 5 players, 7 rounds over 182 machine shards):

- **One-in: even.** The argmax copy alone among four rule-v7.1 won 20.0% [18.0, 22.3] of 1,352 decisive games, exactly the par of 20%. Its mean place was 2.66, and 1.7% of games capped.
- **One-out: worse.** Four copies against one rule-v7.1 won 76.9% [74.2, 79.3] against a par of 80%, the lone v7.1 placing 2.55 on average, and 29.4% of games capped.

The win Elo is −14 and the finishing-order Elo +35. So **the copy plays at the target's class when it sits among the target**. Where it falls short is where copies of it meet each other: the same stall the mirror reads, now costing it the one-out. That is what stage 2 is aimed at (prediction 3), so the read doesn't change stage 2. It does give stage 2's end its harness yardstick: the argmax one-out against v7.1, at 29% capped.

**The data curve on a fixed schedule.** `imitate.py` now trains on a fixed schedule over 100 million samples: 500 steps of warmup, then a cosine fall from 5e-4 to zero. The held-out read now only chooses which checkpoint is kept. Four runs used it: the half and the full recording, each on seeds 1 and 2 (`imit-2-f2`, `imit-2-f2-s2`, `imit-2`, `imit-2-s2`). Each was read on all 3.12 million held-out decisions:

| Training games | Main, seed 1 | Main, seed 2 | Turn-start placement, seeds 1 and 2 |
|---|---|---|---|
| 7,840 (a half) | 63.4% [63.2, 63.6] | 63.3% [63.1, 63.5] | 40.8%, 40.8% |
| 15,680 (all) | 64.0% [63.8, 64.2] | 63.9% [63.6, 64.1] | 41.1%, 41.0% |
| imit-1: all, on the plateau rule | 64.8% [64.6, 65.0] | | 41.5% |

- **The fixed schedule removed the spread between seeds.** Two seeds land 0.13 points apart on the full data and 0.10 on the half. Under the plateau rule they were 2.1 points apart.
- **More data still helps, but only a little.** The full data beats the half by 0.57 and 0.54 points on the two seeds, outside both reads' intervals and four times the spread between seeds. Prediction 2 holds. The slope is half a point a doubling, a third of what the plateau runs showed at face value and a sixth of the three points the plan set before another recording.
- **At full data, the trainer is short of steps more than of games.** On the same data, imit-1 beats both fixed-schedule runs by 0.8 points. It also fits its own training data better: 65.6% agreement on training decisions, against 64.7% for the full runs. The plateau rule happened to keep imit-1 at the full rate for 19,500 of its 24,415 steps, while the cosine spends half of them below half that rate. So the full runs are underfitted. The half-data runs are the opposite case: they agree 65.2% on training decisions against 63.4% held out, a 1.8-point gap, where the full runs' gap is 0.7. A longer schedule, not a new recording, is the cheaper next point of agreement. imit-1 stays the best copy and stage 2's start.
- **Throughput.** The four runs went in two pairs, each pair sharing the GPU while another session's builds shared the CPU. They trained 5,500 to 8,200 samples a second each, 11,000 to 16,300 a pair, against the 27,000 imit-1 managed alone. A timing on a shared machine can't say which contention cost the most, but the cost itself is clear: the curve took the whole night (23:20 to 07:51), and stage 2 didn't start. An imitation run takes the GPU on its own from now on.

### Stage 2's first night: the report

**In one paragraph.** PPO from imit-1 took the copy past the target within 50 iterations, and fixed its stall. At iteration 50, argmax and sampling play alike: each beats rule-v6.1 alone among four of them by about +280 win Elo, where imit-1's argmax play was +110 and its sampled play −136. In the harness, the argmax net is better than rule-v7.1 alone among four of it and even with it four against one. No argmax mirror game capped at any read from iteration 50 on, where imit-1's capped 37%. Predictions 1 and 3 held. 2 held on seed 2 and failed narrowly on seed 1. 4 failed: the two seeds agreed at iteration 50, but by 150 seed 1 had fallen back while seed 2 kept climbing. The best checkpoint is seed 2's at iteration 150 (`s2-2-150`). The next step is the M4 read, before another night: the best checkpoint against rule-v7.1 at every table, in both mixtures, on holdout seeds, on Actions.

**What ran.** PPO from imit-1 on pf4's cold recipe, as planned, with imit-1 and sw128b-450 pinned in the league. Each run was read on the panel every 50 iterations at 512 games, and the start and the best checkpoints at 1,024. Three things changed from the plan during the night:

- **The seeds ran one after the other, not side by side.** Two trainers and their panels didn't fit in the card's 12 GB. The overflow spilled into shared system memory, and every update took 490 to 950 seconds instead of pf4's 20 to 40. One at a time, a run trains at about 56,000 steps a second, an iteration every 50 seconds.
- **The runs stopped at iteration 150, not on a time budget.** That way the seeds read at matched iterations.
- **A third run, `s2-1-e0`, was added.** It repeats seed 1 with the entropy bonus off, a diagnostic for seed 1's fall (below).

So the night is three runs of 150 iterations each (157 million steps of play a run, about 50 million of them the learner's decisions), with four panels at 1,024 games and six harness reads on the laptop's CPU.

**The panel at matched iterations** (512 games; 95% Wilson intervals). "Alone among four" is one-in, par 20%:

| Run, iteration | Sampling alone among four sw128b-450 | Argmax alone among four sw128b-450 | Argmax alone among four GD Defensive | Sampling alone among four imit-1 | Argmax mirror capped |
|---|---|---|---|---|---|
| imit-1, the start (1,024 games) | 14.3% [11.5, 17.5] | 31.0% [27.2, 35.2] | 94.3% [92.7, 95.6] | 22.7% [19.3, 26.5] | 37.0% [34.1, 40.0] |
| seed 1, 50 | 37.9% [32.2, 44.0] | 35.5% [29.9, 41.6] | 96.3% [94.3, 97.6] | 67.2% [61.2, 72.7] | 0 of 512 |
| seed 1, 100 | 35.5% [29.9, 41.6] | 36.3% [30.7, 42.4] | 93.5% [91.1, 95.4] | 71.9% [66.1, 77.0] | 0 |
| seed 1, 150 | 30.5% [25.1, 36.4] | 23.1% [18.3, 28.6] | 89.3% [86.3, 91.6] | 64.8% [58.8, 70.4] | 0 |
| seed 2, 50 | 32.4% [27.0, 38.4] | 38.7% [32.9, 44.8] | 97.7% [96.0, 98.7] | 70.7% [64.8, 75.9] | 0 |
| seed 2, 100 | 36.3% [30.7, 42.4] | 39.8% [34.0, 46.0] | 97.9% [96.2, 98.8] | 71.5% [65.7, 76.7] | 0 |
| seed 2, 150 | 42.2% [36.3, 48.3] | 41.0% [35.2, 47.1] | 96.3% [94.3, 97.6] | 74.6% [68.9, 79.5] | 0 |
| seed 1 without the entropy bonus, 50 | 34.4% [28.8, 40.4] | 37.1% [31.4, 43.2] | 99.0% [97.7, 99.6] | 66.4% [60.4, 71.9] | 0 |
| the same, 100 | 35.9% [30.3, 42.0] | 32.8% [27.4, 38.8] | 94.1% [91.8, 95.9] | 71.9% [66.1, 77.0] | 0 |
| the same, 150 | 37.5% [31.8, 43.6] | 36.3% [30.7, 42.4] | 91.4% [88.7, 93.5] | 69.9% [64.0, 75.2] | 0 |

**The best checkpoints on the full panel** (1,024 games). The pair reads are also given as Elo a seat, by the Luce model, averaged over one-in and one-out:

| | imit-1 | s2-1-50 | s2-2-150 | s2-1-e0-150 |
|---|---|---|---|---|
| Sampling alone among four GD Defensive | 82.0% [79.6, 84.3] | 94.0% [92.4, 95.3] | 94.4% [92.9, 95.7] | 90.5% [88.6, 92.2] |
| Argmax alone among four GD Defensive | 94.3% [92.7, 95.6] | 97.5% [96.3, 98.3] | 95.9% [94.5, 97.0] | 91.1% [89.2, 92.7] |
| Sampling alone among four sw128b-450 | 14.3% [11.5, 17.5] | 33.8% [29.8, 38.0] | 40.8% [36.6, 45.1] | 34.4% [30.4, 38.6] |
| Sampling, four against one sw128b-450 (par 80%) | 74.8% [70.9, 78.4] | 81.5% [77.8, 84.6] | 91.2% [88.4, 93.4] | 86.5% [83.3, 89.2] |
| Argmax alone among four sw128b-450 | 31.0% [27.2, 35.2] | 35.7% [31.7, 40.0] | 36.7% [32.7, 41.0] | 34.4% [30.4, 38.6] |
| Argmax, four against one sw128b-450 | 88.8% [85.7, 91.4] | 82.4% [78.9, 85.5] | 89.4% [86.5, 91.8] | 88.3% [85.2, 90.8] |
| Pair against sw128b-450, Elo a seat, sampling and argmax | −61, +111 | +70, +83 | +171, +138 | |
| Pair against imit-1, Elo a seat, sampling and argmax | +10, +225 | +223, +241 | +317, +304 | |
| Argmax mirror capped | 37.0% [34.1, 40.0] | 0% [0, 0.4], 51 turns | 0% [0, 0.4], 63 turns | 0% [0, 0.4], 83 turns |

**The harness** (train seeds, 5 players, the gauntlet's SPRT at ±30 Elo a seat; the weight sets `s2-1-50` and `s2-2-150` are the exported snapshots):

| Candidate | Table | Verdict |
|---|---|---|
| s2-1-50, argmax | alone among four rule-v6.1 | **better**: 54.5% [41.5, 67.0] of 55 decisive games against par 20%, win Elo +272, finishing-order +261, mean place 1.73, none capped |
| s2-1-50, sampling | alone among four rule-v6.1 | **better**: 58.0% [44.2, 70.6] of 50, win Elo +297 |
| s2-2-150, argmax | alone among four rule-v6.1 | **better**: 60.0% [46.2, 72.4] of 50, win Elo +311, mean place 1.58 |
| s2-2-150, sampling | alone among four rule-v6.1 | **better**: 60.0% [45.5, 73.0] of 45, win Elo +311 |
| s2-1-50, argmax | alone among four rule-v7.1 | **better**: 43.5% [33.5, 54.1] of 85 decisive games against par 20%, mean place 1.89, none capped |
| s2-1-50, argmax | four against one rule-v7.1 | **even**: 80.3% [78.4, 82.1] of 1,745 against par 80%, lone v7.1's mean place 3.20, none capped |
| s2-2-150, argmax | alone among four rule-v7.1 | **better**: 56.4% [43.3, 68.6] of 55 decisive games against par 20%, win Elo +285 at this table, mean place 1.67, none capped |

s2-1-50 against rule-v7.1 is win Elo +15 and finishing-order Elo +43 over both tables. imit-1's argmax play was even one-in and worse one-out, with 29% of its one-out games capped. Every SPRT that stopped early did so on a large edge, so those intervals are wide; each one's lower bound is still above par, and above imit-1's own reading at that table.

**Health.**
- KL stayed between 0.003 and 0.006 a step, and the clipped share between 0.03 and 0.06, in every run.
- The value head explained 36% of the return's variance at iteration 1 (imit-1's value head, fitted to final scores) and 92% to 96% from iteration 25 on.
- The training games' cap rate stayed under half a percent.
- **Entropy is the reading that moved.** It fell from imit-1's 1.02 to about 0.5 by iteration 50 in both seeds, then rose: seed 1 to 1.93 by 150, seed 2 to 1.57. With the bonus off it fell all the way, to 0.28. pf4 and sw128b settled at about 2 under the same bonus, so 0.01 holds a policy near an entropy of 2, a long way above where imitation started.

**Seed 1's fall, and what the diagnostic showed.** After iteration 100, seed 1 lost 12 points against sw128b-450 (argmax alone among four, 36.3% to 23.1%) and 4 against GD Defensive, while its entropy rose. Seed 2's entropy rose almost as far, and it kept climbing. So the entropy bonus alone doesn't explain the fall. The same seed with the bonus off kept its entropy low and didn't fall against sw128b-450 (36.3% at 150). But it didn't gain either, and it lost as much against GD Defensive (91.4%). One run each can't separate the bonus from the seeds' own spread, which by iteration 150 is wider than the panel's interval. What the night does settle is that the best checkpoints come early (50 to 150 iterations), and that keep-best on the panel matters more than how long a run trains.

**The predictions.**

| # | Prediction | Reading | |
|---|---|---|---|
| 1 | The sampled learner alone among four sw128b-450 reaches par (20%) or more, from 13.7% | 32.4% to 42.2% at every read of every run; at 1,024 games, 33.8% [29.8, 38.0] for s2-1-50 and 40.8% [36.6, 45.1] for s2-2-150 | **held** |
| 2 | The argmax learner alone among four GD Defensive stays at 90% or more throughout | seed 2: 96.3% to 97.9% at every read; seed 1: 89.3% [86.3, 91.6] at iteration 150 | **held** on seed 2, **failed** narrowly on seed 1 (the point under 90%, the interval across it) |
| 3 | The argmax learner's 5-player mirror cap rate falls below 20%, from 40% | 0 of 512 at every read from iteration 50 on; 0 of 1,024 [0, 0.4] on the best checkpoints | **held** |
| 4 | The two seeds' best checkpoints are within 30 win Elo of each other on the panel's pair read | s2-1-50 and s2-2-150 are 55 to 100 Elo a seat apart on the pair reads; at matched iteration 50 the seeds agree within their intervals | **failed**: the seeds part after iteration 50 |

The kill reading never came close. The pair against imit-1 rose from +10 Elo a seat (sampling) at the start to +223 and +317 on the best checkpoints.

**What it rules out.** The worry behind the kill rule, that PPO would destroy what imitation gave, is ruled out for this recipe through 150 iterations. Both of the copy's faults are gone. Sampling no longer costs strength (sampling and argmax read alike in the harness). The stall is gone: none of the 3,072 argmax mirror games read on the full panels capped. The panel is running out of headroom, though. GD Defensive reads 91% to 98%, and the pair against imit-1 is several hundred Elo above it. Only the sw128b-450 reads still spread the checkpoints out, and those are below the target's class.

**The next step, before another night: the M4 read.** M4 is better than rule-v7.1 at every table in both mixtures. The checkpoint already meets it at one table and one mixture (better at 5 players one-in) and ties in the other (even one-out). The rest of the read is CPU work that splits into games: s2-2-150, argmax and sampling, against rule-v7.1 at 3, 4, 5 and 6 players, one-in and one-out, on train and holdout seeds, and the parity test on its export. That belongs on Actions, at a day's cost and with the laptop free. It decides what the next night is for:
- **If M4 holds**, the bot's seating is the owner's ruling (its runtime, "Seating" above), and the next night grows the panel instead. The best checkpoint goes in as a fixed anchor, since the panel can no longer resolve gains above it, and stage 2 runs a seed pair to 400 iterations from it.
- **If M4 fails at some table**, the next night's one change targets that table. The trainer already plays 3 to 6 players, so that means a heavier weight on the failing size in the league's mix, predicted to lift that table's harness read by its interval without costing the 5-player one.

**Is another night worth it?** Yes. One night of PPO took the learned line from a copy below the target to a net at or above rule-v7.1 at 5 players, with nothing about the method in question.

#### The M4 read: s2-2-150 passes

`net-v1~{"weights":"s2-2-150","pick":"argmax"}` was read against rule-v7.1 at 3, 4, 5 and 6 players, one-in and one-out, by the gauntlet's SPRT (±30 Elo a seat) on Actions. Run 42778024656 used train seeds and run 42778029527 holdout seeds, both from the branch `risk/s2-reads`. The verdict is **better at all 16 tables**, with no regression and no game capped:

| Table | Train seeds | Holdout seeds |
|---|---|---|
| 3 players, alone among two (par 33.3%) | 68.5% [55.3, 79.3] | 57.7% [46.6, 68.0] |
| 3 players, two against one (par 66.7%) | 76.3% [70.4, 81.4] | 79.7% [72.7, 85.3] |
| 4 players, alone among three (par 25%) | 59.6% [46.1, 71.8] | 62.5% [48.4, 74.8] |
| 4 players, three against one (par 75%) | 85.9% [80.1, 90.2] | 93.3% [86.8, 96.7] |
| 5 players, alone among four (par 20%) | 56.4% [43.3, 68.6] | 56.4% [43.3, 68.6] |
| 5 players, four against one (par 80%) | 90.5% [85.5, 93.9] | 93.6% [88.2, 96.6] |
| 6 players, alone among five (par 16.7%) | 46.7% [34.6, 59.1] | 54.2% [40.3, 67.4] |
| 6 players, five against one (par 83.3%) | 94.1% [89.7, 96.7] | 89.2% [85.6, 91.9] |
| Win Elo over rule-v7.1, finishing-order Elo | +174, +197 | +170, +197 |

The 5-player one-in pairing's tally is the same on both seed sets (31 to 24 in 55 decisive games). They are different games, averaging 128 and 118 player-turns, and the SPRT stops at the same tallies on any games. The train run also repeats the local read of that pairing exactly.

**Seed 2 trained on, iterations 150 to 228.** It ran on the same recipe in the eGPU's last hours before a two-week absence. The panel then also read against s2-2-150, where the run resumed. At iteration 200 it is even with that checkpoint:
- alone among four s2-2-150, 19.5% [15.1, 24.8] sampling and 19.9% [15.5, 25.2] argmax, against a par of 20%;
- four against one s2-2-150, 79.7% [74.3, 84.2] and 80.9% [75.6, 85.2], against a par of 80%.

Every other read stayed at iteration 150's level, and the entropy sat at about 2. The run was stopped at 228, with snapshots kept at 175, 200 and 225. So on this recipe, 50 more iterations past 150 bought nothing the panel can resolve, about 50 Elo a seat. Whether the curve has flattened or only slowed is the question a longer run with s2-2-150 as an anchor answers. The sw128b-450 and imit-1 reads can no longer tell.

**Seed 2 on Kaggle, iterations 225 to 250 (k1).** A copy of s2-2 at its iteration-225 checkpoint, trained on in full precision on a Kaggle T4 (`docs/kaggle.md`), the same recipe otherwise. At 250 it is still even with s2-2-150: alone among four, 18.4% [14.1, 23.6] sampling and 19.9% [15.5, 25.2] argmax; four against one, 79.3% [73.9, 83.8] and 76.2% [70.6, 81.0]. Every panel reading at 250 lies within the interval of the bf16 reading at 200, so the change of precision shows no effect the panel can resolve (about ±5 points a reading), though it was read across 50 more iterations of training, not on the same weights.

**Seed 2 to 275 and seed 1 from 150 to 225 (session k1-k2).** One Kaggle session trained both at once in full precision, each stopping when its headline reading, sampling alone among four s2-2-150 at 512 games, went flat: k1 (seed 2) resumed at 250, k2 (seed 1) started from s2-1-150. Both stopped flat, k1 at 275 and k2 at 225, after about 2.6 and 7 hours. The session then read each stopped run sharply (4,096 games a reading) and ran out of hours with two of k2's readings left: its reading at 200 was stopped half an hour past the deadline and the one at 175 never started, which is what Kaggle reports as an error. Every other output came back.

The headline readings (512 games; par 20%), with the verdict the trainer gave:

| Run, iteration | Sampling alone among four s2-2-150 | Verdict |
|---|---|---|
| seed 2, 200 (bf16, the 4070) | 19.5% [15.1, 24.8] | early |
| seed 2, 250 (k1's first session) | 18.4% [14.1, 23.6] | early |
| seed 2, 275 | 18.4% [14.1, 23.6] | flat: stopped |
| seed 1, 175 | 19.1% [14.8, 24.4] | early |
| seed 1, 200 | 18.8% [14.4, 24.0] | early |
| seed 1, 225 | 16.4% [12.4, 21.4] | flat: stopped |

The sharp readings (4,096 games; 2,048 decisive where a lone seat is read):

| | seed 2, 200 | seed 2, 250 | seed 2, 275 | seed 1, 225 |
|---|---|---|---|---|
| Sampling alone among four s2-2-150 (par 20%) | 21.5% [19.8, 23.4] | 18.9% [17.2, 20.6] | 19.3% [17.7, 21.1] | 19.6% [17.9, 21.4] |
| Argmax alone among four s2-2-150 | 22.4% [20.7, 24.3] | 19.0% [17.4, 20.8] | 18.4% [16.8, 20.2] | 18.6% [17.0, 20.4] |
| Sampling, four against one s2-2-150 (par 80%) | 81.2% [79.4, 82.8] | 78.1% [76.2, 79.8] | 77.2% [75.3, 79.0] | 79.5% [77.7, 81.2] |
| Argmax, four against one s2-2-150 | 80.7% [79.0, 82.4] | 77.7% [75.8, 79.4] | 78.6% [76.8, 80.4] | 78.7% [76.9, 80.4] |
| Argmax alone among four sw128b-450 | 39.1% [37.0, 41.2] | 33.3% [31.2, 35.3] | 35.1% [33.0, 37.2] | 35.1% [33.1, 37.2] |
| Argmax alone among four imit-1 | 79.1% [77.2, 80.8] | 76.1% [74.2, 77.9] | 76.0% [74.1, 77.8] | 70.1% [68.1, 72.0] |
| Argmax alone among four GD Defensive | 95.0% [94.2, 95.6] | 94.1% [93.3, 94.8] | 94.9% [94.2, 95.5] | 95.7% [95.1, 96.3] |
| Argmax mirror capped | 0% [0, 0.1] | 0% [0, 0.1] | 1.2% [0.9, 1.6] | 0% [0, 0.1] |

**What it settles: the recipe has flattened, not slowed, at about s2-2-150's strength.** Seed 2 is even with s2-2-150 at 200, and from 250 on it reads a point or two below it in all four mixtures, the sharp intervals just short of par; against sw128b-450 it fell six points from 200 to 250, intervals apart, and gained nothing back by 275. Seed 1 climbed from its own 150 (23.1% [18.3, 28.6] alone among four sw128b-450 at 512 games) to the same level as seed 2: at 225 every reading but imit-1's is within a point of seed 2's at 250 or 275, mostly inside their intervals. So the two seeds agree on where the recipe ends, if not on the path there: about s2-2-150's strength, reached at 150 to 200 iterations and not exceeded through 275. One caveat: seed 2's step down from 200 to 250 spans the change from bf16 on the 4070 to full precision on the T4. Seed 1 trained only in full precision and lands at the same level, so precision isn't needed to explain the plateau, but it isn't ruled out for that one step.

**Health.** KL stayed at 0.003 to 0.004 a step and the clipped share at 0.02 to 0.03, smaller steps than stage 2's first night; the value head explained 96% to 97% of the return's variance; the training games' cap rate stayed under a quarter of a percent. Seed 2's entropy rose again, from 1.8 at 225 to 2.2 at 275, and its games lengthened (66 player-turns on average at 200, 76 at 275), with its first capped mirror games at 275. Seed 1's entropy sat at 1.8 to 1.9. A resumed run starts fresh games, so its first ten or so iterations train on openings (entropy about 0.5, the value head explaining 71%), then return to where they were; the optimizer's state is restored.

**The diagnosis: k3 and k4, one session.** The causes the session's own records rule out (the skill's `references/diagnosis.md`): the ruler (sharp intervals of about ±1.8 points, the seeds' spread at the plateau about a point, the anchor at par rather than a ceiling), the infrastructure (a resume restores the optimizer), noisy targets (the value head explains 96% to 97%) and steps too large (KL about 0.003; the run is held cold). A run held cold that doesn't climb points at its data or its objective, and the records show a sign of each:

- **The league (cause 3).** About 38% of the non-learner seats in training are greedy and GD's personas, and the learner wins 97% to 99% of the games it plays them; only its own snapshots and the two anchors contest it.
- **The entropy bonus (cause 2).** Seed 2's entropy rose late, from 1.8 to 2.2, while its games lengthened and its strength dipped. The bonus of 0.01 holds a policy near an entropy of 2 (stage 2's first night), well above where its best checkpoints were.

Both runs are copies of k1 at 275 (seed 2 on the plateau, its optimizer and league intact), one change each, trained together on one session to iteration 350 at matched samples and read sharply there:

- **k3**: no greedy or GD personas in the league (`--gd-share 0 --snapshot-share 0.85`), their seats to the snapshots and anchors.
- **k4**: the entropy bonus at 0.003 (`--ent 0.003`).

| # | Prediction, at iteration 350 (sharp, 4,096 games) | Confidence |
|---|---|---|
| 1 | If the league is the cause, k3 alone among four s2-2-150, sampling, reads 22.5% or more (k1 at 275: 19.3% [17.7, 21.1]), its interval clear of par | 30% |
| 2 | If the bonus is the cause, k4 reads the same 22.5% or more | 30% |
| 3 | k4's entropy falls below 1.5 | 85% |
| 4 | k3, no longer trained against them, still wins 90% or more alone among four GD Defensive (argmax) | 80% |
| 5 | Neither clears 22.5%: both within two points of 19.3% | 45% |

What follows: a run that clears its mark is the next base, and its change goes into a seed pair before anything is built on it. A run that doesn't clear it doesn't rule its cause out on its own: the action space's buckets (below) may be the ceiling both runs meet, so a null result here is read again on the exact action space before either cause is dropped.

**k3 and k4: what they read.** Both trained from k1 at 275 to 350 on one session and were read sharply at 350 (k3 also at 325; the session's reading hours ran out before k3's 300). Against k1 at 275:

| Sharp, 4,096 games | k1, 275 | k3, 325 | k3, 350 | k4, 350 |
|---|---|---|---|---|
| Sampling alone among four s2-2-150 (par 20%) | 19.3% [17.7, 21.1] | 15.9% [14.4, 17.6] | 12.7% [11.3, 14.2] | 20.6% [18.9, 22.4] |
| Argmax alone among four s2-2-150 | 18.4% [16.8, 20.2] | 17.2% [15.7, 18.9] | 11.7% [10.4, 13.2] | 21.8% [20.1, 23.7] |
| Sampling, four against one s2-2-150 (par 80%) | 77.2% [75.3, 79.0] | 75.8% [73.9, 77.6] | 55.5% [53.3, 57.6] | 79.8% [78.0, 81.5] |
| Argmax alone among four sw128b-450 | 35.1% [33.0, 37.1] | 28.0% [26.1, 30.0] | 18.1% [16.5, 19.8] | 36.5% [34.5, 38.6] |
| Argmax alone among four GD Defensive | 94.9% [94.2, 95.5] | 88.9% [87.9, 89.8] | 75.6% [74.3, 76.9] | 94.6% [93.8, 95.2] |
| Argmax mirror capped | 1.2% [0.9, 1.6] | 0% | 0% | 0% |

| # | Prediction | Reading | |
|---|---|---|---|
| 1 | k3 reads 22.5% or more | 12.7% [11.3, 14.2] | **failed**: it fell |
| 2 | k4 reads 22.5% or more | 20.6% [18.9, 22.4] | **failed** |
| 3 | k4's entropy falls below 1.5 | 1.65 at 350, from 2.21 | **failed** narrowly |
| 4 | k3 still wins 90% or more alone among four GD Defensive | 75.6% [74.3, 76.9] | **failed** |
| 5 | neither clears 22.5%, both within two points of 19.3% | k4 within it; k3 seven points below | **failed** as written |

**What it settles.** (Read on the trainer before its bootstrap was repaired, and not repeated since: "Where the line stands" holds the league open.) The league's weak opponents are load-bearing, not wasted: without them the learner lost to everything, GD Defensive and its own anchor included, within 50 iterations, against only its own snapshots and two anchors. Training only among its own kind lets the policy drift into play that beats its recent selves and nothing else, the failure a fixed, diverse league exists to prevent. So cause 3 in that form is ruled out, and its opposite is confirmed: the league's breadth is what holds the policy. The entropy bonus at 0.003 kept everything as it was, with the argmax read three points up on k1's (21.8% against 18.4%, intervals just touching) and the mirror's capped games gone, a direction rather than a result. Neither change breaks the plateau, and both read on the bucket action space, whose cap the next line removes: the entropy reading is to be repeated there before it is dropped. The trainer's verdict called k3 climbing while it slid from 20.3% to 14.4% (a fall smaller than "falling" needs at 512 games); the verdict now calls such a run unsettled, as the daily contract always defined climbing.

**The action space, rebuilt (the representation, cause 4).** The buckets can't express 22% of the teacher's moves (46% of its attacks, 15% of its trades), and stage 2 has now plateaued, so the cap is a suspect in its own right, and the owner has ruled to remove it. A second action space, "exact", sits beside the buckets: the same main choices, then an exact number (armies placed, kept back by a blitz, moved in, fortified) or the trade's set and bonus, scored by one head over a fixed set of legal candidates. Old checkpoints keep the buckets, so the anchors and learned-v1 play as before: s2-2-150 decides exactly as it did on 1,889 positions, greedy and sampled, with the same probabilities and values. The TypeScript bot that plays it is `net-v2` (`bots/net-v2/`), a harness label only until a weight set is trained and measured.

Its first reading, the share of the teacher's moves it can express, on every held-out game of the recording (3,920 games, 3.1 million moves; `imitate.py measure`):

| Kind | Moves | Buckets can't express | Exact can't express |
|---|---|---|---|
| all | 3,119,327 | 22.0% [21.9, 22.1] | 0.03% |
| place | 406,260 | 11.7% [11.6, 11.8] | 0 |
| trade | 91,926 | 14.8% [14.6, 15.1] | 0 |
| attack: blitz | 1,122,570 | 51.4% [50.9, 51.9] | 0.08% [0.07, 0.09] |
| attack: battle | 137,140 | 0 | 0 |
| move-in | 774,929 | 4.2% [4.1, 4.3] | 0 |
| fortify | 266,956 | 5.9% [5.8, 6.0] | 0 |

The argument has 48 slots. A range wider than that (4% of blitzes, 5% of move-ins, 6% of fortifies, ranges up to 610 armies) keeps every count within twelve of either end, both halves, and the rest spread evenly between, so the misses left are mid-range keep-backs of very large stacks; every such decision is counted as `overflow` in training. Two things are unmeasured until it runs on a GPU: that its step still captures as one CUDA graph, and its memory at the trainer's batch. And its entropy is over up to 48 arguments where the buckets had three, so the entropy bonus weighs differently on it.

**The imitation on it: imit-x and imit-y (pushed, not yet read).** One Kaggle session (`risk-train-imit-x-imit-y`, 9 hours) trains a seed pair of exact-space nets on the same recordings (`runs/imitate/native-v2`), each started from imit-1's trunk and main heads with the argument head fresh (`--init runs/imitate/imit-1/best.pt`), in full precision, up to 100 million samples (imit-1's budget), seeds 1 and 2; then reads each one's held-out agreement and its panel at 1,024 games. `python -m riskgpu.kaggle.launch fetch imit-x` (from `gpu/`) brings both back once `kaggle quota` and `launch status imit-x` show the session over. They are read against imit-1's `read.json` and `panel.json`.

| # | Prediction | Confidence |
|---|---|---|
| 1 | Move agreement on attacks beats imit-1's 34% by ten points or more, on both seeds | 70% |
| 2 | Main-choice agreement stays within two points of imit-1's 65% (the trunk and main heads start from it) | 80% |
| 3 | Sampled alone among four sw128b-450 at or above imit-1's 14.3% [11.5, 17.5]: sampling no longer pays for amounts the buckets forced | 60% |
| 4 | The two seeds' attack agreements within two points of each other | 75% |

What follows: if 1 holds, stage 2 runs from the better seed on the exact space, base recipe (k1's league, the entropy bonus read again there, since k4's reading was on the buckets), against s2-2-150 as the headline anchor. If 1 fails, the amounts weren't what the copy got wrong, and cause 4 in this form is ruled out.

**Where it runs.** Kaggle's week refreshes on Saturday at 00:00 UTC (`kaggle quota`), so stage 2's first exact-space session belongs in the week the imitation lands. Modal's monthly credit (the skill's `budget.md`) runs this trainer at the eGPU's speed in bf16 on an A10; its launcher (`docs/modal.md`) runs detached on a chosen GPU, refuses a push whose worst case would take the month past $28, and was smoke-tested end to end; its imitation path and a push of committed code are untried. Still unmeasured on any host: the share of an iteration the GPU sits idle (`nvidia-smi`'s busy share through the rollout and the update), which decides whether two runs should share one GPU.

**A second reading of the plateau, and three tests of it.** Read from the runs' own logs, apart from the action space: stage 2's whole gain came in its first 15 to 50 iterations, while the policy's entropy fell from 1.02 to 0.6, so it was the copy sharpened and its stall fixed, errors with large advantages. From iteration 60 the entropy climbs to about 2 under a bonus of 0.01 with no change in strength, stays at 1.65 under 0.003, and with the bonus off falls to 0.28 with no gain either: the win's gradient is weaker than a small bonus, in either direction. And k3 moved 20 points in 75 iterations, so the policy isn't frozen; it has no direction up. Four candidate reasons, none yet measured:

- **The value head is the ceiling, and its 96% doesn't say otherwise.** GAE at λ = 0.95 over a seat's own decisions credits a move across about twenty decisions, less than a turn, and bootstraps from the value head past that, so the policy improves only as far as the value head ranks a turn's outcomes. The explained variance the trainer logs is against those bootstrapped returns, mostly the head's own predictions. Against real outcomes the only reading is imit-1's, 42%. So the diagnosis above ruled noisy targets out on a number that can't rule them out.
- **The network is small** (cause 8). imit-1-f16 agreed with the teacher on 60.0% of its own training decisions after 25 epochs of 780,000 of them: a net that can't memorise that is short of capacity or of steps, and every imitation here was 128 × 4. The size sweep that chose it was read on from-scratch PPO, where the gradient's noise hides a size's effect.
- **Exploration is per decision and skill is per turn.** A turn is twenty to forty linked decisions; sampling each alone rarely tries a better plan whole.
- **The buckets** (above). s2-2-150 is +170 win Elo over rule-v7.1 on them, so they didn't stop it passing its teacher's class; expected here to be a one-time gain on the exact space, not the plateau's cause. The exact-space stage 2 still runs on Kaggle's hours, which nothing else here needs, as the test of that expectation: predicted to gain quickly on its own start and flatten within 30 win Elo a seat of s2-2-150 (75%).

The tests, on Modal's credit, since the eGPU is away:

| # | Test | Prediction | Confidence |
|---|---|---|---|
| 1 | Capacity: the sixteenth of the recording at imit-1-f16's budget and schedule, at 128 × 4 (the control), 256 × 6 and 384 × 8 (`modalgpu`'s imitation runs) | The control repeats 60% ± 1 on training decisions; 256 × 6 reaches 70% or more | 60% |
| 2 | The value head against real outcomes: s2-2-150 in every seat of 5-player games, each decision's value joined to its seat's final score (`calibrate.py`) | Explained variance under 60% overall, and under 25% in the first third of a game | 65%, 60% |
| 3 | Averaged weights: s2-2's snapshots at 150 to 225 averaged (`average.py`), read on the panel | No gain: sampling alone among four s2-2-150 within two points of par | 60% |
| 4 | The improvement operator (cause 7): the net's top four moves each played out eight times to the turn's end with fresh dice, scored by the value head (`search.py`), alone among four of the raw net at its most likely move | 25% or more of decisive games, against a par of 20% | 55% |

**Test 2 read: held, and it found a defect.** `calibrate.py` on s2-2-150, 128 five-player games on the laptop's CPU, sampling, none capped, intervals by bootstrap over games. Against the real final score the value head explains 45.6% [43.7, 47.7] of the variance in the mirror (79,440 decisions) and 31.2% [19.2, 40.6] alone among four sw128b-450; in a game's first third 9.6% [7.3, 11.9] and 1.0% [−6.1, 8.1], in its first fifth 5.0% [3.0, 6.9] and −1.7%. A least-squares fit of the outcome on the seat's territory share and army share does as well in every bucket (46.7% overall in the mirror). And it is pessimistic: in the mirror's first fifth it predicts −0.61 where the outcome averages −0.18, and every calibration bin from −0.8 to 0 sits 0.2 to 0.5 under the outcome; on fresh 5-player deals its slots sum to −2.98 where a decisive game's scores sum to −1.

A cause is in the trainer's code, its effect on the plateau not yet measured: `Env.bootstrap` reads every seat's value from the acting seat's view at the rollout's end. When another seat is acting there (about four times in five at 5 players) the learner's bootstrap is an other-slot value, and the other slots are trained only on the final scores of the seats beside a deciding learner, mostly the league's weak bots, and only where a game ended inside the rollout. A game is ten to fifteen rollouts long, so nearly every return is chained through that reading, and the 96% the trainer logs is agreement with it. The cheapest test: bootstrap each learner seat from its own view (or carry its last decision into the next rollout, the usual way in a turn-based game), train on from s2-2-150 on one seed, and read the fresh-deal value and `calibrate.py` again before the panel.

**Test 1 read: held; the capacity gate is open.** On the sixteenth of the recording (980 games, 758,000 decisions), 18.8 million samples on today's cosine schedule, on Modal's A10s:

| Net | Weights | Fit on its own training decisions (main, move) | Held-out main, best checkpoint, 3,920 games |
|---|---|---|---|
| 128 × 4 (the control) | 842,000 | 61.5%, 47.2% | 56.3% [56.1, 56.5] |
| 256 × 6 | 4.84 million | 79.7%, 60.4% | 57.0% [56.8, 57.3] |

The control repeats the old trainer's 60.0% within a point and a half. The larger net fits eighteen points more of what it is shown, so the small net's two thirds was capacity, not steps. On this little data the larger net then overfits (its last checkpoint reads 54.3% held out, its best 57.0%), which is the data's size and not the net's fault: the full recording is sixteen times this one, and there the small net fits training and held-out decisions alike (65.6% and 64.8%), short of both. 384 × 8 was refused by the month's ceiling beside the runs in flight and isn't needed to open the gate.

**The gate's run: big-256x6.** One change from imit-1: the net's size, 256 × 6, on the whole recording, bucket space, 100 million samples, seed 1, on Modal, with its agreement and panel read as imit-1's were.

| # | Prediction | Confidence |
|---|---|---|
| 1 | Held-out main agreement 68% or more (imit-1: 64.8%; the fixed schedule's imit-2: 64.0%) | 65% |
| 2 | Turn-start placement 45% or more (imit-1: 41.5%) | 55% |
| 3 | Its fit on training decisions is above its held-out agreement by under three points: not yet overfitting at this data | 60% |
| 4 | On the panel, argmax alone among four sw128b-450, 36% or more (imit-1: 31.0% [27.2, 35.2]) | 50% |

What follows: 1 holds, the larger net is the base of the next learned bot: it is trained on by PPO with the carried bootstrap (if b1 reads trusted), its turn time in the TypeScript export is measured, and 384 × 8 is read on the full recording to see whether the curve is still rising. 1 fails with 3 holding, the teacher's remaining third isn't capacity at this size: the next read is what the net gets wrong by decision kind. 3 fails, more recorded games come before more weights.

**The bootstrap's test: b1 and b0.** One change, the bootstrap, on stage 2's recipe as k1 ran it, from s2-2-150, one seed, 100 iterations on Modal in bf16: b1 with a learner seat's bootstrap taken only from values the net gives for that seat, b0 the control with the old reading. The value head has to learn its targets again, about 0.4 higher early in a game, so the first tens of iterations may dip.

| # | Prediction, at iteration 100 | Confidence |
|---|---|---|
| 1 | b1's slot-0 value on fresh 5-player deals is within 0.15 of its learner seats' mean score there (s2-2-150: −0.56 against about +0.28 across the league's tables); b0's stays below −0.4 | 80% |
| 2 | `calibrate.py` on b1 in the mirror: 20% or more of the outcome's variance explained in a game's first third, from 9.6% | 55% |
| 3 | b1 is not below b0: sampling alone among four s2-2-150, b1's reading is not under b0's by more than their interval | 75% |
| 4 | b1 breaks the plateau: 23% or more alone among four s2-2-150, its interval clear of par, where b0 reads par | 35% |

What follows: 1 and 4 hold, the fix is the base of every later run and a seed pair runs on from b1. 1 holds and 4 fails, the defect was real and not the plateau's cause; the fix stays, and tests 1 and 4 above decide between size and search. 1 fails, the mechanism is wrong or the fix is, and the fresh-deal value is traced before anything else trains.

**b1 and b0 read: the bootstrap was the plateau.** Both trained 100 iterations (105 million decisions) from s2-2-150 on Modal's A10s, same recipe and seed, and were read sharply (4,096 games a reading) at 50, 75 and 100.

| Sharp, at iteration 100 | b1 (carried) | b0 (the old reading) |
|---|---|---|
| Sampling alone among four s2-2-150 (par 20%) | 44.9% [42.8, 47.1] | 17.6% [16.0, 19.3] |
| Argmax alone among four s2-2-150 | 45.5% [43.3, 47.6] | 17.0% [15.4, 18.7] |
| Sampling, four against one s2-2-150 (par 80%) | 96.3% [95.4, 97.1] | 68.2% [66.2, 70.2] |
| Argmax alone among four sw128b-450 | 77.7% [75.8, 79.4] | 29.1% [27.2, 31.2] |
| Argmax alone among four imit-1 | 92.3% [91.0, 93.4] | 75.3% [73.4, 77.1] |
| Argmax alone among four GD Defensive | 98.9% [98.5, 99.1] | 92.3% [91.4, 93.1] |
| Value on fresh deals, beside the learner seats' mean score | +0.41, +0.32 | −0.39, +0.31 |

b1's headline climbed at every sharp reading: 37.7% [35.6, 39.8] at 50, 42.0% [39.9, 44.2] at 75, 44.9% at 100, and was still climbing when the run ended. By the Luce model that is about +200 win Elo a seat over s2-2-150 alone among it and about +320 four against one. b0 slid below its start, as k1 did after 200. Health in b1: KL 0.005, the carried decisions 4% of each update and a rollout old on average (1.09), entropy 1.46 at 100 after 2.27 at 50. Two readings to watch: its training games lengthened (85 player-turns a game at 100, b0's 61) and 1.6% reached the cap (b0's 0.1%).

| # | Prediction | Reading | |
|---|---|---|---|
| 1 | b1's fresh-deal value within 0.15 of its learner seats' score; b0's below −0.4 | b1 +0.41 against +0.32; b0 −0.39 (−0.61 at 5 players) | **held** for b1; b0 a hundredth short of the mark |
| 2 | `calibrate.py` on b1: 20% or more explained in a game's first third | 2.2% [−4.8, 9.0] in the mirror's first third; 36.5% [30.1, 42.6] overall | **failed** |
| 3 | b1 is not below b0 | 44.9% against 17.6% | **held** |
| 4 | b1 reads 23% or more alone among four s2-2-150, its interval clear of par | 44.9% [42.8, 47.1] | **held** |

The value head on b1-100 (`calibrate.py`, 128 five-player mirror games on the laptop, sampling): the pessimism is gone, every calibration bin below zero within a tenth of the outcome where s2-2-150's sat 0.2 to 0.5 under, and it now beats the board-share fit overall (36.5% against 30.7%). It reads a little high between +0.2 and +0.6 (predicting +0.30 where the outcome averages +0.09), as a head trained among the league's weak bots would among its equals. And early in a game it still tells nothing apart: 2.2% in the first third, where the share fit explains 6.5% and the stage of the game alone 5%. Whether anything can be told there, among five equal seats, isn't known; a search that plays a turn out is one way to find out. The same games carry the stall's warning: b1-100's sampled mirror games run 1,580 decisions each, s2-2-150's 620, and 5 of the 128 reached the cap where none of s2-2-150's did.

What it settles: every PPO run of this line, the from-scratch ones included, trained on returns bootstrapped from another seat's view. The carried bootstrap is the base of every run from here, and s2-2-150's plateau was the defect's, not the method's, the league's, the entropy bonus's or the buckets'. b1-100 is the panel's new anchor beside s2-2-150, which it has nearly outgrown (four against one reads 96%).

**The search gate read: open.** `search.py` on s2-2-150, on the laptop's CPU: the net's top three moves at each placement and attack played out six times each to the searcher's own next turn, fresh dice and resampled hidden cards, scored by slot 0. The searcher alone among four of the raw net at its most likely move won 30.8% [28.0, 33.7] of 1,024 games; the control, the same seat and deals with no search, 20.2% [17.9, 22.8]. Prediction 4 of the tests above (25% or more) **held**: about +100 win Elo a seat from a shallow search, on a net whose value head was the defective one. The search overruled the net's first choice at 32% of the placements it searched and 25% of the attacks. It cost 535 net evaluations a searched decision, 26,000 a game.

**imit-x and imit-y read (the exact action space).** Held-out agreement with the teacher, both seeds within a tenth of a point:

| | imit-1 (buckets) | imit-x, imit-y (exact) | big-256x6 (buckets, 256 × 6) |
|---|---|---|---|
| Main choice, all decisions | 64.8% | 72.4% [72.2, 72.5] | 68.2% [68.0, 68.4] |
| Whole move, all decisions | 49.4% | 63.9% [63.7, 64.1] | 52.0% [51.8, 52.2] |
| Whole move, attacks | 33.8% | 66.7% | 36.2% |
| Turn-start placement, main | 41.5% | 42.2% | 43.2% |
| Argmax alone among four sw128b-450 | 31.0% [27.2, 35.2] | 29.9%, 31.5% | 32.0% [28.1, 36.2] |
| Argmax alone among four imit-1 | | 50.4%, 52.6% | 48.6% [44.3, 53.0] |
| Argmax mirror capped | 37.0% | 25.3%, 27.1% | 10.6% |

imit-x's predictions: 1 (attacks' move agreement up ten points or more) **held**, by 33; 2 (main within two points of 65%) **failed** upward, at 72.4%, the exact amounts and a second hundred million samples on imit-1's trunk together; 3 (sampling alone among four sw128b-450 at or above 14.3%) **held** on both seeds (19.0%, 15.6%); 4 (seeds within two points) **held**. big-256x6's: 1 (68% or more) **held**, at the mark; 2 (turn-start placement 45% or more) **failed**, 43.2%; 3 (fit within three points of held-out) **held**, 70.7% against 68.3%; 4 (36% or more alone among four sw128b-450) **failed**, 32.0%. So both levers copy the teacher better, the exact space by more, and neither copy plays much better than imit-1 by itself: a copy's strength is set by what PPO then makes of it, which is what b1 shows. Both remain what the next base is built from: the exact space at 256 × 6 is the copy to make next.

**The next runs, by the chart.** A checkpoint beat the anchor, so b1-100 goes to the gauntlet and, clearing its bar, is seated as a new version; and the recipe is climbing, so it trains on:

- **b1 resumed on Modal**, the same run, to iteration 400 or the month's cap, with b1-100 in the panel. Prediction: alone among four b1-100, sampling, 25% or more at its next sharp reading, its interval clear of par (60%); the training games' cap rate stays under 5% (65%).
- **b2 on Kaggle**: b1's recipe on seed 1, from s2-2-150, in full precision. The seed the result is checked on before anything is built on it. Prediction: 35% or more alone among four s2-2-150 at its last sharp reading (80%).
- **x1 on Kaggle**, beside b2: the same recipe on the exact action space, from imit-x, the run the plateau was once expected to wait for. Prediction: by its last reading it is above imit-x's own start against s2-2-150 (argmax 11.7% alone among four) by more than its interval (85%), and at or past par against s2-2-150 (50%): whether a better copy on a larger action space ends higher than b2 from a weaker one is the question its later sessions answer.

**The seating bar for b1-100**, fixed before its gauntlet (`src/projects/risk/CLAUDE.md`, "Measuring bots"): the TypeScript export passes the parity test, and `net-v1~{"weights":"b1-100","pick":"argmax"}` reads better than learned-v1 (s2-2-150) one-in and not worse one-out at 5 players on train and holdout seeds, and not worse than rule-v7.1 at any table of 3 to 6 in either mixture. It runs on GitHub Actions.

**Against learned-v1, train seeds: better in both mixtures** (Actions run 44082103385; its results are kept in `gpu/runs/gauntlets/b1-100-learned-v1-train/` and imported when the weight set reaches `main`). Alone among four learned-v1 it won 43.8% [33.4, 54.7] of 80 decisive games against a par of 20%; four against one learned-v1, 96.5% [91.4, 98.6] of 115 against 80%; win Elo +246, finishing-order Elo +26, no game capped. The harness reads what the GPU panel read (44.9% and 96.3%), on the reference engine and the TypeScript export, so the panel orders this pair as the judge does.

On holdout seeds (run 44092048811, kept in `gpu/runs/gauntlets/b1-100-learned-v1-holdout/`) the same: 43.5% [33.5, 54.1] of 85 alone among four, 97.3% [92.3, 99.1] of 110 four against one, win Elo +251, none capped.

**Against rule-v7.1, 3 to 6 players, train seeds: better at all eight tables** (run 44082108627, kept in `gpu/runs/gauntlets/b1-100-rule-v7.1-train/`). Alone among copies of rule-v7.1 it won 86.1%, 81.3%, 86.7% and 75.0% of decisive games at 3, 4, 5 and 6 players, against pars of 33%, 25%, 20% and 17%; in numbers against one, 93.1%, 95.6%, 97.2% and 98.4% against 67%, 75%, 80% and 83%. Win Elo +419, finishing-order Elo +230, 565 games. The capped games are its own tables': none alone among rule-v7.1, 2.2%, 0.9% and 6.1% with three, four and five of it at a table. **b1-100 clears its seating bar**, and is seated as learned-v2 once the parity test's tolerance is set from a measurement and the seatable ratings run has rated it.

**b1 resumed, 100 to 220: no gain past b1-100, a stall growing, and the losses NaN from iteration 194.** The run was stopped at 220 and fetched. Against b1-100 (sampling alone among four, 512 games, par 20%) it read 12.7% [8.9, 17.9] at 125, 24.0% [19.0, 29.7] at 150 and 20.3% [15.6, 25.9] at 175; against s2-2-150, 46.9%, 45.7% and 43.4%, b1-100's own level. Its training games lengthened from 85 player-turns to 130 to 150, their cap rate rose from 1.6% to 11% to 15% (20% to 24% near 135), and the argmax mirror capped 86% of its games at 125, 12.5% at 150 and 5% at 175. Held decisions were completed up to 84 iterations after they were taken. Every loss was NaN from iteration 194's update on, and the trainer ran on for 26 iterations on weights that weren't numbers: it has no stop on a loss that isn't finite. Both predictions written for the resumed run **failed** (25% or more against b1-100; a cap rate under 5%). So the carried bootstrap bought one step of about 250 Elo in a hundred iterations, and what follows it is the stall this game has drawn every learner here toward, with a second defect on top. By the chart the trainer isn't trusted until the NaN's cause is named and fixed and the trainer stops itself on one; the stall is the diagnosis after it (cause 2 and cause 9, `references/diagnosis.md`). b2 and x1, already on Kaggle on the same trainer for 100 iterations each, are read with this in mind: their cap rates and game lengths beside their strength.

**The NaN, named and fixed.** Each minibatch normalises its own advantages by their spread, and iteration 194 had 524,289 samples: sixteen minibatches of 32,768 and one of a single sample, whose spread isn't a number. That one sample's loss took every weight with it. It was reproduced on the CPU from snap-175 and it is the only iteration of the 220 whose count leaves a remainder of one; it came after the resume because the learner sat at its capacity of 524,288 decisions a rollout, a few either side of that count. An update's samples now split into minibatches of nearly equal size, the trainer stops before the optimizer's step on any loss or gradient that isn't finite and writes what reproduces it, and no snapshot is written from weights that aren't numbers. b2 and x1 on Kaggle run the trainer as it was and carry the same small risk.

**What is known about the stall, from the code and b1's log.** Proven: a capped game's score does reach the carried chain; the league didn't change at the resume; held decisions two or more updates old are under half a percent of the samples, too few to steer the policy (they now train the value only). And three facts about the trainer, each a candidate cause with a run of its own:

- **The cap's score pays for stalling.** A capped game's survivors score their place among the survivors less a half, so two survivors score −0.5 each, above the bottom half of real finishes: a seat that expects to lose does better by never finishing. The skill's rule is that a cap is never a result.
- **Under saturation the same games wait.** The learner acts on at most half the batch's rows a step, served lowest row first, and the rows are laid out by table size, so when more are due the 6-player and then the 5-player games freeze. They are under-sampled and their games span many more updates.
- **Every game is dealt at once** at a start and at a resume, so the first twenty iterations hold no late-game positions and then a wave of them; b1's first session shows the same wave after its own deal (games lengthening to 120 turns by iteration 55, the mirror capping 11.5% at 50, recovered by 75), the resumed one a larger one and a second rise at 165 to 193.

Not known: whether the stalling is a losing seat turtling, every seat growing passive, or argmax play alone; `stall.py` reads that on the checkpoints at 50 to 175 on the laptop. The runs that follow it, each one change beside a control from b1-100: capped survivors scored as a loss, the longest-waiting rows served first, and a start whose games are spread through their stages.

**What kind of stall: `stall.py`'s reading.** Seven checkpoints (s2-2-150, b1 at 50 to 175), 56 five-player mirror games each on the same deals, sampling and argmax, on the laptop; intervals by bootstrap over games; the tables are in `gpu/runs/readings/stall/`.

- **Not argmax alone.** b1-125 caps 79% [68, 89] of its sampled games and 86% [75, 95] of its argmax ones; b1-150 caps more sampled (38% [25, 52]) than argmax (5% [0, 12]). At every checkpoint the share of turns that end without an attack in argmax games equals the sampled policy's own probability of ending there to within three points.
- **Not a losing seat turtling.** Seats behind attack less than seats ahead at every checkpoint, the old net that never stalls included (a gap of 0.35 [0.29, 0.40] for s2-2-150, 0.28 [0.23, 0.34] for b1-125). And the net doesn't expect the cap's score: the survivors of b1-125's capped games read +0.27 and +0.39 on their last decisions and scored −0.77 and −0.66.
- **Not passivity, at 125.** b1-125 ends the fewest turns without an attack of any checkpoint (15.5% sampled, 10.7% argmax). Past turn 400 it makes about five attacks a turn and captures four to five territories a turn (b1-100: 1.7), and the armies on the board fall to 155 to 290 by turn 400, the opposite of hoarding. Most of its capped games end with two seats left (37 of 48 argmax, 23 of 44 sampled).
- **So b1-125's stall is a churn between two survivors**: territories change hands every turn and neither closes the game. Its value head reads +0.41 to +0.54 past turn 400, about what an even fight for the win is worth, in games that end at the cap. The net can't see the cap coming: a training game's cap is drawn between 150 and 600 player-turns so that a policy can't count to it. The elapsed turn is among its inputs (an earlier version of this line said it wasn't), but its own game's cap isn't, so the cap is a hazard it can't condition on, and nothing in the win reward prefers a win now to a win later.
- **b1-150 and b1-175 are a second change**: seats that aren't leading attack less (26.0% [23.1, 28.6] of turns without an attack at 150, 17.7% [15.4, 19.9] at 100; seats in the middle from 8% to 17%, seats behind from 23% to 43% or more, seats ahead unchanged), with a hundred more armies on the board at turn 100. Whether that is seats expecting to lose or a standoff among the non-leaders this reading can't tell.

Two changes the reading points at, beyond c1's: a preference for the sooner win (a discount on the terminal score by the game's length: a time preference on the goal itself, not a reward for a proxy), and the turn among the net's inputs, with the cap scored as a loss so that seeing it coming can only teach finishing. Each waits on c1's reading, since c1 tests the plainest of the three.

**The stall's runs: c0 to c3.** Each is b1's recipe from b1-100 for 100 iterations on a fresh optimizer, read against b1-100, with the repaired update: c0 the control (the cap scored as before, the lowest rows served first, one deal), c1 with a capped game's survivors scored −1 (`--cap-score loss`), c2 with the longest-waiting rows served first (`--serve oldest`), c3 with its games spread through their stages before training (`--deal-spread 30`). c1 runs first, alone, on what is left of Modal's month, for a direction by morning; c0 and c1 then run as a pair on one Kaggle session, the comparison that counts, and c2 and c3 on the session after.

| # | Prediction for c1 | Confidence |
|---|---|---|
| 1 | Its training games' cap rate over iterations 75 to 100 stays under 3% (b1 resumed: 6% to 15% over its matching stretch) | 60% |
| 2 | Its argmax mirror caps under 5% of its games at every panel reading (b1 resumed: 86% at its first) | 55% |
| 3 | Sampling alone among four b1-100, 25% or more at iteration 100 | 35% |

What follows: 1 and 2 hold, the cap's score was paying for the stall and `loss` is the base; whether strength then climbs is 3, and c0 beside it on Kaggle says how much of that is the change. 1 or 2 fails, the stall isn't a seat choosing the cap's score, and c2, c3 and `stall.py`'s reading say which of the other two it is.

**c1 read: all three predictions failed, behind a restart.** Modal restarted c1's container near iteration 49; it resumed from its checkpoint at 25 with every game dealt again, and ran out of its hours at iteration 86. Before the restart it showed the deal's usual wave: games lengthening from 60 player-turns to 135, 8.8% capped at 40 and 3.3% by 49, the argmax mirror capping 26% at 25. After it, the run collapsed: 51% to 80% of its training games capped from 50 to 75, 20 to 340 games finished an iteration where a thousand is usual, the mirror capped 99.6% at 50 and 85% at 75, and sampling alone among four b1-100 it won 2.2% [0.9, 5.0] at 50 and 4.5% [2.5, 8.2] at 75 (four against one: 8.5% and 14.5%, par 80%). From 80 it was recovering, 5% capped at 86 and games finishing again, at 250 player-turns a game. Prediction 1 (under 3% capped over 75 to 100), 2 (the mirror under 5% at every reading) and 3 (25% or more against b1-100) **failed**. With no control beside it and a restart inside it, it doesn't say what scoring the cap as a loss does. What it adds is a third stall that follows a deal: b1's first fifty iterations, b1 twenty-five iterations after its resume, and c1 twenty-five after its restart, each a stretch of updates on openings alone and then late games played badly. That is c3's cause, so c3 and its control are the next session on Kaggle, ahead of c1's pair; and a run on Modal now needs its games spread at every restart, since a restart there is a deal.

**c0 and c3, one Kaggle session.** Both from b1-100, b1's recipe, 75 iterations in full precision, the cap scored as before and the lowest rows served first in both; c3 alone spreads its games over 30 rollouts before training.

| # | Prediction | Confidence |
|---|---|---|
| 1 | c0 shows the wave: its argmax mirror caps 25% or more of its games at iteration 25 or 50 | 80% |
| 2 | c3 doesn't: its argmax mirror caps under 10% at 25 and at 50 | 55% |
| 3 | c3's training games cap under 3% at every iteration | 50% |
| 4 | c3 gains on b1-100: sampling alone among four, 25% or more at its last reading | 30% |

What follows: 1 and 2 hold, the deal is the stall's driver; every run spreads its games, at a start and at every resume, and whether the climb then resumes is 4 and the sessions after. 2 fails with 1 holding, the stall isn't the deal's alone and the cap's score and the service order are read next, as a pair each. 1 fails, the wave isn't a property of the recipe from b1-100 on these GPUs and b1's and c1's are read again before anything is concluded.

**The search reading on b1-100: held, and the gain is larger than on s2-2-150.** On the laptop's CPU, 1,024 games each, the searcher (three candidates, six rollouts, its own value head at the leaf) alone among four of the raw net at its most likely move. The control, searching nothing, read 21.1% [18.6, 23.7], par. The search read **40.8% [37.8, 43.9]**, against the prediction of 25% or more (60%). That is about +175 Elo a seat by the Luce model, where the same search on s2-2-150 read 30.8% (about +100). It overruled the net's choice at 30% of the decisions it searched, and 29 of its games capped against the control's 41. So a shallow search adds more on the net with the repaired value head, not less: the search gate is open wider, and stage 3 (the search's choices distilled back into the policy) is the line with the most measured headroom here. The reading took 12 hours on eight cores for about 139,000 searched decisions; recording those choices as training targets needs the GPU engine or the TPU, not the laptop.

**c3-75's gauntlets: stronger than learned-v2 everywhere, and it caps more games in numbers.** On Actions (runs 44264644199, 44264649767, 44264655212), `net-v1~{"weights":"c3-75","pick":"argmax"}`:

- **Against learned-v2 at 5 players: better alone and better in numbers, train and holdout.** Alone among four, 32.1% [25.5, 39.5] and 29.2% [23.7, 35.3] (par 20%); four against one, 88.9% and 88.1% (par 80%). Win Elo over learned-v2 +116 and +96; by finishing order +53 and +49. The panel's reading (29.0% and 85.2%) was the harness's.
- **Against rule-v7.1: better at all eight tables**, +433 win Elo (learned-v2's gauntlet read +419).
- **The cap.** In numbers against one rule-v7.1 its games cap 5.2%, 9.4%, 4.8% and 23.6% at 3 to 6 players, where learned-v2's capped 0%, 2.2%, 0.9% and 6.1%. Against learned-v2 at 5 players, 3% to 4% either way round.
- **Its provisional Elo is 2068 ± 14** from the three gauntlets (`risk:ratings -- --provisional`), about 100 above learned-v2's 1964.

So the bar's first three conditions hold and its last doesn't: several c3-75s at a table reach the cap about four times as often as several learned-v2s. **Ruled by the owner: c3-75 is held, not seated.** The next seat waits for the stall's fix (d0 to d2). The branch `risk/learned-v3-seat` keeps it (registered as learned-v3, its provisional Elo written, its checks green) in case it is wanted later; a bot seated after the fix takes the name learned-v3 instead.

**Stage 3's first piece is built: the search recorded, and distilled.** `record.py` plays the search with the net in every seat and keeps, for each searched decision, the state, the candidates with their rollout means and the policy's own probabilities, the choice, and every seat's final score. `distil.py` trains a net on a recording from a checkpoint: the policy to the search's choice (or, with `--target soft`, to the candidates' values), the value head to the real outcome, held out by game, on imitate's fixed schedule. It reports held-out agreement with the search split by whether the search overruled the net, which is the number that matters: at the start it is 0 on the overruled decisions and 1 on the kept ones by construction. A Kaggle reading can chain record, distil and panel in one session (`docs/kaggle.md`). By the search reading's own counts, a 5-player self-play game holds about 680 searched decisions at 485 network rows each; what a T4 records in an hour is an assumption until the first session's `record.json` says.

**e1, the first expert iteration, for the week's refresh**, on the second GPU of d2's session: record the search (three candidates, six rollouts) in self-play at 5 players on the seated net for about six hours with the skipped decisions kept, distil it into that net with the hard target, read the result on the panel.

| # | Prediction | Confidence |
|---|---|---|
| 1 | The recording's games cap under 10% | 65% |
| 2 | Held out, the distilled net makes the search's move at 30% or more of the decisions where the search overruled it, and at 90% or more of those it kept | 65% |
| 3 | The distilled net gains on its base: at its most likely move alone among four of it, 25% or more, its interval clear of par | 50% |
| 4 | Its argmax mirror caps no more than its base's | 55% |

What follows: 3 holds, the loop is closed once, and the next sessions repeat it on the new net (record, distil, read), with the recording grown as long as agreement on the overruled decisions keeps rising. 2 holds and 3 fails: the net copies the search's choices and doesn't play better, so the choices that matter are too rare or the six-rollout choice too noisy; the soft target and a recording with more rollouts are read next. 2 fails: the net can't fit the search's choices from this much data, and the recording is doubled before anything else changes.

**c0 and c3 read: the deal makes a wave, the spread removes it, and c3 gained on b1-100.** One Kaggle session, both to iteration 75, never restarted. The panel is 512 games, 256 where a lone seat is read; the week's hours ran out before a sharp reading.

| # | Prediction | Read | |
|---|---|---|---|
| 1 | c0's argmax mirror caps 25% or more at 25 or 50 | 68.0% [63.8, 71.9] at 25 | **held** |
| 2 | c3's caps under 10% at 25 and at 50 | 1.8% and 3.9% | **held** |
| 3 | c3's training games cap under 3% at every iteration | under 1.5% to iteration 45, then 3% to 5.9% | **failed** |
| 4 | c3 gains on b1-100: sampling alone among four, 25% or more at its last reading | 29.0% [23.7, 35.1] | **held** |

- **The deal's wave is real and it passes.** c0, dealt at once, finished no game for two rollouts, then its games lengthened to 148 player-turns with 12% capped at 40, and its argmax mirror capped 68% at 25. By 50 the mirror was at 18.6% and by 75 at 1.6%, with training back near 100 player-turns. It cost c0 its first fifty iterations: against b1-100 it read 13.0% sampling at 25 and never cleared par.
- **The spread removes it.** c3's training games ran 76 to 95 player-turns from the first rollout, and its mirror stayed under 5%.
- **c3-75 is past b1-100.** Alone among four b1-100: 29.0% sampling and 30.4% [24.9, 36.5] at its most likely move; four against one, 85.2% and 89.2% [84.7, 92.5] against a par of 80%. Alone among four s2-2-150 at its most likely move, 51.2%. It is the best checkpoint here, and a seating candidate.
- **The slow stall is still coming.** c3's training games lengthen from 90 player-turns at 55 to 112 at 75, and their cap rate rises from 1.4% to 4.9%: b2's drift, at b2's pace. The spread fixes the deal's wave, not the recipe's stall; d0 to d2 stand as planned, with the spread in all three.

**The seating bar for c3-75**, fixed before its gauntlet: the TypeScript export passes the parity test, and `net-v1~{"weights":"c3-75","pick":"argmax"}` reads better than learned-v2 (b1-100) one-in and not worse one-out at 5 players on train and holdout seeds, and not worse than rule-v7.1 at any table of 3 to 6 in either mixture. One more condition, new with this bot: at tables of several of it against one weak bot, it caps no more games than learned-v2 does (the ladder reads it). It is seated on its gauntlets at a provisional Elo, by `docs/actions.md`, "Seating a bot".

**b2 and x1 read: both predictions held, and b2 stalled with no deal behind it.** One Kaggle session, never restarted, ended by its hours at iteration 79 (b2) and 85 (x1). The panel is 512 games, 256 where a lone seat is read.

- **b2 held (80%).** Alone among four s2-2-150 it read 35.5% [29.9, 41.6] sampling at 50 and at 75, and 39.5% [33.7, 45.6] at its most likely move at 50. b1's gain repeats on a second seed. Against b1-100 it was still below par: 11.9% sampling and 17.4% argmax at 50.
- **Then b2 stalled, in one unbroken session.** At 75 its argmax mirror capped 86.5% [83.3, 89.2] of its games (0% at 25, 0.8% at 50), and its most likely move collapsed with it: 17.9% against s2-2-150 from 39.5%, and 1.0% against b1-100. Sampling held at 35.5%. In training the games lengthened from 72 player-turns at 50 to 127 at 75, and 2% to 3% capped from 65 on. Nothing was dealt again between 25 and 79. So **the stall is not the deal's alone**: it arrives on this recipe by itself, here between iterations 55 and 75, earlier than b1's. b1's and c1's stalls followed a deal, and a deal may still bring it on sooner, which is what c0 and c3 read; but spreading the deal can't be the whole fix.
- **x1 held both (85%, 50%).** On the exact action space from imit-x, alone among four s2-2-150: sampling 23.0%, 28.1% and 37.1% [31.4, 43.2] at 25, 50 and 75, and argmax 28.5%, 27.3% and 30.1% [24.8, 36.0], against imit-x's start of 11.7%. It was still climbing when the session ended. Against b1-100 it read 12.3% sampling at 75. Its argmax mirror caps 14% to 19% of its games at every reading, without growing: the copy's own habit, there from the start. Its training games lengthened slowly, 63 to 86 player-turns, 3% capped at the end.
- **What it adds up to.** The carried bootstrap's gain is real on two seeds and on both action spaces. The stall is the recipe's, and it is what stops every run within about a hundred iterations of its start; the best checkpoint of each run is the one before it. The exact space reached b2's level against s2-2-150 from a weaker start and hadn't flattened, so the next base trains on it. The stall's fix comes first: the two candidates already named (a score that prefers a sooner win; the game's remaining turns as an input with the cap scored as a loss) are the next test, as a pair beside a control, each read on the argmax mirror's cap rate past iteration 100.

**The two levers are built, off by default, the default path bit for bit as before** (`tests/test_stall_levers.py`). `--time-discount g` multiplies a winner's score by g^(the game's last player-turn / 100), in the terminal score and not in GAE's discount, which would also shrink a loss and so pay a losing seat to delay. `--obs-turn` adds one input, the player-turns left before this game's cap (the drawn cap in training, 600 in every evaluation); a net started from a checkpoint without it plays as that checkpoint at the start. A net with the clock exports like any other: the TypeScript observation builds the same input, counting down to the harness's cap of 600 (`bots/turn-cap.ts`).

**d0, d1, d2, the stall's test, for the week's refresh.** All three from b1-100 on b1's recipe with the games spread over 30 rollouts (unless c3 reads that the spread does harm), 125 iterations, the cap scored as before in d0 and d1. d0 is the control. d1 adds `--time-discount 0.9`. d2 adds `--obs-turn --cap-score loss`. One change each beside the control.

| # | Prediction | Confidence |
|---|---|---|
| 1 | d0 stalls: its argmax mirror caps 25% or more of its games at some reading by 125 | 75% |
| 2 | d1 doesn't: under 10% at every reading | 50% |
| 3 | d2 doesn't: under 10% at every reading | 45% |
| 4 | One of d1 and d2 gains on b1-100: sampling alone among four, 25% or more at its last reading with the mirror under 10% | 35% |

What follows: a lever that holds its mirror while d0 stalls joins the recipe, and the next base (the exact space, a larger net) trains with it; if both hold, the discount is preferred, since it needs no change to the seated bot's observation. Neither holds: the stall isn't the reward's or the clock's, and the two-survivor endgame is read directly (the league's share of endgame positions, the entropy bonus at two players) before another lever is built.

**The cap itself, read before the levers: most capped games are live, and slow** (`selfplay.stall --cap`, the argmax mirror on the CPU, 64 five-player games on the same deals to 600 player-turns and to 2400; `runs/readings/stall/`). The owner's question was whether 600 cuts off games that would have ended. Predicted: at least half of the games capped at 600 still cap at 2400 (60%). **Failed.** b2-75, the stalled checkpoint, caps 84% [75, 92] at 600 and 25% [16, 36] at 2400: 38 of its 54 capped games end given the turns, at a mean of 1007 player-turns, and every game still running at 2400 has two survivors (53 of the 54 at 600 did). The board holds 2100 armies at turn 400 where b1-100's holds about 500. c3-75, c3-25 and b1-100 cap 0 to 5% at 600 and none at 2400. So the stall is a two-survivor duel of hoarded armies that mostly ends, several times too late, and a quarter of the time not at all; it is not five seats waiting on each other. What it changes: a capped game is not proof of a dead position, so the mirror's cap rate at 600 overstates a deadlock and is read beside the same games' length at a longer cap; and the duel is where the levers must show their effect, so d0 to d2 are also read on the two-survivor games' length, not on the cap rate alone. The 600 cap stays as the harness's, since a game a person plays has to end, and what a longer one would do to training is not measured.

**d0 to d4 read: the control didn't stall and climbed furthest; neither lever earned its place.** Run on the spot machine's two A100s in bf16 (not the week's Kaggle refresh), with d2's two changes also run apart: d3 the cap scored as a loss alone, d4 the clock alone. All five from b1-100, seed 2, 125 iterations, never restarted. The panel is 512 games a check, so a lone seat's reading is ±5 points.

| Run | Argmax mirror capped at 25 / 50 / 75 / 100 / 125 | Sampling alone among four b1-100, at 125 | Its most likely move, at 125 |
|---|---|---|---|
| d0, control | 11% / 20% / 11% / 1% / 0% | 33.8% [28.1, 40.0] | 33.3% |
| d1, later wins worth less | 99% / 41% / 30% / 3% / 0% | 26.0% [20.9, 31.8] | 30.6% |
| d2, clock and cap as a loss | 12% / 14% / 4% / 37% / 0% | 19.6% [15.2, 25.0] | 27.2% |
| d3, cap as a loss | 6% / 6% / 2% / 1% / 36% | 21.9% [17.2, 27.5] | 22.3% |
| d4, clock | 6% / 1% / 3% / 5% / 0% | 28.9% [23.6, 34.8] | 35.4% |

1. d0 stalls, 25% or more at some reading (75%): **failed**, its worst 19.7% at 50, and it fell to none. 2. d1 under 10% throughout (50%): **failed**, and badly: 98.6% at 25, the discount's first effect the opposite of its purpose. 3. d2 under 10% throughout (45%): **failed**, 36.9% at 100. 4. One of d1 and d2 at 25% or more with its mirror under 10% at its last reading (35%): **held** by d1, at 26.0%, below the control.

What it says. **The mirror's cap rate is a wave, not a state**: every run but d4 passed 10% and came back, d2 and d3 from under 1% to over a third and (d2) back within 25 iterations, so one reading of it says little about a run, and the readings that ended b2 at 75 and judged b1 past 100 may have caught a wave's crest. With the cap's own reading above (capped games mostly end), the stall as a wall is not supported; what is left is that the two-survivor endgame is slow at times. **The control is the best run**: d0 rose at every reading (19, 23, 25, 29, 34% sampling against b1-100) and hadn't flattened at 125, past c3-75's 29.0%. Scoring the cap as a loss cost strength both times it was tried (d2, d3), the discount cost it early, and the clock alone neither helped nor hurt within the reading's width. So no lever joins the recipe; the recipe is b1's with the spread, and the question is how far it climbs.

**Next, on the spot machine while it lasts**: d0 and d4 continued to 300, and d0b, the control on seed 3 for 300, since one seed's 34% at 512 games is what everything above rests on. d0-125 and d4-125 are read again at 4,096 games.

| # | Prediction | Confidence |
|---|---|---|
| 1 | d0's sharp reading at 125 holds the gain: sampling alone among four b1-100, 28% or more | 70% |
| 2 | d0 climbs past 125: a reading between 150 and 300 above 125's on the same panel, by more than its interval's half-width | 45% |
| 3 | d0's mirror passes 25% at some reading between 150 and 300, and is under 10% again within 50 iterations | 40% |
| 4 | d0b at 125: sampling alone among four b1-100, 28% or more | 60% |

**e1's recording** ran beside them: one shard of 1,024 five-player games in about nine hours on a shared card, 1.07 million decisions, 499,000 searched and 30% of those overruled. Its prediction 1 **held**: 5 games of 1,024 capped.

**e1 read: one distillation of the search made the net stronger, with no self-play.** The hard target into b1-100, its best step at 3,500, then the 4,096-game panel. 2 **failed**, on its second half: held out, the distilled net makes the search's move at 34.1% [33.5, 34.8] of the decisions where the search overruled the net (30% asked) and at 87.8% [87.5, 88.1] of those it kept (90% asked); 95.4% of the skipped. 3 **held**: its most likely move alone among four b1-100, 26.8% [24.8, 28.8], and sampling 25.3% [23.4, 27.3]; four of it against one b1-100, 85.6% (par 80%). 4 **held**: its argmax mirror caps 3.4% [2.9, 4.1], b1-100's own 4.4% [3.8, 5.0]. So the loop closes once: about a quarter of the search's measured edge over the raw net (40.8% against 21.1% on this table) is in the weights after one shard. It is a smaller step than 125 iterations of self-play made on the same base (d0-125: 29.9% [28.0, 32.0] sampling, 34.0% at its most likely move, on the same sharp panel; d4-125 30.7% and 33.6%), and the two aren't exclusive: the search reads whatever net it is given.

**d0 past 125, so far** (512 games a reading): sampling alone among four b1-100, 33% at 150, 39% at 175, 40% at 200, 37% at 225, its mirror under 3% throughout; d4 35, 37, 33, 35%. The sharp reading at 125 holds prediction 1 above (28% or more: 29.9%).

**d0 to 300 and d0b to 125 read: the climb stopped near 200, and the second seed gained less.** d0 sampling alone among four b1-100 at 250, 275 and 300: 37%, 31%, 26% [20.9, 31.9]; its most likely move 32%, 35%, 35%. Of "Next, on the spot machine": 2 **failed**, narrowly: no reading past 125 cleared 125's by its half-width (39.5% at 200 against 33.8% and about 6), and the last three fall back. 3 **held**: the mirror capped 30% at 250 and 2.5% at 275, a wave again, with d4's at 56% at 250. 4 **failed**: d0b at 125 samples 23.4% [18.5, 29.1] alone among four b1-100, its most likely move 30.0%. So the control's gain is real on both seeds and smaller than d0's 512-game readings made it look; a run's best checkpoint is chosen on the sharp panel, not its last, and d0's at 175, 200, 250 and 300 are being read at 4,096 games for that.

**The sharp readings correct that: d0 peaked at 200, and the clock net is the strongest there is.** 4,096 games a check, alone among four b1-100 (par 20%), and four of it against one b1-100 (par 80%):

| Checkpoint | Sampling | Its most likely move | Four against one, at its most likely move | Argmax mirror capped |
|---|---|---|---|---|
| d0-125 | 29.9% [28.0, 32.0] | 34.0% [31.9, 36.1] | 85.2% | 0.2% |
| d0-200 | 36.3% [34.2, 38.5] | 41.1% [38.9, 43.3] | 89.8% | 3.4% |
| d0-300 | 25.9% [24.0, 27.9] | 36.1% [34.1, 38.3] | 91.2% | 0.0% |
| d4-125 | 30.7% [28.7, 32.8] | 33.6% [31.5, 35.7] | 88.6% | 0.4% |
| d4-300 | 40.5% [38.4, 42.7] | 42.6% [40.5, 44.8] | 93.6% | 0.7% |

d0 did climb past 125, to 200, and fell back by 300 in its sampled play while its most likely move held; the 512-game readings had the shape and not the sizes. **d4, the clock alone, kept climbing where the control turned**: level with d0 at 125, 14 points above it sampled at 300, and the only net past 50% alone among four s2-2-150. One seed each, so the clock's edge is a lead and not yet a finding; d4 was wrongly stopped at 300 and trains on to 600 beside d0. A seated bot plays its most likely move, so a candidate is chosen on that column: d0-200 is the best net that can be exported as the bot stands, and goes to the gauntlets as the learned-v3 candidate in c3-75's place; the TypeScript observation is given the clock so d4's can follow.

**d4b, the clock on seed 3**, 300 iterations beside d0b, the control on that seed: one seed each is all the clock's edge rests on. d0-175 read sharp at 33.8% sampled and 38.2% at its most likely move, so 200 stays d0's best; d0 from 300 to 400 is flat near 30% sampled. Prediction: at 300 on the sharp panel, d4b's most likely move alone among four b1-100 is above d0b's by more than the two intervals' overlap (50%). The same is asked of d4c against d0c on seed 4 (50%), and of d4 past 300: its most likely move alone among four b1-100 at 45% or more on a sharp reading between 400 and 900 (40%).

**Queued on the spot machine itself**, since the laptop's connection drops for hours and a step that waits on the laptop leaves the cards idle: d0 trains on from 300 to 600; and **e2**, the second expert iteration, on the strongest net there is: the search recorded on d0-300 at 5 players (4,096 games asked, shards of 512, ten hours), distilled into d0-300 with the hard target, read on the sharp panel. d4 was to stop at 300, on its 512-game readings to 225; its sharp reading at 300 reversed that (above).

| # | Prediction | Confidence |
|---|---|---|
| 1 | The search still overrules d0-300 at a quarter or more of its searched decisions (30% on b1-100) | 65% |
| 2 | e2's distilled net gains on d0-300: against b1-100 on the sharp panel, its most likely move alone among four above d0-300's own by more than the two intervals' overlap | 40% |
| 3 | d0 between 300 and 600: a 512-game reading of 45% or more sampling alone among four b1-100 | 35% |
| 4 | d0's mirror stays under 25% at every reading to 600 | 60% |

What follows: 2 holds, self-play and the search stack, and the recipe becomes a cycle of the two with the search recorded on each new best. 2 fails with 1 holding: the search's edge over a stronger net is there but one shard doesn't carry it, read next with the soft target and a longer recording before the cycle is dropped. 3 fails with d0 flat past 300: the 128x4 net on the bucket space has reached what this recipe gives it, and the next base is the exact space and a larger net, as planned.

**The day's queue read: the clock leads on every seed, clear of the control on two of three, and the clock net is past everything before it.** Every checkpoint on the sharp panel (4,096 games), at its most likely move alone among four b1-100, with its sampled play beside it:

| Seed | The control at 300 | The clock at 300 |
|---|---|---|
| 2 | d0: 36.1% [34.1, 38.3] (sampled 25.9%) | d4: 42.6% [40.5, 44.8] (sampled 40.5%) |
| 3 | d0b: 33.9% [31.9, 36.0] (sampled 30.0%) | d4b: 42.7% [40.5, 44.9] (sampled 38.2%) |
| 4 | d0c: 42.0% [39.8, 44.1] (sampled 37.0%) | d4c: 44.2% [42.1, 46.4] (sampled 39.1%) |

The clock's prediction on seed 3 **held** (d4b above d0b clear of both intervals, by 8.8 points) and on seed 4 **failed** (d4c above d0c by 2.2 points, inside the overlap: that control reached 42.0% by itself). So the clock's lead is clear on two seeds of three and 5.8 points on average, and what all three show is that the clock runs land within two points of each other where the controls wander over eight. d4 past 300 **held** its prediction (45% or more on a sharp reading): 46.0% [43.8, 48.1] at 400 and 45.5% [43.3, 47.7] at 500, where its sampled play peaks at 44.6% and four of it hold one b1-100 to 2.3%; then 41.9% and 42.0% at 600 and 700. So a run climbs for a few hundred iterations from its start and then drifts, the control's peak at 200 and the clock's at 400 to 500, and the best checkpoint is the one a sharp reading picks. d0 from 300 to 600 **failed** both its predictions: no reading of 45% sampled (its sharp readings 32.6% at 500 and 30.5% at 600, its most likely move 35% at both), and its mirror at 29% at 425 and 25% at 600. **The clock net plays long games and finishes them**: d4's argmax mirror runs 400 to 480 player-turns a game against the control's 160 to 260, with 1.5% to 16% capped; it knows how long it has. That is a reading of the harness's 600 and says nothing yet of a game with no cap, where its clock reads zero from 600 on.

**e2 read: the search still overrules the stronger net, and its distillation moved the sampled play, not the most likely move.** One shard of 512 games on d0-300, none capped. 1 **held**: the search overruled 29.3% of its searched decisions (30% on b1-100). 2 **failed** as written: the distilled net's most likely move alone among four b1-100 reads 37.9% [35.8, 40.1] against d0-300's 36.1% [34.1, 38.3], inside the overlap; its sampled play rose from 25.9% to 32.2% [30.2, 34.3], and held out it makes the search's move at 43.0% of the overruled decisions, 88.5% of the kept. Its best step was the first read (500): half a million decisions is little for the fit, which is what the grown recording (e2b) answers. The search and the recorder don't yet take a net with the clock, which is the next build there, since the nets worth searching now all have it.

**d0-200's gauntlets: it clears learned-v2 and rule-v7.1 at every table, capping about as learned-v2 does.** As the learned-v3 candidate (`net-v1~{"weights":"d0-200","pick":"argmax"}`, branch `risk/learned-v3-seat`), train and holdout against learned-v2 at 5 players: alone among four 34.3% and 37.7%, four against one 89.9% and 91.4%, +133 and +161 win Elo. Against rule-v7.1 at 3 to 6 players, alone: 70.6%, 89.3%, 89.7%, 75.0%; with one rule-v7.1 among its copies the games capped 0%, 4.8%, 1.1% and 10.3%, where learned-v2's capped 0%, 2.2%, 0.9% and 6.1% and c3-75's 5.2%, 9.4%, 4.8% and 23.6%. Its provisional Elo is 2101 ± 16, learned-v2's 1964. The seat is the owner's ruling.

**g0 and g1, the next rung**: the clock recipe (b1's, the games spread, the clock) started again from d4-500 on a fresh optimizer and league, seeds 2 and 3, 300 iterations, as c3 and the d-runs started from b1-100. The panel still reads against b1-100, where d4-500 itself stands at 45.5%; a rung past it needs d4-500 among the panel's anchors, built with the search's clock.

| # | Prediction | Confidence |
|---|---|---|
| 1 | Either run's best sharp reading, its most likely move alone among four b1-100, is 50% or more | 40% |
| 2 | Both runs' sharp readings at 300 are above d4-500's 45.5% | 35% |
| 3 | Neither falls below 40% at any sharp reading: a restart from a strong net doesn't lose what it had | 70% |

What follows: 1 or 2 holds, the recipe climbs by rungs, each started from the last one's best checkpoint, and the cycle is run until a rung fails to gain. Both fail with 3 holding: this net and action space have given what the recipe gets from them, and the next base is the exact space and a larger net, started from the clock net by distillation.

**The night the rung is read.** Each card of the spot machine is given to one of g0 and g1 until 300, so e2's recording stops at its two shards (1,024 games, 1.14 million decisions) and e2b is distilled from those. The search, the recorder and the panel take a net with the clock (`risk/clock-search`), and the panel has d4-500 among its anchors, so the rung is read against the net it started from: g0 and g1 at every 50 iterations from 100, each on its own card once its training ends, the last snapshot first. When the readings are done, card 1 was to record **e3**: the search (k3 r6, 5 players, shards of 512 games, no shard started past nine hours) on d4-500, the first recording on a net with the clock.

| # | Prediction | Confidence |
|---|---|---|
| 4 | Either run at 300, its most likely move alone among four d4-500, reads above 20% clear of its interval | 30% |
| 5 | Four of either run at 300 hold one d4-500 under par (above 80%, clear of the interval) | 35% |
| 6 | e2b, two shards: its most likely move alone among four b1-100 above d0-300's 36.1% by more than the two intervals' overlap (its interval's low end above 38.3%) | 30% |
| 7 | e2b's held-out agreement with the search where it overruled the net is above e2's 43.0% | 70% |
| 8 | d4-500 in its gauntlets at 2,400 turns: against rule-v7.1 it wins alone at every table size within three points of its share at 600 turns, and its one-out games cap no more than at 600 | 60% |
| 9 | e3: the search overrules d4-500 at a quarter or more of its searched decisions | 55% |

What follows. 4 or 5 holds: the rung gained, the next starts from its best snapshot, and the seat waits for a rung that doesn't. 4 and 5 fail with 3 holding: the plateau of this net and action space is read on two seeds, the candidate for learned-v3 is the best clock snapshot the sharp panel names (d4-500 unless a g snapshot is clear of it), and the next base is the larger net on the exact space. 6 fails with 7 holding: the net copies more of the search and plays no better for it, so the search's edge at this strength isn't in which bucket it picks, and e3 is read for the same before any cycle is built on it. 8 fails: a clock net isn't seated until its clock is given a meaning past the cap (the turns left before a horizon that moves with the game).

**d4 to 900 and e2b read.** d4 at 800 and 900, its most likely move alone among four b1-100: 48.4% [46.2, 50.6] and 44.0% [41.8, 46.2] (sampled 45.1% and 40.5%). From 400 on its six sharp readings lie between 42% and 48% with no trend, so the run's climb ended near 400 and what moves after is the wander every run here shows. **e2b**, e2's recording at two shards (1,024 games, 1.14 million decisions) distilled into d0-300 again: 6 **failed** and 7 **failed**. Its most likely move alone among four b1-100 reads 34.7% [32.6, 36.8] against d0-300's 36.1% and e2's 37.9%, its sampled play 33.2% [31.2, 35.3] (d0-300 25.9%, e2 32.2%), four against one 91.8%, its mirror never capped; held out it makes the search's move at 43.05% [42.3, 43.7] of the decisions where the search overruled the net, e2's 43.0% to the decimal, its best step 2,000 where e2's was 500. So twice the data fits no more of the search and plays no better: a distillation of this search into this net pulls the sampled play up to the most likely move's strength and stops there, on b1-100 (e1) and on d0-300 alike. More than half of what the search overrules is not learned at any amount of this data, which is what a choice among three candidates by six rollouts each would look like if much of it were the rollouts' noise. (It was: four overrules in five, by the repeat reading in "Where the line stands".) Before a longer recording is made on any net, e3 is read for the same, and the search's own choices are read for how often a second search of the same position repeats them.

**learned-v3's seat, the owner's ruling**: the strongest net that has cleared its bar by the morning is seated as learned-v3. That is d4-500 if its gauntlets at 2,400 turns show it plays soundly past the turn its clock runs out (prediction 8), and d0-200, whose bar is cleared and whose seat is built (`risk/learned-v3-seat`), if they don't. d4 at 800 reads 48.4% [46.2, 50.6] at its most likely move alone among four b1-100 and 95.4% four against one, where d4-500 reads 45.5% and 97.7%: one check up and one down, so no better than d4-500, whose gauntlets are already played. A snapshot of g0 or g1 takes the seat only as a later version: its gauntlets are four hours on Actions after a sharp reading that is clear of d4-500.

**d4-500 clears the bar and is seated** ("Seating" above). Against rule-v7.1 at 600 turns it is better at all eight tables (+449 win Elo, d0-200's +448), and in numbers against one rule-v7.1 its games cap 0%, 1.3%, 4.0% and 3.5% at 3 to 6 players (learned-v2's 0%, 2.2%, 0.9% and 6.1%). 8 is read on the 2,400-turn run's kept rounds (360 games, the run still playing): alone it wins 77.5%, 80.0%, 82.8% and 71.4% at 3 to 6 players against 76.2%, 81.3%, 86.2% and 69.4% at 600, and in numbers its games reach 2,400 at 0%, 1.8%, 1.9% and 0%. **Failed** as written, by one game at 5 players alone (3.4 points under) and one at 4 players in numbers, and what it asked holds: no table plays worse past the clock's end. Ten games passed turn 600; d4-500's side won six within 72 turns, rule-v7.1 two, and two tables of several d4-500s against one rule-v7.1 never closed, which d0-200's 2,400-turn run showed once in 389 such games.

**The clock past 600, read on the GPU engine's mirror.** Five d4-500s at a table, the game's cap raised to 2,400 and each net's clock still counting down to 600 and reading zero from there, as a seated net's does in a game with no cap (`stall.py`'s 64 deals, on the CPU). At its most likely move 1 game of 64 reaches 2,400 (1.6% [0, 4.7]) and the decisive games run 439 player-turns on average; sampling, none of 64 and 429. At the harness's 600 the same mirror caps 1.5% to 16% of its games, so the games the cap would have ended are played out after it; past turn 400 its seats attack more than before it (5.7 attacks a turn against 2.3 between turns 200 and 400), not less. Six d4-500s at a table, the same way at their most likely move: none of 64 reaches 2,400, the games 518 player-turns on average, so many of them are won after the clock has run out.

**The rung read: g0 at 300 beats the net it started from, and reads no higher against the one before.** On the sharp panel with d4-500 among its anchors, g0-300 at its most likely move alone among four d4-500: **33.4% [31.3, 35.6]** (par 20%; sampled 28.3%), and four of it against one d4-500, 84.5% [82.8, 86.0] (par 80%). 4 **held** and 5 **held**. Against b1-100 the same snapshot reads 42.0% [39.8, 44.2] alone and 95.2% four against one, where d4-500 reads 45.5% and 97.7%: 2 **failed** on g0. **g1 at 300 gained on d4-500 too and lost more elsewhere**: alone among four d4-500, 28.8% [26.7, 30.8] (4 **held** on both seeds), four against one 80.0% [78.1, 81.7], par (5 held on g0 alone); alone among four b1-100, 32.8% [30.8, 34.9], thirteen points under d4-500's, so 3 **failed** (no sharp reading under 40%) and 2 failed on both; its mirror caps 15% of its games at 508 player-turns, g0's 3% at 343. 1 waits on the earlier snapshots. So the rung gained about 120 Elo a seat on its parent on one seed and 60 on the other, and on both it lost ground against its grandparent. That is what strength relative to the table looks like: a run whose league is its own line learns to beat that line, and whether it is the stronger bot is the ladder's to say, over every seatable bot at once. **g0-300 goes to the gauntlets as the candidate for learned-v4** (`net-v1~{"weights":"g0-300","pick":"argmax"}`, branch `risk/g0-gauntlet`), its bar fixed here: better than learned-v3 alone and not worse in numbers at 5 players, on train and holdout seeds; better than learned-v2 in both mixtures at 5 players; not worse than rule-v7.1 at any table of 3 to 6; in numbers against one rule-v7.1 its games cap no more than learned-v3's (0%, 1.3%, 4.0%, 3.5%); and a provisional Elo above learned-v3's.

| # | Prediction | Confidence |
|---|---|---|
| 19 | In the harness g0-300 alone among four learned-v3 wins 28% or more, on train and on holdout | 70% |
| 20 | Against learned-v2 at 5 players its win Elo is under learned-v3's own +252 and +228 | 60% |
| 21 | Its provisional Elo from the gauntlets is above learned-v3's 2152 | 55% |

What follows. 21 holds with the bar: it is seated as learned-v4 on the owner's ruling, and the rung after it starts from it with learned-v2's and learned-v3's nets pinned in its league beside its own line, so the next one gains on the table and not on its parent alone. 19 holds with 21 failing: the gain is the parent's weaknesses and nothing more, the seat stays learned-v3's, and the same league change is the next run.

**h0 and h0c, the rung after, with the line's ancestors in its league.** Both start from g0-300 on the clock recipe, seed 2, 300 iterations, on the spot machine once the night's panels are read, each on its own card. **h0c** is the control: the league g0 had (imit-1 and sw128b-450 pinned, four slots for its own snapshots). **h0** pins b1-100 and d4-500 beside them (eight slots, so its own snapshots keep four): learned-v2's and learned-v3's nets are met in training at about a twelfth of the opponent seats, where the control never meets them. Each is read on the sharp panel at 100, 200 and 300. They take the cards e3 was to record on: after e2b, a recording of this search waits for the reading of how often it repeats its own choices, and prediction 9 goes unread.

| # | Prediction | Confidence |
|---|---|---|
| 22 | h0 at 300, its most likely move alone among four b1-100, reads above h0c's by more than the two intervals' overlap | 45% |
| 23 | h0 at 300 alone among four d4-500 is not below h0c's by more than the overlap: meeting the ancestors doesn't cost the gain on the parent | 60% |
| 24 | h0 at 300 alone among four b1-100 reads above d4-500's own 45.5% clear of its interval | 30% |

What follows. 22 holds: the line's ancestors are pinned in every rung's league from here, and the share they get is the next thing swept. 22 fails with 23 holding: a twelfth of the seats is too little to matter, and the exploiters' readings (xd, yb) say what a league of one frozen net does at the other extreme. 23 fails: the two pull against each other at this net's size, which is a reading for the larger net.

**Kaggle's week, pushed the same night**, on what the rung can't answer whichever way it reads. Both are read by the session that fetches them.

**The exploiters (Kaggle's GPUs): a best response to the frozen net**, the brief's stand-in for how exploitable a bot is, and a test of the league as a lever. The current recipe (b1's, the games spread, the clock) in full precision on a T4 pair, with one net the only opponent the learner meets: no copies of itself, no snapshots, no GD personas (`--league-fixed <it> --snapshots 1 --snapshot-share 1 --self-share 0 --gd-share 0 --snapshot-cap 1.0`: the frozen net holds the league's one slot and makes three quarters of the decisions, so its share of the batch a step is the whole of it). **xd0 and xd1** start from d4-500 and meet only d4-500, seeds 2 and 3. **yb0 and yb1** start from b1-100 and meet only b1-100, as d4 started from b1-100 into the usual league. Each plays 75 iterations, the most a T4 session's training hours hold beside the trainer's own panel (about 55 minutes a reading with five anchors), and its snapshot at 75 is then read on the sharp panel with d4-500 among its anchors. Their controls are on the spot machine in bf16 (g0 and g1's snapshots at 100 for xd, d4-125 and d0-125 for yb), so a difference under five points is not read as the league's.

| # | Prediction | Confidence |
|---|---|---|
| 10 | Either xd at 75, its most likely move alone among four d4-500, reads 25% or more: the clock net fails M6's best-response bar (50 Elo a seat) in one night | 75% |
| 11 | Either xd reads 30% or more there | 50% |
| 12 | The xd that gains most reads below d4-500's own 45.5% alone among four b1-100: what it learned is this opponent, not the game | 45% |
| 13 | Either yb at 75, its most likely move alone among four b1-100, reads above d4-125's 33.6% clear of both intervals | 45% |
| 14 | 125 iterations fit the session's training hours on a T4 | 60% |

14 **failed** before a session ran: from earlier sessions' logs an iteration of this league is about 150 s on a T4 and each of the trainer's panels most of an hour, so 125 iterations are 10.4 hours against the 8 a session trains for, and the runs were pushed at 75; 10 to 13 were written for 125 and are read at 75.

What follows. 10 holds with 12 failing (it gained on d4-500 and kept its strength elsewhere): meeting the frozen best is a better league than meeting oneself, and the next rung's league gives the best net a large fixed share. 10 and 12 hold: the clock net has a hole of its own, and the exploiters join the league as fixed members, so the line learns to close it; the hole is also what a person would find, so an exploiter's games against d4-500 are replayed and read before the seat. 10 fails: the clock net stands up to a night of best response, and the plateau isn't for want of opposition, which leaves capacity and the search.

**The clock net in a larger net (Kaggle's TPUs)**, the base the plan names for when a rung stops gaining, made during the day a TPU session waits in its queue. d4-500's own play is recorded on the eGPU with no search (every decision of every kind, at 3 to 6 players in the training mix, about 15 million decisions, the positions from its sampled play and the target its most likely move), and three nets are trained from random weights to copy it, in the bucket space with the clock, 100 million samples each: **big-tpu-2** at 256x6, **big-tpu-3** at 384x8, and **big-tpu-2c** at 128x4, the control that says what a copy alone loses.

| # | Prediction | Confidence |
|---|---|---|
| 15 | Every session returns a checkpoint the PyTorch tools load, without a fix (a new kind of recording, a net from random weights) | 50% |
| 16 | The 256x6 copy makes d4-500's most likely move at 90% or more of held-out decisions | 60% |
| 17 | Its held-out agreement is above the 128x4 control's by a point or more | 55% |
| 18 | On the sharp panel the 256x6 copy alone among four d4-500 reads 15% or more (a perfect copy reads 20%) | 45% |

**The recording and the sessions.** `runs/own-records/d4-500` (`selfplay/own.py`): 6,656 games, 14.9 million decisions, 324 player-turns a game, 8.4% of the games capped (none at 3 players, 29% at 6); the sampled move differs from the most likely one at 42% of the decisions (57% of placements, 52% of fortifies, 15% of move-ins). A net of 128x4 from random weights on a 512-game probe of it made 67.8% [66.6, 68.9] of held-out moves after 8 million samples, still rising, so the set can be learned from nothing. Kaggle runs one batch TPU session an account at a time and its CLI can't cancel a queued one, so big-tpu-2 is queued alone, and big-tpu-2c and big-tpu-3 go as one session of two nets when it ends (`tpu/launch.py train` with several names prepares once and trains each in turn).

What follows. 18 holds: the copy is the base of the next rung at the larger size, trained on by the rung's recipe, and its turn time is measured to say where it plays, on the server or the player's device. 16 holds with 18 failing: the copy agrees and loses, which is a copy drifting off the positions it was taught on; the recording is grown with positions from the copy's own play, each given the teacher's move, before more size. 17 fails: the size isn't what limits the copy at this data, and the larger net waits for the search's recordings.

**The ladder read: learned-v3 measures 1968, 69 above learned-v2.** The seatable ladder (Actions run 44973664337, `bot-log.md`, "learned-v3 measured") replaces the provisional 2152, which overstated it by 184: the provisional Elo is strength against the gauntlets' fields, and the ladder weighs every seatable bot alike. Against learned-v2 directly it is as strong as its gauntlets said (alone among four learned-v2 at 5 players, 50.0%), against rule-v7.1 a little stronger than learned-v2 (+449 win Elo in its gauntlet, learned-v2 about +416), and against the bots both win 95% to 100% of the time no stronger. So the head-to-head gain over the parent was about +240 Elo a seat and the gain on the field 69. learned-v1, v2 and v3 measure 1678, 1899 and 1968: +221, then +69.

**g0-300's gauntlets: better everywhere, and weaker than learned-v3 against everyone but learned-v3.** Every pairing of the five is better: alone among four learned-v3 35.7% (train) and 30.0% (holdout), four against one 83.5% and 85.5%, win Elo +58 and +78; against learned-v2 +165 and +192; against rule-v7.1 better at every table in both mixtures, +377, its copies against one rule-v7.1 capping 0%, 1.2%, 1.7% and 0.8%. 19 **held**, 20 **held**. Each gauntlet's fit shifted onto the new ladder (as `eval/provisional.ts` does) reads 2026 and 2046 from the learned-v3 pair, 2064 and 2091 from learned-v2's, 1984 from rule-v7.1's, combined **2038 ± 10**; learned-v3's own three gauntlets read on the same ladder 2151, 2127 and 2057, combined 2104 ± 20. 21 **failed** (under 2152). Against the two opponents both were measured on, g0-300 is 87, 36 and 72 under learned-v3: the rung learned its parent's weaknesses and lost ground on the table, the prediction-19-without-21 case. The bar's last clause, a provisional Elo above learned-v3's, is met only by setting a provisional against a measured number, which the ladder read above shows is worth about 180; on the same footing it is under. So g0-300 is not a candidate: the seat stays learned-v3's, and the records stay on `risk/g0-gauntlet`.

**The exploiters: one night of best response beats d4-500 at more than twice its par.** xd0 and xd1 (from d4-500, meeting only d4-500) at 75 iterations, the trainer's own 512-game reading, alone among four d4-500: 54.1% [47.8, 60.2] and 52.5% [45.9, 59.0], par 20%, rising from 22.6% and 23.8% at 25 (about +270 Elo a seat over their target). yb0 and yb1 (from b1-100, meeting only b1-100) alone among four b1-100: 45.8% [39.7, 52.0] and 45.4% [38.9, 52.0]. 10 and 11 **held** on the trainer's reading; their sharp panels, and with them 12 and 13, are read below.

**big-tpu-2: the copy came back, and bent short of 90%.** The session returned `best.pt` at 100 million samples (its last step): held out it makes d4-500's most likely move at 83.7% [83.5, 83.9] of 3.03 million decisions (the main choice 86.7%; move-ins 95%, attacks 85%, placements 80%, fortifies 77%). Held out it climbed 0.3 points over its last 25 million samples while its training agreement went from 89.1% to 91.5%, so it ended limited by the data (14.9 million decisions), not by its size or its steps. 16 **failed**.

On the sharp panel it plays as d4-500 does, everywhere. At its most likely move: alone among four d4-500 **19.1% [17.4, 21.0]** (par 20%; sampled 20.1%), and four of it against one d4-500 79.8% (par 80%); alone among four b1-100 44.6% against d4-500's 45.5%, among four s2-2-150 51.8% against 51.8%; four of it against one b1-100 96.8% (d4-500 97.7%), against one s2-2-150 98.3% (98.0%), against one imit-1 99.8% (99.8%); its mirror capped 7.6%. The checkpoint loaded into the PyTorch panel as it came back. 15 **held** for big-tpu-2 (big-tpu-2c and big-tpu-3 still to come) and 18 **held**. So the copy is d4-500 at twice the width and half again the depth, which is what the next rung at the larger size starts from: its 16.3% of disagreements cost nothing the panel can see. By its "What follows" above, the next rung at the larger size starts from it.

**g0 and g1's panels, home from the spot machine: neither rung passed d4-500 against b1-100, and g1 lost ground.** The sharp panel's most likely move, at 4,096 games:

| Snapshot | alone among four b1-100 | alone among four d4-500 | four against one d4-500 |
|---|---|---|---|
| g0-100 | 39.5% [37.3, 41.6] | 19.3% [17.5, 21.1] | 77.2% |
| g0-150 | 40.4% | 18.8% | 74.7% |
| g0-200 | 45.3% [43.1, 47.5] | 22.3% | 76.2% |
| g0-250 | 44.7% | 25.2% | 77.9% |
| g0-300 | 42.0% [39.8, 44.2] | 33.4% [31.3, 35.6] | 84.5% |
| g1-100 | 40.7% | 16.5% | 79.7% |
| g1-150 | 37.9% [35.8, 40.1] | 25.4% | 78.1% |
| g1-200 | 40.2% | 32.0% [29.9, 34.2] | 81.9% |
| g1-250 | 45.2% [43.0, 47.4] | 31.2% | 69.4% |
| g1-300 | 32.8% [30.8, 34.9] | 28.7% | 80.0% |

Against b1-100 neither run's best (45.3%, 45.2%) is clear of d4-500's own 45.5%, while against d4-500, the net both started from, each climbs from under par to about a third. Of the rung's predictions, 1 and 2 **failed**, and 3 **failed** on g1 (37.9% at 150, 32.8% at 300): a restart from a strong net can lose what it had against the net before it. That is the gauntlets' reading of g0-300 again, now on both seeds and every snapshot: the recipe gains on its parent and not on the field. When the machine was reached again its cards were held by its owner's own work, so nothing of ours runs there. **d4-500's 2,400-turn gauntlet** (44936976152) is still playing.

**The fork the readings leave: search at play time, or a league with exploiters.** The current recipe has stopped gaining on the field: a run climbs for 300 to 400 iterations and wanders, each seat gained less on the ladder (+221, +69), and the next rung (g0) gained on its parent and lost about 65 on the field. The exploiters show the net is far from the game's limit (a night of best response beats it at 2.7 times its par), so the headroom is real and the recipe isn't reaching it. Two levers are left that the record supports, and each has a test of hours that the next step waits on. `search.py` takes `--raw-ckpt`, so its raw seats can play another net (an exploiter, a later rung) while the search models every seat with its own: with `--skip-mass 0` it is a head to head between two nets.

- **Search (the eGPU).** S1: the search on d4-500 alone among four raw d4-500 at their most likely move, 512 games, at the search gate's own setting (K 3, R 6, the own leaf), which read 30.8% on s2-2-150. S2: xd0 at 75 alone among four d4-500, raw (the control, 1,024 games) and searching at the same setting (160 games: four searchers a game make it the dearest reading here). Both run on the eGPU, whose search is held by its Python loop rather than the card, so the league's reads share it beside them.
- **The league (Kaggle's GPUs).** **hx0 and hx1**: g0's recipe exactly (from d4-500, seeds 2 and 3, bf16 off on a T4), with xd0-75 and xd1-75 pinned in its league beside imit-1 and sw128b-450 and eight slots, so its own snapshots keep four and the exploiters take about a fifth of the opponent seats (from a third at the start to an eighth as its own snapshots join), 75 iterations each (the session's hours ended both at 70, which is what is read). Their controls are g0 and g1 at 75, on the spot machine in bf16, home. Read by head to head on the eGPU, 1,024 games each: xd0 alone among four of each, and each alone among four d4-500.

| # | Prediction | Confidence |
|---|---|---|
| 25 | S1: the search alone among four raw d4-500 wins 25% or more (its +100 a seat holds on the clock net) | 50% |
| 26 | S2: four searching d4-500 hold xd0 alone to 35% or less, where four raw d4-500 give it 45% or more | 45% |
| 27 | xd0 alone among four of each hx at 70 wins at least ten points less than alone among four of g0 or g1 at 75 | 60% |
| 28 | hx0 and hx1 at 70, alone among four d4-500, are not below g0 and g1 at 75 by more than the intervals' overlap | 60% |

What follows. 25 and 26 hold: the search closes what the exploiters found and adds strength besides, so the next step is the search at play time; it runs where its cost fits (about 500 net evaluations a searched decision: a minute on the TypeScript export, which a player's device with its GPU may do far faster), a build measured before it is seated. 27 and 28 hold with 26 failing: the holes close in training at no cost elsewhere, and the next rung's league is built round exploiters, each rung's own exploiter trained against it and pinned. Both hold: the two are one recipe (a league with exploiters, its best net searched at play time), the search first since it is measured. 25 fails: the search no longer adds strength on this net, and the gate left open is the representation.

**The league read: pinning the exploiters closed nothing and cost strength.** Head to head on the eGPU, 1,024 games each, every seat at its most likely move (`runs/readings3/`):

| Net | xd0 alone among four of it (par 20%) | it alone among four d4-500 (par 20%) |
|---|---|---|
| d4-500 | 41.2% [38.2, 44.4] | 20% by construction |
| hx0 at 70 (exploiters pinned, seed 2) | 46.1% [42.9, 49.3] | 14.7% [12.5, 17.1] |
| g0 at 75 (its control) | 36.6% [33.7, 39.7] | 19.6% [17.2, 22.2] |
| hx1 at 70 (exploiters pinned, seed 3) | 33.5% [30.6, 36.5] | 14.4% [12.3, 16.8] |
| g1 at 75 (its control) | 30.5% [27.7, 33.4] | 18.2% [15.9, 20.7] |

27 **failed**: xd0 does no worse against the runs that met it than against their controls (9.5 points better on seed 2, 3 on seed 3). 28 **failed** on seed 2 (hx0 under g0 by more than the overlap) and held on seed 3 inside it; read together, the exploiters cost both runs 4 to 5 points against d4-500, about 35 Elo a seat, the only net they were read against: no reading of hx against b1-100, s2-2-150 or rule-v7.1 exists. Single snapshots at 70 iterations wander 4 to 6 points, so these readings show no gain on xd0 rather than a trade the net couldn't make. What does take xd0's edge down is training on from d4-500 at all: the controls, which never met it, hold it to 31% and 37% against its 41% on d4-500 itself. So an exploiter's edge is mostly in the one net it was trained against, and moving the net a little erases much of it; the holes it finds are not a fixed flaw a league could train out at this share. The raw control also reads xd0 lower than the trainer's 54%: 41.2% on these deals, still twice its par.

**xd0's sharp panel: a specialist, not a stronger net.** At its most likely move, the panel's anchors sampling: alone among four d4-500 51.6% [49.3, 53.8] (the head to head above, where d4-500 plays its most likely move as the seated bot does, reads 41.2%: the panel's anchors sample, which is the difference); alone among four b1-100 48.9% [46.7, 51.1] against d4-500's 45.5%, and among four s2-2-150 51.3% against 51.8%. In numbers it is far weaker than the net it came from: four of it against one b1-100 83.0% (d4-500 97.7%), against one s2-2-150 92.2% (98.0%), against one imit-1 96.9% (99.8%); and alone among four GD Defensive 86.2% (98.5%). 12 **failed** as written (it reads above 45.5% against b1-100), and what it asked holds: the exploiter learned to play alone against nets of its target's kind and lost ground at every other table. 10 and 11 **held** on the sharp panel too.

**The search's tests went unread, twice.** S1 at K 4 and R 8 had played 4.5 hours when the laptop crashed; S1 again at K 3 and R 6 (512 games) and S2 (160 games), run side by side through the night, were stopped unfinished when the machine's window closed at 08:00, S1 after 10 hours with 310 games still playing and S2 after 6.5 hours with 107, and the tool kept no tally until its last game (it prints one at every progress line now). What the night measured is the search's cost here: a searched game is played in lockstep with the batch, its Python loop holds the card to a third of its use, and the batch moves at about 200 steps an hour once its games are long; the clock net's games run to 400 to 600 player-turns, so a reading of 512 searched games takes most of a night alone on the eGPU. 25 and 26 are unread, and the search's last reading is still +100 a seat on s2-2-150.

**S1 at 256 games, stopped at 110 decided.** The search on d4-500 alone among four raw d4-500 at their most likely move had won 42 of the 110 decided games, **38.2% [29.6, 47.5]** (par 20%), when the night's window closed after 12 hours. Its other 146 games were still playing past turn 600. A tally of the games that ended first is not a reading of the 256: it counts the short games and leaves out the long ones. So 25 is still unread, though the interval so far lies wholly above the 25% it asks for. The run resumes from its saved place.

**h0 and h0c at 300: meeting the ancestors kept the field the control lost, and passed d4-500 only against the net it met.** The sharp panel's most likely move, 4,096 games each (`runs/readings3/`), beside the net both lines started from and the seated one:

| Reading | d4-500 | g0-300 | h0c-300 | h0-300 |
|---|---|---|---|---|
| alone among four b1-100 (in h0's league) | 45.5% [43.3, 47.7] | 42.0% | 45.8% [43.6, 48.0] | **59.2% [57.0, 61.4]** |
| alone among four d4-500 (in h0's league) | 20% by construction | 33.4% | 24.1% [22.2, 26.1] | 26.3% [24.3, 28.4] |
| alone among four s2-2-150 (in neither league) | 51.8% [49.6, 54.0] | 48.6% | 40.3% [38.2, 42.4] | 48.3% [46.2, 50.5] |
| alone among four sw128b-450 (in both) | 78.7% | 72.3% | 65.5% | 72.2% |
| four against one b1-100 | 97.7% | 95.2% | 93.4% | 93.3% |
| four against one imit-1 | 99.8% | 99.5% | 99.4% | 97.5% |
| mirror capped | 7.2% | 2.9% | 0.1% | 6.9% |

22 **held** (13.4 points clear of h0c), 23 **held** (2.2 points above), 24 **held** (its interval's low end 9 points over d4-500's high one). What they say is narrower than they read. Against b1-100, a net it met at a twelfth of its seats, h0 gained as an exploiter gains on its target (xd0 reads 48.9% there). The fair reading is s2-2-150, which neither line met. At 300 the control reads eight points under where both started (g0-300 48.6%, h0c 40.3%), and h0 reads at its start (48.3%). h0's own path says that gap is no finding yet. At 200, h0 read **36.6% [34.4, 38.8]** there and its mirror capped 40% of its games (558 player-turns), against 6.9% at 300: it fell twelve points and came back in a hundred iterations. That is a run's wander, which is wider than the gap between the two lines at one snapshot, so whether pinning the ancestors guards against drift waits on h0c's own path. Neither line gains on the field: against s2-2-150 and in numbers, both read under d4-500, and both lost ground against d4-500 itself on g0-300's 33.4%. h0-300 is not a candidate for learned-v4 on this evidence. The ladder put g0-300 under learned-v3, and h0-300 reads no higher than g0-300 off its league. 22 held as written, but its "What follows" (pin the ancestors in every rung's league, and sweep their share) waits on h0c at 200: one snapshot a line can't separate a league's effect from a run's wander.

**big-tpu-2c and big-tpu-3 home: size buys two points, then the data stops it.** Both trained in one Kaggle TPU session to 100 million samples and loaded into the PyTorch tools as they came back: 15 **held** on all three sessions. The share of d4-500's most likely moves each makes on 3.03 million held-out decisions:

| Copy | Size | Held out | Placement | Attack | Fortify | Move-in | Training, at the end |
|---|---|---|---|---|---|---|---|
| big-tpu-2c | 128x4, 0.8 M parameters | 81.6% [81.4, 81.8] | 77.2% | 82.9% | 73.4% | 94.4% | |
| big-tpu-2 | 256x6 | 83.7% [83.5, 83.9] | 79.9% | 84.7% | 76.7% | 95.4% | 91.5% |
| big-tpu-3 | 384x8, 14.3 M parameters | 84.1% [83.9, 84.2] | 80.4% | 85.0% | 77.3% | 95.6% | 94.1% |

17 **held**: the 256x6 copy is 2.1 points above the control. The next size up adds 0.4 points while its training agreement climbs ten points past its held-out one. So at 14.9 million decisions the copy is limited by the data, as big-tpu-2's flat held-out curve said, and a larger net waits for a larger recording. Their sharp panels are not yet run. big-tpu-2 already plays as d4-500 does, so the readings that matter are big-tpu-2c's (what a copy at d4-500's own size loses) and big-tpu-3's (whether 0.4 points of agreement change play).

**The plateau read again from the trainer's code and its logs: three causes with a sign each and no run.** The fork above (search at play time, or a league with exploiters) takes the recipe's update as sound. Read apart from this doc's conclusions, the trainer shows three things that bear on a run that climbs for a few hundred iterations and then wanders.

- **The reward pays for a place (cause 2).** `--reward win` scores a win +1 and the other places from 0 for second down to −1 for last: coming second rather than last is worth as much as winning rather than coming second, where the harness counts the win alone. In every run the learner seats' score in the games they don't win rises while their win share doesn't, and their games lengthen, which is the skill's sign of an objective being gamed (mean place improving while win share doesn't). The stall's levers (the cap's score, the discount, the clock) all left the placement credit in.

  | Run | Learner seats' win share in training, first stretch to last | Their mean score in the games they don't win | Player-turns a game |
  |---|---|---|---|
  | s2-2 (to 250) | 0.65 → 0.47 | −0.49 → −0.31 | 45 → 65 |
  | d0 (to 600) | 0.61 → 0.51 | −0.51 → −0.38 | 99 → 112 |
  | d4 (to 900) | 0.58 → 0.50 | −0.49 → −0.39 | 102 → 105, 161 over 600 to 700 |
  | g0 (to 300) | 0.64 → 0.49 | −0.50 (50 to 100) → −0.37 | 130 → 135, 170 over 150 to 200 |
  | g1 (to 300) | 0.66 → 0.45 | −0.44 → −0.39 | 109 → 163 |

  The win share is read against a league whose snapshots strengthen, so alone it says little; the placement score rising beside it is the sign. (Read at the time as an objective being gamed; corrected by the review below: the score rises only while a run's league fills with its own snapshots, and is flat through d4's plateau.)

- **A move's credit ends inside its own turn (cause 5).** A rollout is 64 steps of the batch, under half a round at 5 players, and a seat's chain is cut at its last decision in it. So nearly every placement and attack is credited with the value head's reading of a board later in the same turn, and only the one decision held across the rollout's end is credited with what the opponents then did; the value head learns what a turn's end is worth from that one decision in about twenty. The search's edge is the size of what this misses: its rollouts run one round further, to the searcher's next turn, on the same value head, and gain 100 to 175 Elo a seat. (Wrong in its arithmetic, corrected by the review below: a turn is about ten decisions, not thirty, so a rollout is a round at 5 players, and the held decision already carries the replies.)

- **The rate never falls (cause 6).** Every run trained at 1e-4 from its first iteration to its last: `--lr-end` was never passed, though stage 2's plan names a falling rate. A run at a constant rate jitters round what it has found, which is what the sharp readings past a run's peak look like: d4's six from 400 to 900 lie between 42% and 48% alone among four b1-100, and between 37% and 53% alone among four s2-2-150.

Each has a test that is one change beside a control that exists, cheapest first.

**T1, the jitter, with no training: d4's snapshots averaged** (`average.py`, the snapshots every 25 iterations from 700 to 900, nine of them), read as the sharp panel reads a pair (`pairs.py`: its most likely move, 4,096 games) beside the single snapshots' readings on the same deals.

| # | Prediction | Confidence |
|---|---|---|
| 29 | The average alone among four b1-100 reads above every single snapshot of d4 from 400 on (the highest 48.4% [46.2, 50.6]), clear of that interval | 40% |
| 30 | It reads above d4-900 on the same deals against each of b1-100, s2-2-150 and d4-500 | 60% |

What follows: 29 or 30 holds, the wander is jitter round one optimum: every reading and every candidate for a seat is taken on the average of a run's nearby snapshots, the trainer keeps a running average of its weights for the league and the seat, and whether a falling rate then climbs is a run of its own. Both fail with the average no worse: the snapshots differ by more than jitter, and the wander is the league's drift.

**T1 read: the average beats every snapshot against the line's own nets and against a sibling line it never met, and gains nothing against s2-2-150.** At its most likely move, 4,096 games a pair (`runs/readings4/`), beside the single snapshots on the same deals:

| Alone among four of | d4-700 | d4-800 | d4-900 | The average of 700 to 900 | d4-500 itself |
|---|---|---|---|---|---|
| b1-100 | 42.0% | 48.4% [46.2, 50.6] | 44.0% [41.8, 46.2] | **50.6% [48.4, 52.8]** | 45.5% |
| d4-500 | | | 26.2% [24.3, 28.3] | **35.7% [33.6, 37.9]** | 20% by construction |
| s2-2-150 | 36.8% | 45.4% | 47.3% | 47.1% [45.0, 49.3] | 51.8% |
| d4c-300 (the clock recipe on another seed, met by neither; read on Kaggle in full precision) | | | | **34.3% [32.2, 36.3]** | 22.0% [20.2, 23.8] |
| xd1-75 (an exploiter of d4-500) | | | | 38.6% [36.5, 40.7] | 36.2% [34.2, 38.4] |

Four of the average hold one d4-500 to 16.6% (83.4% [81.6, 84.9], par 80%) and one b1-100 to 4.1%; its mirror caps 2.4% of its games at 445 player-turns. 29 **failed** by a hair (50.6% is the top of d4-800's interval, not clear of it). 30 **failed** as written: above d4-900 by 6.6 points against b1-100 and 9.5 against d4-500, and level with it against s2-2-150. What it says is two things. The jitter is real and large: averaging nine snapshots is worth more against the seated net than the 300 iterations that made g0-300 (33.4% alone among four d4-500), at no training. Against nets outside its league it splits: twelve points over d4-500 against d4c-300, a line that left b1-100 on another seed, and four of it hold one xd1-75 to 14.1% where four d4-500 lose 45.5% to it, yet against s2-2-150 it reads where the snapshots do, and under d4-500. So a candidate for a seat is an average from here, and what the 400 iterations past d4-500 gained is real against nets of its own generation and absent against the oldest anchor, which is the ladder's question to settle (d4a's gauntlets).

**d4a, the average as the candidate for learned-v4.** The average of d4's snapshots from 700 to 900 is exported as the net-v1 weight set `d4a` and sent to the gauntlets on Actions (branch `risk/d4a-gauntlet`), since it costs the laptop nothing and is the strongest net against the seated one that exists. Its bar is g0-300's, fixed here: better than learned-v3 alone and not worse in numbers at 5 players, on train and holdout seeds; better than learned-v2 in both mixtures at 5 players; not worse than rule-v7.1 at any table of 3 to 6; in numbers against one rule-v7.1 its games cap no more than learned-v3's (0%, 1.3%, 4.0%, 3.5%) beyond what the counts can tell apart; and its gauntlets' fits, shifted onto the ladder as g0-300's were, above learned-v3's own three on that footing (2104 ± 20).

| # | Prediction | Confidence |
|---|---|---|
| 40 | In the harness, alone among four learned-v3 it wins 30% or more, on train and on holdout | 70% |
| 41 | Its combined Elo on the ladder's footing is above learned-v3's 2104 | 55% |

What follows: the bar holds, it is a candidate for the seat on the owner's ruling, the first made by averaging, and every later candidate is an average. 40 holds with 41 failing: the average gained on its own line as g0 did, the s2-2-150 reading's warning, and the seat waits for a run that gains off its league.

**Read: d4a is level with learned-v3, and no candidate.** On train seeds, alone among four learned-v3 it wins 29.0% [23.7, 35.1] (70 of 241 decisive games, the test stopping at better), and four of it against one learned-v3 win 77.3% [75.0, 79.4] where par is 80% (1,062 of 1,374, stopping at worse): a win Elo of −10 ± 11. 40 **failed** on train by a point, inside its interval, and the bar fails whatever holdout reads, since four of it are worse than par against one learned-v3. Its other clauses held: against learned-v2 better in both mixtures (+189 ± 31 on train, +235 ± 36 on holdout), and against rule-v7.1 better at every table of 3 to 6 (+401 ± 34). The harness agrees with the table seated bots make on the GPU (28.7% alone, 79.9% four against one): with every seat at its most likely move the lone seat wins above par whichever of the two nets it is. Its holdout run against learned-v3 was stopped in its eighth round, a day or more from deciding a bar already failed, so 40 has no holdout reading and 41 was not computed.

**r1, the reward, on the eGPU.** g0's recipe to the letter (from d4-500, seed 2, 300 iterations, bf16) with one change: `--reward winner`, +1 for the winner and −1 for every other seat, a capped game's seats all −1. Its controls are g0 and g1, read at 100, 200 and 300. The value head has its targets to learn again (a 5-player seat at par is worth −0.6 where it was −0.2), so its first readings may dip as b1's did.

| # | Prediction | Confidence |
|---|---|---|
| 31 | Its training games shorten: under 110 player-turns a game over iterations 200 to 300 (g0: 132 and 135 over its last two stretches; g1: 113 and 163) | 55% |
| 32 | At 300, at its most likely move alone among four s2-2-150 (in no league), it reads above g0's 48.6% and g1's 45.9% clear of both intervals | 40% |
| 33 | Its best sharp reading alone among four b1-100 is 50% or more, where no single snapshot of d4, g0 or g1 has read above 48.4% | 35% |
| 34 | At 300 alone among four d4-500 it reads 28% or more: it gains on its parent as g0 and g1 did | 50% |
| 35 | It doesn't lose what it started with: no sharp reading under 35% alone among four b1-100 | 65% |

What follows: 32 or 33 holds, the win alone is the recipe's reward from here, read on a second seed before anything is built on it, and the stall's readings are taken again on it. 31 holds with 32 and 33 failing: the placement credit shaped how the nets play and not how strong they are, and the credit's reading decides the next night. 35 fails: the relearning cost more than a night shows, and the value head is refitted to the new score with the policy frozen before the run is read again.

**r1 read: the win alone stalls the recipe within a hundred iterations.** Stopped at 101. The trainer's panel (512 games; its most likely move, then sampling), beside g0's at the same iterations:

| | r1 at 50 | r1 at 100 | g0 at 50 | g0 at 100 |
|---|---|---|---|---|
| alone among four s2-2-150 | 51.6%, 51.2% | 27.3% [21.7, 33.8], 39.8% | 44.7% | 43.8% |
| alone among four b1-100 | 50.2%, 46.6% | 34.6% [28.8, 41.0], 41.0% | 43.0% | 41.1% |
| alone among four d4-500 | 16.4%, 14.3% | 2.4% [1.0, 5.4], 8.9% | | 19.3% (sharp) |
| four against one d4-500 (par 80%) | 83.3%, 82.0% | 29.4% [21.6, 38.5], 55.3% | | 77.2% (sharp) |
| mirror capped, its player-turns | 46.9%, 545 | 73.8%, 587 | 12.1%, 466 | 8.0%, 404 |

Its training games lengthened from 102 player-turns to 234 by iterations 90 to 100 (g0: 100 to 173), with 5% to 8% capped where g0's capped 1% to 3%, and the learner seats' win share fell from 0.67 to 0.58. 31 **failed**, the opposite of its direction; 35 **failed** (34.6% alone among four b1-100, on the trainer's panel); 32 to 34 are unread at 300 and failed at 100. The value on fresh deals stayed 0.15 to 0.3 above the learner seats' mean score throughout, still relearning.

What it says. Two readings fit, and they differ in what follows. The critic's: a value head that reads high while it relearns prices playing on above every way a game ends, and pays for prolonging, as a head that read low once paid for ending. The reward's own: with nothing for second place the weaker of two survivors loses nothing by reaching the cap, where the `win` reward gives it 0 for losing the duel and −0.5 for the cap, so under `win` the side behind is paid to lose rather than stall. On the second reading the placement credit is what holds the two-survivor stall down in this recipe, and "the goal alone" can't be had by dropping it while a cap is a loss to the side ahead as well. Either way the placement score's rise under `win` is still unexplained as a cost, and the test of the first reading is the plan's: the value head refitted to the new score with the policy frozen, then the run again. It waits behind the credit's reading, since four runs have now tried scoring a cap as a loss for everyone (c1, d2, d3, r1) and each cost strength.

**l1, the credit on the eGPU**, in r1's place: lk1's change (`--batch 4096 --horizon 256 --lam 0.99`) on g0's recipe in bf16, from d4-500, seed 2, 300 iterations, where the Kaggle pair holds 60. Its controls are g0 and g1.

| # | Prediction | Confidence |
|---|---|---|
| 42 | At 300, at its most likely move alone among four s2-2-150, it reads above g0's 48.6% and g1's 45.9% clear of both intervals | 35% |
| 43 | Its best sharp reading alone among four b1-100 is 50% or more | 35% |
| 44 | Its value on fresh deals stays within 0.15 of its learner seats' mean score from iteration 50 on, and its mirror caps under 25% at 300 | 60% |

What follows: as lk1's. 42 or 43 holds, the credit is a lever and gets its proper form beside a control on one host. Both fail with 44 holding: at this dose the longer return adds noise and no direction, and the league's reading (38) and the larger net are what is left untested.

**rd read: on averages, meeting the ancestors gains on two of the three nets neither line met.** One Kaggle session, full precision, each net at its most likely move alone among four of the anchor, 4,096 games a pair (`runs/readings/h0a`, `h0ca`, `g0a`, `g1a`); the session's hours ended before d4-500's and d4's average's readings against the two new nets, pushed again as `d4s2` and `d4a2`.

| Alone among four of | h0's average (ancestors pinned) | h0c's average (the control) | g0's average | g1's average |
|---|---|---|---|---|
| s2-2-150 (met by neither) | 47.5% [45.3, 49.6] | 42.8% [40.7, 45.0] | 48.1% | 49.9% |
| d4c-300 (met by neither) | 32.4% [30.4, 34.4] | 27.8% [25.9, 29.8] | 25.8% | |
| xd1-75 (met by neither) | 37.2% [35.1, 39.3] | 38.3% [36.2, 40.4] | | |
| b1-100 (in h0's league) | 59.0% [56.8, 61.2] | 52.3% [50.0, 54.5] | 44.3% | 43.3% |
| d4-500 (in h0's league) | 29.8% | 31.3% | 29.0% | 31.2% |
| mirror capped | 20.7% | 4.2% | 2.3% | 23.5% |

38 **held**: h0's average is clear of the control's against s2-2-150 and against d4c-300, by 4.7 and 4.6 points, and level with it against xd1-75. So the gain off the league is real once the wander is averaged out, and it reaches the league's relatives (s2-2-150 is b1-100's parent, d4c-300 a sibling of d4-500 on another seed), not an exploiter of another kind. 39 **failed** by a hair on g0 (its average 2.3 points above its snapshot at 300 alone among four b1-100, g1's 10.5 above) and says something the plateau's average didn't: against d4-500 g0's average reads 29.0% where its snapshot at 300 read 33.4%, since g0 was still climbing there and an average of a climbing run lags it. An average is the reading of a run that has stopped moving, not of one that is. By 38's "What follows", the next rung's league is a pool of every line's best nets, read on nets kept out of it.

**The night's reasoning, reviewed against the logs.** An independent review re-derived every table above from the run folders (they reproduce) and found three of the readings built on them wrong, and the plateau itself less established than this doc has taken it to be.

- **The placement score's rise is the league filling.** It rises only over a run's first 100 to 250 iterations, while its own snapshots go from none of the opponent seats to about a fifth of them: a learner that loses to a peer usually finishes second. Through d4's plateau, 400 to 900, it is flat at −0.40 ± 0.02 while the readings wander, and in h0 and h0c it falls. Nothing links the placement credit to the plateau.
- **r1 was two changes.** Under `winner` a capped game's survivors score −1 as well, so r1 is also the fourth run to score a cap as a loss for everyone (after c1, d2, d3), which is the simpler reading of its collapse. Its critic's gap (0.21 to 0.27 above the learner seats' score) is no larger than g0's at times (0.22), and it was stopped while the two readings of it still predicted differently. The clean form: the value head refitted with the policy frozen, then `winner` with a cap scored below a loss, on two seeds.
- **The credit doesn't end inside the turn.** A player-turn is 9 to 12 decisions in the logs (the "twenty to forty" this doc and the trainer's comments carry is three times too many), so a rollout of 64 steps is about a round at 5 players and two at 3, and λ = 0.95 reaches two or three of a seat's own turns. The decision held across a rollout's end is completed with the value at its seat's next turn, after the replies, which is the very target the search's rollouts end on. So the search's edge is what any search has over a policy (several candidates tried at one state, the dice averaged), not a measure of missing credit. And l1 changes more than the credit: a quarter of the distinct games an update, a learner that rarely saturates, held decisions at most 23 updates old where the other runs' reach 60 to 197.
- **The ruler (cause 0) can't see a gain off the line.** Every anchor on the panel is this lineage's, apart from three it wins 93% to 99% against. The one treated as outside, s2-2-150, is compressed: b1-100 reads about 44% against it and every net from d0-125 on reads 44% to 54%, a point there worth about 9 Elo and a snapshot's jitter 4 to 6 points. The panel's anchors sample while a seated bot plays its most likely move, which moved xd0's reading from 51.6% to 41.2%. And the ladder's verdict that g0-300 lost ground on the field rests on two opponents, one of them the line's own ancestor, the other read at different game counts by two early-stopped tests: about two standard errors.
- **The learner's capacity freezes the 6-player tables (cause 1).** With `--serve lowest` and half the batch's rows a step, the highest rows wait whenever more are due: the longest wait grows by exactly a rollout an iteration, to 5,000 to 8,000 steps, over d4's 526 to 725 and 851 to 900, g0's first 75, g1's 126 to 150 and 251 to 325, and all of r1. Held decisions train the policy at any age (`--carry-policy-age 0`). Both are the old behaviour every run asked for by name; the trainer's defaults for a new run are `oldest` and an age of 1. Over 34 sharp readings the unserved share before a reading is uncorrelated with it, so it isn't shown to drive the wander, but it shifts the table sizes trained on and confounds r1 and l1.
- **Most opponent seats are bots the learner always beats (cause 3).** About 70% of them win under 6% of their seats; a 5-player training table with four strong opponents, the panel's own table, is about one game in fifty.

What it changes. The plateau off the line is read before any more is built on it: learned-v3, d4a, g0-300 and the averages of h0 and h0c each against rule-v7.1 at 5 players on the same seeds and the same fixed number of games (Actions, branch `risk/field-read`). Pair readings gain the table seated bots make (`pairs.py --anchor-argmax`). And every arm of the next run serves the longest-waiting rows and trains the policy only on decisions an update old.

**The field read's predictions**, written before any of its runs has reported. d4a's SPRT gauntlets, stopped early at other game counts, read +401 ± 34 over rule-v7.1 where learned-v3's read +449 ± 30 and g0-300's +377.

| # | Prediction | Confidence |
|---|---|---|
| 45 | No candidate's win Elo over rule-v7.1 is above learned-v3's by more than 40 (two standard errors of one reading): nothing since d4-500 has gained off the line | 65% |
| 46 | h0a reads above h0ca by 25 or more: meeting the ancestors is worth something against a bot neither met | 35% |
| 47 | d4a reads above g0-300: the average of a settled run against a single snapshot of a climbing one | 60% |

What follows: 45 holds, the plateau off the line is established on a ruler that could have shown otherwise, and the next runs are judged on this reading (a fixed count against rule-v7.1 on these seeds) as well as on the panel. 45 fails for some candidate: that candidate's recipe is the base, and the ladder's earlier verdict on the rung was its resolution. 46 holds: the league is a lever off the line, at the size rd read on the panel.

**Read: nothing since d4-500 has gained against rule-v7.1.** At 5 players, about 500 decisive games a mixture on the same seed streams:

| | Alone among four rule-v7.1 | Four against one | Win Elo over rule-v7.1 | Games capped, each mixture |
|---|---|---|---|---|
| learned-v3 | 73.9% [69.8, 77.5] | 99.0% [97.7, 99.6] | +447 ± 18 | 1.8%, 1.6% |
| d4a | 76.1% [72.2, 79.6] | 97.2% [95.4, 98.3] | +424 ± 20 | 2.5%, 2.7% |
| g0-300 | 74.7% [70.7, 78.3] | 98.8% [97.4, 99.4] | +448 ± 19 | 2.7%, 1.0% |
| h0ca | 78.3% [74.5, 81.7] | 98.0% [96.4, 98.9] | +457 ± 20 | 6.2%, 5.1% |
| h0a | 78.1% [74.3, 81.5] | 96.4% [94.4, 97.7] | +421 ± 20 | 6.2%, 23.5% |

45 **holds**: the highest, h0ca, is 10 above learned-v3, half a standard error. 47 **failed**: d4a reads 24 below g0-300, inside the two errors, on eight more losses of its four seats to the one rule-v7.1. So the plateau is off the line as well as on it: 400 more iterations, the average, g0's recipe and h0c's each read where learned-v3 does against a bot none of them trained against, alone among four of which a quarter of the games were still there to win. The next runs are judged on this reading as well as on the panel. 46 **failed**: h0a reads 36 below h0ca, not above it, and with its four seats against the one rule-v7.1 a quarter of its games ran to the cap, so meeting the ancestors bought nothing against a bot neither run met.

**l1 read: the longer credit gained nothing.** At 300, at its most likely move, 4,096 games a pair (`runs/readings4/`), its snapshot and its running average over 25 iterations beside the controls' snapshots:

| Alone among four of | l1-300 | l1's average | g0-300 | g1-300 |
|---|---|---|---|---|
| b1-100 | 43.2% [41.1, 45.4] | 49.7% [47.5, 51.9] | 42.0% | 32.8% |
| d4-500 | 19.9% [18.2, 21.8] | 22.9% [21.0, 24.9] | 33.4% | 28.8% |
| s2-2-150 | 41.9% [39.8, 44.1] | 42.6% [40.5, 44.7] | 48.6% | 45.9% |
| mirror capped, its player-turns | 4.4%, 226 | 4.0%, 287 | 2.9%, 343 | 15.3%, 508 |

Its average over 100 iterations reads higher than its average over 25: 51.4% [49.3, 53.6] alone among four b1-100, 28.5% [26.5, 30.6] among four d4-500 and 48.2% [46.0, 50.4] among four s2-2-150. 42 **failed** (no reading clear of both controls against s2-2-150). 43 **held** on that longer average and failed on the snapshot and the shorter one; g0's and g1's averages read 44.3% and 43.3% against b1-100 (in full precision on Kaggle, a uniform average of their last five snapshots), and level with it against the other two. 44 **held** on the mirror and not quite on the value (its opening reading 0.12 above the score on average, 0.16 at worst). Against its parent its snapshot is at par and its long average where the controls' are, so on this recipe the longer return is no lever, as the review's arithmetic said it wouldn't be: the credit was never missing. What l1 does show is shorter mirror games and a learner that almost never saturated, which belong to its batch's shape. The Kaggle pair's reading (36) is expected to agree.

**The table seated bots make.** With the anchor at its most likely move too (`pairs.py --anchor-argmax`), alone among four d4-500: d4a 28.7% [26.7, 30.7] (35.7% against a sampling d4-500), g0-300 30.2% [28.2, 32.2] (33.4%), l1's 25-iteration average 26.4% [24.5, 28.5] (22.9%). Four against one, each is at par (79.9%, 81.1%) but l1's (86.6%). So about half of d4a's edge on the panel was the anchor's sampling, and against the bot as it is seated d4a and g0-300 are level, which is how the gauntlets read them.

**m0 and m1, the value on real outcomes, on the eGPU one after the other.** Both from d4-500, seed 2, 200 iterations in bf16 on g0's recipe with the repairs the review and the seating's audit ask of every arm (`--serve oldest --learner-cap 0.7 --carry-policy-age 1`). The learner has 0.51 to 0.59 of a step's decisions due against a capacity of half the rows, so it is saturated on average, not by chance: under `lowest` the 6-player tables got 0.6% of its decisions where 12.6% were theirs, and `oldest` alone, its ties going to the lowest row, runs the 5- and 6-player rows at half speed and gives the 5-player tables less than `lowest` did (23.7% for 28.2%). A capacity above the demand leaves nothing waiting. m0 is that alone, the repaired base. m1 adds `--outcome-share 0.05 --vz 0.5`: about 26,000 of an iteration's decisions kept until their games end and slot 0 trained on the real score. The head's opening bias is measured (0.09 to 0.12 above the real score at a first decision in every run, tracking it at a slope of 0.2 to 0.6); whether it costs strength is what this reads. Each is read on its running average at 200 against b1-100, d4-500 and s2-2-150, and against d4-500 with every seat at its most likely move.

| # | Prediction | Confidence |
|---|---|---|
| 48 | m1's opening bias (`ended_first_value` less `learner_score`, iterations 100 to 200) is under half m0's | 70% |
| 49 | m1's average at 200, alone among four d4-500, reads above m0's by more than the two intervals' overlap | 30% |
| 50 | m1's training games are shorter than m0's over iterations 100 to 200 | 40% |

What follows: 49 holds, the outcome targets join the base and get a second seed. 48 holds with 49 failing: the critic's opening bias was real and not what holds strength back; the league's mix is the next arm on the same base. 48 fails: the store's share or weight is too small to move the head, read from `outcome_bias` before anything else.

**Read: the outcome targets remove the opening bias, and m1 reads above its control; neither run is above the line the earlier candidates hold.** All three predictions held.

Over iterations 100 to 200, from each run's log:

| | m0 | m1 |
|---|---|---|
| opening bias (`ended_first_value` less `learner_score`) | 0.083 (0.364 against 0.281) | 0.014 (0.297 against 0.284) |
| the fresh value at a first decision | 0.362 | 0.294 |
| player-turns a training game | 178.8 | 143.4 |
| training games capped | 1.5% | 1.1% |
| KL a step | 0.005 | 0.005 |

m1's `outcome_bias` is 0.005, and in both runs no decision went unserved and none waited. The trainer's panel (256 games a reading) is too coarse to order them: alone among four d4-500 it read m0 at 16.0%, 12.9%, 25.9% and 21.1% at iterations 50, 100, 150 and 200, and m1 at 17.5%, 25.5%, 23.5% and 20.5%. Its mirror is not: m0's most likely moves capped 19.3%, 50.4%, 26.2% and 14.5% of mirror games, m1's 42.0%, 3.3%, 8.4% and 0.4%.

Each run's averages at 200, 4,096 games a pair on the eGPU in bf16, the checkpoint at its most likely move:

| | m0, over 100 | m1, over 100 | m0, over 25 |
|---|---|---|---|
| alone among four b1-100 | 45.3% [43.1, 47.5] | 50.8% [48.6, 53.0] | 45.1% [42.9, 47.3] |
| four against one b1-100 | 96.3% | 98.8% | 95.4% |
| alone among four d4-500 | 23.7% [21.8, 25.7] | 27.8% [25.8, 29.9] | 23.3% [21.4, 25.3] |
| four against one d4-500 | 81.7% | 87.3% | 80.7% |
| alone among four s2-2-150 | 50.2% [48.0, 52.4] | 48.9% [46.7, 51.0] | 50.6% [48.5, 52.8] |
| four against one s2-2-150 | 97.5% | 97.5% | 98.7% |
| alone among four d4-500 at its most likely move | 23.1% [21.2, 25.1] | 26.8% [24.9, 28.9] | |
| four against one of it | 79.3% | 87.5% | |
| mirror capped, its player-turns | 18.7%, 561 | 3.8%, 517 | |

m0's long average read the same in full precision on Kaggle's T4 (46.3% alone among four b1-100, 23.8% among four d4-500), and its short one too (45.5%, 24.5%, and 51.3% among four s2-2-150), so the host is not the difference. m1's long average there: 53.9% [51.7, 56.1] alone among four b1-100, 26.6% [24.6, 28.6] among four d4-500 (88.0% four against one), 49.6% among four s2-2-150, 2.9% of mirror games capped, and 27.8% [25.8, 29.8] among four d4-500 at its most likely move (86.1% four against one). Its short average, read only there, is lower: 49.0% among four b1-100, 20.9% [19.1, 22.8] among four d4-500 (84.8% four against one) and 46.7% among four s2-2-150.

- 48 **held**: 0.014 is a sixth of 0.083. The store trains the head to the real score, and the fresh value falls to it.
- 49 **held**, narrowly: m1's interval against a sampling d4-500 starts 0.1 points above where m0's ends, and against a d4-500 at its most likely move the two overlap by 0.2 points under a gap of 3.7. On Kaggle the gap to m0's long average is 2.8 points over an overlap of 1.2, so it holds there too, less cleanly, and only on the long average: m1's short one reads 3.6 points under m0's short one alone among four d4-500, while still above par four against one. It is one seed a side, and two seeds of g0's recipe read 2.2 points apart on this pair (g0a 29.0%, g1a 31.2%).
- 50 **held**: 143 player-turns a game against 179, a fifth shorter.

What it does not show is a gain on the line. Alone among four d4-500 the earlier candidates read 28.5% (l1's long average), 29.0% and 31.2% (g0a and g1a) at 300 iterations, and m1 reads 27.8% at 200: the repaired base alone sits four points under them at 200, and the outcome targets bring it back level. Against the bot as it is seated m1 reads as l1's short average did (26.4% alone, 86.6% four against one) and unlike d4a and g0-300, which were at par four against one (79.9%, 81.1%): it is above par in both mixtures, by about 66 and 97 Elo a seat on the Luce reading. d4a's gauntlet failed on exactly that mixture (77.3% against a par of 80%), so m1's long average is the first since d4-500 whose GPU reading gives a gauntlet against learned-v3 something to find.

What follows, by 49: the outcome targets join the base. m1's long average reads about 75 Elo a seat over learned-v3 (50 to 120 across the two hosts' intervals), half the bar a new seat must clear, so it is not gauntleted for one. The next runs are its second seed, both seeds to 300 so they read beside g0a, g1a and l1 at the same length, and the league's mix and the graph inputs, each one arm beside that base.

**A training run fills the card.** On this recipe it peaks at 9.8 GB (m0) to 10.2 GB (m1) as `nvidia-smi` counts it, so it is claimed as `cores:3+egpu:10.5` and nothing else on the eGPU runs beside it. A second job that fit beside a smaller claim took the card to 11.7 of its 12 GB and held m1's panel at iteration 50 for four hours, which m1's wall time includes.

**Built, smoke-tested, not yet run: the graph inputs.** Probes of d4-500's trunk found it doesn't carry each seat's territories by continent (linear R² 0.24 to 0.52) or an opponent's armies beside the acting seat (0.40), and carries the armies facing a territory only non-linearly, where its 256x6 copy rebuilt the continent counts by itself; about 22% of the small net's most likely placements go on a territory with no enemy beside it. `--obs-graph` gives a net nine such quantities as exact inputs (`--obs-graph`: four a territory, eight a seat, two global), opt-in as the clock is and starting at zero weight, so a checkpoint plays as it did; the TypeScript player mirrors them under a parity fixture, and the JAX paths refuse such a net. A short run with it trains, snapshots and reads its panel. Its first run: m1's recipe with `--obs-graph` beside m1.

**jax-play-1 read: a TPU session reads pairs as the PyTorch panel does.** Each pair 4,096 games, the checkpoint at its most likely move and the anchor sampling, alone among four of the anchor:

| Checkpoint | Against | Alone among four | Four against one |
|---|---|---|---|
| d4's average, 700 to 900 (d4a) | d4-500 | 34.1% [32.0, 36.3] | 84.2% |
| d4's average, 800 to 900 | d4-500 | 34.9% [32.7, 37.1] | 84.1% |
| d4's average, 500 to 900 | d4-500 | 31.4% [29.3, 33.5] | 82.0% |
| d4's average, 400 to 600 | d4-500 | 22.8% [21.0, 24.8] | 80.7% |
| d4-800 alone | d4-500 | 30.7% [28.7, 32.8] | 82.9% |
| big-tpu-2c | d4-500 | 17.8% [16.1, 19.6] | 79.2% |
| big-tpu-3 | d4-500 | 18.0% [16.3, 19.8] | 80.7% |
| big-tpu-3 | b1-100 | 45.9% [43.7, 48.1] | 97.0% |
| d4a | g0-300 | 34.6% [32.5, 36.7] | 85.6% |
| d4a | h0-300 | 15.0% [13.4, 16.7] | 80.9% |

The average of 700 to 900 reads 34.1% where PyTorch read 35.7%, about one standard error of the difference, and d4-500's own pair and mirror read as before (43.6% [41.4, 45.8] sampling alone among four b1-100; 7.7% of its mirror's games capped at 440 player-turns). So a TPU session's pair readings stand beside the eGPU's. The windows: the two latest average alike and best, a window reaching back to 500 gives up three points, and an average is worth about four points over a snapshot inside it. The larger copies as trained so far sit just under d4-500. And the net d4a does worst against is h0-300, whose league held the line's ancestors: alone among four of it d4a is under par, where alone among four g0-300 it reads as it does against d4-500. That is a second reading, after rd's, that the league's width is worth something the readings against d4-500 don't show. The session's rates repeat the first session's in `tpu.md`, one chip's, since its batch isn't spread over the eight yet: 69,000 decisions a second with b1-100's net at 4,096 games, 461,000 with no net.

**Built: the trainer and the search on the TPU.** The denoised search costs about 3.4 times the old one's rollouts (a 512-game shard is more than a day on the eGPU) and the larger net's update about six times the small one's, so both moved to the JAX loop: the batch over a session's eight chips, the PPO trainer on it, the search's rollouts and the league's fixed opponents, each held to its PyTorch counterpart (`tpu.md`, "The whole loop on the TPU"). Its first run is t1's recipe on a Kaggle TPU session, read against t1.

**The seated net won't finish a won game, and why.** In online games learned-v3 holds a won position for dozens of turns, taking about one territory a turn: in VWAC from player-turn 66 (31 territories and 84 armies against 11 territories of one army each) for 20 of its turns and counting, and in V5DH, two learned-v3s left, from 128 (109 armies against 36) for 20 of its turns before the end. A person (Bot Killer, WZDD) finished the same kind of position in three. Played on from those positions with every other seat learned-v3 and the winner's clock overridden: at its real reading (470 to 530 turns left) it took 28 and 20 of its turns; with 100 turns left, 6 and 2; with 50 or 20 left, 2 and 2. Its value read +1.0 at every reading. So the net knows how to close a game out and has no reason to before its clock runs low: a win scores +1 whenever it comes, the drawn cap was the only thing in training that made finishing matter, and an online game's clock reads over 500 turns left, the most relaxed reading training ever showed it. (From a contested position, VWAC at 50 with three seats left and a value of 0.5, a short clock didn't help: it lost the replay at every reading.)

**The owner's ruling: no net reads the cap, and a sooner win is paid by the reward.** The cap is the harness's and the simulator's, not the game's, and it can change, so a bot neither sees it nor plays to it; training says what a better game is: a win in 75 player-turns is better than a win in 150. This is the standard treatment of a time limit that isn't part of the task (Pardo et al., "Time Limits in Reinforcement Learning"): hidden from the policy, and an episode it cuts is truncated, its return bootstrapped from the value, never scored. Its cost, stated once: the clock runs read about six points above their controls alone among four b1-100 on two seeds of three (d4 against d0, above). That edge was measured with the cap scored as a result, the hazard truncation removes, and t0 below reads what is left of it.

Built for it (`tests/test_truncate.py`):

- **`--cap-score truncate`.** A cut game's survivors get no score. Each one's chain ends on its own value at its last decision before the cut, a decision with no target of its own that isn't trained (a decision carried over from the rollout before is dropped the same way), and no outcome target, store entry or statistic reads the unfinished game. The seats out before the cut keep their place's score.
- **`--init-clock`.** A net without the clock started from one that reads it, the clock fixed at one reading and folded into the global input's bias. At 500 turns left, a clockless net from d4-500 starts playing as d4-500 plays in a harness game or online, where its clock reads about that.

**The start confirms where the finishing lives.** A two-iteration smoke of t1's recipe read the folded start on a 64-game panel: its argmax mirror capped 89% of its games at 600, where d4-500's own, its clock counting down, caps 7.7%; and four of it against one d4-500 won 29% where par is 80%, d4-500 finishing the long games as its clock ran low. Frozen at 500 turns left, the net finishes almost nothing among its own kind, so everything d4-500 knows about ending a game is keyed to its clock, and t0 and t1 start from a net that has to learn it from the reward.

**Why d1 doesn't settle the sooner win.** d1 paid 0.9 a hundred player-turns with the cap scored as a result (two survivors −0.5), from b1-100, through the deal's wave (its mirror capped 98.6% at 25), on one seed and the 512-game panel: 26.0% [20.9, 31.8] against the control's 33.8% [28.1, 40.0]. Its intervals overlap, the wave was every run's then, and under a scored cap a discounted win shrinks toward the cap's score in a long game, which pays a leader to settle. With truncation a cut is no outcome, so the discount can only pay for finishing.

**t0 and t1, on the eGPU one after the other.** Both are m1's recipe (from d4-500, seed 2, 200 iterations in bf16, the outcome targets) without the clock (`--no-obs-turn --init-clock 500`) and with `--cap-score truncate`: t0 is that, the new base. t1 adds one change, `--time-discount 0.9`: a win at 75 player-turns is worth 0.92, at 150 0.85, at 300 0.73. Its controls are t0 and, for the clock's removal, m1. Each is read on its running average over 100 iterations at 200, 4,096 games a pair, alone among four d4-500 and four against one with every seat at its most likely move (`pairs.py --anchor-argmax`), beside its training games' length and its argmax mirror's length and cap rate; and t1's checkpoint, exported, in the winning seat of VWAC at 66 and V5DH at 128 with learned-v3 in the rest (`npm run risk:closeout`, on the games' exported logs, kept in `gpu/runs/closeout/`).

| # | Prediction | Confidence |
|---|---|---|
| 51 | t0's average reads within the overlap of m1's alone among four d4-500 (26.8% [24.9, 28.9]): the clock's removal costs no strength once a cut is no outcome | 45% |
| 52 | t0's argmax mirror still caps a quarter of its games or more at 200: with no clock and no score at a cut, nothing in t0 pays for finishing | 55% |
| 53 | t1's argmax mirror caps under 5% of its games at 200, and its training games over 100 to 200 are at least a fifth shorter than t0's | 60% |
| 54 | t1 in the winning seat ends VWAC from 66 and V5DH from 128 each in three of its turns or fewer (learned-v3: 28 and 20) | 65% |
| 55 | t1's average reads no lower than t0's alone among four d4-500 by more than the two intervals' overlap | 65% |
| 56 | t1's average reads above t0's by more than the overlap: finishing sooner is also stronger | 30% |

What follows: 53 to 55 hold, t1's recipe is the base from here, its second seed the next run, and the graph inputs and the league's mix are arms beside it; its best average is a candidate for learned-v4 by the bar ("Seating"), a bot that ends the games it has won. 56 holds as well: the sooner win is a lever on the plateau, and a stronger discount (0.8) is read beside it. 55 fails: the discount costs strength in contested play, and 0.97 is read next. 51 fails: the clock's removal costs strength even with truncation, which is re-presented to the owner once with its size; the ruling stands until they say otherwise. Cost: about a night each, the card full (`cores:3+egpu:10.5`).

**t1 read: it learned to end its training games, not to end a game among its own kind.** t1 ran its 200 iterations. The folded start stalled as the smoke said it would: 75% of its training games cut at the cap from 25 to 50, 230 to 260 player-turns a game. Then it learned to finish them: 146 player-turns over 75 to 100, 87 over 175 to 200 with 5% cut, against m1's 136 and 1% over the same iterations. On the trainer's panel (512 games a check), alone among four d4-500 at its most likely move, it read 14.6%, 13.8%, 13.8% and 2.5% [1.1, 5.7] at 50, 100, 150 and 200 (m1: 17.5%, 25.5%, 23.5%, 20.5%), and its argmax mirror capped 77%, 60%, 18% and 28% (m1: 42%, 3.3%, 8.4%, 0.4%).

Its average over 100 at 200, 4,096 games a pair against d4-500, beside m1's (above):

| | t1, over 100 | m1, over 100 |
|---|---|---|
| alone among four d4-500 at its most likely move | 24.5% [22.5, 26.5] | 26.8% [24.9, 28.9] |
| four against one of it | 80.3% | 87.5% |
| alone among four d4-500, sampling | 21.6% [19.7, 23.6] | 27.8% [25.8, 29.9] |
| four against one of it | 85.3% | 87.3% |
| mirror capped, its player-turns | 36.3% [33.4, 39.3], 407 | 3.8%, 517 |

Four of t1 against one d4-500 at its most likely move left 29% of the games capped, where alone among four it left 10%: the games t1 should win are the ones that stall, and a capped game is dropped from the share, so its win shares understate it. Against a sampling d4-500 it reads six points under m1, the size of the clock's edge stated with the ruling.

**The close-out.** `npm run risk:closeout` from VWAC at 66 and V5DH at 128, learned-v3 in every other seat, the candidate's turns to the end:

| Candidate | V5DH from 128 | VWAC from 66 |
|---|---|---|
| d4-500 (learned-v3) | 20 | 28 |
| t1's average over 100 at 200 | 5 | 3 |
| t1-150 | 5 | 2 |
| t1-200, sampling | 14 | 3 |
| t1-200 | never (capped at 2,400) | 3 |

**A sharp net passes because ending is one choice and acting is many.** t1-200 in V5DH reached 41 territories against one of one army at player-turn 201 and then ended its attack every turn, at 3,210 armies when the cap came. At that position it puts 74% of its policy on attacking, over five choices (the best 17%), and 26% on ending the attack: the single likeliest choice is the end, so its most likely move is to pass, turn after turn, in a game it has won. d4-500, the seated learned-v3, splits the same way there (76% against 24%); t1's average and t1-150 put 95% and 94% on attacking and finish. `--weigh-ends` (`net.choose_main`, `pairs.py`) has a most likely move end a phase only when ending is likelier than every other legal choice summed, and otherwise play the likeliest act. In the close-out it takes t1-200 to 2 and 2, t1's average to 4 and 2, and d4-500 to 7 and 12. On 4,096 games a pair against d4-500 at its most likely move:

| Candidate, weighing the end | Alone among four | Four against one | Mirror capped |
|---|---|---|---|
| t1's average over 100 at 200 | 22.9% [21.0, 24.8] | 81.4% | 28.5% [25.8, 31.4] |
| t1-200 | 6.4% [5.3, 7.7] | 52.0% | 24.0% [21.5, 26.7] |
| d4-500 | 18.8% [17.1, 20.6] | 81.5% | 1.8% [1.1, 2.8] |

d4-500 weighing the end is level with itself (par 20% and 80%), and its mirror caps 1.8% where it capped 7.7% at its plain most likely move (jax-play-1, above): the same net, as strong, finishing its games, which is learned-v3's fix as it stands, a new version by the frozen rule. t1-200's collapse is its own, not the pick's. And t1's mirror barely moves.

**t1's stall among its own kind is hoarding, sampled or sharp.** 48 mirror games of t1's average on the CPU, weighing the end, capped 19; sampling, 21, with half the games past 560 player-turns. Most capped boards are shared: four or five seats alive with hundreds of armies each, or a leader with 30 territories against seats sitting on one territory of 200 to 500 armies. That is a table that won't fight, not a leader that won't finish. t1's training games end because its tables mix greedy, GD's personas and snapshots, which attack; a table of its own kind is rare in training, and when one stalls, truncation leaves it unscored, so the only thing paying for breaking a stall is the discount. At 0.9 a hundred player-turns it is too weak, and its form fades it where stalls happen: the win is discounted by its game's length from the start, g^(T/100), so from a decision at player-turn t the gain from finishing sooner is scaled by g^(t/100), a factor of a turn count the net can't see. That is 0.73 at 300 at 0.9, and at 0.5 it would be 0.125.

- 51, 52, 55 and 56 are **unread**: t0 ran only a short first stretch, its panel unreached, and the 4,096-game pairs of t0's average wait for it.
- 53 **failed** on its mirror: t1's argmax mirror capped 28% at 200 on the panel and its average's 36% (29% weighing the end), against under 5% asked. Its training-length half waits for t0.
- 54 **failed** on its letter: t1's average ended VWAC in 3 of its turns and V5DH in 5 (4 weighing the end), against three or fewer asked; learned-v3 took 28 and 20.

**What follows.** Two pieces of work, apart:

- **learned-v3's pick.** d4-500 weighing the end is as strong as d4-500 and finishes more of its games, so a version of learned-v3 that plays it (the TypeScript `net-v1` given the pick, held to `choose_main` by a parity fixture, and the fix's bar: level with learned-v3 in both mixtures at every table, its own games capped no more) is the cheap fix for what the owner saw, a learned bot holding a won game. A fix, so it replaces learned-v3 when seated. Prediction: it is level with learned-v3 in both mixtures at 5 players (75%), and from VWAC at 66 and V5DH at 128 it ends each in half learned-v3's turns or fewer (80%).
- **What pays for breaking a stall: a fork for the owner.** The ruling stands (no net reads the cap, and the reward pays for a sooner win); the question is the reward's form. Standard discounting, γ on every score per step, would pay a losing seat to put its loss off, and a seat that is losing putting off its loss is the hoarding table itself; that is why `--time-discount` discounts the win alone, and why its gain is measured from the game's start. The options:
  - **A cut game a loss for every seat still in it** (`--cap-score loss`, built), the cap still hidden and drawn from 150 to 600, so to the net it is a chance in every turn that a game still going ends with nobody winning. It pays a leader to finish and pays a seat that would lose anyway nothing for delay, and costs no code. Its one earlier run (c1) collapsed behind a container restart that dealt every game again, so it says nothing either way. t2: t0's recipe with it, beside t0 run to 200. Prediction: t2's argmax mirror caps under 10% at 200 (60%), and its average reads no lower than t0's alone among four d4-500 by more than the overlap (55%).
  - **A stronger win discount** (`--time-discount 0.5`, built): no code, but its push fades with the game's length, to an eighth at 300 player-turns, where the stalls are.
  - **The win discounted from now**, which needs the value head to carry the win's chance apart from its time: a build of some days, worth it only if the first fails.

  The recommendation is the first. One reading would change it: t0 to 200 finishing its mirror games by itself, which would say the stall belongs to the folded start rather than to a reward that leaves a stall unscored.

  t0's first 50 iterations, the same as t1's but for the discount, point the other way. Their training tables looked alike: the games got longer (about 125, 183 and 247 player-turns over iterations 1 to 10, 11 to 25 and 26 to 50, against t1's 127, 188 and 235), the share capped rose to 0.72 (t1: 0.75), the kl stayed between 0.005 and 0.007, and the share explained between 0.98 and 0.99. Its panel at 50 read worse than t1's:

  | at 50 | t0 | t1 |
  |---|---|---|
  | argmax mirror, capped | 100% (99.3–100) | 77% (73–80) |
  | argmax alone among four d4-500 | 0% (0–2.5) | 14.6% (9.7–21.3) |
  | sampled alone among four d4-500 | 11.1% (7.1–16.9) | 20.8% (15.5–27.2) |

  Without the discount, every sharp mirror game ran to the cap. A folded start with a cut game unscored stalls harder than with the discount, so the stall belongs to the reward, and the recommendation stands. t0 resumes from its iteration-50 checkpoint as the fork's control.

  **Ruled: the first, t2.** The owner chose a cut game scored a loss.

**t2 and t0, on the eGPU in one night.** t2 is t0's recipe with one change, `--cap-score loss` in place of `--cap-score truncate`: a game cut at its cap, which the net can't see and is drawn from 150 to 600 player-turns, scores −1 for every seat still in it. t0 runs on from 50 to 200 beside it as its control. Both use `runs/selfplay/t.ps1` (`-Names t2,t0`), t2 first, and stop checkpointed before the machine is the owner's again, resuming if rerun. A smoke of t2's arguments at a tiny batch trained, checkpointed and read its panel. Each is read first on the trainer's panel (512 games a check, at 50, 100, 150 and 200), then on its running average over 100 at 200, 4,096 games a pair, as t1 was.

| # | Prediction | Confidence |
|---|---|---|
| 57 | t2's argmax mirror caps under 10% of its games at 200 on the trainer's panel (t0 at 50: 100%) | 60% |
| 58 | t2's average reads no lower than t0's alone among four d4-500 by more than the two intervals' overlap | 55% |
| 59 | t2's training games are cut at their cap no more often than t1's over iterations 100 to 200 (t1: about 5% by 175 to 200) | 55% |

**Kill rule**: a non-finite loss, or KL over 0.05 for three iterations running: the run stops and is diagnosed before it resumes.

What follows: 57 and 58 hold, a cut game scored a loss joins the base recipe, the TPU's runs included, and t1's discount is dropped from it. 57 holds and 58 fails: the loss teaches finishing at a cost in contested play, and the win discounted from now (the third option) is the next build. 57 fails: a hidden cap scored a loss does not reach a table of its own kind either, and the stall is read again by its games (`risk:trace`) before another reward is tried. Cost: about 5½ hours for t2 and 4 for t0, the card full (`cores:3+egpu:10.5`).

**Read, on the trainer's panel: a cut game scored a loss ends the stall from the first check, at no cost on the panel.** t2 took 7 hours for its 200 iterations, not 5½ (its updates ran 83 seconds where t1's ran 47, on about as many samples), so t0 ran its last 43 the next morning. Neither came near the kill rule: KL held at 0.005 throughout, and t2's explained variance read 0.97 over 100 to 200, t1's 0.96. Each net at its most likely move, without weighing the end:

| | 50 | 100 | 150 | 200 |
|---|---|---|---|---|
| t2, alone among four d4-500 | 20.6% [15.9, 26.2] | 18.0% [13.6, 23.4] | 17.6% [13.2, 23.0] | 26.1% [20.8, 32.1] |
| t0 | 0.0% [0.0, 2.5] | 2.5% [1.0, 6.2] | 3.9% [2.0, 7.6] | 12.0% [8.3, 16.8] |
| t1 | 14.6% [9.7, 21.3] | 13.8% [9.9, 19.0] | 13.8% [9.8, 19.0] | 2.5% [1.1, 5.7] |
| t2's mirror, games capped | 0.2% | 2.9% | 2.2% | 2.0% [1.1, 3.6] |
| t0's | 100% | 92% | 84% | 40% [36, 45] |
| t1's | 77% | 60% | 18% | 28% |

- 57 **held** at every check: t2's mirror capped 2.0% at 200, its games 208 player-turns long, where the discount (t1) shortened the stall and then lost its play to it.
- 59 **held**: t2's training games were cut 1.8% of the time over 100 to 200, t1's 6.8% (5.2% over 158 to 200), at about the same length (104 player-turns a game, t1's 98).
- 58 **held**, by far more than the overlap. The running averages over 100 to 200, each at its most likely move against a d4-500 at its own, 4,096 games a pair:

  | | Alone among four d4-500 (par 20%) | Four against one (par 80%) | Its mirror, games capped |
  |---|---|---|---|
  | t2, a cut game a loss | 23.6% [21.7, 25.5] of 1,855 | 84.3% [82.6, 85.9] of 1,811 | 10.8% [9.1, 12.9], 265 player-turns |
  | t0, a cut game unscored | 2.0% [1.4, 2.9] of 1,327 | 34.8% [30.6, 39.2] of 463 | 89.3% [87.2, 91.0], 564 |
  | t1, the win discounted | 24.5% [22.5, 26.5] of 1,849 | 80.3% [78.2, 82.3] of 1,451 | 36.3% [33.4, 39.3], 407 |

  t0 is the stall itself: four of it against one d4-500 finish under a quarter of their games and win a third of those. Against t1, the other way out of the stall, t2 is level alone among four and better four against one, with no overlap, and its own table caps a third as often. The average caps more than any of t2's snapshots from 100 on did on the panel (2 to 3%): an average of weights is a net of its own, and this one finishes less sharply, as t1's did (36% against its snapshot's 28%). Beside m1, whose recipe had the clock (27.8% alone among four d4-500 at 200 on a sharp reading), t2's average is 4 points short: the loss ends the stall, and does not by itself make up what the clock gave.

**What follows: a cut game scored a loss joins the base recipe, and the discount leaves it.** Every run from here, the TPU's included, scores a cut game a loss (`--cap-score loss`) and drops `--time-discount`. t1-tpu stays as pushed: it is a parity run of t1's recipe, read against t1. No t-line average is a candidate for the seat, since none clears m1.

**learned-v3's pick, read.** The TypeScript `net-v1` plays it as its pick `weigh-ends` (`net-v1~{"weights":"d4-500","pick":"weigh-ends"}`), held to `choose_main` by `parity-d4-500-weigh-ends.json.gz`: 4 games, 122 decisions whose likeliest move ends a phase, 69 of them moved to an act. From the logged won games (`npm run risk:closeout`, learned-v3 in every other seat) it ends VWAC from 66 in 12 of its turns and V5DH from 128 in 7, where learned-v3 takes 28 and 20, as the Python read. The second prediction **held**. learned-v1 and learned-v2, whose nets have no clock, end the same positions in 1 and 1 of their turns and 2 and 4 (each in every seat), so holding a won game is the clock's, and the fix is learned-v3's alone.

The bar, read on the GPU (the Risk `CLAUDE.md`, "A bar read on the GPU"): `pairs.py --weigh-ends --anchor-argmax --no-bf16`, 4,096 games a table against d4-500 at its most likely move (8,192 at 5 players, where 4,096 left its copies against one undecided at 78.4% [76.5, 80.1]), and each mirror 1,024 games. Each share is the candidate side's, beside its par and the shares ±30 Elo a seat gives:

| Players | Alone among learned-v3 | Its copies against one learned-v3 | Mirror capped, weighing / plain (player-turns) |
|---|---|---|---|
| 3 | 31.8% [29.8, 33.8] (33.3; 29.6–37.3): level | 66.8% [64.7, 68.8] (66.7; 62.7–70.4): level | 0% / 0% (112 / 144) |
| 4 | 25.4% [23.5, 27.4] (25.0; 21.9–28.4): level | 75.3% [73.4, 77.1] (75.0; 71.6–78.1): level | 0.6% / 9.6% (338 / 397) |
| 5 | 19.7% [18.5, 21.0] (20.0; 17.4–22.9): level | 80.9% [79.6, 82.0] (80.0; 77.1–82.6): level | 2.3% / 7.2% (395 / 440) |
| 6 | 17.4% [15.7, 19.2] (16.7; 14.4–19.2): level | 85.1% [83.4, 86.6] (83.3; 80.8–85.6): better | 5.5% / 16.4% (433 / 481) |

Level at seven of the eight and better at the eighth, its copies against one at 6. So the first prediction **held**: level in both mixtures at 5. Its mirror caps a third as often as learned-v3's or less at 4 to 6 players, and its games are shorter at every size, so its own games are capped no more: on the GPU the bar is cleared. The Actions gauntlets (train run 46491043166, holdout 46491050048) read the same bar in the harness, set beside this reading. **Seated by the owner as learned-v3.1** (`bots/learned-v3.1/`), in learned-v3's place: learned-v3 retires, and learned-v3.1 holds its 1968 until the seatable ladder measures it (`bot-log.md`, "learned-v3.1 seated").

**t3, the graph inputs on the new base, on the eGPU.** t2's recipe with one change, `--obs-graph`: the net is given what the map says along its borders ("Built, smoke-tested, not yet run: the graph inputs", above), the inputs starting at zero weight so it starts playing as d4-500 does. Its control is t2 itself, the same seed and recipe but for the inputs, so one run reads it. The choice between more information and a larger net is settled by measurement, the cheaper first: the larger net's only reading so far is a copy, 2.1 points above its control at 256x6 and 0.4 more at the size after, and it waits on the TPU, while the inputs are built, keep the small net's speed in the browser, and go at what the probes found missing.

| # | Prediction | Confidence |
|---|---|---|
| 60 | t3's average reads above t2's alone among four d4-500 by more than the two intervals' overlap (t2: 23.6% [21.7, 25.5]) | 35% |
| 61 | t3's average reads no lower than t2's four against one d4-500 by more than the overlap (t2: 84.3% [82.6, 85.9]) | 75% |
| 62 | t3's average's argmax mirror caps no more of its games than t2's by more than the overlap (t2: 10.8% [9.1, 12.9]) | 70% |

**Kill rule**: a non-finite loss, or KL over 0.05 for three iterations running: the run stops and is diagnosed before it resumes.

What follows: 60 holds, the graph inputs join the base recipe, a gain of under three points read again on a second seed first since the t-line's spread between seeds is not yet known, and the JAX paths are given them before the TPU's runs take the base. 60 fails with 61 holding: the small net gets from the inputs nothing it didn't already have, and the larger net is the line's next lever. 61 fails: the inputs cost strength, and their weights at 200 are read before anything else is tried. Cost: about a night, the card full (`cores:3+egpu:10.5`), read on the panel at 50, 100, 150 and 200 and on its average over 100 to 200 at 4,096 games a pair, as t2 was. t2 and t3 on seed 3 (`t2s3`, `t3s3`) follow it on the card, so the base's spread between seeds is known when t3 is read, and 60 to 62 are read on both seeds.

**t3 read, seed 2: the graph inputs finish games, and win no more of them.** Training was healthy throughout (KL 0.0055 and explained variance 0.97 over 100 to 200, its games cut 2.1% of the time). The averages over 100 to 200, each at its most likely move against a d4-500 at its own, 4,096 games a pair:

| | Alone among four d4-500 (par 20%) | Four against one (par 80%) | Its mirror, games capped |
|---|---|---|---|
| t3, the graph inputs | 20.9% [19.1, 22.8] of 1,914 | 81.5% [79.7, 83.1] of 2,043 | 0.1% [0.0, 0.6], 192 player-turns |
| t2 | 23.6% [21.7, 25.5] of 1,855 | 84.3% [82.6, 85.9] of 1,811 | 10.8% [9.1, 12.9], 265 |

- 60 **failed**: t3 reads 2.7 points under t2 alone among four, the two intervals overlapping by a point.
- 61 **held** on its letter, by half a point of overlap: 2.8 points under t2 four against one.
- 62 **held**: t3's own table finishes all but one game in a thousand, where t2's caps one in nine.

The shares are of decisive games, and the two differ in how many they leave undecided. Four against one, t2's side leaves 237 of 2,048 games capped and t3's 5, so as a share of every game played t3's side wins 81.3% and t2's 74.6%; alone among four, 19.5% and 21.3%. So the inputs did reach the play: a net given what the map says along its borders ends the games it is winning. What they don't show is the strength the plan asked for. The trainer's panel read the same way, t3 level with t2 at 100 (18.9% and 18.0%) and under it at 150 and 200 (13.8% and 14.9%, against 17.6% and 26.1%). Whether three points either way is the inputs or the seed waits on seed 3, already on the card.

**t3 read, seed 3: the graph inputs gain nothing, and on one seed their training drifts.** t2 and t3 again on seed 3 (`t2s3`, `t3s3`), read the same way. Both trained healthily (KL 0.0051, explained variance 0.96 and 0.97 over 100 to 200, their games cut 1.5% and 1.8% of the time).

| | Alone among four d4-500 (par 20%) | Four against one (par 80%) | Its mirror, games capped |
|---|---|---|---|
| t3s3, the graph inputs | 17.1% [15.5, 18.9] of 1,901 | 80.6% [78.8, 82.3] of 1,946 | 5.7% [4.4, 7.3], 250 player-turns |
| t2s3 | 23.2% [21.4, 25.2] of 1,896 | 83.9% [82.3, 85.5] of 2,011 | 0.9% [0.5, 1.7], 214 |

- 60 **failed** on both seeds: t3 reads 2.7 and 6.1 points under t2 alone among four, on seed 3 with the intervals apart.
- 61 **failed** on seed 3: 3.4 points under t2 four against one, the two intervals only meeting at their ends.
- 62 **failed** on seed 3, where t3's table caps one game in eighteen and t2's one in a hundred. The mirror's cap rate is the seed's more than the recipe's: t2 capped 10.8% of its mirror on seed 2 and 0.9% on seed 3, so seed 2's finished games were not the inputs' doing either.

The base recipe's two seeds agree to 0.4 points in both mixtures (23.6% and 23.2% alone, 84.3% and 83.9% four against one), so the t-line's spread between seeds is far inside every gap above. A net given more true information can't be made weaker by it: t3 starts as d4-500 with the new inputs at zero weight, so training could always have left them unused. What a loss against d4-500 measures is the training, and d4-500 is no member of the league the run trains against, so each t3 was also read head to head against its own seed's t2 at 4,096 games, both at their most likely moves:

| | Alone among four t2 (par 20%) | Four against one t2 (par 80%) |
|---|---|---|
| t3 against t2, seed 2 | 18.9% [17.2, 20.7] | 80.3% [78.5, 82.0] |
| t3s3 against t2s3, seed 3 | 15.7% [14.2, 17.3] | 75.8% [73.9, 77.6] |

On seed 2 the two are level; on seed 3 t3 is weaker in both mixtures. Against their training league the two seeds' t3 and t2 scored alike (learner scores over 180 to 200 of 0.31 and 0.34 on seed 2, 0.30 and 0.29 on seed 3), so t3 didn't trade d4-500 for its league either. Seed 3's t3 drifted down as it trained, its sharp panel alone among four d4-500 reading 21%, 19%, 13% and 8% at 50, 100, 150 and 200 (256 games each) where t2s3 held at 19% to 25%. The inputs were used: the new territory and seat inputs' weights grew from zero two to three times as far as the old ones' moved (0.05 to 0.06 an input, against 0.02 to 0.03). What follows: the graph inputs stay out of the base recipe and the JAX paths aren't given them, since neither seed gained from them and one seed's training went astray with them; why it did is not read. The larger net is the line's next lever, and it trains on the eGPU ("The larger net on the eGPU", below).

**The larger net on the eGPU: t4.** t2's recipe with one change, the net's size: 256 × 6 in place of 128 × 4, started from big-tpu-2, the 256 × 6 copy of d4-500 that plays as d4-500 does, its clock folded at 500 turns left as d4-500's is. The case for size is the capacity gate's (the small net fits 60% of a teacher's own training decisions where 256 × 6 fits 78%, "Test 1 read"), and no larger net has yet been trained on by PPO. Width and depth are grown together: over a broad range a transformer's strength follows its total size more than its shape, this net's attention reaches every territory in one layer so depth isn't needed to carry information across the map, and the probes found facts the small net doesn't hold, which is room more than steps. The shape is read later, by copies of one teacher into nets of one size and several shapes, if size pays. On the eGPU an iteration of 256 × 6 takes about twice the small net's, not the six times the TPU's plan assumed: the update is mostly fixed costs per operation, which a larger net shares.

| # | Prediction | Confidence |
|---|---|---|
| 63 | t4's average over 100 to 200 reads above t2's alone among four d4-500 by more than the two intervals' overlap (t2: 23.6% [21.7, 25.5]) | 45% |
| 64 | t4's average reads above par alone among four t2's average, its interval clear of 20% | 40% |
| 65 | t4 trains healthily: KL under 0.01 and explained variance above 0.9 over 100 to 200 | 80% |

Kill rule: t4 stops at 100 if its sharp panel alone among four d4-500 reads under 12% at both 50 and 100, a drift like t3s3's from a start at d4-500's own level. What follows: 63 or 64 holds, a second seed reads it before the larger net is the base, and its turn time is measured to say where it plays, on the server or the player's device. Both fail with 65 holding: a larger net from a copy gains nothing under this recipe in 200 iterations, and the shape read and a longer run are weighed against the search. Cost: about a night, read as t2 was.

**Read.** t4's running average at 200 (`ema100-200`), 4,096 games a pair, every seat at its most likely move:

| | Alone among four (par 20%) | Four against one (par 80%) | Mirror capped |
|---|---|---|---|
| t4 among d4-500 | 24.4% [22.5, 26.4] | 83.6% [81.9, 85.2] | 1.0% [0.5, 1.8] of 1,024 |
| t4 among t2 | 23.2% [21.4, 25.1] | 83.1% [81.4, 84.7] | |

- 63 **failed**: 0.8 points above t2's 23.6% [21.7, 25.5], the intervals overlapping.
- 64 **held**: t4 alone among four t2 reads 23.2%, its interval clear of 20%.
- 65 **held**, at its edge: KL averaged 0.0078 over 100 to 200 and touched 0.0100 once (iteration 195, of 101), and explained variance read 0.96 to 0.97 throughout.

The kill rule's panel read 17.7% and 10.8% at 50 and 100 and didn't trigger. The re-capture's memory (a league snapshot's arrival re-captured the rollout beside the old graph and ran out of the card's memory at iteration 25) is fixed in `Env.capture`, and t4 resumed from its last checkpoint to finish. So 64 holding is the larger net's gain read head to head, which by "What follows" a second seed reads before the larger net is the base: t4-tpu-s3, queued on Kaggle.

**t4c, t4's control at the small size, on Modal.** t4 differs from t2 in two ways: its size, and its start from a copy (big-tpu-2 makes d4-500's most likely move 83.7% of the time, and its policy starts far sharper: entropy 0.95 against t2's 2.08). So t4 against t2 can't say which of the two a difference comes from. t4c is t4 exactly but at 128 × 4, started from big-tpu-2c, the copy of d4-500 at the small size, on a Modal A10 in bf16 beside t4 on the eGPU. Then size is the one change between t4 and t4c, and the copy start the one change between t4c and t2. It is the skill's test of a net's size as the plateau's cause: a sweep at matched samples and a matched start. The exploiter league (hx) is no reading of capacity: a full net would trade a gain on the exploiter for a loss elsewhere, and hx showed no gain to trade, on single snapshots at 70 iterations that wander more than the gap.

| # | Prediction (averages over 100 to 200, 4,096 games a pair, every seat at its most likely move) | Confidence |
|---|---|---|
| 66 | t4 reads above t4c alone among four d4-500, by more than the two intervals' overlap | 30% |
| 67 | t4c reads within 3 points of t2 alone among four d4-500 (t2: 23.6% and 23.2% on two seeds): the copy start costs nothing by 200 | 55% |
| 68 | t4 alone among four t4c reads above par, its interval clear of 20% | 35% |
| 69 | xd0 alone among four big-tpu-2 reads 4 or more points under xd0 alone among four d4-500, read on the same deals in the same run (2,048 games each, every seat at its most likely move): an exploiter's edge is in the exact weights it met | 65% |

Kill rule: t4c's own is t4's (non-finite loss, or KL over 0.05 for three iterations). What follows: 66 and 68 hold, size is the lever, a second seed of t4 reads it, and the exploiter league is then run at 256 × 6 with exploiters trained against the large net itself, read on averages against nets it never met and rule-v7.1. t4 and t4c read level with t2, size is not this recipe's constraint and the nights go to the search. t4 and t4c read level with each other and under t2, the copy start is the cost, and a larger net is grown from d4-500 itself instead (layers added with zeroed outputs start as d4-500 plays). Cost: at most $15.60 of Modal's monthly credit, and an hour of pair readings.

**Read.** t4c ran its 200 iterations on the A10 within the credit. Its running average at 200, and the pairs between the averages, 4,096 games each (xd0's 2,048), every seat at its most likely move:

| | Alone among four (par 20%) | Four against one (par 80%) | Mirror capped |
|---|---|---|---|
| t4c among d4-500 | 26.5% [24.6, 28.6] | 84.6% [82.9, 86.1] | 0.7% [0.3, 1.4] of 1,024 |
| t4 among t4c | 22.1% [20.4, 24.0] | 84.6% [82.9, 86.1] | |
| xd0 at 75 among d4-500 | 41.3% [38.3, 44.5] | 63.8% [60.8, 66.7] | |
| xd0 at 75 among big-tpu-2 | 39.2% [36.2, 42.4] | 63.5% [60.5, 66.4] | |

- 66 **failed**: t4 reads 2.1 points under t4c alone among four d4-500, the intervals overlapping.
- 67 **held**: t4c reads 2.9 points above its own seed's t2 (23.6%), the copy start costing nothing and, if anything, helping. It is the highest of any average against d4-500 at its most likely move.
- 68 **held**, at its edge: t4 alone among four t4c reads 22.1%, its interval's floor at 20.4%.
- 69 **failed**: xd0 reads 2.1 points lower among big-tpu-2 than among d4-500 on the same deals. The exploiter's edge carries over to a net of another size that copies d4-500's play, so it is in how d4-500 plays, not in its exact weights.

So the two rulers disagree about size. Head to head, the larger net beats both small nets by 2 to 3 points (64, 68); against d4-500, outside every league here, the small net from the copy reads best and the large one no better than t2. None of the outcomes "What follows" named is this one. What follows from it: the larger net's gain is real only where it met its rival's kind in its league, so it is read on a second seed (t4-tpu-s3) before it is the base, and t4c's average, the line's best against d4-500, is weighed for the seat against m1's bar. 69 failing says the exploiters find a weakness d4-500's copies share; a league that trains against exploiters of the learner itself, at either size, is how a net would lose it.

**t4c weighed for the seat: not a candidate.** learned-v3.1 is d4-500 weighing the end, which reads level with d4-500 at its plain most likely move (18.8% and 81.5%, above), so d4-500 stands for the seat. On the Luce reading a seat's edge is 400·log₁₀ γ, with γ = 4p / (1 − p) alone among four and p / 4(1 − p) four against one; the bar's 37% alone among four is about 148 Elo a seat. t4c's 26.5% [24.6, 28.6] is 64 [46, 82], and its 84.6% [82.9, 86.1] four against one is 55 [33, 76]: under half the bar, and even the top of each interval far short of it. It reads as m1 did (26.8%), which was not put forward either, so no gauntlet is run.

**The second seed: t4-tpu, t4's recipe on Kaggle's TPU** (`tpu.md`, "t4-tpu"). Seed 2 is t4's own seed on the other substrate, seed 3 the recipe's second seed. Each run's average at 200, 4,096 games a pair, every seat at its most likely move:

| | Alone among four (par 20%) | Four against one (par 80%) | Mirror capped, of 1,024 |
|---|---|---|---|
| t4-tpu-s2 among d4-500 | 23.5% [21.7, 25.5] | 84.0% [82.3, 85.5] | 1.0% [0.5, 1.8] |
| t4-tpu-s3 among d4-500 | 20.9% [19.2, 22.8] | 84.5% [82.8, 86.0] | 1.1% [0.6, 1.9] |
| t4-tpu-s3 among t2 | 18.0% [16.3, 19.8] | 82.5% [80.8, 84.1] | |
| t4-tpu-s3 among t4c | 21.1% [19.4, 23.0] | 81.5% [79.7, 83.1] | |

- Seed 2 on the TPU repeats t4 (24.4% and 83.6% among d4-500), 0.9 points apart: the substrate is not a difference.
- 64 does **not repeat** on seed 3: alone among four t2 it reads 18.0%, its interval wholly under par, where t4 read 23.2%. Four against one it reads 82.5%, above par.
- 68 does **not repeat** on seed 3: alone among four t4c it reads 21.1%, its interval round par, where t4 read 22.1% [20.4, 24.0].
- 63 fails again on seed 3: 20.9% among d4-500, 2.3 points under t2s3's 23.2% [21.4, 25.2], the intervals overlapping.

The larger net's two seeds read 3.5 points apart alone among four d4-500 (24.4% and 20.9%), where t2's two read 0.4 apart, and seed 3's trainer panel sat low throughout (15%, 11%, 10% and 13% at 50 to 200, t4's 18%, 11%, 15% and 15%). Health on both seeds was t4's. **The verdict: size does not become the base.** On two seeds the 256 × 6 net reads no better than the 128 × 4 nets against d4-500, and its head-to-head gain over t2 and t4c was seed 2's alone.

**lk0 and lk1, the credit, one Kaggle session.** Both from d4-500 on g0's recipe in full precision, seed 2, 60 iterations (what a T4 session's training hours hold of the longer rollouts): lk0 the control, lk1 with the same decisions an iteration taken as fewer games for longer (`--batch 4096 --horizon 256`) and `--lam 0.99`, so a placement's return runs through its turn's end and the opponents' replies to its seat's next turn. Each is read on the trainer's panel and sharply at 60.

| # | Prediction | Confidence |
|---|---|---|
| 36 | lk1 at 60, at its most likely move alone among four d4-500, reads above lk0's by more than the two intervals' overlap | 30% |
| 37 | lk1's value on fresh deals stays within 0.15 of its learner seats' mean score, and its KL under 0.01: the longer return doesn't break the update | 70% |

What follows: 36 holds, the credit is a lever and gets its proper form (every decision's return carried past its turn whatever the rollout's length, λ by turn rather than by decision), on the eGPU beside a control. 36 fails with 37 holding: 60 iterations at a third of the decisions crossing a turn is a weak dose, and the proper form is still the test, after the reward's.

**Read.** At 60, on the trainer's panel (256 games a check): lk0 20.3% [15.7, 26.0] and lk1 19.5% [15.0, 25.0] alone among four d4-500, both on par. 36 failed: no gap at the panel's resolution, and l1, the same change at five times the length on the eGPU, read level with its controls on sharp readings, so the pair's snapshots are not read further. 37 held, the value narrowly: lk1's KL stayed under 0.0081, and over its last ten iterations its value on fresh deals read 0.457 against a learner score of 0.313, a gap of 0.14, where lk0's read 0.492 against 0.492. The longer rollout's games are shorter (113 turns a game against 161) and its learner scores lower, so its value runs high as l1's did.

**rd, the league read again on averages, one Kaggle session of readings.** h0's question (does meeting the line's ancestors keep the field the control loses?) stopped at one snapshot a line, inside a run's wander. The averages of each line's last five snapshots (200 to 300) take the wander out, and three nets that neither line met take the league's own members out: s2-2-150, d4c-300 (the clock recipe on another seed) and xd1-75 (an exploiter of d4-500). Beside them the averages of g0 and g1, and d4-500 and d4's own average against the two new nets, as their baselines.

| # | Prediction | Confidence |
|---|---|---|
| 38 | h0's average reads above h0c's alone among four of at least two of the three nets neither met, clear of the two intervals' overlap | 35% |
| 39 | g0's and g1's averages each read above their own snapshot at 300 alone among four b1-100, by three points or more: the average's gain isn't d4's alone | 60% |

What follows: 38 holds, the wider league generalises and the next rung's league is a pool of every line's best nets (`--league-pool`), read on nets kept out of it. 38 fails with h0's average still above h0c's against b1-100: a league teaches its own members and no more, at this net's size, which is a reading for the larger net.


Its export and parity: b1-100 is the net-v1 weight set `b1-100`, on the branch `risk/b1-reads`. On a fixture of its own (4 games, 798 network decisions) every observation, main choice, amount and move matched the trainer's; two of the logits checked sat 1.2e-5 and 1.6e-5 from the trainer's float32 pass, past the test's 1e-5 and inside 5e-5, at which all 873 checks pass. That is float32 rounding on a net whose logits have grown, not a difference in play; the test's tolerance is to be set from a measurement on this net before a learned bot past s2-2-150 is seated.

What follows. 1 holds: the next imitation is a larger net on the exact space, and its turn time is measured to say where it plays, on the server or the player's device. 1 fails with the control repeating: size isn't the lever at this data. 4 holds: stage 3 is the next line and `search.py` its first piece, with the hours going to distilling the search's choices. 4 fails while 2 holds: the search is no better than its leaf, so the value head is fitted to real outcomes (more of the loss, every seat's score, a larger net if 1 held) and 4 read again with rollouts to the game's end. 3 gaining three points or more says part of the plateau is a constant rate's jitter, and stage 2's recipe gets a falling rate.

So M4, better than rule-v7.1 at every table in both mixtures, holds for s2-2-150. That was measured on the TypeScript export, which plays at net-v1's cost (about 119 ms a decision on one loaded core). The goal remains the brief's ("Mastery"): M4 is a rung on that ladder, not the end of it. What followed, by "Seating" above: the owner ruled the runtime acceptable, the export passed the parity test, and the seatable ratings run put it first, so it is seated as learned-v1.

### Kill rule, cost, and what follows

- **Kill rule.** None for the recording, which is data whatever it shows, and none for the training, whose reading is the answer. The line's own reading: if the overall agreement at the full recording is under 40% and the curve has bent (under two points from half to all), the raw-board observation or the net can't copy the teacher, and that is fixed before any night of PPO (features the planner reads as extra tokens, or capacity), read by the same tool at an evening's cost.
- **Cost.** An afternoon of Actions for the recording, the laptop's CPU free; an hour or two of the GPU; the pool for an hour or two in the morning; Actions the next day for the one-out and v7.1 reads.
- **1 and 2 hold.** Stage 2 starts from `imit-1`. If the curve's slope is three points a doubling or more, another Actions round doubles the data while stage 2's first seed pair trains, and the imitation is read again on it.
- **4 holds.** The amount head is extended to a count head (a masked categorical over the armies a move may carry) before stage 2, since a warm start that can't place or blitz as its teacher does starts below it; a day's work on `actions.py`, `net.py` and the TypeScript bot, then the same reads again.
- **6 fails while 1 holds.** The student agrees and loses: it has copied the wrong decisions, the ones that matter being rare. One round of the teacher asked at the student's own positions (the agreement tool's machinery, which asks a base bot a candidate's positions), added to the data, before stage 2.
- **1 fails and the curve has bent.** Cause 4, as above.
- **3 fails alone.** The search's own decision is what the net copies worst, which is expected: the warm start still carries every other decision, and the placement is what stage 2 and stage 3 exist to improve.

### The morning report

The skill's shape: every reading above with its interval; the six predictions each marked held or failed; the flagged-amount share by kind; what a replayed game of the imitation net looks like; the one change proposed for the next night with its prediction, or the diagnosis that comes first; and whether another night is worth it, in a sentence.

## Forks for the owner

Briefed in the skill's form: the question, the options with their cost and what standard practice says, the recommendation and the one piece of evidence that would change it, and what is needed.

### Ruled: start the learned bot from an imitation of rule-v7.1, or keep training from scratch?

The owner ruled for imitation first by running stage 1. The briefing stays below as the reasoning.

- **Imitation first (recommended).** Cost: a few hours of Actions' runners and a day's build, then an hour or two of the GPU, with the laptop's CPU left free. Gain: the representation question answered before another night of policy gradient; a start at the target's class rather than below the planner's; a league anchor of the target's class, which the from-scratch runs never had. Risk: the action space's buckets can't express the teacher's amounts, which the test will show and a count head fixes. Standard practice: every system that reached strong play in a game of this kind started from imitation of the strongest play available (AlphaGo's supervised start, AlphaStar's, Cicero's and Diplodocus's human-anchored policies), and `risk-bot-ai.md` found no from-scratch self-play attempt at Risk that didn't fail or plateau.
- **Continue the from-scratch diagnosis.** Cost: two nights for the seed pair, then the bias tests `self-play-league.md` names. Gain: whether sw128b's recipe can climb at all. Risk: the ruler can't read progress toward v7.1 without the harness, the league still lacks v7.1's class, and the record already shows the net outlasting v7.1 without finishing. Standard practice does not favour it.
- **The evidence that would change the recommendation:** the imitation ceiling failing for a representation reason, in which case the fix comes before either.
- **Needed from the owner:** the go-ahead, and a night of the laptop.

A ruling the record holds: "from scratch first" was the owner's ask, made without the information above, and is re-presented here once. If the owner rules for it again, the line continues from scratch with the stage-0 ruler and a seed pair, and this doc records the ruling. The goal itself is the owner's ruling, recorded in the brief with what the record says about it ("Mastery, and what stands between it and the method"), and the plan is built to it; the imitation start serves it as a floor, as it did for every system that went past people.

### Later: where the net is improved, and where it plays

Two forks that wait on stage 2's first harness read: the route for stage 3 (the net inside the native search, or a batched search on the GPU), and the runtime a learned bot is seated in (the TypeScript export fits a turn; a bot that needs the native search needs the Rust seat). Each is briefed when its evidence is in.

## What each earlier doc is now

- `gpu-engine.md`: the GPU engine's design and verification, and phase 3's measurements. Its "from scratch first" is superseded by the fork above.
- `self-play-league.md`: the record of the from-scratch line's plateau, the best-kept experiment log in the repo. Its "What comes next" is superseded: the bias diagnosis it names comes after the cheaper tests this doc runs first.
- `distilled-v7.md` and `student-v1.md`: the distillation pipeline and its findings, which stand. Its next doubling of data is not pursued as a line of its own: stage 1 asks the same question (does the raw board carry the teacher's judgement, given data) of every decision at ten times the labels, and stage 3 is where distilling a search's choices returns. student-v1 stays registered as a research bot.
- `rule-bot-v8.md`: closed; its population lesson is in stage 0's panel and stage 2's league.
- `roadmap.md`: the map across every bot line; its self-play and distillation sections point here.
- `risk-bot-ai.md`: the research survey, still the evidence for search as the core, for imitation over from-scratch self-play, and for what mastery against people needs that nothing here has yet: human games as data.
