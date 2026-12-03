# The ruler: reading a night's gain

A learner is steered by its evaluation. An evaluation that can't resolve one night's gain turns every decision after it into a coin flip, and a "plateau" read on such a ruler says nothing: it may be a ceiling, a floor, noise, or real, and each needs a different response. Both of this repo's learned-bot efforts spent nights reading the wrong ruler before anything else was wrong: one judged itself on six games against the weakest opponent (0% at every reading, a floor), the other on opponents far below its target (70 to 90% wins, a ceiling) and on ladders among its own checkpoints that moved by 70 Elo when the field changed. Build the ruler first, cost it, and prove it reads before training on it.

## What one reading is

- **A number with its error.** Every reading carries an interval, and a gain is visible in one reading only when it is about twice the interval; smaller gains need several readings in the same direction. Decide the size of a reading from the gain a night is expected to bring, never from a round number. For a win share the standard error is √(p(1−p)/N):

  | Games per reading | 95% interval at p = 0.5 | at p = 0.2 |
  |---|---|---|
  | 256 | ± 6 points | ± 5 |
  | 1,024 | ± 3 | ± 2.5 |
  | 4,096 | ± 1.5 | ± 1.25 |

  For a held-out loss or accuracy, the interval comes from the held-out set's size the same way, and from bootstrapping over the unit that leaks (games, speakers).
- **What a reading can see.** Two readings of N games each differ by chance by about 1.4 times one reading's interval, and two seeds of one recipe differ by their own spread on top. So before a change is run, work out the smallest gain the comparison could show: at 4,096 games a side with a seed spread of a point or two, about three points of win share, 25 to 30 Elo a seat at a five-player table. A change expected to gain less than that can't be read by one run a side, whatever it does: give it more seeds and more games, read it on fixed positions (below), or don't run it. And set that beside the bar that matters to the goal: a line whose next step has to be 150 Elo is not moved by changes that would be a triumph at 30.
- **The same cases for every checkpoint.** Evaluate every checkpoint of a run on the same held-out set, the same deals and seat rotations. Two policies that differ a little behave the same on most cases, so their difference on common cases has far less variance than two independent samples would, and a run's curve stops jumping with the dice. Within one run this is the difference between a readable curve and a scatter.
- **The metric is the goal, not a proxy of it.** Win share, not finishing order (outlasting isn't winning, and a placement reward produced a bot that outlasted and almost never won); the task's error, not the training loss; the listener's preference, not the recognizer's score. Proxies screen; the goal's metric decides.

## Rulers by problem class

- **A game policy:** the candidate's win share against par (k of n seats), decisive games only, the capped rate beside it; Elo per seat through the Luce model so tables of different sizes share a scale (a 30% share alone at a five-player table is about +93 Elo a seat; the shared bot-lab does this conversion). At three or more seats, both mixtures (one candidate among copies of the opponent, and one opponent among copies of the candidate), since they measure different things and disagree; at two, seat swap on common deals. The policy that is read is the policy that will play: a net that samples and the same net playing its most likely move are two bots; a search bot at two budgets is two bots.
- **A two-player hidden-information policy:** exploitability, the value a best response gains against the frozen strategy (exact on a small abstraction, a trained best response on a large game), with win share against fixed bots secondary. The shipped policy is the averaged or mixed strategy and it samples; read it sampling, never its argmax, which is exploitable however well it scores against a fixed bot.
- **A predictor:** held-out loss and the task's own metric, split by the unit that leaks; calibration (log loss or Brier against the prior's; a reliability plot), because a confident wrong predictor is worse than a vague one; the baseline model's number beside it on the same split.
- **A judge or evaluator:** agreement with the real judge on held-out cases, and a check that it transfers: an evaluator fitted on one population is tested on another before it is trusted.
- **Generated content:** blind pairwise preference by the people it is for, on a fixed set of prompts, enough pairs that the preference's interval excludes a coin flip; proxies (a recognizer's error, a similarity score) only once their agreement with the human verdicts is known. The owner's time is the scarce resource: the proxy screens, the owner decides.
- **A language-model component:** a scenario suite with pass-or-fail error scenarios and judgement scenarios whose answers are read as distributions, repeated runs per verdict, the model named with every decision; then real use, with people's flags.
- **A tuned system:** the objective on common random numbers, and then the real ruler of the thing tuned, since an optimizer's objective is a proxy that it will find the gaps in.

## The panel

For anything judged by opponents or by a benchmark set, the panel is what makes the reading meaningful.

- **Spanning the range, with the target in it.** A panel the candidate beats at 90% reads a ceiling: the share stops moving long before the bot stops improving, because almost any decision wins against such opponents. A panel of only the target reads a floor: 0% whether the gap is 50 Elo or 500. So the panel needs something the candidate beats, something near its level, and the target. When the candidate climbs past an opponent, add a stronger one and keep the old reading going so the curve stays comparable. A benchmark set for a predictor is the same: easy, medium and hard cases, because a set the model aces has stopped reading.
- **Fixed means fixed.** A panel of the run's own snapshots moves as the run does, and a ladder among checkpoints measures the field it was fitted on, not progress. Progress is read on the fixed panel only; ladders among checkpoints are read within one ladder.
- **The panel must predict the judge.** The fast reading used during training is a proxy for the judge that ships the result (the harness's gauntlet, the blind listening test, real use). Before trusting the proxy, evaluate several checkpoints both ways and check that the proxy orders them as the judge does. In Risk, strength among networks, strength against the yardstick bots and strength against the target all parted ways; the proxy that predicts the judge is the one to keep.

## Readings on fixed positions

A game's result is one bit after a thousand decisions and a great deal of luck, so a ruler made of games needs thousands of them to see a small difference. Many questions are about decisions, and those are read far faster on a fixed set of positions:

- **The set.** A few hundred to a few thousand positions drawn from the play the question is about (the learner's own games, the games against the target), fixed, with whatever a decision's context needs kept with each.
- **The oracle.** For each position, the learner's choice and its alternatives scored by something far stronger and far less noisy than what is being judged: a search with dozens of rollouts a candidate where the method uses six, a teacher at a high budget, a label. Score it once and keep the scores; they are the set's answer key.
- **The reading.** What a policy, a search or a distilled net gives up against the key, per decision, with its interval by bootstrap over the games the positions came from; and the same reading of the oracle at the budget a method would use it at, which is the noise in that method's targets.
- **What it is for.** Sizing what is missing and of what kind (`diagnosis.md`); telling whether a search's choices are signal or noise before a night is spent recording them; reading whether a distilled net learned anything before it is read in games; ordering the settings of a search. Five hundred positions read in half an hour of CPU what three nights of game readings had left open.
- **What it is not.** The judge. The oracle shares the learner's value at its leaf and its model of the opponents, so a gain on the key is a gain in the oracle's terms. A change that reads well here is confirmed in games, on the panel and against opponents the oracle didn't model; one that reads nothing here is rarely worth the games.

## Reading, deciding, ranking

Three questions, three instruments:

- **Reading a run** (is this checkpoint better than the last?): the fixed panel at fixed size on common cases, every checkpoint, interval reported, plotted against samples trained, not hours. Keep-best by this reading. A change to the recipe is read against the spread between two seeds of the base recipe, not against one run of it: in reinforcement learning that spread is often larger than a night's expected gain, and a single-seed comparison reads it as a finding.
- **Deciding** (ship it, seat it, kill the line?): a sequential test at a stated margin (the harness's SPRT, a pair of one-sided tests) on training seeds and confirmed on holdout seeds; for a predictor, a held-out set never touched during development. A sequential test spends cases until the evidence decides, which is right for a yes or no and wrong for watching a curve.
- **Ranking a field** (where does it stand among all of them?): the Bradley–Terry ladder played to a precision. Its numbers hold within the field they were fitted on; non-transitivity is real (Monopoly's archive had a rock-paper-scissors cycle at its top), so a win against the previous best is never a crown. The crown gate is "better than the base and worse than no member of the panel".

## Health beside strength

A learner that games its objective shows it in these before the strength reading moves: the capped and stalled rate (a shaped run went from 0% to 68% capped in 25 iterations), mean episode length, mean place against win share, policy entropy (spreading out rather than sharpening), the training-versus-held-out gap, and what a replay or a sample of its outputs shows. Log all of them every iteration, read them every morning, and treat a jump as a finding.

A health number is only as good as what it is measured against. A value head is read against what really happened on fresh episodes, never only against the returns it was trained on, which are made of its own predictions; a policy's agreement with a teacher against the teacher's agreement with itself; any metric against what it would read if the thing it guards were broken. And how the bot plays its own games to their end is health too, watched in real games as well as on the panel: a net that reads strongest on the panel held won games for dozens of turns online, which the owner saw in play and no reading had.

## The daily contract

Every night ends with the panel reading of every checkpoint, the best checkpoint kept, and a verdict:

- **climbing**: the latest reading is above every earlier one by more than its interval;
- **flat**: the last three readings are within one interval of each other;
- **falling**: the latest is below the best by more than one interval, twice;
- **unsettled**: none of these. The readings moved further than flat allows but not far enough to call a direction. It is no reason to stop and no evidence of a gain; a sharper reading settles it. It is never reported as climbing (a run once slid from 20% to 14% while read as climbing, and was).

Flat for two readings' worth of the gain the plan predicted (two nights for a self-play run, an hour for a fine-tune) means the method is in question, not the learning rate: go to the diagnosis (`diagnosis.md`) before the next launch. Count progress in samples trained, never in hours: the laptop throttles and the eGPU drops out, so a night's work varies and a clock-based curve lies.

## What a run records

The run's folder keeps everything needed to read it cold: the exact arguments, the commit and a hash of the code it ran on, the machine, throughput per iteration, every training metric per iteration, every panel reading with its interval, the checkpoints and the kept best, stdout and stderr. The project's committed run log gets the summary when the run ends. A number that can't be traced to a run folder and a commit isn't evidence.
