// A home played through and shot, with the keys (`home-play.mjs`): driven home and got out of, every view walked to and
// shot at the hours asked, pushed at from each in eight directions, every car that stands there got into and driven out
// to the road and home again, and a settled car's tyres shot from the side in each bay, on the threshold, on the
// forecourt, down the drive and over its battered edge, each with the wheel's surface against the land's beside it.
//
// Prereq: a page server. Usage:
//   npm run slot -- browser -- node src/projects/aland-drive/tools/home.mjs <folder> [--site=<id>] [--size=1600x900] [--folder=<tiles>] [--hours=13,22,1] [--date=2026-06-21] [--only=views,cars,tyres]

/* eslint-disable security/detect-non-literal-fs-filename -- a localhost tool writing to the folder it was told */
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { playHome, TICKS_A_FRAME } from "./home-play.mjs";

const option = (name, otherwise) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? otherwise;
const OUT = resolve(process.argv[2]);
const [WIDTH, HEIGHT] = option("size", "1600x900").split("x").map(Number);
const FOLDER = option("folder", "src/projects/aland-drive/.data/tiles");
const SITE = option("site", "lemland-skerry");
const HOURS = option("hours", "13,22,1").split(",").map(Number);
const DATE = option("date", "2026-06-21");
const ONLY = option("only", "views,cars,tyres").split(",");
const PUSH_FRAMES = 30;
const WAYS = [["KeyW"], ["KeyS"], ["KeyA"], ["KeyD"], ["KeyW", "KeyA"], ["KeyW", "KeyD"], ["KeyS", "KeyA"], ["KeyS", "KeyD"]];
const SETTLE_STEPS = 240;

mkdirSync(OUT, { recursive: true });
const play = await playHome({ site: SITE, width: WIDTH, height: HEIGHT, folder: FOLDER, query: `&date=${DATE}&car=fjard`, hour: HOURS[0] });
const { page, home, look, wait, press, hold, frame, face, walkTo, getInto, driveHome, driveOut, step, tick, close, reported } = play;

const shoot = async (name) => {
  await tick(TICKS_A_FRAME * 4);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
};
const at = (hour) => page.evaluate((hour) => window.__alandDrive.setDay({ hour, held: true }), hour);
const pad = (hour) => String(hour).replace(".", "h").padStart(2, "0");
const bayOf = (car) => home.bays.findIndex((bay) => Math.hypot(car.at[0] - bay.at[0], car.at[2] - bay.at[2]) < 2);

await step("playing the home", async () => {
  for (const hour of HOURS) {
    await at(hour);
    await shoot(`${pad(hour)}-from-the-road`);
  }
  await at(HOURS[0]);
  let now = await driveHome();
  console.log(`driven home to ${now.car.at.map((value) => value.toFixed(2)).join(", ")}`);
  await shoot("driven-in");
  if (now.reading?.kind !== "parked") throw new Error("no way out offered where the car stopped");
  now = await press("KeyF");
  await play.until(() => window.__alandDrive.homes.state().at !== null);
  await shoot("got-out");

  if (ONLY.includes("views")) {
    for (const view of home.views) {
      await walkTo(view.at);
      await face(view.yaw, view.pitch ?? 0);
      await wait(0.4);
      for (const hour of HOURS) {
        await at(hour);
        await shoot(`${pad(hour)}-${view.name}`);
      }
      await at(HOURS[0]);
      const before = await look();
      for (const keys of WAYS) {
        await hold(keys);
        for (let count = 0; count < PUSH_FRAMES; count++) await frame();
        await hold([]);
        // Never stuck: back where they were pushed from, on foot.
        await walkTo([before.foot.x, before.foot.y, before.foot.z]);
      }
      console.log(`walked to the ${view.name}, pushed every way and back`);
    }
  }

  if (ONLY.includes("cars")) {
    const tried = new Set();
    for (;;) {
      now = await look();
      const car = now.cars.find(({ id }) => !tried.has(id));
      if (!car) break;
      tried.add(car.id);
      const bay = bayOf(car);
      await getInto(car);
      await wait(0.4);
      await shoot(`got-into-${car.id}`);
      now = await look();
      await driveOut({ at: now.car.at, yaw: now.car.yaw });
      await shoot(`driven-out-${car.id}`);
      // Turned round for home, as a player would come back by the road: from its end, facing the house.
      await page.evaluate((site) => {
        const probe = window.__alandDrive;
        const { id, road, east, north, drive } = probe.homes.sites().find((each) => each.id === site);
        const origin = probe.homes.toScene(id, [0, 0, 0]);
        const [x, , z] = probe.homes.toPlot(id, [origin[0] + (road[0] - east), origin[1], origin[2] - (road[1] - north)]);
        const on = probe.homes.toScene(id, [x, 8, z]);
        const under = probe.homes.castDown(on[0], on[2], on[1]);
        const yaw = Math.atan2(-(drive.at[0] - x), -(drive.at[2] - z));
        probe.homes.park(id, { at: [x, under.y - probe.homes.toScene(id, [x, 0, z])[1], z], yaw });
      }, SITE);
      await wait(0.6);
      now = await driveHome(home.bays[Math.max(0, bay)]);
      if (now.reading?.kind !== "parked") throw new Error(`no way out of the ${car.id} in bay ${bay}, at ${now.car.at.join(", ")}`);
      await press("KeyF");
      await play.until(() => window.__alandDrive.homes.state().at !== null);
      console.log(`${car.id}: got into, driven out, driven home into bay ${bay}, got out of`);
    }
  }

  if (ONLY.includes("tyres")) {
    now = await look();
    if (now.foot) await getInto(now.cars.find((car) => bayOf(car) === 0) ?? now.cars[0]);
    const bay = home.bays[0];
    const [outX, outZ] = [-Math.sin(bay.yaw), -Math.cos(bay.yaw)];
    const door = home.doors.reduce((best, each) => (Math.abs(each.at[0] - bay.at[0]) < Math.abs(best.at[0] - bay.at[0]) ? each : best));
    const threshold = Math.hypot(door.at[0] - bay.at[0], door.at[2] - bay.at[2]);
    const spots = [
      // From between it and the next bay's car.
      { name: "bay", x: bay.at[0], z: bay.at[2], yaw: bay.yaw, asideM: 2.3 },
      { name: "threshold", x: bay.at[0] + outX * threshold, z: bay.at[2] + outZ * threshold, yaw: bay.yaw },
      { name: "forecourt", x: bay.at[0] + outX * (threshold + 4), z: bay.at[2] + outZ * (threshold + 4), yaw: bay.yaw },
      { name: "drive", x: home.drive.at[0], z: home.drive.at[2] + 3, yaw: bay.yaw },
      { name: "batter", x: home.drive.at[0] - home.drive.halfWideM - 3, z: home.drive.at[2] + 0.4, yaw: bay.yaw },
    ];
    for (const spot of spots) {
      const measured = await page.evaluate(
        ({ site, spot, steps }) => {
          const probe = window.__alandDrive;
          const { homes } = probe;
          const over = homes.toScene(site, [spot.x, 1.9, spot.z]);
          const plot = homes.plot(site);
          const floor = homes.castDown(over[0], over[2], over[1]);
          homes.park(site, { at: [spot.x, floor.y - plot.at[1] + 0.02, spot.z], yaw: spot.yaw });
          probe.advance(steps, { throttle: 0, brake: 0, steer: 0, handbrake: true });
          const car = probe.car();
          const [x, , z] = car.position;
          const under = homes.castDown(over[0], over[2], over[1]);
          const heading = plot.yaw + spot.yaw;
          // Side on, a hand over the surface the tyres stand on, square to the car.
          const asideM = spot.asideM ?? 4.3;
          const [sideX, sideZ] = [Math.cos(heading) * asideM, -Math.sin(heading) * asideM];
          const eyeX = x + sideX;
          const eyeZ = z + sideZ;
          const origin = homes.toScene(site, [0, 0, 0]);
          const { east, north } = homes.sites().find((each) => each.id === site);
          probe.look({ east: east + (eyeX - origin[0]), north: north - (eyeZ - origin[2]), height: under.y + 0.42 - homes.landHeight(eyeX, eyeZ), yaw: heading + Math.PI / 2, pitch: -0.06 });
          return { wheel: under.y - plot.at[1], land: homes.landHeight(x, z) - plot.at[1], surface: under.surface };
        },
        { site: SITE, spot, steps: SETTLE_STEPS },
      );
      await shoot(`tyres-${spot.name}`);
      console.log(`tyres ${spot.name}: the wheel's surface ${measured.wheel.toFixed(3)} (${measured.surface}), the land under it ${measured.land.toFixed(3)}`);
      await page.evaluate(() => window.__alandDrive.setCamera("chase"));
      await tick(4);
    }
  }
}, 4000);

const problems = play.problems();
const complaints = reported();
await close();
for (const problem of problems) console.log(`BROKEN ${problem}`);
console.log(`${play.framesPlayed()} frames played, ${problems.length} problems`);
if (complaints) console.log(`The page reported:\n${complaints}`);
process.exitCode = problems.length === 0 ? 0 : 1;
