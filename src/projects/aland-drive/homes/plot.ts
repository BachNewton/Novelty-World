import type { V3 } from "../art/dealers/shell";
import type { Built, BuiltBox } from "../sim/built";
import type { Vector3 } from "../sim/car-state";
import type { PlanRect } from "../walk-in/place";
import type { LandAt } from "../walk-in/walk";
import { layEarthworks, type Earthworks } from "./earthworks";
import type { HomeDefinition } from "./home";
import { joinsOf, type Top } from "./joins";
import { inHomeSite, onHomeSite, type HomeSite } from "./sites";

/*
 * A home laid on its plot of the real land, with nothing of it built into the tiles: how high it stands, its
 * earthworks out to the road, and what the car meets, all worked out from the land as it's loaded. The height is the
 * least that leaves no land up through a floor: every footprint's highest ground, read on the land's own triangles.
 * What's drawn, what's driven on and what's walked are read from this one laying.
 */

/** The land stands at least this far under a floor, for what a sample between two points can miss. */
const UNDER_FLOOR_M = 0.1;
/** The land is read this finely under a footprint: the ground's own triangles are 4 m. */
const FOOTING_STEP_M = 0.5;
/**
 * A car's body stops this far short of what stands up: the simulation's box is held to within this of the drawn body
 * (`art/cars/cars.test.ts`), so however it's jammed against a wall no drawn bumper is in it.
 */
const BODY_SKIN_M = 0.12;
/** And that skin is at least this tall, since the highest car's box clears 0.7 m and lifts as it's pushed. */
const BODY_SKIN_TALL_M = 1;
/** A slab across a join is this thick. */
const JOIN_THICK_M = 0.1;
/** The drive is laid in points this far apart. */
const DRIVE_STEP_M = 1;
/** The drive lies this far over the land where it would cut into it. */
const OVER_LAND_M = 0.07;
/** The steepest a drive is graded where the land lifts it. */
const DRIVE_SLOPE = 0.12;
/** Over the last of it the drive meets the road, whose own surface lies on the land. */
const MEETS_ROAD_M = 2.5;
/** It runs in under the road's edge this far, so the two cross with no step. */
const UNDER_ROAD_M = 0.6;
/** A road this near the drive's end is the one it joins. */
const ROAD_NEAR_M = 8;

/** The land as the plot reads it, in the scene's metres. */
export interface Land {
  height(x: number, z: number): number;
  isWater(x: number, z: number): boolean;
  /** The nearest road's surface, or null with none loaded. */
  road(x: number, z: number): { y: number; distance: number } | null;
}

export interface LaidPlot {
  site: HomeSite;
  home: HomeDefinition;
  /** The home's origin in the scene and its turn: its own metres to the scene's. */
  at: Vector3;
  yaw: number;
  works: Earthworks;
  /** The drive's middle as laid, from the road to the forecourt. */
  wayHome: readonly V3[];
  built: Built;
  /** The land, walked: the earthworks or the ground, whichever is on top, and none where it's the sea. */
  land: LandAt;
  toScene(at: V3): Vector3;
  toPlot(at: Vector3): Vector3;
}

function highestUnder([x0, z0, x1, z1]: PlanRect, groundAt: (x: number, z: number) => number): number {
  let highest = -Infinity;
  const [columns, rows] = [Math.ceil((x1 - x0) / FOOTING_STEP_M), Math.ceil((z1 - z0) / FOOTING_STEP_M)];
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) highest = Math.max(highest, groundAt(Math.min(x1, x0 + column * FOOTING_STEP_M), Math.min(z1, z0 + row * FOOTING_STEP_M)));
  }
  return highest;
}

/** The drive's middle line from the forecourt to the road, graded, lifted clear of the land between them. */
function driveLine({ drive }: HomeDefinition, road: V3, landAt: (x: number, z: number) => number): V3[] {
  const [x0, y0, z0] = drive.at;
  const long = Math.hypot(road[0] - x0, road[2] - z0);
  const [outX, outZ] = [Math.sin(drive.yaw), Math.cos(drive.yaw)];
  const [toX, toZ] = [(road[0] - x0) / long, (road[2] - z0) / long];
  const bend = [
    [x0, z0],
    [x0 + outX * long * 0.4, z0 + outZ * long * 0.4],
    [road[0] - toX * long * 0.3, road[2] - toZ * long * 0.3],
    [road[0], road[2]],
  ] as const;
  const count = Math.max(2, Math.ceil(long / DRIVE_STEP_M));
  const line = Array.from({ length: count + 1 }, (_, index): [number, number, number] => {
    const t = index / count;
    const s = 1 - t;
    const on = (axis: 0 | 1) => s * s * s * bend[0][axis] + 3 * s * s * t * bend[1][axis] + 3 * s * t * t * bend[2][axis] + t * t * t * bend[3][axis];
    return [on(0), y0 + t * (road[1] - y0), on(1)];
  });
  for (let index = 1; index < count; index++) {
    if ((1 - index / count) * long < MEETS_ROAD_M) continue;
    const [x, y, z] = line[index];
    let highest = y;
    for (let side = -drive.halfWideM; side <= drive.halfWideM; side += FOOTING_STEP_M) {
      const [ax, az] = [line[index + 1][0] - line[index - 1][0], line[index + 1][2] - line[index - 1][2]];
      const across = side / Math.hypot(ax, az);
      highest = Math.max(highest, landAt(x - az * across, z + ax * across) + OVER_LAND_M);
    }
    line[index][1] = highest;
  }
  // No step up to what was lifted: graded down from it both ways, the two ends where they are.
  for (const order of [1, -1]) {
    for (let step = 1; step < count; step++) {
      const index = order > 0 ? step : count - step;
      const before = line[index - order];
      const run = Math.hypot(line[index][0] - before[0], line[index][2] - before[2]);
      line[index][1] = Math.max(line[index][1], before[1] - DRIVE_SLOPE * run);
    }
  }
  line.push([road[0] + toX * UNDER_ROAD_M, road[1] - OVER_LAND_M - UNDER_ROAD_M * DRIVE_SLOPE, road[2] + toZ * UNDER_ROAD_M]);
  return line;
}

export function layPlot(site: HomeSite, home: HomeDefinition, origin: { east: number; north: number }, land: Land): LaidPlot {
  const { yaw } = site;
  const scenePlace = (x: number, z: number): [number, number] => {
    const [east, north] = onHomeSite(site, x, z);
    return [east - origin.east, origin.north - north];
  };
  const groundAt = (x: number, z: number) => land.height(...scenePlace(x, z));
  const base = Math.max(...home.footprints.map(({ rect, y }) => highestUnder(rect, groundAt) - y)) + UNDER_FLOOR_M;
  const landLocal = (x: number, z: number) => groundAt(x, z) - base;

  const [roadX, roadZ] = inHomeSite(site, ...site.road);
  const roadInScene = scenePlace(roadX, roadZ);
  const road = land.road(...roadInScene);
  const roadY = (road && road.distance < ROAD_NEAR_M ? road.y : land.height(...roadInScene)) - base;
  const line = driveLine(home, [roadX, roadY, roadZ], landLocal);
  // The earthworks stop at the building's own floors; a deck stands over them.
  const under = home.footprints.filter((footprint) => footprint.y >= 0 && !home.pads.some(({ rect }) => rect.every((value, index) => value === footprint.rect[index]))).map(({ rect }) => rect);
  const works = layEarthworks(home.pads, [{ line, halfWideM: home.drive.halfWideM }], under, landLocal);

  const at: Vector3 = [site.east - origin.east, base, origin.north - site.north];
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  const toScene = ([x, y, z]: V3): Vector3 => [at[0] + x * cos + z * sin, at[1] + y, at[2] + z * cos - x * sin];
  const boxes = home.boxes.flatMap(({ low, high, surface, floor }): BuiltBox[] => {
    const centre = toScene([(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2]);
    const half: Vector3 = [(high[0] - low[0]) / 2, (high[1] - low[1]) / 2, (high[2] - low[2]) / 2];
    const drawn: BuiltBox = { centre, half, yaw, surface };
    if (floor) return [drawn];
    // As drawn for a wheel, and a skin out for the body alone.
    const tall = Math.max(half[1], BODY_SKIN_TALL_M / 2);
    return [drawn, { centre: [centre[0], centre[1] + tall - half[1], centre[2]], half: [half[0] + BODY_SKIN_M, tall, half[2] + BODY_SKIN_M], yaw, surface, bodyOnly: true }];
  });

  const noCars = home.noCars.map(
    ({ low, high }): BuiltBox => ({
      centre: toScene([(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2]),
      half: [(high[0] - low[0]) / 2 + BODY_SKIN_M, (high[1] - low[1]) / 2, (high[2] - low[2]) / 2 + BODY_SKIN_M],
      yaw,
      surface: "asphalt",
      bodyOnly: true,
    }),
  );
  const tops = [
    ...home.boxes.filter(({ floor }) => floor).map(({ low, high, surface }): Top => ({ rect: [low[0], low[2], high[0], high[2]], y: high[1], surface })),
    ...home.pads.map(({ rect, y }): Top => ({ rect, y, surface: "gravel" })),
  ];
  const joins = joinsOf(tops).map(
    ({ rect: [x0, z0, x1, z1], y, surface }): BuiltBox => ({ centre: toScene([(x0 + x1) / 2, y - JOIN_THICK_M / 2, (z0 + z1) / 2]), half: [(x1 - x0) / 2, JOIN_THICK_M / 2, (z1 - z0) / 2], yaw, surface }),
  );

  return {
    site,
    home,
    at,
    yaw,
    works,
    // Without its last point, which is tucked in under the road.
    wayHome: line.slice(0, -1).reverse(),
    built: { boxes: [...boxes, ...joins, ...noCars], meshes: [{ at, yaw, positions: works.positions, indices: works.indices, surface: "gravel" }] },
    land(x, z) {
      const made = works.heightAt(x, z);
      const ground = landLocal(x, z);
      if (made !== null && made >= ground) return made;
      return land.isWater(...scenePlace(x, z)) ? null : ground;
    },
    toScene,
    toPlot([x, y, z]) {
      const [dx, dz] = [x - at[0], z - at[2]];
      return [dx * cos - dz * sin, y - at[1], dx * sin + dz * cos];
    },
  };
}
