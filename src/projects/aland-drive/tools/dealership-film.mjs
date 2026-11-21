// A video of a walk round each dealership, for judging by eye what its windows show as the eye moves, which stills
// can't: in at the door, a stroll round the cars to its biggest windows, a look out of each with a slow turn either way,
// and a turn on the spot in the middle of the floor. The way between is found on the room's own floor plan, clear of
// its walls, solids and cars. The page runs on the tool's clock, a frame's time per frame, so the video plays at real
// speed however slowly the machine renders, and the traffic and boats outside move as they would. Headless Chromium,
// on a tile server of its own; ffmpeg, which must be on the PATH, encodes a video per dealership and one of them all.
//
// Prereq: a page server. Usage:
//   node src/projects/aland-drive/tools/dealership-film.mjs <folder> [--size=1280x720] [--folder=<tiles>] [--sites=town-dealer,...] [--hour=13] [--date=2026-06-21]
// --date holds that date, as the game's own link does; today's otherwise. ALAND_DRIVE_URL overrides the page's address.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FRAME_MS, openGame } from "./game-page.mjs";
import { looksInside, outOf, towards } from "./dealership-looks.mjs";
import { serveTiles } from "./serve-tiles.mjs";

const option = (name, otherwise) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? otherwise;
const OUT = resolve(process.argv[2]);
const [WIDTH, HEIGHT] = option("size", "1280x720").split("x").map(Number);
const PAGE = process.env.ALAND_DRIVE_URL ?? "http://localhost:3001/games/3d-games/aland-drive";
const FOLDER = option("folder", "src/projects/aland-drive/.data/tiles");
const HOUR = Number(option("hour", "13"));
const DATE = option("date", "");

const TICKS_PER_FRAME = 2;
const FPS = 1000 / (FRAME_MS * TICKS_PER_FRAME);
/** A stroll, a little slower than the walk-in's own walk, so the view has time to be seen. */
const STROLL_MS = 1.3;
/** How fast the eye turns towards where it's going, in radians a second. */
const TURN_PER_S = 1.4;
/** How far ahead along the way the eye looks while walking. */
const LOOK_AHEAD_M = 1.6;
/** How clear of everything the way keeps, in metres: a body's width and some, or less where a room is tight. */
const CLEARS_M = [0.7, 0.55, 0.4];
const GRID_M = 0.25;
/** How far a car on a turntable reaches from its middle as it turns: half the longest car's length. */
const TURNTABLE_SWEEP_M = 2.6;
const MOST_WINDOW_STOPS = 3;
/** Window stops closer than this to one already chosen look out on much the same. */
const STOPS_APART_M = 5;
/** At a window, a turn either way and back. */
const LOOK_ROUND = { swingRad: 0.55, seconds: 7 };
const TURN_ON_THE_SPOT_S = 13;
const PITCH = -0.04;

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const frames = (seconds) => Math.round(seconds * FPS);

/**
 * The room's floor as a grid of clearances, and a way across it from cell to cell: the floor reachable from the door,
 * kept as clear of everything as the room allows, so a tight room is still walked through rather than only its doorway.
 */
function floorPlan(bounds, clearances, door) {
  const { x0, z0, nx, nz } = bounds;
  const cellOf = ([x, z]) => [Math.round((x - x0) / GRID_M), Math.round((z - z0) / GRID_M)];
  const pointOf = ([i, j]) => [x0 + i * GRID_M, z0 + j * GRID_M];
  const key = ([i, j]) => j * nx + i;
  const clearAt = ([i, j]) => (i < 0 || j < 0 || i >= nx || j >= nz ? -1 : clearances[j * nx + i]);
  const clearOf = (point) => clearAt(cellOf(point));
  const nearestOf = (point, within) => {
    const [ci, cj] = cellOf(point);
    let best = null;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        if (!within([i, j])) continue;
        const d = Math.hypot(i - ci, j - cj);
        if (best === null || d < best.d) best = { d, cell: [i, j] };
      }
    }
    if (best === null) throw new Error("no floor clear enough to walk");
    return best.cell;
  };
  const reachableAt = (clear) => {
    const start = nearestOf(door, (cell) => clearAt(cell) >= clear);
    const reached = new Set([key(start)]);
    for (const queue = [start]; queue.length > 0; ) {
      const [i, j] = queue.pop();
      for (const next of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        if (clearAt(next) < clear || reached.has(key(next))) continue;
        reached.add(key(next));
        queue.push(next);
      }
    }
    return reached;
  };
  const roomy = clearances.filter((clear) => clear >= CLEARS_M[CLEARS_M.length - 1]).length;
  const clearM = CLEARS_M.find((clear) => reachableAt(clear).size >= roomy / 2) ?? CLEARS_M[CLEARS_M.length - 1];
  const reachable = reachableAt(clearM);
  const walkable = (cell) => reachable.has(key(cell));

  /** The reachable cell nearest a point. */
  const nearestClear = (point) => nearestOf(point, walkable);

  /** A* over the clear cells, a little dearer near anything so the way keeps to the middle of an aisle. */
  function cells(from, to) {
    const goal = key(to);
    const cost = new Map([[key(from), 0]]);
    const came = new Map();
    const open = [{ cell: from, f: 0 }];
    while (open.length > 0) {
      let index = 0;
      for (let k = 1; k < open.length; k++) if (open[k].f < open[index].f) index = k;
      const { cell } = open.splice(index, 1)[0];
      if (key(cell) === goal) break;
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (di === 0 && dj === 0) continue;
          const next = [cell[0] + di, cell[1] + dj];
          if (!walkable(next)) continue;
          const clear = clearAt(next);
          const g = cost.get(key(cell)) + Math.hypot(di, dj) * (1 + 0.4 / clear);
          if (g >= (cost.get(key(next)) ?? Infinity)) continue;
          cost.set(key(next), g);
          came.set(key(next), cell);
          open.push({ cell: next, f: g + Math.hypot(next[0] - to[0], next[1] - to[1]) });
        }
      }
    }
    if (!came.has(goal) && key(from) !== goal) throw new Error("no way across the floor");
    const way = [to];
    while (key(way[0]) !== key(from)) way.unshift(came.get(key(way[0])));
    return way;
  }

  const clearBetween = (a, b) => {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
    for (let s = 0; s <= steps; s++) if (clearOf([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]) < clearM) return false;
    return true;
  };

  /** A smooth way from one point of the floor to another, in points a frame's stroll apart. */
  function way(from, to) {
    const grid = cells(nearestClear(from), nearestClear(to)).map(pointOf);
    // Pulled straight wherever the floor is clear, then its corners rounded.
    let points = [from];
    for (let i = 0; i < grid.length; ) {
      let j = grid.length - 1;
      while (j > i + 1 && !clearBetween(points[points.length - 1], grid[j])) j--;
      points.push(grid[j]);
      i = j + 1;
    }
    points.push(to);
    for (let round = 0; round < 3; round++) {
      const rounded = [points[0]];
      for (let k = 0; k < points.length - 1; k++) {
        const [a, b] = [points[k], points[k + 1]];
        rounded.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
      }
      rounded.push(points[points.length - 1]);
      points = rounded;
    }
    const step = STROLL_MS / FPS;
    const even = [points[0]];
    let carried = 0;
    for (let k = 0; k < points.length - 1; k++) {
      const [a, b] = [points[k], points[k + 1]];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let along = step - carried;
      while (along <= length) {
        even.push([a[0] + ((b[0] - a[0]) * along) / length, a[1] + ((b[1] - a[1]) * along) / length]);
        along += step;
      }
      carried = length - (along - step);
    }
    even.push(to);
    return even;
  }

  return { way, walkable: (point) => walkable(cellOf(point)), nearestClear: (point) => pointOf(nearestClear(point)) };
}

/** Every frame's eye for the walk: where it stands and where it looks. */
function walk(room, plan) {
  const looks = looksInside(room);
  const shots = [];
  let [x, z, yaw] = looks.door;
  const hold = (seconds) => {
    for (let f = 0; f < frames(seconds); f++) shots.push([x, z, yaw, PITCH]);
  };
  const turnTo = (target) => {
    while (Math.abs(wrap(target - yaw)) > 0.01) {
      const turn = Math.max(-TURN_PER_S / FPS, Math.min(TURN_PER_S / FPS, wrap(target - yaw)));
      yaw += turn;
      shots.push([x, z, yaw, PITCH]);
    }
    yaw = target;
  };
  const walkTo = (to) => {
    const points = plan.way([x, z], to);
    const ahead = Math.max(1, Math.round(LOOK_AHEAD_M / (STROLL_MS / FPS)));
    turnTo(towards(points[0], points[Math.min(ahead, points.length - 1)]));
    for (let k = 1; k < points.length; k++) {
      [x, z] = points[k];
      const next = points[Math.min(k + ahead, points.length - 1)];
      if (Math.hypot(next[0] - x, next[1] - z) > 0.3) {
        const turn = wrap(towards([x, z], next) - yaw);
        yaw += Math.max(-TURN_PER_S / FPS, Math.min(TURN_PER_S / FPS, turn));
      }
      shots.push([x, z, yaw, PITCH]);
    }
  };
  const lookRound = (swing, seconds) => {
    const from = yaw;
    for (let f = 0; f <= frames(seconds); f++) shots.push([x, z, from + swing * Math.sin((2 * Math.PI * f) / frames(seconds)), PITCH]);
  };

  hold(1.5);
  const chosen = [];
  for (const pane of [...room.windows].sort((a, b) => b.areaM2 - a.areaM2)) {
    if (chosen.length === MOST_WINDOW_STOPS) break;
    const look = outOf(room, pane);
    const [sx, sz] = plan.walkable(look) ? look : plan.nearestClear(look);
    if (chosen.some(([cx, cz]) => Math.hypot(cx - sx, cz - sz) < STOPS_APART_M)) continue;
    chosen.push([sx, sz, towards([sx, sz], [pane.at[0], pane.at[2]])]);
  }
  // Nearest stop next, from the door.
  for (let left = [...chosen]; left.length > 0; ) {
    left.sort((a, b) => Math.hypot(a[0] - x, a[1] - z) - Math.hypot(b[0] - x, b[1] - z));
    const [sx, sz, look] = left.shift();
    walkTo([sx, sz]);
    turnTo(look);
    lookRound(LOOK_ROUND.swingRad, LOOK_ROUND.seconds);
  }
  const [mx, mz] = plan.walkable(looks.middle) ? looks.middle : plan.nearestClear(looks.middle);
  walkTo([mx, mz]);
  turnTo(looks.middle[2]);
  const from = yaw;
  for (let f = 0; f <= frames(TURN_ON_THE_SPOT_S); f++) shots.push([x, z, from + (2 * Math.PI * f) / frames(TURN_ON_THE_SPOT_S), PITCH]);
  return shots;
}

const tiles = await serveTiles(FOLDER);
const { page, step, tick, reported, close } = await openGame(`${PAGE}?tiles=local:${tiles.port}${DATE ? `&date=${DATE}` : ""}`, {
  width: WIDTH,
  height: HEIGHT,
  clock: Date.now(),
  ready: () => window.__alandDrive?.mapReady() === true,
  cleanup: () => tiles.server.close(),
});
const until = async (predicate) => {
  while (!(await page.evaluate(predicate))) await tick();
};
// The frame meter measures the machine, which reads as nonsense on a clock that moves a frame at a time.
await page.evaluate(() => {
  for (const element of document.body.children) if (element instanceof HTMLElement && element.style.right === "0px" && element.querySelector("canvas")) element.style.display = "none";
});

const doors = await page.evaluate(() => window.__alandDrive.dealership.doors());
const sites = option("sites", doors.map(({ site }) => site).join(",")).split(",");
for (const site of sites) if (!doors.some((door) => door.site === site)) throw new Error(`no dealership to walk into at ${site}; there are ${doors.map((door) => door.site).join(", ")}`);
const videos = [];
for (const site of sites) {
  const door = doors.find((candidate) => candidate.site === site);
  const room = await step(`going into ${site}`, async () => {
    await page.evaluate(({ x, z }) => {
      const probe = window.__alandDrive;
      probe.hold(true);
      probe.loadAround({ x, z });
    }, door);
    await tick();
    await until(() => window.__alandDrive.stream().loading === 0);
    await page.evaluate(({ x, z, site }) => {
      const probe = window.__alandDrive;
      // The car stands in the door's ring, as a player's would.
      probe.startLine([x + 4, 0, z + 4, x + 8, 0, z + 8], 0);
      probe.loadAround(null);
      probe.dealership.enterAt(site);
    }, { ...door, site });
    await until(() => window.__alandDrive.dealership.state().phase === "inside");
    await page.evaluate((hour) => window.__alandDrive.setDay({ hour, held: true }), HOUR);
    await tick(10);
    await until(() => window.__alandDrive.stream().loading === 0);
    return page.evaluate(() => window.__alandDrive.dealership.state().room);
  });

  const xs = room.floor.map(([x]) => x);
  const zs = room.floor.map(([, z]) => z);
  const bounds = { x0: Math.min(...xs), z0: Math.min(...zs), nx: Math.ceil((Math.max(...xs) - Math.min(...xs)) / GRID_M) + 1, nz: Math.ceil((Math.max(...zs) - Math.min(...zs)) / GRID_M) + 1 };
  const clearances = await page.evaluate(({ x0, z0, nx, nz, cell }) => {
    const { clearance } = window.__alandDrive.dealership;
    const out = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) out.push(clearance(x0 + i * cell, z0 + j * cell));
    return out;
  }, { ...bounds, cell: GRID_M });
  // A car on a turntable sweeps its whole circle while the walk goes by, not only where it stands now.
  for (const { at, turntable } of room.spots) {
    if (turntable === undefined) continue;
    for (let j = 0; j < bounds.nz; j++) {
      for (let i = 0; i < bounds.nx; i++) {
        const k = j * bounds.nx + i;
        clearances[k] = Math.min(clearances[k], Math.hypot(bounds.x0 + i * GRID_M - at[0], bounds.z0 + j * GRID_M - at[2]) - TURNTABLE_SWEEP_M);
      }
    }
  }
  const shots = walk(room, floorPlan(bounds, clearances, room.door.at));

  const folder = mkdtempSync(join(tmpdir(), "aland-dealer-film-"));
  for (const [index, shot] of shots.entries()) {
    await step(`${site} frame ${index}`, async () => {
      await page.evaluate((shot) => window.__alandDrive.dealership.standAt(...shot), shot);
      await tick(TICKS_PER_FRAME);
      await page.screenshot({ path: join(folder, `${String(index).padStart(5, "0")}.png`) });
    });
    if (index % Math.round(FPS * 5) === 0) process.stdout.write(`\r${site}: ${Math.round(index / FPS)} of ${Math.round(shots.length / FPS)} s   `);
  }
  const video = join(OUT, `${site}.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(folder, "%05d.png"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", video]);
  rmSync(folder, { recursive: true });
  videos.push(video);
  console.log(`\r${video}: ${Math.round(shots.length / FPS)} s`);
  await page.evaluate(() => window.__alandDrive.dealership.leave());
  await until(() => window.__alandDrive.dealership.state().phase !== "inside");
  await page.evaluate(() => window.__alandDrive.setCamera("chase"));
}
const problems = reported();
await close();
if (videos.length > 1) {
  const list = videos.map((video) => `file '${video.replaceAll("\\", "/")}'`).join("\n");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-protocol_whitelist", "file,pipe", "-i", "pipe:0", "-c", "copy", join(OUT, "all.mp4")], { input: list });
  console.log(join(OUT, "all.mp4"));
}
if (problems) console.log(`The page reported:\n${problems}`);
