// The JavaScript side of the crate's WebAssembly build (`wasm/src/lib.rs`): loads the module and
// calls its functions through its memory. Run as a script, it answers one call for a test:
//   node host.mjs <module.wasm> net-fingerprint|net-outputs <fixture.json.gz> [<weights module.ts>]
//   node host.mjs <module.wasm> decide <requests.json>   (a list of decisions; answers each, in order)
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

/** The module at `path`, with `call(name, text)`: the function's answer to the input `text`. */
export async function load(path) {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a path the test or tool running this host names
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
  if (fn === "decide") {
    const { call } = await load(module);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a path the test or tool running this host names
    const requests = JSON.parse(readFileSync(fixture, "utf8"));
    process.stdout.write(JSON.stringify(requests.map((r) => JSON.parse(call("decide", JSON.stringify(r))))) + "\n");
    process.exit(0);
  }
  const calls = { "net-fingerprint": "net_fingerprint", "net-outputs": "net_outputs" };
  if (!(fn in calls)) throw new Error(`no call "${fn}"`);
  const { call } = await load(module);
  const input = JSON.stringify({
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a path the test or tool running this host names
    fixture: JSON.parse(gunzipSync(readFileSync(fixture)).toString("utf8")),
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a path the test or tool running this host names
    weights: weights ? readFileSync(weights, "utf8") : null,
  });
  process.stdout.write(call(calls[fn], input) + "\n");
}
