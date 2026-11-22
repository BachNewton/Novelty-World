import { describe, expect, it } from "vitest";
import { installTokenStylesheet } from "../art/stylesheet";
import { CAR_IDS } from "../sim/cars";
import { BODY_RADIUS_M, clearanceAt, floorUnder, reachable, walk, type Footing } from "../walk-in/walk";
import { boxesOverlap, fitCar, footprintOf } from "./garage";
import { DESIGN_IDS } from "./listings";
import { homeOf } from "./registry";
import { brokenHomeRules, trialLand } from "./rules";

installTokenStylesheet();

// Every design is art other sessions write to the definition: a car that doesn't fit, or a stair that can't be
// climbed, shows only once someone drives in or walks it.
describe.each(DESIGN_IDS)("%s", (design) => {
  const home = homeOf(design);
  const land = trialLand(home);

  it("keeps the definition's rules", () => {
    expect(brokenHomeRules(home)).toEqual([]);
  });

  it("is never walked out of, through, or into anywhere a body can't walk back from", () => {
    const cars = home.bays.map((bay, index) => footprintOf(CAR_IDS[index], bay));
    const solids = [...home.place.solids, ...cars];
    const [{ at: [x, y, z] }] = home.views;
    const from = reachable(home.place, solids, { x, y, z }, land, 1.1).all;
    let stuck = 0;
    from.forEach((start, index) => {
      let at: Footing = start;
      for (let push = 0; push < 6; push++) {
        const turn = index * 2.4 + push * 1.3;
        const next = walk(home.place, solids, at, Math.cos(turn), Math.sin(turn), land);
        expect(floorUnder(home.place, next.x, next.y, next.z, land)).not.toBeNull();
        expect(clearanceAt(home.place, solids, next.x, next.y, next.z)).toBeGreaterThan(BODY_RADIUS_M - 0.01);
        at = next;
      }
      const free = [0, 1, 2, 3, 4, 5, 6, 7].some((way) => {
        const next = walk(home.place, solids, at, Math.cos((way * Math.PI) / 4) * 0.2, Math.sin((way * Math.PI) / 4) * 0.2, land);
        return Math.hypot(next.x - at.x, next.z - at.z) > 0.05;
      });
      if (!free) stuck++;
    });
    expect(from.length).toBeGreaterThan(100);
    expect(stuck).toBe(0);
  });

  // The bug that got through: a longer car swapped in where a shorter stood nose to the wall was through it.
  it("puts any car swapped in where another stood clear of the walls and the cars beside it", () => {
    const bay = home.bays[home.bays.length - 1];
    const others = home.bays.slice(1, -1).map((spot, index) => footprintOf(CAR_IDS[index], spot));
    const [noseX, noseZ] = [-Math.sin(bay.yaw), -Math.cos(bay.yaw)];
    for (const id of CAR_IDS) {
      for (const shift of [-1.6, -0.8, 0, 0.8, 1.6]) {
        const spot = fitCar(home, id, { at: [bay.at[0] + noseX * shift, bay.at[1], bay.at[2] + noseZ * shift], yaw: bay.yaw }, others);
        const box = footprintOf(id, spot);
        for (const solid of home.place.solids) {
          if (solid.kind !== "box" || (solid.top ?? Infinity) <= box.bottom + 0.2 || (solid.bottom ?? -Infinity) >= box.top) continue;
          expect(boxesOverlap(box, { centre: solid.centre, half: solid.half, yaw: solid.yaw ?? 0 }), `${id} at ${shift}`).toBe(false);
        }
        for (const other of others) expect(boxesOverlap(box, other)).toBe(false);
      }
    }
  });
});
