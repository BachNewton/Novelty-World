// A home played as a player plays it, for the tools: the keys held and let go, frame by frame on the tool's clock, to
// drive up the drive and into the garage, get out, walk the rooms and stairs, get into a car and drive out. Nothing is
// teleported: where the game's own input can't get, the play fails, saying where. Every frame is checked as it goes:
// on foot, on a floor and clear of everything; driving, not in a room it wasn't driven into.

import { openGame } from "./game-page.mjs";
import { serveTiles } from "./serve-tiles.mjs";

const PAGE = process.env.ALAND_DRIVE_URL ?? "http://localhost:3001/games/3d-games/aland-drive";
/** A decision a frame of this many ticks of the tool's clock. */
export const TICKS_A_FRAME = 2;
const ARRIVED_M = 0.32;
const LOOK_AHEAD_M = 0.75;
/** And no further ahead than this much higher or lower: past a stair's foot it would aim across the rail. */
const LOOK_UP_M = 0.2;
const FACING = 0.05;
const WALK_WHILE_FACING = 0.6;
/** A leg that takes longer than this many frames has got stuck. */
const MOST_FRAMES = 1800;
const BODY_M = 0.3;
/** Held to the throttle and slower than this for this many frames is stopped by something, and backed off this far to
 * line up again, as a player does; more often in a drive than this is stuck. */
const STOPPED = { speed: 0.3, frames: 45, backM: 3.5, times: 3 };

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const towards = ([x, z], [toX, toZ]) => Math.atan2(-(toX - x), -(toZ - z));

export async function playHome({ site, width, height, folder, query = "", hour, recorded }) {
  const tiles = await serveTiles(folder);
  const game = await openGame(`${PAGE}?tiles=local:${tiles.port}&home=${site}${query}`, {
    width,
    height,
    clock: Date.now(),
    ready: () => window.__alandDrive?.mapReady() === true,
    cleanup: () => tiles.server.close(),
  });
  const { page, tick } = game;
  const held = new Set();
  const problems = new Set();
  let onFrame = recorded;
  let framesPlayed = 0;

  const until = async (predicate, arg) => {
    while (!(await page.evaluate(predicate, arg))) await tick();
  };
  await page.evaluate((hour) => window.__alandDrive.setDay({ hour, held: true }), hour);
  await until(() => window.__alandDrive.stream().loading === 0);
  await until((site) => window.__alandDrive.homes.plot(site)?.ready === true, site);
  await tick(30);
  const home = await page.evaluate((site) => {
    const probe = window.__alandDrive.homes;
    const found = probe.sites().find((each) => each.id === site);
    const origin = probe.toScene(site, [0, 0, 0]);
    return { ...found, origin, yaw: probe.plot(site).yaw };
  }, site);

  const hold = async (keys) => {
    for (const key of [...held]) {
      if (keys.includes(key)) continue;
      held.delete(key);
      await page.keyboard.up(key);
    }
    for (const key of keys) {
      if (held.has(key)) continue;
      held.add(key);
      await page.keyboard.down(key);
    }
  };

  /** Where everything is now, in the home's own metres. */
  const look = () =>
    page.evaluate((site) => {
      const probe = window.__alandDrive;
      const car = probe.car();
      const state = probe.homes.state();
      const [x, y, z, w] = car.rotation;
      return {
        foot: state.at,
        indoors: state.indoors,
        clearance: state.clearance,
        floor: state.floor,
        cars: state.cars.filter((each) => each.site === site),
        reading: state.reading,
        car: { id: car.car, at: probe.homes.toPlot(site, car.position), yaw: Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) - probe.homes.plot(site).yaw, speed: Math.hypot(...car.velocity) },
      };
    }, site);

  const frame = async () => {
    await tick(TICKS_A_FRAME);
    framesPlayed++;
    const now = await look();
    if (now.foot) {
      if (now.floor === null) problems.add(`no floor under the player at ${now.foot.x.toFixed(2)}, ${now.foot.y.toFixed(2)}, ${now.foot.z.toFixed(2)}`);
      if (now.clearance < BODY_M - 0.01) problems.add(`the player is in something at ${now.foot.x.toFixed(2)}, ${now.foot.y.toFixed(2)}, ${now.foot.z.toFixed(2)}`);
    } else {
      const [x, y, z] = now.car.at;
      const footprint = home.boxes.some(({ low, high }) => high[1] > 0.5 && low[1] < 0.7 && x > low[0] && x < high[0] && z > low[2] && z < high[2] && y < high[1]);
      if (footprint) problems.add(`the car's middle is in the building at ${x.toFixed(2)}, ${z.toFixed(2)}`);
    }
    if (onFrame) await onFrame(page, now);
    return now;
  };

  const wait = async (seconds) => {
    await hold([]);
    let now = await look();
    for (let index = 0; index < Math.round((seconds * 1000) / (16 * TICKS_A_FRAME)); index++) now = await frame();
    return now;
  };
  const press = async (key) => {
    await hold([]);
    await page.keyboard.press(key);
    return frame();
  };

  /** Drives through points of the plot with W, A, D and Space, or backwards with S, and stops past the last. */
  const driveThrough = async (points, { speed = 3.4, stop = true, near = 1.4, last = 0.8, backwards = false } = {}) => {
    let now = await look();
    let backedOff = 0;
    for (const [index, [x, z]] of points.entries()) {
      const final = index === points.length - 1;
      let stopped = 0;
      const [fromX, fromZ] = [now.car.at[0], now.car.at[2]];
      const way = Math.hypot(x - fromX, z - fromZ) || 1;
      for (let count = 0; ; count++) {
        if (count > MOST_FRAMES) throw new Error(`driving to ${x}, ${z} stuck at ${now.car.at.map((v) => v.toFixed(1)).join(", ")}`);
        const [carX, , carZ] = now.car.at;
        const left = ((x - carX) * (x - fromX) + (z - carZ) * (z - fromZ)) / way;
        if (left < (final ? last : near)) break;
        const turn = wrap(towards([carX, carZ], [x, z]) + (backwards ? Math.PI : 0) - now.car.yaw);
        const keys = [];
        // Going backwards the same wheel turns the car the other way.
        if (turn > FACING) keys.push(backwards ? "KeyD" : "KeyA");
        else if (turn < -FACING) keys.push(backwards ? "KeyA" : "KeyD");
        const wanted = final && left < 4 ? Math.min(speed, 1.6) : speed;
        if (now.car.speed < wanted) keys.push(backwards ? "KeyS" : "KeyW");
        else if (now.car.speed > wanted + 1.5) keys.push("Space");
        await hold(keys);
        now = await frame();
        stopped = now.car.speed < STOPPED.speed && keys.includes(backwards ? "KeyS" : "KeyW") ? stopped + 1 : 0;
        if (stopped < STOPPED.frames || backwards) continue;
        stopped = 0;
        const [stoodX, , stoodZ] = now.car.at;
        const where = `${stoodX.toFixed(1)}, ${stoodZ.toFixed(1)}`;
        if (++backedOff > STOPPED.times) throw new Error(`driving to ${x}, ${z} stuck at ${where}`);
        console.log(`  stopped at ${where}: backing off to line up again`);
        // The wheel the other way brings the nose round as it backs.
        const round = turn > 0 ? "KeyD" : "KeyA";
        for (let back = 0; Math.hypot(now.car.at[0] - stoodX, now.car.at[2] - stoodZ) < STOPPED.backM; back++) {
          if (back > MOST_FRAMES) throw new Error(`can't back off from ${where}`);
          await hold(["KeyS", round]);
          now = await frame();
        }
      }
    }
    if (!stop) return now;
    await hold(["Space"]);
    for (let count = 0; now.car.speed > 0.25 && count < 200; count++) now = await frame();
    return wait(0.5);
  };

  /** Turns on the spot to a yaw and a pitch with the arrows. */
  const face = async (yaw, pitch = 0) => {
    let now = await look();
    for (let count = 0; count < 400; count++) {
      const [turn, tilt] = [wrap(yaw - now.foot.yaw), pitch - now.foot.pitch];
      const keys = [];
      if (turn > FACING) keys.push("ArrowLeft");
      else if (turn < -FACING) keys.push("ArrowRight");
      if (tilt > FACING) keys.push("ArrowUp");
      else if (tilt < -FACING) keys.push("ArrowDown");
      if (keys.length === 0) break;
      await hold(keys);
      now = await frame();
    }
    await hold([]);
    return now;
  };

  /** Walks to a point of the plot by the place's own floors, with W and the arrows. */
  const walkTo = async ([toX, toY, toZ], { until: arrivedEarly } = {}) => {
    let now = await look();
    const way = await page.evaluate((to) => window.__alandDrive.homes.way(...to), [toX, toY, toZ]);
    if (!way) throw new Error(`no way on foot to ${toX}, ${toY}, ${toZ} from ${JSON.stringify(now.foot)}`);
    let index = 0;
    for (let count = 0; ; count++) {
      if (count > MOST_FRAMES) throw new Error(`walking to ${toX}, ${toY}, ${toZ} stuck at ${JSON.stringify(now.foot)}`);
      const { x, y, z } = now.foot;
      if (arrivedEarly?.(now)) break;
      if (Math.hypot(toX - x, toZ - z) < ARRIVED_M && Math.abs(toY - y) < 0.45) break;
      while (index < way.length - 1 && Math.hypot(way[index].x - x, way[index].z - z) < LOOK_AHEAD_M && Math.abs(way[index].y - y) < LOOK_UP_M) index++;
      const turn = wrap(towards([x, z], [way[index].x, way[index].z]) - now.foot.yaw);
      const keys = [];
      if (turn > FACING) keys.push("ArrowLeft");
      else if (turn < -FACING) keys.push("ArrowRight");
      if (Math.abs(turn) < WALK_WHILE_FACING) keys.push("KeyW");
      if (now.foot.pitch > FACING) keys.push("ArrowDown");
      else if (now.foot.pitch < -FACING) keys.push("ArrowUp");
      await hold(keys);
      now = await frame();
    }
    await hold([]);
    return now;
  };

  /** Walks to a standing car's sides in turn until it, and no car nearer, is at hand, and presses to drive it. */
  const getInto = async (car) => {
    const around = await page.evaluate(
      ({ at, yaw }) => {
        const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
        const sides = [[-1.5, 0], [1.5, 0], [-1.5, 1.2], [1.5, 1.2], [0, -3.1], [0, 3.1]].map(([u, v]) => [at[0] + u * cos + v * sin, at[1], at[2] - u * sin + v * cos]);
        return sides.filter((side) => window.__alandDrive.homes.way(...side) !== null);
      },
      { at: car.at, yaw: car.yaw },
    );
    if (around.length === 0) throw new Error(`no way on foot to the ${car.id}`);
    let now = await look();
    for (const side of around) {
      if (now.reading?.car?.id === car.id) break;
      now = await walkTo(side, { until: ({ reading }) => reading?.car?.id === car.id });
    }
    if (now.reading?.car?.id !== car.id) throw new Error(`the ${car.id} isn't at hand beside it`);
    const driving = await press("KeyF");
    if (driving.foot || driving.car.id !== car.id) throw new Error(`F beside the ${car.id} didn't put the player in it`);
    return driving;
  };

  const bayOut = ([x, , z], yaw, along) => [x - Math.sin(yaw) * along, z - Math.cos(yaw) * along];
  /** The way out of the door in front of a car or behind it, as a yaw, and whether it's behind. */
  const outOfDoor = ({ at: [x, , z], yaw }) => {
    const door = home.doors.reduce((best, each) => (Math.hypot(each.at[0] - x, each.at[2] - z) < Math.hypot(best.at[0] - x, best.at[2] - z) ? each : best));
    const out = door.yaw + Math.PI;
    return { out, backwards: Math.cos(wrap(out - yaw)) < 0 };
  };
  const roadHere = await page.evaluate(({ site, east, north, road, origin }) => {
    const x = origin[0] + (road[0] - east);
    const z = origin[2] - (road[1] - north);
    return window.__alandDrive.homes.toPlot(site, [x, origin[1], z]);
  }, { ...home, site });

  return {
    ...game,
    home,
    look,
    frame,
    wait,
    press,
    hold,
    face,
    walkTo,
    getInto,
    driveThrough,
    /** From the road up the drive and into the bay left free. */
    async driveHome(bay = home.bays[0]) {
      return driveThrough([[home.drive.at[0], home.drive.at[2] + 1.5], bayOut(bay.at, bay.yaw, 6.5), bayOut(bay.at, bay.yaw, 3), [bay.at[0], bay.at[2]]]);
    },
    /** Straight out of the garage and down the drive to the road, backing out where the car was left nose in. */
    async driveOut(from) {
      const { out, backwards } = outOfDoor(from);
      const way = [bayOut(from.at, out, 8), [home.drive.at[0], home.drive.at[2] + 2], [roadHere[0], roadHere[2]]];
      return driveThrough(way, { speed: backwards ? 2.4 : 4, last: 1.5, backwards });
    },
    /** Whether a standing car faces out of its door, to drive straight out. */
    facesOut: (car) => !outOfDoor(car).backwards,
    record(next) {
      onFrame = next;
    },
    until,
    problems: () => [...problems],
    framesPlayed: () => framesPlayed,
  };
}
