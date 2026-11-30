import { createRng } from "@/shared/lib/seeded-random";
import type { Move } from "../../contract";
import type { Bot, BotInput } from "../bot";
import { amountBuckets, decode, END_ATTACK, END_TURN, legalMain } from "./actions";
import { amountLogits, argmax, loadNet, mainLogits, sampleIndex, trunk, values, type Net, type NetWeights } from "./network";
import { observe, type Observation } from "./observe";

// How net-v1 plays a weight set it is handed, apart from the registry of every weight set
// (`weights/index.ts`), so a bot built on one set (a seated one) carries only that set.

/** How a choice is made from the logits: drawn from their softmax (as trained), the highest, or the
 *  highest with a phase's end weighed against acting at all (`weighEnds`). */
export const PICKS = ["sample", "argmax", "weigh-ends"] as const;
export type Pick = (typeof PICKS)[number];

export function isPick(value: unknown): value is Pick {
  return PICKS.some((p) => p === value);
}

/** The picks that read nothing of the action space, so a net on another space (net-v2's) plays them
 *  too: `weigh-ends` reads this space's end choices. */
export const PLAIN_PICKS = ["sample", "argmax"] as const;
export type PlainPick = (typeof PLAIN_PICKS)[number];

export function isPlainPick(value: unknown): value is PlainPick {
  return PLAIN_PICKS.some((p) => p === value);
}

/** Everything one decision computed, for tests and tools. */
export interface Decision {
  obs: Observation;
  legal: Uint8Array;
  /** The main logits, −∞ where the choice isn't legal. */
  logits: Float64Array;
  value: Float64Array;
  main: number;
  amountLogits: Float64Array;
  amount: number;
  move: Move;
}

/** The main choice of `weigh-ends` (the trainer's `choose_main`): the most likely choice ends its
 *  phase (the attack, the turn) only when ending is at least as likely as every other legal choice
 *  summed, and otherwise the most likely of those is played. Ending is one choice and acting is
 *  spread over many, so the single likeliest choice can be the end while the net, summed, would
 *  rather act, and a sharp net then passes turn after turn in a game it has won. */
export function weighEnds(logits: Float64Array, legal: Uint8Array): number {
  const best = argmax(logits, legal);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) if (legal[i] === 1) sum += Math.exp(logits[i] - logits[best]);
  const total = logits[best] + Math.log(sum);
  const isEnd = (i: number): boolean => i === END_ATTACK || i === END_TURN;
  if (!isEnd(best) || logits[best] - total >= -Math.LN2) return best;
  const acting = legal.map((ok, i) => (ok === 1 && !isEnd(i) ? 1 : 0));
  return acting.includes(1) ? argmax(logits, acting) : best;
}

export function decide(net: Net, input: BotInput, pick: Pick): Decision {
  const rng = pick === "sample" ? createRng(input.seed) : null;
  const choose = (z: ArrayLike<number>, allowed?: Uint8Array): number => (rng ? sampleIndex(z, rng.next(), allowed) : argmax(z, allowed));
  const obs = observe(input, net.clock, net.graph);
  const legal = legalMain(input.options);
  const y = trunk(net, obs);
  const logits = mainLogits(net, y, legal);
  const main = pick === "weigh-ends" ? weighEnds(logits, legal) : choose(logits, legal);
  const amounts = amountLogits(net, y, main);
  if (amounts.length !== amountBuckets(main)) throw new Error(`choice ${main.toString()} has ${amountBuckets(main).toString()} amounts, not ${amounts.length.toString()}`);
  const amount = choose(amounts);
  return { obs, legal, logits, value: values(net, y), main, amountLogits: amounts, amount, move: decode(main, amount, input.options, input.view) };
}

/** net-v1 with a weight set, its tensors read on its first decision. */
export function netBot(weights: NetWeights, pick: Pick = "sample"): Bot {
  let net: Net | null = null;
  return (input): Move => {
    net ??= loadNet(weights);
    return decide(net, input, pick).move;
  };
}
