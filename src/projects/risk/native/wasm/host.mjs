// The JavaScript side of the crate's WebAssembly build (`wasm/src/lib.rs`): loads the module and
// calls its functions through its memory. Run as a script, it answers one call for a test:
//   node host.mjs <module.wasm> net-fingerprint|net-outputs <fixture.json.gz> [<weights module.ts>]
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

/** The module at `path`, with `call(name, text)`: the function's answer to the input `text`. */
export async function load(path) {
  const { instance } = await WebAssembly.instantiate(readFileSync(path), {});
  const wasm = instance.exports;
  const call = (name, text) => {
    const bytes = new TextEncoder().encode(text);
    const at = wasm.alloc(bytes.length);
    new Uint8Array(wasm.memory.buffer, at, bytes.length).set(bytes);
    wasm[name](at, bytes.length);
    return new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.answer_ptr(), wasm.answer_len()));
  };
  return { call, exports: wasm };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [module, fn, fixture, weights] = process.argv.slice(2);
  const calls = { "net-fingerprint": "net_fingerprint", "net-outputs": "net_outputs" };
  if (!(fn in calls)) throw new Error(`no call "${fn}"`);
  const { call } = await load(module);
  const input = JSON.stringify({
    fixture: JSON.parse(gunzipSync(readFileSync(fixture)).toString("utf8")),
    weights: weights ? readFileSync(weights, "utf8") : null,
  });
  process.stdout.write(call(calls[fn], input) + "\n");
}
