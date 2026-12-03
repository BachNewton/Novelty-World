import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import type { Move } from "../../contract";
import type { BotInput } from "../../bots/bot";
import { legalMain } from "../../bots/net-v1/actions";
import { loadNet, mainLogits, trunk, values } from "../../bots/net-v1/network";
import { observe, type Observation } from "../../bots/net-v1/observe";
import { WEIGHTS } from "../../bots/net-v1/weights/d4-500";
import { decodeMove } from "../gpu-canonical";
import type { GpuGameRecord } from "../gpu-record";
import { playGame } from "../runner";
import { assertFreshBinary, NATIVE_BINARY } from "./binary";

// The net's pass in TypeScript, in the native crate and in the crate's WebAssembly build, on the
// same positions (every network decision of the d4-500 parity fixture), as a paired ratio
// (`ideas/lookahead-v1.md`, milestone 1): the three are timed in turn, the order rotated each pair,
// many pairs in one sitting, and the ratios are reported with their spread. Each times only its
// pass, its weights loaded and its positions read before its clock starts.
//
//   npm run slot -- cores:1 -- npx tsx src/projects/risk/eval/native/net-speed-cli.ts [--pairs N] [--batch B]
//
// Needs the crate's release build and its WebAssembly build (`native/wasm/`).

const RISK = fileURLToPath(new URL("../../", import.meta.url));
const FIXTURE = path.join(RISK, "bots/net-v1/__fixtures__/parity-d4-500-weigh-ends.json.gz");
const WEIGHTS_MODULE = path.join(RISK, "bots/net-v1/weights/d4-500.ts");
const WASM = path.join(RISK, "native/target/wasm32-unknown-unknown/release/risk_native_wasm.wasm");

function flag(name: string, fallback: number): number {
  const at = process.argv.indexOf(name);
  return at < 0 ? fallback : Number(process.argv[at + 1]);
}

interface Position {
  obs: Observation;
  legal: Uint8Array;
}

/** Every network decision of the fixture, as the TypeScript bot observes it. */
function positions(): Position[] {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed fixture of this repo
  const fixture = JSON.parse(gunzipSync(readFileSync(FIXTURE)).toString("utf8")) as { records: (GpuGameRecord & { net: { decision: number }[] })[] };
  const out: Position[] = [];
  for (const record of fixture.records) {
    const wanted = new Set(record.net.map((d) => d.decision));
    let next = 0;
    playGame({
      seed: record.seed,
      maxTurns: record.maxTurns,
      bots: Array.from({ length: record.players }, () => (input: BotInput): Move => {
        const decision = next++;
        if (wanted.has(decision)) out.push({ obs: observe(input, WEIGHTS.clock ?? false, WEIGHTS.graph ?? false), legal: legalMain(input.options) });
        return decodeMove(record.moves[decision].slice(1));
      }),
    });
  }
  return out;
}

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

async function main(): Promise<void> {
  assertFreshBinary();
  const pairs = flag("--pairs", 15);
  const batch = flag("--batch", 1);
  const list = positions();
  const file = path.join(tmpdir(), `net-speed-positions-${process.pid.toString()}.json`);
  const payload = list.map((p) => ({ node: [...p.obs.node], slot: [...p.obs.slot], glob: [...p.obs.glob], legal: [...p.legal.keys()].filter((i) => p.legal[i] === 1) }));
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the run's own file in the temp folder, named by its pid
  writeFileSync(file, JSON.stringify(payload));

  const net = loadNet(WEIGHTS);
  const ts = (): number => {
    const t0 = performance.now();
    let check = 0;
    for (const p of list) {
      const y = trunk(net, p.obs);
      for (const z of mainLogits(net, y, p.legal)) if (Number.isFinite(z)) check += z;
      for (const v of values(net, y)) check += v;
    }
    if (!Number.isFinite(check)) throw new Error("the TypeScript pass gave no number");
    return (performance.now() - t0) / 1000;
  };
  const native = (): number => {
    const run = spawnSync(NATIVE_BINARY, ["net-bench", "--weights", "d4-500", "--positions", file, "--batch", batch.toString()], { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`the native bench failed: ${run.stderr}`);
    return (JSON.parse(run.stdout) as { seconds: number }).seconds;
  };
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the crate's own build output
  const { instance } = await WebAssembly.instantiate(readFileSync(WASM), {});
  const wasm = instance.exports as { memory: WebAssembly.Memory; alloc: (n: number) => number; bench_load: (at: number, len: number) => void; bench_run: (batch: number) => number };
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a weight set of this repo
  const input = new TextEncoder().encode(JSON.stringify({ weights: readFileSync(WEIGHTS_MODULE, "utf8"), positions: payload }));
  const at = wasm.alloc(input.length);
  new Uint8Array(wasm.memory.buffer, at, input.length).set(input);
  wasm.bench_load(at, input.length);
  const web = (): number => {
    const t0 = performance.now();
    wasm.bench_run(batch);
    return (performance.now() - t0) / 1000;
  };

  const sides: [string, () => number][] = [["ts", ts], ["native", native], ["wasm", web]];
  const times: Record<string, number[]> = { ts: [], native: [], wasm: [] };
  ts(); // the JIT's warm-up, untimed
  for (let p = 0; p < pairs; p++) {
    for (let k = 0; k < sides.length; k++) {
      const [name, run] = sides[(p + k) % sides.length];
      times[name].push(run());
    }
  }
  const ratio = (a: string, b: string): string => {
    const r = times[a].map((t, i) => t / times[b][i]);
    return `${median(r).toFixed(1)} (${Math.min(...r).toFixed(1)} to ${Math.max(...r).toFixed(1)})`;
  };
  const perRow = (name: string): string => `${((median(times[name]) / list.length) * 1000).toFixed(2)} ms`;
  console.log(`${list.length.toString()} positions of d4-500, the native and wasm passes ${batch.toString()} at a time, ${pairs.toString()} rounds of all three, order rotated`);
  console.log(`a row, median: TypeScript ${perRow("ts")}, native ${perRow("native")}, wasm ${perRow("wasm")}`);
   
  rmSync(file);
  console.log(`TypeScript / native: ${ratio("ts", "native")}; TypeScript / wasm: ${ratio("ts", "wasm")}; wasm / native: ${ratio("wasm", "native")}`);
}

await main();
