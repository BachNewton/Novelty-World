import { describe, expect, it } from "vitest";
import { buildExterior, onSite } from "../art/dealers";
import { CAR_IDS } from "../sim/cars";
import { dealerDoors, parkingAt } from "./doors";
import type { PlanPoint } from "./interior";
import { boxCorners, boxDistance, type PlanBox } from "../walk-in/plan";
import { DEALERSHIPS } from "./registry";
import { carBox, carSpec } from "./rules";

const ORIGIN = { east: 110000, north: 6690000 };
const CLEAR_M = 0.2;

/** Points round a box's edge, a step apart, and its middle. */
function pointsOf(box: PlanBox): PlanPoint[] {
  const corners = boxCorners(box);
  return [box.centre, ...corners.flatMap(([x, z], index) => {
    const [nextX, nextZ] = corners[(index + 1) % corners.length];
    return Array.from({ length: 25 }, (_, step): PlanPoint => [x + ((nextX - x) * step) / 25, z + ((nextZ - z) * step) / 25]);
  })];
}

describe("parking at a door", () => {
  it.each(DEALERSHIPS.map(({ site }) => site))("%s's is clear of its buildings and forecourt, whatever the car", (id) => {
    const door = dealerDoors(ORIGIN).find(({ site }) => site.id === id);
    if (!door) throw new Error(`no door at ${id}`);
    const { site } = door;
    const { walls, slots } = buildExterior(site.id);
    const [east, north] = onSite(site, 0, 0);
    const parked = parkingAt(door);
    // The parking place back in the model's own metres, where the walls and the forecourt's cars are written.
    const [dx, dz] = [parked.x - (east - ORIGIN.east), parked.z - (ORIGIN.north - north)];
    const [c, s] = [Math.cos(site.yaw), Math.sin(site.yaw)];
    const at: [number, number, number] = [dx * c - dz * s, 0, dx * s + dz * c];
    const standing: PlanBox[] = [
      ...walls.map(([x0, z0, x1, z1]): PlanBox => ({ centre: [(x0 + x1) / 2, (z0 + z1) / 2], half: [(x1 - x0) / 2, (z1 - z0) / 2], yaw: 0 })),
      ...slots.map((slot) => carBox(carSpec(slot.car), slot)),
    ];
    const gaps = CAR_IDS.flatMap((car) =>
      pointsOf(carBox(carSpec(car), { at, yaw: parked.heading - site.yaw })).flatMap(([x, z]) => standing.map((box) => boxDistance(box, x, z))),
    );
    expect(Math.min(...gaps)).toBeGreaterThan(CLEAR_M);
  });
});
