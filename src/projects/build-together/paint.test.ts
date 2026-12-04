import { describe, expect, it } from "vitest";
import { chunkKey, chunkOf, CHUNK_STUDS } from "./chunks";
import { BRUSH_SIZES, brushSquare, cellIndex, CHUNK_CELLS, stampsBetween, strokeRuns, type BrushSize, type GroundCell } from "./paint";

const key = (c: GroundCell) => `${c.x},${c.z}`;

/** Every cell of the squares of `size` at `stamps`, worked out one cell at a time. */
function cellsOf(size: BrushSize, stamps: GroundCell[]): Set<string> {
  const cells = new Set<string>();
  for (const stamp of stamps) {
    const square = brushSquare(stamp, size);
    for (let x = square.x; x < square.x + square.size; x++) for (let z = square.z; z < square.z + square.size; z++) cells.add(key({ x, z }));
  }
  return cells;
}

describe("the brush's square", () => {
  it("is centred on the cell, an even square's extra row and column toward −x and −z", () => {
    const expected: Record<BrushSize, [behind: number, ahead: number]> = { 1: [0, 0], 2: [1, 0], 4: [2, 1], 8: [4, 3], 16: [8, 7], 32: [16, 15], 64: [32, 31] };
    for (const size of BRUSH_SIZES) {
      for (const cell of [{ x: 0, z: 0 }, { x: -1, z: 31 }, { x: -33, z: -64 }]) {
        const square = brushSquare(cell, size);
        const [behind, ahead] = expected[size];
        expect(square).toEqual({ x: cell.x - behind, z: cell.z - behind, size });
        expect(square.x + size - 1).toBe(cell.x + ahead);
      }
    }
  });
});

describe("a stroke's runs", () => {
  it("are exactly the cells its squares cover, once each, across chunk edges and below zero", () => {
    const strokes: { size: BrushSize; stamps: GroundCell[] }[] = [
      { size: 1, stamps: [{ x: -1, z: -1 }, { x: 0, z: 0 }, { x: 31, z: 32 }, { x: -1, z: -1 }] },
      { size: 4, stamps: [{ x: 0, z: 0 }, { x: 1, z: 1 }, { x: -32, z: 33 }] },
      { size: 64, stamps: [{ x: 5, z: -7 }, { x: 37, z: 25 }] },
      { size: 32, stamps: [{ x: 16, z: 16 }] },
      { size: 2, stamps: [{ x: 32, z: 32 }, { x: -64, z: 0 }] },
    ];
    for (const stroke of strokes) {
      const fromRuns = new Set<string>();
      for (const [chunk, runs] of strokeRuns(stroke)) {
        const [cx, cz] = chunk.split(",").map(Number);
        for (const [start, length] of runs) {
          expect(start).toBeGreaterThanOrEqual(0);
          expect(start + length).toBeLessThanOrEqual(CHUNK_CELLS);
          for (let i = start; i < start + length; i++) {
            const cell = { x: cx * CHUNK_STUDS + (i % CHUNK_STUDS), z: cz * CHUNK_STUDS + Math.floor(i / CHUNK_STUDS) };
            expect(fromRuns.has(key(cell))).toBe(false);
            expect(chunkKey(cx, cz)).toBe(chunkOf(cell));
            expect(cellIndex(cell)).toBe(i);
            fromRuns.add(key(cell));
          }
        }
      }
      expect(fromRuns).toEqual(cellsOf(stroke.size, stroke.stamps));
    }
  });
});

describe("a stroke dragged between two cells", () => {
  const moves: [GroundCell, GroundCell][] = [
    [{ x: 0, z: 0 }, { x: 0, z: 0 }],
    [{ x: 0, z: 0 }, { x: 1, z: 0 }],
    [{ x: 0, z: 0 }, { x: 37, z: 5 }],
    [{ x: -3, z: 10 }, { x: -90, z: -71 }],
    [{ x: 4, z: -4 }, { x: -4, z: 300 }],
  ];

  it("steps at most half the brush along each axis (a cell for the smallest) and ends where it was dragged to", () => {
    for (const size of BRUSH_SIZES) {
      for (const [from, to] of moves) {
        const stamps = stampsBetween(from, to, size);
        expect(stamps.at(-1) ?? from).toEqual(to);
        let last = from;
        for (const stamp of stamps) {
          expect(Math.max(Math.abs(stamp.x - last.x), Math.abs(stamp.z - last.z))).toBeLessThanOrEqual(Math.max(1, size / 2));
          expect(stamp).not.toEqual(last);
          last = stamp;
        }
      }
    }
  });

  it("covers every cell the brush's middle passed over, with no gap, for every brush wider than a stud", () => {
    for (const size of BRUSH_SIZES.filter((s) => s > 1)) {
      for (const [from, to] of moves) {
        const painted = cellsOf(size, [from, ...stampsBetween(from, to, size)]);
        const missed: string[] = [];
        for (let t = 0; t <= 1; t += 1 / 1024) {
          const cell = key({ x: Math.floor(from.x + 0.5 + (to.x - from.x) * t), z: Math.floor(from.z + 0.5 + (to.z - from.z) * t) });
          if (!painted.has(cell)) missed.push(cell);
        }
        expect(missed).toEqual([]);
      }
    }
  });
});
