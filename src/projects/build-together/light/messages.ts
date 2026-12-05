import type { ChunkKey } from "../world/chunks";
import type { ShapeId } from "../building/shapes";
import type { Brick, Turn } from "../building/types";
import type { Rgb } from "./levels";

/** What light makes of a brick: the colour it glows, if any, and whether light passes through it. */
export interface BrickLight {
  glow: Rgb | null;
  clear: boolean;
}

/** A brick as light sees it: where it is, and its `BrickLight`. Its colour and anything else are no concern of light's. */
export interface LightBrick extends BrickLight {
  id: string;
  shape: ShapeId;
  turn: Turn;
  x: number;
  y: number;
  z: number;
}

export function lightBrick(brick: Brick, light: BrickLight): LightBrick {
  return { id: brick.id, shape: brick.shape, turn: brick.turn, x: brick.x, y: brick.y, z: brick.z, glow: light.glow, clear: light.clear };
}

/**
 * What the main thread tells the light worker, all of it applied as one change: chunks loaded with their bricks
 * (each by the chunk of its corner stud, as the world stores them), chunks let go, and bricks placed and removed.
 */
export interface LightRequest {
  load?: { key: ChunkKey; bricks: LightBrick[] }[];
  drop?: ChunkKey[];
  place?: LightBrick[];
  remove?: string[];
}

/**
 * A chunk's light, ready to be a 3D texture: 32 × 32 × `height` texels of RGBA8, x fastest, then z, then y (the
 * plate), so a texture 32 wide, 32 high and `height` deep. Red, green and blue are lamp light's levels, alpha sky
 * light's, each from 0 to `MAX_LEVEL`. The texel (0, 0, 0) is the cell at the chunk's lowest corner on plate 0.
 */
export interface ChunkLight {
  key: ChunkKey;
  cx: number;
  cz: number;
  height: number;
  light: Uint8Array;
}

/** The work a change took: cells whose light was taken back, and cells that spread light to their neighbours. */
export interface LightWork {
  removed: number;
  spread: number;
}

/**
 * What the worker answers a request with: the light of every chunk it changed (whole, as transferable arrays),
 * the chunks that hold no light grid any more (open sky and no lamp light, as everywhere outside a grid), and the work.
 */
export interface LightReply {
  lit: ChunkLight[];
  bare: ChunkKey[];
  work: LightWork;
}
