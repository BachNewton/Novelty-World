# Opus against three learned-v4

What this is: the notes of an LLM player (Claude Opus) playing Risk through `risk:play` against three `learned-v4` bots, written as it played. Two 4-player games, both lost. It is a player's reading of 20 of its own turns and the bots' turns between them, not a measurement: every habit below is seen a handful of times, and each is given with its game and turn numbers (player-turns, as the tool counts them) so it can be checked against the game files and measured properly.

## The games

| Game | Seed | Seats (turn order) | Result | Length |
|---|---|---|---|---|
| 1 | `opus-first-game` | P1, me, P2, P3 | Eliminated by P1 on turn 45 (my 11th turn) | 45 player-turns when I fell; the game went on without me |
| 2 | `opus-second-game` | me, P3, P1, P2 | Eliminated by P3 on turn 34 (my 9th turn) | 34 player-turns when I fell |

### Game 1: turning points

- **Turns 2-10.** I took East Africa, North Africa and Egypt one a turn, three armies a turn. P1 took South America on turn 5 and North America by turn 9, both held almost entirely with 1-army territories.
- **Turn 13.** P1 put 12 into Brazil and took North Africa back, then fortified 6 of the 12 away to Alaska.
- **Turn 14, my best turn.** A 10-set and 3 armies (13) on Egypt: North Africa (lost 5), then Brazil, Argentina, Peru and Venezuela (every one 1 army) and Central America. That broke both of P1's continents and gave me South America.
- **Turns 17-21, the collapse.** P1 traded 8 and retook Central America (turn 17). I guarded Venezuela with 9. On turn 20 P3 went Madagascar, South Africa, Congo, East Africa and Egypt, 4 captures. On turn 21 P1 put 8 on Central America and swept Venezuela, Peru, Argentina, Brazil, North Africa and Congo, 6 captures. In one round I went from 16 territories to 8.
- **Turns 22-34.** P1 held North America as 1s guarded by Alaska 12 and Greenland 10. I broke it twice: through Kamchatka and Alaska on turn 22, and with an 8-set through Iceland (9, at 100% as blitzed) and Greenland on turn 30. On turn 33 P1 fortified all 12 out of Alaska to Brazil, leaving North America nine 1s. On turn 34 I took six of them.
- **Turns 35-45.** P1 put 15 on Western US, traded 10 on turn 41 and swept the six back. On turn 44 P3's East Africa stack (37 armies after placing) swept seven of mine in a row, Middle East through Iceland. P1 finished me on turn 45 and took my 2 cards.

### Game 2: turning points

- **Turns 1-5.** I went first and took Indonesia and New Guinea, toward Australia.
- **Turn 7.** P1 put 3 on Eastern Australia and swept New Guinea, Western Australia, Siam and Indonesia, 4 captures. It cost me all of Australia but one territory.
- **Turn 13.** With a 10-set (+2) I put 19 on Central America and took Venezuela (10, losing 5), then Peru, Argentina and Brazil, holding South America with 8 on Brazil.
- **Turns 18-20, the synchronized trade round.** All three bots had 4 cards. P3 traded 8 and made 9 captures (Afghanistan to Western Australia, then Scandinavia through Ontario), taking Iceland and Greenland from me. P1 traded 6. P2 traded 10, put 10 on North Africa and blitzed Brazil (13 against my 13, losing 7), then swept the rest of South America. I fell from 9 territories to 4.
- **Turn 29.** A 10-set (16 on Western Europe) took all of Europe but for bad dice at Iceland (lost 5 against 4 defenders). Europe was left as seven territories of 1 to 3.
- **Turn 31.** P1 made 10 captures in one turn: Madagascar, South Africa, Congo, North Africa and Yakutsk, then Ukraine through Scandinavia. That was six of my seven European territories.
- **Turn 34.** P3 swept Australia and three of mine, and eliminated me for 3 cards.

## What the bot does that a person can exploit

1. **It holds continents with 1-army territories and a single stack at one gate, and the stack wanders off.** P1's South America on turns 13-14 of game 1 was four 1s, so a 13-army stack took all of it plus Central America in one turn. P1's North America on turns 22, 26 and 34 of game 1 was all 1s apart from one or two stacks. On turn 33 P1 fortified all 12 out of Alaska to Brazil, leaving North America nine 1s. P2's Australia on turn 38 of game 1, and P1's on turns 9 and 23 of game 2, were all 1s with the stack outside them. A player with a stack can break any bot continent nearly every turn at about the cost of one card's capture. That denies the holder's bonus, because bonuses are counted when its turn starts. I did this four times. **For the author:** the value net seems not to price a continent that can be retaken. It holds continents for income and leaves them empty, because a sweep takes them back cheaply. That works against other bots doing the same, but it is the opening a vulture uses.
2. **It fights other bots at even odds and loses big stacks doing it.** In game 1, P2 made 18 single attacks from Kamchatka (22) into Alaska (25) on turn 43, losing 19 and killing 17, and never captured. P2 lost 16 blitzing Eastern Australia (33) into Western Australia (14) on turn 35. In game 2, P2 lost 7 taking a 13 with 23 on turn 20. A patient seat that keeps out of the way gets the bots weakening each other, which is the vulture's premise. I didn't manage to keep out of the way (below), but the leak is there.
3. **The bots synchronize their trades.** Every seat draws a card nearly every turn, so all three reached 4 or 5 cards at once: game 1, turns 31-33 (10, 8 and 6) and 40-41; game 2, turns 18-20 (8, 6 and 10). Each round of trades brought several turns of 6 to 10 captures in a row. You can predict when it is coming by counting hand sizes. **The exploit:** get your own trade in the round before theirs, and be compact, not spread, when their round lands.

## What it does that surprised me, and beat me

- **It punishes thin territories at once, and every seat takes a turn at it.** In game 2 one of the three bots took a territory of mine in almost every bot turn: turns 7, 8, 10, 11, 12, 16, 18, 20, 26, 27, 30, 31, 32 and 34. Whatever stack I left at a gate (9 at Venezuela, game 1 turn 21; 13 at Brazil, game 2 turn 20) was met by an 8-to-13 placement or a traded set on the adjacent stack, the turn after. Balanced Blitz makes big-against-small nearly certain and cheap (15 against 9 at 100% as blitzed, losing 3), and the bots size their placement to clear that bar.
- **It goes for the weakest seat, and that was me twice.** When I was the seat with the fewest territories, more of the bots' captures came from me than from each other: game 1 from turn 22, game 2 from turn 21. I couldn't tell whether this is a seat-weakness reading or something to do with the "which seats people play" input the bot is given. Since that input reaches the bot, the author should check whether the net plays differently against a seat marked as a person.
- **It makes long single-turn sweeps that end deep in enemy land.** These were turns of 6 to 10 captures: P1 on turn 21 of game 1, P3 on turns 44 (game 1) and 18 (game 2), and P1's 10 on turn 31 of game 2. Each one left a line of 1s behind it. Against another bot that's fine. Against a person sitting on a real stack it's a free continent.
- **It fortifies across the whole board.** Fortifies run along a connected path, and the bot uses that: Alaska to Brazil (12, game 1 turn 33), Yakutsk to Middle East (game 2 turn 31). Its stack can be at the front I'm attacking a turn sooner than I expected.

## My mistakes, so the result isn't read as only the bot's strength

I sometimes left 1-army trails: in game 1 after the turn-14 sweep and the turn-34 sweep into North America, and in game 2 after the turn-29 sweep through Europe. Every time, a bot used them for its card and cleared them inside one round. My one-a-turn captures in the opening, three armies a turn, gave the bots a thin territory of mine to take every turn. Playing again, I'd put every army on one stack for the first ten turns, take one card a turn from it, and move the capturing armies back. I'd break continents only with a trade, and only in the round before the bots' own trades.

## Verdict

Against learned-v4 at this table I was eliminated early twice, at turns 45 and 34, well short of par. Its habits are exploitable in principle: continents left as 1s, stacks lost in even fights, trades that all come at once. But the exploit needs a seat that survives the first 20 turns compact enough to hold a stack, and the bots' readiness to sweep thin territories makes that hard. My guess is that a strong, patient person does not beat learned-v4 more often than not in a 1-against-3 game. Beating its 25% par, playing the vulture style, is plausible. That is a guess from two games, not a measurement.
