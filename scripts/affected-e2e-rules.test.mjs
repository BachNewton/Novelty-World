import { describe, expect, it } from "vitest";
import { basesOf, lastPasses, narrowing, packageReachesPages, ranWhole, readSpec, select, selectSince } from "./affected-e2e-rules.mjs";

const projects = new Set(["aland-drive", "frogmino"]);
const SPEC = `import { test } from "./test";
// e2e-covers: src/projects/aland-drive/map/**

// e2e-covers: src/projects/aland-drive/garage/** src/projects/aland-drive/components/game-menu.tsx
test("tyres", async () => {});

test("map", async () => {});
`;

describe("readSpec", () => {
  it("gives a test its own covers, and the rest the spec's", () => {
    expect(readSpec(SPEC)).toEqual([
      { line: 5, covers: ["src/projects/aland-drive/garage/**", "src/projects/aland-drive/components/game-menu.tsx"] },
      { line: 7, covers: ["src/projects/aland-drive/map/**"] },
    ]);
  });
});

describe("select", () => {
  const specs = { "e2e/aland-drive.spec.ts": SPEC, "e2e/frogmino-local.spec.ts": 'test("plays", async () => {});\n' };

  it("runs only the tests whose covers the change touches", () => {
    expect(select(["src/projects/aland-drive/garage/tyres.ts"], specs, projects)).toEqual({
      runs: [{ spec: "e2e/aland-drive.spec.ts", lines: [5], why: "src/projects/aland-drive/garage/tyres.ts changed" }],
    });
  });

  it("runs nothing for a change no test covers, even in the project, nor for unit tests and notes", () => {
    expect(select(["src/projects/aland-drive/art/boats/hull.ts"], specs, projects)).toEqual({ runs: [] });
    expect(select(["src/projects/frogmino/logic.test.ts", "src/projects/frogmino/CLAUDE.md"], specs, projects)).toEqual({ runs: [] });
  });

  it("falls back to the whole project for a spec that names no covers", () => {
    expect(select(["src/projects/frogmino/logic.ts"], specs, projects).runs.map((run) => run.spec)).toEqual(["e2e/frogmino-local.spec.ts"]);
  });

  it("runs a spec whole when the spec itself changed, and everything for shared code", () => {
    expect(select(["e2e/aland-drive.spec.ts"], specs, projects).runs[0]).toMatchObject({ lines: null });
    expect(select(["src/shared/lib/peer/room.ts"], specs, projects)).toEqual({ all: "src/shared/lib/peer/room.ts changed" });
  });

  it("runs only the specs that import a changed helper, and everything for the run's own machinery", () => {
    const helpers = {
      "e2e/test.ts": 'import { relay } from "./relay";\n',
      "e2e/relay.ts": "",
      "e2e/webgpu.ts": "",
      "e2e/next-server.ts": "",
    };
    const withHelpers = {
      "e2e/aland-drive.spec.ts": `import { WEBGPU_BROWSER } from "./webgpu";\nimport { test } from "./test";\n${SPEC}`,
      "e2e/frogmino-local.spec.ts": 'import { test } from "./test";\ntest("plays", async () => {});\n',
    };
    expect(select(["e2e/webgpu.ts"], withHelpers, projects, helpers)).toEqual({
      runs: [{ spec: "e2e/aland-drive.spec.ts", lines: null, why: "e2e/webgpu.ts changed" }],
    });
    expect(select(["e2e/relay.ts"], withHelpers, projects, helpers).runs.map((run) => run.spec)).toEqual(["e2e/aland-drive.spec.ts", "e2e/frogmino-local.spec.ts"]);
    expect(select(["e2e/next-server.ts"], withHelpers, projects, helpers)).toEqual({ all: "e2e/next-server.ts changed" });
  });
});

describe("measuring each spec from its last pass", () => {
  // HEAD's history, newest first: c3 is HEAD, c1 is where the work began (origin/main on main).
  const ancestors = ["c3", "c2", "c1", "c0"];
  const fallback = { ref: "origin/main", commit: "c1" };
  const specs = { "e2e/aland-drive.spec.ts": 'test("drives", async () => {});\n', "e2e/frogmino-local.spec.ts": 'test("plays", async () => {});\n' };
  const names = Object.keys(specs);
  const pass = (commit, overrides = {}) => ({
    kind: "playwright",
    commit,
    clean: true,
    server: "own",
    interrupted: false,
    passedSpecs: names,
    ...overrides,
  });
  const basesFrom = (runs) => basesOf(names, lastPasses(runs, ancestors), fallback, ancestors);
  const commits = (runs) => Object.fromEntries(Object.entries(basesFrom(runs)).map(([spec, base]) => [spec, base.commit]));

  it("counts a clean pass of its own build at a commit in HEAD's history, the nearest one", () => {
    expect(commits([pass("c3"), pass("c2")])).toEqual({ "e2e/aland-drive.spec.ts": "c3", "e2e/frogmino-local.spec.ts": "c3" });
    expect(basesFrom([pass("c2")])["e2e/aland-drive.spec.ts"]).toEqual({ commit: "c2", from: "last passed at c2" });
  });

  it("counts no pass on a dirty tree, against a given server, at a commit outside HEAD's history, or of an interrupted run", () => {
    const fellBack = { "e2e/aland-drive.spec.ts": "c1", "e2e/frogmino-local.spec.ts": "c1" };
    expect(commits([pass("c3", { clean: false })])).toEqual(fellBack);
    expect(commits([pass("c3", { server: "given" })])).toEqual(fellBack);
    expect(commits([pass("other-branch")])).toEqual(fellBack);
    expect(commits([pass("c3", { interrupted: true })])).toEqual(fellBack);
    expect(commits([{ kind: "vitest", commit: "c3", files: {} }])).toEqual(fellBack);
  });

  it("counts a spec only where it passed: a failed spec in a run proves nothing for it", () => {
    expect(commits([pass("c3", { passedSpecs: ["e2e/frogmino-local.spec.ts"] })])).toEqual({ "e2e/aland-drive.spec.ts": "c1", "e2e/frogmino-local.spec.ts": "c3" });
  });

  it("never measures from a pass older than where the work began", () => {
    expect(commits([pass("c0")])).toEqual({ "e2e/aland-drive.spec.ts": "c1", "e2e/frogmino-local.spec.ts": "c1" });
  });

  it("runs a spec only for what changed since it passed, and falls back for a spec with no pass", () => {
    const bases = basesFrom([pass("c2", { passedSpecs: ["e2e/aland-drive.spec.ts"] })]);
    // Since c1 Frogmino and shared code changed; since c2, only Åland Drive's code.
    const changes = new Map([
      ["c2", ["src/projects/aland-drive/car.ts"]],
      ["c1", ["src/shared/lib/gamepad/pad-focus.ts", "src/projects/aland-drive/car.ts"]],
    ]);
    expect(selectSince(bases, changes, specs, projects).groups).toEqual([
      { from: "last passed at c2", specs: 1, all: null, runs: [{ spec: "e2e/aland-drive.spec.ts", lines: null, why: "src/projects/aland-drive/car.ts changed" }] },
      {
        from: "origin/main",
        specs: 1,
        all: "src/shared/lib/gamepad/pad-focus.ts changed",
        runs: [{ spec: "e2e/frogmino-local.spec.ts", lines: null, why: "src/shared/lib/gamepad/pad-focus.ts changed" }],
      },
    ]);
  });

  it("doesn't take a helper imported only by specs measured from another pass for the run's machinery", () => {
    const withHelper = { "e2e/frogmino-local.spec.ts": `import { join } from "./frogmino-game";\ntest("x", async () => {});\n`, "e2e/aland-drive.spec.ts": `test("y", async () => {});\n` };
    const helpers = { "e2e/frogmino-game.ts": "export const join = 1;" };
    const bases = { "e2e/frogmino-local.spec.ts": { commit: "c4", from: "last passed at c4" }, "e2e/aland-drive.spec.ts": { commit: "c3", from: "last passed at c3" } };
    const changes = new Map([["c4", []], ["c3", ["e2e/frogmino-game.ts"]]]);
    expect(selectSince(bases, changes, withHelper, projects, helpers).groups.flatMap((group) => group.runs)).toEqual([]);
  });

  it("selects nothing for shared code a spec already passed with", () => {
    const bases = basesFrom([pass("c3")]);
    expect(selectSince(bases, new Map([["c3", []]]), specs, projects).groups).toEqual([{ from: "last passed at c3", specs: 2, all: null, runs: [] }]);
  });
});

describe("narrowing", () => {
  it("tells a whole spec from one run by lines or by a grep", () => {
    const byLines = narrowing(["e2e/aland-drive.spec.ts:5", "e2e/frogmino-local.spec.ts", "--workers", "2"]);
    expect(ranWhole("C:/repo/e2e/aland-drive.spec.ts", byLines)).toBe(false);
    expect(ranWhole("C:/repo/e2e/frogmino-local.spec.ts", byLines)).toBe(true);
    expect(ranWhole("C:/repo/e2e/frogmino-local.spec.ts", narrowing(["-g", "plays"]))).toBe(false);
    expect(ranWhole("C:/repo/e2e/frogmino-local.spec.ts", narrowing(["--grep=plays"]))).toBe(false);
  });
});

describe("package.json", () => {
  const pkg = (fields) => JSON.stringify({ name: "x", dependencies: { three: "1" }, ...fields });
  it("reaches the pages when anything but its scripts changes, never for a script alone", () => {
    expect(packageReachesPages(pkg({ scripts: { a: "1" } }), pkg({ scripts: { a: "1", check: "2" } }))).toBe(false);
    expect(packageReachesPages(pkg({}), pkg({ dependencies: { three: "2" } }))).toBe(true);
    expect(packageReachesPages("", pkg({}))).toBe(true);
  });
});
