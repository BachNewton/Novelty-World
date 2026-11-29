import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { supportOf } from "@/shared/lib/physics/sockets";
import { box as shapeBox } from "@/shared/lib/physics/stand-ins";
import { noFits } from "./bench-nofit";
import { COLUMN } from "./colliders";
import { fitting, joinsOf, lineJoinsOf, lineSocketsOf, MEET, waySocketsAmong, waySocketsOf, waysMeet } from "./sockets";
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

describe("what joins", () => {
  it("a line's ends join only ends of its own variant, by their outline: iron on a stone base never meets plain iron", () => {
    const joined = (piece: Placement["piece"]): Set<string> => new Set(lineSocketsOf({ piece, x: 0, z: 0 }).flatMap((s) => lineJoinsOf(s).map((j) => j.placement.piece)));
    const plain = joined("graveyard/iron-fence");
    expect([...plain].filter((p) => p.includes("border"))).toEqual([]);
    expect(plain).toContain("graveyard/iron-fence-curve");
    const bordered = joined("graveyard/iron-fence-border");
    expect(bordered).toContain("graveyard/iron-fence-border-column");
    expect(bordered).not.toContain("graveyard/iron-fence");
  });

  it("only the topmost surface in a cell offers sockets: a support's top under the way laid on it offers none", () => {
    const laid = waySocketsAmong([
      { piece: "wall-block-half", x: 0, z: 0, y: -0.3 },
      { piece: "road", x: 0, z: 0, y: 0.2 },
    ]);
    expect(laid.length).toBeGreaterThan(0);
    expect(laid.every(({ placement }) => placement.piece === "road")).toBe(true);
  });

  it("a deck between rails is no sunk way: the rope bridge joins the platform it reaches", () => {
    const end = waySocketsOf({ piece: "forest/bridge", x: 0, z: 0 }).find((s) => s.out[0] === 1);
    if (end === undefined) throw new Error("the bridge has no end toward +x");
    expect(end.stretches.every((t) => t.sunk !== true)).toBe(true);
    expect(joinsOf(end).some((j) => j.placement.piece === "forest/building-platform")).toBe(true);
  });

  it("ways meet within the walker's lip: a plank floor laid on a storey meets the stair up to it", () => {
    const top = waySocketsOf({ piece: "stairs-wood", x: 0, z: 0 }).find((s) => s.out[0] === 1);
    const floor = waySocketsOf({ piece: "planks", x: 1, z: 0, y: 1 }).find((s) => s.out[0] === -1);
    if (top === undefined || floor === undefined) throw new Error("no sockets where the stair meets the floor");
    expect(waysMeet(top, floor)).toBe(true);
  });
});

describe("supports", () => {
  /** Boxes as a model's meshes, each from one corner to the other. */
  const model = (boxes: readonly (readonly [number, number, number, number, number, number])[]): THREE.Mesh[] =>
    boxes.map(([x0, y0, z0, x1, y1, z1]) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0));
      mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      mesh.updateMatrixWorld(true);
      return mesh;
    });
  const standIn = [shapeBox([-0.5, 0, -0.5], [0.5, 1, 0.5])];

  it("a frame of posts at its cell's corners, beams between them, holds up what is laid on it", () => {
    const posts = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [sx * 0.5 - (sx > 0 ? 0.1 : 0), 0, sz * 0.5 - (sz > 0 ? 0.1 : 0), sx * 0.5 + (sx < 0 ? 0.1 : 0), 1, sz * 0.5 + (sz < 0 ? 0.1 : 0)] as const));
    const beams = [-1, 1].flatMap((side) => [
      [-0.4, 0.85, side * 0.45 - 0.05, 0.4, 0.95, side * 0.45 + 0.05] as const,
      [side * 0.45 - 0.05, 0.85, -0.4, side * 0.45 + 0.05, 0.95, 0.4] as const,
    ]);
    expect(supportOf(model([...posts, ...beams]), standIn, COLUMN, MEET)?.height).toBeCloseTo(1);
  });

  it("a post standing alone in its cell holds nothing up", () => {
    expect(supportOf(model([[-0.05, 0, -0.05, 0.05, 1, 0.05]]), standIn, COLUMN, MEET)).toBeNull();
  });
});
