import { defineConfig } from "@playwright/test";
import { resultsDir } from "./e2e/run-dir";
import { requireSlot } from "./scripts/machine-budget.mjs";

requireSlot("An e2e run", { kinds: ["e2e", "all"] });

/**
 * Every run is self-contained, so any number can go at once: it builds and
 * serves the app itself (e2e/next-server.ts) and starts its own multiplayer
 * relay (relay/main.ts) and its page gate (scripts/page-gate.mjs), each on a port the OS picks, and
 * writes to its own folders: the build to `.next-e2e/run-<id>/` (deleted when
 * the run ends) and test output to `test-results/run-<id>/` (traces and
 * screenshots only when a test failed; Playwright's own `.last-run.json` is
 * always written). The build is a snapshot of the code when the run starts: edits
 * saved during the run never reach it.
 *
 * E2E_BASE_URL=http://localhost:3001 runs against a server that is already up
 * (the dev server, for quick debugging) instead of building one.
 */

// The runner names the run after its own process; its workers load this config again and inherit the name.
process.env.E2E_RUN_ID ??= String(process.pid);
const RUN_ID = process.env.E2E_RUN_ID;
const ownServer = process.env.E2E_BASE_URL === undefined;
// The GPU pages the slot gave this run, every one of which is counted on the Radeon (scripts/machine-budget.mjs).
const CLAIM = process.env.MACHINE_CLAIM;
if (CLAIM === undefined) throw new Error("An e2e run's slot says what it claimed (MACHINE_CLAIM): run it through scripts/slot.mjs.");
const claimedPages = (JSON.parse(CLAIM) as { radeon: number }).radeon;

export default defineConfig({
  testDir: "./e2e",
  outputDir: resultsDir(RUN_ID),
  timeout: 30_000,
  retries: 0,
  // The second prints the machine's load with any failure (scripts/load-reporters.mjs).
  reporter: [["list"], ["./e2e/load-reporter.ts"]],
  fullyParallel: true,
  // What the machine's budget gave this run (scripts/machine-budget.mjs); `--workers` overrides.
  workers: process.env.SLOT_WORKERS === undefined ? "50%" : Number(process.env.SLOT_WORKERS),
  globalTeardown: "./e2e/global-teardown.ts",
  use: {
    // Set in the runner by the Next server's startup line (below), before any worker starts; or by hand.
    baseURL: process.env.E2E_BASE_URL,
  },
  webServer: [
    {
      name: "Relay",
      command: "npx tsx relay/main.ts",
      // ROOM_LIST=local serves the room list's local stand-in too, so no spec reaches Supabase.
      env: { PORT: "0", ROOM_LIST: "local" },
      // Playwright stores a startup line's named groups as env vars: E2E_RELAY_PORT here, E2E_BASE_URL below.
      // `new RegExp` because the tsconfig's ES2017 target rejects named groups in a regex literal.
      wait: { stdout: new RegExp("listening on port (?<e2e_relay_port>\\d+)") },
    },
    {
      name: "Page gate",
      // Holds the run's tests to the pages it claimed (scripts/page-gate.mjs, e2e/test.ts).
      command: `node scripts/page-gate.mjs ${claimedPages}`,
      wait: { stdout: new RegExp("page gate on port (?<e2e_page_gate_port>\\d+)") },
    },
    ...(ownServer
      ? [
          {
            name: "Next",
            command: "npx tsx e2e/next-server.ts",
            // Build Together keeps its worlds in the server's memory, so no spec reaches Supabase.
            env: { BUILD_TOGETHER_STORE: "memory" },
            wait: { stdout: new RegExp("Local:\\s+(?<e2e_base_url>http://\\S+)") },
            timeout: 300_000,
          },
        ]
      : []),
  ],
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
});
