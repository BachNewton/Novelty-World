import type { Move } from "../../contract";
import type { Bot } from "../bot";
import { MODULE } from "./module";

// learned-v4 (`ideas/lookahead-v1.md`): a learned network that looks ahead. At each placement
// and attack it plays its few most likely moves forward in worlds built from its seat's view,
// every seat sampling the network's own play to its next turn, and takes the move the network's
// value likes best there. It is the native crate's `learned-v4`, played by the crate's
// WebAssembly build (`./module.ts`, written by `native/wasm/seat-module.mjs`): the search costs
// hundreds of passes of the network a turn, which the crate makes at many times the TypeScript
// export's speed. The module is given the seat's input and nothing else, and imports nothing, so
// it can reach no more than any bot. Its work a turn is bounded, as work. Seated, so frozen: the
// module is rebuilt only for a new version.

const LABEL = "learned-v4";

/** What the host calls in the crate's module, through its memory (`native/wasm/src/lib.rs`). */
interface Crate {
  memory: WebAssembly.Memory;
  alloc: (length: number) => number;
  decide: (at: number, length: number) => void;
  answer_ptr: () => number;
  answer_len: () => number;
}

let crate: Crate | undefined;

function load(): Crate {
  const bytes = Uint8Array.from(atob(MODULE), (c) => c.charCodeAt(0));
  return new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports as unknown as Crate;
}

export const learnedV4Bot: Bot = (input) => {
  crate ??= load();
  const request = new TextEncoder().encode(
    JSON.stringify({ label: LABEL, seat: input.seat, view: input.view, options: input.options, history: input.history, humans: input.humans, seed: input.seed }),
  );
  const at = crate.alloc(request.length);
  new Uint8Array(crate.memory.buffer, at, request.length).set(request);
  crate.decide(at, request.length);
  const answer = JSON.parse(new TextDecoder().decode(new Uint8Array(crate.memory.buffer, crate.answer_ptr(), crate.answer_len()))) as { move: Move } | { error: string };
  if ("error" in answer) throw new Error(`learned-v4: ${answer.error}`);
  return answer.move;
};
