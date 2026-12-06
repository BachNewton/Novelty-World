import { describe, expect, it } from "vitest";
import { chunkKey, type ChunkKey } from "../world/chunks";
import { lampGrid, padRegion, PAD_BEFORE, PADDED, type LampGrid } from "./lamp-grids";
import { brick, litWorld } from "./testing";

/** A region's padded grid holds, cell for cell, the levels the light world gives each cell it covers. */
describe("a region's padded lamp light", () => {
  it("is its own and its neighbours' cells, from a stud before its corner to past its reach", () => {
    const lamps = [brick("plate-1x1", -3, 0, 5, { glow: [1, 0.5, 0.1] }), brick("brick-1x1", 34, 6, 30, { glow: [0.2, 0.4, 1] }), brick("brick-2x2", 10, 0, -2, { glow: [0, 1, 0] })];
    const world = litWorld([...lamps, brick("brick-2x8", 4, 0, 8), brick("plate-4x4", 30, 9, 28)]);
    const grids = new Map<ChunkKey, LampGrid>();
    for (const [key, { height, light }] of world.grids()) {
      const grid = lampGrid({ height, light });
      if (grid !== null) grids.set(key, grid);
    }
    const region = chunkKey(0, 0);
    const padded = padRegion(region, grids);
    if (padded === null) throw new Error("the region reads no lamp light");
    let lit = 0;
    for (let y = 0; y < padded.height; y++) {
      for (let z = 0; z < PADDED; z++) {
        for (let x = 0; x < PADDED; x++) {
          const at = ((y * PADDED + z) * PADDED + x) * 4;
          const levels = world.levelsAt(x - PAD_BEFORE, y, z - PAD_BEFORE).slice(0, 3);
          expect([padded.data[at], padded.data[at + 1], padded.data[at + 2]]).toEqual(levels);
          if (levels.some((level) => level > 0)) lit += 1;
        }
      }
    }
    expect(lit).toBeGreaterThan(0);
    // Every cell above the padded grid's top is dark.
    for (let z = -PAD_BEFORE; z < PADDED - PAD_BEFORE; z++) {
      for (let x = -PAD_BEFORE; x < PADDED - PAD_BEFORE; x++) expect(world.levelsAt(x, padded.height, z).slice(0, 3)).toEqual([0, 0, 0]);
    }
  });
});
