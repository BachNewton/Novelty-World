import { groundY } from "../art/cars/build";
import { boxCorners, type PlanBox } from "../walk-in/plan";
import { carBox, carSpec } from "../dealership/rules";
import { CAR_IDS, type CarId } from "../sim/cars";
import { headingOf, LAMPS_OFF, type CarState } from "../sim/car-state";
import type { PlanRect, Solid, Spot } from "../walk-in/place";
import { BODY_RADIUS_M, floorUnder, reachable, canStand, type Footing } from "../walk-in/walk";
import type { HomeDefinition } from "./home";
import type { LaidPlot } from "./plot";

/*
 * A garage's cars, as a plan: which stand there, where one may stand, and where a player getting out of one steps
 * to. A standing car is a car's whole state, so one driven in stands exactly as it was driven in and is driven out
 * from there. A car is never put where another stood without being fitted: a longer car in a shorter one's place,
 * nose to the wall, was through it.
 */

/** A car's footprint stands clear of everything by this, where it's put rather than driven. */
const PUT_CLEAR_M = 0.06;
/** What a car's body meets: what stands above its sills and below its roof. */
const CAR_LOW_M = 0.15;
const CAR_HIGH_M = 1.9;
/** A car put near where it was wished is looked for this far round it, this finely. */
const FIT_REACH_M = 2;
const FIT_STEP_M = 0.1;
/** Stepping out is looked for this far round the car, on a grid that fine. */
const STEP_OUT_REACH_M = 4;
const STEP_OUT_CELL_M = 0.2;
const STEP_OUT_WALK_CELL_M = 0.25;
/** A body has left the garage this far out of it. */
const OUT_OF_GARAGE_M = 0.4;

/** A car standing in a garage. */
export interface StandingCar {
  id: CarId;
  paint: number;
  state: CarState;
}

export type Footprint = PlanBox & { bottom: number; top: number };

/** A car's footprint where it stands, as what's in a body's and another car's way. */
export function footprintOf(id: CarId, spot: Spot): Footprint {
  return { ...carBox(carSpec(id), spot), bottom: spot.at[1], top: spot.at[1] + CAR_HIGH_M };
}

/** Where a car's state has it in a plot: the floor under its middle, and its nose's way. */
export function spotOf(plot: LaidPlot, { car, position, rotation }: Pick<CarState, "car" | "position" | "rotation">): Spot {
  const [x, y, z] = plot.toPlot(position);
  return { at: [x, y + groundY(carSpec(car)), z], yaw: headingOf(rotation) - plot.yaw };
}

/** A car at rest on a spot. */
export function carOnSpot(plot: LaidPlot, id: CarId, paint: number, spot: Spot): StandingCar {
  const spec = carSpec(id);
  const [x, y, z] = plot.toScene(spot.at);
  const half = (plot.yaw + spot.yaw) / 2;
  const sag = spec.ride.sagM;
  return {
    id,
    paint,
    state: { position: [x, y - groundY(spec), z], rotation: [0, Math.sin(half), 0, Math.cos(half)], velocity: [0, 0, 0], spin: [0, 0, 0], car: id, steer: 0, suspension: [sag, sag, sag, sag], roll: [0, 0, 0, 0], lamps: LAMPS_OFF, paint },
  };
}

/** The player's car as it's driven in, standing: to the bit where it was, its engine and lamps off. */
export function carLeft(state: CarState, paint: number): StandingCar {
  return { id: state.car, paint, state: { ...state, velocity: [0, 0, 0], spin: [0, 0, 0], lamps: LAMPS_OFF, paint } };
}

/** Which cars a garage starts with, beside the player's: one fewer than its bays, spread down the car list. */
export function firstCars(bays: number, yours: CarId): CarId[] {
  const list = CAR_IDS.filter((id) => id !== yours);
  const count = Math.min(list.length, bays - 1);
  return Array.from({ length: count }, (_, index) => list[Math.floor(((index + 0.5) * list.length) / count)]);
}

/** Whether two boxes on the plan come within `gap`: none of either's sides has the whole of the other past it. */
export function boxesOverlap(a: PlanBox, b: PlanBox, gap = 0): boolean {
  const [from, to] = [boxCorners(a), boxCorners(b)];
  for (const { yaw } of [a, b]) {
    for (const [ax, az] of [[Math.cos(yaw), -Math.sin(yaw)], [Math.sin(yaw), Math.cos(yaw)]] as const) {
      const spanA = from.map(([x, z]) => x * ax + z * az);
      const spanB = to.map(([x, z]) => x * ax + z * az);
      if (Math.max(...spanA) + gap <= Math.min(...spanB) || Math.max(...spanB) + gap <= Math.min(...spanA)) return false;
    }
  }
  return true;
}

const solidShape = (solid: Solid): PlanBox => (solid.kind === "box" ? { centre: solid.centre, half: solid.half, yaw: solid.yaw ?? 0 } : { centre: solid.centre, half: [solid.radiusM, solid.radiusM], yaw: 0 });

/** Whether a car may be put on a spot: clear of the building, its furniture and the cars standing. */
export function carClear({ place }: Pick<HomeDefinition, "place">, id: CarId, spot: Spot, others: readonly Footprint[], gap = PUT_CLEAR_M): boolean {
  const box = footprintOf(id, spot);
  const [low, high] = [spot.at[1] + CAR_LOW_M, spot.at[1] + CAR_HIGH_M];
  for (const solid of place.solids) {
    const { bottom = -Infinity, top = Infinity } = solid;
    if (bottom < high && top > low && boxesOverlap(box, solidShape(solid), gap)) return false;
  }
  return !others.some((other) => boxesOverlap(box, other, gap));
}

const inRect = ([x0, z0, x1, z1]: PlanRect, x: number, z: number, margin = 0) => x >= x0 - margin && x <= x1 + margin && z >= z0 - margin && z <= z1 + margin;

/** Whether a car stands wholly where a player may get out of it. */
export function isParked({ parking, place }: Pick<HomeDefinition, "parking" | "place">, id: CarId, spot: Spot): boolean {
  const [x, y, z] = spot.at;
  if (floorUnder(place, x, y, z) === null) return false;
  return boxCorners(carBox(carSpec(id), spot)).every(([cx, cz]) => parking.some((rect) => inRect(rect, cx, cz)));
}

/** Offsets round a spot, nearest first. */
const ROUND = (() => {
  const steps = Math.round(FIT_REACH_M / FIT_STEP_M);
  const offsets: [number, number][] = [];
  for (let row = -steps; row <= steps; row++) for (let column = -steps; column <= steps; column++) offsets.push([column * FIT_STEP_M, row * FIT_STEP_M]);
  return offsets.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]);
})();

/** Where a car goes that's put where another is wished: there if it fits, else moved no more than it must, else a free bay, else outside on standby. */
export function fitCar(home: HomeDefinition, id: CarId, wished: Spot, others: readonly Footprint[]): Spot {
  const [x, y, z] = wished.at;
  // Outside, it stays outside; in the garage, in it.
  const wasParked = home.parking.some((rect) => inRect(rect, x, z));
  for (const [dx, dz] of ROUND) {
    const spot: Spot = { at: [x + dx, y, z + dz], yaw: wished.yaw };
    if ((!wasParked || isParked(home, id, spot)) && carClear(home, id, spot, others)) return spot;
  }
  return home.bays.find((bay) => carClear(home, id, bay, others)) ?? home.standby;
}

/**
 * Where a player getting out stands: as near the driver's door as a body can be and still walk out of the garage, or
 * null where nowhere is: they stay in the car, which can always be driven.
 */
export function stepOut(plot: LaidPlot, id: CarId, spot: Spot, cars: readonly Footprint[]): (Footing & { yaw: number }) | null {
  const { home, land } = plot;
  const solids = [...home.place.solids, ...cars];
  const spec = carSpec(id);
  const aside = spec.shadowHalf[0] + BODY_RADIUS_M + 0.15;
  const [cos, sin] = [Math.cos(spot.yaw), Math.sin(spot.yaw)];
  const [doorX, doorZ] = [spot.at[0] - aside * cos, spot.at[2] + aside * sin];
  const steps = Math.round(STEP_OUT_REACH_M / STEP_OUT_CELL_M);
  const tries: { x: number; z: number; away: number }[] = [];
  for (let row = -steps; row <= steps; row++) {
    for (let column = -steps; column <= steps; column++) {
      const [x, z] = [doorX + column * STEP_OUT_CELL_M, doorZ + row * STEP_OUT_CELL_M];
      tries.push({ x, z, away: column * column + row * row });
    }
  }
  tries.sort((a, b) => a.away - b.away);
  const closedIn: Footing[] = [];
  for (const { x, z } of tries) {
    const y = floorUnder(home.place, x, spot.at[1], z, land);
    if (y === null || !canStand(home.place, solids, { x, y, z }, land)) continue;
    // A spot beside one already found shut in is shut in with it.
    if (closedIn.some((at) => Math.abs(at.x - x) < STEP_OUT_WALK_CELL_M && Math.abs(at.z - z) < STEP_OUT_WALK_CELL_M)) continue;
    const { found, all } = reachable(home.place, solids, { x, y, z }, land, STEP_OUT_WALK_CELL_M, (at) => !home.parking.some((rect) => inRect(rect, at.x, at.z, OUT_OF_GARAGE_M)));
    if (found) return { x, y, z, yaw: Math.atan2(x - found.x, z - found.z) };
    closedIn.push(...all);
  }
  return null;
}
