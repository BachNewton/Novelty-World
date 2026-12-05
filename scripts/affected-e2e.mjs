/**
 * Runs the e2e tests a change can reach, not every spec: `npm run test:e2e`. The rules are in
 * affected-e2e-rules.mjs. Each spec's change is measured from the last commit it passed at (the machine's test run
 * log, scripts/test-runs.mjs, from any checkout, as long as that commit is in HEAD's history), or, without one, as the
 * unit tests' selector measures it (from where this checkout's work began), whichever is nearer; committed or not.
 *
 *   npm run test:e2e                         the tests the change reaches
 *   npm run test:e2e -- --list               what that is, and why, without running it
 *   npm run test:e2e -- --all                every spec
 *   npm run test:e2e -- e2e/x.spec.ts        those specs, as Playwright takes them
 *
 * Other flags (--workers, -g, ...) go through to Playwright.
 */
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { diffBase, git, isCheck } from "./affected-tests-rules.mjs";
import { TAKES_VALUE, basesOf, lastPasses, packageReachesPages, selectSince } from "./affected-e2e-rules.mjs";
import { placeOf, readRuns } from "./test-runs.mjs";

const args = process.argv.slice(2);
const listOnly = args.includes("--list");
const forceAll = args.includes("--all");
const passed = args.filter((arg) => arg !== "--list" && arg !== "--all");
// Any argument that isn't a flag or a flag's value is a Playwright file filter: those files, as Playwright takes them.
const named = passed.some((arg, i) => !arg.startsWith("-") && !TAKES_VALUE.has(passed[i - 1]));

const root = git(process.cwd(), ["rev-parse", "--show-toplevel"]).trim();
// Only the run itself waits its turn in the machine's budget, not the choosing, which may find nothing to run.
const playwright = (extra) =>
  new Promise((resolve) => {
    const slot = path.join(root, "scripts", "slot.mjs");
    const child = spawn("node", [slot, "e2e", "--", "npx", "playwright", "test", ...extra], { cwd: root, stdio: "inherit" });
    child.on("exit", (code) => resolve(code ?? 1));
  });

if (named || forceAll) process.exit(listOnly ? 0 : await playwright(passed));

const list = (gitArgs) => git(root, gitArgs).split("\n").map((line) => line.trim()).filter(Boolean);
const e2eFiles = readdirSync(path.join(root, "e2e"))
  .filter((name) => name.endsWith(".ts"))
  .map((name) => [`e2e/${name}`, readFileSync(path.join(root, "e2e", name), "utf8")]);
const specs = Object.fromEntries(e2eFiles.filter(([file]) => file.endsWith(".spec.ts")));
const helpers = Object.fromEntries(e2eFiles.filter(([file]) => !file.endsWith(".spec.ts")));
const projects = new Set(readdirSync(path.join(root, "src", "projects")));

const ancestors = list(["rev-list", "--topo-order", "HEAD"]);
const { runs } = readRuns((await placeOf(root)).log);
const bases = basesOf(Object.keys(specs), lastPasses(runs, ancestors), diffBase(root), ancestors);
const uncommitted = [...list(["diff", "--name-only", "--no-renames", "--cached"]), ...list(["ls-files", "--others", "--modified", "--exclude-standard"])];
const packageNow = readFileSync(path.join(root, "package.json"), "utf8");
const packageBefore = (commit) => {
  try {
    return git(root, ["show", `${commit}:package.json`]);
  } catch {
    return "";
  }
};
const changes = new Map(
  [...new Set(Object.values(bases).map(({ commit }) => commit))].map((commit) => [
    commit,
    [...new Set([...list(["diff", "--name-only", "--no-renames", commit, "HEAD"]), ...uncommitted])].filter(
      (p) => !isCheck(p) && (p !== "package.json" || packageReachesPages(packageBefore(commit), packageNow)),
    ),
  ]),
);
const { groups } = selectSince(bases, changes, specs, projects, helpers);

const chosen = groups.flatMap((group) => group.runs);
const total = Object.keys(specs).length;
console.log(`e2e: ${chosen.length} of ${total} specs.`);
for (const group of groups) {
  const reached = group.all === null ? `${group.runs.length} reached` : `every one (${group.all})`;
  console.log(`  measured from ${group.from}, ${group.specs} specs: ${reached}`);
  if (group.all === null) for (const { spec, lines, why } of group.runs) console.log(`    ${spec}${lines === null ? "" : `:${lines.join(",")}`}  (${why})`);
}
if (listOnly || chosen.length === 0) process.exit(0);
// Every spec whole is the whole suite, which needs no file named.
const locations =
  chosen.length === total && chosen.every(({ lines }) => lines === null)
    ? []
    : chosen.flatMap(({ spec, lines }) => (lines === null ? [spec] : lines.map((line) => `${spec}:${line}`)));
process.exit(await playwright([...locations, ...passed]));
