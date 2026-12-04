import type { Brick, Cell } from "./types";

/** A kit shape's footprint in studs (along x and z, unturned) and its height in plates, without its studs. */
export interface ShapeSize {
  x: number;
  z: number;
  plates: number;
}

const BRICK = 3;
const PLATE = 1;

export const SHAPES = {
  "brick-1x1": { x: 1, z: 1, plates: BRICK },
  "brick-1x1-round": { x: 1, z: 1, plates: BRICK },
  "brick-1x2": { x: 2, z: 1, plates: BRICK },
  "brick-1x4": { x: 4, z: 1, plates: BRICK },
  "brick-1x6": { x: 6, z: 1, plates: BRICK },
  "brick-1x8": { x: 8, z: 1, plates: BRICK },
  "brick-2x2": { x: 2, z: 2, plates: BRICK },
  "brick-2x4": { x: 4, z: 2, plates: BRICK },
  "brick-2x6": { x: 6, z: 2, plates: BRICK },
  "brick-2x8": { x: 8, z: 2, plates: BRICK },
  "brick-corner": { x: 2, z: 2, plates: BRICK },
  "brick-slope-1x2": { x: 2, z: 1, plates: BRICK },
  "brick-slope-2x2": { x: 2, z: 2, plates: BRICK },
  "brick-slope-2x3": { x: 2, z: 3, plates: BRICK },
  "brick-slope-2x4": { x: 2, z: 4, plates: BRICK },
  "brick-slope-3x1": { x: 3, z: 1, plates: BRICK },
  "brick-slope-3x2": { x: 3, z: 2, plates: BRICK },
  "brick-slope-corner-inside-2x2": { x: 2, z: 2, plates: BRICK },
  "brick-slope-corner-inside-inverted-2x2": { x: 2, z: 2, plates: BRICK },
  "brick-slope-corner-outside-2x2": { x: 2, z: 2, plates: BRICK },
  "brick-slope-corner-outside-inverted-2x2": { x: 2, z: 2, plates: BRICK },
  "brick-slope-inverted-1x2": { x: 2, z: 1, plates: BRICK },
  "brick-slope-inverted-2x2": { x: 2, z: 2, plates: BRICK },
  "plate-1x1": { x: 1, z: 1, plates: PLATE },
  "plate-1x1-round": { x: 1, z: 1, plates: PLATE },
  "plate-1x2": { x: 2, z: 1, plates: PLATE },
  "plate-1x4": { x: 4, z: 1, plates: PLATE },
  "plate-1x6": { x: 6, z: 1, plates: PLATE },
  "plate-1x8": { x: 8, z: 1, plates: PLATE },
  "plate-2x2": { x: 2, z: 2, plates: PLATE },
  "plate-2x4": { x: 4, z: 2, plates: PLATE },
  "plate-2x6": { x: 6, z: 2, plates: PLATE },
  "plate-2x8": { x: 8, z: 2, plates: PLATE },
  "plate-4x4": { x: 4, z: 4, plates: PLATE },
  "plate-4x6": { x: 6, z: 4, plates: PLATE },
  "plate-4x8": { x: 8, z: 4, plates: PLATE },
  "plate-corner": { x: 2, z: 2, plates: PLATE },
} as const satisfies Record<string, ShapeSize>;

export type ShapeId = keyof typeof SHAPES;

export function isShapeId(value: string): value is ShapeId {
  return Object.hasOwn(SHAPES, value);
}

/**
 * The stud columns of a shape's unturned footprint that its model leaves empty, as [x, z] from the footprint's
 * lowest corner. The corners are L-shaped: the column at −x, +z holds nothing at any height. Every other shape,
 * the slopes' corners included, reaches into every column of its footprint.
 */
const EMPTY_COLUMNS: Partial<Record<ShapeId, readonly (readonly [number, number])[]>> = {
  "brick-corner": [[0, 1]],
  "plate-corner": [[0, 1]],
};

/** The footprint after the brick's quarter turns: an odd turn swaps x and z. */
export function turnedSize(brick: Pick<Brick, "shape" | "turn">): ShapeSize {
  const size = SHAPES[brick.shape];
  return brick.turn % 2 === 0 ? size : { x: size.z, z: size.x, plates: size.plates };
}

/**
 * Where a column of the unturned footprint lands in the turned one, both counted from the footprint's lowest
 * corner. A quarter turn is a quarter turn anticlockwise seen from above (about +y), as the drawn model turns.
 */
export function turnColumn(column: readonly [number, number], size: ShapeSize, turn: Brick["turn"]): [number, number] {
  const [x, z] = column;
  switch (turn) {
    case 0:
      return [x, z];
    case 1:
      return [z, size.x - 1 - x];
    case 2:
      return [size.x - 1 - x, size.z - 1 - z];
    case 3:
      return [size.z - 1 - z, x];
  }
}

/** The stud columns the brick stands on, as world cells at its base plate. */
export function brickColumns(brick: Pick<Brick, "shape" | "turn" | "x" | "y" | "z">): Cell[] {
  const size = SHAPES[brick.shape];
  const empty = EMPTY_COLUMNS[brick.shape] ?? [];
  const columns: Cell[] = [];
  for (let x = 0; x < size.x; x++) {
    for (let z = 0; z < size.z; z++) {
      if (empty.some(([ex, ez]) => ex === x && ez === z)) continue;
      const [dx, dz] = turnColumn([x, z], size, brick.turn);
      columns.push({ x: brick.x + dx, y: brick.y, z: brick.z + dz });
    }
  }
  return columns;
}

/** Every grid cell the brick fills: each column of its turned footprint, through its height. */
export function brickCells(brick: Brick): Cell[] {
  const { plates } = SHAPES[brick.shape];
  return brickColumns(brick).flatMap((column) =>
    Array.from({ length: plates }, (_, dy) => ({ x: column.x, y: column.y + dy, z: column.z })),
  );
}
