// The crate's WebAssembly module for a real table's seat, written as the module the seated bot
// imports (`bots/learned-v4/module.ts`): the crate built for `wasm32-unknown-unknown` with the
// seat's weight set alone, as base64, so a server bundles it like any other source and nothing
// reads a file at run time. Run it after any change to the crate that the seat should play:
//
//   npm run slot -- build -- node src/projects/risk/native/wasm/seat-module.mjs
//
// Needs the `wasm32-unknown-unknown` target (`rustup target add wasm32-unknown-unknown`).
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const NATIVE = fileURLToPath(new URL("../", import.meta.url));
// A target folder of its own: the build's features differ from the crate's tests' wasm build.
const TARGET = path.join(NATIVE, "target/wasm-seat");
const OUT = fileURLToPath(new URL("../../bots/learned-v4/module.ts", import.meta.url));

const build = spawnSync(
  "cargo",
  ["build", "--release", "--target", "wasm32-unknown-unknown", "--no-default-features", "--manifest-path", path.join(NATIVE, "wasm/Cargo.toml"), "--target-dir", TARGET],
  { stdio: "inherit" },
);
if (build.status !== 0) throw new Error("the wasm32 build failed (is the wasm32-unknown-unknown target installed?)");

// eslint-disable-next-line security/detect-non-literal-fs-filename -- the crate's own build output, a path built from this script's constants
const wasm = readFileSync(path.join(TARGET, "wasm32-unknown-unknown/release/risk_native_wasm.wasm"));
// eslint-disable-next-line security/detect-non-literal-fs-filename -- the seated bot's module, a path built from this script's own place
writeFileSync(
  OUT,
  `// The native crate as WebAssembly, in base64: written by \`native/wasm/seat-module.mjs\`, never by hand.\nexport const MODULE =\n  "${wasm.toString("base64")}";\n`,
);
console.log(`${OUT}: ${(wasm.length / 1e6).toFixed(1)} MB of WebAssembly`);
