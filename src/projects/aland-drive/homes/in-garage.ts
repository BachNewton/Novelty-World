import { carBox, carSpec } from "../dealership/rules";
import { headingOf, type CarState } from "../sim/car-state";
import type { PlanBox } from "../walk-in/plan";
import { boxesOverlap } from "./garage";
import { homeOf } from "./registry";
import { HOME_SITES, onHomeSite, type HomeSite } from "./sites";

/*
 * Who is in a garage. A player is home from the moment any of their car's drawn body is in one, and so away for
 * everyone (`render/game.ts`): every page has standing cars of its own, all of them whole inside their garage
 * (`homes/rules.ts`), so a car with none of itself in a garage is in none of them, whoever's they are. It's read from
 * the sites alone, not from a plot laid, so a page that hasn't the home's land yet says the same.
 */

/** A car that was in has left once it's this far out: at a doorway it doesn't come and go. */
const LEFT_M = 0.5;
/** Two cars this far apart up and down are never inside one another. */
const APART_UP_M = 2;
/** And this far apart along the ground. */
const APART_M = 9;

export type CarPose = Pick<CarState, "car" | "position" | "rotation">;

const boxOf = ({ car, position, rotation }: CarPose): PlanBox => carBox(carSpec(car), { at: position, yaw: headingOf(rotation) });

/** Whether two cars' drawn bodies are inside one another. */
export function carsOverlap(a: CarPose, b: CarPose): boolean {
  const [dx, dy, dz] = [a.position[0] - b.position[0], a.position[1] - b.position[1], a.position[2] - b.position[2]];
  if (Math.abs(dy) > APART_UP_M || dx * dx + dz * dz > APART_M * APART_M) return false;
  return boxesOverlap(boxOf(a), boxOf(b));
}

/**
 * Which cars are seen in a frame, asked of each in the turn it's drawn, after the player's own where it's drawn: none
 * with the cars away, and none coming back on to the road inside one already seen, or inside one seen coming back.
 */
export function carsSeen(own: { car: CarPose; back: boolean } | null, carsAway: boolean): (car: CarPose, back: boolean) => boolean {
  const drawn = own ? [own] : [];
  return (car, back) => {
    if (carsAway || drawn.some((each) => (back || each.back) && carsOverlap(car, each.car))) return false;
    drawn.push({ car, back });
    return true;
  };
}

/** Every home's garage in the scene, and whether a car is in one: `wasIn` for one that was, which has still to leave. */
export function createGarages(origin: { east: number; north: number }, sites: readonly HomeSite[] = HOME_SITES) {
  const garages = sites.flatMap((site) =>
    homeOf(site.design).parking.map(([x0, z0, x1, z1]): PlanBox => {
      const [east, north] = onHomeSite(site, (x0 + x1) / 2, (z0 + z1) / 2);
      return { centre: [east - origin.east, origin.north - north], half: [(x1 - x0) / 2, (z1 - z0) / 2], yaw: site.yaw };
    }),
  );
  return (car: CarPose, wasIn = false): boolean => {
    const [x, , z] = car.position;
    for (const garage of garages) {
      const reach = garage.half[0] + garage.half[1] + APART_M;
      const [dx, dz] = [x - garage.centre[0], z - garage.centre[1]];
      if (dx * dx + dz * dz < reach * reach && boxesOverlap(boxOf(car), garage, wasIn ? LEFT_M : 0)) return true;
    }
    return false;
  };
}
