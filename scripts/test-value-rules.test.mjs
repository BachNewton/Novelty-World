import { describe, expect, it } from "vitest";
import { checkBreaks, e2eCovers, failureKind, flagRows, testStats } from "./test-value-rules.mjs";

const A = "C:/checkouts/a";
const B = "C:/checkouts/b";

function run(start, { checkout = A, kind = "vitest", files, failures = [], interrupted = false }) {
  return { kind, checkout, branch: "main", start: start * 1000, end: (start + 1) * 1000, files, failures, interrupted };
}

const failure = (file, { timeout = false, verdict = "capacity" } = {}) => ({ id: `${file} > t`, file, timeout, ms: 100, verdict });

describe("failureKind", () => {
  it("tells a real failure from one under load, by verdict and by what can time out unmarked", () => {
    expect(failureKind("vitest", { timeout: true, verdict: "capacity" })).toBe("real");
    expect(failureKind("vitest", { timeout: true, verdict: "saturated" })).toBe("load");
    expect(failureKind("playwright", { timeout: true, verdict: "contended" })).toBe("load");
    expect(failureKind("vitest", { timeout: false, verdict: "saturated" })).toBe("real");
    expect(failureKind("playwright", { timeout: false, verdict: "saturated" })).toBe("unclear");
  });
});

describe("testStats", () => {
  it("counts a run of real failures in one checkout as one catch, carrying state from before the window", () => {
    const x = "x.test.ts";
    const rows = testStats(
      [
        run(0, { files: { [x]: 10 }, failures: [failure(x)] }),
        run(100, { files: { [x]: 10 }, failures: [failure(x)] }),
        run(110, { files: { [x]: 10 } }),
        run(120, { files: { [x]: 10 }, failures: [failure(x)] }),
        run(130, { checkout: B, files: { [x]: 10 }, failures: [failure(x)] }),
        run(140, { files: { [x]: 10 }, failures: [failure(x, { timeout: true, verdict: "saturated" })] }),
        run(150, { files: { [x]: 10 }, failures: [failure(x)] }),
      ],
      { from: 50_000, to: 200_000 },
    );
    expect(rows).toEqual([{ lane: "unit", file: x, runs: 6, ms: 60, real: 4, load: 1, unclear: 0, catches: 2 }]);
  });

  it("counts a run overlapping the window's start, and leaves out one that ended before it", () => {
    const rows = testStats([run(8, { files: { "x.test.ts": 1 } }), run(9.5, { files: { "x.test.ts": 1 } })], { from: 10_000, to: 20_000 });
    expect(rows[0].runs).toBe(1);
  });
});

describe("checkBreaks", () => {
  const c = "a.check.ts";
  const check = (start, options) => run(start, { kind: "check", files: { [c]: 5 }, ...options });

  it("finds a pass then a real failure at a later run, in any checkout, once", () => {
    const passed = check(10);
    const failed = check(20, { checkout: B, failures: [failure(c)] });
    const breaks = checkBreaks([check(30, { failures: [failure(c)] }), failed, passed], { from: 0, to: 100_000 });
    expect(breaks).toEqual([{ file: c, passed, failed }]);
  });

  it("skips a failure under load and an interrupted run, which say nothing about the check", () => {
    const breaks = checkBreaks(
      [check(10), check(20, { failures: [failure(c, { timeout: true, verdict: "saturated" })] }), check(30, { interrupted: true }), check(40)],
      { from: 0, to: 100_000 },
    );
    expect(breaks).toEqual([]);
  });

  it("counts a failure in the window after a pass before it, but not a break that ended before the window", () => {
    const runs = [check(10), check(20, { failures: [failure(c)] }), check(30), check(60, { failures: [failure(c)] })];
    expect(checkBreaks(runs, { from: 50_000, to: 100_000 }).map((found) => found.failed.start)).toEqual([60_000]);
  });
});

describe("e2eCovers", () => {
  const projects = new Set(["frogmino", "risk"]);

  it("reads a spec's covers, falls back to its home for a test naming none, and leaves out what no page serves", () => {
    const text = [
      'import { test } from "./test";',
      'import { join } from "./frogmino-helpers";',
      "// e2e-covers: src/shared/lib/peer/**",
      'test("online", () => {});',
      'test("local", () => {});',
    ].join("\n");
    const covers = e2eCovers("e2e/frogmino-online.spec.ts", text, { "e2e/frogmino-helpers.ts": "", "e2e/test.ts": "" }, projects);
    expect(covers("src/shared/lib/peer/room.ts")).toBe(true);
    expect(covers("src/projects/frogmino/store.ts")).toBe(true);
    expect(covers("src/projects/frogmino/logic.test.ts")).toBe(false);
    expect(covers("src/projects/risk/store.ts")).toBe(false);
    expect(covers("e2e/frogmino-helpers.ts")).toBe(true);
  });
});

describe("flagRows", () => {
  const row = (file, ms, covered, { real = 0, load = 0, exists = true } = {}) => ({ lane: "unit", file, exists, ms, real, load, unclear: 0, catches: real, covered });

  it("flags only a costly, never-failing test whose code changed often, and a test failing only under load", () => {
    const rows = [
      row("costly-quiet", 900, 30),
      row("costly-catching", 800, 30, { real: 1 }),
      row("cheap", 10, 30),
      row("stable", 700, 2),
      row("gone", 1000, null, { exists: false, load: 2 }),
      ...Array.from({ length: 8 }, (_, i) => row(`filler-${i}`, 1, 0)),
    ];
    const { review, loadOnly } = flagRows(rows);
    expect(review.map((found) => found.file)).toEqual(["costly-quiet"]);
    expect(loadOnly.map((found) => found.file)).toEqual(["gone"]);
  });
});
