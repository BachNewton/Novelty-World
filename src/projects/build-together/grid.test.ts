import { Object3D, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { STUD, PLATE, brickPlacement, cellAt, cellBeside, placementAgainst } from "./grid";
import { SHAPES, brickCells, brickColumns, type ShapeId } from "./shapes";
import type { Brick, Turn } from "./types";

const TURNS: Turn[] = [0, 1, 2, 3];

function brick(shape: ShapeId, turn: Turn, x = 5, y = 2, z = -3): Brick {
  return { id: "b", shape, turn, x, y, z, color: 0 };
}

/** The world cell under each stud column of the model as the scene draws it: placed and turned as three.js turns it. */
function drawnColumns(placed: Brick): { x: number; z: number }[] {
  const { position, rotationY } = brickPlacement(placed);
  const model = new Object3D();
  model.position.set(position.x, position.y, position.z);
  model.rotation.y = rotationY;
  model.updateMatrixWorld();
  const size = SHAPES[placed.shape];
  const columns: { x: number; z: number }[] = [];
  for (let i = 0; i < size.x; i++) {
    for (let j = 0; j < size.z; j++) {
      // A column's middle in the model, whose origin is the footprint's middle, a little above its base.
      const point = model.localToWorld(new Vector3((i + 0.5 - size.x / 2) * 0.08, 0.01, (j + 0.5 - size.z / 2) * 0.08).multiplyScalar(10));
      const cell = cellAt(point);
      columns.push({ x: cell.x, z: cell.z });
    }
  }
  return columns;
}

const key = (c: { x: number; z: number }) => `${c.x},${c.z}`;

describe("a brick on the grid", () => {
  it.each(TURNS)("an L-shaped corner turned %i fills the cells its drawn model covers, and leaves its empty one", (turn) => {
    for (const shape of ["brick-corner", "plate-corner"] as const) {
      const placed = brick(shape, turn);
      const drawn = drawnColumns(placed);
      // The model's column at −x, +z holds nothing; every other is solid.
      const emptyAt = drawn[1];
      const solid = new Set(drawn.filter((_, i) => i !== 1).map(key));
      expect(new Set(brickColumns(placed).map(key))).toEqual(solid);
      expect(solid.has(key(emptyAt))).toBe(false);
    }
  });

  it.each(TURNS)("an oblong turned %i lies on the cells from its corner", (turn) => {
    for (const shape of ["brick-1x4", "plate-4x6", "brick-slope-2x3"] as const) {
      const placed = brick(shape, turn);
      expect(new Set(drawnColumns(placed).map(key))).toEqual(new Set(brickColumns(placed).map(key)));
      const xs = brickColumns(placed).map((c) => c.x);
      const zs = brickColumns(placed).map((c) => c.z);
      expect(Math.min(...xs)).toBe(placed.x);
      expect(Math.min(...zs)).toBe(placed.z);
    }
  });

  it("fills its height from the plate it stands on", () => {
    const cells = brickCells(brick("brick-1x2", 1, 0, 4, 0));
    expect(cells.map((c) => c.y).sort()).toEqual([4, 4, 5, 5, 6, 6]);
    expect(cells.every((c) => c.x === 0)).toBe(true);
  });
});

describe("from a face back to the grid", () => {
  const top = { x: 0, y: 1, z: 0 };

  it("puts a brick on a top face on the plate above it, and under a bottom face below it", () => {
    // The top of a brick standing on plate 0, and the top of one of its studs.
    expect(cellBeside({ x: 1.1, y: 3 * PLATE, z: 0.3 }, top)).toEqual({ x: 1, y: 3, z: 0 });
    expect(cellBeside({ x: 1.1, y: 3 * PLATE + 0.18, z: 0.3 }, top)).toEqual({ x: 1, y: 3, z: 0 });
    expect(placementAgainst({ x: 0.4, y: 3 * PLATE, z: 0.4 }, { x: 0, y: -1, z: 0 }, "brick-2x2", 0).y).toBe(0);
  });

  it("puts a brick against a side face in the next column, reaching away from it", () => {
    // The +x and −x faces of a 1×1 brick in cell (2, 0, 0), inset as the models are.
    const plusX = placementAgainst({ x: 3 * STUD - 0.005, y: 0.5, z: 0.4 }, { x: 1, y: 0, z: 0 }, "brick-1x4", 0);
    expect(plusX).toEqual({ x: 3, y: 1, z: 0 });
    const minusX = placementAgainst({ x: 2 * STUD + 0.005, y: 0.5, z: 0.4 }, { x: -1, y: 0, z: 0 }, "brick-1x4", 0);
    expect(minusX).toEqual({ x: -2, y: 1, z: 0 });
    // Turned a quarter, the 1×4 reaches along z instead, centred on the point across it.
    expect(placementAgainst({ x: 0.4, y: 0.5, z: 3 * STUD - 0.005 }, { x: 0, y: 0, z: 1 }, "brick-1x4", 1)).toEqual({ x: 0, y: 1, z: 3 });
  });

  it("centres a footprint on the point as nearly as the studs allow", () => {
    // Odd widths centre on the point's cell, even ones on the stud boundary nearest it.
    expect(placementAgainst({ x: 3.3 * STUD, y: 0, z: 3.3 * STUD }, top, "brick-1x1", 0)).toEqual({ x: 3, y: 0, z: 3 });
    expect(placementAgainst({ x: 3.3 * STUD, y: 0, z: 3.3 * STUD }, top, "brick-2x2", 0)).toEqual({ x: 2, y: 0, z: 2 });
    expect(placementAgainst({ x: 3.7 * STUD, y: 0, z: 3.3 * STUD }, top, "brick-2x2", 0)).toEqual({ x: 3, y: 0, z: 2 });
    expect(placementAgainst({ x: 3.3 * STUD, y: 0, z: 3.3 * STUD }, top, "brick-slope-3x2", 0)).toEqual({ x: 2, y: 0, z: 2 });
  });
});
