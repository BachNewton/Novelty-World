// The rules of the e2e selector (affected-e2e.mjs), apart from git and Playwright so they can be tested.
//
// An e2e test loads the app by URL, so no import graph links it to the code it checks. Instead a test names what it
// guards: a `// e2e-covers:` line of repo-relative globs, just above the test (that test only) or before the first
// test (the whole spec). A test with no covers of its own or its spec's guards its whole project. A change runs the
// tests whose covers it touches, a spec it edits whole, and everything when it reaches what every page stands on.
//
// Each spec's change is measured from the last commit it passed at, as the test run log records it (any checkout's,
// as long as the commit is in HEAD's history), or from where this checkout's work began, whichever is nearer HEAD.

/** Playwright's flags that take the next argument as their value, so it is no file filter. */
export const TAKES_VALUE = new Set(["-g", "--grep", "--grep-invert", "-j", "--workers", "--project", "--reporter", "-c", "--config", "--timeout", "--retries", "--repeat-each", "--shard", "--max-failures", "-x"]);

/** Paths every page stands on: a change to one runs every spec. */
export const EVERYTHING = [
  "package.json",
  "package-lock.json",
  "playwright.config.ts",
  "next.config.*",
  "tsconfig*.json",
  "src/app/**",
  "src/shared/**",
  "relay/**",
  "scripts/affected-e2e*.mjs",
  "scripts/page-gate.mjs",
];

/** Whether a change to `package.json` reaches the pages: anything but its `scripts`, which only start the tools. Either side unreadable counts as reaching them. */
export function packageReachesPages(before, after) {
  try {
    const { scripts: _before, ...restBefore } = JSON.parse(before);
    const { scripts: _after, ...restAfter } = JSON.parse(after);
    return JSON.stringify(restBefore) !== JSON.stringify(restAfter);
  } catch {
    return true;
  }
}

const escape = (text) => text.replace(/[.+^$()|[\]\\]/g, "\\$&");

/** A glob as a regular expression: `**` any depth, `*` within one folder, `{a,b}` either. */
export function globToRegExp(glob) {
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      source += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
      i += glob[i + 2] === "/" ? 2 : 1;
    } else if (c === "*") source += "[^/]*";
    else if (c === "?") source += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      source += `(?:${glob.slice(i + 1, end).split(",").map(escape).join("|")})`;
      i = end;
    } else source += escape(c);
  }
  return new RegExp(`^${source}$`);
}

const COVERS = /^\s*\/\/\s*e2e-covers:\s*(.+)$/;
const TEST = /^\s*test\(\s*["'`]/;

/**
 * A spec's tests and what each covers: `{ line, title, covers }`, line 1-based, covers a list of globs (the test's
 * own, else the spec's, else `null` for its project).
 */
export function readSpec(text) {
  const lines = text.split(/\r?\n/);
  let specCovers = null;
  const own = new Map();
  const tests = [];
  for (let i = 0; i < lines.length; i++) {
    const covers = COVERS.exec(lines[i]);
    if (covers) {
      // A covers line whose next code line is a test is that test's; any other before the first test is the spec's.
      let next = i + 1;
      while (next < lines.length && !COVERS.test(lines[next]) && (lines[next].trim() === "" || lines[next].trim().startsWith("//"))) next++;
      const globs = covers[1].trim().split(/\s+/);
      if (TEST.test(lines[next] ?? "")) own.set(next, globs);
      else if (tests.length === 0) specCovers = globs;
    } else if (TEST.test(lines[i])) tests.push({ line: i + 1, covers: null, index: i });
  }
  return tests.map(({ line, index }) => ({ line, covers: own.get(index) ?? specCovers }));
}

/** The project a spec plays: the longest project slug its file name starts with. */
export function projectOfSpec(specName, projects) {
  const base = specName.replace(/^e2e\//, "").replace(/\.spec\.ts$/, "");
  return [...projects].filter((slug) => base === slug || base.startsWith(`${slug}-`)).sort((a, b) => b.length - a.length)[0];
}

/** What no page serves: unit tests, notes and docs. A change to these alone runs no e2e test. */
export const NOT_SERVED = ["**/*.test.{ts,tsx,mjs}", "**/*.md", "**/docs/**", "**/ideas/**"];

const LOCAL_IMPORT = /(?:from\s+|import\s*\(\s*|import\s+)["']\.\/([^"']+?)(?:\.ts)?["']/g;

/** The e2e helpers a file imports, directly or through another helper, as repo paths. */
export function helpersReached(text, helpers) {
  const reached = new Set();
  const visit = (source) => {
    for (const [, name] of source.matchAll(LOCAL_IMPORT)) {
      const file = `e2e/${name}.ts`;
      if (reached.has(file) || !(file in helpers)) continue;
      reached.add(file);
      visit(helpers[file]);
    }
  };
  visit(text);
  return reached;
}

/**
 * What to run for a change: `{ all: reason }`, or `{ runs: [{ spec, lines: number[] | null, why }] }` where null lines
 * is the whole spec. `specs` maps each spec's repo path to its text, `helpers` each other `e2e/*.ts` file's; `changed`
 * lists repo paths. A changed helper runs the specs that import it; one no spec in `everySpec` (every spec there is,
 * where `specs` is a share of them) imports is the run's own machinery (its server, its reporter), which every spec
 * stands on.
 */
export function select(changedPaths, specs, projects, helpers = {}, everySpec = specs) {
  const matches = (globs, file) => globs.some((glob) => globToRegExp(glob).test(file));
  const changed = changedPaths.filter((file) => /\.spec\.ts$/.test(file) || !matches(NOT_SERVED, file));
  const trigger = changed.find((file) => matches(EVERYTHING, file) && !/\.spec\.ts$/.test(file));
  if (trigger) return { all: `${trigger} changed` };

  const reaches = Object.fromEntries(Object.entries(specs).map(([spec, text]) => [spec, helpersReached(text, helpers)]));
  const changedHelpers = changed.filter((file) => /^e2e\/[^/]+\.ts$/.test(file) && !/\.spec\.ts$/.test(file));
  const imported = Object.values(everySpec).map((text) => helpersReached(text, helpers));
  const machinery = changedHelpers.find((helper) => !imported.some((reached) => reached.has(helper)));
  if (machinery) return { all: `${machinery} changed` };

  const runs = [];
  for (const [spec, text] of Object.entries(specs)) {
    if (changed.includes(spec)) {
      runs.push({ spec, lines: null, why: "the spec changed" });
      continue;
    }
    const helper = changedHelpers.find((file) => reaches[spec].has(file));
    if (helper) {
      runs.push({ spec, lines: null, why: `${helper} changed` });
      continue;
    }
    const project = projectOfSpec(spec, projects);
    const home = project === undefined ? ["src/projects/**", "public/**"] : [`src/projects/${project}/**`, `public/${project}/**`];
    const tests = readSpec(text);
    const hit = tests.map((test) => ({ test, file: changed.find((file) => matches(test.covers ?? home, file)) })).filter(({ file }) => file !== undefined);
    if (hit.length === 0) continue;
    const whole = hit.length === tests.length;
    runs.push({ spec, lines: whole ? null : hit.map(({ test }) => test.line), why: `${hit[0].file} changed` });
  }
  return { runs };
}

const NARROWS_ALL = ["-g", "--grep", "--grep-invert", "--shard", "--last-failed", "--only-changed"];
const LINE_FILTER = /^(.+?):\d+(?::\d+)?$/;

/**
 * How a Playwright command line narrows its run below whole specs: `{ all }` when a flag picks tests across every
 * spec, and `files`, the file parts of filters that pick lines. `args` are the ones after `playwright test`.
 */
export function narrowing(args) {
  const all = args.some((arg) => NARROWS_ALL.some((flag) => arg === flag || arg.startsWith(`${flag}=`)));
  const files = args
    .filter((arg, i) => !arg.startsWith("-") && !TAKES_VALUE.has(args[i - 1]))
    .flatMap((arg) => LINE_FILTER.exec(arg)?.[1].replaceAll("\\", "/") ?? []);
  return { all, files };
}

/** Whether a run narrowed as `narrowed` says ran every test of a spec (its repo path). */
export function ranWhole(spec, narrowed) {
  return !narrowed.all && !narrowed.files.some((file) => spec.includes(file));
}

/**
 * The commit each spec last passed at, of those `ancestors` lists: HEAD's ancestors and HEAD itself, newest first in
 * topological order. A record proves its `passedSpecs` (each run whole, every test passed or skipped) at its
 * `commit` only when it built that commit exactly: its own server, a clean tree from the start until its tests began,
 * and not interrupted. Where several passes apply, the nearest to HEAD wins.
 */
export function lastPasses(runs, ancestors) {
  const order = new Map(ancestors.map((commit, i) => [commit, i]));
  const passes = new Map();
  for (const run of runs) {
    if (run.kind !== "playwright" || run.interrupted || run.clean !== true || run.server !== "own" || !order.has(run.commit)) continue;
    for (const spec of run.passedSpecs) {
      const known = passes.get(spec);
      if (known === undefined || order.get(run.commit) < order.get(known)) passes.set(spec, run.commit);
    }
  }
  return passes;
}

/**
 * Where each spec's change is measured from: its last pass, or `fallback` (`{ ref, commit }`, where this checkout's
 * work began), whichever is nearer HEAD, so a pass only ever narrows the change. `{ spec: { commit, from } }`.
 */
export function basesOf(specNames, passes, fallback, ancestors) {
  const order = new Map(ancestors.map((commit, i) => [commit, i]));
  return Object.fromEntries(
    specNames.map((spec) => {
      const pass = passes.get(spec);
      const nearer = pass !== undefined && order.get(pass) < (order.get(fallback.commit) ?? Infinity);
      return [spec, nearer ? { commit: pass, from: `last passed at ${pass.slice(0, 8)}` } : { commit: fallback.commit, from: fallback.ref }];
    }),
  );
}

/**
 * `select` for specs measured from different commits: `changes` maps each base commit to the paths changed since it.
 * Returns `{ groups: [{ from, specs, all, runs }] }`, one per base, `all` the reason when that change reaches every
 * page (every spec of the group runs whole), else null.
 */
export function selectSince(bases, changes, specs, projects, helpers = {}) {
  const groups = new Map();
  for (const [spec, { commit, from }] of Object.entries(bases)) {
    const group = groups.get(commit) ?? { from, specs: {} };
    group.specs[spec] = specs[spec];
    groups.set(commit, group);
  }
  return {
    groups: [...groups].map(([commit, { from, specs: groupSpecs }]) => {
      const choice = select(changes.get(commit), groupSpecs, projects, helpers, specs);
      const all = "all" in choice ? choice.all : null;
      const runs = all === null ? choice.runs : Object.keys(groupSpecs).map((spec) => ({ spec, lines: null, why: all }));
      return { from, specs: Object.keys(groupSpecs).length, all, runs };
    }),
  };
}
