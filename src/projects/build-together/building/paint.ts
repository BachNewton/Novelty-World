import { PALETTE, colorIndex } from "./palette";
import { CHUNK_STUDS, chunkKey, type ChunkKey } from "../world/chunks";

/**
 * The ground's paint, pure: every stud cell of the ground has a palette colour, bare ground being Light grey, kept
 * per chunk as one colour a cell. A brush is a square of cells; a stroke is the squares it stamped, all in one
 * colour, and painting a stroke over the ground sets every cell it covers. The client, the memory store and the
 * database's function all paint from `strokeRuns`, so the three agree on which cells a stroke covers.
 */

/** Bare ground's colour: painting it is the same as bare. */
export const BARE = colorIndex("Light grey");

/** The brush's sizes, in studs square. */
export const BRUSH_SIZES = [1, 2, 4, 8, 16, 32, 64] as const;
export type BrushSize = (typeof BRUSH_SIZES)[number];

export function isBrushSize(value: unknown): value is BrushSize {
  return BRUSH_SIZES.includes(value as BrushSize);
}

/** A stud cell of the ground. */
export interface GroundCell {
  x: number;
  z: number;
}

/** One stroke: the squares of `size` centred on each of `stamps`, painted `color`. */
export interface Stroke {
  color: number;
  size: BrushSize;
  stamps: GroundCell[];
}

/** A chunk's cells, one a stud, row by row along x: the cell at (x, z) of the chunk is `z * CHUNK_STUDS + x`. */
export const CHUNK_CELLS = CHUNK_STUDS * CHUNK_STUDS;

/** The square a brush covers: its lowest corner cell and its side, in studs. */
export interface Square {
  x: number;
  z: number;
  size: BrushSize;
}

/**
 * The square of `size` centred on `cell`. An even square can't have a middle cell, so its extra row and column lie
 * toward −x and −z: its middle is the cell's corner on that side.
 */
export function brushSquare(cell: GroundCell, size: BrushSize): Square {
  const back = Math.floor(size / 2);
  return { x: cell.x - back, z: cell.z - back, size };
}

/**
 * The stamps a stroke adds as the brush moves from `from` (already stamped) to `to`, `to` included: spaced at most
 * half the brush apart along each axis (a cell for the smallest), so the stroke leaves no gap however fast it moved.
 */
export function stampsBetween(from: GroundCell, to: GroundCell, size: BrushSize): GroundCell[] {
  const spacing = Math.max(1, Math.floor(size / 2));
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / spacing);
  const stamps: GroundCell[] = [];
  for (let i = 1; i <= steps; i++) {
    const stamp = { x: from.x + Math.round((dx * i) / steps), z: from.z + Math.round((dz * i) / steps) };
    const last = stamps.at(-1) ?? from;
    if (stamp.x !== last.x || stamp.z !== last.z) stamps.push(stamp);
  }
  return stamps;
}

/** The chunks a square reaches. */
function squareChunks(square: Square): ChunkKey[] {
  const keys: ChunkKey[] = [];
  const cx0 = Math.floor(square.x / CHUNK_STUDS);
  const cx1 = Math.floor((square.x + square.size - 1) / CHUNK_STUDS);
  const cz0 = Math.floor(square.z / CHUNK_STUDS);
  const cz1 = Math.floor((square.z + square.size - 1) / CHUNK_STUDS);
  for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) keys.push(chunkKey(cx, cz));
  return keys;
}

/** Every chunk a stroke reaches. */
export function strokeChunks(stroke: Pick<Stroke, "size" | "stamps">): Set<ChunkKey> {
  const keys = new Set<ChunkKey>();
  for (const stamp of stroke.stamps) for (const key of squareChunks(brushSquare(stamp, stroke.size))) keys.add(key);
  return keys;
}

/** A run of a chunk's cells, in its row-by-row order: the first cell's index and how many. */
export type Run = readonly [start: number, length: number];

/**
 * The cells a stroke covers, by chunk, as runs in each chunk's own order. Squares overlapping each other and crossing
 * chunk edges are each cell once.
 */
export function strokeRuns(stroke: Pick<Stroke, "size" | "stamps">): Map<ChunkKey, Run[]> {
  const masks = new Map<ChunkKey, Uint8Array>();
  for (const stamp of stroke.stamps) {
    const square = brushSquare(stamp, stroke.size);
    for (let z = square.z; z < square.z + square.size; z++) {
      const cz = Math.floor(z / CHUNK_STUDS);
      const row = (z - cz * CHUNK_STUDS) * CHUNK_STUDS;
      for (let x = square.x; x < square.x + square.size; ) {
        const cx = Math.floor(x / CHUNK_STUDS);
        const key = chunkKey(cx, cz);
        let mask = masks.get(key);
        if (mask === undefined) {
          mask = new Uint8Array(CHUNK_CELLS);
          masks.set(key, mask);
        }
        // The rest of this row of the square within this chunk.
        const end = Math.min(square.x + square.size, (cx + 1) * CHUNK_STUDS);
        mask.fill(1, row + x - cx * CHUNK_STUDS, row + end - cx * CHUNK_STUDS);
        x = end;
      }
    }
  }
  const runs = new Map<ChunkKey, Run[]>();
  for (const [key, mask] of masks) {
    const found: Run[] = [];
    for (let i = 0; i < CHUNK_CELLS; ) {
      if (mask[i] === 0) {
        i++;
        continue;
      }
      const start = i;
      while (i < CHUNK_CELLS && mask[i] === 1) i++;
      found.push([start, i - start]);
    }
    runs.set(key, found);
  }
  return runs;
}

/** A chunk's colours, every cell bare. */
export function bareChunk(): Uint8Array {
  return new Uint8Array(CHUNK_CELLS).fill(BARE);
}

/** Paints `runs` of a chunk's `cells` in `color`. */
export function paintRuns(cells: Uint8Array, runs: readonly Run[], color: number): void {
  for (const [start, length] of runs) cells.fill(color, start, start + length);
}

export function isBare(cells: Uint8Array): boolean {
  return cells.every((color) => color === BARE);
}

/** The cell (x, z) of the world's index within its chunk. */
export function cellIndex(cell: GroundCell): number {
  const lx = cell.x - Math.floor(cell.x / CHUNK_STUDS) * CHUNK_STUDS;
  const lz = cell.z - Math.floor(cell.z / CHUNK_STUDS) * CHUNK_STUDS;
  return lz * CHUNK_STUDS + lx;
}

/** Whether a stroke covers a cell. */
export function strokeCovers(stroke: Pick<Stroke, "size" | "stamps">, cell: GroundCell): boolean {
  return stroke.stamps.some((stamp) => {
    const square = brushSquare(stamp, stroke.size);
    return cell.x >= square.x && cell.x < square.x + square.size && cell.z >= square.z && cell.z < square.z + square.size;
  });
}

// ---- Stored and sent ------------------------------------------------------------

/**
 * A chunk's colours as kept and sent: one character a cell, its colour's code. A painted chunk is 1,024 characters,
 * and a chunk never painted, or painted back to bare, is kept as nothing.
 */
const CODES = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
if (PALETTE.length > CODES.length) throw new Error("build together: the palette has outgrown the ground's colour codes");

/** A colour's character in a chunk's cells. */
export function colorCode(color: number): string {
  return CODES[color];
}

export function encodeCells(cells: Uint8Array): string {
  let text = "";
  for (const color of cells) text += CODES[color];
  return text;
}

/** A chunk's cells from their characters, or null unless every one of the chunk's cells is a palette colour. */
export function decodeCells(text: string): Uint8Array | null {
  if (text.length !== CHUNK_CELLS) return null;
  const cells = new Uint8Array(CHUNK_CELLS);
  for (let i = 0; i < CHUNK_CELLS; i++) {
    const color = CODES.indexOf(text[i]);
    if (color === -1 || color >= PALETTE.length) return null;
    cells[i] = color;
  }
  return cells;
}

/** A painted chunk as a load returns it. */
export interface ChunkPaint {
  chunk: ChunkKey;
  cells: string;
}
