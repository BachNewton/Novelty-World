# Teaching the net from its search: a second reading and the first experiment

A proposal from a second reader of `learned-bot.md`'s state page; no reading has tested anything proposed here. The figures re-derived are from `gpu/runs/readings/q1/`, `q2-t4c/` and `p84-head-picker/`, and `gpu/runs/distil/`.

## Do the conclusions follow?

The figures are as the page gives them: the pickers' wins, the controls', and both data curves to the digit. Two conclusions do not follow from them.

**"Nothing here has tried" a policy taught toward the search's pick.** e1, e2 and e2b are exactly that: `distil.py --target hard` (their `args.json` in `runs/distil/`), the policy to the pick and the value to the games' outcomes. e2 and e2b read 37.9% and 34.7% at their most likely move beside d0-300's 36.1%. Step 4 as worded repeats them. What has no run in the record is a target that knows the labels are noise: `distil.py --target completed-q` is written and tested and was never run.

**"1.6 points on t4c against 3.7 on d0-300, so proportion fails."** Each control is the raw net among four copies of itself: 20% by symmetry. One read 1.8 standard errors under and the other 2.0 over; pooled they read 20.05%. A picker less its control carries the control's sampling error whole unless shared deals cancel some, which nobody measured, and a picker that overrules a sixth of its decisions leaves the control's game within a turn. Against par the pickers are **+2.1 on d0-300 and +3.4 on t4c** (standard error 0.9 each): 3.2 points a thousandth of held-out gain on both nets, half the search's 6.6. So proportion holds between the nets. The head is still small: 2.7 points pooled, about 28 Elo, and at 0.18 thousandths a doubling, more data buys 0.6 points a doubling. The page's verdict on the head stands; its reason does not.

Other explanations of the size:

- **Shared deals do cancel error.** Check: rerun picker and control keeping each game's winner; their correlation says which reading to use. Minutes.
- **Positions off the recording's path** (every seat plays the search's pick; only the shorter games). Check: the head's held-out gain by turn number, and on decisions searched from raw-play games.
- **Labels mostly noise:** true, four overrules in five; it is why nothing should copy a pick.
- **Threshold chosen on held-out data:** ruled out; 0, 0.005 and 0.01 read 1.16, 1.07 and 0.94.

## What published practice does

AlphaZero and Expert Iteration train the policy toward the search's whole distribution, never its chosen move, and the value toward the game's outcome. With a few candidates and a few simulations there are no visit counts; Gumbel AlphaZero (Danihelka et al., 2022) covers that case: the net's own probabilities tilted by the candidates' estimated values. `completed-q` is that, with each gap first shrunk by its own standard error. In all of them one round is a small step, and strength comes from hundreds of rounds, each searching with the net the last one taught. So a head worth 28 Elo is not evidence against the method; a round that can't be put into the net, or a second round that adds nothing, would be. A round here is 550,000 decisions, two to three GPU hours; thirty hours a week are about ten.

## The smallest decisive experiment

The question: can one round's gain be put into t4c's own policy, where the next search would start from it?

The data is moving. A resumed run was writing shards to `t4c-a` while this was written (three between 12:16 and 12:37 on 5 December; 1,421 games ended, 1,007 playing), on 7 GB of the eGPU. Its drain brings in the long games the first fits lacked. The experiment names the shards it reads, and the head is fitted again on them first.

Two arms, both `distil.py --init` t4c with `--vf 0 --skipped-weight 1`, the same budget and seed:

- **A, no new code:** `--target completed-q` at its defaults.
- **B, one small tool:** `--target hard` on a copy of the recording whose pick is the q-head's (over 0.005), each game labelled by a head fitted without it (five folds, eleven seconds each). The head averages the noise across positions, so the policy copies a function, not a coin.

What holds the rest in place: the recording's skipped decisions (every kind the search doesn't search, and every confident one) train to t4c's own move, and the value head is not trained, since raw play never reads it.

**Read first on fixed positions, in minutes, by `distil.py`'s own final report:** each arm's most likely move on the held-out decisions, its paired gap over the first choice on the recorded rollouts (`value_in_sample`, unbiased for a net that never saw those games), in thousandths, beside the head's 1.07; how often it leaves the three candidates; its agreement with t4c on skipped decisions. **Then in games, only an arm at 0.8 or more:** raw, alone among four frozen t4c, cap 350, the picker's 2,048 deals and 2,048 fresh ones, read against par, with the picker and control on the same.

| Prediction | Confidence |
|---|---|
| A keeps under 0.5 held out: at its temperature a gap of 0.03 tilts a rival's odds by under a factor of two, which rarely overturns a first choice | 65% |
| B keeps 0.7 or more held out | 60% |
| B in games: 22% to 24.5% of 4,096, level with the head | 55% |
| Either arm clear of the head (over 25.5%) | 10% |

B level with the head: the loop closes, and the next run is round two (record on B's net, fit, put in, read). A second gain of half the first or more is expert iteration working; none closes the teacher. B well under the head: the policy can't hold what the q-head reads, and the head stays part of the policy. A level with B: no head is needed.

## Traps

- **Drift off the recording:** raw-play positions carry no labels. Read agreement with t4c on its own recorded play (`own.py`) before any game.
- **A value target that leaks:** candidates' means are t4c's own value at a leaf plus dice. Value is taught, once a taught net is searched, toward the outcomes the recording keeps.
- **The control's error:** par is the reference; the control only proves the table.
- **A rival's optimism:** the first choice's gap is exactly 0 and a rival's is noisy, so a low temperature tilts every rival up.
- **Selection:** settings are fixed before the run; `distil.py` keeps its checkpoint by agreement with the labels, never by the gain.

## What the list misses

- Record where the net plays: one seat searched among raw nets, playing its raw move.
- Spend rollouts where the gain is: 24 on the twentieth of decisions the head flags.
- The head inside the search, choosing which decisions get rollouts: a cheaper six-rollout turn.
