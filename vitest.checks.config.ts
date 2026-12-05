// Config for `npm run check -- <files>`: the checks Claude writes to verify its own work, `*.check.ts` beside the
// code they check. No suite runs them; each is run by name, when the question it answers comes up again.
import { defineConfig } from "vitest/config";
import path from "path";
import { CHECKS, NESTED_CHECKOUTS } from "./vitest.config";
import { VitestLoadReporter } from "./scripts/load-reporters.mjs";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    include: CHECKS,
    reporters: ["default", new VitestLoadReporter("check")],
    exclude: ["e2e/**", "node_modules/**", ...NESTED_CHECKOUTS],
  },
});
