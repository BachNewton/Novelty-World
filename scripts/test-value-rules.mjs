// The rules of the test value report (test-value.mjs), apart from git and Vitest so they can be tested: what each
// test and spec cost over a window of the run log (scripts/test-runs.mjs), what it caught, and which checks broke
// between one run and the next.

import { NOT_SERVED, globToRegExp, helpersReached, projectOfSpec, readSpec } from "./affected-e2e-rules.mjs";

/** The lane each kind of run belongs to. */
export const LANES = { vitest: "unit", "vitest-slow": "unit", playwright: "e2e", check: "check" };

/** Commits in the window touching a test's code before its change counts as frequent. */
export const CHANGED_OFTEN = 10;

/** The share of a lane's tests, costliest first, whose cost counts as high. */
export const COSTLY_SHARE = 0.25;

/**
 * What a failure says about its test: "real" with capacity, "load" for a timeout under load (a saturated CPU, or
 * other browsers on the GPU). A Playwright failure under load that isn't a test timeout is "unclear": its `expect`
 * waits time out too, and the log doesn't mark those. A unit failure that isn't a timeout is real at any load: an
 * assertion doesn't wait on the clock.
 */
export function failureKind(kind, { timeout, verdict }) {
  if (verdict === "capacity") return "real";
  if (timeout) return "load";
  return kind === "playwright" ? "unclear" : "real";
}

/** Whether a run falls in a window: any overlap, as test-history counts it. */
export const inWindow = (record, { from, to }) => record.end >= from && record.start <= to;

const byStart = (runs) => [...runs].sort((a, b) => a.start - b.start);

/** Each file's state in a run that ran it: "fail" (a real failure), "load" (only load or unclear ones) or "pass". */
function stateOf(record, file) {
  const kinds = record.failures.filter((failure) => failure.file === file).map((failure) => failureKind(record.kind, failure));
  if (kinds.includes("real")) return "fail";
  if (kinds.length > 0) return "load";
  return record.interrupted ? null : "pass";
}

/**
 * Per test file (unit) and spec (e2e), over the runs in a window: runs, worker ms, failures by kind, and catches.
 * A catch is a run of real failures in one checkout: a file failing again in the next run there is the same catch
 * being fixed, a run failing only under load leaves it open, and the runs before the window decide whether the first
 * in it is new. `{ lane, file, ... }` rows.
 */
export function testStats(allRuns, window) {
  const rows = new Map();
  const failing = new Map();
  for (const record of byStart(allRuns)) {
    const lane = LANES[record.kind];
    if (lane === undefined || lane === "check") continue;
    const counted = inWindow(record, window);
    for (const [file, ms] of Object.entries(record.files)) {
      const state = stateOf(record, file);
      const key = `${record.checkout}|${lane}|${file}`;
      const caught = state === "fail" && failing.get(key) !== true;
      if (state === "pass" || state === "fail") failing.set(key, state === "fail");
      if (!counted) continue;
      const row = rows.get(`${lane}|${file}`) ?? { lane, file, runs: 0, ms: 0, real: 0, load: 0, unclear: 0, catches: 0 };
      row.runs++;
      row.ms += ms;
      if (caught) row.catches++;
      for (const failure of record.failures) if (failure.file === file) row[failureKind(record.kind, failure)]++;
      rows.set(`${lane}|${file}`, row);
    }
  }
  return [...rows.values()];
}

/**
 * The checks that passed in one run and failed for real in the next run of that check, in any checkout: something
 * changed between them that no test caught. Only a failure inside the window counts; the pass before it may be older.
 * A run that failed only under load, or was interrupted, decides nothing. `[{ file, passed, failed }]`, the records.
 */
export function checkBreaks(allRuns, window) {
  const last = new Map();
  const breaks = [];
  for (const record of byStart(allRuns.filter((run) => run.kind === "check"))) {
    for (const file of Object.keys(record.files)) {
      const state = stateOf(record, file);
      if (state !== "pass" && state !== "fail") continue;
      const before = last.get(file);
      if (state === "fail" && before?.state === "pass" && inWindow(record, window)) breaks.push({ file, passed: before.record, failed: record });
      last.set(file, { state, record });
    }
  }
  return breaks;
}

/** What the log holds of check runs: the first ever, and the runs and checks in the window. */
export function checkLog(allRuns, window) {
  const checks = allRuns.filter((run) => run.kind === "check");
  const inside = checks.filter((run) => inWindow(run, window));
  return {
    since: checks.length === 0 ? null : Math.min(...checks.map((run) => run.start)),
    runs: inside.length,
    checks: new Set(inside.flatMap((run) => Object.keys(run.files))).size,
  };
}

/** How many of `commits` (`{ files }`, repo paths) touched a file `covers` accepts. */
export const commitsTouching = (commits, covers) => commits.filter((commit) => commit.files.some(covers)).length;

/**
 * What an e2e spec guards, as a test of a repo path: its tests' `e2e-covers` globs (or its project's home where a
 * test names none), the spec itself and the helpers it imports. What no page serves is no change to it, and neither
 * is what every page stands on (src/shared, the relay, config), which runs every spec and is no one spec's code.
 */
export function e2eCovers(spec, text, helpers, projects) {
  const project = projectOfSpec(spec, projects);
  const home = project === undefined ? ["src/projects/**", "public/**"] : [`src/projects/${project}/**`, `public/${project}/**`];
  const globs = [...new Set(readSpec(text).flatMap((test) => test.covers ?? home))].map(globToRegExp);
  const own = new Set([spec, ...helpersReached(text, helpers)]);
  const unserved = NOT_SERVED.map(globToRegExp);
  return (file) => own.has(file) || (!unserved.some((glob) => glob.test(file)) && globs.some((glob) => glob.test(file)));
}

/**
 * The flags on each row (`{ lane, file, exists, ms, real, load, unclear, catches, covered }`, covered the commits
 * touching its code, or null where unknown). Review: its code changed often, it never failed for real, and it is
 * among its lane's costliest. Load only: it failed, but never for real.
 */
export function flagRows(rows) {
  const costly = new Map();
  for (const lane of new Set(rows.map((row) => row.lane))) {
    const costs = rows.filter((row) => row.lane === lane && row.exists).map((row) => row.ms).sort((a, b) => b - a);
    costly.set(lane, costs[Math.max(0, Math.ceil(costs.length * COSTLY_SHARE) - 1)] ?? Infinity);
  }
  const review = rows.filter(
    (row) => row.exists && row.real === 0 && row.covered !== null && row.covered >= CHANGED_OFTEN && row.ms >= costly.get(row.lane),
  );
  const loadOnly = rows.filter((row) => row.real === 0 && row.load + row.unclear > 0);
  return { review, loadOnly };
}
