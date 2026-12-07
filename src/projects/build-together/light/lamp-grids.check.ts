import { DataUtils } from "three/webgpu";
import { describe, expect, it } from "vitest";
import { chunkKey, type ChunkKey } from "../world/chunks";
import { lampBrightness, lampGrid, padRegion, PAD_BEFORE, PADDED, type LampGrid } from "./lamp-grids";
import { LEVEL_DIMMING, MAX_LEVEL, levelBrightness } from "./levels";
import { brick, litWorld } from "./testing";

/** A region's padded grid holds, cell for cell, the brightness of the levels the light world gives each cell it covers. */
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
          const levels = world.levelsAt(x - PAD_BEFORE, y, z - PAD_BEFORE);
          expect(Array.from(padded.data.subarray(at, at + 4))).toEqual(Array.from(lampBrightness(Uint8Array.from(levels))));
          if (levels.slice(0, 3).some((level) => level > 0)) lit += 1;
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

/** A cell's brightness is its brightest channel's `levelBrightness`, the others in the ratio their unfaded levels have, to half-float precision. */
describe("a cell's lamp brightness", () => {
  it("is the brightest channel's level brightness, the others keeping their ratio to it", () => {
    const half = (value: number) => DataUtils.fromHalfFloat(DataUtils.toHalfFloat(value));
    for (let top = 1; top <= MAX_LEVEL; top++) {
      for (const other of [0, 1, Math.floor(top / 2), top]) {
        const [r, g, b, a] = Array.from(lampBrightness(Uint8Array.from([top, other, 0, MAX_LEVEL]))).map((h) => DataUtils.fromHalfFloat(h));
        expect(r).toBe(half(levelBrightness(top)));
        const ratio = other === 0 ? 0 : Math.pow(LEVEL_DIMMING, top - other);
        expect(g).toBeCloseTo(half(levelBrightness(top) * ratio), 6);
        expect(b).toBe(0);
        expect(a).toBe(1);
      }
    }
    expect(Array.from(lampBrightness(Uint8Array.from([0, 0, 0, MAX_LEVEL])))).toEqual([0, 0, 0, 0]);
  });
});
