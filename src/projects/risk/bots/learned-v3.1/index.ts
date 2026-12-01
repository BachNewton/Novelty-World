import type { Bot } from "../bot";
import { netBot } from "../net-v1/play";
import { WEIGHTS } from "../net-v1/weights/d4-500";

// learned-v3.1, the fix of learned-v3 (`ideas/learned-bot.md`, "learned-v3's pick, read"): the same
// network and weights, d4-500, weighing a phase's end against acting. It ends a phase only when ending
// is likelier than every other legal choice together, and otherwise plays its likeliest act, so it
// finishes a won game where learned-v3, reading an online game's clock as hundreds of turns left,
// held it. Its bar, read on the GPU: level with learned-v3 in both mixtures at every table of 3 to 6,
// and its own games capped no more. It imports its one weight set directly, never the registry of them
// all, so a server that seats it loads only these weights. Seated, so frozen.

export const learnedV3_1Bot: Bot = netBot(WEIGHTS, "weigh-ends");
