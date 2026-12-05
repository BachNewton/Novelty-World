import { defineConfig } from "vitest/config";
import path from "path";
import { VitestLoadReporter } from "./scripts/load-reporters.mjs";
import { requireSlot } from "./scripts/machine-budget.mjs";

requireSlot("A vitest run", { interactiveOk: true });

// Other checkouts nested inside this one: agent worktrees under
// `.claude/worktrees/` and `.opencode/worktrees/`. To this checkout they don't
// exist: a worktree's tests run only from inside that worktree.
export const NESTED_CHECKOUTS = [".claude/**", ".opencode/worktrees/**"];

// Checks (`*.check.ts`) are Claude's verification of its own work, run by name with `npm run check`
// (vitest.checks.config.ts), never by a suite.
export const CHECKS = ["**/*.check.ts", "**/*.check.tsx"];

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    // The second prints the machine's load with any failure (scripts/load-reporters.mjs).
    reporters: ["default", new VitestLoadReporter()],
    // *.slow.test.ts files are excluded from the default suite — they take
    // tens of seconds and are run explicitly via `npm run test:slow`.
    exclude: ["e2e/**", "node_modules/**", "**/*.slow.test.ts", ...CHECKS, ...NESTED_CHECKOUTS],
    // `vitest bench` discovers files independently of `test.exclude`.
    benchmark: {
      exclude: ["node_modules/**", ...NESTED_CHECKOUTS],
    },
  },
});
