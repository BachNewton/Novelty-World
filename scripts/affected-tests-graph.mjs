// The import graph the test selector (affected-tests.mjs) walks, shared with the reports that read it
// (test-value.mjs): each test file's closure of modules through Vite's transform, and the modules that import a file.

import { existsSync } from "node:fs";
import path from "node:path";
import { git } from "./affected-tests-rules.mjs";

// Matched against the bare specifier, with or without `node:`.
const DISK_MODULES = ["fs", "fs/promises", "child_process", "worker_threads", "glob", "fast-glob", "tinyglobby"];

export const MODULE_FILE = /\.[cm]?[jt]sx?$/;
const MODULE_GLOBS = ["*.ts", "*.tsx", "*.mts", "*.cts", "*.js", "*.jsx", "*.mjs", "*.cjs"];

// Windows paths compare case-insensitively, and git and Vite disagree on slashes.
export const norm = (p) => {
  const resolved = path.resolve(p).replace(/\\/g, "/");
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
};

export const gitList = (root, [command, ...rest]) => git(root, [command, "-z", ...rest]).split("\0").filter(Boolean);

// The files under `folders` that spell out any of `names`.
export function filesNaming(top, names, folders) {
  if (names.length === 0 || folders.length === 0) return [];
  try {
    return gitList(top, ["grep", "-I", "-F", "-l", "--untracked", ...names.flatMap((name) => ["-e", name]), "--", ...folders]);
  } catch (error) {
    if (error.status === 1) return [];
    throw error;
  }
}

// The name an import of a module spells: its file's stem, or an index file's folder.
const importName = (file) => {
  const stem = path.basename(file).replace(/\.[^.]+$/, "");
  return stem === "index" ? path.basename(path.dirname(file)) : stem;
};

const isDiskModule =(dep) => DISK_MODULES.includes(dep.replace(/^node:/, ""));

// Where a dep Vite reported lives on disk, or null for a bare package. Vite
// rewrites what it resolved to `/@fs/<absolute>` or a root-relative path; a
// relative or `@/` specifier left raw is one it could not resolve.
function depPath(project, importer, dep) {
  if (dep.startsWith("/@fs/")) return dep.slice(process.platform === "win32" ? 5 : 4);
  if (dep.startsWith("/")) return path.join(project.config.root, dep);
  if (/^\.{1,2}\//.test(dep)) return path.resolve(path.dirname(importer), dep);
  if (dep.startsWith("@/")) return path.join(project.config.root, "src", dep.slice(2));
  return null;
}

export function makeWalker() {
  const modules = new Map(); // module id -> promise of { deps, disk, failed }

  const inspect = async (project, id) => {
    const ssr = project.vite.environments.ssr;
    let transformed = null;
    try {
      transformed = ssr.moduleGraph.getModuleById(id)?.transformResult ?? (await ssr.transformRequest(id));
    } catch {
      transformed = null;
    }
    if (!transformed) return { deps: [], disk: false, failed: true };

    const deps = [];
    let disk = false;
    let failed = false;
    for (const raw of [...(transformed.deps ?? []), ...(transformed.dynamicDeps ?? [])]) {
      if (isDiskModule(raw)) disk = true;
      const dep = raw.split("?")[0];
      if (dep.startsWith("/@id/")) continue;
      const fsPath = depPath(project, id, dep);
      if (fsPath === null || fsPath.includes("node_modules")) continue;
      if (existsSync(fsPath)) deps.push(fsPath.replace(/\\/g, "/"));
      else failed = true;
    }
    return { deps, disk, failed };
  };

  const visit = (project, id) => {
    if (!modules.has(id)) modules.set(id, inspect(project, id));
    return modules.get(id);
  };

  const closureOf = async (project, entries) => {
    const seen = new Set();
    let disk = false;
    let failed = false;
    const walk = async (id) => {
      if (seen.has(id)) return;
      seen.add(id);
      const info = await visit(project, id);
      disk ||= info.disk;
      failed ||= info.failed;
      await Promise.all(info.deps.map(walk));
    };
    await Promise.all(entries.map(walk));
    return { paths: new Set([...seen].map(norm)), disk, failed };
  };

  // Every module that imports one of `targets`, directly or not, and the targets.
  // An import names the file it imports (an index file by its folder, or as "."
  // or ".." from inside that folder), so only a module that names it, or one
  // inside an index file's folder, is inspected; one that won't transform counts
  // as an importer.
  const importersOf = async (project, top, targets) => {
    const reached = new Set(targets.map(norm));
    let frontier = targets;
    while (frontier.length > 0) {
      const names = [...new Set(frontier.map(importName))];
      const indexFolders = frontier
        .filter((file) => /^index\./.test(path.basename(file)))
        .map((file) => path.relative(top, path.dirname(file)));
      const inIndexFolders =
        indexFolders.length === 0
          ? []
          : gitList(top, ["ls-files", "--cached", "--others", "--exclude-standard", "--", ...indexFolders]).filter(
              (file) => MODULE_FILE.test(file),
            );
      const candidates = [...new Set([...filesNaming(top, names, MODULE_GLOBS), ...inIndexFolders])]
        .map((file) => path.join(top, file))
        .filter((file) => !reached.has(norm(file)));
      const infos = await Promise.all(candidates.map((file) => visit(project, file.replace(/\\/g, "/"))));
      frontier = candidates.filter((_, i) => infos[i].failed || infos[i].deps.some((dep) => reached.has(norm(dep))));
      for (const file of frontier) reached.add(norm(file));
    }
    return reached;
  };

  return { closureOf, importersOf };
}
