import { beforeAll, describe, expect, it } from "vitest";
import { installTokenStylesheet } from "../art/stylesheet";
import type { DriveInput } from "../sim/car";
import { speedOf, type CarState } from "../sim/car-state";
import type { CarId } from "../sim/cars";
import { Drive, initPhysics, START_ALONG_M } from "../sim/drive";
import { FIXTURE_TILES, readWorld } from "../sim/read-tile";
import { chainLine } from "../sim/road-net";
import { carOnSpot, spotOf } from "./garage";
import { carsOverlap, carsSeen, createGarages } from "./in-garage";
import { layPlot } from "./plot";
import { homeOf } from "./registry";

installTokenStylesheet();

/*
 * Two players at one garage, each a simulation of their own with the other's car a stand-in of it, heard late, and the
 * rules the game holds them to as it steps and draws. The bug this guards: each page has standing cars of its own, so
 * one player's car in the bay that was free on their page was drawn inside the car standing in it on the other's.
 */

const world = readWorld(FIXTURE_TILES);
const detail = world.named("L2343C").detail;
if (!detail) throw new Error("the fixture has no detail");
const start = chainLine(detail.roads, 0).at(START_ALONG_M);
const origin = world.manifest.worldOrigin;
const home = homeOf("waterfront");
const site = { id: "test", design: "waterfront", east: start.x + origin.east - 40, north: origin.north - start.z, yaw: Math.PI / 2, road: [start.x + origin.east, origin.north - start.z], place: "a test's" } as const;
const plot = layPlot(site, home, origin, { height: (x, z) => world.height(x, z), isWater: (x, z) => world.isWater(x, z), road: (x, z) => world.roads.nearest(x, z) });
const inGarage = createGarages(origin, [site]);

beforeAll(initPhysics);

const SEND_EVERY_STEPS = 6;
/** A fifth of a second late. */
const LATE_STEPS = 24;
const HEARD_STEPS = 90;
const MOST_STEPS = 1800;
const SLOW_MS = 2.4;
/** No car changes speed by this much in a step by its own engine, brakes and tyres; a shove does. */
const SHOVE_MS = 0.25;
const [NOSE_IN, NOSE_OUT] = [0, Math.PI];
const [FIRST, SECOND] = [home.bays[0].at[0], home.bays[1].at[0]];
const BAY_Z = home.bays[0].at[2];
/** On the forecourt's level, where a straight run in or out stays straight. */
const OUT_Z = 6.3;

interface Placed {
  x: number;
  z: number;
  yaw: number;
}
interface Run {
  way: "forwards" | "backwards";
  until: (z: number) => boolean;
  /** Steps waited first. */
  after?: number;
}
/** One thing both players do at once: each a run, or stood on the handbrake. */
type Doing = readonly [Run | null, Run | null];

const HELD: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: true };
const CARS: readonly [CarId, CarId] = ["fjard", "brus"];

/** Plays both, and says what was seen and felt on either page. `standing` is each page's bays with a car in them. */
function play(placed: readonly [Placed, Placed], standing: readonly [readonly number[], readonly number[]], doings: readonly Doing[]) {
  const players = placed.map(({ x, z, yaw }, index) => {
    const drive = new Drive(world, start);
    drive.setBuilt(site.id, plot.built);
    drive.setCar(CARS[index]);
    const put = carOnSpot(plot, CARS[index], 0, { at: [x, 0, z], yaw }).state;
    drive.putBack(put);
    return { drive, stood: standing[index].map((bay) => carOnSpot(plot, "span", 0, home.bays[bay]).state), inIt: inGarage(put), otherSaysAway: false, sawOther: false, was: put.velocity };
  });
  const coming: { at: number; to: number; state: CarState; away: boolean }[] = [];
  const found = { fused: 0, shoved: 0, sawInGarage: 0, reached: true };
  let step = 0;
  const tick = (inputs: readonly DriveInput[], watched: boolean) => {
    while (coming.length > 0 && coming[0].at <= step) {
      const { to, state, away } = coming.splice(0, 1)[0];
      players[to].drive.remotes.hear("other", state);
      players[to].otherSaysAway = away;
    }
    players.forEach((player, index) => {
      const { drive } = player;
      player.inIt = inGarage(drive.stateAt(1), player.inIt);
      drive.setAway(player.inIt);
      const heard = drive.remotes.ids().length > 0;
      if (heard) drive.remotes.setAway("other", player.otherSaysAway || inGarage(drive.remotes.stateAt("other", 1)));
      drive.step(inputs[index]);
      player.inIt = inGarage(drive.stateAt(1), player.inIt);
      drive.setAway(player.inIt);

      const own = drive.stateAt(1);
      player.sawOther = false;
      if (heard) {
        const other = drive.remotes.stateAt("other", 1);
        const away = player.otherSaysAway || inGarage(other);
        player.sawOther = !away && carsSeen({ car: own, back: drive.comingBack }, player.inIt)(other, drive.remotes.comingBack("other"));
        if (watched && player.sawOther) {
          if (player.inIt) found.sawInGarage++;
          if (carsOverlap(own, other) || player.stood.some((car) => carsOverlap(car, other))) found.fused++;
        }
      }
      if (watched) found.shoved = Math.max(found.shoved, Math.hypot(own.velocity[0] - player.was[0], own.velocity[2] - player.was[2]));
      player.was = own.velocity;
      if (step % SEND_EVERY_STEPS === 0) coming.push({ at: step + LATE_STEPS, to: 1 - index, state: structuredClone(own), away: player.inIt });
    });
    step++;
  };
  // Nothing is judged till each has settled on its wheels and heard the other.
  for (let count = 0; count < HEARD_STEPS; count++) tick([HELD, HELD], false);
  for (const doing of doings) {
    const done = doing.map((run) => run === null);
    for (let count = 0; !done.every(Boolean); count++) {
      if (count > MOST_STEPS) {
        found.reached = false;
        break;
      }
      const inputs = doing.map((run, index): DriveInput => {
        if (!run || done[index] || count < (run.after ?? 0)) return HELD;
        const state = players[index].drive.stateAt(1);
        if (run.until(spotOf(plot, state).at[2])) {
          done[index] = true;
          return HELD;
        }
        const push = speedOf(state) < SLOW_MS ? 1 : 0;
        return { throttle: run.way === "forwards" ? push : 0, brake: run.way === "backwards" ? push : 0, steer: 0, handbrake: false };
      });
      tick(inputs, true);
    }
    for (let count = 0; count < HEARD_STEPS; count++) tick([HELD, HELD], true);
  }
  const ends = players.map(({ drive, sawOther }) => ({ at: spotOf(plot, drive.stateAt(1)).at, sawOther }));
  for (const { drive } of players) drive.dispose();
  return { ...found, ends };
}

const NONE = [[], []] as const;
const well = ({ fused, shoved, sawInGarage, reached }: ReturnType<typeof play>) => {
  expect(reached, "each got where it was going").toBe(true);
  expect(fused, "steps that drew two cars inside one another").toBe(0);
  expect(sawInGarage, "steps a player in a garage saw another's car").toBe(0);
  expect(shoved, "the most a car's speed changed in a step").toBeLessThan(SHOVE_MS);
};

describe("two players at one garage", () => {
  it("share a bay, and come out of it one on the other", () => {
    const played = play([{ x: FIRST, z: BAY_Z, yaw: NOSE_IN }, { x: FIRST, z: OUT_Z, yaw: NOSE_IN }], NONE, [
      [null, { way: "forwards", until: (z) => z < BAY_Z }],
      [{ way: "backwards", until: (z) => z > OUT_Z }, null],
      [null, { way: "backwards", until: (z) => z > 3.6 }],
    ]);
    well(played);
    // Back on one spot of the road, neither is drawn in the other.
    expect(played.ends.map(({ sawOther }) => sawOther)).toEqual([false, false]);
  });

  it("go in and out by one doorway at once", () => {
    well(play([{ x: FIRST, z: BAY_Z, yaw: NOSE_OUT }, { x: FIRST, z: 5.2, yaw: NOSE_IN }], NONE, [
      [{ way: "forwards", until: (z) => z > OUT_Z, after: 80 }, { way: "forwards", until: (z) => z < BAY_Z }],
    ]));
  });

  it("come out through one waiting at the door, who isn't moved", () => {
    const played = play([{ x: FIRST, z: BAY_Z, yaw: NOSE_OUT }, { x: FIRST, z: 2.8, yaw: NOSE_IN }], NONE, [[{ way: "forwards", until: (z) => z > OUT_Z }, null]]);
    well(played);
    expect(Math.abs(played.ends[1].at[2] - 2.8)).toBeLessThan(0.05);
  });

  it("back in past the other backing out", () => {
    well(play([{ x: FIRST, z: BAY_Z, yaw: NOSE_IN }, { x: FIRST, z: 4.8, yaw: NOSE_OUT }], NONE, [
      [{ way: "backwards", until: (z) => z > OUT_Z, after: 60 }, { way: "backwards", until: (z) => z < BAY_Z }],
    ]));
  });

  it.each([
    ["forwards", NOSE_IN],
    ["backwards", NOSE_OUT],
  ] as const)("go %s into the bay that's free on their page and stood in on the other's", (way, yaw) => {
    const played = play([{ x: 3, z: 5, yaw: NOSE_IN }, { x: SECOND, z: OUT_Z, yaw }], [[1, 2, 3], [2, 3]], [[null, { way, until: (z) => z < BAY_Z }]]);
    well(played);
    expect(played.ends.map(({ sawOther }) => sawOther)).toEqual([false, false]);
  });

  it("see each other outside, apart", () => {
    const played = play([{ x: 3, z: 5, yaw: NOSE_IN }, { x: SECOND, z: OUT_Z, yaw: NOSE_IN }], NONE, [[null, null]]);
    expect(played.ends.map(({ sawOther }) => sawOther)).toEqual([true, true]);
  });
});
