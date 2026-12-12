import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { installTokenStylesheet } from "../art/stylesheet";
import { BuiltGround } from "../sim/built";
import { initPhysics } from "../sim/drive";
import { WHEEL_RAY_GROUPS } from "../sim/groups";
import { PhysicsCentre, RECENTRE_M } from "../sim/physics-centre";
import type { PlanRect } from "../walk-in/place";
import type { HomeBox, HomeDefinition } from "./home";
import { layPlot } from "./plot";
import { homeOf } from "./registry";

installTokenStylesheet();

beforeAll(initPhysics);

// The bug this guards: two surfaces meeting edge to edge, each rounded to Rapier's floats in its own frame, let a
// wheel's ray down between them at some origins and turns, and it stood on the land under the slab.
const PLACINGS = 48;
const ISLAND_M = 25000;
const LAND_M = -0.4;
const FROM_M = 1.5;
/** Either side of a join as well as on it. */
const ASIDE_M = [0, 1e-7, -1e-7, 1e-5, -1e-5, 0.003, -0.003];
const ALONG_M = 0.37;

const waterfront = homeOf("waterfront");

const floor = (x0: number, z0: number, x1: number, z1: number): HomeBox => ({ low: [x0, -0.5, z0], high: [x1, 0, z1], surface: "asphalt", floor: true });
/** A garage in four slabs, crossing in its middle, with its edges off the earthworks' grid. */
const slabs: HomeDefinition = {
  ...waterfront,
  boxes: [floor(-3.35, -4.1, 0.15, -1.85), floor(0.15, -4.1, 3.3, -1.85), floor(-3.35, -1.85, 0.15, 0.2), floor(0.15, -1.85, 3.3, 0.2)],
  footprints: [{ rect: [-3.35, -4.1, 3.3, 0.2], y: 0 }],
  pads: [{ rect: [-5.2, 0.2, 5.1, 6], y: 0 }],
  drive: { at: [0, 0, 6], yaw: 0, halfWideM: 2 },
};

/** Whether something stands on a floor there, where no wheel ever is: a wall, a rail. */
const stoodOn = (boxes: readonly HomeBox[], x: number, z: number, y: number) =>
  boxes.some(
    ({ low, high, floor: isFloor }) =>
      !isFloor && high[1] > y + 1e-6 && low[1] < y + FROM_M && x > low[0] - 0.01 && x < high[0] + 0.01 && z > low[2] - 0.01 && z < high[2] + 0.01,
  );

/** The ends of where surfaces at one height meet, every crossing on the way, and a point every little way along. */
function joins({ boxes, pads }: HomeDefinition): { x: number; z: number; across: 0 | 1; y: number }[] {
  const tops: { rect: PlanRect; y: number }[] = [
    ...boxes.filter((box) => box.floor && Math.abs(box.high[1]) < 1e-6).map(({ low, high }) => ({ rect: [low[0], low[2], high[0], high[2]] as const, y: high[1] })),
    ...pads,
  ];
  const places: { x: number; z: number; across: 0 | 1; y: number }[] = [];
  for (const a of tops) {
    for (const b of tops) {
      if (Math.abs(a.y - b.y) > 1e-6) continue;
      for (const across of [0, 1] as const) {
        const line = a.rect[across + 2];
        if (Math.abs(line - b.rect[across]) > 1e-6) continue;
        const along = 1 - across;
        const [from, to] = [Math.max(a.rect[along], b.rect[along]), Math.min(a.rect[along + 2], b.rect[along + 2])];
        if (to <= from) continue;
        // Inside a join's two ends: past them is the floor's own outline.
        const stops = [from + 0.01, to - 0.01, ...tops.flatMap(({ rect }) => [rect[along], rect[along + 2]])];
        for (let at = from + ALONG_M; at < to; at += ALONG_M) stops.push(at, Math.round(at * 2) / 2);
        for (const at of stops) {
          const [x, z] = across === 0 ? [line, at] : [at, line];
          if (at > from && at < to && !stoodOn(boxes, x, z, a.y)) places.push({ x, z, across, y: a.y });
        }
      }
    }
  }
  // The corner where four slabs cross is inside every join there.
  if (boxes === slabs.boxes) for (const across of [0, 1] as const) places.push({ x: 0.15, z: -1.85, across, y: 0 });
  return places;
}

describe("the joins of a home's floors and forecourt", () => {
  it.each([
    ["the waterfront house", waterfront],
    ["slabs off the earthworks' grid", slabs],
  ])("hold a wheel's ray at any origin and turn, on %s", (_, home) => {
    const places = joins(home);
    expect(places.length).toBeGreaterThan(0);
    const spread = (index: number, step: number) => ((index + 1) * step) % 1;
    const missed: string[] = [];
    for (let index = 0; index < PLACINGS; index++) {
      const east = (spread(index, Math.SQRT2) - 0.5) * 2 * ISLAND_M;
      const north = (spread(index, Math.sqrt(3)) - 0.5) * 2 * ISLAND_M;
      const turn = spread(index, (Math.sqrt(5) - 1) / 2);
      // Every fourth is square to the world, where the rounding is of another kind.
      const yaw = index % 4 === 0 ? ((index / 4) % 4) * (Math.PI / 2) : (turn - 0.5) * 2 * Math.PI;
      const site = { id: "test", design: "waterfront", east, north, yaw, road: [east + 30 * Math.sin(yaw), north - 30 * Math.cos(yaw)], place: "a test's" } as const;
      const plot = layPlot(site, home, { east: 0, north: 0 }, { height: () => LAND_M, isWater: () => false, road: () => null });
      const rapier = new RAPIER.World({ x: 0, y: 0, z: 0 });
      const centre = new PhysicsCentre();
      // Anywhere a car may be from its centre.
      centre.moveTo(rapier, east + (turn - 0.5) * RECENTRE_M, -north + (0.5 - turn) * RECENTRE_M);
      new BuiltGround(rapier, centre).set(site.id, plot.built);
      rapier.step();
      for (const { x, z, across, y } of places) {
        for (const aside of ASIDE_M) {
          const at = across === 0 ? ([x + aside, y + FROM_M, z] as const) : ([x, y + FROM_M, z + aside] as const);
          const from = plot.toScene(at);
          const hit = rapier.castRay(new RAPIER.Ray(centre.toPhysics(from), { x: 0, y: -1, z: 0 }), 12, true, undefined, WHEEL_RAY_GROUPS);
          const off = hit ? Math.abs(hit.timeOfImpact - FROM_M) : Infinity;
          if (off > 0.002) missed.push(`origin ${east.toFixed(1)}, ${north.toFixed(1)} turned ${yaw.toFixed(3)}: ${at[0]}, ${at[2]} off by ${off.toFixed(3)} m`);
        }
      }
      rapier.free();
    }
    expect(missed.length, missed.slice(0, 8).join("\n")).toBe(0);
  });
});
