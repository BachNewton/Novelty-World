import process from "node:process";
import type { Move } from "../contract";
import { riskBot } from "../bots";
import { checkBots, number } from "./cli-args";
import { readOnlineLog } from "./online-log";
import { gameLoop } from "./runner";

/** `npm run risk:closeout` — does a bot finish a game it has won? An online game's log
 *  (`npm run risk:export -- <id> --out <file>`) is played as logged up to a player-turn where one
 *  seat has clearly won, then on with the candidate in that seat and another bot in every other,
 *  and the tool reports how many of the candidate's turns the game took to end. A player who
 *  finishes takes one to three; learned-v3 took 20 to 28 from the positions it was built on
 *  (`ideas/learned-bot.md`, "The seated net won't finish a won game").
 *
 *  Usage:
 *    npm run risk:closeout -- --candidate 'net-v1~{"weights":"d4-500","pick":"argmax"}' \
 *      --rest learned-v3 VWAC.json:66:2 V5DH.json:128:3
 *
 *  Each position is `<log>:<player-turn>:<seat>`. `--turns` caps the game (default 2400). A
 *  continuation is one game: the dice from the turn on are the game's own stream, so a bot that
 *  plays otherwise meets other dice. */

interface Position {
  path: string;
  turn: number;
  seat: number;
}

function position(arg: string): Position {
  const m = /^(.+):(\d+):(\d+)$/.exec(arg);
  if (!m) throw new Error(`a position is <log>:<player-turn>:<seat>, not "${arg}"`);
  return { path: m[1], turn: Number(m[2]), seat: Number(m[3]) };
}

function parseArgs(argv: readonly string[]): { candidate: string; rest: string; turns: number; positions: Position[] } {
  let candidate: string | undefined;
  let rest = "learned-v3";
  let turns = 2400;
  const positions: Position[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--candidate") candidate = argv[++i];
    else if (arg === "--rest") rest = argv[++i];
    else if (arg === "--turns") turns = number(argv[++i], arg);
    else if (arg.startsWith("--")) throw new Error(`unknown argument "${arg}"`);
    else positions.push(position(arg));
  }
  if (candidate === undefined || positions.length === 0) throw new Error("name --candidate and at least one position");
  return { candidate, rest, turns, positions };
}

function closeOut(p: Position, candidate: string, rest: string, maxTurns: number): string {
  const log = readOnlineLog(p.path);
  if (p.seat >= log.players) throw new Error(`${p.path} has ${log.players.toString()} seats, no seat ${p.seat.toString()}`);
  const hero = riskBot(candidate);
  const other = riskBot(rest);
  const loop = gameLoop({ seed: log.seed, players: log.players, maxTurns });
  let logged = 0;
  let from = -1;
  const heroTurns = new Set<number>();
  for (let step = loop.next(); ; ) {
    if (step.done) {
      const r = step.value;
      if (from < 0) throw new Error(`${p.path} ended at player-turn ${r.turns.toString()}, before ${p.turn.toString()}`);
      const end = r.winner === null ? `capped at ${r.turns.toString()}` : `won by seat ${r.winner.toString()} (${r.winner === p.seat ? "the candidate" : log.labels[r.winner]})`;
      return `${p.path} from player-turn ${from.toString()}, seat ${p.seat.toString()}: ${heroTurns.size.toString()} of the candidate's turns, ${(r.turns - from).toString()} player-turns, ${end}`;
    }
    const input = step.value;
    let move: Move;
    if (input.view.turn < p.turn) {
      if (logged >= log.moves.length) throw new Error(`${p.path}'s log ends before player-turn ${p.turn.toString()}`);
      move = log.moves[logged++].move;
    } else {
      if (from < 0) {
        from = input.view.turn;
        if (input.view.seats[p.seat].eliminated) throw new Error(`seat ${p.seat.toString()} of ${p.path} is out by player-turn ${from.toString()}`);
      }
      if (input.seat === p.seat) heroTurns.add(input.view.turn);
      move = (input.seat === p.seat ? hero : other)(input);
    }
    step = loop.next(move);
  }
}

function main(): void {
  const { candidate, rest, turns, positions } = parseArgs(process.argv.slice(2));
  checkBots([candidate, rest]);
  console.log(`candidate ${candidate}, every other seat ${rest}`);
  for (const p of positions) console.log(`  ${closeOut(p, candidate, rest, turns)}`);
}

main();
