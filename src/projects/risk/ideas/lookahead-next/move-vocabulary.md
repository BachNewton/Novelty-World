# The vocabulary of moves: what the net can't say, and whether the search should say it

A second reader's proposal on offering the search moves outside net-v1's vocabulary. No reading has tested any of it: every prediction below is a guess with its confidence.

## What a person can do that the net can't say in one step

From `contract.ts`, `RULES.md` and `bots/net-v1/actions.ts`.

| Move | The net says | A person also has | By chaining |
|---|---|---|---|
| Place | all, half or one of what is left | any count | Any split, in 2 to n decisions |
| A blitz's stop | 1, or half the source | any number | Single battles: a decision each, on fair dice, without Balanced Blitz's odds for the favourite (`COMBAT-8`) |
| A battle's dice | the most | fewer, lowering the least move-in (`COMBAT-6`) | No |
| Move-in | least, half way, most | any count between | No: one decision a capture |
| Fortify | all, half | any count | No: one fortify a turn (`FORT-1`) |
| Trade | the rule's set and bonus territory | any set, any pictured territory owned | No (whether to trade is sayable) |

Chaining also costs the bounded seat its search: `acts_this_turn` counts every placement and battle against the turn's 16 searches, so a turn placed in ones or fought battle by battle reaches its later attacks unsearched (the tally's `late`).

## Which gaps a strong player's results depend on

1. **Move-in.** Unreachable, asked at every capture, and compounding along a chain of captures, where each split sets the force for the next. The buckets give a spearhead of the least (3 after a blitz), half or everything. Missing is "all but a garrison": sortie from a border that guards a bonus and leave four to hold it. The nearest sayable moves give the border away or halve the attack, and the turn's one fortify can't be counted on to repair it.
2. **A blitz's stop.** The buckets couldn't express 46% of rule-v7.1's attacks (`learned-bot.md`). But Balanced Blitz makes the stop an input to the odds: armies held back lower the chance and the reshaping lowers it again, so a favourite's best stop is nearly always 1, and its bad tail is trimmed anyway. The stop matters in fights near even, which a strong player seldom blitzes.
3. **The rest are small.** Fortify: "all" is usually right. The trade: two armies on the right front every few turns. Placement: reachable, at a cost in search slots. Fewer dice: two armies kept back on a card capture, for about an army's worse odds.

Against the whole list: the net's best moves differ by less than a rollout's noise (0.065 against gaps rarely over 0.02), six candidates read level with three, and finer amounts are closer neighbours than the buckets. Reading 29 (move-ins and fortifies searched, 34.4% beside 35.9%) doesn't close move-ins: at two rollouts it would have read level whether better amounts exist or not.

## Letting the search propose them

The candidates in `lookahead_v1/mod.rs` are already engine moves played into worlds, so an unsayable move is one more entry. What breaks:

- **The continuation can't follow through.** A garrison of exactly four pays when the rest of the turn uses the spearhead well. The rollout plays the rest by sampling the net's buckets, so a precise move is valued under an imprecise self, and the search leans to moves that need no follow-up.
- **The best of many noisy means.** More near-equal candidates clear the margin by chance more often, and each such overrule swaps the net's prior for noise. (The positions are not strange to the net: dice already leave every army count on the board.)
- **Cost.** Each candidate is R rollouts, and move-ins become a searched kind inside 16 searches a turn.

So offer few, chosen by the board: at a move-in, "all but g" for g the largest enemy stack beside the source, and half of g; at a blitz, the stop that leaves g. An overrule is real if it survives fresh streams: score the pick and the best sayable move again on 48 independent rollouts. A confirmed gain near zero is noise.

## The cheapest test: an amount curve, no games

The search's 2.63 thousandths of a game's score a decision buys about 16 points alone among four, and move-ins are a fraction of its decisions, so even 1.0 a move-in is 1 to 2 points: under a third of a seat's step, which the skill says is not worth a night of games. The question is about single decisions, so fixed positions answer it.

First, free: in t4c-a, the share of the search's gain carried by overrules that change only the amount (predicted under a quarter, 60%), and `late` by kind in existing tallies.

Then the curve: about 6,000 decisions of each kind from t4c's games (move-ins with a range of 6 or more, blitzes, fortifies), eight spread amounts at 48 rollouts on common random numbers, the best chosen on half the rollouts and scored on the other half. Read the best unsayable amount's gain over the best sayable. About 48 million rows a kind, half an hour of the eGPU at `bulk.py`'s rate once its candidates can be engine moves; it resolves about 0.5 thousandths.

Predictions: 0.5 or more at move-ins, 45%; at a blitz's stop, 25%; at fortifies, 10%. Under 0.5 on every kind closes the idea without a game. If a game arm is ever run: 1 to 2 points alone (55% within 3 of its control); 2 points needs about 4,500 games an arm, where 515 resolve 6.

## Adding it to the net without starting over

It is built: the trainer's exact space (`Net(actions="exact")`, `net-v2`), the same main choices and one head scoring up to 48 whole moves. It is not in the crate. Its record is a warning: imit-x's agreement with the teacher's attacks rose 33 points and the copy played little better.

To move t4c onto it: keep t4c's trunk, main and value heads; fit a fresh exact head, trunk frozen, to put t4c's bucket probabilities on the slots its buckets decode to. Neutral means the same first choice at 99% of decisions and par alone among four t4c. Then train the head toward recorded searches that include unsayable candidates, as the plan's step 4 does for the buckets.

What could go wrong: the trunk may not carry exact counts (unfreeze the last block, pulled to the old policy and value); 48 slots make sampled play diffuse, and rollouts sample; the search's likeliest three amounts become three neighbours, so its candidates must be spread by rule.

Cheapest reading that it worked: the raw net alone among four raw t4c, 2,048 games beside a control on the same deals (resolves about 2.5 points). Predicted under 2 points, 70%.

## What the idea misses

- **The unit of search is one step.** Whole plans as candidates (the reinforce phase entire; an assault through its move-in) differ by more than noise where single steps don't, and need less of the net's follow-through. rule-v7's plan search at the turn's start was about 150 Elo a seat over v6. Predicted the larger lever, 55%; at 6 points, 515 games an arm reads it.
- **The searcher's own seat samples in rollouts**, though at the table it plays its first choice with a search. I found no reading of it. One knob; predicted 1 to 3 points, 45%; about 2,000 games an arm.
- **Opponent identity and the trade rule**: smaller. The gain didn't lean on the opponents modelled against rule-v7.1; people are unread.
