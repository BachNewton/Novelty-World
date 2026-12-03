// Shoots stills of Build Together's page headless, for a session to see what it drew without the owner's browser.
// Opens the page on a dev server, waits until the view has drawn, optionally aims the camera, waits for a frame
// drawn from there, and saves a PNG. Errors the page logs or throws are printed.
//
// With `--scenario <file.mjs>`, it runs that module's default export instead, handing it `open` (a page at a
// query, drawn; `pad: true` gives it a controller to set through `window.testPad`), `shot` (a still of a page), `frames` (wait for frames drawn) and `world` (a world's id by name,
// made if new), so a session can drive both modes and several players and look at each step. A scenario file only
// receives these, so it can live anywhere, the scratchpad included. Point the page at a dev server started with
// `BUILD_TOGETHER_STORE=memory` and a local relay (`--relay <port>`), so nothing reaches Supabase or the real relay.
//
// Usage: npm run slot -- browser -- node src/projects/build-together/tools/look.mjs --out <file.png>
//          [--query styles] [--width W] [--height H] [--port P] [--relay P] [--view ex,ey,ez,tx,ty,tz]
//        npm run slot -- browser -- node src/projects/build-together/tools/look.mjs --scenario <file.mjs> [--port P] [--relay P]

/* eslint-disable security/detect-non-literal-fs-filename -- a tool writing to the files named on its command line */
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { requireSlot } from "../../../../scripts/machine-budget.mjs";

const argv = process.argv.slice(2);
const flags = Object.fromEntries(argv.flatMap((a, i) => (a.startsWith("--") ? [[a.slice(2), argv[i + 1]]] : [])));
if (flags.out === undefined && flags.scenario === undefined) throw new Error("look: pass --out <file.png> or --scenario <file.mjs>");

const base = `http://localhost:${flags.port ?? 3001}`;
const relay = flags.relay === undefined ? "" : `relay=local:${flags.relay}`;

requireSlot("The Build Together look tool", { radeon: 1, egpu: 0 });
const launch = () => chromium.launch({ channel: "chromium", headless: true, args: ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--enable-gpu"] });
/** Each page has a browser of its own, as each player has: pages in one browser share its one pointer lock. */
const browsers = [];
const problems = [];

/** Frames drawn since now: waits until `count` more have been. */
async function frames(page, count = 2) {
  const from = await page.evaluate(() => window.__buildTogether?.frames() ?? 0);
  await page.waitForFunction((target) => (window.__buildTogether?.frames() ?? 0) >= target, from + count, { timeout: 180_000 });
}

/** A page at `query` (and the relay), in its own context, once it has drawn; `drawn: false` doesn't wait for a view (the lobby). */
async function open(query = "", { width = 1280, height = 800, drawn = true, touch = false, pad = false, name = "Builder", character = null } = {}) {
  const browser = await launch();
  browsers.push(browser);
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  await context.addInitScript(
    ([playerName, picked]) => {
      const profile = JSON.parse(localStorage.getItem("nw:profile") ?? "null");
      localStorage.setItem("nw:profile", JSON.stringify({ state: { id: profile?.state?.id ?? crypto.randomUUID(), name: playerName }, version: 0 }));
      if (picked !== null) {
        const hand = JSON.parse(localStorage.getItem("build-together:hand") ?? "null");
        localStorage.setItem("build-together:hand", JSON.stringify({ state: { ...(hand?.state ?? {}), character: picked }, version: 0 }));
      }
    },
    [name, character],
  );
  if (pad) {
    // One standard controller whose buttons and sticks the scenario sets through `window.testPad`.
    await context.addInitScript(() => {
      const testPad = {
        index: 0,
        id: "Test pad (STANDARD GAMEPAD)",
        mapping: "standard",
        connected: true,
        timestamp: 0,
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      };
      Object.assign(window, { testPad });
      Object.defineProperty(navigator, "getGamepads", { value: () => [testPad, null, null, null] });
    });
  }
  const page = await context.newPage();
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && problems.push(`${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => problems.push(`thrown: ${e.message}`));
  const search = [query, relay].filter((part) => part !== "").join("&");
  await page.goto(`${base}/games/3d-games/build-together${search === "" ? "" : `?${search}`}`, { timeout: 180_000 });
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  if (drawn) {
    await page.waitForFunction(() => (window.__buildTogether?.frames() ?? 0) > 2 && (window.__buildTogether.ready?.() ?? true), null, { timeout: 180_000 });
  }
  return page;
}

/** A still of `page`, after a frame drawn from where it is now. */
async function shot(page, file) {
  mkdirSync(dirname(file), { recursive: true });
  if (await page.evaluate(() => window.__buildTogether !== undefined)) await frames(page);
  await page.screenshot({ path: file });
  console.log(file);
}

/** The id of the world named `name`, made if there is none. */
async function world(name) {
  const call = (body) => fetch(`${base}/api/build-together`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const made = await call({ op: "create", name });
  if (made.status === 200) return (await made.json()).world.id;
  const { worlds } = await (await call({ op: "list" })).json();
  const found = worlds.find((w) => w.name.toLowerCase() === name.toLowerCase());
  if (found === undefined) throw new Error(`look: no world ${name}, and making it answered ${made.status}`);
  return found.id;
}

try {
  if (flags.scenario !== undefined) {
    const scenario = (await import(pathToFileURL(resolve(flags.scenario)).href)).default;
    await scenario({ open, shot, frames, world });
  } else {
    const page = await open(flags.query ?? "", { width: Number(flags.width ?? 1280), height: Number(flags.height ?? 800) });
    if (flags.view !== undefined) {
      const n = flags.view.split(",").map(Number);
      if (n.length !== 6 || n.some(Number.isNaN)) throw new Error(`look: --view is ex,ey,ez,tx,ty,tz, not ${flags.view}`);
      await page.evaluate(([e, t]) => window.__buildTogether.lookFrom({ x: e[0], y: e[1], z: e[2] }, { x: t[0], y: t[1], z: t[2] }), [n.slice(0, 3), n.slice(3)]);
    }
    await shot(page, flags.out);
    console.log(`(${await page.evaluate(() => window.__buildTogether.backend())}, ${await page.evaluate(() => window.__buildTogether.bricks())} bricks)`);
  }
  if (problems.length > 0) console.log(`The pages reported:\n${[...new Set(problems)].slice(0, 30).join("\n")}`);
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
