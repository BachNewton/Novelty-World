/**
 * Runs the checks named, inside the machine's budget: `npm run check -- <file.check.ts...> [vitest flags]`.
 *
 * A check (`*.check.ts`, beside the code it checks) is how Claude verifies its own work, the way a person tries a
 * change by hand: run when that question comes up, never by a suite. So the checks are always named, never run all
 * at once.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isCheck } from "./affected-tests-rules.mjs";

const args = process.argv.slice(2);
if (!args.some(isCheck)) {
  console.error("[check] Name the checks to run: npm run check -- <path/to/thing.check.ts> ...");
  console.error("[check] Checks run by name, when their question comes up; none runs them all as a suite.");
  process.exit(2);
}

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const slot = path.join(root, "scripts", "slot.mjs");
const child = spawn(
  "node",
  [slot, "unit", "--", "npx", "vitest", "run", "--config", "vitest.checks.config.ts", ...args],
  { cwd: root, stdio: "inherit" },
);
child.on("exit", (code) => process.exit(code ?? 1));
