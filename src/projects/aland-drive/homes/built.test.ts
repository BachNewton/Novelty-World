import { beforeAll, describe, expect, it } from "vitest";
import { installTokenStylesheet } from "../art/stylesheet";
import { CAR_IDS } from "../sim/cars";
import { speedOf } from "../sim/car-state";
import { Drive, initPhysics, START_ALONG_M } from "../sim/drive";
import { FIXTURE_TILES, readWorld } from "../sim/read-tile";
import { chainLine } from "../sim/road-net";
import { carOnSpot, spotOf } from "./garage";
import { layPlot } from "./plot";
import { homeOf } from "./registry";

installTokenStylesheet();

const world = readWorld(FIXTURE_TILES);
const detail = world.named("L2343C").detail;
if (!detail) throw new Error("the fixture has no detail");
const start = chainLine(detail.roads, 0).at(START_ALONG_M);
const { east, north } = world.manifest.worldOrigin;
const home = homeOf("waterfront");
/** The home stood beside the fixture's road, wherever the land lies there: only its laying is tested. */
const site = { id: "test", design: "waterfront", east: start.x + east - 40, north: north - start.z, yaw: Math.PI / 2, road: [start.x + east, north - start.z], place: "a test's" } as const;
const plot = layPlot(site, home, world.manifest.worldOrigin, { height: (x, z) => world.height(x, z), isWater: (x, z) => world.isWater(x, z), road: (x, z) => world.roads.nearest(x, z) });

beforeAll(initPhysics);

// The bug the dealerships' forecourts have: a slab drawn over land the wheels went on riding, half a metre under it.
describe("what's built on the land", () => {
  it("is what a wheel stands on, as it's drawn, over every floor a car is driven on", () => {
    const drive = new Drive(world, start);
    drive.setBuilt(site.id, plot.built);
    const places = [
      ...home.bays.map(({ at }) => ({ x: at[0], z: at[2], drawn: at[1] })),
      ...home.pads.flatMap(({ rect: [x0, z0, x1, z1], y }) => [0.1, 0.5, 0.9].flatMap((u) => [0.1, 0.5, 0.9].map((v) => ({ x: x0 + u * (x1 - x0), z: z0 + v * (z1 - z0), drawn: y })))),
    ];
    for (const { x, z, drawn } of places) {
      const from = plot.toScene([x, drawn + 1.5, z]);
      const hit = drive.castDown(from[0], from[2], from[1]);
      if (!hit) throw new Error(`nothing under ${x}, ${z}`);
      expect(from[1] - hit.timeOfImpact - plot.at[1], `${x}, ${z}`).toBeCloseTo(drawn, 2);
    }
    drive.dispose();
  });

  it("holds a car where it's put back in its bay, and lets it drive out", () => {
    const drive = new Drive(world, start);
    drive.setBuilt(site.id, plot.built);
    const bay = home.bays[0];
    for (const id of [CAR_IDS[0], CAR_IDS[CAR_IDS.length - 1]]) {
      drive.setCar(id);
      drive.putBack(carOnSpot(plot, id, 0, bay).state);
      for (let step = 0; step < 120; step++) drive.step({ throttle: 0, brake: 0, steer: 0, handbrake: true });
      expect(Math.abs(spotOf(plot, drive.stateAt(1)).at[1] - bay.at[1]), id).toBeLessThan(0.06);
      for (let step = 0; step < 600; step++) {
        const state = drive.stateAt(1);
        drive.step({ throttle: speedOf(state) < 5 ? 0.5 : 0, brake: 0, steer: 0, handbrake: false });
      }
      expect(spotOf(plot, drive.stateAt(1)).at[2], id).toBeGreaterThan(home.doors[0].at[2] + 3);
    }
    drive.dispose();
  });
});
