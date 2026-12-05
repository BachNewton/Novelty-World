#!/usr/bin/env node
/**
 * Which tests earn their cost, and which checks should be tests, from the machine's test run log
 * (scripts/test-runs.mjs) and the commits of the window. The rules are in test-value-rules.mjs.
 *
 * Per unit test file and e2e spec: its runs, its worker time (and GPU page time, for a spec), its real failures and
 * catches apart from failures under load, and how many commits touched the code it covers (a unit test's import
 * closure, as the test selector walks it; a spec's e2e-covers or home). From those, review candidates (covered code
 * changed often, never failed for real, among the costliest) and tests that fail only under load. And the checks that
 * passed at one commit and failed at a later one: a break no test caught, each a case for promoting that check.
 *
 * Evidence for Claude to propose demotions and promotions to the owner; the report never acts on a flag.
 *
 *   npm run test-value                    the last 28 days
 *   npm run test-value -- --days 7
 *   npm run test-value -- --log <file>    another log, such as a hand-made one
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { createVitest } from "vitest/node";
import { git, homeOf } from "./affected-tests-rules.mjs";
import { makeWalker, norm } from "./affected-tests-graph.mjs";
import { specUse } from "./e2e-claims.mjs";
import { placeOf, readRuns } from "./test-runs.mjs";
import { CHANGED_OFTEN, COSTLY_SHARE, checkBreaks, checkLog, commitsTouching, e2eCovers, flagRows, testStats } from "./test-value-rules.mjs";

const { values } = parseArgs({ options: { days: { type: "string", default: "28" }, log: { type: "string" } } });
const days = Number(values.days);
if (!(days > 0)) throw new Error(`--days takes a positive number, not "${values.days}"`);

const root = git(process.cwd(), ["rev-parse", "--show-toplevel"]).trim();
const log = values.log ?? (await placeOf(root)).log;
const { runs, unreadable } = readRuns(log);
const to = Date.now();
const window = { from: to - days * 86_400_000, to };
const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const time = (ms) => (ms >= 3_600_000 ? `${(ms / 3_600_000).toFixed(1)} h` : ms >= 60_000 ? `${(ms / 60_000).toFixed(1)} min` : `${(ms / 1000).toFixed(1)} s`);
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

// HEAD's own commits in the window, each with the files it touched.
const commits = git(root, [
  "-c", "core.quotePath=false", "log", "--no-merges", "--no-renames", "--name-only",
  `--since=@${Math.floor(window.from / 1000)}`, "--format=%x00%H", "HEAD",
])
  .split("\0")
  .slice(1)
  .map((chunk) => {
    const [hash, ...files] = chunk.split("\n").filter(Boolean);
    return { hash, files };
  });

const projects = new Set(readdirSync(path.join(root, "src", "projects")));
const rows = testStats(runs, window).map((row) => ({ ...row, exists: existsSync(path.join(root, row.file)), covered: null, home: null, gpu: null, pages: 0 }));

// Unit tests: what their import closures reach, walked the way the test selector walks them.
process.env.TEST = "true";
process.env.VITEST = "true";
process.env.NODE_ENV ??= "test";
const keyOf = new Map(commits.flatMap((commit) => commit.files).map((file) => [file, norm(path.join(root, file))]));
async function coverUnits(config) {
  const wanted = new Map(rows.filter((row) => row.lane === "unit" && row.exists).map((row) => [norm(path.join(root, row.file)), row]));
  const vitest = await createVitest("test", { run: true, watch: false, config, passWithNoTests: true, root });
  try {
    const { closureOf } = makeWalker();
    const specs = (await vitest.globTestSpecifications()).filter((spec) => wanted.has(norm(spec.moduleId)));
    await Promise.all(
      specs.map(async (spec) => {
        const row = wanted.get(norm(spec.moduleId));
        const closure = await closureOf(spec.project, [spec.moduleId, ...spec.project.config.setupFiles]);
        const inGraph = (file) => closure.paths.has(keyOf.get(file));
        row.covered = commitsTouching(commits, inGraph);
        // A test that reads the disk reaches its home by path too, so the selector runs it for every change there.
        const homes = closure.disk ? homeOf(row.file, projects) : null;
        if (homes !== null) row.home = commitsTouching(commits, (file) => inGraph(file) || homes.some((home) => file.startsWith(home)));
      }),
    );
  } finally {
    await vitest.close();
  }
}
await coverUnits(undefined);
await coverUnits("vitest.slow.config.ts");

// E2E specs: what their covers name, and the GPU pages one of their tests holds.
const e2eFiles = readdirSync(path.join(root, "e2e"))
  .filter((name) => name.endsWith(".ts"))
  .map((name) => [`e2e/${name}`, readFileSync(path.join(root, "e2e", name), "utf8")]);
const specs = Object.fromEntries(e2eFiles.filter(([file]) => file.endsWith(".spec.ts")));
const helpers = Object.fromEntries(e2eFiles.filter(([file]) => !file.endsWith(".spec.ts")));
for (const row of rows.filter((candidate) => candidate.lane === "e2e" && candidate.file in specs)) {
  row.covered = commitsTouching(commits, e2eCovers(row.file, specs[row.file], helpers, projects));
  const use = specUse(specs[row.file], helpers);
  row.gpu = use.gpu;
  row.pages = use.gpu === null ? 0 : use.pages;
}

// Checks: the commit each run was at. A check run records none, so it is read from its branch's history at the time.
const commitAt = (record) => {
  if (record.commit) return record.commit;
  if (record.branch === "HEAD") return null;
  try {
    return git(root, ["rev-list", "-1", `--before=@${Math.floor(record.start / 1000)}`, record.branch]).trim() || null;
  } catch {
    return null;
  }
};
const between = (passed, failed) => {
  const [a, b] = [commitAt(passed), commitAt(failed)];
  if (a === null || b === null) return { known: false, lines: [] };
  const lines = git(root, ["log", "--no-merges", "--format=%h %s", `${a}..${b}`]).split("\n").filter(Boolean);
  return { known: true, same: a === b, lines };
};

const { review, loadOnly } = flagRows(rows);
const listed = (lines, cap = 20) => (lines.length > cap ? [...lines.slice(0, cap), `  ... and ${lines.length - cap} more`] : lines);
const breaks = checkBreaks(runs, window);
const checks = checkLog(runs, window);
const lane = (name) => rows.filter((row) => row.lane === name);
const counts = (row) => {
  const parts = [`${plural(row.catches, "catch", "catches")}`];
  const failed = [row.real && `${row.real} real`, row.load && `${row.load} under load`, row.unclear && `${row.unclear} unclear`].filter(Boolean);
  if (failed.length > 0) parts.push(`failures: ${failed.join(", ")}`);
  return parts.join("; ");
};
const covered = (row) => {
  if (!row.exists) return "gone";
  if (row.covered === null) return "code ?";
  return row.home === null || row.home === row.covered ? plural(row.covered, "commit") : `${row.covered} (${row.home} home) commits`;
};

const out = [];
const firstRun = runs.length === 0 ? null : Math.min(...runs.map((record) => record.start));
out.push(`Test value over the last ${days} days (${day(window.from)} to ${day(to)}), ${plural(commits.length, "commit")} on HEAD. Log: ${log}`);

out.push("", "Summary");
for (const [name, noun] of [["unit", "test file"], ["e2e", "spec"]]) {
  const these = lane(name);
  const ms = these.reduce((sum, row) => sum + row.ms, 0);
  const pageMs = these.reduce((sum, row) => sum + row.ms * row.pages, 0);
  const caught = these.filter((row) => row.catches > 0);
  out.push(
    `  ${name}: ${plural(these.length, noun)}, ${plural(these.reduce((sum, row) => sum + row.runs, 0), "file run")}, ${time(ms)} of worker time` +
      `${name === "e2e" ? ` (${time(pageMs)} of GPU page time)` : ""}; ` +
      `${caught.length} caught something real (${plural(caught.reduce((sum, row) => sum + row.catches, 0), "catch", "catches")}), ` +
      `${these.filter((row) => row.real === 0 && row.load + row.unclear > 0).length} failed only under load`,
  );
}
out.push(`  checks: ${plural(checks.runs, "run")} of ${plural(checks.checks, "check")}; ${plural(breaks.length, "break")} between runs`);

out.push("", "Checks that broke between runs (passed, then failed for real at a later run)");
if (breaks.length === 0) {
  out.push(
    checks.runs < 20
      ? `  none, from ${plural(checks.runs, "check run")}: too few to say checks are enough.`
      : `  none, from ${plural(checks.runs, "check run")}.`,
  );
}
for (const { file, passed, failed } of breaks) {
  const span = between(passed, failed);
  out.push(`  ${file}: passed ${day(passed.start)} (${passed.branch}), failed ${day(failed.start)} (${failed.branch})`);
  for (const failure of failed.failures.filter((candidate) => candidate.file === file)) out.push(`    failed: ${failure.id}`);
  if (!span.known) out.push("    commits between: unknown (a branch gone or detached)");
  else if (span.same) out.push("    no commit between: the failure was uncommitted work, not a break that landed");
  else {
    out.push(`    commits between: ${span.lines.length}`);
    for (const line of span.lines.slice(0, 8)) out.push(`      ${line}`);
    if (span.lines.length > 8) out.push(`      ... and ${span.lines.length - 8} more`);
  }
}

for (const [name, title] of [["unit", "Costliest test files (unit and slow)"], ["e2e", "Costliest specs (e2e)"]]) {
  const top = lane(name).sort((a, b) => b.ms - a.ms).slice(0, 12);
  out.push("", `${title}, by worker time: time, runs, commits touching its code, catches`);
  if (top.length === 0) out.push("  none ran in the window");
  for (const row of top) {
    const gpu = row.gpu === null ? "" : `  ${row.gpu} x${row.pages}: ${time(row.ms * row.pages)} page time`;
    out.push(`  ${time(row.ms).padStart(9)}  ${String(row.runs).padStart(4)} runs  ${covered(row).padEnd(22)}  ${counts(row)}${gpu}  ${row.file}`);
  }
}

out.push("", `Review candidates (code changed in ${CHANGED_OFTEN}+ commits, never failed for real, in its lane's costliest ${COSTLY_SHARE * 100}%)`);
if (review.length === 0) out.push("  none");
out.push(
  ...listed(
    review
      .sort((a, b) => b.ms - a.ms)
      .map((row) => {
        const load = row.load + row.unclear;
        return `  ${row.file}: ${plural(row.covered, "commit")} touched its code, no real failure in ${plural(row.runs, "run")}, ${time(row.ms)}${load > 0 ? `, ${plural(load, "failure")} under load` : ""}`;
      }),
  ),
);

out.push("", "Failed only under load (fragile, not catching)");
if (loadOnly.length === 0) out.push("  none");
for (const row of loadOnly.sort((a, b) => b.load + b.unclear - (a.load + a.unclear))) {
  const parts = [row.load && `${plural(row.load, "timeout")} under load`, row.unclear && `${row.unclear} unclear (Playwright, under load, not a test timeout)`].filter(Boolean);
  out.push(`  ${row.file}: ${parts.join(", ")} in ${plural(row.runs, "run")}${row.exists ? "" : " (gone)"}`);
}

out.push("", "What the window lacks");
if (firstRun === null || firstRun > window.from) {
  out.push(`  The log begins ${firstRun === null ? "nowhere: it is empty" : day(firstRun)}, so the window's first ${firstRun === null ? days : Math.ceil((firstRun - window.from) / 86_400_000)} days have no runs.`);
}
out.push(
  checks.since === null
    ? "  Check runs: none logged yet, so nothing says whether checks are enough."
    : `  Check runs: logged since ${day(checks.since)}, ${plural(checks.runs, "run")} in the window. No check breaks is no evidence until they have run for weeks.`,
  "  Check and unit runs record no commit and no clean-tree flag (only Playwright runs do): a check run's commit is read from its",
  "  branch's history at the time, and a unit catch may be work in progress being fixed rather than a break that landed.",
  "  E2E time is per spec file: the log keeps no per-test durations, so a costly test in a spec doesn't show on its own.",
  "  GPU pages are read from each spec's text today, not recorded per run.",
  "  Covered code is today's (unit closures from today's import graph, e2e covers from today's specs), counted over HEAD's",
  "  commits; a change to what every spec stands on (src/shared, the relay, config) counts for no spec. A unit test that",
  "  reads the disk also shows its home's count (its project, which the selector runs it for); its flags go by its graph.",
);
const gone = rows.filter((row) => !row.exists).length;
if (gone > 0) out.push(`  ${plural(gone, "test file")} that ran in the window no longer exist ("gone"); none is a review candidate.`);
if (unreadable > 0) out.push(`  ${plural(unreadable, "line")} of the log could not be read.`);
console.log(out.join("\n"));
