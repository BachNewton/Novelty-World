import { describe, expect, it } from "vitest";
import { noFits } from "./bench-nofit";
import { fitting, waySocketsOf, waysMeet } from "./sockets";
import type { Placement } from "./town";
import { shapeAt, tilePiece, type Cell } from "./ways";

/** A stretch of dirt over some cells as the painter lays it, with grass round it: each cell's tile, or null where the kit has none. */
function laid(cells: readonly Cell[]): { tiles: Placement[]; unfitted: Cell[] } {
  const dirt = new Set(cells.map(([x, z]) => `${x},${z}`));
  const has = (x: number, z: number): boolean => dirt.has(`${x},${z}`);
  const [xs, zs] = [cells.map((c) => c[0]), cells.map((c) => c[1])];
  const tiles: Placement[] = [];
  const unfitted: Cell[] = [];
  for (let x = Math.min(...xs) - 1; x <= Math.max(...xs) + 1; x++) {
    for (let z = Math.min(...zs) - 1; z <= Math.max(...zs) + 1; z++) {
      if (!has(x, z)) {
        tiles.push({ piece: "ground_grass", x, z });
        continue;
      }
      const shape = shapeAt(x, z, has);
      if (shape === null) unfitted.push([x, z]);
      else tiles.push({ piece: tilePiece("path", shape.name), x, z, ...(shape.turn === 0 ? {} : { turn: shape.turn }) });
    }
  }
  return { tiles, unfitted };
}

/** The sockets of tiles beside each other that face each other and don't join. */
function unjoined(tiles: readonly Placement[]): string[] {
  const sockets = tiles.flatMap((p) => waySocketsOf(p).map((s) => ({ p, s })));
  const misses: string[] = [];
  for (const { p, s } of sockets) {
    const facing = sockets.filter(({ s: t }) => t.cell[0] === s.cell[0] + s.out[0] && t.cell[1] === s.cell[1] + s.out[1] && t.out[0] === -s.out[0] && t.out[1] === -s.out[1]);
    if (facing.length > 0 && !facing.some(({ s: t }) => waysMeet(s, t))) misses.push(`${p.piece} at ${p.x},${p.z} out ${s.out.join(",")}`);
  }
  return misses;
}

const run = (from: Cell, to: Cell): Cell[] => {
  const cells: Cell[] = [];
  for (let x = Math.min(from[0], to[0]); x <= Math.max(from[0], to[0]); x++) for (let z = Math.min(from[1], to[1]); z <= Math.max(from[1], to[1]); z++) cells.push([x, z]);
  return cells;
};

describe("the ground's tiles and their sockets", () => {
  // The painter picks each tile by its neighbours, the sockets by the tiles' geometry: wherever the painter has a tile, the two agree.
  it.each([
    ["a straight, its ends and a bend", [...run([0, 0], [0, 3]), ...run([1, 3], [3, 3])]],
    ["a branch and a crossing", [...run([0, 0], [4, 0]), ...run([2, -2], [2, 2]), ...run([4, 1], [4, 2])]],
    ["a wide stretch with a narrow way leaving between its nubs", [...run([0, 0], [2, 2]), ...run([1, 3], [1, 5])]],
    ["a wide stretch with an inner corner", [...run([0, 0], [3, 1]), ...run([0, 2], [1, 3])]],
  ] as const)("the painter's tiles all join their neighbours: %s", (_, cells) => {
    const { tiles, unfitted } = laid(cells);
    expect(unfitted).toEqual([]);
    expect(unjoined(tiles)).toEqual([]);
  });

  it("a cell the painter has no tile for is one no piece of either kit fits", () => {
    for (const { title, fits } of noFits()) expect(fits, title).toEqual([]);
  });

  it("a cell the painter has a tile for is fitted by that tile", () => {
    const { tiles } = laid([...run([0, 0], [0, 3]), ...run([1, 3], [3, 3])]);
    const bend = tiles.find((t) => t.x === 0 && t.z === 3);
    if (bend === undefined) throw new Error("no tile at the bend");
    const asked = tiles.filter((t) => t !== bend).flatMap(waySocketsOf).filter((s) => s.cell[0] + s.out[0] === 0.5 && s.cell[1] + s.out[1] === 3.5);
    expect(fitting(0, 3, asked)).toContainEqual(bend);
  });
});
