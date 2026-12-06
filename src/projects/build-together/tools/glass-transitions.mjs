// Walks Build Together's coloured glass shadows through every change of the tint maps headless, on WebGPU, and
// reports any WebGPU error, console error or lost device, with the frame and the step it came in. The steps: glass
// coming into the shadow boxes (a map taken up), staying while the light turns, stepping out of the nearest box with
// the house still loaded and in view (its map freed while the solid bricks round it stand still, the case that
// froze the view), stepping in again, leaving for longer than a box keeps its map (all freed), coming back, the
// Coloured glass shadows setting off and on, the light from glowing bricks off and on (the house holds a lamp beside
// its glass, so its regions' light textures are made, freed when the player walks away and made again on the way
// back), a mode switch each way, the window restyled where it stands (solid, so the last glass leaves the boxes,
// see-through again, a new colour, and glowing), leaving the world and joining another, and a world with no glass and
// no lamp.
//
// Point it at a dev server started with `BUILD_TOGETHER_STORE=memory` and a local relay started with
// `ROOM_LIST=local`, so nothing reaches Supabase or the real relay. Each step's light turns are the real clock's.
//
// Usage: npm run slot -- browser -- node src/projects/build-together/tools/glass-transitions.mjs --port <P> --relay <P>
//          [--rounds N] [--layout <bricks.csv>]

/* eslint-disable security/detect-non-literal-fs-filename -- a tool reading the layout named on its command line */
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { fakePointerLock } from "../../../../scripts/fake-pointer-lock.mjs";
import { requireSlot } from "../../../../scripts/machine-budget.mjs";

const argv = process.argv.slice(2);
const flags = Object.fromEntries(argv.flatMap((a, i) => (a.startsWith("--") ? [[a.slice(2), argv[i + 1]]] : [])));
if (flags.port === undefined || flags.relay === undefined) throw new Error("glass-transitions: pass --port <dev server> and --relay <local relay>");
const base = `http://localhost:${flags.port}`;
const rounds = Number(flags.rounds ?? 1);
/** How long a box keeps its tint map after the last glass leaves it (`TINT_KEPT_MS`), and a margin. */
const KEPT_MS = 5000 + 1500;
const STUD = 0.8;

requireSlot("The Build Together glass transitions tool", { radeon: 1, egpu: 0 });

const api = async (body) => {
  const reply = await fetch(`${base}/api/build-together`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (reply.status !== 200) throw new Error(`glass-transitions: ${body.op} answered ${reply.status}`);
  return reply.json();
};

/** Where the player stands: a few studs on the +z side of the glass, looking at it. */
let stand = { x: 3.5, z: 4 };

/**
 * A world of its own: a small house of 1×2 bricks, three high, with a see-through brick in a window and a glowing
 * brick on its floor when `glass`; or,
 * with `--layout <csv>` (shape,x,y,z,turn,color,material a line), those bricks.
 */
async function house(glass) {
  const { world } = await api({ op: "create", name: `Glass ${crypto.randomUUID().slice(0, 8)}` });
  const bricks = [];
  const brick = (x, y, z, turn, material, color, shape = "brick-1x2") => bricks.push({ id: crypto.randomUUID(), shape, x, y, z, turn, color, material });
  if (flags.layout !== undefined) {
    const rows = readFileSync(flags.layout, "utf8").trim().split(/\r?\n/).map((line) => line.split(","));
    for (const [shape, x, y, z, turn, color, material] of rows) {
      const seeThrough = glass && material === "1";
      brick(Number(x), Number(y), Number(z), Number(turn), seeThrough ? 1 : 0, Number(color), shape);
      if (material === "1") stand = { x: Number(x) + 2, z: Number(z) + 8 };
    }
    for (const b of bricks) await api({ op: "place", world: world.id, brick: b });
    return world.id;
  }
  for (let course = 0; course < 3; course++) {
    const y = course * 3;
    for (let i = 0; i < 8; i += 2) {
      // The south wall's middle, in the second course, is the window.
      const window = course === 1 && i === 2;
      brick(i, y, 0, 0, glass && window ? 1 : 0, glass && window ? 5 : 3);
      brick(i, y, 7, 0, 0, 3);
      if (i > 0 && i < 6) {
        brick(0, y, i, 1, 0, 3);
        brick(7, y, i, 1, 0, 3);
      }
    }
  }
  // The lamp stands clear of where the player stands, so they stand on the floor, their eyes level with the window.
  if (glass) brick(5, 0, 3, 0, 2, 11, "brick-1x1");
  for (const b of bricks) await api({ op: "place", world: world.id, brick: b });
  return world.id;
}

const browser = await chromium.launch({ channel: "chromium", headless: true, args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--enable-gpu"] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.addInitScript(fakePointerLock);
await context.addInitScript(() => {
  localStorage.setItem("nw:profile", JSON.stringify({ state: { id: crypto.randomUUID(), name: "Glass" }, version: 0 }));
  // Every device the page makes reports its uncaptured errors and its loss here, beside the frame they came in.
  const gpuProblems = [];
  Object.assign(window, { gpuProblems });
  const frame = () => window.__buildTogether?.frames() ?? -1;
  const requestDevice = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...args) {
    const device = await requestDevice.apply(this, args);
    device.addEventListener("uncapturederror", (e) => gpuProblems.push({ frame: frame(), problem: `gpu: ${e.error.message}` }));
    void device.lost.then((info) => info.reason !== "destroyed" && gpuProblems.push({ frame: frame(), problem: `device lost: ${info.reason} ${info.message}` }));
    return device;
  };
});
const page = await context.newPage();
let step = "opening";
const problems = [];
page.on("console", (m) => m.type() === "error" && problems.push({ step, problem: m.text() }));
page.on("pageerror", (e) => problems.push({ step, problem: `thrown: ${e.message}` }));

const probe = (fn, arg) => page.evaluate(fn, arg);
const frameCount = () => probe(() => window.__buildTogether?.frames() ?? 0);
async function frames(count) {
  const from = await frameCount();
  await page.waitForFunction((target) => (window.__buildTogether?.frames() ?? 0) >= target, from + count, { timeout: 180_000 });
}
/** Waits out `ms` of the page's own clock, frame by frame, as the tint maps' own timer counts it. */
async function pageTime(ms) {
  const until = (await probe(() => performance.now())) + ms;
  await page.waitForFunction((t) => performance.now() >= t, until, { timeout: ms + 60_000, polling: "raf" });
}
/** Waits out `count` of the light's steps (`LIGHT_STEP_MS`); at twilight, when neither sun nor moon shines, it holds still. */
const lightTurns = (count) => pageTime(count * 1000 + 100);
async function gpuProblemsSince(from) {
  return (await probe(() => window.gpuProblems)).filter((p) => p.frame >= from);
}
const report = [];
async function run(name, act) {
  step = name;
  const from = await frameCount();
  const before = problems.length;
  await act();
  await frames(10);
  const gpu = await gpuProblemsSince(from);
  const consoleErrors = problems.slice(before).map((p) => p.problem);
  const drawn = await probe(() => window.__buildTogether.drawn());
  report.push({ step: name, frames: `${from}..${await frameCount()}`, gpu, consoleErrors: consoleErrors.length, drawn });
  const firstGpu = gpu[0];
  console.log(`${gpu.length === 0 && consoleErrors.length === 0 ? "ok  " : "FAIL"} ${name}: draws ${drawn.calls} (shadows ${drawn.shadows.calls})` +
    (firstGpu === undefined ? "" : `; ${gpu.length} GPU errors, first at frame ${firstGpu.frame} (step began at ${from}): ${firstGpu.problem.split("\n")[0]}`) +
    (consoleErrors.length === 0 ? "" : `; ${consoleErrors.length} console errors: ${consoleErrors[0].split("\n")[0]}`));
}

/** Opens a world and stands in the house, looking out of its window. */
async function enter(worldId) {
  await page.goto(`${base}/games/3d-games/build-together?world=${worldId}&relay=local:${flags.relay}&room-list=local:glass-${crypto.randomUUID()}`, { timeout: 180_000 });
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.waitForFunction(() => (window.__buildTogether?.frames() ?? 0) > 2 && window.__buildTogether.ready(), null, { timeout: 180_000 });
}
const standInside = () => probe(([s, at]) => window.__buildTogether.pose({ x: at.x * s, y: 0, z: at.z * s }, { yaw: 0, pitch: 0.15 }), [STUD, stand]);
const walkAway = () => probe(([s]) => window.__buildTogether.pose({ x: 600 * s, y: 0, z: 600 * s }, { yaw: 0, pitch: 0 }), [STUD]);
/** Closes the menu if a lost pointer lock opened it, so the keys reach the game. */
async function backToBuilding() {
  const back = page.getByRole("button", { name: "Back to building" });
  if (await back.isVisible()) await back.click();
}
/** The house's window: its 1×2 brick's middle, in the world. */
const WINDOW = { x: 3 * STUD, y: 4.5 * 0.32, z: 0.5 * STUD };
/** Presses keys in the world, looking straight at the house's window, and returns the brick aimed at once they have acted. */
async function restyleWindow(...keys) {
  await probe(([s, at, w]) => {
    const eye = { x: at.x * s, y: 1.6, z: at.z * s };
    const look = { yaw: Math.atan2(eye.x - w.x, eye.z - w.z), pitch: Math.atan2(w.y - eye.y, Math.hypot(w.x - eye.x, w.z - eye.z)) };
    window.__buildTogether.pose({ x: eye.x, y: 0, z: eye.z }, look);
  }, [STUD, stand, WINDOW]);
  await frames(2);
  await backToBuilding();
  const before = await probe(() => window.__buildTogether.aimed());
  if (before?.x !== 2 || before.y !== 3 || before.z !== 0) throw new Error(`glass-transitions: the window isn't aimed at, but ${JSON.stringify(before)}`);
  for (const key of keys) await page.keyboard.press(key);
  await page.waitForFunction((was) => {
    const now = window.__buildTogether.aimed();
    return now !== null && now.id === was.id && (now.color !== was.color || now.material !== was.material);
  }, before, { timeout: 30_000 });
  return probe(() => window.__buildTogether.aimed());
}
async function toggleSetting(label) {
  // Play's menu opens as the pointer lock is let go, as Escape lets it go in a real browser.
  await page.evaluate(async () => {
    const locked = new Promise((resolve) => document.addEventListener("pointerlockchange", resolve, { once: true }));
    await document.querySelector("canvas").requestPointerLock();
    await locked;
    document.exitPointerLock();
  });
  await page.getByRole("button", { name: "Graphics" }).click();
  await page.getByText(label).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}

try {
  const glassWorld = await house(true);
  const plainWorld = await house(false);
  await run("open the world, glass in view", async () => {
    await enter(glassWorld);
    await standInside();
  });
  const backend = await probe(() => window.__buildTogether.backend());
  console.log(`backend: ${backend}`);
  if (backend !== "WebGPU") throw new Error(`glass-transitions: the page drew on ${backend}, not WebGPU`);
  for (let round = 0; round < rounds; round++) {
    console.log(`-- round ${round + 1}`);
    await run("glass held while the light turns 3 times", () => lightTurns(3));
    // The nearest box reaches 5 studs from the player: stepping back 15 frees its map, with the house still in view.
    await run("step back out of the nearest box; its map is freed", async () => {
      await probe(([s, at]) => window.__buildTogether.pose({ x: at.x * s, y: 0, z: (at.z + 15) * s }, { yaw: 0, pitch: 0.1 }), [STUD, stand]);
      await pageTime(KEPT_MS);
    });
    await run("step in again; its map is taken up", async () => {
      await standInside();
      await lightTurns(2);
    });
    await run("walk away; the boxes keep their maps, then free them, and the light textures go", async () => {
      await walkAway();
      await pageTime(KEPT_MS);
      await page.waitForFunction(() => window.__buildTogether.lamps().textures === 0);
    });
    await run("light turns with no glass near", () => lightTurns(2));
    await run("walk back; the maps are taken up again, and the light textures made", async () => {
      await standInside();
      await lightTurns(2);
      await page.waitForFunction(() => window.__buildTogether.lamps().textures > 0);
    });
    await run("coloured shadows off; the maps are freed once a box keeps them no longer", async () => {
      await toggleSetting("Coloured glass shadows");
      await pageTime(KEPT_MS);
    });
    await run("coloured shadows on", async () => {
      await toggleSetting("Coloured glass shadows");
      await lightTurns(2);
    });
    await run("light from glowing bricks off; the worker stops and the light textures are freed", async () => {
      await toggleSetting("Light from glowing bricks");
      await page.waitForFunction(() => !window.__buildTogether.lamps().on && window.__buildTogether.lamps().textures === 0);
      await lightTurns(1);
    });
    await run("light from glowing bricks on; the house is lit again", async () => {
      await toggleSetting("Light from glowing bricks");
      await page.waitForFunction(() => window.__buildTogether.lamps().textures > 0);
      await lightTurns(1);
    });
    await run("to Design and back to Play", async () => {
      await page.getByRole("button", { name: "Switch to Design mode" }).click();
      await lightTurns(2);
      await page.getByRole("button", { name: "Switch to Play mode" }).click();
      await standInside();
      await lightTurns(2);
    });
  }
  // The hand starts solid Red, and T steps it on: the window goes solid, see-through, a new colour, then glowing.
  await run("restyle the window solid; its glass leaves the boxes and their maps are freed", async () => {
    const restyled = await restyleWindow("KeyR");
    if (restyled.material !== 0) throw new Error(`glass-transitions: the window is ${JSON.stringify(restyled)}, not solid`);
    await pageTime(KEPT_MS);
  });
  await run("restyle the window see-through again; the maps are taken up", async () => {
    const restyled = await restyleWindow("KeyT", "KeyR");
    if (restyled.material !== 1) throw new Error(`glass-transitions: the window is ${JSON.stringify(restyled)}, not see-through`);
    await lightTurns(2);
  });
  await run("restyle the window's glass a new colour, in its own instance", async () => {
    await restyleWindow("ArrowRight", "KeyR");
    await lightTurns(2);
  });
  await run("restyle the window glowing; its glass leaves the boxes and it lights the house", async () => {
    const restyled = await restyleWindow("KeyT", "KeyR");
    if (restyled.material !== 2) throw new Error(`glass-transitions: the window is ${JSON.stringify(restyled)}, not glowing`);
    await page.waitForFunction(() => window.__buildTogether.lamps().textures > 0);
    await lightTurns(2);
  });
  await run("leave for a world with no glass", async () => {
    await enter(plainWorld);
    await standInside();
    await lightTurns(2);
  });
  await run("back to the glass world", async () => {
    await enter(glassWorld);
    await standInside();
    await lightTurns(2);
  });
  const failed = report.filter((r) => r.gpu.length > 0 || r.consoleErrors > 0);
  console.log(failed.length === 0 ? "No errors in any step." : `${failed.length} of ${report.length} steps had errors.`);
  process.exitCode = failed.length === 0 ? 0 : 1;
} finally {
  await browser.close();
}
