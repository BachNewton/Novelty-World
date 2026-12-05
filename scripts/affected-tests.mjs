#!/usr/bin/env node
/**
 * Runs the test files a change could have affected, decided by the import graph.
 *
 * "The change" is everything that differs from where this checkout's work began
 * (diffBase in affected-tests-rules.mjs: the merge base with local main, or on
 * main the commits not yet pushed): commits since it, staged, unstaged and
 * untracked files.
 *
 * A test file is selected when any of these holds:
 *
 *   changed-path  The file itself, or any module in its import closure (static
 *                 and dynamic imports, walked through Vite's transform the way
 *                 `vitest --changed` walks them), is in the change.
 *   disk-reading  Some module in its closure, outside node_modules, imports the
 *                 file system, a child process, a worker thread or a glob
 *                 library (DISK_MODULES below), and the change is in what it
 *                 can reach. Such a test reaches files by path, which the graph
 *                 can't see, so it is assumed to reach its home (its project's
 *                 folders, or for a test outside any project its own directory),
 *                 every module its home's modules import (what a worker or a
 *                 process started from there loads), and any file outside every
 *                 project whose name its home's code spells out (a stylesheet or
 *                 a script read or started by path).
 *   unwalkable   A module in its closure failed to transform, or imports a
 *                 relative, root-relative or `@/` specifier that resolves to
 *                 nothing on disk. Its imports aren't all known.
 *
 * Setup files run before every test, so they are part of every closure. A check
 * (`*.check.ts`, run by name with `npm run check`) is never selected, and a change
 * to one is no change here.
 *
 * Everything runs when a changed path is a force trigger (below) or the diff
 * can't be computed. It never falls back to zero tests by accident.
 *
 * What this doesn't see: a deleted or renamed module is in no closure (typecheck,
 * which stays whole-repo, catches a test still importing it), an import whose
 * specifier is computed at run time, and a disk-reading test that reads another
 * project's files, or a shared file by a name its code doesn't spell out.
 *
 *   node scripts/affected-tests.mjs                 # select, then run the selection
 *   node scripts/affected-tests.mjs --list          # print the selection, run nothing
 *   node scripts/affected-tests.mjs --all           # run every test file
 *   node scripts/affected-tests.mjs --base <branch> # measure from another branch than main
 *   node scripts/affected-tests.mjs --config <file> # another vitest config
 */

import path from "node:path";
import { createVitest } from "vitest/node";
import { diffBase, git, homeOf, isCheck, projectOf } from "./affected-tests-rules.mjs";
import { MODULE_FILE, filesNaming, gitList, makeWalker, norm } from "./affected-tests-graph.mjs";

// Each changes how tests behave without being a module a test imports. The walk
// stops at node_modules, so a dependency bump is in no closure.
const FORCE_TRIGGER = /^(package\.json|package-lock\.json|tsconfig[^/]*\.json|vitest\.config\.ts|vitest\.slow\.config\.ts|scripts\/affected-tests(-rules|-graph)?\.mjs)$/;

const args = process.argv.slice(2);
const listOnly = args.includes("--list");
const forceAll = args.includes("--all");
const option = (name) => {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
};
const config = option("--config");
const baseOverride = option("--base");

function changedPaths(root) {
  try {
    const top = git(root, ["rev-parse", "--show-toplevel"]).trim();
    const base = diffBase(top, baseOverride);
    const lists = [
      ["diff", "--name-only", "--no-renames", base.commit, "HEAD"],
      ["diff", "--name-only", "--no-renames", "--cached"],
      ["ls-files", "--others", "--modified", "--exclude-standard"],
    ].map((listArgs) => gitList(top, listArgs));
    return { top, base: base.ref, paths: [...new Set(lists.flat())].filter((p) => !isCheck(p)) };
  } catch (error) {
    const detail = String(error.stderr || error.message).trim().split("\n")[0];
    return { error: `could not compute the change (${detail})` };
  }
}

async function select(vitest, specs) {
  const all = (reason) => ({
    selected: specs.map((spec) => ({ spec, why: "all" })),
    line: `all ${specs.length} test files (${reason})`,
  });
  if (forceAll) return all("--all");

  const diff = changedPaths(vitest.config.root);
  if (diff.error) return all(diff.error);

  const trigger = diff.paths.find((p) => FORCE_TRIGGER.test(p));
  if (trigger) return all(`${trigger} changed`);

  const changed = new Set(diff.paths.map((p) => norm(path.join(diff.top, p))));
  // A snapshot file is read by its test at run time, not imported.
  for (const p of diff.paths) {
    const snapshot = p.match(/^(.*)\/__snapshots__\/(.+)\.snap$/);
    if (snapshot) changed.add(norm(path.join(diff.top, snapshot[1], snapshot[2])));
  }

  const { closureOf, importersOf } = makeWalker();
  const closures = await Promise.all(
    specs.map(async (spec) => [
      spec,
      await closureOf(spec.project, [spec.moduleId, ...spec.project.config.setupFiles]),
    ]),
  );
  const graphSelects = (closure) => [...closure.paths].some((p) => changed.has(p));

  // The tests left to judge by what they reach by path, grouped by home.
  const repoPath = (file) => path.relative(diff.top, file).replace(/\\/g, "/");
  const projects = new Set(
    gitList(diff.top, ["ls-files", "--cached", "--others", "--exclude-standard", "--", "src/projects"])
      .map((file) => file.split("/")[2]),
  );
  const homeKey = (spec) => homeOf(repoPath(spec.moduleId), projects);
  const homes = new Map(
    closures.filter(([, closure]) => closure.disk && !graphSelects(closure)).map(([spec]) => [homeKey(spec)[0], homeKey(spec)]),
  );
  const reached = new Set();
  if (homes.size > 0) {
    const shared = diff.paths.filter((p) => projectOf(p, projects) === undefined);
    const naming = filesNaming(diff.top, [...new Set(shared.map((p) => path.posix.basename(p)))], [...homes.keys()]);
    const changedModules = diff.paths.filter((p) => MODULE_FILE.test(p)).map((p) => path.join(diff.top, p));
    const importers = await importersOf(specs[0].project, diff.top, changedModules);
    for (const [code, folders] of homes) {
      const absolute = `${norm(path.join(diff.top, code))}/`;
      if (
        diff.paths.some((p) => folders.some((folder) => p.startsWith(folder))) ||
        naming.some((file) => file.startsWith(code)) ||
        [...importers].some((p) => p.startsWith(absolute))
      ) {
        reached.add(code);
      }
    }
  }

  const counts = { "changed-path": 0, "disk-reading": 0, unwalkable: 0 };
  const selected = [];
  for (const [spec, closure] of closures) {
    const why = graphSelects(closure)
      ? "changed-path"
      : closure.disk && reached.has(homeKey(spec)[0])
        ? "disk-reading"
        : closure.failed
          ? "unwalkable"
          : null;
    if (!why) continue;
    counts[why]++;
    selected.push({ spec, why });
  }
  const parts = Object.entries(counts).map(([reason, count]) => `${count} ${reason}`);
  return {
    selected,
    line: `${selected.length} of ${specs.length} test files selected (${parts.join(", ")}; ${diff.paths.length} changed paths vs ${diff.base})`,
  };
}

// What the vitest CLI sets before creating its instance; tests read these.
process.env.TEST = "true";
process.env.VITEST = "true";
process.env.NODE_ENV ??= "test";

const vitest = await createVitest("test", { run: true, watch: false, config, passWithNoTests: true });
let exitCode = 0;
try {
  const specs = await vitest.globTestSpecifications();
  const { selected, line } = await select(vitest, specs);
  console.log(`test: ${line}`);

  if (listOnly) {
    const row = ({ spec, why }) =>
      `${why.padEnd(13)} ${path.relative(vitest.config.root, spec.moduleId).replace(/\\/g, "/")}`;
    for (const entry of selected.map(row).sort()) console.log(entry);
  } else if (selected.length > 0) {
    await vitest.standalone();
    const run = selected.map(({ spec }) => spec);
    await vitest.runTestSpecifications(run, run.length === specs.length);
    exitCode = process.exitCode ?? 0;
  }
} catch (error) {
  console.error(error);
  exitCode = 1;
} finally {
  await vitest.close();
}
process.exit(exitCode);
