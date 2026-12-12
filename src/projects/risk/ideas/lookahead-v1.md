# lookahead-v1: the learned net with a rollout search, in Rust

The design of `lookahead-v1` (`native/src/bots/lookahead_v1/`, the net in `native/src/net/`), a native bot that plays a learned net through a rollout search over its own best moves. This doc fixes its predictions before each milestone's measurement, as every bot's doc does; its readings are marked held or failed beside them, and `bot-log.md` has every measurement.

## Where it stands

- **Built**: the net and the search in the crate (milestones 1 and 2), the WebAssembly build that makes the native build's moves (milestone 4), and **learned-v4**, the search at a seat's settings, playable at a real table ("The seat: learned-v4"): the crate as a module the server bundles, registered with the harness, proven in a production build of the site where two of it played their turns through the server's route.
- **Measured** against learned-v3.1, the seated best ("The seat", the tables): better at 4, 5 and 6 players alone and in numbers, level alone at 3 and better there in numbers. At 5 players, every game of the harness and the crate together: alone among four 37.2% [34.8, 39.7] on 1,521 games, +150 Elo a seat; four against one 86.4% [83.7, 88.6] on 762, +80. Against rule-v7.1 it is far ahead at every table read (3 to 5 players).
- **Seated**, by the owner's ruling, as learned-v4: it wins more than learned-v3.1 at every table size, a seat's step alone among four and half of one in numbers ("Its bar"), and its own table ends in about half the turns ("Its games' length"), which the owner counts as strength. Its provisional Elo is 2056 (give or take 21) from its two 5-player gauntlets, first of the seatable bots and so the lobby's default. On the server its turn costs about six times learned-v3.1's (a mean of about 2 s natively and 5 s in WebAssembly); the host's plan gives 4 hours of function CPU a month, and what the bots' turns use of it is read in play ("What seating it would take").
- **The search's settings are read out alone among four; what six rollouts buy in numbers is unresolved.** Alone among four, one to twelve rollouts, three or six candidates, attacks alone or every kind, one round deep or two all read within a few points of each other. In numbers, in the crate against learned-v3.1, six rollouts read 94.5% [90.4, 96.9] where learned-v4's two read 86.4% ("32 read"); on the GPU engine against the raw t4c the two read the same on 256 games (`learned-bot.md`, "89 read"). The readings differ by 1.7 standard errors, so the six-rollout bot is read against learned-v4 itself before it is built for.
- **Open in the search itself** (`learned-bot.md`, "The owner's direction for the search"): its candidates are often one choice in three amounts, and a placement is searched a bucket at a time where it is one decision. Four builds on branches take these up (`claude/lk-whole-placement`, `claude/lk-distinct-candidates`, `claude/lk-tree`, and `claude/teach-net` for the net), none measured or merged, and four second readers' proposals are in `ideas/lookahead-next/`.
- **It finishes a won game as learned-v3.1 does.** Its first choice is the plain likeliest entry where learned-v3.1's weighs a phase's end, and learned-v3 held won games for dozens of turns on that pick. `npm run risk:closeout` with learned-v4 in the winning seat and learned-v3 in the rest, from the two logged positions (`gpu/runs/closeout/`): VWAC from 66 in 13 of its turns and V5DH from 128 in 8, where learned-v3.1 took 12 and 7 and learned-v3 28 and 20. A person finishes such a position in three.
- **Next**: the bot that clears the bar in both mixtures: the six-rollout bot read against learned-v3.1 at every table size, alone and in numbers, and gauntleted for its Elo. Where it runs follows what its turns cost: the server as it is, the crate natively on the host, or the player's device ("What seating it would take").

## Why

`learned-bot.md` ("Where the line stands") is the evidence; what this bot rests on, re-derived from its run folders:

- **The raw net has plateaued**, and among its own three best moves its order says almost nothing: a long search (48 rollouts a candidate on 500 decisions) finds the first choice the best of three at 38% of decisions, where chance is 33%.
- **A short search keeps a real part of that.** On the GPU tool (`gpu/riskgpu/selfplay/search.py`, whose docstring is this bot's specification), t4c's average (`runs/selfplay/t4c/ema100-200.pt`) with three candidates and six rollouts, alone among four raw copies of itself at 5 players (cap 350), won 35.8% [31.7, 40.2] of 483 decisive games, par 20%; among four raw d4-500 (cap 300), 31.4% [27.2, 35.9], where the same seat playing raw reads 15.5% [12.2, 19.3]. `runs/readings/p70-t4c-own/search.json` holds the first: 100,103 searched decisions, 18.7% overruled, 373.9 rows of the net a searched decision, 74,434 rows a game.
- **What isn't read**: four searchers against one raw net, and any opponent outside the net's own line (rule-v7.1, learned-v3.1 at the harness's cap). The rule bots can't be seated on the GPU, so those readings need the bot in the harness.

The owner has ruled that a bot that searches is not built in TypeScript: the export takes 119 ms a decision and a searching seat asks for 75,000 rows a game. The native crate already has the engine (exact against the reference), the worlds a seat may build from its view (`sim.rs`), games on Actions and the seam that seats a native bot at the TypeScript harness's tables. This bot adds the net's forward pass and the search, and later a WebAssembly build that plays at a real table.

## The bot

**The net** is net-v1's network (`bots/net-v1/`), ported: the observation from a seat's view, options and history (`observe.ts`), the trunk and heads (`network.ts`), the action space and its decoding (`actions.ts`), and the picks (`play.ts`: `argmax`, and `weigh-ends`, the trainer's `choose_main`). It reads the same weight sets: the export's TypeScript modules (`bots/net-v1/weights/<name>.ts`), parsed by the crate, so the bytes that play in TypeScript are the bytes that play in Rust and no second format can drift from them. The sets it plays are compiled in by name; a new one is exported with `python -m riskgpu.selfplay.export` and registered in the crate.

- **Arithmetic.** float32, as the trainer computes. Every sum runs in one fixed order written in the code: a linear layer's output starts from its bias and adds its inputs in index order, and the parallelism is across outputs and tokens (explicit lanes of eight outputs), never a split of one sum. No fused multiply-add (Rust never contracts one unasked), and `exp` is the crate's own, from adds, multiplies and bit operations only, so the native build and the `wasm32` build compute the same bits. Logits and values are held to the trainer's float32 pass within 5e-5 (the TypeScript parity test's bound, which is the trainer's own rounding); the TypeScript export computes in float64, so the Rust net is held to learned-v3.1's moves, not its bits.
- **Batched.** A forward pass takes a batch of positions: every linear layer runs over all their tokens at once, a block of outputs' weights kept in cache while every token passes through.
- **Two ways in.** A real decision builds its observation from the bot's input (view, options, history). A rollout builds it from a world's state and a log of the turn so far, kept as moves are applied, without events. A test holds the two equal at every decision of whole games.

**The search** is `search.py`'s, ported. At a decision of a searched kind (reinforce and attack by default), unless only one move is legal or the first choice holds `skipMass` of the probability or more:

- **Candidates**: the first choice (the pick's main choice and its most likely amount: exactly the raw net's move), then the most likely of the rest of the grid of the K most likely main choices by their K most likely amounts, by joint probability.
- **Rollouts**: R worlds built from the seat's view by `sim.rs`, each with the cards the seat can't see dealt afresh from the search's own stream and dice of its own. Copy r of every candidate is the same world (common random numbers) and samples with the same stream. Each candidate's move is played in each of its R worlds, and then every seat plays the net's sampled move until the leaf.
- **The leaf** (`leaf`): `own` (default), the searcher deciding again in a later turn, scored by the net's value from its own view (slot 0, the slot the trainer fits); `turn`, its turn's end; `turns:N`; or `end`. A copy where the game ended, the searcher fell, or the cap passed is scored by the real score (`env.scores`: +1 for the win, the other places from 0 down to −1, a capped game's survivors by their number left, less a half).
- **The choice**: the candidate of the best mean is played if it beats the first choice's mean by more than `margin`; otherwise the first choice.
- **Determinism**: every stream is seeded from the bot's own seed for the decision (`input.seed`), so the same seed and position give the same move on any machine. The work is counted in rows of the net (the decision's own, the rollouts', the leaves'), never in time.
- **What it sees**: its seat's input only, as every bot; worlds are built from the view and history alone.

**Its label's parameters** (`lookahead-v1~{...}`): `weights` (the plain label plays t4c's average, `t4c-ema100-200`), `pick` (`argmax`, as the GPU readings played, or `weigh-ends`), `k` (3), `r` (6), `margin` (0.02), `leaf` (`own`), `kinds` (`reinforce,attack`), `skipMass` (0.95), and `cap` (600, the harness's: what the clock counts down to and where a rollout stops). `skipMass` 0 searches nothing: the raw net, the control every reading is read against.

## Milestone 1: the forward pass

Built and checked on the crate's tests (`native/tests/net.rs`):

- **Parity with the trainer** on the five fixtures the TypeScript parity test uses (`bots/net-v1/__fixtures__/`): each GPU game replayed on the native engine; at each net decision the observation exactly the trainer's (float32), the logits, values and amount logits within 5e-5, and the recorded main choice, amount and move.
- **learned-v3.1, decision for decision**: d4-500 at `weigh-ends`, asked every one of learned-v3.1's decisions in its two frozen games (`bots/__fixtures__/frozen/`).
- **The two builds agree**: the same fixtures' decisions run in a `wasm32` build (under Node) and the native build, every logit's bits compared.
- **Speed** as work: multiply-adds a row, counted from the shape; and a paired ratio against the TypeScript pass on the same positions, alternated, many pairs, with its spread.

| # | Prediction | Confidence |
|---|---|---|
| 1 | Every recorded move on the five parity fixtures, with every logit, value and amount logit within 5e-5 of the trainer's | 90%: **held** |
| 2 | Every one of learned-v3.1's decisions in its two frozen games (float32 against the export's float64: a near tie could flip one) | 85%: **held** |
| 3 | The `wasm32` and native builds give the same bits on every fixture decision | 90%: **held** |
| 4 | A row costs about 42 million multiply-adds, and the native pass, one thread, is at least 20 times the TypeScript pass on the same positions (50 times: 30%) | 75%: **held** at the median, spread 12 to 45; 50 times failed |

What follows: 1 or 2 failing on a near tie only (the top two logits within the tolerance) is read and reported, not chased; failing by more is a port bug, fixed before the search is built on it. 3 failing means an operation whose result differs between targets (a library function, a contraction) is found and replaced: the WebAssembly build exists to make the native build's moves. 4 sets what a searched game costs: at 20 times, about 6 ms a row, a lone searcher's game of 75,000 rows is about 7 minutes on one core.

### Milestone 1, read

- **1 held.** 2,213 network decisions over the five fixtures, every observation exactly the trainer's, every recorded choice and move. The largest logit gap was 2.3e-5 on d4-500 (the bound is 5e-5); on the tiny nets 6e-7, and on m1a-25 2.6e-6.
- **2 held.** All 1,871 of learned-v3.1's decisions in its two frozen games, float32 against the export's float64.
- **3 held, after a finding.** The native and `wasm32` builds give the same bits on all five fixtures (`native/tests/wasm.rs`: each decision's every main logit, value, amount logit and move, hashed). Built with WebAssembly's SIMD for the whole crate, the wasm build first computed a seat's reinforcements as 5 where the native build computes 8: integer code, the mask of its territories, which points at the compiler's vectorizing of 64-bit shifts. So SIMD is enabled on the net's kernel alone (`linear`), whose bits the test holds, and the engine is built for WebAssembly without it. Natively the kernel runs eight lanes to a register on a CPU with AVX2, chosen at run time, four otherwise; the bits are the same, since each output stays its own sum in the same order.
- **4 held on its count and its median, with a spread too wide to rest on.** A row of d4-500 is 41.07 million multiply-adds (`Net::trunk_work`). Under Cachegrind (in WSL, a count that repeats exactly) a row costs 56.5 million instructions with four lanes to a register and 38.0 million with eight. Against the TypeScript pass on d4-500's 550 fixture positions, one at a time, 25 rounds of the three builds in rotated order in one sitting: TypeScript / native 27.9 at the median (12.1 to 45.0), TypeScript / wasm 15.3 (8.5 to 21.0), wasm / native 1.9 (0.8 to 3.9). The laptop was shared through the run (another checkout's headless browsers, Chrome), which is what the spread shows; the ratios are context, and choices between the crate's own versions of the kernel are made on the instruction count. As wall-clock context only: a row took 3.4 ms natively on the laptop's median round.

## Milestone 2: the search

Checked by crate tests (`native/src/bots/lookahead_v1/tests.rs`): searching nothing is the raw net, decision for decision; the same seed and position give the same move; the bot plays whole games among raw copies with no illegal move; and the rows it counts a searched decision. Its input is the seat's alone by construction: a bot is handed its seat's `BotInput` and nothing else, and its worlds come from `sim.rs`, whose own tests hold every guess to what the seat may know. Read against `p70-t4c-own` with `risk-native lookahead-stats`, the searcher alone among raw copies:

| # | Prediction | Confidence |
|---|---|---|
| 5 | At K 3, R 6, margin 0.02, the `own` leaf, cap 350, the search overrules t4c's first choice at 15% to 25% of searched decisions (the GPU tool: 18.7%) | 75%: **failed**, 8.9% |
| 6 | It spends 340 to 410 rows of the net a searched decision (the GPU tool: 373.9) | 75%: **failed**, 223.5 |

### Milestone 2, read

`risk-native lookahead-stats --bot 'lookahead-v1~{"cap":350}' --field 'lookahead-v1~{"skipMass":0,"cap":350}' --players 5 --seeds lk-stats --count 10 --turns 350`, beside the GPU tool's `p70-t4c-own` (512 games), each a game's figures:

| | Native, 10 games | GPU tool, 512 games |
|---|---|---|
| Attack decisions searched | 84, 26.5% overruled | 83, 26.4% overruled |
| Reinforce decisions searched | 321, 4.2% overruled | 112, 13.0% overruled |
| Overrules a game, reinforce and attack | 13.6 and 22.2 | 14.6 and 21.9 |
| Rows a searched decision (rollouts, leaves) | 223.5 (214.0, 9.6) | 373.9 (359.5, 14.4) |
| The lone seat's wins | 5 of 10 | 35.8% of 483 |

The attack search reads as the GPU tool's. The reinforce search overrules as often a game but makes three times the decisions, so its share of overrules and its rows a decision both read low; 5 and 6 fail on that, not on the attack search. The raw net makes 77 reinforce decisions a game natively, the GPU's raw seat 78, so it is the search's own choices: in a traced game, overrules to half a phase's armies (or one) leave armies to place, and the raw first choice on the rest tends to place in halves again, about six placements a turn where the GPU's searcher makes two or three. Why the GPU tool's searcher picks those halves less often is not found: the candidate grid, the margin, the leaf and the scores read the same in the two codes, and the GPU's readings ran its net in bf16. Reading 1 says whether the gain survives it; if 7 fails, the two searches are compared on the same positions, decision by decision, first.

A first look at where the two part, on the laptop: the GPU tool itself at float32 on the eGPU (`runs/readings/lk-f32-check/`, 64 games, the same settings, `--no-bf16`), against the native search over the same early turns (`lookahead-stats ... --count 64 --turns 22`). Up to turn 22 they read alike: the native search searched 352 reinforce and 299 attack decisions and overruled 34% and 45% of them; the GPU tool, its games then at turn 22 or below, 277 and 262, overruled 44% and 41%. So the reinforce decisions multiply later in the game, not from the first turns. To turn 60 they still read alike: the native search over 64 games to turn 60 searched 1,057 reinforce and 979 attack decisions (a ratio of 1.08) and overruled 27% and 37%; the GPU tool, its games then between turns 48 and 114, 1,521 and 1,651 (0.92), overruled 36% and 37%. The gap is in the late game, and ten games are a small sample of it: the native searcher won five of its ten, and a seat that dominates places large reinforcements, where a split into halves multiplies the decisions. Float32 against bf16 is not the cause through turn 60, nor over whole games: the GPU run at float32, stopped at step 1,450 with 43 of its 64 games decided and the rest past turn 300, searched 6,580 reinforce and 4,482 attack decisions (a ratio of 1.47, against p70's 1.35 in bf16 and the native search's 3.8) and overruled 13.9% and 26.5% of them, p70's 13.0% and 26.4%. So the late game's extra reinforce decisions are the native search's own. Reading 1 shows they cost it nothing in games; the next look compares the two searches decision by decision on late-game reinforce positions, if it matters for the budget.

The trace also showed the common random numbers at work: two placements on neighbouring territories of a held continent, marched to the same front in the same dice, reach the same state in five copies of six, so their means are equal to the bit.

## Milestone 3: measuring it

The readings, in order, each on Actions. Their predictions are written here before each run; the ones below are the first draft, set before any of them can be read.

1. **The build against the GPU's reading**: all-native, the searcher alone among four raw t4c at 5 players, cap 350, the raw seats at their most likely move, 512 games or more.
2. **Four searchers against one raw t4c**, the same table: never read.
3. **Gauntlets through the harness's native seam**, at 5 players, both mixtures: against learned-v3.1 and against rule-v7.1. The first reading of the search against bots its net never trained against, at the harness's cap of 600.
4. **The budget curve**: the same bot at several budgets (R and K), in rows of the net a turn, read against learned-v3.1; the cheapest that keeps the gain is the budget the WebAssembly build is costed at. It plays all-native: learned-v3.1 in the crate is `lookahead-v1~{"weights":"d4-500","pick":"weigh-ends","skipMass":0}`, which makes every one of learned-v3.1's decisions in its frozen games (milestone 1), so a table of it and the searcher is the harness's table at the crate's speed. The gauntlet (reading 3) checks the same pairing through the native seam.

| # | Prediction | Confidence |
|---|---|---|
| 7 | Reading 1's interval holds 35.8% (the GPU's point), and its point is above 30% | 80%: **failed** on its first half by 0.2 of a point (36.0 to 44.7), **held** on its second (40.2%) |
| 8 | Reading 2: the searchers win 85% or more of decisive games (par 80%; a seat's step, +150 Elo a seat, is 90%) | 55%: **held**, 88.7% |
| 9 | Against learned-v3.1: better in both mixtures (a step: alone among four, 30% or more) | 60%: **held**, 38.5% alone |
| 10 | Against rule-v7.1: better in both mixtures | 80%: **held** |
| 11 | The budget curve: R 2 keeps half or more of R 6's gain against learned-v3.1 | 40%: **held**, nine tenths |
| 12 | The curve's base: raw t4c alone among four learned-v3.1, cap 600, wins 22% to 31% (alone among four d4-500 at the GPU's cap of 600 the same seat read 26.5%) | 60%: **held**, 27.7% |
| 13 | The searcher at R 6 alone among four learned-v3.1, cap 600: 35% or more, a seat's step over par | 55%: **held**, 39.0% |
| 14 | R 12 reads 3 points or more above R 6 (the GPU tool's R 24 against R 6 is p73, not yet read) | 35%: **held** on the point, 3.1, which is one standard error |
| 15 | Six candidates by 6 rollouts with no margin (`lookahead-v1~{"k":6,"margin":0,"cap":350}`), alone among four raw t4c at cap 350, reads 3 points or more above reading 1's three by 6 (on `learned-bot.md`'s key of fixed positions six by 6 keeps 4.09 thousandths of a game a searched decision where three by 6 keeps 2.63, and dropping the margin adds 0.2) | 50%: **failed**, 1.1 |
| 16 | The same arm alone among four learned-v3.1 in the crate, cap 600, reads 3 points or more above the curve's R 6 | 45%: **failed**, −0.3 |

What follows: 7 failing says the port's search is not the GPU tool's, and the two are compared decision by decision before anything else is read. 8 failing with 7 holding says the gain leans on opponents that don't search, and a seat's case rests on the bots it would meet. 9 and 10 holding make it a candidate for a seat, and the owner's ruling, with its runtime (milestone 4) beside it; 9 failing while 10 holds says the search gains against weaker bots and not against the net it improves on at a long cap, and the cap's part in it (the clock) is read first.

### Reading 1, read

Collected from its shards' files (`risk-native games ... --games-from`, GitHub's report job having stood queued behind an incident): **the searcher won 196 of 487 decisive games, 40.2% [36.0, 44.7] (Wilson, as the GPU reading's), +172 Elo a seat**, 28 of 515 games capped (5.4%; the GPU reading's 29 of 512). The GPU tool read 35.8% [31.7, 40.2] on its own deals; the two differ by 4.4 points, about one and a half standard errors of the difference, so the native search keeps at least the GPU tool's gain, and the late game's extra reinforce decisions ("Milestone 2, read") cost it nothing a reading can see. 7 fails on its letter only: the interval sits 0.2 of a point above the GPU's point.

As context (the runners' wall clock, one core each): the searcher's turns took 4.4 s at the median, nine in ten under 16.5 s, the longest 247 s; its decisions 0.91 s on average. The raw seats' turns took 21 ms at the median.

### Milestone 3, read

Every run played its 515 games with no error; each report is its run's `risk-native-results` artifact, and the gauntlet's result is imported (`eval/gauntlets.jsonl`). Intervals are Wilson's, 95%, on decisive games; Elo is a seat's, from the lone seat's share.

| Reading | Lone seat's wins of decisive | Share | Elo a seat | Capped |
|---|---|---|---|---|
| 2: raw t4c alone among four searchers, cap 350 (run 47227822737) | 57 of 503 | 11.3%, so the searchers 88.7% [85.6, 91.2], par 80% | +117 [+69, +165] for the searchers | 12 |
| Raw t4c alone among four learned-v3.1 in the crate, cap 600 (47227984959) | 140 of 505 | 27.7% [24.0, 31.8] | +74 | 10 |
| R 2, the same table (47228004322) | 189 of 499 | 37.9% [33.7, 42.2] | +155 | 16 |
| R 6, the plain bot (47228024832) | 195 of 500 | 39.0% [34.8, 43.3] | +163 | 15 |
| R 12 (47228044621) | 212 of 503 | 42.1% [37.9, 46.5] | +186 | 12 |
| Six by 6, no margin, the same table (47239703493) | 197 of 509 | 38.7% [34.6, 43.0] | +161 | 6 |
| Six by 6, no margin, alone among four raw t4c, cap 350, reading 1's seeds (47239684613) | 206 of 498 | 41.4% [37.1, 45.7], where reading 1 read 40.2% | +180 | 17 |

The gauntlet (47227807589: the plain bot through the harness's native seam, 5 players, train seeds, cap 600; each pairing stopped by its SPRT):

| Pairing | Verdict | Win share | Games |
|---|---|---|---|
| Alone among four learned-v3.1 | better | 38.5% [29.9, 47.9], par 20% | 42 to 67 |
| Four against one learned-v3.1 | better | 94.2% [89.1, 97.1], par 80% | 131 to 8 |
| Alone among four rule-v7.1 | better | 70.3% [54.2, 82.5] | 26 to 11 |
| Four against one rule-v7.1 | better | 99.0% [94.6, 99.8] | 99 to 1 |

Its fit puts lookahead-v1 173.6 win Elo over learned-v3.1 (standard error 28) and rule-v7.1 421 under; games of several of it against one other bot capped 1 of 240.

What they say:

- **It is a candidate for a seat at 5 players.** 9 and 10 hold, and the harness and the crate agree: alone among four learned-v3.1 it reads 38.5% on the harness's 109 decisive games and 39.0% on the crate's 500, so the crate's stand-in for learned-v3.1 plays as learned-v3.1 does at a table.
- **Half of the edge is the net's.** Raw t4c is already 74 Elo a seat over learned-v3.1 alone among four at cap 600; the search adds 81 to 112 over that at R 2 to R 12 (10.2 to 14.4 points, each known to 3).
- **The search's gain is nearly flat in rollouts.** R 6 over R 2 is 1.1 points and R 12 over R 6 is 3.1, each with a standard error of 3.1: a slow rise at best. R 2 costs a third of R 6's rows (372 a turn against 1,085), so it is the budget to cost, and whether fewer still keep the gain is the next reading.
- **Six candidates don't carry into games.** At about twice the rows they read 1.1 points over three on one table and 0.3 under on the other. The key of fixed positions (`learned-bot.md`) put six by 6 at half as much again as three by 6: the key scores a pick by the net's own value after a round of its own play, and that scale didn't order these two in games.
- **In numbers the gain holds.** Four searchers against one raw t4c win 88.7%, a seat's step (90%) inside the interval, where alone among four the same search reads +172. 8 holds, so the gain doesn't lean on opponents that don't search.
- **A turn's time has a long tail**, on a runner's one core, as context: at R 2 the median turn took 0.93 s, nine in ten under 5.5 s and the longest 476 s; at R 6, 2.7 s, 17.4 s and 3,417 s; at R 12, 5.4 s, 35.6 s and 3,212 s. A late turn of a seat that holds most of the board has many decisions, and each rollout from it plays every seat's long turn. Nothing in the bot bounds it, and a seat needs a bound ("The turn's bound").

### The turn's bound

A searched turn's work has no ceiling: a decision is searched whatever the turn has already cost, and a rollout runs to the searcher's next turn however long the seats between take. A seat at a real table needs one, set as work, never time, and read from the seat's input alone, so the bot stays a pure function of it. Two knobs do it, both off in the plain bot:

- **`turnSearches`**: only a turn's first N placements and attacks are searched (the count is read from the seat's history); the rest play the net's first choice.
- **`searchRows`**: a search whose rollouts have cost B rows of the net with a copy still unscored is given up, and the first choice played.

So a turn's search costs at most N × (B + K × R) rows. Where the work goes, measured with `risk-native lookahead-stats` on 60 games at R 2 on the curve's table (4,298 of the searcher's turns, 12,709 searches; it won 22 of 58 decisive, as the curve's R 2 did):

| | Median | 9 in 10 at or under | 99 in 100 | 999 in 1,000 | Most |
|---|---|---|---|---|---|
| A turn's search rows | 170 | 1,162 | 5,113 | 13,641 | 28,676 |
| A turn's searches | 1 | 8 | 27 | 48 | 114 |
| A search's rows | 145 | 243 | 559 | 1,400 | 2,723 |

The dearest tenth of turns hold 60% of the rows and the dearest hundredth 19%. The tail is a turn's many searches, not a search's length: 31% of searches come after a turn's eighth placement or attack and 12% after its sixteenth, and a search past 600 rows is one in a hundred and thirty.

| # | Prediction | Confidence |
|---|---|---|
| 22 | Bounded at 16 searches a turn and 600 rows a search (`lookahead-v1~{"r":2,"turnSearches":16,"searchRows":600}`, at most 9,696 rows a turn), on the curve's table and R 2's seeds: within 2.5 points of R 2's 37.9%, so 35.4% or more | 75%: **held**, 35.9% |
| 23 | Bounded at 8 and 600 (at most 4,848 rows a turn), the same: 35.4% or more | 55% |

What follows: the seat takes the tighter bound that holds; if only 22 holds, 16; if neither, the bound is loosened and read again before anything is seated.

The seat's bound was fixed at 16 and 600 before either was read, so its gauntlets could start: of the two it is the one that leaves seven searches in eight as they were, and 22's run reads it. 23's run was stopped unread; the tighter bound is a cheaper version's question.

**22 read** (run 47428771181): bounded at 16 and 600 the bot won 180 of 502 decisive games, 35.9% [31.8, 40.1], +140 Elo a seat, 2.0 points under the unbounded R 2 on the same seeds, where the difference's standard error is 3.0. Its longest turn took 50 s on a runner's core where the unbounded bot's took 476 s; the mean fell from 2.28 s to 1.91 s, the median stayed at 0.9 s and nine in ten were under 5.0 s. So the bound takes the tail and costs nothing a reading of this size can see; a cost of a point or two is not ruled out.

### The second batch

Started from `main`, each on the curve's table (the bot alone among four learned-v3.1 in the crate, 5 players, cap 600) and R 2's seeds (`lk-c2`), so each arm meets R 2's deals:

| # | Prediction | Confidence |
|---|---|---|
| 17 | One rollout a candidate (`lookahead-v1~{"r":1}`) reads 34.5% or more: two thirds of R 2's 10.2 points over the raw net | 45%: **held**, 34.9% |
| 18 | Attacks alone searched at R 2 (`lookahead-v1~{"r":2,"kinds":"attack"}`) reads 34.5% or more (on the key attacks carry 71% of the gain; natively they are a fifth of the searched decisions) | 55%: **failed**, 34.1% |
| 19 | The gauntlet at R 2 at every table size (`lookahead-v1~{"r":2} --field learned-v3.1,rule-v7.1`, 3 to 6 players, both mixtures, train seeds): better than rule-v7.1 at all eight tables | 85% |
| 20 | The same gauntlet: better than learned-v3.1 at 5 players in both mixtures, as the plain bot was | 80% |
| 21 | The same gauntlet: worse than learned-v3.1 at none of the six tables of 3, 4 and 6 players; and better at all six | 70%; 40% |

What follows: 17 or 18 holding names a cheaper budget, which is read once more beside R 2 with the turn's bound before it is the seat's; both failing leaves R 2. 19 failing at a table, or 21's first half, says the bot is not a seat at every table size as built, and the raw net is read at that table first, to tell the net's fault from the search's. 20 failing would contradict the curve's R 2 reading, and the two are compared before either is believed.

**17 read** (run 47424583923): one rollout a candidate won 176 of 505 decisive games, 34.9% [30.8, 39.1], +132 Elo a seat, at a mean turn of 1.07 s where R 2's took 2.28 s: seven tenths of R 2's gain over the raw net for under half its time. It is the budget for a place that can't carry R 2. The seat keeps R 2: its bar asks 37% alone among four, which R 1's point is under.

**18 read** (run 47424589960, its report made from its shards' files): attacks alone won 172 of 504 decisive games, 34.1% [30.1, 38.4], +127 Elo a seat, at a mean turn of 1.24 s on a runner's core where R 2's took 2.28 s. That is 63% of R 2's gain over the raw net for 54% of its time: no better a trade than R 2 itself, so placements stay searched. 19 to 21 were not read: their gauntlet was stopped in its first round to give its machines to the seat's own gauntlets ("The seat"), which ask the same of the bot that is seated.

### Runs in flight

Removed from here once collected and read. A native-games run's report is its `risk-native-results` artifact (`gh run download <run id> --repo BachNewton/Novelty-World --name risk-native-results --dir <dir>`), and counts the lone seat's wins; a gauntlet's is `risk-results`, brought in with `npm run risk:import -- <dir>` (`docs/actions.md`), with `git diff --stat` read after. If a native-games run's report job never runs, the same report is made from its shards' files: `gh run download <run id> --repo BachNewton/Novelty-World --pattern 'risk-native-games-*' --dir native-games`, then `risk-native games <the run's arguments> --games-from native-games`.

| Run | Reading | Prediction |
|---|---|---|
| none | | |

## The seat: learned-v4

The search at a seat's settings is **learned-v4** (`bots/learned-v4/`), the learned line's next version for a table: t4c's average through this search at three candidates by 2 rollouts, margin 0.02, the `own` leaf, placements and attacks searched, at most 16 searches a turn and 600 rows a search. In the crate it is the label `learned-v4` (`Knobs::learned_v4`), the same bot as `lookahead-v1~{"r":2,"turnSearches":16,"searchRows":600}`.

- **It plays as WebAssembly, on the server.** `bots/learned-v4/module.ts` is the crate built for `wasm32-unknown-unknown` with the seat's weight set alone (5.7 MB), in base64, written by `native/wasm/seat-module.mjs`; the bot instantiates it once and asks it each decision whole, as `decide_once` reads it. So the server bundles it like any source, nothing is read from disk at run time, and the same bytes play at a table, in the harness and in the frozen games. The module imports nothing and is handed the seat's input alone, so it reaches no more than any bot.
- **The module is the native build's bot.** `eval/native/seat-check-cli.ts` plays a whole game with the seat native and again with it in TypeScript: 559 decisions, the same game. The crate's own tests hold the WebAssembly build's bits and searched moves to the native build's.
- **Screens don't load it.** The roster of names (`online/seat-roster.ts`) is apart from the bots' code (`online/seat-players.ts`), which only the server's drive imports.
- **The server's drive** hands on after 150 seconds as well as after its count of decisions, and a drive that finds its decision already answered stops, so a page's reload during a bot's turn no longer doubles every decision after it.
- **Past the cap** (600 player-turns, which an online game can pass) every rollout is scored as a cut game at once, so the bot plays its net's first choice there for no rows.
- **Not built**: a claim on each decision across function instances, and the bot on a player's device. Both wait on what the server's turns cost in play.

Its gauntlets, each `--field learned-v3.1,rule-v7.1` through the harness, and its size alone among four learned-v3.1 in the crate on 500 games a run. The two 5-player gauntlets seat `learned-v4` itself, in WebAssembly as it plays at a table, and its provisional Elo is read from them. The gauntlets at 3, 4 and 6 players seat `learned-v4@native`, the crate's native build of the same bot, which the seat check holds to the module move for move: in WebAssembly a game of four searchers takes a runner's core about twenty minutes, and the three would not have ended by morning.

| # | Prediction | Confidence |
|---|---|---|
| 24 | Against learned-v3.1 at 5 players: better in both mixtures, on train and on holdout seeds | 80%: **held** on the fixed-size readings (both intervals wholly above par, on fresh seeds too); the gauntlets' SPRTs, stopped early, had decided neither |
| 25 | Alone among four learned-v3.1 in the crate, 22's run and a second on fresh seeds pooled (about 1,000 decisive games): 37% or more | 55%: **held**, 38.4% |
| 26 | Four against one learned-v3.1, the two 5-player gauntlets pooled: 90% or more | 65%: **failed**, 86.4% on every game read |
| 27 | Against rule-v7.1: better at all eight tables (3 to 6 players, both mixtures, train seeds; 5 players on holdout too) | 85%: **unread as written**: far ahead in every pairing played (3 to 5 players, 24 to 105 games each), 6 players not played |
| 28 | Against learned-v3.1 at 3, 4 and 6 players: worse at none of the six tables; and better at all six | 70%; 40%: the first **held**, the second **failed** at one table (alone at 3 players, where par is inside its interval) |

What follows, by the bar ("Its bar"): 24, 27 and 28's first half holding, with 25 and 26 at their points or within a standard error under them, seat it. 24 failing, or a table of 28 read worse, doesn't.

**The gauntlets were re-planned at their first round.** A gauntlet fits its Elo over the field too, so on seeds and tables with no kept games it first plays its field against itself: of the holdout run's 670 first-round games, 570 were learned-v3.1 against rule-v7.1, a rule bot whose search takes seconds a decision, and each candidate pairing got 25. Three hours in, the four runs without kept field games had finished one round each, and none could have decided by morning. They were stopped (47430875699 on holdout seeds; 47447340111, 47447351348 and 47447363120 at 4, 3 and 6 players), their first rounds' games read as they stand, and the bar's remaining tables read another way:

- **The train-seed gauntlet at 5 players (47430890017) plays on**: its field games were kept from the plain bot's gauntlet, so its rounds are the candidate's. The provisional Elo is read from it.
- **Against learned-v3.1 at every other table**, fixed-size runs in the crate, where learned-v3.1's stand-in plays as it does in the harness ("Milestone 3, read") and a game costs a tenth as much: alone at 3, 4 and 6 players (about 400 games each), in numbers at 3 to 6 (150 to 200 games each, the 5-player one on fresh seeds, which with 25's fresh-seed run is the holdout reading). Each is read as a bar read on the GPU is (`CLAUDE.md`, "Measuring bots"): the candidate side's 95% interval beside the shares 30 Elo a seat either way gives at its par, **better** wholly above par, **worse** wholly below, **level** inside the margin's shares.
- **Against rule-v7.1** the stopped runs' first rounds are what there is past 5 players' train seeds: 24 to 27 games a pairing at 3 and 4 players, none at 6.

The first rounds, candidate pairings only (the seat native at 3 and 4 players):

| Table | Alone among learned-v3.1 | In numbers against one learned-v3.1 | Alone among rule-v7.1 | In numbers against one rule-v7.1 |
|---|---|---|---|---|
| 5 players, holdout | 7 of 25 | 21 of 25 | 19 of 25 | 25 of 25 |
| 5 players, train (the run that plays on) | 8 of 25 | 23 of 25 | 15 of 22 | 25 of 25 |
| 4 players | 6 of 24 | 23 of 24 | 16 of 24 | 23 of 24 |
| 3 players | 10 of 27 | 18 of 27 | 20 of 27 | 21 of 27 |

**The fixed-size runs, as they are read** (each run's report made from its shards' files where its report job stood queued):

| Table | Run | Candidate side's wins of decisive | Share | Par | Reads | Capped |
|---|---|---|---|---|---|---|
| 5 players, four learned-v4 against one learned-v3.1, fresh seeds | 47469331958 | 174 of 199 | 87.4% [82.1, 91.3] | 80% | better | 1 |
| 3 players, alone among two | the laptop, `lk-v4-3` | 145 of 399 | 36.3% [31.8, 41.2] | 33.3% | not worse (30 Elo under par is 29.6%), +23 Elo a seat, par inside its interval | 0 |
| 3 players, two learned-v4 against one learned-v3.1 | the laptop, `lk-v4-3o` | 162 of 201 | 80.6% [74.6, 85.5] | 66.7% | better, +127 Elo a seat | 0 |
| 4 players, alone among three | 47469339447 | 143 of 398 | 35.9% [31.4, 40.8] | 25% | better, +90 Elo a seat | 2 |
| 6 players, alone among five | 47469346371 | 131 of 369 | 35.5% [30.8, 40.5] | 16.7% | better, +176 Elo a seat | 33 |
| 4 players, three learned-v4 against one learned-v3.1 | 47469354912 | 170 of 200 | 85.0% [79.4, 89.3] | 75% | better, +110 Elo a seat | 0 |
| 6 players, five against one | 47469363476 | 137 of 149 | 91.9% [86.5, 95.3] | 83.3% | better, +143 Elo a seat | 1 |

**26 read: failed on its point.** Four against one learned-v3.1 at 5 players, the fresh-seed run and the two gauntlets' first rounds together: 218 of 249, **87.6% [82.9, 91.1]**, where 90% was asked: +98 Elo a seat in numbers, where alone among four the same bot reads +159. The plain bot's gauntlet read 94.2% [89.1, 97.1] at this table with three times the rollouts, so in numbers the rollouts may buy more than they do alone; that is one pair of readings on different seeds.

**The harness reads lower than the crate, and a check of which to believe.** Part way through its fourth round the train-seed gauntlet, with the holdout run's first round, has learned-v4 at 55 of 181 alone among four learned-v3.1 (30.4% [24.1, 37.4]) and 183 of 218 four against one (83.9% [78.5, 88.2]), where the crate's fixed-size runs read 38.4% [35.4, 41.4] and 87.6%. Alone the two are 8 points apart, 2.2 standard errors. The harness seats the real learned-v3.1 (TypeScript, float64) and the seat in WebAssembly; the crate seats a stand-in (the same weights and pick in the crate's float32 net) and the native build. The seat check holds the two builds of the seat to the same moves, and the plain bot's gauntlet read as the crate did (38.5% against 39.0%), so either this is the gauntlet's sample or the stand-in is weaker at a table than learned-v3.1 is. A ladder of `learned-v4@native` and `learned-v3.1` at 5 players in the harness (the native seat against the real learned-v3.1, both mixtures, up to 1,000 games) tells them apart:

| # | Prediction | Confidence |
|---|---|---|
| 31 | The native seat alone among four of the real learned-v3.1 reads inside the crate's interval, 35.4% to 41.4% | 55%: **held**, 37.9% |

| 32 | Four against one learned-v3.1 in the crate with three times the rollouts (`lookahead-v1~{"turnSearches":16,"searchRows":1800}`, R 6, on the fresh-seed run's deals `lk-v4o`, 200 games): 90% or more, where learned-v4's R 2 read 87.4% on those deals | 50%: **held**, 94.5% |
| 33 | The same six-rollout bot alone among four learned-v3.1, on R 2's deals (`lk-c2`, 515 games): 37% or more (unbounded, six rollouts read 39.0% on other deals) | 65%: **held**, 38.7% |

32 asks whether the budget curve, read alone among four, chose too little for the other mixture: the plain bot's gauntlet read 94.2% in numbers at R 6 where learned-v4 reads 84% to 88% at R 2.

What follows: 31 holding says the stand-in is learned-v3.1 and the gauntlet's lower reading is its sample. 31 failing low, near the gauntlet's 30%, says the crate's readings against the stand-in overstate, here and in "Milestone 3, read", and the seat is judged on the harness's numbers alone.

**The train-seed gauntlet, stopped at four rounds.** Its report against learned-v3.1 is made from its kept games with each pairing ended at 170 decisive (`--field learned-v3.1 --max 170 --games-from`): alone 53 to 121 (30.5% [24.1, 37.7]), four against one 149 to 25 (85.6% [79.7, 90.1]), both short of the SPRT's bounds, win Elo +85 over learned-v3.1. With the holdout run's first round (+62, standard error 52) it is what a provisional Elo is read from. Against rule-v7.1 its games stand at 29 of 41 alone and 104 of 105 in numbers.

**The stand-in is learned-v3.1.** Before 31's ladder ended, a check with no sampling in it: 36 games in the harness (the native seat rotated through five seats on seven deals and one more), each played twice, once among four of the real learned-v3.1 and once among four of the crate's stand-in through the native seam. All 36 pairs are the same game, move for move (the seat won 14 of each 36). So the crate's readings against the stand-in are readings against learned-v3.1, the harness and the crate measure one thing on different deals, and their readings pool: at 5 players, alone 447 of 1,207 (37.0% [34.4, 39.8], +149 Elo a seat), in numbers 381 of 443 (86.0% [82.5, 88.9], +75).

**31 read.** The ladder's first round, 320 games a mixture, after which it was stopped: the native seat against the real learned-v3.1 in the harness won 119 of 314 alone (37.9% [32.7, 43.4]) and 277 of 319 four against one (86.8% [82.7, 90.1]), the crate's readings. With every 5-player game together: alone 566 of 1,521, **37.2% [34.8, 39.7]**; in numbers 658 of 762, **86.4% [83.7, 88.6]**. The gauntlets' own games, the only ones the seat played in WebAssembly, read 30.2% alone on 199 (60 wins), 2.3 standard errors under the native seat's 38.3% on 1,322. That is their sample and not the build: twelve of the train-seed gauntlet's games, played on the runners in WebAssembly, were played again on this laptop from their seeds and came out the same (winner, turns and every one of up to 3,688 decisions' count), so the module plays the same on both, and the seat check holds it to the native build's moves.

**32 read: six rollouts are a seat's step in numbers.** Bounded at 16 searches a turn and 1,800 rows a search, on the deals where learned-v4 read 87.4%: 188 of 199, **94.5% [90.4, 96.9]**, 7.0 points over learned-v4 there (the difference's standard error 2.9) and the plain bot's 94.2% in the harness again: 319 of 338 between them. So the budget curve, read alone among four, chose too little for the other mixture: alone, two rollouts keep nine tenths of six's gain; in numbers they keep about half. At six rollouts the bot reads 39.0% alone unbounded and 38.7% [34.6, 43.0] bounded (33: 196 of 506, run 47498471147), and 94.5% in numbers, a seat's step in both. Its turn on a runner's core: mean 6.5 s, median 4.1 s, nine in ten under 14.8 s, the longest 139 s, three times learned-v4's, and so about fifteen times learned-v3.1's on a server: five four-seat games would use the free plan's month. It is a seat for the player's device.

**25 read.** On fresh seeds (`lk-v4`, run 47430903971, its report made from its shards' files) learned-v4 won 207 of 506 decisive games, 40.9% [36.7, 45.2]; with 22's run the two read 387 of 1,008, **38.4% [35.4, 41.4], +159 Elo a seat** over learned-v3.1 alone among four. Its turns on a runner's core: median 1.0 s, nine in ten under 5.9 s, the longest 49 s.

### The search's own settings, past the seat

Two settings of the search no reading has tried, each at the seat's other settings on the curve's table and R 2's seeds, 515 games on the laptop's cores (`risk-native games`, in five shards), the runners being the seat's tonight. An arm of 515 games sees a gain of about 6 points over the seat's own run there (22's) and reads anything smaller as level, so these screen for a large effect:

| # | Prediction | Confidence |
|---|---|---|
| 29 | Occupy and fortify searched too (`lookahead-v1~{"r":2,"turnSearches":16,"searchRows":600,"kinds":"reinforce,attack,occupy,fortify"}`): above the seat's run at the point; and by 6 points or more | 55%; 10%: both **failed**, 34.4% |
| 30 | Rollouts to the searcher's second next turn (`"leaf":"own:2"`, a search's bound doubled to 1,200 rows): above the seat's run at the point; and by 6 points or more | 55%; 15%: both **failed**, 33.8% |

**29 read**: with occupy and fortify searched too the bot won 175 of 509 decisive games, 34.4% [30.4, 38.6], where the seat's own run on those seeds read 35.9%: 1.5 points under, inside the noise, at a mean turn a fifth longer. Searching the other two kinds buys nothing.

**30 read**, on four of its five shards (415 games; the fifth was stopped to give its cores to the seat's 3-player runs): two rounds deep the bot won 137 of 405 decisive games, 33.8% [29.4, 38.6], where the seat's own run read 35.3% on the same 415 deals, and of the deals the two decided differently the seat won 84 and the deeper search 78. Twice the rollout's length buys nothing.

What follows: an arm 6 points up is the next version's first change, read again on fresh seeds. Both level says what the budget curve and the six candidates already say, that this search's settings are spent on this net (2 to 12 rollouts, three or six candidates, which kinds and how deep all within a few points), and the next step is the net it searches with.

### Its games' length

A sooner win is the better win (the owner's ruling, `learned-bot.md`): of two bots that win as often, the one whose games end sooner is the better bot. learned-v3.1 waits a table out, and a table of players who wait runs for hundreds of turns. Read at 5 players in player-turns, every game played to its end or to the cap of 600:

| Table | learned-v3.1 | learned-v4 |
|---|---|---|
| Five of the same bot, in the crate (`risk-native games`, seeds `len-m`) | 392 on 150 games, 2 capped (median 433, nine in ten under 547) | 176 on 24 games, none capped (median 166, nine in ten under 229) |
| The raw t4c on the same 24 deals in the crate (`lookahead-v1~{"skipMass":0}`) | | 214 on 24 games, none capped |
| The same table on the GPU engine (`pairs.py --mirror`, 1,024 games) | 397 for d4-500 weighing ends, 1.8% capped | 198 for the raw t4c at its most likely move, 0.7% capped (183 weighing ends); 204 with every seat searching at six rollouts, on 4,096 games played out (`runs/tpu/t4c-b`) |
| Alone among four greedy (seeds `len-g`) | wins 99 of 100, in 52 | wins 30 of 30, in 84 (the raw t4c: 98 of 100, in 81) |

Most of the halving is the net's: on learned-v4's own 24 deals a table of the raw t4c runs 214, so the net takes 389 to 214 and the search 214 to 176, a share of 0.82 [0.67, 1.02] of the raw net's table that 24 games don't settle. The likely cause of the net's part, read from the two recipes and not from a run: d4-500 was trained with a cut game's survivors scored above the bottom places and reads a clock that says hundreds of turns are left, where t4c was trained with a cut game scored a loss and no clock. Sooner is not sooner everywhere. Against bots that attack, learned-v3.1 finishes in about fifty turns and learned-v4 takes thirty more, with the search or without it: t4c is slower than d4-500 at putting weak bots away. What is halved is a table of five learned-v4. A table that mixes it with learned-v3.1 or a patient person, which is the table the ruling is about, is unread. The games are kept in `gpu/runs/readings/len-native/`.

## Milestone 4: the WebAssembly build

The same crate built for `wasm32-unknown-unknown`, loaded in Node and in a browser worker, making the native build's moves on fixed positions, with a turn's cost at milestone 3's budget measured in both places. One known risk: the engine's Balanced Blitz tables use the platform's `pow` (`jsmath.rs`), which differs between C libraries in the last bit on about one input in 3,000; a world's dice could then differ between the builds, and with them a rollout and a move. The write-up says what seating takes (the server's route, or the player's device); seating is the owner's ruling.

### Milestone 4, read so far

Built: the crate's `wasm/` package, the same library for `wasm32-unknown-unknown` with three entry points a JavaScript host calls through its memory (`wasm/host.mjs`): a parity fixture's fingerprint, the bench, and `decide`, one decision asked whole (`serve::decide_once`: the seat's view, options and whole history as the harness's JSON, the move and the rows it cost back). The module is 10.2 MB with both weight sets compiled in; a seat would carry one.

- **The same moves.** `native/tests/wasm.rs` holds the wasm build's searched moves, and the rows each cost, to the native build's on six decisions of a game (two at the plain budget, four at K 2, R 3). `native/wasm/turn-cost.mjs` answers whole recorded turns natively, in Node and in a headless Chromium's Web Worker, and fails unless all three answer every decision alike: they did, on five turns at R 2 (25 decisions) and five at R 6 (26).
- **A turn's cost**, the searcher's turns 21 to 45 of one 5-player game among learned-v3.1 in the crate (`risk-native lookahead-requests`), five rounds of the three in rotated order:

| Budget | Rows of the net a turn | Native, a turn (laptop, context) | Node / native | Browser worker / native |
|---|---|---|---|---|
| R 2 | 372 | 1.06 s | 2.52 (1.45 to 3.94) | 2.37 (1.41 to 2.50) |
| R 6 | 1,085 | 4.19 s | 2.00 (1.82 to 2.27) | 1.84 (1.75 to 2.04) |

The curve points at R 2, the cheaper of the two ("Milestone 3, read"); the second batch reads whether less still keeps the gain.

### What seating it would take (the owner's ruling)

A bot is a pure function of its seat's input, and its move goes through the route like any move, so the bot is the same wherever it runs; what changes is who pays for the turn and what waits on it.

- **The server's route.** The function that drives bot seats (`app/api/risk/route.ts`, `online/server.ts`) would call the wasm module from a TypeScript adapter that turns the seat's `BotInput` into the request `decide_once` reads. Three things in the current drive meet it. A drive makes `DRIVE_DECISIONS` (300) decisions within `maxDuration` (300 s), which a searching seat's decisions (about a second each at R 6 on the laptop, two to three in WebAssembly, and a function's core is slower) can exceed: the drive's bound becomes one of work, or of time measured as the function's own limit. The route's compute is spent on every bot turn of every table, where today a learned bot's decision is a tenth of a second. And lint keeps Node's built-ins and run-time loading out of `bots/`, so the adapter that loads the module lives outside it (in `online/`), with the module bundled into the route.
- **What the server's free plan carries.** The site is on Vercel, whose Hobby plan includes 4 hours of a function's active CPU a month and pauses a team that passes it, every route with it ([Vercel's pricing](https://vercel.com/docs/functions/usage-and-pricing), [the Hobby plan](https://vercel.com/docs/plans/hobby)). At about 5 s of CPU a learned-v4 turn in WebAssembly (measured on a laptop and a runner, not on the host), a four-seat game with three of it is about a quarter of an hour and a six-seat game with five about half an hour: the month in sixteen games or nine, where learned-v3.1's games cost a sixth of that. The owner seated it on the server knowing that figure; the player's device is where a search of any size belongs.
- **The player's device.** A Web Worker runs the same module, as `turn-cost.mjs` does in Chromium, and the device answers the bot's decision by its id; the server validates it like any move. It needs what `CLAUDE.md` names for expensive bot turns: a claim on each decision so only one party computes it, a fallback for a table with no device present (the server computing it, or the raw net in its place, which is a different bot and would be named so), and the module's download (a few megabytes, once per device). Every player's device computes the same move from the same input, so which device answers changes nothing.
- **Either way**: the engine's Balanced Blitz tables use the platform's `pow` (`jsmath.rs`), which differs between C libraries in the last bit on about one input in 3,000. The native build on Windows, on Linux and the wasm build could then deal a world's dice differently on a rare position, and a rollout, a mean and a move with them. Every move agreed in the checks above; the rare case is not shown absent. Making the bot's worlds use one `pow` of the crate's own would close it, at the cost of the worlds' engine differing from the reference engine in those last bits.

## Its bar

Fixed after the plain bot's 5-player gauntlet on train seeds and before any other table or seed set was read, on the line's rule (`learned-bot.md`): a step a person would feel, about 150 Elo a seat over the seated best, in both mixtures. The bot is judged at the budget it would be seated at, with the turn's bound in it:

- **Against learned-v3.1 at 5 players**, on train and on holdout seeds: better in both mixtures, and at the point 37% or more alone among four and 90% or more four against one (150 Elo a seat in each), read on 500 games or more a mixture.
- **Against learned-v3.1 at 3, 4 and 6 players**: worse at none of the six tables. A seat plays every table size.
- **Against rule-v7.1**: better at all eight tables.
- **Its games end**: tables of several of it against one other bot cap no more often than learned-v3.1's do (9 of 383 against rule-v7.1).
- **A turn's work is bounded**, and the bound's cost in the readings above is none a reading can see.

**learned-v4 against it.** Alone at 5 players it is at the bar: 37.2% [34.8, 39.7] on 1,521 games. In numbers it is under it: 86.4% [83.7, 88.6] on 762, where 90% was asked. It is worse at no table and better at seven of eight against learned-v3.1; its games end (3 of 996 capped with several of it against one learned-v3.1); its turn is bounded at a cost no reading sees. Against rule-v7.1 the tables are not all played. So it is a seat's step alone and about half of one in numbers. It also ends its games sooner: its own table takes about half the turns learned-v3.1's does ("Its games' length"). The owner's ruling is that a sooner win is the better win, and on wins and length together it is seated. What clears the bar is the same bot at six rollouts ("32 read"), which a server's free plan can't carry and a player's device can.
