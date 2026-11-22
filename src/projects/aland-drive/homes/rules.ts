import { carBox, carSpec } from "../dealership/rules";
import type { PlanBox } from "../dealership/plan";
import { CAR_IDS } from "../sim/cars";
import { MOST_LAMPS, MOST_LAMPS_A_PLACE, MOST_ROOMS, MOST_SPACES, MOST_WINDOWS, MOST_WINDOWS_A_PLACE, type PlanPoint, type Spot } from "../walk-in/place";
import { floorUnder, reachable, type LandAt } from "../walk-in/walk";
import { boxesOverlap, carClear, footprintOf, isParked } from "./garage";
import { layEarthworks } from "./earthworks";
import type { HomeDefinition } from "./home";

/*
 * The rules every design keeps (`homes/CLAUDE.md`), as a list of what breaks them: its limits, its plot, every car
 * on the list in every bay and out through its door, and every view walked to from the garage.
 */

const WALK_CELL_M = 0.2;
/** A view is reached this near. */
const AT_VIEW_M = 0.4;
/** A car is swept out of its bay in steps this long, this far past its door. */
const SWEEP_STEP_M = 0.15;
const SWEEP_PAST_M = 6;
const SAME_M = 1e-4;

const insideRects = (rects: readonly (readonly [number, number, number, number])[], [x, z]: PlanPoint) => rects.some(([x0, z0, x1, z1]) => x >= x0 - SAME_M && x <= x1 + SAME_M && z >= z0 - SAME_M && z <= z1 + SAME_M);

/** The land a design is tried on: under all its floors, falling away gently to the sea. */
const trialGround = (x: number, z: number) => -0.5 + Math.min(0, z) * 0.035;

/** The trial land with a design's forecourt laid on it, as it's walked. */
export function trialLand({ pads, footprints }: HomeDefinition): LandAt {
  const under = footprints.filter(({ y, rect }) => y >= 0 && !pads.some((pad) => pad.rect.every((value, index) => value === rect[index]))).map(({ rect }) => rect);
  const works = layEarthworks(pads, [], under, trialGround);
  return (x, z) => Math.max(works.heightAt(x, z) ?? -Infinity, trialGround(x, z));
}

function overLimits({ rooms }: HomeDefinition): string[] {
  const broken: string[] = [];
  const most = (what: string, count: number, limit: number) => {
    if (count > limit) broken.push(`${count} ${what}, more than ${limit}`);
  };
  most("rooms", rooms.length, MOST_ROOMS);
  most("boxes of rooms", rooms.reduce((sum, room) => sum + room.spaces.length, 0), MOST_SPACES);
  for (const { id, light, windows, openings = [] } of rooms) {
    most(`lamps in the ${id}`, light.lamps.length, MOST_LAMPS);
    most(`windows in the ${id}`, windows.length + openings.length, MOST_WINDOWS);
  }
  most("lamps", rooms.reduce((sum, room) => sum + room.light.lamps.length, 0), MOST_LAMPS_A_PLACE);
  most("windows", rooms.reduce((sum, room) => sum + room.windows.length + (room.openings?.length ?? 0), 0), MOST_WINDOWS_A_PLACE);
  for (const { id, windows } of rooms) {
    windows.forEach(({ corners: [a, b, c, d] }, index) => {
      if ([0, 1, 2].some((axis) => Math.abs(a[axis] + c[axis] - b[axis] - d[axis]) > SAME_M)) broken.push(`window ${index} of the ${id} isn't a parallelogram`);
    });
  }
  return broken;
}

function offPlot({ plot, boxes, place, footprints }: HomeDefinition): string[] {
  const broken: string[] = [];
  for (const { low, high } of boxes) {
    if (high[1] < 0 && low[1] < -1) continue;
    for (const corner of [[low[0], low[2]], [high[0], high[2]], [low[0], high[2]], [high[0], low[2]]] as const) {
      if (!insideRects(plot, corner)) broken.push(`a box at ${corner.join()} is off the cleared plot`);
    }
  }
  for (const point of place.within) if (!insideRects(plot, point)) broken.push(`the walk's edge at ${point.join()} is off the cleared plot`);
  for (const { rect: [x0, z0, x1, z1] } of footprints) if (!insideRects(plot, [x0, z0]) || !insideRects(plot, [x1, z1])) broken.push(`a footprint at ${x0},${z0} is off the cleared plot`);
  return broken;
}

function badBays(home: HomeDefinition): string[] {
  const { bays, doors, standby, place } = home;
  const broken: string[] = [];
  const boxes = bays.map((bay) => CAR_IDS.map((id) => ({ id, box: carBox(carSpec(id), bay) })));
  bays.forEach((bay, index) => {
    for (const id of CAR_IDS) {
      if (!isParked(home, id, bay)) broken.push(`${id} doesn't stand whole in bay ${index}`);
      if (!carClear(home, id, bay, [])) broken.push(`${id} stands in something in bay ${index}`);
    }
    for (let other = index + 1; other < bays.length; other++) {
      for (const a of boxes[index]) {
        for (const b of boxes[other]) if (boxesOverlap(a.box, b.box, 0.1)) broken.push(`${a.id} in bay ${index} and ${b.id} in bay ${other} stand in each other`);
      }
    }
    // Out along its nose and through its door: the door is open by then.
    const [noseX, noseZ] = [-Math.sin(bay.yaw), -Math.cos(bay.yaw)];
    const door = doors.find(({ at, yaw, wideM }) => Math.cos(yaw) * noseZ + Math.sin(yaw) * noseX > 0.9 && Math.abs((at[0] - bay.at[0]) * noseZ - (at[2] - bay.at[2]) * noseX) < wideM / 2);
    if (!door) {
      broken.push(`bay ${index} doesn't face a door`);
      return;
    }
    const toDoor = Math.hypot(door.at[0] - bay.at[0], door.at[2] - bay.at[2]);
    for (const id of CAR_IDS) {
      for (let along = 0; along <= toDoor + SWEEP_PAST_M; along += SWEEP_STEP_M) {
        const spot: Spot = { at: [bay.at[0] + noseX * along, bay.at[1], bay.at[2] + noseZ * along], yaw: bay.yaw };
        if (carClear(home, id, spot, [], 0.05)) continue;
        broken.push(`${id} meets something ${along.toFixed(1)} m out of bay ${index}`);
        break;
      }
    }
    if (floorUnder(place, bay.at[0], bay.at[1], bay.at[2]) === null) broken.push(`bay ${index} has no floor`);
  });
  for (const id of CAR_IDS) if (!carClear(home, id, standby, [])) broken.push(`${id} stands in something on standby`);
  return broken;
}

function unreached(home: HomeDefinition, land: LandAt): string[] {
  const widest = CAR_IDS.reduce((most, id) => (carSpec(id).shadowHalf[0] > carSpec(most).shadowHalf[0] ? id : most));
  const cars: PlanBox[] = home.bays.map((bay) => footprintOf(widest, bay));
  const [first] = home.views;
  const solids = [...home.place.solids, ...cars];
  const { all } = reachable(home.place, solids, { x: first.at[0], y: first.at[1], z: first.at[2] }, land, WALK_CELL_M);
  return home.views.flatMap(({ name, at }) => (all.some(({ x, y, z }) => Math.abs(y - at[1]) < AT_VIEW_M && Math.hypot(x - at[0], z - at[2]) < AT_VIEW_M) ? [] : [`the ${name} can't be walked to from the ${first.name}`]));
}

/** What's wrong with a design: an empty list for one that keeps the rules. */
export function brokenHomeRules(home: HomeDefinition, land: LandAt = trialLand(home)): string[] {
  const broken = [...overLimits(home), ...offPlot(home), ...badBays(home), ...unreached(home, land)];
  if (home.doors.some(({ room }) => !home.rooms.some(({ id }) => id === room))) broken.push("a door opens on no room");
  return [...new Set(broken)];
}
