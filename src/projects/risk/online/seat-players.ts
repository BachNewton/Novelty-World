import type { Bot } from "../bots/bot";
import { gdAggressiveBot, gdContinentalBot, gdDefensiveBot, gdStackerBot } from "../bots/gd";
import { greedyBot } from "../bots/greedy";
import { ruleV1Bot } from "../bots/rule-v1";
import { ruleV2Bot } from "../bots/rule-v2";
import { ruleV3Bot } from "../bots/rule-v3";
import { ruleV4_1Bot } from "../bots/rule-v4.1";
import { ruleV5_1Bot } from "../bots/rule-v5.1";
import { ruleV6_1Bot } from "../bots/rule-v6.1";
import { ruleV7_1Bot } from "../bots/rule-v7.1";
import { learnedV1Bot } from "../bots/learned-v1";
import { learnedV2Bot } from "../bots/learned-v2";
import { learnedV3_1Bot } from "../bots/learned-v3.1";
import { learnedV4Bot } from "../bots/learned-v4";
import type { BotId } from "./seat-roster";

// The code that plays each seatable bot, apart from the roster of their names (`seat-roster.ts`).
// Only the server's drive and the measuring harness import this: each bot is imported by its own
// module, never through the registry of every bot, so a server that seats them loads their
// weights and no others.
export const SEAT_PLAYERS: Record<BotId, Bot> = {
  greedy: greedyBot,
  "rule-v1": ruleV1Bot,
  "rule-v2": ruleV2Bot,
  "rule-v3": ruleV3Bot,
  "rule-v4.1": ruleV4_1Bot,
  "rule-v5.1": ruleV5_1Bot,
  "rule-v6.1": ruleV6_1Bot,
  "rule-v7.1": ruleV7_1Bot,
  "learned-v1": learnedV1Bot,
  "learned-v2": learnedV2Bot,
  "learned-v3.1": learnedV3_1Bot,
  "learned-v4": learnedV4Bot,
  "gd-defensive": gdDefensiveBot,
  "gd-continental": gdContinentalBot,
  "gd-aggressive": gdAggressiveBot,
  "gd-stacker": gdStackerBot,
};
