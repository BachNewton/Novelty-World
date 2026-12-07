import { DataUtils } from "three/webgpu";
import { CHUNK_STUDS, chunkKey, type ChunkKey } from "../world/chunks";
import { MAX_FOOTPRINT } from "../world/world";
import type { ChunkLight } from "./messages";
import { LEVEL_DIMMING, MAX_LEVEL, levelBrightness } from "./levels";

/**
 * Lamp light as the drawing reads it, pure: which chunks hold any, and each region's padded grid. Sky light is in the
 * grids too (alpha), but nothing drawn reads it, so a chunk lit only by the sky holds nothing here.
 */

const LAYER = CHUNK_STUDS * CHUNK_STUDS;
const CHANNELS = 4;

/**
 * A region's bricks stand by the chunk of their corner and reach up to `MAX_FOOTPRINT − 1` studs on into +x and +z,
 * and a face reads a cell past it on every side, so a region's padded grid runs from a stud before its corner to
 * `PAD_AFTER` studs past it, along x and z.
 */
export const PAD_BEFORE = 1;
export const PADDED = PAD_BEFORE + CHUNK_STUDS + MAX_FOOTPRINT;

/**
 * A chunk's grid that holds lamp light, as the drawing reads it: each cell's lamp light as brightness
 * (`lampBrightness`), up to the plate under which all of it lies.
 */
export interface LampGrid {
  /** One past the highest plate with any lamp light: above it every cell reads as dark. */
  top: number;
  /** `lampBrightness` of the grid's cells, up to `top`. */
  light: Uint16Array;
}

/** A chunk's grid as lamp light: null when no cell of it holds any. */
export function lampGrid({ height, light }: Pick<ChunkLight, "height" | "light">): LampGrid | null {
  for (let y = height - 1; y >= 0; y--) {
    const end = (y + 1) * LAYER * CHANNELS;
    for (let at = y * LAYER * CHANNELS; at < end; at += CHANNELS) {
      if (light[at] !== 0 || light[at + 1] !== 0 || light[at + 2] !== 0) return { top: y + 1, light: lampBrightness(light.subarray(0, end)) };
    }
  }
  return null;
}

/** A level's brightness before the fade at the reach: `LEVEL_DIMMING` for each level below `MAX_LEVEL`, and none at 0. */
const UNFADED = Array.from({ length: MAX_LEVEL + 1 }, (_, level) => (level === 0 ? 0 : Math.pow(LEVEL_DIMMING, MAX_LEVEL - level)));
const HALF_ONE = DataUtils.toHalfFloat(1);

/**
 * Cells' lamp light as the drawing reads it, from their levels (RGBA8, the sky's in alpha): red, green and blue as
 * brightness, and alpha 1 where the cell holds any lamp light and 0 where it is dark or a brick's, as half floats. A
 * cell's brightest channel is `levelBrightness`, fading to nothing at the reach, and the others keep their ratio to
 * it, so the fade doesn't redden an orange lamp's edge by taking its weaker green away faster than its red. Worked
 * out once for each cell as its light arrives, not by every pixel that reads it.
 */
export function lampBrightness(levels: Uint8Array): Uint16Array {
  const out = new Uint16Array(levels.length);
  for (let at = 0; at < levels.length; at += CHANNELS) {
    const brightest = Math.max(levels[at], levels[at + 1], levels[at + 2]);
    if (brightest === 0) continue;
    const scale = levelBrightness(brightest) / UNFADED[brightest];
    for (let channel = 0; channel < 3; channel++) out[at + channel] = DataUtils.toHalfFloat(UNFADED[levels[at + channel]] * scale);
    out[at + 3] = HALF_ONE;
  }
  return out;
}

/** The regions whose padded grids read chunk `key`'s cells: its own, and those a stud to either side. */
export function regionsReading(key: ChunkKey): ChunkKey[] {
  const [cx, cz] = key.split(",").map(Number);
  const keys: ChunkKey[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) keys.push(chunkKey(cx + dx, cz + dz));
  return keys;
}

/**
 * A region's lamp light padded with its neighbours': `PADDED` × `PADDED` cells by its height, as its grids hold it (x
 * fastest, then z, then the plate), its cell (0, 0, 0) the one a stud before the region's corner along x
 * and z, on plate 0. Its height reaches the highest lamp-lit cell it reads; null when it reads none.
 */
export function padRegion(region: ChunkKey, grids: ReadonlyMap<ChunkKey, LampGrid>): { height: number; data: Uint16Array } | null {
  const [rx, rz] = region.split(",").map(Number);
  const x0 = rx * CHUNK_STUDS - PAD_BEFORE;
  const z0 = rz * CHUNK_STUDS - PAD_BEFORE;
  let height = 0;
  for (const key of regionsReading(region)) height = Math.max(height, grids.get(key)?.top ?? 0);
  if (height === 0) return null;
  const data = new Uint16Array(PADDED * PADDED * height * CHANNELS);
  for (let z = 0; z < PADDED; z++) {
    const wz = z0 + z;
    const cz = Math.floor(wz / CHUNK_STUDS);
    const lz = wz - cz * CHUNK_STUDS;
    // Along x the row crosses at most three chunks: copied a run per chunk, plate by plate.
    for (let x = 0; x < PADDED; ) {
      const wx = x0 + x;
      const cx = Math.floor(wx / CHUNK_STUDS);
      const lx = wx - cx * CHUNK_STUDS;
      const run = Math.min(CHUNK_STUDS - lx, PADDED - x);
      const grid = grids.get(chunkKey(cx, cz));
      if (grid !== undefined) {
        for (let y = 0; y < Math.min(height, grid.top); y++) {
          const from = ((y * CHUNK_STUDS + lz) * CHUNK_STUDS + lx) * CHANNELS;
          data.set(grid.light.subarray(from, from + run * CHANNELS), ((y * PADDED + z) * PADDED + x) * CHANNELS);
        }
      }
      x += run;
    }
  }
  return { height, data };
}
