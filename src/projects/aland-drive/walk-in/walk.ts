import type { Floor, Place, Slope, Solid } from "./place";
import { insideOutline, outlineClearance, settle, solidDistance, type PlanBox } from "./plan";

/*
 * Walking a place (`place.ts`): a body is a circle on the plan and the height of the floor under its middle. It is
 * only ever moved to somewhere it can be: inside the place, on a floor within a step of the one it left, and clear
 * of every solid that stands between its shins and its head. So from wherever it is it can always go back the way it
 * came, and a place can't be got stuck in or fallen off.
 */

/** The walking body: a circle this wide on the plan. */
export const BODY_RADIUS_M = 0.3;
/** The most a step climbs or drops. */
export const STEP_M = 0.3;
/** The body's head: what stands wholly above it is walked under. */
export const HEAD_M = 1.75;
/** A move is taken in steps no longer than this, so a quick one can't pass through a thin wall. */
const STRIDE_M = 0.1;
/** What's further than this past a move can't be in it. */
const NEARBY_M = 1.2;
/** How near its radius a body may come and count as clear, for what rounding leaves. */
const CLEAR_SLACK_M = 1e-4;

/** Where a body stands. */
export interface Footing {
  x: number;
  y: number;
  z: number;
}

/** The land's height at a point of a place's plan, in its metres; null where there's none to stand on: the sea. */
export type LandAt = (x: number, z: number) => number | null;

const NO_LAND: LandAt = () => null;

export function slopeHeight({ from, to }: Slope, x: number, z: number): number {
  const [dx, dz] = [to[0] - from[0], to[2] - from[2]];
  const share = Math.min(1, Math.max(0, ((x - from[0]) * dx + (z - from[2]) * dz) / (dx * dx + dz * dz)));
  return from[1] + share * (to[1] - from[1]);
}

function heightOf({ height }: Floor, x: number, z: number, land: LandAt): number | null {
  if (height === "ground") return land(x, z);
  return typeof height === "number" ? height : slopeHeight(height, x, z);
}

/** The floor a body at height `y` would stand on at a point: the highest within a step of it, or null for none. */
export function floorUnder(place: Pick<Place, "floors">, x: number, y: number, z: number, land: LandAt = NO_LAND): number | null {
  let highest: number | null = null;
  for (const floor of place.floors) {
    if (!insideOutline(floor.outline, x, z)) continue;
    const height = heightOf(floor, x, z, land);
    if (height !== null && Math.abs(height - y) <= STEP_M && (highest === null || height > highest)) highest = height;
  }
  return highest;
}

/** What is in the way of a body standing at height `y`. */
/** Walking straight at a point that ends this near it got there. */
const STRAIGHT_M = 1e-3;

export function inTheWay<T extends Solid | PlanBox>(solids: readonly T[], y: number): T[] {
  return solids.filter((solid) => {
    const { bottom = -Infinity, top = Infinity } = solid as { bottom?: number; top?: number };
    return bottom < y + HEAD_M && top > y + STEP_M;
  });
}

/** How far a point is from the nearest edge or thing in a body's way there, negative outside or inside one. */
export function clearanceAt(place: Pick<Place, "within">, solids: readonly (Solid | PlanBox)[], x: number, y: number, z: number): number {
  return Math.min(outlineClearance(place.within, x, z), ...inTheWay(solids, y).map((solid) => solidDistance(solid, x, z)));
}

export function canStand(place: Place, solids: readonly (Solid | PlanBox)[], at: Footing, land: LandAt = NO_LAND): boolean {
  return floorUnder(place, at.x, at.y, at.z, land) !== null && clearanceAt(place, solids, at.x, at.y, at.z) >= BODY_RADIUS_M - CLEAR_SLACK_M;
}

/** The nearest a body can stand to a point wished for, a step from where it is, or null where it can't. */
function reach(place: Place, solids: readonly (Solid | PlanBox)[], from: Footing, x: number, z: number, land: LandAt, shovedIn = false): Footing | null {
  const [sx, sz] = settle(place.within, inTheWay(solids, from.y), x, z, BODY_RADIUS_M);
  const y = floorUnder(place, sx, from.y, sz, land);
  if (y === null) return null;
  return shovedIn || clearanceAt(place, solids, sx, y, sz) >= BODY_RADIUS_M - CLEAR_SLACK_M ? { x: sx, y, z: sz } : null;
}

/**
 * Where a body gets to wanting to move by `dx`, `dz`: along what it meets, never through it, up or down no more than
 * a step at a time. With no move, where it's pushed to by what has moved against it (a turntable's car).
 */
export function walk(place: Place, solids: readonly (Solid | PlanBox)[], from: Footing, dx: number, dz: number, land: LandAt = NO_LAND): Footing {
  const strides = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STRIDE_M));
  const [stepX, stepZ] = [dx / strides, dz / strides];
  const reachM = Math.hypot(dx, dz) + BODY_RADIUS_M + NEARBY_M;
  const nearby = solids.filter((solid) => solidDistance(solid, from.x, from.z) < reachM);
  let at = from;
  for (let stride = 0; stride < strides; stride++) {
    const [x, z] = [at.x + stepX, at.z + stepZ];
    let next = reach(place, nearby, at, x, z, land) ?? reach(place, nearby, at, x, at.z, land) ?? reach(place, nearby, at, at.x, z, land);
    // Only something moved against a body leaves it in one: then it's let out as far as it's pushed.
    if (next === null && clearanceAt(place, nearby, at.x, at.y, at.z) < BODY_RADIUS_M - CLEAR_SLACK_M) next = reach(place, nearby, at, x, z, land, true);
    if (next === null) break;
    at = next;
  }
  return at;
}

/**
 * Everywhere a body can get to from a place, on a grid that fine: each way on is a step the body could take and, a
 * step being the same both ways, could take back. `until` ends it early at the first place it's looking for.
 */
/**
 * A way of small steps as the straight legs of it that can be walked: each as far along it as walking straight at it
 * still gets there.
 */
export function straightened(place: Place, solids: readonly (Solid | PlanBox)[], way: readonly Footing[], land: LandAt): Footing[] {
  const legs = way.slice(0, 1);
  let from = 0;
  while (from < way.length - 1) {
    let to = from + 1;
    for (let next = to + 1; next < way.length; next++) {
      const end = walk(place, solids, way[from], way[next].x - way[from].x, way[next].z - way[from].z, land);
      if (Math.hypot(end.x - way[next].x, end.z - way[next].z) > STRAIGHT_M || Math.abs(end.y - way[next].y) > STEP_M) break;
      to = next;
    }
    legs.push(way[to]);
    from = to;
  }
  return legs;
}

export function reachable(place: Place, solids: readonly (Solid | PlanBox)[], from: Footing, land: LandAt, cellM: number, until?: (at: Footing) => boolean): { found: Footing | null; all: Footing[]; way: () => Footing[] } {
  const key = (column: number, row: number, y: number) => `${column},${row},${Math.round(y / STEP_M)}`;
  const all: Footing[] = [from];
  const cells: [column: number, row: number][] = [[0, 0]];
  const seen = new Set([key(0, 0, from.y)]);
  const cameFrom = [0];
  const wayTo = (last: number) => {
    const way = [all[last]];
    for (let step = last; step !== 0; step = cameFrom[step]) way.push(all[cameFrom[step]]);
    return way.reverse();
  };
  for (let head = 0; head < all.length; head++) {
    const here = all[head];
    if (until?.(here)) return { found: here, all, way: () => wayTo(head) };
    const [column, row] = cells[head];
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const [x, z] = [from.x + (column + dc) * cellM, from.z + (row + dr) * cellM];
      const y = floorUnder(place, x, here.y, z, land);
      if (y === null) continue;
      const cell = key(column + dc, row + dr, y);
      if (seen.has(cell) || clearanceAt(place, solids, x, y, z) < BODY_RADIUS_M - CLEAR_SLACK_M) continue;
      seen.add(cell);
      all.push({ x, y, z });
      cells.push([column + dc, row + dr]);
      cameFrom.push(head);
    }
  }
  return { found: null, all, way: () => [] };
}
