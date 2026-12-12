# Risk bots: where each line stands and what comes next

A map across the lines of bot work, for picking the next step. It holds no measurements of its own: each line's doc and `bot-log.md` have the numbers, and this says what they add up to. The goal throughout is a bot that masters the game: one whose strength keeps rising with the training it is given, until it beats any person (`learned-bot.md`). The rule bots are its floor, its teachers and its yardsticks, and the seated best is the bot players feel meanwhile.

## learned-v4 seated: the strongest bot, and the first that looks ahead

learned-v4 (`bots/learned-v4/`) is t4c's network playing through a rollout search over its own most likely moves (`lookahead-v1.md`): at each placement and attack it plays its three likeliest moves forward to its next turn in worlds built from its seat's view, twice each, and takes the one its own value likes best. It is the native crate's bot, played at a table by the crate's WebAssembly build on the server, its work a turn bounded. Against learned-v3.1 it is better at every table size: 37.2% alone among four at 5 players and 86.4% four against one, a seat's step alone and half of one in numbers, and its own table ends in about half the turns learned-v3.1's takes (176 against 392 player-turns at 5 players), which the owner counts as strength: a sooner win is the better win. It is seated on his ruling at a provisional Elo of 2056 (`bot-log.md`, "learned-v4 seated"). It is the lobby's default and the bot to beat.

## learned-v3.1: seated below learned-v4, the first that reads the clock

learned-v3.1 (`bots/learned-v3.1/`) is net-v1's network with the weight set d4-500, a net that reads the clock, the player-turns left before the harness's cap (`learned-bot.md`). An online game has no cap; past it the clock reads zero and the bot plays as on the cap's own turn. It ends a phase only when ending is likelier than every other legal choice together, and otherwise plays its likeliest act, so it finishes a won game: under the most likely move alone, ending is one choice while attacking is split over many, and the same net (learned-v3, retired) held won games for dozens of turns. It is a fix, level with learned-v3 at every table of 3 to 6 in both mixtures, and holds learned-v3's 1968 until the seatable ladder measures it (`bot-log.md`, "learned-v3.1 seated").

## learned-v2: seated below learned-v3.1

learned-v2 (`bots/learned-v2/`) is net-v1's network with the weight set b1-100, playing its most likely move: s2-2-150 trained on by PPO with the carried bootstrap, the fix for the defect that had flattened stage 2 (`learned-bot.md`). It is better than learned-v1 and rule-v7.1 at every table by the gauntlet, and rates 1964 on the seatable ladder, 252 above learned-v1 and 330 above v7.1 (`bot-log.md`, "learned-v2 seated"). Its open fault is the stall: tables of several learned-v2s sometimes run to the turn cap.

## learned-v1: the first bot that learned, seated below learned-v2

learned-v1 (`bots/learned-v1/`) is net-v1's network with the weight set s2-2-150, playing its most likely move: imit-1's copy of native-v2, improved by PPO (`learned-bot.md`). It passed M4, better than rule-v7.1 at every table in both mixtures on train and holdout seeds, and rates 1694 on the seatable ladder, 64 above v7.1's 1629, first of every seatable bot at the time (`bot-log.md`, "learned-v1 seated"), and is now second, below learned-v2.

## rule-v7.1: v7's search on v6.1, seated

v7.1 (`rule-bot-v7.1.md`) is v7's search on v6.1, the stall-free planner. It is seated: better than v6, v6.1 and the weak bots at every table on train seeds, and third on the seatable ladder (1634), below the two learned bots and above v6.1's 1509 (`bot-log.md`, "v7.1's train gauntlet", "v7.1 seated" and "learned-v1 seated"). It is the strongest rule bot, and the yardstick the learned line's M4 was read against.

## Stalled games: fixed and seated, at a cost at 6 players

The stall is a bot problem, in the v4-to-v8 family's opponent model and its share-of-power term (`stalled-games.md`). v6.1's pick, found on the native map and screened in TS (`rule-bot-v6.1.md`), ends it: 0 and 1 capped games in 300 holdout mirrors at 5 and 6 players, against v6's 10% and 15%. It failed its bar all the same: better than v6 at 5 players, worse at 6 in both mixtures by about 15 Elo a seat (`bot-log.md`, "v6.1's holdout"). A table of v6.1s still hands a lone v6, holding back, more than its share of wins at 6 players, and pricing a rival's hoard higher didn't change that enough. v4.1 and v5.1, the same fix on v4 and v5, fell short at 6 players the same way. The owner seated all three anyway, retiring v4, v5 and v6: ending the stall, which slowed every measuring run that seated them, was worth a few Elo at one table size.

**Next:** nothing on the rule bots' stall. Winning back the 6-player edge without the hoard needs a new idea, not another setting. native-v2's `execute` stalls in a different way, and that is the native line's next step (below).

## Distilling v7 (student-v1): the pipeline works; the student is a research bot

A small network ranks v7's candidate placements in v6's place (`distilled-v7.md`, `student-v1.md`). The best student kept about a fifth of v7's edge at 10⁵ labels, still gaining about five points a doubling, and is better than v6 at 3 to 5 players on holdout seeds and even at 6 (`bot-log.md`, "student-v1's holdout suite"): proof the pipeline carries strength into games, not a seat. A student is seated only when it comes close to the seated champion at a fraction of its cost.

**Next:** no doubling of this recording. The learned bot's plan (`learned-bot.md`, below) asks the same question (does the raw board carry the teacher's judgement, given data) of every decision at ten times the labels, and returns to distilling a search's choices in its third stage.

## Native Rust (native-v1, native-v2): the fast engine and bots

The Rust engine is exact against the reference engine and plays about a hundred times more games a second (`native-port.md`, `native-v1.md`). native-v1 is a planner in v6's class. With `smallTableSeats:4` it makes v6's decision on 99.9% of decisions, and it is the instrument that made the v6.1 map possible.

native-v2 is v7's search on native replies, with switches (`native-v2.md`). The factorial chose `execute` alone, and `native-v2~{"execute":1}` is better than rule-v7.1 at every table on train seeds: the first bot to beat the one to beat (`bot-log.md`, "native-v2's execute beats rule-v7.1 at every table"). But it stalls: its mirrors cap 7% of games at 5 players and 14% at 6, against the 1% bar, because it keeps attacking without ever closing a game out (`bot-log.md`, "native-v2: execute fails the stall bar").

**Next:** find why `execute` doesn't close games, and fix it. The fix changes the bot, so the train gauntlet is played again on the fixed version before its holdout gauntlet, the suite's field and the ladder. Seating it also needs a way for a Rust bot to play real games, decided before then.

## The learned bot (net-v1, student-v1): one plan, from the strongest bot down

Every line that learns is now one line with one design doc, `learned-bot.md`, written to the `machine-learning` skill: the brief, the ruler, the approach, and the next run's predictions. Where it stands:

- **net-v1**, a transformer trained from scratch by PPO on the GPU engine (`gpu-engine.md`, "Phase 3 so far"), passed M1, M2 and M3 as `sw128b-450`; trained on, it wandered (`self-play-league.md`).
- **imit-1**, stage 1: net-v1 trained to copy native-v2 (v7.1's search on the native planner), making the teacher's choice on 65% of held-out decisions, the warm start for stage 2.
- **s2-2-150**, stage 2: PPO from imit-1. Played by its most likely move it passed M4, better than rule-v7.1 at every table in both mixtures, train and holdout, about +170 win Elo head to head. It is seated as **learned-v1**, first on the seatable ladder. Trained on to iteration 228, the same seed gained nothing the panel resolves past 150.
- **student-v1** (above) is a research bot below v7, and its pipeline is the template for distilling a search's choices.
- **rule-v8**, the planner on a learned evaluation, is closed (`rule-bot-v8.md`): an evaluation fit to one population's games carries that population in.

**Next:** a net taught what the search finds, and the seat's fork. A rollout search over the net's own best moves is built as a bot in the native crate (**lookahead-v1**, `lookahead-v1.md`) and readied for a table as **learned-v4** (`bots/learned-v4/`, the crate's WebAssembly build, played by the server): better than learned-v3.1 at every table size, at a seat's bar alone among four and about half of it in numbers, and seated on the owner's ruling, its tables ending in about half the turns as well. At six rollouts the same bot read a seat's step in both mixtures at 5 players, at three times the cost a turn: the next seat is that bot, read at every table size and run where its cost fits (the server as it is, the crate natively on the host, or the player's device). The search's other settings are read out (candidates, which decisions, how deep), and a small head fitted to recorded searches is worth a point or four in wins. What is untried is the net itself trained toward the search's results, which is the next lever for strength, tried small first (`learned-bot.md`, "Where the line stands": the line's state page and the next session's plan).
