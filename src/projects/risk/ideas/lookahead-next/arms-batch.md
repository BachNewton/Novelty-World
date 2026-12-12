# The next lookahead: the arms batch

The plan and the readings of one batch on GitHub Actions' runners: five changes to learned-v4's search, each played against learned-v4 itself at a 5-player table. It is step 3 of the line's plan (`learned-bot.md`, "What the next session does"). Every prediction below was written before a game of the batch was played; each reading is marked held or failed beside its prediction.

## Runs in flight

None started.

## The question

Which change to the search makes a bot **a seat's step better than learned-v4**, the seated best, and whether any ends its games sooner. A seat's step is about 150 Elo a seat (`learned-bot.md`, "A new seat is one a person would feel"): at a 5-player table, 37% of decisive games for one seat alone among four of the other bot, where par is 20%, and 90% for four seats against one, where par is 80%. Every earlier reading of the search was taken against learned-v3.1 (`lookahead-v1.md`); none was taken against learned-v4.

## The switches

The three search builds of `learned-bot.md`'s step 1 and the finishing switch are merged on `claude/lk-arms`. Each is a knob of the `lookahead-v1` label that is off unless the label names it, so a label is one change:

| Knob | Off | On |
|---|---|---|
| `candidates` | `grid`: the likeliest (choice, amount) cells, so one choice can fill several slots in different sizes | `ideas`: each slot a different main choice, at its own likeliest amount (`candidates.rs`) |
| `amounts` | false | a second round over the winning choice's other amounts, on the same worlds, its rows inside the search's bound |
| `placement` | `step`: a placement is searched a move at a time | `plan`: a placement's candidates are whole placements of every army left, the net's own and then every army on each of its next likeliest territories (`placement.rs`) |
| `tree` | 1 | 2: after a candidate with no dice in it, the searcher's next decision of the turn is a second choice point, wherever every world shows it the same board; a branch's mean over the worlds is taken before the best branch (`tree.rs`) |
| `finish` | false | a leaf's value is held to the range a real score has, and a candidate that won the game in every rollout is played |

Whole placements govern a placement's candidates, so the second round over amounts is skipped there. The two-level search keeps rollouts of its own, and a label that names it with whole placements, the second round or the finishing switch is refused: it isn't built with them.

**With every switch off the bot is learned-v4.** The crate's native build of the `learned-v4` label, played through the harness's native seam among greedy and GD's Stacker, makes the seated bot's game, the WebAssembly module's, move for move over its 559 decisions (`eval/native/seat-check-cli.ts`), and the crate's 153 tests pass on the merge.

## The arms

Each arm is learned-v4 with one change. learned-v4 is `lookahead-v1~{"r":2,"turnSearches":16,"searchRows":600}`: three candidates by two rollouts, at most 16 searches a turn and 600 rows of the net a search.

| Arm | Label | The change |
|---|---|---|
| six | `lookahead-v1~{"turnSearches":16,"searchRows":1800}` | six rollouts a candidate, a search's bound tripled with them: the bot `lookahead-v1.md`'s readings 32 and 33 played |
| finish | `lookahead-v1~{"r":2,"turnSearches":16,"searchRows":600,"finish":true}` | the finishing switch |
| ideas | `lookahead-v1~{"r":2,"turnSearches":16,"searchRows":600,"candidates":"ideas"}` | distinct candidates |
| sizes | `lookahead-v1~{"r":2,"turnSearches":16,"searchRows":1000,"candidates":"ideas","amounts":true}` | distinct candidates and the second round over amounts, a search's bound raised by the second round's share |
| plan | `lookahead-v1~{"r":2,"turnSearches":16,"searchRows":600,"placement":"plan"}` | whole placements |
| tree | `lookahead-v1~{"r":3,"tree":2,"turnSearches":16,"searchRows":1800}` | the two-level search at three rollouts, which costs about what six flat rollouts do |

## The tables

- **5 players, both mixtures**: the arm alone among four learned-v4, and four of the arm against one learned-v4. The lone seat is rotated through every seat of each deal.
- **The same deals for every arm**: seeds `lk-arms-1` to `lk-arms-28`, 140 games an arm a table.
- **Par is exact.** Five learned-v4 on a deal play one game whichever seat is called the lone one, so over a rotation the lone seat wins exactly one decided deal in five. An arm is read against par, 20% and 80%, with no control's sampling error beside it.
- **The mirror is played for its length**: five learned-v4 on `lk-arms-1` to `lk-arms-140`, the first 28 the arms' deals. It is what an arm's game length is read beside.

## What the batch can see

Intervals are Wilson's, 95%, on decisive games. An arm reads **better** when its interval is wholly above par, **worse** wholly below, **level** when it holds par. At 140 games:

| Table | Par | Reads better at | A seat's step | Chance a true step reads better | Chance a true half step (75 Elo a seat) reads better |
|---|---|---|---|---|---|
| Alone among four | 20% | 38 of 140, 27.1% | 37% | 99% | 62% (at 28%) |
| Four against one | 80% | 122 of 140, 87.1% | 90% | 89% | 28% (at 85%) |

So the batch answers its question, whether an arm is a seat's step, and it reads a gain under about 7 points as level: an arm's point is known to about 65 Elo a seat alone and 85 in numbers. Two arms are compared to about 10 points, so the batch orders no two arms that are closer. Twelve readings at 95% give a false better or worse about one batch in two, so an arm that reads better is read again on fresh seeds before it is believed.

Game length is each table's mean player-turns beside the mirror's, and the turns each label's won games ran after a seat first held two thirds of the board and after two seats were left, which `risk-native games` reports. The mirror's 140 games and a table's 140 see a difference of about a tenth in mean length.

## The games, counted

A game's cost is its player-turns by each seat's seconds a turn, on a runner's thread with its three siblings busy, which is how every figure here was taken:

- **A table of five learned-v4 runs 176 player-turns** (24 games in the crate, `lookahead-v1.md`, "Its games' length"); with every seat searching at six rollouts the GPU engine read 204.
- **learned-v4's turn takes 1.9 s on average, the six-rollout bot's 6.5 s** (`lookahead-v1.md`, "22 read", "32 read"): about 6 ms a row of the net, at 372 and 1,085 rows a turn.
- **An arm's rows a turn beside learned-v4's**, counted on the same five games (`risk-native lookahead-stats`, each arm alone among four raw nets, 120 turns, seeds `arms-rows`):

  | Arm | Rows a turn | Searched decisions a game | Overruled |
  |---|---|---|---|
  | learned-v4 | 453 | 66.4 | 36.7% |
  | six | 1,028 | 48.4 | 27.3% |
  | finish | 453 | 66.4 | 36.7% |
  | ideas | 385 | 58.4 | 34.2% |

  None of the five games ended inside 120 turns, and the finish arm played learned-v4's game in every one: its switch moved no decision before a game's end was in reach.

So a game at learned-v4's cost is about 350 thread-seconds, one with a six-rollout or tree seat alone about 520, and one with four of them about 1,060. A runner plays four threads, and each job builds the crate first, about five minutes.

| Run | Games | A game, thread-seconds | Machine-hours | Shards, each about |
|---|---|---|---|---|
| The mirror | 140 | 350 | 3.4 | 4, 51 min |
| finish, ideas, plan: each table | 140 | 350 | 3.4 | 4, 51 min |
| six, tree: alone | 140 | 520 | 5.1 | 7, 44 min |
| six, tree: four against one | 140 | 1,060 | 10.3 | 14, 44 min |
| sizes: alone | 140 | 385 | 3.7 | 4, 56 min |
| sizes: four against one | 140 | 490 | 4.8 | 7, 41 min |

That is 63 machine-hours of games and 81 jobs' builds, about 70 in all: three and a half hours on the account's twenty machines, three without the sizes arm. The runs are started in the order they matter (the mirror and six rollouts, the other arms four against one, then alone, the sizes arm last), so the sizes arm is the one that waits if the estimate is short. A shard writes its games when it ends and a job is cut at six hours, so every shard is sized to about an hour and has that margin six times over.

## Predictions

Written before the batch started. Shares are of decisive games.

| # | Arm | Prediction | Confidence |
|---|---|---|---|
| 1 | six | Four against one learned-v4: 85% or more | 45% |
| 2 | six | The same: 90% or more, a seat's step | 20% |
| 3 | six | Alone among four learned-v4: 25% or more | 20% |
| 4 | six | Its four-against-one table's mean length is within a tenth of the mirror's | 75% |
| 5 | finish | Both tables' intervals hold par | 80% |
| 6 | finish | Four against one, the games its side wins run fewer turns after a seat held two thirds of the board than the mirror's games do; and a fifth fewer or more | 65%; 25% |
| 7 | ideas | Four against one: 84% or more | 25% |
| 8 | ideas | Alone among four: 25% or more | 12% |
| 9 | ideas | Above par at the point in both tables | 35% |
| 10 | sizes | Four against one: at or above the ideas arm's point; and 84% or more | 50%; 25% |
| 11 | plan | Both tables' intervals hold par | 75% |
| 12 | plan | Four against one: 84% or more | 12% |
| 13 | tree | Four against one: 85% or more; and 90% or more | 20%; 7% |
| 14 | tree | Four against one, its point is under the six arm's | 60% |
| 15 | tree | Its four-against-one table runs longer than the six arm's | 55% |
| 16 | all | No arm reads a seat's step in both tables (37% alone and 90% four against one, at the point) | 93% |
| 17 | all | No arm reads better alone among four | 70% |
| 18 | all | At least one arm reads better four against one | 55% |

Where they come from:

- **Six rollouts.** Against learned-v3.1, six rollouts read 94.5% four against one where two read 87.4% on the same deals, and level alone (`lookahead-v1.md`, "32 read"); on the GPU engine against the raw net six and two read the same. If strength carried from one opponent to another, the first would put four of the six-rollout bot at about 91% against one learned-v4 and the lone one at 21%. It need not carry: the bot those four left with 5.5% is one that waits while searchers fight each other, and learned-v4 is a searcher. So 1 to 3 sit between the two readings.
- **Finish.** The switch acts only where a candidate ends the game inside its own rollouts, the last turn or two of a won game, so it should move no win share and little of a game's length. learned-v4 finishes the two logged won positions in 13 and 8 of its turns (`lookahead-v1.md`, "Where it stands"), and most of those turns are before any candidate can end the game.
- **Ideas.** The search-design reader gave 35% to distinct choices reading 89% or more four against one learned-v3.1, 2 to 3 points over learned-v4 there (`search-design.md`, experiment 5, whose design also keeps a phase's end among the candidates, which this build does not). That gain carried to this table is about 84%. Six candidates read level with three (`lookahead-v1.md`, 15 and 16), and with two rollouts an overrule made on noise now changes the idea and not only its size, so 7 is under the reader's.
- **Plan.** The reader gave 55% to level within 4 points at a quarter fewer rows a turn (`search-design.md`, experiment 7). The rows are counted above, before the batch; the win share is 11.
- **Tree.** The reader gave 15% to placements with openings reading 4 points ahead of a flat search at equal rows (`search-design.md`, experiment 8), a different form from this build. This one takes the best of a few branch means of three rollouts each, which reads high by about half a rollout's noise, and only a move with no dice in it is given branches: at an attack decision that is ending the attack, so the bias favours stopping. Hence 14 and 15.

## What follows

- **An arm reads a seat's step in both tables.** It is the candidate for the seat after learned-v4. Before its case goes to the owner it is read again on fresh seeds at 515 games a table, at the other table sizes and against learned-v3.1, and its turn is costed in rows on the machine that would carry it.
- **An arm reads a step four against one and not alone** (six rollouts is the likeliest). That is the half of the bar learned-v4 misses. For six rollouts it is the same finding against learned-v4 as against learned-v3.1, and what is left is where its turns run (`lookahead-v1.md`, "What seating it would take").
- **An arm reads better without reaching a step.** A gain to keep: it is read again at 515 games with every other arm that read better switched on beside it, since the switches combine.
- **Every arm reads level.** That rules out a seat's step from any one of these changes, and not a gain of a few points. The next seat is then not in the search's design, the line is the net (`learned-bot.md`, step 4), and no larger batch is run for a small gain until a new net changes what the search has to work with.
- **Six rollouts read level four against one.** The gain six rollouts showed against learned-v3.1 is then a gain against a bot that waits, not strength in general, and `lookahead-v1.md`'s "six rollouts is the seat's budget" is amended to say so.
- **Finish closes sooner at a level win share.** It goes into the next version: it costs no rows. If closing doesn't move, the rule fires too late in a game to matter, and a sooner win is the net's to learn.
- **The tree reads under six rollouts**, by more than the 10 points the two arms are compared to: the tree as built is not worth its rows. Any smaller difference leaves "a tree against repeats at equal cost" open at this size.
- **An arm's table ends a tenth sooner than the mirror's at a level win share.** By the owner's ruling it is the better bot, and its switch goes into the next version.

## Readings

None yet.
