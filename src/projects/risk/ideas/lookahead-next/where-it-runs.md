# Where a searching bot runs, for free

A second reader's study of where a Risk bot that searches can run without paying: the limits read at their sources, the options compared, a bench plan and a recommendation. Nothing here is built. "Checked at the source" was read from the pages and the machine it names. Every time for a turn on Vercel, on an Oracle instance or on a phone is inferred from readings taken elsewhere (`lookahead-v1.md`), and says so. Hours are estimates. No reading has tested the recommendation.

## The short answer

- **Nobody has measured the limit being hit.** What a searching bot's turn costs on Vercel, and how many games a month are played, are both unread. Both can be read in minutes with no code.
- **Vercel as it is carries the six-rollout bot, in small numbers.** By inference, one such bot at a table costs about a quarter of an hour of the month's four CPU hours a game. Passing the four hours can pause the whole site, and it does not come back by itself.
- **The same bot can run natively on Vercel's free plan**, in Rust, at about half the CPU a turn.
- **The player's device costs the server nothing and is the fastest free compute found.** With clients trusted it needs no claim, no check and no timer: every open page computes the same move and the route takes the first.
- **The relay's machine is off the list.** It is one core, and nothing can show the relay untouched beside a search. A separate free Oracle instance stays possible.

## What it works under

- Free compute only.
- A bot that searches is Rust, native where speed is needed.
- The server is the single writer and validates every move.
- Bots are deterministic, and a seated bot is frozen by fingerprint tests.
- Code waits for events, not clocks.
- Connected players play in good faith: what a client reports is trusted, a bot's move it computed included. The server's part is order, which no client can settle: answers name their decision and one writer applies them in turn.
- The relay's machine is the relay's alone: bot compute runs there only if it can be shown that the relay's latency can't be touched.

## Checked at the source

### Vercel's Hobby plan

| Fact | Where |
|---|---|
| A month includes 4 hours of Active CPU, 360 GB-hours of Provisioned Memory and 1 million invocations | [Hobby plan](https://vercel.com/docs/plans/hobby) |
| Active CPU counts only the time code executes. Awaiting a fetch or a database call costs none; memory is billed for the instance's whole life, waits included | [Fluid compute pricing](https://vercel.com/docs/functions/usage-and-pricing) |
| Work after the response (`after`) is still CPU that counts | [Optimize Active CPU](https://vercel.com/kb/guide/optimize-active-cpu-on-fluid-compute) |
| A function runs 300 s at most, with 2 GB and one vCPU; a request body is 4.5 MB at most; a bundle 250 MB | [Functions limits](https://vercel.com/docs/functions/limitations) |
| Functions run in one region, `iad1` unless changed. The repo sets none, and the database is in Stockholm, so the project's setting is worth a look | the same page; root `CLAUDE.md` |
| A Rust function runtime is in beta on every plan, on the fluid model | [Rust runtime](https://vercel.com/docs/functions/runtimes/rust) |
| The pages don't state a function's CPU architecture or model | [Node.js runtime](https://vercel.com/docs/functions/runtimes/node-js), [build image](https://vercel.com/docs/builds/build-image) |

Whether the project is on the fluid model, whose limits these are, is a dashboard fact. The route's `maxDuration` of 300 deploying suggests it is (inferred).

### The Oracle machine

From `infra/oracle/README.md`: a `VM.Standard.E2.1.Micro`, one OCPU seen as two vCPUs, 1 GB, no swap, Ubuntu 24.04, in Stockholm. Read-only commands over the SSH access the README grants (`nproc`, `uname -m`, `lscpu`, `free -m`, `uptime`, `df -h`) gave: 2 CPUs that are the two threads of one core of an AMD EPYC 7551, under KVM, with AVX2; 954 MB of memory, 562 MB available; a load average of 0.00 after 140 days up; 40 GB of disk free; Node 24.21.

Oracle's [Always Free page](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) gives that shape "1/8th of an OCPU with the ability to use additional CPU resources". The same page:

- A tenancy may hold two such micro instances.
- The Arm allowance is 1,500 OCPU hours and 9,000 GB hours a month, which it equates to 2 OCPUs and 12 GB. `what-is-missed.md`'s four cores and 24 GB is the old figure.
- Free instances are created in the home region, may be refused for lack of capacity, and may be reclaimed when idle.

An Arm OCPU is one whole hardware thread of an Ampere Altra at 3.0 GHz ([shapes](https://docs.oracle.com/en-us/iaas/Content/Compute/References/computeshapes.htm)). What this tenancy already holds, and whether Stockholm has Arm capacity, is a read with the `oci` CLI that was not made.

### Other free places

| Place | Why not |
|---|---|
| Cloudflare Workers, free | 10 ms of CPU a request ([limits](https://developers.cloudflare.com/workers/platform/limits/)) |
| Supabase Edge Functions | 2 s of CPU a worker ([limits](https://supabase.com/docs/guides/functions/limits)) |
| GitHub Actions | its terms bar use as part of a serverless application ([terms](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features)) |
| Google Cloud's free VM | one e2-micro in US regions, behind a billing account ([free tier](https://docs.cloud.google.com/free/docs/free-cloud-features)) |
| Vercel Daemons, beta | a container of ours with 5 CPU hours and 420 GB-hours a month of its own, which takes no inbound traffic; passing it stops only the daemons ([limits](https://vercel.com/docs/daemons/limits)). Another small monthly budget |

## What a turn and a game cost on Vercel

Measured, on a GitHub runner's core, natively (`lookahead-v1.md`, "22 read" and "32 read"): learned-v4's turn has a mean of 1.91 s, a median of 0.9 s, nine in ten under 5.0 s and a longest of 50 s. The six-rollout bot's has 6.5 s, 4.1 s, 14.8 s and 139 s. In Node the WebAssembly module took 2.52 times the native build at two rollouts and 2.00 times at six, on the laptop, over five turns each ("Milestone 4").

| A turn, inferred | learned-v4 | Six rollouts |
|---|---|---|
| WebAssembly, as the route runs it | mean 4.8 s, nine in ten under 13 s, longest about 2 min | mean 13 s, median 8 s, nine in ten under 30 s, longest about 4.6 min |
| Native | mean 1.9 s | mean 6.5 s |

A searcher's seat takes 72 turns a game (4,298 turns over 60 five-player bot tables; "The turn's bound"). So a seat costs about 5.8 minutes of CPU a game for learned-v4 and 15.6 for six rollouts in WebAssembly, and 2.3 and 7.8 natively. Games that fit in the four hours, if nothing else drew on them:

| Searching bots at the table | learned-v4, WebAssembly | Six rollouts, WebAssembly | learned-v4, native | Six rollouts, native |
|---|---|---|---|---|
| 1 | 41 | 15 | 104 | 30 |
| 2 | 20 | 7 | 52 | 15 |
| 3 | 13 | 5 | 34 | 10 |
| 5 | 8 | 3 | 20 | 6 |

`lookahead-v1.md`'s sixteen games and five are this arithmetic at 60 turns a seat. It rests on three things nobody has measured: that a Vercel vCPU works as fast as a runner's core, that a game with a person in it has as many bot turns as a bot table, and how many games are played. The lobby's picker starts on the strongest bot, so a table of the heaviest is the default.

**The duration limit is not in the way.** The route's drive hands on after 150 s, checked between decisions, so one decision has 150 s. A search is bounded at 606 rows of the net for learned-v4 and 1,818 for six rollouts. At the laptop's rate in WebAssembly, about 7.5 ms a row ("Milestone 4"), the dearest decisions take about 4 s and 14 s (inferred). A long turn spans drives.

**One risk no page settles:** a search is one synchronous call, so another request sent to the same instance waits behind it.

## When the allowance runs out

Passing an included limit is one cause of a pause. Vercel's pages say it can pause a Hobby team that passes one, that it notifies a team whose usage stands out, and that it reaches out first where it can ([fair use](https://vercel.com/docs/limits/fair-use-guidelines), [notifications](https://vercel.com/docs/notifications)). A paused team has every deployment paused: every project on it, so the whole of Novelty World, answers `503 DEPLOYMENT_PAUSED`. The team waits until 30 days have passed, and then stays paused until the owner asks support or moves to Pro ([Fluid compute pricing](https://vercel.com/docs/functions/usage-and-pricing)).

**Where the real usage is read:**

- **Usage**, in the dashboard's sidebar: a chart for each metric, broken down by project. `vercel billing usage --since 30d --group-by project` prints the same ([manage usage](https://vercel.com/docs/pricing/manage-and-optimize-usage)).
- **Observability, Functions**: Active CPU and invocations by route, so `/api/risk` alone.
- **The database**: `risk_games` holds each game's seats, and `risk_moves` who gave each answer, so games a month, bot seats and bot turns are a read-only count.

A game with a searching bot, its Active CPU on `/api/risk` divided by that bot's turns in `risk_moves`, is the true cost of a turn there.

## The options

### 1. Vercel as it is, six rollouts included

- **Build:** the seat alone, as learned-v4's branch has it (`claude/risk-learned-v4-seat`): a bot folder, the roster, two frozen games, a provisional Elo. The crate resolves a tuned label, so the module that exists should already answer the six-rollout bot (inferred from `native/src/bots/mod.rs`, not run). About 4 hours, and its gauntlets' machine time.
- **Keeps** one writer and named answers as they are. No new timer and no fallback. The Oracle machine plays no part.
- **Identical moves:** the module the frozen tests ask is the module that plays.
- **A player waits** the times above. Each decision is written as it lands, and a bot's turn already takes about twenty seconds to play back at the default speed (`CLAUDE.md`), so most of a turn's compute hides inside its playback (inferred). The slowest tenth are felt.
- **Goes wrong:** the allowance, above.

A cheaper bot is a different bot. Two rollouts miss the bar in numbers, and a small net for rollouts or raced rollouts are untested predictions in `what-is-missed.md`.

### 2. Vercel, natively in Rust

**The WebAssembly build is not leaving much unused.** It is built at the crate's release profile (level 3, fat LTO, one codegen unit), and the net's kernel is compiled with WebAssembly's SIMD. That SIMD is 128 bits wide, where AVX2 is 256: natively a row costs 56.5 million instructions at four lanes a register and 38.0 million at eight (`lookahead-v1.md`, milestone 1). So about 1.5 of the measured 2.0 to 2.5 is the register's width (inferred: the WebAssembly kernel is the four-lane one), which no WebAssembly build closes, and relaxed SIMD's fused multiply-add would give up the same bits. Untried: a `wasm-opt` pass, which `seat-module.mjs` doesn't run, and a profile of the allocator. Expect a few percent (inferred); `turn-cost.mjs` is the tool that would time it.

**Native runs on the free plan two ways:**

- **An executable beside the route.** The crate built for Linux, shipped in the route's bundle through Next's `outputFileTracingIncludes`, started once an instance, and asked through `risk-native bots-serve`, which the harness's native seat already uses. Vercel's own limits page starts a bundled Chromium from a function this way, and Next's bundled docs list native addons among the packages it leaves external.
- **A Rust function.** A handler of ours calling the crate, which the route awaits. It is beta, compiles the crate on every deployment, caps a request at 4.5 MB where a request carries the seat's whole history, and no page says how it sits beside a Next.js app.

For either:

- **Build:** the drive awaits a seat's player (`online/server.ts`, `online/seat-players.ts`), an adapter in `online/`, and a seam for tests. About 10 to 14 hours. A function's architecture is read first (`process.arch`); whether its CPU has AVX2 decides how much of the gain arrives, and the crate picks at run time with the same bits.
- **Saves** half to three fifths of the CPU a turn: the native columns above.
- **Keeps** one writer and named answers. No timer; a child that exits is an event, and fails loudly.
- **Identical moves:** the hard part. The frozen tests run on the laptop and can't load a Linux build, so they keep asking the WebAssembly module while another build plays. That is held by a check on Linux that asks the native build every decision of the frozen games, and made true by construction only when the crate computes `pow` itself, which today is the platform's and can differ in the last bit (`lookahead-v1.md`, "What seating it would take").

### 3. The player's device

A bot's move is asked of the pages at its table. Clients are trusted, so there is nothing to verify.

- **Which device computes:** every open page at the table. Each builds the bot's input as the server's drive does (`online/drive-input.ts`, from the row and the move log, both readable) and asks the bot in a Web Worker: the bot's own function, which has no server-only dependencies. The bot is deterministic, so they all compute one move, and the table plays at the speed of its fastest open device. A page that hears the decision answered drops its work and starts on the next.
- **Overlapping reports:** ordered by the route as answers are now. The first report of a decision lands; a later one repeats it and is accepted as it is. No claim and no timer.
- **When no device is there:** the game waits at the bot's decision, whole in its row. The next page to open it computes on, so bots play while someone watches. A server fallback would need a clock to know nobody is coming, and is not proposed. An always-on page of ours (option 5's worker) would fill the gap through the same route operation.
- **Build:** a worker and its manager in the client store, one route operation for a reported bot move, the drive stopping at a device bot's seat, a mark in the roster, unit tests through seams and one real-page test. About 18 to 24 hours.
- **Identical moves:** the same function and bytes the frozen tests ask. Chromium is checked (`turn-cost.mjs`); WebKit, which every iPad runs, is not.
- **A player waits** about 7.7 s a six-rollout turn on the laptop (4.19 s natively times 1.84 in a browser worker, "Milestone 4"). A phone is unmeasured, and a long game of several bots is an hour or more of one phone core (inferred from the turns and times above).
- **Goes wrong:** a first download of the 5.7 MB module; a hidden or locked phone page stops computing; several open devices each spend the work.

### 4. A compute service or a worker on the relay's machine

Off the list. Its two CPUs are one core's two threads, an eighth of that core is all the instance is promised, and it has 1 GB with no swap. Pinning the bot to the other thread shares the relay's own core. A hard quota caps how much the bot runs, not when, and the instance's CPU is one pool for both. No setting shows the relay untouched, so nothing is benched there either.

### 5. A separate free Oracle instance

An Arm instance of two OCPUs, or the second micro. It shares no CPU or memory with the relay's instance, and must not be reached through the relay's Caddy. Two forms:

- **The route awaits a service.** The same module under Node, behind its own name, certificate and key. The route sends the request `decide_once` reads and a hash of the module; the service refuses a module it doesn't hold. About 16 to 20 hours, and a DNS record the owner adds.
- **A worker hears rows** and reports through the route operation a device uses, with no inbound port. About 18 to 22 hours, less once option 3 exists. A subscription that stops hearing, Risk's open bug, would stall a game with nothing but polling to notice.

For either:

- **Keeps** one writer and named answers.
- **Timer or fallback:** a refused connection is an event. A silent host is ended by the function's own limit, loudly. No fallback: computing on Vercel instead spends what the instance exists to spare.
- **When it is down:** a game waits on its bot until a page's nudge finds it back.
- **Identical moves:** by construction, the same bytes as the frozen tests.
- **A player waits:** unmeasured. An Arm core is inferred slower than the laptop, and a micro held to its eighth would take minutes.

## Bench plan

**First, and free: read Vercel.** The three readings under "Where the real usage is read". They decide whether anything below is needed.

**The Oracle bench**, for approval as one action, and only if option 5 is wanted. It creates one free instance beside the relay's, times recorded turns on it and deletes it. Nothing runs on the relay's machine. Commands are from `src/projects/risk/`, `risk-native` being the crate's release build.

1. On the laptop, one core for a few minutes through the machine's budget (`cores:1`), record the six-rollout bot's turns:
   `risk-native lookahead-requests --bot 'lookahead-v1~{"turnSearches":16,"searchRows":1800}' --field 'lookahead-v1~{"weights":"d4-500","pick":"weigh-ends","skipMass":0}' --seed where-it-runs --players 5 --turns 1-150 --out requests.json`
2. Answer them on the laptop, for the reference answers and the laptop's time:
   `node native/wasm/host.mjs native/target/wasm-seat/wasm32-unknown-unknown/release/risk_native_wasm.wasm decide requests.json > laptop.json`
3. Read what the tenancy holds, then launch `VM.Standard.A1.Flex` at 2 OCPUs and 12 GB with Ubuntu 24.04 (`oci compute instance launch`); if Oracle has no capacity, a second `VM.Standard.E2.1.Micro`.
4. Unpack Node 24 from nodejs.org's tarball in the instance's home directory, checked against its SHA-256 as the README does, and copy over the module, `host.mjs` and `requests.json`.
5. There, twice: `time node host.mjs risk_native_wasm.wasm decide requests.json > answers.json`. On a micro, read `/proc/stat` before and after for the time stolen.
6. Compare `answers.json` with `laptop.json`, then terminate the instance.

It reads seconds a turn (the time over the file's turns), rows of the net a second, and whether the two machines answer alike. Predictions: the answers are identical (95%); an Arm core takes 1.8 to 3 times the laptop's time on the file (60%); a micro spends over half its time stolen within ten minutes (60%). A mean turn under the playback's twenty seconds says the instance can carry the seat.

**A phone's turn**, before option 3 is built on it: a page that answers the same file in a Web Worker, as `turn-cost.mjs` does in Chromium, opened on a four-year-old phone and on an iPad. That page is a small tool, not yet written.

## Recommendation

1. **Build nothing yet.** Read the usage, the route's Active CPU and the games played.
2. **If the games played sit well inside the table above, seat on Vercel as it is**, when the owner rules to seat. The first build step is the seat itself, about 4 hours and its gauntlets. One game then gives the true cost of a turn, and every inference here gives way to it.
3. **If the need is within about twice the allowance, go native on Vercel**: Rust at full speed, bots that play with nobody watching, no machine to run. The executable beside the route, with the crate's own `pow` settled before its games are frozen.
4. **If it is more than that, the player's device**, after a phone's turn is timed. It ends the server's cost for good, and a worker of ours can join it later.
5. **A separate Oracle instance last**: a machine to run, for a core slower than the laptop. Never the relay's machine.
