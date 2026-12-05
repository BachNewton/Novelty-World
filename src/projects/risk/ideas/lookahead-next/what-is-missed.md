# What the lookahead plan misses

An outside reviewer's proposals for the learned bot's next steps, ranked by expected value for cost; no reading has tested any of them, and each carries its prediction.

## 1. The seat was never asked to finish a won game

learned-v3 held won games for dozens of turns because a win scores +1 whenever it comes; learned-v3.1's fix was its pick, weighing a phase's end against acting. learned-v4 plays the other pick: `Knobs::learned_v4` keeps the plain label's `argmax`, on a net trained to the same score. The search can't help: in a won game every candidate's mean is near +1, none beats the first choice by the margin, and the first choice is played. The bar's "its games end" is a cap rate at bot tables, which can't see a bot that takes twenty turns over a won game: a person found that one. `risk:closeout`, the tool built for it, appears nowhere in the bot's doc or the log.

- **Reading** (minutes): `risk:closeout` with learned-v4 in the winner's seat from the two logged positions, where learned-v3.1 took 12 and 7 of its turns and learned-v3 28 and 20. Prediction: 15 or more from at least one (65%).
- **Read**: 13 of its turns from VWAC at 66 and 8 from V5DH at 128, level with learned-v3.1's 12 and 7. The prediction failed: it does not sit, and the seat keeps its pick.
- **If it sits**: the seat is `"pick":"weigh-ends"`, a bot none of the bar's readings played, read level with the measured one on paired deals in the crate before anything is built around it. Prediction: level in both mixtures (75%).
- **Past the clock**, where a long online game goes and the bot plays unsearched: the seat with its own `cap` at 100 under the harness's 600, read last. Prediction: within 5 points of the seat's own share (55%).

## 2. A bot worker of ours, before any player's device

The device plan's hard parts come from the device being a stranger's: a fallback when no tab is open, a phone that takes minutes, and a device that may answer any legal move for a bot, since the server can only know a move is the bot's by computing it. A process of ours on an always-on machine has none of them. It plays the native build (half the WebAssembly cost) and answers through the route as a device would, so a browser worker can still follow.

The Oracle machine that runs the relay is small: one OCPU, 1 GB, a shape Oracle describes as bursting from a fraction of a core (not verified there). Oracle's free tier has also offered an Arm shape of up to four cores and 24 GB; whether this account can have one is a check with the `oci` CLI.

- **Reading**: the crate's bench on the machine in rows a second, and the six-rollout bot's recorded turns answered there. Prediction: on the present machine a turn averages over 20 s (60%); on a free Arm core, under 10 s (70%). Either plays a game where a person's own timer is 90 s.
- **If a device is still built**: time the module on a four-year-old phone first (prediction: a six-rollout turn averages over 25 s, 70%), and accept that a device can lie for a bot, since a person's Elo already lives on their own device.

## 3. A small net for the rollouts' play

A searched decision costs about 374 rows at three candidates by six rollouts: about 20 a copy, one of them the leaf. So some 95% of the work is every seat's sampled play inside rollouts, all through the full net. The search wins against rule-v7.1, whose play its rollouts never model, so that play need not be exact. A net of half the width and depth costs about an eighth a row in the net's arithmetic (the engine's share of a row is counted first). Fitted to t4c's sampled play, minutes of the eGPU, with the full net kept for candidates and leaf, it makes six rollouts cheaper than learned-v4's two.

- **Reading**: the bounded six-rollout bot with the small net in its rollouts, on the deals of predictions 32 and 33. Prediction: 36% or more alone and 91% or more in numbers at under a third of the multiply-adds (50%).
- Not worth a reading before this: ending rollouts sooner (read out, the `turn` leaf), int8 weights and WebGPU (the same-bits rule given up for less), threads (cross-origin isolation).

## 4. Rollouts raced, not fixed

In numbers the rollouts count because they cut noise, and a twentieth of the decisions hold three quarters of the gain. Two rollouts a candidate, then more only for the top two and only where their gap is inside its noise. It is simpler than the planned tree and is read first.

- Prediction: 91% or more in numbers at under 1.6 times learned-v4's rows (45%).

## 5. The ruler: nearer to people

A person in the lobby sits alone among copies of the bot: the "in numbers" table seen from the lone seat. So that is the mixture a person feels, and its lone seat should hold the strongest stand-in for a person there is. Today it holds the bot being replaced, and the outside check (rule-v7.1, 104 of 105) is saturated. A mixed table of seated bots would add little.

- **Cheapest**: the expert's logged games against learned bots (`risk:export`). Replay them with the person's own move added as a candidate at a long search, and count how often the search prefers it to the net's three. It plays no games and says whether "candidates that are different ideas" should be people's ideas. Prediction: in a game the person won, a third or more of their attacks are outside the bot's three candidates (55%).
- **Next**: one seat at 24 rollouts among four copies of the seat's bot, which reads how much a stronger player takes from the table. Prediction: under 27%, par 20% (60%).
- **Then**: the exploiter the doc leaves unread (S2), and a bar that names the expert's own share at tables of the new seat, so every game played counts.

## 6. Drop, or change

- **Six rollouts alone at 3, 4 and 6 players**: two rollouts were worse at no table and rollouts barely move that mixture (90% worse at none). Read it in numbers only.
- **learned-v4 against rule-v7.1 at 6 players**: no outcome changes anything.
- **The small teaching fit as written**: 2,048 games resolve about 3 points, the head gained 1.6, the targets are six noisy rollouts, and its stated consequence closes the teacher. It most likely reads level (65%) and would close the line's main lever on a test that could not see it. Give it targets from a long search on the decisions that hold the gain and a paired reading that sees 2 points, or let it close nothing.
