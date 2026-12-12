import { describe, expect, it } from "vitest";
import { installTokenStylesheet } from "../art/stylesheet";
import type { Vector3 } from "../sim/car-state";
import { CAR_IDS, type CarId } from "../sim/cars";
import { DESIGN_IDS } from "./listings";
import { carsOverlap, createGarages, type CarPose } from "./in-garage";
import { homeOf } from "./registry";
import { onHomeSite, type HomeSite } from "./sites";

installTokenStylesheet();

const ORIGIN = { east: 100000, north: 6680000 };
const CELL_M = 1;
const TURNS = 8;
const AROUND_M = 7;

// The bug this guards: every player has standing cars of their own, and one's car driven into the bay another's page
// had a car standing in was drawn inside it.
describe("who is in a garage", () => {
  it.each(DESIGN_IDS)("takes every car that could be drawn inside one standing in the %s's, and lets it go outside", (design) => {
    const home = homeOf(design);
    const site: HomeSite = { id: "test", design, east: 119657, north: 6668936, yaw: 2.1, road: [0, 0], place: "a test's" };
    const inGarage = createGarages(ORIGIN, [site]);
    const pose = (car: CarId, [x, y, z]: Vector3, yaw: number): CarPose => {
      const [east, north] = onHomeSite(site, x, z);
      const half = (site.yaw + yaw) / 2;
      return { car, position: [east - ORIGIN.east, y, ORIGIN.north - north], rotation: [0, Math.sin(half), 0, Math.cos(half)] };
    };
    const standing = home.bays.flatMap((bay) => CAR_IDS.map((id) => pose(id, [bay.at[0], bay.at[1], bay.at[2]], bay.yaw)));
    for (const car of standing) expect(inGarage(car), `${car.car} standing`).toBe(true);

    // Every car, anywhere round each bay and any way round: one that isn't in the garage is in none standing there.
    let outside = 0;
    for (const [index, id] of CAR_IDS.entries()) {
      const bay = home.bays[index % home.bays.length];
      for (let dx = -AROUND_M; dx <= AROUND_M; dx += CELL_M) {
        for (let dz = -AROUND_M; dz <= AROUND_M; dz += CELL_M) {
          const car = pose(id, [bay.at[0] + dx, bay.at[1], bay.at[2] + dz], ((index + Math.round((dx + dz) / CELL_M)) % TURNS) * ((2 * Math.PI) / TURNS));
          if (inGarage(car)) continue;
          outside++;
          for (const stood of standing) {
            if (carsOverlap(car, stood)) throw new Error(`${id} at ${dx}, ${dz} from a bay is out of the garage and in the ${stood.car} standing`);
          }
        }
      }
    }
    expect(outside).toBeGreaterThan(0);
    expect(inGarage(pose(CAR_IDS[0], [home.drive.at[0], 0, home.drive.at[2] + 2], 0), true)).toBe(false);
  });
});
