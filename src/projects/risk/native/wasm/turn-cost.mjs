// A searching bot's turn in the three places it can run (`ideas/lookahead-v1.md`, milestone 4):
// the native build, the WebAssembly build in Node, and the WebAssembly build in a browser's Web
// Worker. Each answers the same recorded decisions (`risk-native lookahead-requests`), which must
// come out the same, move and rows of the net, in all three. The work is counted in rows; the time
// is read as ratios, the three timed in turn with the order rotated, many rounds in one sitting.
//
//   npm run slot -- browser -- node src/projects/risk/native/wasm/turn-cost.mjs <requests.json> [--rounds N]
//
// Needs the crate's release build and its WebAssembly build.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";
import { requireSlot } from "../../../../../scripts/machine-budget.mjs";
import { load } from "./host.mjs";

const NATIVE = fileURLToPath(new URL("../", import.meta.url));
const BINARY = path.join(NATIVE, "target/release", process.platform === "win32" ? "risk-native.exe" : "risk-native");
const WASM = path.join(NATIVE, "target/wasm32-unknown-unknown/release/risk_native_wasm.wasm");

const argv = process.argv.slice(2);
const file = argv[0];
const at = argv.indexOf("--rounds");
const rounds = at < 0 ? 5 : Number(argv[at + 1]);
if (file === undefined || !(rounds >= 1)) throw new Error("turn-cost: give a requests file, and --rounds N");
requireSlot("The turn-cost tool", { radeon: 1 });

// eslint-disable-next-line security/detect-non-literal-fs-filename -- the requests file this tool is given, or the crate's own build output
const requests = JSON.parse(readFileSync(file, "utf8"));
const texts = requests.map((r) => JSON.stringify(r));
const turns = new Set(requests.map((r) => r.view.turn)).size;

function native() {
  const run = spawnSync(BINARY, ["decide-file", file], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (run.status !== 0) throw new Error(`the native build failed: ${run.stderr}`);
  const out = JSON.parse(run.stdout);
  return { answers: out.answers, seconds: out.seconds };
}

const node = await load(WASM);
// The net is read before any clock starts, as `decide-file` reads it first.
node.call("decide", texts[0]);
function inNode() {
  const t0 = performance.now();
  const answers = texts.map((t) => JSON.parse(node.call("decide", t)));
  return { answers, seconds: (performance.now() - t0) / 1000 };
}

// The worker instantiates the module from its bytes and answers a list of requests, timing them.
const WORKER = `
let call;
onmessage = async ({ data }) => {
  if (data.bytes) {
    const { instance } = await WebAssembly.instantiate(data.bytes, {});
    const w = instance.exports;
    call = (name, text) => {
      const bytes = new TextEncoder().encode(text);
      const at = w.alloc(bytes.length);
      new Uint8Array(w.memory.buffer, at, bytes.length).set(bytes);
      w[name](at, bytes.length);
      return new TextDecoder().decode(new Uint8Array(w.memory.buffer, w.answer_ptr(), w.answer_len()));
    };
    call("decide", data.first);
    postMessage({ ready: true });
    return;
  }
  const t0 = performance.now();
  const answers = data.texts.map((t) => JSON.parse(call("decide", t)));
  postMessage({ answers, seconds: (performance.now() - t0) / 1000 });
};`;

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.evaluate(
  async ({ code, bytes, first }) => {
    const worker = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
    window.lookahead = worker;
    await new Promise((resolve) => {
      worker.onmessage = resolve;
      worker.postMessage({ bytes: new Uint8Array(bytes), first });
    });
  },
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the requests file this tool is given, or the crate's own build output
  { code: WORKER, bytes: [...readFileSync(WASM)], first: texts[0] },
);
async function inBrowser() {
  return page.evaluate(
    (texts) =>
      new Promise((resolve) => {
        window.lookahead.onmessage = ({ data }) => resolve(data);
        window.lookahead.postMessage({ texts });
      }),
    texts,
  );
}

const sides = [["native", native], ["node", inNode], ["browser", inBrowser]];
const seconds = { native: [], node: [], browser: [] };
let reference = null;
for (let r = 0; r < rounds; r++) {
  for (let k = 0; k < sides.length; k++) {
    const [name, run] = sides[(r + k) % sides.length];
    const out = await run();
    const answers = JSON.stringify(out.answers);
    reference ??= answers;
    if (answers !== reference) throw new Error(`${name}'s answers differ from the first side's`);
    seconds[name].push(out.seconds);
  }
}
await browser.close();

const answers = JSON.parse(reference);
const rows = answers.reduce((sum, a) => sum + (a.work ?? 0), 0);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ratio = (a, b) => {
  const r = seconds[a].map((t, i) => t / seconds[b][i]);
  return `${median(r).toFixed(2)} (${Math.min(...r).toFixed(2)} to ${Math.max(...r).toFixed(2)})`;
};
const perTurn = (name) => `${(median(seconds[name]) / turns).toFixed(2)} s`;
console.log(`${path.basename(file)}: ${requests.length} decisions in ${turns} turns, ${rows} rows of the net (${Math.round(rows / turns)} a turn); every answer the same in all three`);
console.log(`a turn, median of ${rounds} rounds: native ${perTurn("native")}, Node ${perTurn("node")}, browser worker ${perTurn("browser")}`);
console.log(`Node / native ${ratio("node", "native")}; browser / native ${ratio("browser", "native")}; browser / Node ${ratio("browser", "node")}`);
