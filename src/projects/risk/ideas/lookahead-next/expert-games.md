# People against the learned bots: what the logged games show

A reader's findings from every finished online game that seats a person and a learned bot, and the proposals they point to for the next bot. These are the games `what-is-missed.md` points to under "The ruler: nearer to people"; the test it proposes there, a person's own move offered to a long search as a candidate, was not run. Nothing here is decided and nothing is built. The counts were read once, by throwaway scripts that are not kept ("How it was read" says how, so a kept tool can repeat them); the lengths and windows are `risk:trace -- --online`'s. Everything said about learned-v4 comes from sixteen logged turns it was asked, never from a game: no finished game seats it. Sixteen games read nothing as a win share, so every general statement below is an inference from a few games, and is marked where it goes past what was counted.

People are named by their part, never by name: **the expert** is the person whose six games against rule bots are `vulture-v1.md`'s record; anyone else is **a person**. Tables are numbered in the order their rows were created, among the rows of `risk_games` that are over and seat both a person and a learned bot, so `risk:export` finds any of them again.

## In short

- **People have won 4 of the 16 tables, and none that ran past 64 player-turns.** The two wins against learned-v2 or later were at tables of three and six seats where people eliminated the learned seats by turns 17, 21 and 48. Every table that reached turn 78 went to a learned bot. The expert has won 1 of his 6.
- **The bots win by spending second.** A person's big attack was answered within a round by a sweep of 5 or more of that person's territories 8 times in 14, 7 of them by a learned bot. A learned bot's big attack was answered 3 times in 10, never by a person. Each long game ended the same way: a person spent a stack (on a kill, or out of patience), and the learned seat that had kept its own took the board.
- **The bots lose by folding and by not killing.** A learned seat that falls behind stacks its armies on one to five territories and stops attacking: it draws no cards, and at a fast table it is eliminated for nothing. And the learned bots pass over kills a person takes at once: 27 cheap kills were on offer to learned-v2 and learned-v3, and they took 5; of the 12 whose victim held four or five cards, 1.
- **learned-v4 decides as learned-v3.1 does at those moments.** It passes in 5 of 6 fold positions, strikes at all 3 strikes, and takes none of 7 kills on offer. At the one kill its predecessors make, a seat of 10 territories and 13 armies holding five cards, it keeps its own set, takes 9 of the 10 and ends its attack with the capture of the last, one army against its four, on offer.
- **The search's leaf pays for a place.** t4c was trained on the reward that scores second place 0, half way between the win and going out first (`gpu/runs/selfplay/t4c/args.json`, `"reward": "win"`), and learned-v4 plays the move that value likes best. Folding is what that score pays for. **Inferred**, and the cheapest thing here to test.
- **Its rollouts don't play a person.** The net's most likely move is the person's logged move at 39% (learned-v3.1's net) and 45% (t4c) of 920 decisions, where greedy is at 35%. vulture-v1 makes 62% of the expert's moves in his rule-bot games (`vulture-v1.md`).

## The record

Sixteen tables. "Turns" is player-turns, the engine's counter.

| # | Seats | Won by | Turns |
|---|---|---|---|
| 1 | two people, three learned-v1 | learned-v1 | 35 |
| 2 | two people, two learned-v1 | learned-v1 | 32 |
| 3 | two people, three learned-v1 | a person | 64 |
| 4 | the expert, a person, two learned-v2 | learned-v2 | 78 |
| 5 | the expert, a person, three learned-v2 | learned-v2 | 316 |
| 6 | a person, three learned-v1 | learned-v1 | 46 |
| 7 | two people, one learned-v3 | a person | 22 |
| 8 | the expert, two people, two learned-v3 | learned-v3 | 167 |
| 9 | a person, two learned-v1 | learned-v1 | 29 |
| 10 | a person, three learned-v1 | learned-v1 | 30 |
| 11 | a person, three learned-v1 | the person | 43 |
| 12 | a person, three learned-v2 | learned-v2 | 124 |
| 13 | the expert, three people, two learned-v3 | the expert | 54 |
| 14 | the expert, three learned-v3 | learned-v3 | 347 |
| 15 | a person, three learned-v3.1 | learned-v3.1 | 190 |
| 16 | the expert, a person, three learned-v3.1 | learned-v3.1 | 210 |

A person alone among learned-v2 or later bots is 0 of 3 (tables 12, 14, 15). Only those three are clean of the confound the rest carry: **people at one table fight each other**. Over the nine tables with learned-v2 or later, people took 29% of their captures from other people, who were 23% of their opponents; at table 4 the two people took 54 of their 96 captures from each other while a learned-v2 held Asia and Australia; and 4 of the 9 eliminations people made were of other people. Two of those four ended a game no learned seat was left in; the other two killers lost to a learned bot, one swept on the next bot turn (table 16) and one 34 turns later (table 8).

The six rule-bot games the expert won ran 37 to 98 turns (`vulture-v1.md`). So his wins, and every person's, are short games.

## How each long table was decided

- **Table 5 (316 turns).** A standoff from about turn 100: the board held 289 armies at turn 100, 413 at 150 and 740 at 300, and in turns 251 to 300 44% of all turns fought no battle (`risk:trace`). The expert sat at 4 to 8 territories and 35 to 40 armies from turn 194, beside seats with 85 to 150 armies to spare, and was eliminated at 216, on the turn he held five cards and had spent 22 of his 40 armies. The other person, once down to a single territory and then left alive for 35 turns on four territories and 14 to 39 armies, held Europe and Africa at every one of its turns from 258 to 298 and grew from 137 armies to 280, the largest seat by more than 100. The three learned-v2 took 32 turns in that stretch: 19 fought no battle, and none broke either continent. Then the person moved its garrisons into one stack of 145 in Asia to kill a learned seat. Before its next turn a learned-v2 holding 171 armies took 7 territories and both continents. The person killed anyway, spending 104 of 207 armies on a seat holding 126 for 3 cards, lost 7, 7 and 9 territories to three bot sweeps in the next seven turns, and was out ten turns after the kill. The winner was the learned-v2 that had passed on all six of its turns from 276 to 300 and kept 137 armies.
- **Table 14 (347 turns), the expert alone.** The board held 225 armies at turn 100, 528 at 200 and 802 at 300. The expert took a battle on 74 of his 87 turns and made 127 captures; the three learned-v3 took 92 from each other and 138 from him. His Europe was broken eleven times, each within a round or two of his completing it, so he lived on Africa's 3; the winner held Australia from the opening and Asia with it from about turn 160, for an income of 14 against his 6 or 7. One learned-v3, pushed off North America, passed on 38 of its 42 turns from 176 to 345 while its stack grew from 78 to 213, on a single territory for most of them; another passed on 46 of its 86 turns. From turn 160 only the expert broke the leader's Asia, paying 45, 21 and 12 armies for it. At turn 297 he marched his stack out of Africa, and the leader took Africa's bonus through a territory left with one army. At 301 he put all 92 on the leader's 73, won, swept seven more territories through Asia and Australia with what was left, and lost all of it to the leader's next turn. From there the leader, at 275 to 431 armies, left him alive for ten of its own turns on 9 to 11 territories and 11 to 43 armies, twice with five cards in his hand. The game ended when the one-territory seat threw its 213 at the other's 207.
- **Table 16 (210 turns).** The board stayed between 150 and 335 armies from turn 50 to 185. The winner sat in Australia on four territories for twelve turns running (79 to 123), fought no battle and drew no card, and grew from 29 armies to 97. The end took five turns: a person swept 9 territories; the winner's stack of 78 took 19, 13 of them that person's; the expert traded and took 13, eliminating that person for 3 cards; the other learned-v3.1, from a stack of 66 it had been holding, took 16, ten of them the expert's. He was out thirteen turns later.
- **Table 15 (190 turns), a person alone.** No standoff: 224 armies at turn 100 and 71 at 150. The person was level at turn 101 (16 territories, 68 armies, Europe and Africa). At 104 a learned-v3.1 traded and took ten of them. After that the board was nearly empty and every continent the person completed was broken within a round (on four bot turns from 136 to 146, each a sweep of 8 or 9 territories).
- **Table 12 (124 turns), a person alone.** The person spent 15 of 49 armies taking Asia and Australia at turn 59, lost 9 territories on the next bot turn, and was eliminated at 70 holding five cards, by a learned-v2 that traded a set to do it.
- **Tables 13 and 7, the wins.** At table 13 one learned-v3 was down to one territory by turn 18, placing 3 a turn on it and passing; the expert killed it at 21 for 2 cards. The other struck at 35 (12 captures, a person eliminated for 4 cards), was taken apart by two people, put 23 of its 27 armies on one territory from turn 44, passed twice, and was killed at 48 holding no card. At table 7 the learned-v3 was out at turn 17.
- **Tables 3 and 11, the wins against learned-v1.** At table 3 the person held Europe and Africa from turn 32 to the end, broken once, by the other person and never by a learned-v1, while the learned-v1 seats put 40 to 50 armies each on one to five territories and fought each other. Table 11 took the same shape in eight turns. learned-v2 and later don't allow that: a person's North America, Europe or Asia was broken by a learned bot 71 times, at a median of 2 player-turns after it was completed.

## What the record shows

Counted over the nine tables with learned-v2 or later (4, 5, 7, 8, 12 to 16) unless said: 513 turns by people, 347 by learned-v2, 393 by learned-v3, 255 by learned-v3.1.

| Reading | Counts |
|---|---|
| People attack every turn; learned-v3 doesn't | Turns with no battle: people 6%, learned-v2 12%, learned-v3 32%, learned-v3.1 13%. With three or more seats left, learned-v3 passed on 43% of its turns in turns 101 to 200 and 54% after 200; learned-v3.1 on 23% in turns 51 to 100 and 17% in 101 to 200; people on 11% and 19%. |
| A card nearly every turn is a person's habit | Turns that captured: people 92%, learned-v2 86%, learned-v3.1 85%, learned-v3 64%. |
| The seat that spends is punished, when it is a person | A spend is a turn that lost 15 or more armies and at least 30% of what the seat had. People: 14, of which 8 were followed within the round by one seat taking 5 or more of their territories or eliminating them (7 by a learned bot, 1 by a person). Learned bots: 10, of which 3, all by another learned bot. No person punished a bot's spend in the 9 where one was at the table to do it. |
| Learned bots kill people who hold cards | 12 eliminations of people by learned bots, 46 cards taken, 3.8 a kill; four of the victims held five. People's 5 eliminations of learned seats took 9 cards, 1.8 a kill. |
| Learned bots pass over cheap kills | A cheap kill is on offer when an opponent has at most 25 armies, all its land can be reached from the mover's, and the mover's spare armies are three times the victim's plus its territories plus 5. learned-v2: 10 offered, 3 taken. learned-v3: 17 offered, 2 taken. With the victim holding four or five cards: 12 offered, 1 taken. learned-v3.1's two tables offered none by this rule. People, over all sixteen tables: 2 offered, 2 taken; they kill sooner, at slimmer odds than the rule asks. |
| A folded learned seat holds a stack and no cards | The learned seats people killed held 1, 5, 1, 5 and 4 territories, 1 to 126 armies and 2, 2, 2, 0 and 3 cards. The fold makes a seat cost a stack and pay almost nothing, which is the opposite of the vulture's victim (every one held a card, mean 3.2; `vulture-v1.md`). |
| The standoff is not only the clock's | learned-v2 has no clock among its inputs and its table 5 stood off for 200 turns. At the long tables with learned-v3 or learned-v3.1 the fighting came back at turn 301 (table 14) and 185 (table 16), each time when a seat spent, and never stopped at table 15. No logged game ran long enough to show the clock's own return (`win-sooner.md` infers it at about 400). |
| The expert's base holds less often | Past turn 10 he began a turn holding a continent on 28% and 15% of his turns at the two learned-v2 tables and 60%, 62%, 81% and 83% at the later four, against 70% to 97% of his turn ends in the rule-bot games (`vulture-v1.md`). Each table's winning bot held one on 62% to 92% of its turns, table 5's on 42%. |
| The learned bots spread a placement | Of turns that placed 6 or more armies: people put them all on one territory 87% of the time and on three or more 3%; learned-v3 and learned-v3.1, 69% and 16%. In table 14's last forty turns the leader placed its 20 a turn on up to nine territories. |

## The playbook that beats them

In `vulture-v1.md`'s form, with one difference that matters: the vulture's rules were read from games a person won. Only the first three here were seen to win. The rest are what the record shows the bots don't punish, and no person has yet won a long game by them. **Inferred** marks those.

1. **Play for a short game.** Every win came by turn 64. The learned bots are slow to finish against seats that attack (learned-v4 takes 84 turns to beat four greedy bots where learned-v3.1 takes 52; `lookahead-v1.md`, "Its games' length"), and their patience has nothing to wait for when the table is gone by turn 50.
2. **Kill the folded seat while its stack is small.** A learned seat that loses its land early stacks on what is left and passes. At 8 to 27 armies it costs one traded set (tables 7 and 13). Left alone it becomes the 200-army seat nobody can afford.
3. **Don't fight the other person.** At every table two people shared with learned bots, they bled each other and a bot won.
4. **Never be the first to spend, and never strip the home front to mass a stack.** (**Inferred** from the losses.) Tables 5, 12, 14 and 16 were each lost on the turn after a person's large attack. The bots keep a reserve and use it only on a seat that has just used its own.
5. **Bank, don't fight: a continent the bots have stopped breaking and a card every turn.** (**Inferred**; table 5 is the one sight of it.) A folded learned seat earns 3 to 5 a turn and no cards. A person earning 15 and a card grew from 137 to 280 in forty turns beside three of them, and lost only by spending it at parity. The line never tried: keep banking until the stack is three times a seat's, then take that seat whole for its land, and the next.
6. **Kill only for cards, or at three to one.** (**Inferred**.) The kill that lost table 5 paid 3 cards for 104 armies; the kill that lost table 16 paid 3 cards and left a trail of one-army territories in front of an unspent stack of 66.

As a style bot this is two personas. The fast half is vulture-v1, which exists. The slow half would be a **banker**: one cheap continent guarded to the threat, a card each turn from a one-army territory, no attack on a stack, no kill under three to one, everything else placed on one reserve. It would be named for the style, measured only to know what it is, and built to give the league and the gauntlet a seat that wins by income if nobody breaks it.

## The moments, asked of the current bots

Nineteen logged turns were put to learned-v3.1, to the raw t4c at its most likely move (`net-v1~{"weights":"t4c-ema100-200","pick":"argmax"}`) and, for sixteen of them, to learned-v4. The log is played as logged to the turn; the bot is then given the seat's input, as `risk:agreement` gives it, and plays the whole turn from its own answers. The dice are the game's own stream from that point, so a bot that plays otherwise meets other dice, as `risk:closeout` warns. Asked its own logged turns, learned-v3.1 gave back the logged turn move for move, which checks the probe hands a bot what the server did.

| The moment | As played | learned-v3.1 | raw t4c | learned-v4 |
|---|---|---|---|---|
| **Folds**, 7: a seat of one to nine territories on a stack of 15 to 186 (table 13 at turns 18 and 47; table 16 at 99; table 5 at 276 and 279; table 14 at 296 and 298) | no battle in 7 | no battle in 7 | no battle in 7 | no battle in 5 of the 6 asked; one capture at table 13's turn 47 |
| **Kills on offer**, 7 (table 14 at 311, 315, 319 and 327; table 5 at 122 and 137; table 4 at 76) | 1 taken (table 4, by learned-v2) | 1 taken (table 4) | 1 taken (table 4) | **none taken** |
| **Strikes**, 5: a seat has just spent (table 5 at 308 and 313; table 16 at 187 and 189; table 15 at 104) | 7, 15, 19, 16 and 10 captures | 1, 18, 19, 16 and 10 | 0, 20, 18 with a kill, not asked, 10 | 26 with a kill, 17 and 10 at the three asked |

Three of these are worth their detail:

- **Table 4, turn 76.** The expert holds 10 territories with 13 armies and five cards. The mover has 53 armies, 15 to place and a set in a hand of three. learned-v2 (as played), learned-v3.1 and raw t4c all trade and eliminate him, taking the five cards. learned-v4 keeps its set, splits its 15 over two territories, takes 9 of his 10 territories and three of the other person's, and ends its attack with the capture of his last territory on offer, four armies against one. That was its 28th decision of the turn, and its search stops after a turn's first 16 searched decisions and plays the net's first choice from there, so the bound most likely ended it (**inferred**: which of the two decided was not read). One position on one stream of dice.
- **Table 14, turn 311.** The leader has 275 armies and 17 to place; the expert has 11 territories, 13 armies and five cards, every territory reachable from stacks of 41, 34 and 17. All four bots take one or two territories from another bot and stop. At turn 319 raw t4c and learned-v4 instead spend 40 armies on a 55-army stack of another bot.
- **Table 16, turn 187.** learned-v3.1 swept a person down to 4 territories and 4 armies and stopped; the expert took the kill and its cards on the next turn, and that spend cost him the game. Raw t4c, asked the same turn, trades and takes the kill itself. learned-v4 doesn't.

**How well the net stands in for a person.** The search's rollouts play every seat from the net. Asked the person's own decisions at tables 14 and 15 (the `Agreement` class with the logged move as the base's, 920 decisions):

| Same move as the person | placement | trade | attack | move-in | fortify | all |
|---|---|---|---|---|---|---|
| learned-v3.1 | 13.6% | 53.7% | 35.0% | 76.3% | 7.3% | **38.6%** |
| raw t4c, most likely move | 19.3% | 56.1% | 41.1% | 87.4% | 5.8% | **44.5%** |
| greedy | 25.6% | 51.2% | 38.9% | 42.3% | 15.3% | 35.0% |

About 118 placements, 41 trades, 409 attacks, 215 move-ins and 137 fortifies. vulture-v1 read 61.9% on the expert's rule-bot games (`vulture-v1.md`), which are other games, so the two are not one comparison until vulture-v1 is asked these.

## Why, as far as the record goes

Each is **inferred**; the proposals below are their tests.

- **The fold is what the reward pays.** `--reward win` scores the win +1 and the other places from 0 for second down to −1 for the first out (`gpu/riskgpu/selfplay/env.py`, `scores`). At five seats that is +1, 0, −⅓, −⅔, −1: outlasting three seats is worth as much as the win is worth over second place. A seat that stacks and waits collects that. `learned-bot.md` names it as cause 2 and found nothing linking it to the plateau in strength; it was never read against how the bot plays a person. `--reward winner` was tried once, in a run that changed the cap's score too (r1), and its clean form was written down and not run.
- **The fold is safe because nobody at the bots' tables kills.** A stack on one territory holds no cards and costs a stack to remove, so a table that won't pay that leaves it alone, and a net trained at such tables learns the fold is free. People do pay it early, when it is cheap.
- **A kill is a plan the search can't see whole.** It is ten to thirty steps (a trade, a placement, a walk through every territory), its payoff arrives at the last step, and the search weighs one step at a time among the net's three likeliest and stops searching after sixteen. The net rarely proposes the first step, so the plan is never a candidate.
- **The second-mover's edge is real and the bots have it right.** Nothing here says to make the bot spend first. What the record says is that it over-waits where waiting has no price: folded, or ahead with a kill in reach.

## Proposals, ranked

Ranked by what the evidence here supports, for the cost. "The moments" are the nineteen positions above, which any candidate can be asked in minutes with no games.

### 0. Keep the moments as a check

Not a change to the bot: the reading the rest are judged by. A tool beside `risk:closeout` that takes `<log>:<turn>` positions and a candidate, plays the candidate's turn, and prints what this doc's table prints (battles, captures by victim, trade, eliminations). The logs stay outside the repo, exported when read, since they carry people's names. With it a change to the search is read first on 7 folds, 7 kills and 5 strikes before any game is played.

### 1. Search: the kill as a whole-turn candidate

What changes: at a turn's first decision, when an opponent's whole land can be taken at a sure chance, the search gets one more candidate, the kill played to its end: trade if a set is in hand, place where the kill is likeliest, walk it. The costing exists in the crate (`native/src/bots/vulture_v1/board.rs`, `kill`, on the crate's exact path odds). It is scored by the same rollouts as any candidate, from the board the kill leaves, cards included, so the search still decides; nothing is a rule. While a started kill is one sure capture short, the turn's bound doesn't end it. It is the owner's direction for placements ("a placement is one decision") carried to the one plan of a turn whose payoff comes last, and a move the net can't say.

- **Reading, no games**: the 7 kills on offer. Today learned-v4 takes none.
- **Reading, games**: one arm beside learned-v4 on its deals, alone among four learned-v3.1 and four against one, with its own table's length and the turn of the first elimination (104 on average in t4c's recorded search games; `win-sooner.md`).
- **Probability**: takes 5 or more of the 7, 85%. Wins not worse in either mixture, 75%. Its own table 10% shorter or more, 45%. A seat's step in numbers, 15%.
- The risk is the buffer: at table 14 a weak seat stood between the leader and two 200-army stacks, and leaving it may have been right against bots. The rollouts are what should say so.

### 2. Search: a leaf that reads the win alone

What changes: one more value head, fitted with the policy frozen to +1 for the winner and −1 for every other seat, on recordings that exist (their games' outcomes are kept), and read by the search as its leaf in place of the place score. The search then picks, among the net's candidates, the one likeliest to win, where today it picks the one with the best expected place. It is the first step of the clean form `learned-bot.md` wrote for the winner's reward, and costs minutes of the eGPU and a weight set.

- **Reading, no games**: the folds and the kills. Then the head's calibration on held-out games, as `calibrate.py` reads a value.
- **Reading, games**: the same arm as 1, a second knob.
- **Probability**: battles in 3 or more of the 7 folds, 30% (its candidates still come from a policy that puts most of its weight on the pass). Wins not worse, 70%. Its own table 10% shorter, 35%. Worth its cost either way: a level reading says the place score is not what makes the bot fold, which closes a cause.

### 3. Search: a person's seat in the rollouts is played by a model of people

What changes: the bot is told which seats people play (`humans`, in every bot's input). In its rollouts those seats are played by vulture-v1, at microseconds a decision where a net's pass costs far more, in place of the net's sample. native-v2 has the same switch (`native-v2.md`, `humans`). Today the search prices its own exposure against a seat that waits, folds and passes over kills, which is not what sits there.

- **Reading, no games**: how often each stand-in makes the person's logged moves at tables 14 to 16: vulture-v1 (`risk-native agree-log`), the net's sample, greedy. The net's most likely move is at 39% to 45%.
- **Reading, games**: learned-v4 with the switch, alone among four vulture-v1 seated as people and four against one, beside learned-v4 without it on the same deals. People themselves read ±20 points in twenty games.
- **Probability**: vulture-v1 predicts those moves 10 points better than the net's most likely move, 65%. The switch reads better at vulture-v1's tables by more than its interval, 40%.
- A bot gauntlet can't see this one at all unless a seat is flagged as a person, which is why it ranks under two that it can.

### 4. League: a killer and a banker at the training tables

What changes: the league's opponents. vulture-v1 as an imitation net (already stage 4 of `learned-bot.md`, now with a reason to bring it forward: the fold is only punished by a seat that kills early), and the banker above, the seat that wins by income if left alone. With a cut game scored a loss for every seat, a learner that idles beside a banker loses, which is the lesson table 5's learned-v2 seats never had.

- **Reading**: the folds, on the trained net at its most likely move; `stall.py`'s passing by standing (seats behind pass on 76% of their turns for d4-500, and on 47% by t4c's first choice in its recorded search games; `win-sooner.md`); the candidate alone among four vulture-v1 and four against one (M6's table); the length tables.
- **Probability**: seats behind pass 10 points less often, 50%. Better against vulture-v1 by more than the interval, 45%. A seat's step over learned-v4, 15%. Nights of the eGPU, and both personas have to be built or imitated first.

### 5. Reward: the winner alone, on t4c's recipe

What changes: `--reward winner` with `--cap-score loss`, t4c's recipe from t4c's average, two seeds, beside a control that continues as it is. It is the run the record says was never made cleanly. Only worth its nights if 2 reads that the place score matters; if 2 reads level, this is dropped.

- **Reading**: each average on `pairs.py` against t4c and d4-500 with its mirror's length; the folds and the kills.
- **Probability**: battles in 4 or more of the 7 folds, 40%. Wins not worse alone among four, 45% (r1 collapsed, though for two possible reasons). Both, 25%.

### 6. Vocabulary: the trade inside a placement, and one stack

What changes: a whole placement as a candidate (the branch `claude/lk-whole-placement` builds it) with the trade as part of it, so "trade and put everything here" is one move. Today the trade is its own step, and at table 4 the search kept a set a kill needed. A person puts a turn's armies on one territory 87% of the time; the learned bots 69%, and dribble single armies when their income is large.

- **Reading, no games**: over recorded decisions with a set in hand and fewer than five cards, how often the search trades where the raw net does; and table 4's turn 76.
- **Probability**: it shows in wins, 20%. It is small beside 1, which carries the trade that mattered.

**Not proposed.** Anything that makes the bot spend sooner by rule, or pays it for attacking, capturing or armies destroyed: the record says its waiting wins, and the skill's rule is that anything but the goal is learned at once. A longer search of the same kind: a kill is past its sixteen steps at any number of rollouts.

## What this reading could not determine

- **Anything about learned-v4 at a table.** No finished game seats it. Sixteen turns on one stream of dice each is a description, not a rate.
- **Whether a person can win a long game against learned-v2 or later.** None has. The playbook's rules 4 to 6 are read from losses.
- **Whether the kills passed over were mistakes.** They are what a person would take; against other bots, leaving a weak seat as a buffer may be right, and nothing here weighs it.
- **Why learned-v4 left table 4's kill one territory short**: the turn's bound, or the search's judgement.
- **How much is the people's own doing.** Thirteen of the sixteen tables seat two or more people, and they fight each other more than their share. The three clean tables are all losses.
- **The clock.** Table 14 ended at 347, before the turn the clock's return is inferred at, so the logs neither confirm nor refute it. They do show a standoff without a clock (table 5) and standoffs that end when a seat spends.
- **vulture-v1's agreement on these games.** The native tool was not run; the 62% is from other games.
- **The trade.** People and bots traded at the same hand size (3.9 cards on average), so nothing here separates their card play apart from the one kept set.

## How it was read

- **The games**: every row of `risk_games` that is over and seats a person and a learned bot, read with the anon key as the lobby reads them, then each exported by `risk:export`. Nothing was written to the database, and no log or name is in the repo.
- **Lengths, windows, armies on the board**: `risk:trace -- --online <log> --window 50`.
- **The counts**: a throwaway observer on `replayOnline` (`eval/online-log.ts`), keeping for every player-turn each seat's standing as it began (territories, armies, biggest stack, continents, hand, income), the turn's trades, placements, battles with both sides' armies, captures by victim, continents broken and completed, eliminations and fortify. The definitions are the ones the tables give: a turn with no battle; a spend; punished within the round; a cheap kill on offer; a continent's tenure from the turn it is completed to the turn a territory in it falls.
- **The moments**: `gameLoop` (`eval/runner.ts`) fed the logged moves to the turn, then `riskBot(<label>)` for that seat until the turn ends, each run inside the machine's budget at one core. learned-v4's searched turns took 2 to 46 seconds there.
- **The person's moves**: the `Agreement` class (`eval/agreement.ts`) with the logged move as the base's, for the person's seat only.
