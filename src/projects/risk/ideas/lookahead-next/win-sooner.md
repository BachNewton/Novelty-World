# Winning sooner: where the turns go, and what would shorten them

A second reader's findings on game length in the learned line, written to the `machine-learning` skill. The first half is a diagnosis from runs already kept: every figure names its folder or tool. What it reads from the search recording (`gpu/runs/search-records/t4c-a/`) was read by throwaway scripts, once, and is unverified until a kept tool repeats it; those findings are marked **scratch**. The second half is proposals, none of them tested, each with a prediction and a probability written before any reading. Nothing here is decided.

## In short

- **learned-v3.1's long games are its clock's.** Its seats mostly stop attacking near player-turn 50 and hoard until the clock runs low near 400. It is a standoff every seat keeps, not a slow opening and not slow finishing. Among four greedy bots the same net wins in 52 player-turns.
- **Most of "sooner" already exists and is not seated.** t4c, the newer net with no clock, plays its own table in half the turns and wins more than learned-v3.1. learned-v4, its search, plays its own table in 0.45 of learned-v3.1's turns.
- **The search is not less patient than its net, and in the endgame it is more.** With three or more seats left it passes as often as the raw net, within a point. With two left, the leading seat passes on 54% of its turns where the raw net would pass on 16%. The cause is a defect: the net's value reads a won position at about 1.04, a game won inside a rollout scores exactly 1, so a pass beats a win by more than the margin.
- **Past that, sooner is a different question.** The search's fixes shorten the end of a game. The 100 player-turns before the first seat falls belong to the net, and shortening them takes a time preference in training, which is where sooner may cost wins. Nothing measured yet shows that cost; nothing rules it out.
- **The ruler**: the share of games won by each turn mark, read at the tables a person sits at, with wins held to today's bar.
- **The next run**: raw t4c against learned-v3.1's twin on the length tables, natively, under an hour of the CPU.

## Units

A turn is a player-turn, the engine's counter and the cap's unit (600). At 5 players a round is five of them until seats fall, so 250 player-turns are about 50 rounds. The owner's 50 against 250 reads the same way in rounds or in player-turns; this doc counts player-turns. The human games in `stalled-games.md` (two people and three rule bots) ran 75, 90 and 98.

## Measured: how long the tables run

Five players, every seat the same bot unless said. "GPU" is `pairs.py`'s mirror, 1,024 games at the cap of 600; "native" is `risk-native games` in this session's scratch folder `len/`, which is not kept.

| Table | Mean player-turns | Capped | Where |
|---|---|---|---|
| learned-v3.1's net (d4-500, weighing ends) | 396.8 | 1.8% | GPU, `gpu/runs/selfplay/t1/pairs-d4-500-ends.json` |
| The same, native twin | 389.7 on 148 decisive (quartiles 283, 430, 501) | 2 of 150 | native, `len/mirror-v31` |
| d4-500 at its plain most likely move | 440 | 7.2% | `learned-bot.md`, "learned-v3's pick, read" |
| learned-v3.1's twin alone among four greedy | 51.8, winning 99 of 100 | 0 | native, `len/greedy-v31` |
| t4c raw, plain most likely move | 198.2 | 0.7% | GPU, `gpu/runs/selfplay/t4c/pairs-ema100-argmax.json` |
| t2, t2 on seed 3, t4 (the same reward, a cut game a loss) | 264.7, 213.8, 206.1 | 10.8%, 0.9%, 1.0% | GPU, each run's `pairs-*-argmax.json` |
| t1 (the win discounted by the game's length), t0 (a cut game unscored) | 407, 564 | 36%, 89% | `learned-bot.md`, "t1 read" |
| learned-v4 | 176.0 on 24 games (quartiles 144, 170, 208) | 0 | native, `len/mirror-v4` |
| Five searching t4c seats, three candidates by six rollouts, the GPU tool | 168.8 on the 1,454 games that ended; at least 186.4 with the games left under way counted | 0 | `gpu/runs/search-records/t4c-a/` |

On the 24 deals the two native mirrors share, learned-v4's table runs 0.45 of learned-v3.1's length, [0.39, 0.54] by bootstrap over deals (176.0 against 389.2).

The recording's 168.8 is its short half, as the state page says. Its first 2,048 games were dealt together, so each had the same number of steps when it stopped: 1,451 had ended (mean 168.9) and 597 were under way at a mean of turn 228.8. Counting each of those as ending where it stood gives a floor of 186.4 for the mean; the median is 189 exactly, since fewer than half were under way. (**Scratch**: read from `place.pt` and the shards' `games`.)

## Where the turns go

### learned-v3.1: a standoff kept until the clock runs low

`stall.py`'s reading of d4-500 exists (`gpu/runs/readings/stall/d4-500-clock600-cap2400.json`: 64 mirror games sampling and 64 at the plain most likely move, the clock counting to 600, played to 2,400). Sampling first, the most likely move second:

| Player-turns | Turns that end with no attack | Captures a turn | Armies on the board at the band's start |
|---|---|---|---|
| 0 to 49 | 7%, 9% | 1.2, 1.2 | |
| 50 to 99 | 54%, 54% | 0.7, 0.7 | 272, 274 |
| 100 to 199 | 78%, 78% | 0.3, 0.3 | 536, 540 |
| 200 to 399 | 71%, 80% | 0.35, 0.17 | 1,042, 1,107 |
| 400 on | 45%, 63%, at 5 to 6 attacks a turn | 1.3, 0.8 | 1,542, 1,704 |

Seats behind pass on 76% of their turns, seats in the middle on 60%, seats ahead on 24% (47% at the most likely move). Its games end at a mean of 429 and 439.

So the opening is ordinary, the fighting stops near turn 50, the board fills with armies for 350 turns, and the fighting comes back when the clock reads about 200 left. `stall.py`'s second kind, general passivity with hoarding, fits; turtling when behind does not, since every standing passes. The record already says where its finishing lives ("everything d4-500 knows about ending a game is keyed to its clock", `learned-bot.md`), and this is the same fact seen across a whole game.

**Inferred.** The patience is a convention among seats that read one clock: nobody gains by fighting before the others do, and the clock tells all of them when. It is not caution a strong net needs: among four greedy bots the net wins in 52 turns, and t4c below wins more without it. An online game's clock also counts from 600, so what a person meets is most likely bots that wait for the clock, not bots that wait for the person's mistake. That is checkable with no compute: `risk:export` and `risk:trace -- --online` on the logged games with learned-v3 or learned-v3.1 seated say at which turn the bots' attacks came back.

### t4c and its search: 100 turns to the first elimination, then a slow duel

**Scratch**, from the 1,454 ended games of `t4c-a` (five searching seats, every kept decision's board):

| | Player-turn, mean |
|---|---|
| The first seat falls | 104.2 |
| Three seats left | 134.7 |
| Two seats left | 144.9 |
| The game ends | 168.8 |

The board holds 260 armies at turn 50, 448 at 100 and 572 at 150, where d4-500's holds 272, 536 and, by 200, over 1,000. So this net fights where learned-v3.1 hoards, and its game is three stretches: 62% before anyone is out, 24% thinning the table, 15% a duel of two. The human games had a seat falling every 15 to 25 turns on a board of 100 to 190 armies.

The raw net's own passing, read as its first choice at the same decisions: 7% of turns end with no attack in turns 0 to 49, 33% in 50 to 99, 36% in 100 to 199. That is half d4-500's rate in the middle game, and seats behind still pass on 47%.

The games left under way are not like the ended ones. Of the 597 in the first pool, 315 had two seats left, and their duels had run 58.5 turns so far (a tenth over 113) where an ended game's duel lasted 24.9. Another 183 still had four or five seats at turn 200 or later; the 56 games past turn 300, 41 of them with four or five seats, held about 1,900 armies on the board. That is the hoarding table again, in about one game in eleven.

### The search passes over a won game

**Scratch**, and the finding to check first. `search.py` and `lookahead_v1/mod.rs` score a rollout the same way: a game the searcher wins inside the rollout scores exactly +1, and any other rollout scores the net's value at the searcher's next turn, as the head gives it. The head is a plain linear output and reads a won position above 1.

- 14.5% of all recorded rollout values are above 1.0, and 11.7% are exactly 1.0, a game won inside the rollout.
- At 5,987 searched attack decisions (4.1 a game) the net's first choice was an attack that won the game in all six of its rollouts. Ending the attack was a candidate at 76% of them, reading 1.036 on average. **The search played the pass at 74.9% [72.9, 76.8] of them**: 1.036 beats 1.000 by more than the margin of 0.02.
- At 1,088 more, the first choice was the pass and a candidate attack won in all six. The search overruled the pass at none of them.
- One or the other happened in 71% of the ended games. From the first such decision a game ran 16.5 more player-turns, which is 11.8 turns a game over all games [10.8, 12.7], 7% of every turn played: the most the fix could save in the games that ended.
- It is most of the unfinished duels: in 67% of the 315 two-seat games under way the search had passed over an outright win, 10 times a game on average.

At the level of a turn, with the raw first choice and the search's play read at the same decision:

| The turn's first attack decision | Raw first choice ends with no attack | The search does |
|---|---|---|
| Two seats left, the seat ahead | 15.9% [14.5, 17.3] | 54.1% [51.8, 56.1] |
| Two seats left, the seat behind | 0.0% | 0.1% |
| Three or more left, the seat ahead | 8.8% | 8.7% |
| Three or more left, any other seat | 34.1% | 35.2% |

So the search changes how often a seat passes in one place only, and there it more than triples it.

**How far this reaches is not all measured.** It is measured in the GPU tool's search at six rollouts with no bound on a turn. The native bot shares the scoring by its code, but learned-v4 searches only a turn's first 16 placements and attacks and then plays the net's first choice, which would end many such turns anyway; its 24 mirror games show no long tail. `risk:closeout` is the reading that exists: learned-v4 took 13 and 8 of its turns from the two logged won positions, and no doc records raw t4c being asked.

**It is in the teaching data too (inferred, with its arithmetic).** A recorded pass over a certain win counts as a gain of 0.036. About 4,500 of them over 859,559 searched decisions is 0.19 thousandths a searched decision, beside a fitted head's whole held-out gain of 0.74 to 1.09. A head or a net fitted to these means is taught to pass over wins, and part of what it is credited with is this.

### Which way the search leans otherwise

**Scratch.** The question was whether a lookahead is mechanically less patient than its net. It is not:

- At searched attack decisions the first choice is the pass 18.5% of the time and the search plays it 21.8%. It overrules an attack into a pass 17.1 times a game and a pass into an attack 8.4 times.
- Three things make that surplus, none of them a judgement that waiting is better. A third of the passes it adds are the defect above (the pass reading over 1.0). The GPU tool gives the pass two of the three candidate slots at 34.4% of searched attack decisions: the pass has one amount, the grid lists it twice, so as a challenger it gets two tries (overruling 30.4% where one slot overrules 17.1%), and when it is the first choice only one attack is ever tried against it. The native bot's grid does not do this, by its code. The rest is the margin's noise.
- The rollouts themselves say almost nothing either way. Where the pass and an attack are both candidates and the pass reads 0.9 or under, the pass reads 0.0033 below the net's likeliest attack [0.0028, 0.0038]: a hair toward attacking. Over all such decisions the gap is −0.0004 [−0.0008, 0.0000]. So the searcher's own seat sampling the rest of its turn does not tilt the search against attacking, which was one worry.

## Does sooner cost wins?

Not so far. t4c against d4-500 is half the length and about 74 Elo a seat stronger alone among four (`lookahead-v1.md`, 27.7% [24.0, 31.8]). Inside the family that shares t4c's reward, mirrors run from 192 to 265 turns with no order to their strengths (t2's two seeds run 265 and 214 turns at 23.6% and 23.2% alone among four d4-500), so length there is loose from strength. t1, the one run that paid for speed, lost play, but its own table got longer (407, a third capped), so it is a reward form that failed, not a trade that was measured.

It may from here (inferred). The clock's convention was free to remove. What is left in t4c's game is 100 turns before the first seat falls, and among strong equals that wait has a reason: the seat that attacks first weakens itself and its victim for the seats that watch, and Fixed card values never force the issue. A time preference is a willingness to take a worse chance sooner. Against patient opponents it should cost something, and the table that would show it is the candidate alone among four of the seated best.

One more caution on the ruler: a bot's own table says how long five of it take, not how soon one of it wins among others. Both are read below.

## Levers, cheapest first

"Works" means wins not worse by the bar's interval and the candidate's own table at least 15% shorter with its interval clear.

### 1. No training, no search: the net that already plays half as long

t4c exists as a TypeScript weight set (`bots/net-v1/weights/t4c-ema100-200.ts`), costs the server what learned-v3.1 costs, and has no clock, which the owner's ruling asks for. Under today's bar it is no seat: 74 Elo is under a step. Under a bar where length counts it may be one, and that is the owner's ruling to make. What is unread: its length in mixed tables, its wins at 3, 4 and 6 players, and how it finishes a won game.

- **Reading**: the next run, below; then `pairs.py` or the crate at the other sizes, and `risk:closeout` with raw t4c in the winning seat.
- **Works at every table size: 65%.** At 5 players the wins are already read (26.5% [24.6, 28.6] alone among four d4-500 and 84.6% [82.9, 86.1] four against one, `learned-bot.md`, "t4c ... Read").

### 2. In the search, no training

**2a. No leaf scores above a real win, and a tie goes to the candidate that wins.** Clamp a leaf at 1, and where two candidates read within the margin of each other play the one that won the game in more of its rollouts. The principled form is the reward t4c trained on: a cut game is a loss, so a leaf one round away is worth (value + 1) × d − 1 for a d just under 1, and a win in hand is worth 1. Among leaves the factor is the same and cancels, so it changes nothing but the choice between winning now and later. Lc0 met the same flatness, a search that can't choose once every move reads as winning, and its fix made won games 30 to 70 plies shorter at equal or better strength in its authors' tests (sources). Cost: a few lines in `mod.rs` and `search.py` behind a knob; nothing seated changes.

- **Reading, no games**: `risk:closeout` from the two logged positions, learned-v4 with the knob beside learned-v4 and raw t4c.
- **Reading, games**: one arm beside learned-v4 on its deals, four against one, 515 games, with the winners' lengths; and the GPU tool's search for 2,048 games with the fix, read on the two-seat stretch.
- **Works on learned-v4: 20%** (its turn's bound already ends most such turns, and the six-rollout bot carries the same bound); wins not worse 85%; its won games 5% shorter or more, 60%. **In the GPU tool's search, which has no bound and makes the teaching recordings: 70%.**
- Whatever the bot's reading, the fix goes into `search.py` before another recording is made or fitted.

**2b. A pass has to earn its place.** Where the first choice is the pass and an attack reads within the margin, play the attack: the margin now protects whatever the net likes best, and under the plain most likely move that is the pass at 18.5% of searched attack decisions. It is the weigh-ends rule one level up. The rollouts lean a hair toward attacking, so by the search's own numbers it costs nothing; the risk is that two rollouts can't see an attack that is worse by 0.03.

- **Reading**: the same paired arm as 2a, a second knob.
- **Works: 30%.** Wins not worse 65%; turns with no attack at three or more seats down from 35% to under 30%, 60%.

**2c. The GPU tool's doubled pass** is a defect of the recorder, not a lever on the bot: a third of the rollouts at a third of attack decisions go to a second copy of the pass. Fix it with 2a.

**Not a length lever**: the searcher's own first choice in its rollouts. Two readers propose it for strength; the reading above says it will not change how often the search passes.

### 3. In a raw net: the pick

`weigh-ends` passes only when passing is likelier than every act summed. It took d4-500's mirror from 440 to 397 and capped a third as often at no cost in wins. Two things to read on t4c:

- **weigh-ends on t4c.** Predicted: its mirror 10% shorter than at the plain pick, 60%; wins level, 75%. **Works (15% shorter): 35%.**
- **A threshold above a half**: pass only when passing holds 0.7 of the probability. It is a dial from the net's policy toward eagerness, so it will cost wins at some setting; the reading is where. Predicted at 0.7 on t4c: mirror 15% shorter, 60%; within 2 points alone among four d4-500, 55%. **Works: 35%.** Not for d4-500: its policy puts 70% to 77% on the pass through the middle game (`stall.py`'s reading above), and forcing it to attack alone among copies that wait should lose (65%).

### 4. In training

Standard practice, briefly. A time limit that is not part of the task is hidden from the policy and a cut episode is bootstrapped, not scored (Pardo et al.); the record tried exactly that as t0 and it stalled, because nothing then pays for finishing. A discount is the same thing as a constant chance each step that the episode ends with nothing (textbook). AlphaZero-style agents with a bare win reward play slack once every line wins, since all wins look alike; KataGo adds a small score term for that and Lc0 a moves-left head. A Risk win has no margin to pay, so the tools that fit are the discount and the head.

**4a. The hazard from the first turn: the win discounted from now, for the price of a distribution.** t4c's reward is already a hazard: the cap is hidden, drawn evenly from 150 to 600, and a cut game is a loss for every seat in it. But its chance a turn is nothing before 150 and one in (601 − turn) after: a quarter of a percent at turn 200, where the standoff is, and steep only near the end. Draw the cap instead with the same chance every turn from the first, stopped at 600. Then every seat still in a game values it at (its score + 1) × (1 − h)^(turns to the end) − 1: the win discounted from where the seat stands, never fading as the game runs on, which was the fault of g^(turn/100). It pays a loser nothing for delay, since a seat out before the cut keeps its place. It needs no second value head, which is what made "the win discounted from now" a build of days: the head learns the discounted value directly, and a search's leaf reads it. Cost: `cap_low` and `cap_high` become a hazard in `env.py`, and a night beside a control. The price is noise in every outcome and a taste for a worse chance sooner; a half-life of 300 player-turns is the gentle end (a win 100 turns off is worth 0.59 where a win now is worth 1).

- **Reading**: t4c's recipe from t4c's average, 200 iterations, beside the same continuation with the cap as it is; each average on `pairs.py` against d4-500, with its mirror's length, the first elimination's turn from `stall.py`, and the length tables below.
- Predicted: mirror 25% shorter than the control's, 65%; alone among four d4-500 not lower by more than the intervals' overlap, 50%. **Works: 35%.**

**4b. `--time-discount 0.8` on t4c's recipe**, which needs no build. Under a cut game scored a loss it has never been tried (d1 ran under the scored cap, t1 under truncation). Its push fades by 0.8 a hundred turns, which matters less now that games end near 200. **Works: 30%.** It is the arm to run beside 4a if the hazard is built, and the first arm if it is not.

**4c. More tables of its own kind.** The learner meets itself at 15% of seats, so a whole table of its own kind is rare in training ("t1 read"), and that is the table that stalls. With a cut game a loss, a stalled table of its own kind scores every seat −1, which is the signal. One change: `--self-share 0.4`. **Works: 30%**; the risk is the old reading that weak opponents hold the policy up, which predates the trainer's repair.

**4d. A turns-left head** (Lc0's moves-left): one more output fitted to the player-turns a game has left, on recordings that exist, minutes of the eGPU. The search uses it only to break near-ties when the value is high. It touches neither the policy nor the value. **Works for won games 10% shorter: 40%.** Worth building only if 2a leaves won games slow.

**Not proposed**: any reward for attacking, capturing or armies destroyed (the skill's rule: anything but the goal is learned at once); the clock (ruled out).

## The ruler

Length is a property of the table, so it is read at the tables a person sits at, on deals shared with the seated best, and it never stands without the wins beside it.

**The tables**, at 5 players first and then each size:

1. **Its own table**: what a person meets with the lobby's default in every other seat.
2. **Four of it and one of the seated best**: the person who waits.
3. **It alone among four of the seated best**: whether one of it wins sooner among patient seats, and the table where a time preference would cost wins.
4. **It alone among four greedy**: a floor. Every learned bot should end these in about 50 turns.
5. **The two logged won positions** (`risk:closeout`): its turns to the end.

**The statistic.** For each table, the share of all games the candidate's side has won by player-turn 100, 150, 200, 300 and 600, each with its interval, beside the seated best's on the same deals. The last mark is today's win share. A capped game is never won; a lost game is never won. So the curve can't be raised by losing quickly, by ending only the games it was losing, or by dropping stalled games from a mean, and a bot that wins the short games and loses the long ones shows it at the last mark. The mean length of the games it wins, with a bootstrap interval over deals, is printed beside it as the number a person feels.

**What a night reads.** Length resolves far faster than wins. learned-v3.1's mirror has a spread of 141 turns, so 150 games put its mean within 6%; 24 shared deals already put learned-v4's ratio at [0.39, 0.54]. Wins at the bar's margin still need thousands of games, so the wins are today's readings and the lengths ride on the same games for nothing.

**A seating rule for the owner to rule on.** A candidate is put forward when either holds:

- it is a step in wins by today's bar, and no table above runs longer than the seated best's; or
- it is not worse in wins at any table size in either mixture, and tables 1 and 2 each run at least a third shorter with the ratio's interval under 0.8, and from the logged positions it ends no later than the seated best.

A third is offered as the step a player would feel in length, as 150 Elo is in wins. The alternative is one number, each win counted as g^(turn/100) and everything else as nothing, which needs the owner to price a turn against a win; the two-part rule doesn't.

## The next run

Raw t4c on the length tables, natively, on the session's deals so every length pairs with one already played. From `src/projects/risk/native/`, each line inside the budget (`node ../../../../scripts/slot.mjs cores:14 -- <line>`), with RAW the label `lookahead-v1~{"skipMass":0}` and TWIN the label `lookahead-v1~{"weights":"d4-500","pick":"weigh-ends","skipMass":0}`:

```
target/release/risk-native.exe games --bots RAW,RAW,RAW,RAW,RAW --seeds len-m --count 150 --workers 14 --shard 0/1 --out <dir>/mirror-t4c/games.json
target/release/risk-native.exe games --bots TWIN,RAW --rotate --players 5 --seeds len-n --count 1000 --workers 14 --shard 0/1 --out <dir>/numbers-t4c/games.json
target/release/risk-native.exe games --bots RAW,TWIN --rotate --players 5 --seeds len-o --count 2000 --workers 14 --shard 0/1 --out <dir>/alone-t4c/games.json
target/release/risk-native.exe games --bots RAW,greedy --rotate --players 5 --seeds len-g --count 100 --workers 14 --shard 0/1 --out <dir>/greedy-t4c/games.json
```

About 3,250 games of raw nets; learned-v3.1's mirror played 150 in 145 seconds on nine workers, so under an hour of the CPU, which is the owner's to give. It decides lever 1, it splits learned-v4's length into its net's part and its search's, and it is the baseline every later lever is read against.

| # | Prediction | Confidence |
|---|---|---|
| 1 | Raw t4c's mirror on `len-m` runs 170 to 230 player-turns, so 0.44 to 0.59 of learned-v3.1's on the same deals | 85% |
| 2 | learned-v4's mirror (176.0 on the first 24 of those deals) is within 15% of raw t4c's on the same 24: the search neither shortens nor lengthens its net's table | 60% |
| 3 | Four raw t4c and one learned-v3.1: the side wins 80% or more, and the games run under 300 on average | 60% |
| 4 | Raw t4c alone among four learned-v3.1: 24% or more (the crate read 27.7%), and the games it wins run under 300 | 50% |
| 5 | Raw t4c alone among four greedy: wins 95 or more of 100 at under 60 turns | 85% |

What follows. 1, 3 and 4 hold: raw t4c is read at 3, 4 and 6 players and on `risk:closeout`, and the owner is briefed on a seat by the length rule, at learned-v3.1's cost on the server. 1 holds and 3 or 4 fails on length: the patient seats set a table's pace, a person who waits gets a long game from any of these bots, and the eGPU's next night is 4a beside 4b. 3 or 4 fails on wins: the crate and the GPU disagree about t4c against d4-500, and the tools are compared before anything else. 2 failing long says the search lengthens its net's games and 2a is built first; failing short, that the search is worth its seat for length as well.

Beside it, with no machine: `risk:closeout` with raw t4c in the winning seat (predicted: it ends both logged positions in no more of its turns than learned-v4's 13 and 8, 70%; in half as many, 45%), and the check of the defect in two lines over any shard: the searched attack decisions whose first candidate's six values are all 1.0, and how many of them the search did not play.

## What this reading did not do

- The scratch findings were read once, by one reader, from one recording, with scripts that are not kept. The reading belongs in the package beside `stall.py` (the pass over a win, the pass's slots, the turn-level table, the first pool's lengths) before anything is built on it. How it was read: every kept decision's candidates, means, rollout values, choice and board from the 29 shards; a pass is the main choice that ends the attack; a rollout value of exactly 1.0 is a game won inside the rollout; the games under way are `place.pt`'s state and its pending samples. One trap for whoever keeps it: a candidate list can hold the pass twice, and summing over the pass's slots doubles its mean.
- `stall.py` has not been run on t4c, so the raw net's own duel and its passing by standing are read here only through the search's recording. From `gpu/`, inside the budget, `python -m riskgpu.selfplay.stall t4c=runs/selfplay/t4c/ema100-200.pt --games 64 --device cpu --threads 8` reads them on d4-500's deals; d4-500's own reading took 6 minutes sampling and 45 at its most likely move.
- No person's game with a learned bot was traced. The online logs would say whether the 100 to 200 turns the owner met were the clock's standoff, as inferred.
- The native bot's share of the defect is read from its code, not from its games.

## Sources

- Pardo, Tavakoli, Levdik, Kormushev, "Time Limits in Reinforcement Learning": https://arxiv.org/abs/1712.00378
- Lc0's moves-left head, the pull request with its tests and the release that shipped it: https://github.com/LeelaChessZero/lc0/pull/961 and https://lczero.org/blog/2020/05/lc0-v0.25-has-been-released/
- Wu, "Accelerating Self-Play Learning in Go" (KataGo's score utility): https://arxiv.org/abs/1902.10565
- On win-only rewards leaving slack play in won endgames, a paper on score-based Go agents: https://arxiv.org/abs/2201.13176
