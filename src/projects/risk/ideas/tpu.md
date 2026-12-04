# TPUs for the learned bot

An idea being tried: the probe has measured what a TPU session is worth ("The probe's result"), and the first direction, the network trained on the TPU from games played elsewhere, is built and trusted after its first session ("The network on the TPU"). The second, the whole loop on the TPU, is built: the engine, the play loop over every chip, the league's bots, the PPO trainer and the search, each held to its PyTorch counterpart, and its PPO trains t4's recipe to t4's strength ("The whole loop on the TPU", "t4-tpu"). It records a question raised while setting up training on Kaggle's free GPUs (`docs/kaggle.md`): could Kaggle's free TPUs help the learned bot toward its goal, and if so, how?

## The goal it would serve

A bot that has mastered Risk and beats any human player (`learned-bot.md`, its brief). What the bot needs from any training hardware is to learn the game's real rules and odds and to play legally. Bit-for-bit agreement between a training engine and the reference engine is one way to prove the rules are right, not a requirement in itself.

**The owner's ruling: a TPU engine need not match the reference engine move for move.** No shared random stream, no bit-identical hashes. What it must do is play legal Risk, and what it trains must be playable by people, which it is by construction: a trained net is exported and plays on the reference engine, where every move is validated, so nothing a training engine gets wrong can reach a real game as an illegal move. Float differences and a different random generator average out over games. What does not average out is a rule or an odds table that is wrong the same way every time: a net trained on it learns a slightly different game and plays the real one worse. So a TPU engine is checked for that and nothing more:

- **The rules, with the dice taken out.** Both engines are given the same position, the same move and the same dice, and must reach the same position; every move one accepts the other accepts. This is a test of rules, deterministic and cheap, not a test of the random stream.
- **The odds, as distributions.** Its dice and its blitz outcomes are sampled and compared with the reference's tables within sampling error.
- **The harness is the backstop.** A net trained there is measured on the reference engine like any other; a training engine that taught the wrong game shows as strength lost there.

## Google's TPU Research Cloud: applied, on its waitlist

Google gives accepted projects free Cloud TPU quota in their own Google Cloud project, for a time, with JAX among the supported frameworks (`sites.research.google/trc`). Participants are expected to share what the TPUs supported (open-source code, a report or a paper) and to give Google feedback; the TPUs are free and the small VM and storage that drive them are not. The programme says it is oversubscribed and takes expressions of interest for a possible later place, **one submission a person**, with no status updates. The owner's was submitted on 2026-12-03, under his own Google account, as an independent open-source project: this line's JAX engine, trainer and search, and the rollout recordings and training the plateau's next step needs. So it is not applied for again; if a place comes, Google writes to that account, and nothing is planned on it until then.

## What a TPU is, and what Kaggle offers

A TPU is Google's chip for neural-network work: very fast at large batched matrix multiplication. It is programmed through the XLA compiler, usually from JAX (PyTorch can target it through torch_xla). XLA compiles a fixed computation, so shapes are known ahead of time, and the chips compute natively in 32-bit types; 64-bit integers are emulated.

Kaggle's accelerator list includes TPU v5e-8 and v6e-8 (`TpuV5E8`, `TpuV6E8` to the CLI). Reports put TPU sessions at up to 9 hours. The TPU quota is separate from the GPU quota: 20 hours a week, refreshed with it, which `kaggle quota` shows.

**The queue, not the chip, sets a session's turnaround.** Every v5e-8 session this account has run waited 17 to 22 hours between its push and its start (big-tpu-1 22.2, big-tpu-2c 20.0, jax-play-1 20.3, jax-play-2 16.8), at every time of day, and Kaggle's forums report 11 to 24 hours and more, from demand. The batch queue shows no position, and a queued session holds the account's one TPU slot for its whole wait. So a session is pushed as long as its work allows (up to the 9 hours) with the runs meant for the same day in it, rather than as several short ones. The v6e-8 is untried here: the one public report found has a request for it queued with Kaggle's staff saying it had no v6e capacity, so its being stronger buys nothing until a session shows it can be had.

## What the code looks like today

- The GPU engine (`gpu/`) is PyTorch, batched over thousands of games, and each step is captured as one CUDA graph. Capture already demands fixed shapes and no round trips to the CPU, which is also what XLA demands, so the engine is written in the style a TPU port would need.
- The engine uses 64-bit integers in many places (its random stream among them), kept so its games match the reference engine's move for move.
- The network is a small transformer (128 wide, 4 layers); PPO trains it on the GPU engine's games, with GD's ported personas in the league.

## Directions to explore

These are not exclusive, and others may turn up.

1. **The whole loop on the TPU.** Port the engine, the bots the league seats, the network and the trainer to JAX. Rules correctness could be checked against the reference engine by giving both engines the same dice and comparing positions, rather than by matching the random stream, which would free the TPU engine to use a 32-bit generator. Open: how much of the engine ports cleanly, how fast it runs there, and what checking it would take.
2. **The network on the TPU, the games elsewhere.** Games are played where they are cheap (GitHub Actions' CPUs, the native Rust engine, the GPU) and the network trains on the TPU from them. This fits loops that train a network on recorded choices: imitation, or expert iteration (a search guided by the current network plays the games, the network learns the search's choices, and the stronger network guides the next round's search, as in AlphaZero). Open: where the search's network calls run while the games are played, how data moves between the two sides, and whether the network is large enough for the TPU's speed to matter.
3. **Something else** a closer look turns up, such as running PyTorch through torch_xla before any port.

## The probe

A first ratio comes from one Kaggle session running `gpu/riskgpu/tpu/bench.py`, a JAX script that needs nothing but JAX, so it runs in Kaggle's TPU image as shipped. It measures two workloads, each on one chip and on every chip of the session, and prints one JSON document:

- **The network**: the learned bot's transformer re-expressed in JAX (its 49 tokens, the border bias, the same heads) at 128×4, 256×6, 384×8 and 512×12, with random weights and inputs of the real shapes. Its training step (a cross-entropy and value loss with an Adam update) and its inference (the forward pass and a masked choice, as a search spends its time) are each timed at several batches per chip, in bfloat16 and in full-precision float32.
- **An engine-shaped kernel**: not the engine, a proxy of one batched step (random draws, a legality mask from the borders, a blitz read from tables the size of the real ones by gather, the results written back by scatter), 64 steps in one scan, at 16,384 and 65,536 games a chip. Its variants price 64-bit work: the reference stream's generator in native 32-bit arithmetic, the same generator in emulated 64-bit integers as the GPU engine writes it, and that with the tables and draws in float64 as an exact port would keep them.

Its numbers are rates on a dedicated device, meant as ratios against the same script run elsewhere (a T4 under JAX's CUDA build, or a CPU), never against the PyTorch trainer's own rates. Compile time is reported apart from the steady-state rate, and each measurement says how many iterations it timed.

`gpu/riskgpu/tpu/launch.py` pushes it, run from `src/projects/risk/gpu/`: `push <name>` (with `--dry-run` to stage it and check the quota without pushing, `--accelerator` to choose the TPU, or a T4 for the GPU side of the ratio, and the probe's own arguments after `--`), then `status <name>` and `fetch <name>`, which brings the document into `runs/tpu/<name>/` and prints the rates. It prints the TPU quota before pushing and refuses a session longer than the hours left or than Kaggle's session limit. A session that finds no TPU fails at once instead of measuring the CPU, and `fetch` says that Kaggle ran it without its device.

**Kaggle has so far given this account no TPU through the API.** Every TPU push (script or notebook, TpuV5E8 or TpuV6E8, internet on or off, the image left unpinned as Kaggle's maintainers advise in Kaggle/kaggle-cli#1197, a notebook carrying the editor's own accelerator metadata) and an interactive session requested on the TPU machine shape started at once, without queueing, on a 4-core CPU machine in Kaggle's standard image (Python 3.13, no libtpu), and drew nothing from the TPU quota, which still reports the TPU as never used. A GPU push of the same check queues for a real T4, as the training sessions do. So the push is accepted and the accelerator silently dropped on Kaggle's side. What remains untried is the notebook editor itself: running a notebook once on TPU v5e-8 from Kaggle's web page, which the issue's reporter found does get a TPU, and then pushing again, in case the account needs a first TPU session from the editor. Until a push gets a TPU, the probe isn't worth another session.

## The probe's result: a TPU session is about 24 T4 sessions of network work

probe-3 ran on a real TPU once the account's identity was verified, after a day in Kaggle's queue: a TPU v5 lite, 8 chips of 16 GB, 224 host cores, 40 minutes of the quota. probe-t4 is the same script on a Kaggle T4 session (2 T4s), cut to the 128x4 net by the week's last GPU minutes. Rates are samples a second in bf16 at the best batch measured.

| Workload | One TPU chip | Eight chips | One T4 | Two T4s |
|---|---|---|---|---|
| 128x4 training | 37,300 | 297,300 | 6,860 | 12,500 |
| 128x4 inference | 114,900 | 919,100 | 21,300 | 37,500 |
| 256x6 training | 16,500 | 132,400 | not measured | |
| 256x6 inference | 52,600 | 420,500 | not measured | |
| 512x12 training | 4,900 | about 39,000 | not measured | |
| Engine-shaped step, game-steps | 403,000 | about 3.2 million | not measured | |

- **Chip for chip the TPU is 5.4 times a T4** on the current net, training and inference alike, and it scales across its eight chips without loss, where the T4 pair loses about 10%. **Session for session it is about 24 times.** The week's 20 TPU hours hold about 16 times the network work of the week's 30 GPU hours.
- **bf16 is what the TPU is fast at**: full precision trains the 128x4 net at 60% of the bf16 rate and the 512x12 net at 30%. A T4 gains nothing from bf16.
- **Memory bounds the batch** at 16 GB a chip: 16,384 a chip trains only the 128x4 net, and the larger nets stop at 1,024 to 4,096.
- **The engine-shaped kernel runs** at 403,000 game-steps a second a chip in 32-bit and 64-bit integers alike, and a quarter of that with 64-bit floats, so the engine's arithmetic is not what a port would lose on. No T4 figure exists for it yet, and a kernel is not the engine.
- **What it means for the plan.** Network work is where the TPU's advantage is measured, and the learned bot's next stage is network work on recorded choices: distilling a recorded search (`learned-bot.md`, stage 3) and imitation. That is direction 2 above, the network on the TPU and the games elsewhere, and it needs the net and the supervised trainer in JAX, not the engine. The larger nets the capacity gate asks for (256x6 and up) train on the TPU at rates a T4 can't reach. The recording itself is search rollouts, which are network inference fed by engine steps: it moves to the TPU only with the engine (direction 1), and that port is weighed after the first distillation shows what a recording is worth.

## The network on the TPU: built, its first session a check against a known answer

`gpu/riskgpu/tpu/` holds the network in JAX (`net.py`), checkpoint conversion both ways (`convert.py`), and a supervised trainer for what `imitate.py` and `distil.py` train (`train.py`), on every chip of the session in bf16. On b1-100's weights the JAX net's outputs sit within 8e-6 of PyTorch's with the same choice everywhere, and a checkpoint converted there and back is bit-identical, so a net trained on the TPU loads into every existing tool, the TypeScript export included.

The observation and the rules stay in one place. A **prepare** step runs the PyTorch rebuild on the session's host cores, over the compact states the trainers already keep, and writes plain arrays the JAX trainer streams; nothing of the engine is ported. `launch.py train <name> --task imitate|distil --source <folder>` pushes a session that prepares, trains and writes a PyTorch checkpoint, resumable across sessions; `--data-dataset` reads the source from a Kaggle dataset already uploaded.

A distillation's source is a recording: a search's (`selfplay/record.py`), or a net's own play with no search (`selfplay/own.py`: every decision of every kind and every seat, the positions from its sampled play, the target its most likely move), so a net is copied into a larger one. Its net is `--init`'s or a fresh one of the trainer's `--width` and `--layers`, from random weights; `--clock` prepares the set with the clock, counted down to the recording's cap, and the net reads it, as a clock net is fed in training and on the panel.

**Kaggle runs one batch TPU session at a time for an account**: a push while another is queued or running is refused ("Maximum batch TPU session count of 1 reached"), even a new version of the queued kernel, and the launcher fails on it. The CLI can't cancel a queued run; its Kaggle page can. Sessions are pushed one after another, each a day in the queue, so work meant for the same day goes into one session: `launch.py train <name> <name> …` trains several nets in turn on one prepared set, each in its own process and its own `runs/tpu/<name>/` with its own arguments (`--run-args`), checkpoints, read and log, and each fetched by its own name. A net is given its share (`--run-share`) of the hours left when it starts, after every net still to go has kept its finish time, so a net that ends early leaves its time to the next and the last always has its share; one that fails doesn't stop the ones after it. The cheap nets go first, so they are safe if the largest runs long.

What the TPU buys here is imitation and larger nets: 100 million samples of a 256x6 net is under half an hour by the probe's rates, against about nine hours on a T4. A distillation of the current net is minutes on either, since its recording, which needs a GPU, is the cost.

**big-tpu-1, the first session**: the 256x6 imitation of native-v2 in the bucket space, on big-256x6's recipe, whose answer is known (68.2% of held-out decisions copied, on Modal's A10). No real TPU session has run this path, so the first prediction is about the path.

| # | Prediction | Confidence |
|---|---|---|
| 1 | The session prepares, trains and returns a checkpoint the PyTorch tools load, without a fix | 40% |
| 2 | Once it runs: held-out agreement within one point of big-256x6's 68.2% | 75% |
| 3 | It trains at 60,000 samples a second or more over the eight chips | 60% |

What follows: 2 holds, the path is trusted, and the hours go to what a T4 can't train: 384x8 and 512x12 on the exact space, read by the same held-out agreement, as the base the next stage starts from. 2 fails with the session clean: the two trainers differ somewhere the tests didn't reach, found before anything else trains there.

**big-tpu-1 read: all three held, and the path is trusted.** One session, never restarted, after about a day in Kaggle's queue. 1 held: it prepared the 15.5 million decisions in 518 s on the host's CPUs (33,800 a second), trained, and returned a checkpoint the PyTorch loader reads. 2 held: 68.1% [67.9, 68.3] of 3.1 million held-out decisions copied, big-256x6's 68.2%. 3 held: 100 million samples in 913 s, 109,500 a second over the eight chips, against the 132,400 the probe measured for the network alone, so the loader costs about a sixth. A 256x6 imitation is a quarter of an hour of a TPU session where it was nine hours of a T4. The queue is the cost: a session waits about a day, so what trains there is planned a day ahead and can't sit inside a loop that needs its answer the same night.

## The engine on the TPU: the plan

Direction 1, started so that the TPU can play games and not only train on recorded ones: the search's rollouts, a raw net's own play, and in the end PPO. The JAX engine is built **beside** the PyTorch one, never in its place: the eGPU, Kaggle's T4s and the borrowed machines keep the PyTorch engine, and checkpoints already move both ways (`convert.py`), so a net trained on either side plays on the other.

**Where it lives.** `gpu/riskgpu/jaxengine/`, reading the same board data (`data/board.json`) and blitz tables as the PyTorch engine; nothing in the PyTorch engine, its search or its runner changes.

**The design.**

- **The state** is the PyTorch engine's structure of arrays field for field, in 32-bit integers and booleans, so any state converts to the PyTorch `State` and to the canonical hash.
- **The random stream is the reference's own.** The ruling frees the TPU engine from it, but it costs nothing to keep: mulberry32 is 32-bit arithmetic, `Math.imul` is exactly a 32-bit multiplication's wraparound, and `Math.floor(r * n)` for a draw r = t / 2^32 is ⌊t·n / 2^32⌋, computed exactly in 32-bit integers by halves. The probe priced a 32-bit generator at the same rate as no generator at all. So the rules check can be the strongest one there is, lockstep on the reference engine's own games, rather than only the minimum the ruling asks for.
- **The blitz is the table's, compared in integers.** A blitz compares its float64 draw with float64 running totals. Each comparison, as a function of the 32-bit t behind the draw, is true for a prefix of t (the totals' own, and the defender's against the draw less the capture chance, rounded as float64 rounds it), so at load the table becomes 32-bit thresholds on t, found by binary search on the host in float64, and the step compares integers: exact, inside the table, to the last bit. The first outcome reached is found by binary search over the thresholds' running maximum (about nine gathers a side, not one per outcome). A fight past the table is the training engine's scaled approximation (`scaled_oversize`), flagged.
- **The step** is the PyTorch step's shape: one move per game, every phase's rule under a mask, the forced chain as three masked passes, the options computed inside it, no host round trip, `jit`-compiled over a fixed batch. Fortify's reach is six squarings of the own-borders matrix, as on the GPU. Legality is a mask (`legal_move`), never an exception, so nothing syncs to the host; the tests read it.
- **The setup** deals fresh games on the device from a seed's state, the same draws in the same order as `newGame`, its loops run to their bound and masked.

**The checks, as the ruling asks and one stronger.**

- **Lockstep** (the strongest): every committed fixture game (reference games of every seating) replayed on the JAX engine, its options' hash before each move and its state's hash after it equal to the record's, as `lockstep.py` holds the PyTorch engine.
- **The rules with the dice taken out**: the legality mask equal to the PyTorch engine's `validate` on fuzzed moves (legal and illegal) from positions of random-bot games, and the same position, move and stream reaching the same position.
- **The odds as distributions**: dice and blitz outcomes sampled on the JAX engine and compared with their exact probabilities (the dice enumerated, the blitz read from the table) by a chi-square test.
- **The harness is the backstop**, as always: a net trained there is measured on the reference engine.

**The play loop.** A batch of games playing a net's raw moves (sampled, or its most likely move), the observation (`obs.py`), the legal choices and the decoding of a choice into a move (`actions.py`'s bucket space, the space every net so far plays) ported to JAX, and the network the JAX one already in `tpu/net.py`. Checked against PyTorch on the same states: the same observation, the same legal choices and moves, the same most likely choice. It plays the panel's net-against-net readings (one-in and one-out against an anchor, five argmax copies for the stall) on fixed deals; GD's personas, the panel's floor, are not ported yet. Every net runs over every row in this first version, so a reading with two nets pays twice; serving each net only its own rows, as the PyTorch environment does, comes later.

**What is measured.** Game-steps (decisions) a second, the engine alone (a uniformly random legal choice) and with the 128x4 net, at several batches: on the CPU here, and on a Kaggle TPU v5e-8 session when the quota allows. A rate is a count of work on one machine, read as a ratio to the probe's engine-shaped kernel (403,000 game-steps a second a chip), not compared with a time taken elsewhere.

| # | Prediction | Confidence |
|---|---|---|
| 1 | Lockstep exact on every committed fixture game, after the obvious fixes | 85% |
| 2 | The engine alone on a TPU chip runs within a factor of 3 of the probe's kernel (130,000 game-steps a second or more) | 50% |
| 3 | With the 128x4 net, a chip plays 40,000 decisions a second or more (the net's inference at 115,000 a second bounds it) | 50% |

**Later**, each its own step: the search in fixed shapes (its rollouts are this loop); GD's four personas, the league's and the panel's fixed opponents (a port of their graphable form, the largest piece); the PPO trainer on the JAX loop; and the batch spread over a session's eight chips. All four are built ("The whole loop on the TPU"); the exact action space's candidates (for an exact net) and the graph inputs are not.

## The engine on the TPU: built, exact, and timed on one chip

`gpu/riskgpu/jaxengine/`: `state.py` (the state and the setup), `rng.py` (the stream), `blitz.py` (the table in integers), `engine.py` (options, legality, the step), `lockstep.py`, and for play `obs.py`, `actions.py` and `play.py`. Tests: `tests/test_jax_engine.py` and `tests/test_jax_play.py`, on CPU JAX.

**The rules hold, to the bit.** Prediction 1 held without a fix: lockstep is exact on all 23 committed reference games (9,826 decisions: greedy, GD, the rule bots, random, 3 to 6 players, capped games), every options hash and every state hash, every recorded move legal by `legal_move`, every result equal. Beside it:

- **The setup** deals 64 seeds over every table size to the PyTorch engine's states.
- **The rules with the dice taken out**: 24 random-legal games (3 to 6 players, every move kind) played 400 decisions on both engines from the same positions and streams, the options and the state equal after every move; and at every one of those decisions a fuzzed move (a field nudged, another kind, noise), 9,600 in all, refused or accepted by `legal_move` exactly as the PyTorch engine's `validate` does.
- **The blitz's thresholds** give the float64 tables' outcome on every draw tried: 200,000 random fights and draws over the 256 table, and in the suite 60,000 draws placed on and one past a capture, attacker or defender threshold.
- **The odds as distributions**: battles at five dice pairings, 20,000 each, against their enumerated chances, and blitzes at six fights up to 31 against 31, 40,000 each, against the table's chances, all within sampling error (chi-square, p > 0.001).
- **The play loop sees and moves as PyTorch does**: over 24 random-legal games for 160 decisions, the turn so far, the observation (the clock included), the legal choices and the move each choice decodes to are equal, and a network's most likely main choice and amount agree on every decision whose top two are apart (over 3,000).

**It plays the same game end to end.** A pair reading on the CPU, d4-500 sampling against b1-100 on the panel's first 160 deals: 49.4% [38.5, 60.3] one-in over 77 decisive games and 96.0% [88.9, 98.6] one-out over 75, where the PyTorch panel read 44.7% and 98.1% on 4,096. Both are within sampling error, and a reading that mixed up its seats, deals or clock would be far outside them.

**On the CPU** (this laptop, its CPU saturated by other work throughout, so the numbers are context, not a speed claim): the engine alone, uniformly random legal moves at 5 players, about 25,000 decisions a second at batches of 1,024 and 4,096; with the 128x4 net in every seat, about 1,500 a second in bfloat16 and 1,600 to 1,700 in float32, so on a CPU the net is nineteen twentieths of a decision's cost. A first run of a batch compiles in 10 to 25 seconds.

**Colab's free TPU is a daily allowance, not a free-for-all** (`docs/colab.md`, which has the evidence). Asked for through Google's Colab CLI in WSL under the owner's account, the chip draws on a free allowance of at most 6 compute units, about 1 hour 50 minutes of the chip at its 3.26 units an hour, shared with any T4 and refilled on a 24-hour clock, not always in full; when it runs out Colab takes the runtime back and refuses accelerators until a refill, at a time Colab reports. Both long refusal spells, the night of 40 asks and the night of 36, came right after our own use had spent that window; with allowance left, the chip has also been refused from noon into the evening US Pacific, once for six hours unbroken with nothing used: a usage limit, by Colab's own page, that Colab doesn't report, most likely a minimum allowance the chip needs. A person asking through the page at the same moments was refused alike. A refusal is HTTP 503 with `outcome` 2 in its body either way, so the state is read, not guessed: `riskgpu/colab/probe.py status --quota`. Colab suits a rehearsal or a one-chip reading planned as one block a day, never a night's run.

**On one TPU chip: both predictions held.** Read on Colab's free TPU runtime (one TPU v5 lite chip, JAX 0.11.2), apart from Kaggle's eight-chip session, which still runs once its queue clears. A rate is decisions applied a second at 5 players, each batch timed over 192 ticks (96 with the net) after a first run that compiles it.

| Workload | Batch | Decisions a second | First run (compile) |
|---|---|---|---|
| The engine alone, random legal moves | 4,096 | 490,000 | 23 s |
| | 16,384 | 454,000 | 40 s |
| | 65,536 | 413,000 | 96 s |
| The 128x4 net (b1-100) in every seat, bf16 | 1,024 | 75,600 | 16 s |
| | 4,096 | 70,100 | 26 s |
| | 16,384 | 67,000 | 55 s |

- **Prediction 2 held**, far past its bar: the engine alone runs at 490,000 decisions a second a chip, more than the probe's engine-shaped kernel (403,000). The rules cost a TPU less than the proxy guessed.
- **Prediction 3 held**: 75,600 decisions a second a chip with the net. The net is about six sevenths of a decision's cost, so the net's own speed, not the engine, bounds play on a TPU, as it does on a GPU.
- **A chip is full at a batch of 1,024 to 4,096.** Larger batches run a little slower, not faster, so more games at once come from more chips (the batch spread over a session's eight), not a bigger batch on one.
- **The readings match the PyTorch panel's on the same 4,096 deals.** d4-500 sampling against b1-100: 43.9% [41.7, 46.1] one-in and 97.5% [96.7, 98.2] one-out, where PyTorch read 44.7% [42.5, 46.9] and 98.1% [97.3, 98.6]. Five argmax copies of d4-500: 7.8% [7.0, 8.6] capped, 439 turns a game, where PyTorch read 7.2% [6.5, 8.0] and 441. Each differs by about one standard error. The pair reading took about ten minutes on the chip, two nets over every row, and the mirror reading about ten.

As context only (another machine and another engine, not evidence for a decision): the eGPU's captured PyTorch step played 127,000 decisions a second with the 128x4 net against greedy (`gpu-engine.md`, "Phase 3 so far"). On those figures one chip is of the same order as the eGPU, and a v5e-8 session has eight.

**The Kaggle session**, `launch.py play`, uploads the blitz table and the checkpoints its commands name and runs `play.py` commands in turn, fetched back as `play-<i>.json`. Its readings run on one chip until the batch is spread over the eight:

    python -m riskgpu.tpu.launch play jax-play-1 --session-hours 2 --play "bench --batch 4096 16384 65536 --ticks 64" --play "bench --ckpt runs/selfplay/b1/snap-100.pt --batch 1024 4096 16384 --ticks 32" --play "pair --ckpt runs/selfplay/d4/snap-500.pt --anchor runs/selfplay/b1/snap-100.pt --games 4096" --play "mirror --ckpt runs/selfplay/d4/snap-500.pt --games 4096"

## The whole loop on the TPU

The rest of direction 1, built beside the PyTorch code as the engine was, and run the way the owner set: **Colab's free TPU (one v5e chip) for short checks, Kaggle's v5e-8 for long readings and training.** A Colab check is planned inside the day's free allowance and asked for when `riskgpu/colab/probe.py` says it is worth asking (`docs/colab.md`).

**The play loop over every chip** (`jaxengine/loop.py`). The games' batch is split over the session's chips with the weights on each; one compiled step advances every chip's games, and nothing crosses between chips. Every row carries its own random key, so a game is the same whichever chip plays it: eight devices play bit for bit the games one does (a test, on eight simulated devices). Each controller is served only the rows whose seat it holds, up to a cap a share of the batch, the oldest waiting first, as the PyTorch environment serves them; a row past the cap waits a tick, counted. A pair reading's nets need about half the rows each, so at a cap of 0.6 a reading pays 1.2 network passes a row where it paid 2. The loop records what a trainer needs a step (the PyTorch buffer's fields), and rebuilds the legal choices and the net's inputs from a kept state rather than storing them. On one Colab chip: the engine alone 488,000 decisions a second, the 128x4 net in every seat 75,800, the pair seating 64,400 against 38,500 with every net on every row; d4-500 sampling against b1-100 read 44.4% [40.0, 48.8] one-in and 96.9% [94.9, 98.1] one-out over 1,024 games, the PyTorch panel's 44.7% and 98.1%.

**The league's bots** (`jaxengine/bots/`): greedy and GD's four personas, ported from their PyTorch graphable forms. In float64 they are those ports exactly: every bot asked at 59,580 positions, and 48 whole games played in lockstep on both engines (27,142 decisions), with no difference. Exactness needs XLA kept from fusing a multiply and an add into one rounding, which the suite's configuration does; on a TPU, which emulates float64, a near-tie may break the other way. A TPU emulating float64 runs them slowly (one chip at 4,096 rows: greedy 82,000 decisions a second, three personas 8,400 each, Stacker 1,830), so the league plays them in **float32**, which the ruling allows: it differs from float64 on 0.01% to 0.07% of decisions, every one a tie or a near-tie between two scores (`bots/check.py precision`).

**The PPO trainer** (`tpu/ppo.py`, `targets.py`, `update.py`): `selfplay/ppo.py` on the loop, for the recipe in use (the carry, the outcome store, a cut game unfinished, the sooner win, the league by share). Held to the PyTorch trainer where it can be exactly: the targets, the carry and the outcome store equal PyTorch's on six real rollouts with cut games, carried decisions and ends mid-rollout; with the same weights and minibatch every loss term and every weight after the Adam step agree in float32; and one update on eight devices is the update on one, the gradient clip included, since each chip's share of the loss is divided by the whole minibatch's counts. Its snapshots and `latest.pt` are PyTorch checkpoints, and its log has the PyTorch trainer's keys with the same meanings, plus each controller's share of the decisions and its waits, so a run's caps can be cut to what it needs. It differs from PyTorch where the substrate makes it: its random stream; the personas in float32; minibatches drawn from each chip's own samples; a game that ends is replaced at the rollout's end, its row idle until then; the outcome store split over the chips. The evaluators and the ladder are not ported; its panel is the argmax pair against d4-500 and the argmax mirror, as the PyTorch log keys them. `launch.py ppo <name> -- <trainer arguments>` pushes a session; pushing the same name again resumes it.

**The search and its recorder** (`jaxengine/search.py`, `record.py`): the PyTorch searcher's candidates, copies, streams, hidden cards and adaptive budget, in fixed shapes. A game whose searching seat decides sends its copies to a pool of slots on its own chip while the other games play on, so a game's play depends only on its own seed and searches, whatever the pool's size. The pieces that are integer arithmetic (the copies' streams, the hidden cards' deal, the paired gaps) equal PyTorch's bit for bit; a copy played by argmax is PyTorch's copy step for step; no copy's play depends on the cards its seat can't see or the real game's future dice; a JAX recording loads in `distil.py` and `prepare.py` as a PyTorch one does. On one Colab chip the search on b1-100 (K 3, R 6, its own value at the leaf) alone among four raw b1-100 at argmax read **37.8% [32.0, 43.9]** of 256 games, overruling 29.5% of its choices, where PyTorch read 40.8% [37.8, 43.9] of 1,024 and overruled 30%. The pool was 13% busy: a one-in reading searches one seat in five, and a fixed-shape step pays for every slot, so a reading's `--pool` is sized to its mixture. A play session runs the search's readings and recordings beside `play.py`'s (`search ...`, `record ...`).

**On all eight chips of a Kaggle session (jax-play-2): each chip plays as Colab's lone chip does.** Rates at 5 players, each batch timed over 192 ticks (96 with a net) after a first run that compiles it, the batch split evenly over the chips:

| Workload | A chip's batch | The session, decisions a second | A chip | Colab's one chip |
|---|---|---|---|---|
| The engine alone | 4,096 | 3,661,000 | 458,000 | 490,000 |
| | 16,384 | 3,552,000 | 444,000 | 454,000 |
| The 128x4 net in every seat, bf16 | 1,024 | 556,000 | 69,500 | 75,600 |
| | 4,096 | 545,000 | 68,100 | 70,100 |
| | 16,384 | 532,000 | 66,500 | 67,000 |
| The pair seating, each net on its own rows (cap 0.6) | 1,024 | 458,000 | 57,200 | |
| | 4,096 | 496,000 | 62,000 | 64,400 |
| The pair seating, every net on every row | 1,024 | 321,000 | 40,100 | |
| | 4,096 | 300,000 | 37,500 | 38,500 |

- **The loop scales across the chips.** Nothing crosses between chips, and a chip of eight plays at 92% to 99% of Colab's lone chip at the same batch (another machine, so context rather than a measured ratio). The session plays 3.6 million engine decisions a second, and over half a million with the net in every seat.
- **The pair seating's cap pays 1.65 times** over every net on every row, as on one chip.
- **The pair reading over 16,384 games** (d4-500 sampling against b1-100) read 43.0% [42.0, 44.1] one-in over 7,842 decisive games and 97.6% [97.3, 98.0] one-out over 7,628, inside the PyTorch panel's 44.7% [42.5, 46.9] and 98.1% [97.3, 98.6]. It took 6.9 minutes, compiling included; four times Colab's games in two thirds of its time. A reading's wall time is set by its longest games: it ran 5,696 ticks, and 37% of the rows' ticks played a decision, the rest idle beside games already over.
- **One chip used alone in that session was slow, and why is open.** The same commands with `--chips 1` read 102,000 decisions a second for the engine alone at 4,096 (a fifth of a chip's rate beside its seven neighbours) and 5,900 with the net at 1,024 (a twelfth). The same split on the CPU over eight simulated devices plays one device at its full rate, so `--chips` picks its device rightly and the slowness is the TPU session's. It touches no run here: the trainer and the readings use every chip. A one-chip reading in a Kaggle session is not trusted until it is explained.

### The first run: t1's recipe on the TPU

The question is the substrate's, not the recipe's: does the JAX trainer on a v5e-8 train as the PyTorch trainer on the eGPU does? So the first run is **t1-tpu**, t1's recipe exactly (`learned-bot.md`, "The seated net won't finish a won game": from d4-500 with the clock folded in at 500, `--cap-score truncate`, `--time-discount 0.9`, the outcome targets, m1's league, seed 2, 200 iterations), its one change the substrate with the differences listed above, read against t1, which the eGPU trains to 200 the same night. t1 rather than t0, since t0 follows t1 on the eGPU and stops at about 115.

| # | Prediction | Confidence |
|---|---|---|
| 1 | t1-tpu trains to 200 iterations in one Kaggle session without a fix, and its snapshots load into the PyTorch panel | 55% |
| 2 | Its health reads as t1's: over iterations 25 to 200, the mean KL, explained variance, game length (`turns`) and cap rate each within 15% of t1's over the same iterations | 65% |
| 3 | Its panel's headline (argmax d4-500 one-in, 512 games) at 100 and 200 within the overlap of t1's intervals at the same iterations | 70% |
| 4 | By the trainer's own counts on the session's dedicated chips, rollouts at 200,000 decisions a second or more and the update at 300,000 samples a second or more (the probe's 128x4 training rate over eight chips) | 50% |

**Kill rule**: a non-finite loss, KL over 0.05 for three iterations running, or the headline at 50 below t1's interval by more than its width: the run stops and is diagnosed before another session.

What follows. 1 to 3 hold: the TPU is a trusted substrate for PPO, and the learned bot's next runs (t1's second seed, the league's arms) train in Kaggle's TPU sessions, a day's queue ahead. 2 or 3 fails with 1 holding: the trainers differ somewhere the parity tests didn't reach, and each listed difference is tested by a short run that removes it, the float32 personas first. 4 failing alone changes nothing but the plan's arithmetic.

**The first session was killed before its first rollout ended: 1 failed.** It waited 15 hours in the queue, loaded d4-500 44 seconds in, and 480 seconds later the trainer was killed by signal 9 (exit −9), inside its 30 warm-up rollouts (`--deal-spread`) and before any of them reported. A kill with no Python error is the kernel's or the container's, most often for host memory; a TPU out of its own memory raises an error instead. The trainer's memory doesn't grow with the batch on the CPU: over eight simulated devices with t1-tpu's arguments it peaks at 5.4 GiB at a batch of 512 and 5.7 GiB at 2,048, against the session's 378 GB, so the cause is in the TPU session and not in the arrays' size. No TPU had run the trainer before: its tests ran on the CPU, Kaggle's sessions before it played nets only, and the league's bots had run on Colab's one chip, never beside the nets on eight. The session now records what it lacked (the container's memory limit, each GiB the trainer's memory climbs, the last sample and the kernel's log on a failure, and JAX's compiles), the trainer prints each warm-up rollout, and t1-tpu is pushed again, unchanged, at that commit. The first session's files are in `runs/tpu/t1-tpu-killed-1`.

**The second session was killed compiling its rollout, by the host's memory.** Its recorders named the cause. The trainer staged its tables and compiled the game's small steps in its first seconds, then began compiling the rollout itself (`jit(_run)`, every chip's games advanced a tick at a time under `lax.scan`, with the league's nets and bots as its controllers). That compile never finished: from 20 seconds in, the trainer's resident memory climbed at an even 1.1 GB a second, from 7.6 GB to 373 GB, the whole host, and at 460 seconds the container killed it. The first session died at the same point, 480 seconds in. So the rollout's compile is what fails, in the TPU's compiler and not in the arrays: the same program compiles over eight simulated chips on the CPU within 6 GB. The files are in `runs/tpu/t1-tpu-killed-2`.

**The compile fails on Kaggle's libtpu, the TPU's compiler, not on the controllers, the eight chips or JAX.** Kaggle's TPU image pins libtpu at 0.0.17 for its PyTorch, under whatever JAX it carries (its Dockerfile in Kaggle/docker-python says so, and `runs/tpu/probe-3` recorded JAX 0.11.0 with libtpu 0.0.17 there); Colab's TPU runtime has JAX 0.11.2 with the libtpu it is built for, 0.0.50. `compile_probe.py` compiled the rollout of t1's recipe at 2,048 games a chip with each set of controllers in turn, on a v5e chip in each place:

| Controllers | Program (characters) | Colab, libtpu 0.0.50 | Kaggle, libtpu 0.0.17 |
|---|---|---|---|
| the learner | 0.89M | 24 s, 3.1 GB | 53 s, 21.4 GB |
| with the six snapshot slots | 2.13M | 37 s, 3.8 GB | past 64 GB at 58 s, stopped |
| with greedy and GD's four personas | 5.50M | 96 s, 7.4 GB | past 64 GB at 130 s, stopped |
| all of them, the trainer's league | 6.74M | 113 s, 8.2 GB | past 64 GB at 146 s, stopped |
| all of them, on eight chips | 6.81M | (one chip only) | past 64 GB at 146 s, stopped |

Swapping the versions on one Colab chip, in one session, names libtpu: the blowup follows libtpu 0.0.17 under either JAX, and neither JAX blows up with a later libtpu. Each compile was stopped at 30 GB of the host's 47.

| JAX | libtpu | The learner | With the six snapshot slots | The league |
|---|---|---|---|---|
| 0.11.2 | 0.0.50 | 24 s, 3.1 GB | 36 s, 3.7 GB | 113 s, 8.2 GB |
| 0.11.2 | 0.0.17 | 49 s, 15.1 GB (held to 4 CPUs) | past 30 GB at 61 s, stopped | |
| 0.11.0 | 0.0.17 (Kaggle's pair) | 59 s, 15.3 GB | past 30 GB at 61 s, stopped | |
| 0.11.0 | 0.0.44.1 (the one it is built for) | | 42 s, 7.9 GB | 129 s, 12.2 GB |

Under 0.0.17 the compile runs level near 3 GB for most of a minute and then climbs by gigabytes a second, the shape of Kaggle's climb. The host's CPUs don't cause it: the compiler's threads follow them (about 270 on Colab's 24 CPUs, 150 held to 4), but held to 4 CPUs the snapshots' compile peaked at 3.2 GB under 0.0.50 and still passed 30 GB, at 46 s, under 0.0.17. So a Kaggle session installs JAX 0.11.2 with libtpu 0.0.48.1 wherever the image has another pair (`session.py`): JAX 0.11.2's TPU extra requires libtpu 0.0.48, so pip can't resolve it beside Colab's 0.0.50. The image's own PyTorch on the TPU is lost to that, which nothing here uses. `compile-probe-2` repeated the snapshots, the league and the league on eight chips on Kaggle, on that pair, and all three compiled: the snapshots in 20 s at a host peak of 10.5 GB, the league in 66 s and 71 s at 16.4 and 16.3 GB, where 0.0.17 passed 30 GB. The compile's blow-up is the old libtpu's, and the eight chips compile what one does.

### t4-tpu: the larger net's recipe on the TPU

t4's recipe (`learned-bot.md`, "The larger net on the eGPU: t4"), two runs in one session of 8 hours (`launch.py ppo t4-tpu-s2 t4-tpu-s3`, an equal share each): seed 2, t4's own, read against t4 as the JAX trainer's parity on a TPU, and seed 3, t4's second seed. The batch of 16,384 is 2,048 a chip, minibatch 4,096 and chunk 128 a chip, with `--bot-dtype float32`; the trainer refuses only the PyTorch evaluators' arguments (`--eval-games`, `--eval`, `--ladder-games`).

**Rehearsed on Colab's one chip, two checks left open.** The real `session.py`, staged by `launch.py ppo` with Kaggle's calls stubbed, trained two runs in turn at one Kaggle chip's share (6 iterations each, a snapshot joining every iteration, panels of 64): whole iterations compiled and ran (a rollout 16.6 s, about 7,900 steps a second a chip; an update 9 to 10 s), four league joins ran in each run at about 120 s of recompile and about 1 GB of host memory each, kept until the run ends, and the panel ran. Host memory peaked at 17.7 GB, against Kaggle's 378 GB; one chip played the rollout at eight times its share without a device error. Unshown on a TPU: a resume (it held over eight simulated CPU devices), the trainer on libtpu 0.0.48.1, and the update at t4's full minibatch of 32,768, since the free allowance ran out after 80 minutes of the chip, and Colab took it back and refused it until a refill (`docs/colab.md`). At a minibatch of 4,096 the update moved the policy more than t4's (KL 0.097, 0.048 and 0.044 over the first three iterations, against t4's 0.024, 0.020 and 0.015), and KL fell as the minibatch grew in CPU runs (0.18 at about 240, 0.056 at 2,048, 0.041 at 12,000), so iteration 1 on Kaggle should read KL near 0.024; above 0.05 for three iterations is the kill rule, applied on the session's Kaggle page. On Colab `/kaggle/input` is a read-only mount, so a rehearsal of `session.py` there reads its bundle from another folder.

| # | Prediction | Confidence |
|---|---|---|
| 1 | Both runs reach 200 iterations within the session | 55% |
| 2 | t4-tpu-s2's average at 200 reads within t4's interval alone among four d4-500 (24.4% [22.5, 26.4]) | 60% |
| 3 | t4-tpu-s3's average alone among four t2's average reads above par, its interval clear of 20%: t4's head-to-head gain holds on a second seed | 45% |

**The session: both runs to 200, the JAX trainer training as the PyTorch one does.** One session, never restarted, on JAX 0.11.2 with libtpu 0.0.48.1 installed over the image's 0.0.17. It ran 3.5 hours of the 8 it asked for: each run took about 1.5 hours for its 200 iterations (210 million decisions, 103 million samples trained), a rollout about 19 seconds and an update at the full minibatch of 32,768 about 7, against t4's 40 and 110 on the eGPU (another machine, so context, not a measured ratio). Iteration 1's KL read 0.0238 and 0.0233, t4's own 0.0238, so the rehearsal's high KL was its small minibatch; nothing came near the kill rule. The resume is still unshown on a TPU, since neither run needed one. Health over iterations 100 to 200, beside t4's:

| | t4 (eGPU) | t4-tpu-s2 | t4-tpu-s3 |
|---|---|---|---|
| KL, mean (highest over 25 to 200) | 0.0078 (0.0100) | 0.0077 (0.0095) | 0.0077 (0.0101) |
| Explained variance | 0.966 | 0.961 | 0.965 |
| Training games, player-turns | 102.7 | 95.7 | 102.9 |
| Training games cut at the cap | 1.3% | 1.0% | 1.3% |
| Learner score | 0.301 | 0.308 | 0.294 |
| Value on fresh deals | 0.306 | 0.305 | 0.284 |
| Panel, argmax alone among four d4-500 at 50, 100, 150, 200 (256 games) | 17.7%, 10.8%, 15.1%, 14.5% | 16.1%, 21.6%, 12.6%, 21.7% | 15.3%, 10.7%, 10.2%, 12.8% |

- 1 **held**: both runs reached 200 within the session, and their averages load into the PyTorch tools.
- The health is t4's on every measure, within 7% (the game length on seed 2), where t1-tpu's plan allowed 15%.

**Read.** Each run's running average at 200 (`ema100-200`) on the eGPU, 4,096 games a pair, every seat at its most likely move, beside t4's:

| | Alone among four (par 20%) | Four against one (par 80%) | Mirror capped, of 1,024 |
|---|---|---|---|
| t4 (eGPU, seed 2) among d4-500 | 24.4% [22.5, 26.4] | 83.6% [81.9, 85.2] | 1.0% [0.5, 1.8] |
| t4-tpu-s2 among d4-500 | 23.5% [21.7, 25.5] | 84.0% [82.3, 85.5] | 1.0% [0.5, 1.8], 194 player-turns |
| t4-tpu-s3 among d4-500 | 20.9% [19.2, 22.8] | 84.5% [82.8, 86.0] | 1.1% [0.6, 1.9], 187 player-turns |
| t4-tpu-s3 among t2 | 18.0% [16.3, 19.8] | 82.5% [80.8, 84.1] | |
| t4-tpu-s3 among t4c | 21.1% [19.4, 23.0] | 81.5% [79.7, 83.1] | |

- 2 **held**: t4-tpu-s2 reads 23.5% alone among four d4-500, inside t4's interval, and four against one and its mirror read as t4's do. On one seed and one pair, the JAX trainer on a TPU trains the PPO recipe to the same strength as the PyTorch trainer on the eGPU.
- 3 **failed**: t4-tpu-s3 alone among four t2 reads 18.0%, its interval wholly under par. Four of it against one t2 read 82.5%, wholly above par, so the second seed is weaker than t2 alone and stronger as the many, where t4 was above par in both (23.2% and 83.1%).

What the two seeds say about size is in `learned-bot.md`, under t4 and t4c. For this doc: the TPU is a trusted substrate for this PPO recipe, a session trains two of its runs in under half its hours, and a resume is the one piece of the trainer still unshown on a TPU.

## Questions a first look would answer

- How fast is the TPU on this workload compared with the T4 and the RTX 4070: the network's forward and backward pass at the trainer's batch sizes, and one engine step, if direction 1 is in play? A small kernel run in a single Kaggle session would give a first ratio.
- What is the TPU quota, and how do its sessions behave (length, queueing, what a session keeps)?
- Which stage of the learned bot's plan would use the compute (`learned-bot.md`'s stages), and is compute what limits progress there? The machine-learning skill (`.claude/skills/machine-learning/`) is the method for weighing that: its budget arithmetic and its rule that a method is fitted to the budget before it is built.
- What would a port cost, and what would verify that a ported engine plays the rules as written?

**Why the API gave no TPU.** Kaggle gives a TPU only to an account whose identity is verified (its editor says so when the accelerator is chosen: "Scarce resources such as TPU v5e-8 also require identity verification"), and a push through the API from an unverified account is accepted and run on an ordinary machine without a word. The owner's account is verified now; a push since then queues for a TPU where the earlier ones started at once on a CPU.
