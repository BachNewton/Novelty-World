// A home's line checked against the built tiles, in the simulation alone: nothing of the map's on its plot, how high it
// stands, what a wheel finds under every place a car reaches against what's drawn there, every car on the list in every
// bay and driven out of its door, every car driven hard at the building from all round, and the way home driven.
//
//   npm run slot -- cores:1 -- npx tsx src/projects/aland-drive/tools/home-check.ts [--folder=<tiles>] [--site=<id>]
//     [--try=<design>,<east>,<north>,<yaw>,<road east>,<road north>] [--quick]
//
// --try checks a line that isn't in `homes/sites.ts` yet; --quick leaves the driving out, for trying many lines. It
// exits 1 with what's wrong.

import { groundY } from "../art/cars/build";
import { carSpec } from "../dealership/rules";
import { Autopilot } from "../sim/autopilot";
import { headingOf, speedOf, type CarState } from "../sim/car-state";
import { CAR_IDS, CARS } from "../sim/cars";
import { Drive, initPhysics } from "../sim/drive";
import { readWorld, tilesAround } from "../sim/read-tile";
import { RoadLine } from "../sim/road-net";
import { WALL_FLOATS, BLOCK_M } from "../sim/world";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { WorldManifest } from "../render/tile";
import { carOnSpot, carClear, footprintOf, isParked, spotOf, stepOut } from "../homes/garage";
import { layPlot } from "../homes/plot";
import { DESIGN_IDS } from "../homes/listings";
import { homeOf } from "../homes/registry";
import { brokenHomeRules } from "../homes/rules";
import { HOME_SITES, type HomeSite } from "../homes/sites";

const option = (name: string, otherwise: string) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? otherwise;
const FOLDER = option("folder", "src/projects/aland-drive/.data/tiles");
const QUICK = process.argv.includes("--quick");
/** A wheel may be this far from the drawn surface. */
const SAME_SURFACE_M = 0.02;
/** A car may press this far into what it hits while the solver pushes it out, and be no further in after. */
const PRESSED_IN_M = 0.12;
const SETTLE_STEPS = 240;
const DRIVE_OUT_STEPS = 1400;
const RAM_STEPS = 300;
const RAM_FROM_M = 9;
const RAM_MS = [6, 16] as const;
const RAM_EVERY_M = 2.5;
const HOME_CRUISE_MS = 4;
/** Coasting on the handbrake stops a car in about this from the cruise. */
const HOME_STOPS_M = 1.4;
/** A driver leaves the drive for a bay this far from its line. */
const TURNS_IN_M = 10;
/** And steers for its line a little way ahead, on past the bay: aiming at where it stops, it would circle on it. */
const HOME_LOOK_M = 5;
const AIMS_PAST_M = 10;
const NOSED_STEPS = 420;
const HOME_STEPS = 6000;
const HOLDING = { throttle: 0, brake: 0, steer: 0, handbrake: true };
/** A road's own surface reaches this far from its middle, at its dead end's apron the furthest. */
const ROAD_REACH_M = 8;
/** Wheels' rays start this high over what's being looked for, under any ceiling. */
const LOOK_FROM_M = 1.9;

function siteAsked(): HomeSite {
  const tried = option("try", "");
  if (tried === "") {
    const id = option("site", HOME_SITES[0].id);
    const site = HOME_SITES.find((each) => each.id === id);
    if (!site) throw new Error(`no site ${id}`);
    return site;
  }
  const [name, ...numbers] = tried.split(",");
  const design = DESIGN_IDS.find((each) => each === name);
  if (!design || numbers.length !== 5) throw new Error("--try takes design,east,north,yaw,road east,road north");
  const [east, north, yaw, roadEast, roadNorth] = numbers.map(Number);
  return { id: "tried", design, east, north, yaw, road: [roadEast, roadNorth], place: "tried" };
}

const site = siteAsked();
const home = homeOf(site.design);
// eslint-disable-next-line security/detect-non-literal-fs-filename -- a tile folder named on this tool's own command line
const manifest = JSON.parse(readFileSync(join(FOLDER, "world.json"), "utf8")) as WorldManifest;
const origin = manifest.worldOrigin;
const [sceneX, sceneZ] = [site.east - origin.east, origin.north - site.north];
const tile = manifest.tiles.find(({ west, north }) => sceneX >= west && sceneX < west + manifest.tileM && -sceneZ <= north && -sceneZ > north - manifest.tileM);
if (!tile) throw new Error("off the map");
await initPhysics();
const world = readWorld(FOLDER, tilesAround(FOLDER, tile.name));
const plot = layPlot(site, home, origin, { height: (x, z) => world.height(x, z), isWater: (x, z) => world.isWater(x, z), road: (x, z) => world.roads.nearest(x, z) });
const broken: string[] = [];
const landUnder = (x: number, z: number) => {
  const [sx, , sz] = plot.toScene([x, 0, z]);
  return world.height(sx, sz) - plot.at[1];
};

console.log(`${site.id}: ${site.design} at ${site.east}, ${site.north} in ${tile.name}, standing at ${plot.at[1].toFixed(2)} m`);
for (const { rect, y } of home.footprints) {
  let [lowest, highest] = [Infinity, -Infinity];
  for (let x = rect[0]; x <= rect[2]; x += 0.5) {
    for (let z = rect[1]; z <= rect[3]; z += 0.5) {
      const land = landUnder(x, z);
      lowest = Math.min(lowest, land);
      highest = Math.max(highest, land);
    }
  }
  console.log(`  footprint ${rect.join(",")} at ${y}: the land ${(y - highest).toFixed(2)} to ${(y - lowest).toFixed(2)} m under it`);
}

// Nothing of the map's on the plot.
for (const [x0, z0, x1, z1] of home.plot) {
  let [wet, roads] = [0, 0];
  for (let x = x0; x <= x1; x += 1) {
    for (let z = z0; z <= z1; z += 1) {
      const [sx, , sz] = plot.toScene([x, 0, z]);
      // The sea may wash a plot's seaward edge, never anywhere built.
      if (world.isWater(sx, sz) && home.footprints.some(({ rect }) => x >= rect[0] && x <= rect[2] && z >= rect[1] && z <= rect[3])) wet++;
      const road = world.roads.nearest(sx, sz);
      if (road && road.distance < 3 && home.footprints.some(({ rect }) => x >= rect[0] && x <= rect[2] && z >= rect[1] && z <= rect[3])) roads++;
    }
  }
  if (wet) broken.push(`${wet} m² of a footprint in water`);
  if (roads) broken.push(`${roads} m² of a footprint within 3 m of a road's middle`);
}
const inPlot = (x: number, z: number) => home.plot.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1);
let mapWalls = 0;
for (let column = Math.floor((sceneX - 60) / BLOCK_M); column <= Math.floor((sceneX + 60) / BLOCK_M); column++) {
  for (let row = Math.floor((sceneZ - 60) / BLOCK_M); row <= Math.floor((sceneZ + 60) / BLOCK_M); row++) {
    world.forWallsInBlock(column, row, (walls, at) => {
      const [ax, az, bx, bz] = walls.subarray(at, at + WALL_FLOATS);
      for (const share of [0, 0.5, 1]) {
        const [x, , z] = plot.toPlot([ax + (bx - ax) * share, 0, az + (bz - az) * share]);
        if (inPlot(x, z)) mapWalls++;
      }
    });
  }
}
if (mapWalls) broken.push(`${mapWalls} points of the map's walls on the plot`);
broken.push(...brokenHomeRules(home, plot.land));

const drive = new Drive(world, world.roads.nearest(...([site.road[0] - origin.east, origin.north - site.road[1]] as const)) ?? { x: sceneX, y: plot.at[1], z: sceneZ, heading: 0, along: 0, distance: 0 });
drive.setBuilt(site.id, plot.built);
// The drive's own car stands off the plot, where no ray down at the plot finds it.
drive.placeAt({ x: sceneX + 200, y: world.height(sceneX + 200, sceneZ), z: sceneZ, heading: 0, along: 0, distance: 0 });

/** The drawn surface's height under a point, from a height down: the home's own triangles, its earthworks and the land. */
function drawnUnder(x: number, z: number, fromY: number): number {
  let top = landUnder(x, z);
  const made = plot.works.heightAt(x, z);
  if (made !== null) top = Math.max(top, made);
  for (const { positions: p, normals, triangles } of [home.art.outside, home.art.inside]) {
    for (let triangle = 0; triangle < triangles; triangle++) {
      const at = triangle * 9;
      if (Math.abs(normals[at + 1]) < 0.05) continue;
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.subarray(at, at + 9);
      if (x < Math.min(ax, bx, cx) || x > Math.max(ax, bx, cx) || z < Math.min(az, bz, cz) || z > Math.max(az, bz, cz)) continue;
      const whole = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / whole;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / whole;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = u * ay + v * by + (1 - u - v) * cy;
      if (y <= fromY && y > top) top = y;
    }
  }
  return top;
}

// Everywhere a car is meant to go: the bays, the threshold, the forecourt, the drive, and off their edges on to the land.
const places: { name: string; x: number; z: number }[] = [];
home.bays.forEach(({ at, yaw }, bay) => {
  for (let along = -2.2; along <= 9; along += 0.2) {
    for (const across of [-0.8, 0, 0.8]) places.push({ name: `out of bay ${bay}`, x: at[0] - Math.sin(yaw) * along + Math.cos(yaw) * across, z: at[2] - Math.cos(yaw) * along - Math.sin(yaw) * across });
  }
});
for (const { rect: [x0, z0, x1, z1] } of home.pads) for (let x = x0 - 6; x <= x1 + 6; x += 0.7) for (let z = z0 + 0.1; z <= z1 + 6; z += 0.7) places.push({ name: "the forecourt and its edges", x, z });
const [roadX, , roadZ] = plot.toPlot([site.road[0] - origin.east, 0, origin.north - site.road[1]]);
for (let share = 0; share <= 1; share += 0.01) {
  const [x0, , z0] = home.drive.at;
  for (const across of [-2, 0, 2]) places.push({ name: "the drive", x: x0 + (roadX - x0) * share + across, z: z0 + (roadZ - z0) * share });
}
const worst = new Map<string, { off: number; at: string; count: number; over: number }>();
for (const { name, x, z } of places) {
  const from: [number, number, number] = plot.toScene([x, LOOK_FROM_M, z]);
  const hit = drive.castDown(from[0], from[2], from[1]);
  if (!hit) {
    broken.push(`no ground under ${name} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    continue;
  }
  const wheel = from[1] - hit.timeOfImpact - plot.at[1];
  const drawn = drawnUnder(x, z, LOOK_FROM_M);
  const road = world.roads.nearest(from[0], from[2]);
  // The road's ribbon, its shoulders and end too, is drawn over the land and the drive and is the wheel's there.
  if (road && road.distance < ROAD_REACH_M && wheel > drawn) continue;
  const off = Math.abs(wheel - drawn);
  const seen = worst.get(name) ?? { off: 0, at: "", count: 0, over: 0 };
  seen.count++;
  if (off > SAME_SURFACE_M) seen.over++;
  if (off > seen.off) {
    seen.off = off;
    seen.at = `${x.toFixed(1)}, ${z.toFixed(1)} (wheel ${wheel.toFixed(3)}, drawn ${drawn.toFixed(3)})`;
  }
  worst.set(name, seen);
}
for (const [name, { off, at, count, over }] of worst) {
  console.log(`  wheel against drawn, ${name}: ${count} places, worst ${off.toFixed(3)} m${at ? ` at ${at}` : ""}, ${over} over ${SAME_SURFACE_M}`);
  if (over) broken.push(`${name}: a wheel off the drawn surface at ${over} places`);
}

/** The first thing a car is in, said for the report, or null. */
const stuckIn = (state: CarState): string | null => {
  const spot = spotOf(plot, state);
  // Judged from the floor it's on, not its body's lean.
  const solid = home.place.solids.find((each) => !carClear({ place: { ...home.place, solids: [each] } }, state.car, spot, [], -PRESSED_IN_M));
  if (!solid) return null;
  const size = solid.kind === "box" ? solid.half : [solid.radiusM, solid.radiusM];
  return `at ${spot.at.map((value) => value.toFixed(2)).join(",")} in the box at ${solid.centre.map((value) => value.toFixed(2)).join(",")} of ${size.map((value) => value.toFixed(2)).join(" by ")}, ${solid.bottom?.toFixed(2)} to ${solid.top?.toFixed(2)}`;
};

if (!QUICK) {
  let drivenOut = 0;
  let settledOff = 0;
  for (const [bayIndex, bay] of home.bays.entries()) {
    for (const id of CAR_IDS) {
      const put = carOnSpot(plot, id, 0, bay).state;
      drive.setCar(id);
      drive.putBack(put);
      for (let step = 0; step < SETTLE_STEPS; step++) drive.step(HOLDING);
      const rest = drive.stateAt(1);
      const moved = Math.hypot(rest.position[0] - put.position[0], rest.position[1] - put.position[1], rest.position[2] - put.position[2]);
      settledOff = Math.max(settledOff, moved);
      if (moved > 0.08) broken.push(`${id} settles ${moved.toFixed(3)} m from where it's stood in bay ${bayIndex}`);
      const floor = spotOf(plot, rest).at[1];
      if (Math.abs(floor - bay.at[1]) > 0.06) broken.push(`${id}'s wheels are ${(floor - bay.at[1]).toFixed(3)} m off the floor of bay ${bayIndex}`);
      let out = false;
      let entered = false;
      for (let step = 0; step < DRIVE_OUT_STEPS && !out; step++) {
        const state = drive.stateAt(1);
        const [, , z] = plot.toPlot(state.position);
        drive.step({ throttle: speedOf(state) < 5 ? 0.45 : 0, brake: 0, steer: 0, handbrake: false });
        if (step % 12 === 0 && z < 6 && stuckIn(drive.stateAt(1)) !== null) entered = true;
        out = z > home.pads[0].rect[3] - 1;
      }
      if (entered) broken.push(`${id} went into the building driving out of bay ${bayIndex}`);
      else if (!out) broken.push(`${id} doesn't get out of bay ${bayIndex}`);
      else drivenOut++;
    }
  }
  console.log(`  driven out: ${drivenOut} of ${home.bays.length * CAR_IDS.length}, the most a car settles from where it's stood ${settledOff.toFixed(3)} m`);

  // Hard at every side, from wherever there's land to come from.
  const footprints = home.footprints.filter(({ rect }) => !home.pads.some((pad) => pad.rect.every((value, index) => value === rect[index])));
  const [x0, z0, x1, z1] = [Math.min(...footprints.map(({ rect }) => rect[0])), Math.min(...footprints.map(({ rect }) => rect[1])), Math.max(...footprints.map(({ rect }) => rect[2])), Math.max(...footprints.map(({ rect }) => rect[3]))];
  const runs: { x: number; z: number; yaw: number }[] = [];
  for (let x = x0 + 0.5; x < x1; x += RAM_EVERY_M) runs.push({ x, z: z1 + RAM_FROM_M, yaw: 0 }, { x, z: z0 - RAM_FROM_M, yaw: Math.PI });
  for (let z = z0 + 0.5; z < z1; z += RAM_EVERY_M) runs.push({ x: x1 + RAM_FROM_M, z, yaw: Math.PI / 2 }, { x: x0 - RAM_FROM_M, z, yaw: -Math.PI / 2 });
  let rammed = 0;
  let stoppedOutside = 0;
  for (const id of CAR_IDS) {
    for (const [index, { x, z, yaw }] of runs.entries()) {
      // Every car at its own third of the runs, each run by a third of the cars.
      if ((index + CAR_IDS.indexOf(id)) % 3 !== 0) continue;
      const land = plot.land(x, z);
      if (land === null) continue;
      const heading = plot.yaw + yaw;
      const speed = RAM_MS[(index + CAR_IDS.indexOf(id)) % RAM_MS.length];
      const [px, py, pz] = plot.toScene([x, land + 0.05, z]);
      const still = carOnSpot(plot, id, 0, { at: [x, land + 0.05, z], yaw }).state;
      const moving: CarState = { ...still, position: [px, py - groundY(carSpec(id)), pz], velocity: [-Math.sin(heading) * speed, 0, -Math.cos(heading) * speed] };
      drive.setCar(CAR_IDS[0]);
      drive.putBack(carOnSpot(plot, CAR_IDS[0], 0, home.bays[0]).state);
      const car = drive.addMovingCar(moving);
      car.input = { throttle: 0.5, brake: 0, steer: 0, handbrake: false };
      let through = false;
      let onGuarded = false;
      for (let step = 0; step < RAM_STEPS; step++) {
        drive.step(HOLDING);
        if (step % 8 !== 0) continue;
        const state = car.stateAt(1);
        const [bodyX, bodyY, bodyZ] = plot.toPlot(state.position);
        // In a room it was never driven into: its middle indoors past the garage's door.
        const inside = home.rooms.some(({ id: room, spaces }) => room !== home.doors[0]?.room && spaces.some(({ low, high }) => bodyX > low[0] && bodyX < high[0] && bodyY > low[1] && bodyY < high[1] && bodyZ > low[2] && bodyZ < high[2]));
        if (inside) through = true;
        if (home.noCars.some(({ low, high }) => bodyX > low[0] && bodyX < high[0] && bodyY > low[1] && bodyY < high[1] && bodyZ > low[2] && bodyZ < high[2])) onGuarded = true;
      }
      const rest = car.stateAt(1);
      // Pressed against it at the end, never in it: judged on level ground, where a footprint is the body's own.
      const [, , , w] = rest.rotation;
      const level = Math.abs(rest.rotation[0]) + Math.abs(rest.rotation[2]) < 0.02 && Math.abs(w) <= 1;
      const within = level ? stuckIn(rest) : null;
      if (within !== null) broken.push(`${id} at ${speed} m/s from ${x.toFixed(1)}, ${z.toFixed(1)} rests in the building, ${within}`);
      rammed++;
      if (onGuarded) broken.push(`${id} at ${speed} m/s from ${x.toFixed(1)}, ${z.toFixed(1)} got on to a floor a balustrade guards`);
      if (through) broken.push(`${id} at ${speed} m/s from ${x.toFixed(1)}, ${z.toFixed(1)} got into a room`);
      else stoppedOutside++;
      drive.removeCar(car);
    }
  }
  console.log(`  driven at the building: ${rammed} runs, ${stoppedOutside} stopped outside every room`);

  // Nosed hard against the garage's walls from inside: never in one, and always got out of.
  let nosed = 0;
  for (const id of CAR_IDS) {
    for (const turn of [0, Math.PI / 2, -Math.PI / 2, 0.5, -0.5]) {
      const bay = home.bays[0];
      drive.setCar(id);
      drive.putBack(carOnSpot(plot, id, 0, { at: bay.at, yaw: bay.yaw + Math.PI + turn }).state);
      for (let step = 0; step < NOSED_STEPS; step++) {
        const speed = speedOf(drive.stateAt(1));
        drive.step({ throttle: step < NOSED_STEPS - 120 && speed < 3 ? 0.5 : 0, brake: 0, steer: 0, handbrake: step >= NOSED_STEPS - 120 });
      }
      const spot = spotOf(plot, drive.stateAt(1));
      const what = `${id} nosed ${turn.toFixed(1)} round against the garage's wall`;
      const within = stuckIn(drive.stateAt(1));
      if (within !== null) broken.push(`${what} is in it, ${within}`);
      else if (!isParked(home, id, spot)) broken.push(`${what} can't be got out of: not whole in the garage`);
      else if (!stepOut(plot, id, spot, [footprintOf(id, spot)])) broken.push(`${what} can't be got out of: no way to stand`);
      else nosed++;
    }
  }
  console.log(`  nosed against the garage's walls: ${nosed} of ${5 * CAR_IDS.length} clear of them and got out of`);

  // The way home: from the road, up the drive and into the bay left free.
  let parkedHome = 0;
  for (const id of CAR_IDS) {
    const bay = home.bays[0];
    const [outX, outZ] = [-Math.sin(bay.yaw), -Math.cos(bay.yaw)];
    const toScene = (x: number, z: number): [number, number, number] => plot.toScene([x, 0, z]);
    const gate = [bay.at[0] + outX * 8, bay.at[2] + outZ * 8] as const;
    // By the drive as it's laid, turning off it for the bay while there's room to straighten, then nose first, so down
    // the line of the bay back to front.
    const turnOff = plot.wayHome.findIndex(([x, , z]) => Math.hypot(x - gate[0], z - gate[1]) < TURNS_IN_M);
    const drivenAlong = plot.wayHome.slice(0, Math.max(1, turnOff < 0 ? plot.wayHome.length : turnOff));
    const way = [...drivenAlong.map(([x, , z]) => toScene(x, z)), toScene(...gate), toScene(bay.at[0] + outX * 4, bay.at[2] + outZ * 4), toScene(bay.at[0], bay.at[2]), toScene(bay.at[0] - outX * AIMS_PAST_M, bay.at[2] - outZ * AIMS_PAST_M)];
    const line = new RoadLine(Float32Array.from(way.flat()));
    const start = line.at(0);
    drive.setCar(id);
    drive.placeAt({ ...start, y: Math.max(world.roads.nearest(start.x, start.z)?.y ?? -Infinity, world.height(start.x, start.z)) });
    const pilot = new Autopilot(line, HOME_CRUISE_MS, 0, undefined, HOME_LOOK_M);
    let arrived = false;
    for (let step = 0; step < HOME_STEPS; step++) {
      const state = drive.stateAt(1);
      const spot = spotOf(plot, state);
      const deep = (spot.at[0] - bay.at[0]) * outX + (spot.at[2] - bay.at[2]) * outZ < HOME_STOPS_M;
      if (deep) {
        for (let held = 0; held < 120; held++) drive.step(HOLDING);
        arrived = true;
        break;
      }
      drive.step(pilot.input(state));
    }
    const spot = spotOf(plot, drive.stateAt(1));
    if (arrived && isParked(home, id, spot) && stuckIn(drive.stateAt(1)) === null) parkedHome++;
    else broken.push(`${id} driven home stops at ${spot.at.map((value) => value.toFixed(1)).join(", ")}, turned ${(((headingOf(drive.stateAt(1).rotation) - plot.yaw) * 180) / Math.PI).toFixed(0)}°, ${CARS[id].car.halfSize[2].toFixed(1)} m half long`);
  }
  console.log(`  driven home up the drive: ${parkedHome} of ${CAR_IDS.length}`);
}

for (const each of [...new Set(broken)].slice(0, 60)) console.log(`  BROKEN ${each}`);
console.log(broken.length === 0 ? "  nothing broken" : `  ${new Set(broken).size} things broken`);
drive.dispose();
process.exitCode = broken.length === 0 ? 0 : 1;
