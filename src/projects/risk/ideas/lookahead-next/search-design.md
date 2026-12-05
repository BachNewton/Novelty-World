# The next lookahead: the search's design

A second reader's proposal for how `lookahead-v1`'s search should change. No reading has tested any of it; every number under "Experiments" is a prediction.

## What the code and the record say first

- **Candidates are ranked by the joint probability of (choice, amount)** (`lookahead_v1/mod.rs`). A choice with three amounts splits its mass three ways; ending the attack keeps all of its own. So one territory fills several slots and the end is over-ranked against any single attack: the weigh-ends flaw, in the candidate list. Six candidates did not test variety: its grid adds sizes of the same choices.
- **After the candidate's move the searcher's own seat samples the net**, so a placement is scored with a random remainder of its own turn behind it.
- **The gain is a few large gaps, not fine ordering.** One rollout's noise is 0.065 at the median on a gap rarely over 0.02, one rollout already reads 34.9%, and on the key a twentieth of the decisions hold three quarters of the gain. A flat budget spends most searches where nothing can be resolved.
- **In a won game every candidate should read near +1** (inferred from the code, unmeasured), so no gap clears the margin and a plain-argmax "end" is never overruled.

## Verdicts

1. **A different idea in each slot: keep.** Rank choices by their own probability, the amount summed out; one slot a choice; the phase's end always a candidate where legal; the amount the net's likeliest for that choice. It fails if the best move is rarely outside today's three, which experiment 2 shows without games.
2. **Placement as a whole board: keep, as a cut in cost.** Attacks carry 71% of the gain, so expect rows saved, not points. A form that needs no memory: candidates are "all on t" for the likeliest territories and "half on t, the rest on u" for the likeliest pairs, and the winner's first move is played. At a later placement of the same turn (the history shows one) the candidates are only "all the rest on t": two placement searches a turn at most.
3. **Moves the net can't say: drop for now**, except exact splits inside 2. Finer blitz stops and move-in counts differ by far less than the noise, and searching occupy and fortify read level (29).
4. **A recursive tree: change** to its one sound form, below.
5. **Weigh-ends as the first choice: keep, read first.** The knob exists.

## The trap in a tree

Inside one sampled world the dice, the hidden cards and the opponents' replies are fixed. A maximum over second-level branches taken there chooses with knowledge the bot will never have, and its average over worlds is too high (strategy fusion, in the literature on determinized search). Each branch's mean over worlds comes first, and only worlds that show the bot the same thing may be averaged together. After a placement all of them do, so mean-then-max is sound. After a battle each world shows a different result, each group is one world, and the maximum is clairvoyant.

Where it is sound it is still dear. The largest of three means of two rollouts is biased up by about 0.6 of a rollout's noise (0.04, twice the margin), and at equal cost a 3×3 tree at two worlds knows each first move less precisely than flat six. The bot searches again at its next decision anyway, so a tree adds only how much that later search helps one candidate more than another. The form worth a reading: complete placements, each with its likeliest opening attack, as flat candidates on shared worlds.

## What published programs do, and what fits

A rollout costs 29 rows, so a turn buys 13 to 100 of them. Trees with chance nodes (expectimax, sparse sampling, Stochastic MuZero) need many visits a node, and nothing past the root would get them. Open-loop search keeps statistics by action sequence, averaged over outcomes, so it never conditions on a result: sound under chance, here only as short fixed plans. Max-n, paranoid and best-reply search branch on opponents' moves, which this budget can't pay for; sampling opponents from the policy is max-n in expectation and stays. What fits is the method built for a handful of simulations a decision, Gumbel MuZero's root (Danihelka and others, 2022): candidates without repeats, the budget halved onto the survivors round by round, the prior added to the measured value in the final choice.

## The design I would build

One level, wider and spent by stakes, at learned-v4's mean cost:

- Candidates as in 1; at a turn's first placement, as in 2.
- In every rollout the searcher's own seat plays its first choice, not a sample, to the end of the turn under way.
- One world for every candidate, then the rest of the budget only where the first pass shows a gap worth resolving, on the first choice and its best challengers. A move is overruled on its paired difference against that difference's standard error.
- Where every mean is near a win, the weigh-ends choice plays.

## Experiments, in order

Four against one is the first ruler: at 87% a 515-game arm sees 4 points where alone it sees 6, and it is where the bar is missed, so it decides whether the seat needs the player's device. A gain of 3 points alone needs about 2,000 games an arm. 1 and 2 need no games. Each arm from 3 on is one change beside learned-v4 on its deals, 515 games, four against one.

| # | Reading | Prediction | Confidence |
|---|---|---|---|
| 1 | Count on 60 games' searches: three slots holding fewer than three choices | over half | 65% |
| 2 | On the key, 500 decisions, 8 distinct choices by 48 fresh worlds as the reference: best of three distinct over best of today's three | by a quarter of the search's 2.63 or more | 50% |
| 3 | `"pick":"weigh-ends"` | within 4 points of the seat; its won games a tenth shorter | 70%; 55% |
| 4 | Own first choice in rollouts | 89% or more | 40% |
| 5 | Distinct choices, the end always in | 89% or more | 35% |
| 6 | Budget by stakes at learned-v4's mean rows | 90% or more | 35% |
| 7 | Whole placements, rows counted | level within 4 points, a quarter fewer rows a turn | 55% |
| 8 | Placements with openings against flat, equal rows | ahead by 4 points | 15% |

2 can only kill: the key once put six candidates over three and games did not.

## Ideas the list misses, by gain for cost

1. **Budget by stakes** (6): the record's own finding, unused.
2. **The own seat's first choice in rollouts** (4): free, and less noise, where shared dice remove only a sixth of it.
3. **The end always a candidate** (5): free.
4. **Opponents sampled more sharply in rollouts**, as the real ones play: 20% for 4 points.

## Risks

- The record says this search's settings are spent on this net. Every arm may read level for one reason: the limit is the value's bias, which no candidate rule touches.
- Second-pass worlds chosen by a first-pass gap bias that gap up: the test counts only fresh worlds.
- Each change is worth 2 to 4 points at best, at the edge of what its reading resolves. All level means the search is closed and the net is the line.
- The predictions for 4 to 6 lean on in-numbers play rewarding less noise, as six rollouts did there; why it did is not known.
