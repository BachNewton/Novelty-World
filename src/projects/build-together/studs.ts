import { SHAPES, turnColumn } from "./shapes";
import { SHAPE_STUDS } from "./stud-catalogue";
import type { Brick } from "./types";
import { brickBox, columnKey, type Box } from "./world";

/**
 * How bricks hold together, pure: by their studs, as the toy's do. A brick holds on to another where one sits on the
 * other's top over a column where the lower has a stud and the upper's underside takes it, whichever of the two is
 * placed second (so a brick can hang under another by its own studs). The whole ground is studded, so a brick on it
 * holds on wherever its underside takes a stud. A brick that holds on to nothing floats: it can't be placed, and a
 * brick can't be removed while something holds on to it alone.
 */

/** A stud column of a shape's unturned footprint, `[x, z]` from its lowest corner. */
export type Column = readonly [number, number];

/** Where a shape has studs, by the columns of its unturned footprint. */
export interface ShapeStuds {
  /** The columns with a stud on top. */
  top: readonly Column[];
  /** The columns whose underside takes a stud: flat at the base, where a slope's underside isn't. */
  bottom: readonly Column[];
}

type Placed = Pick<Brick, "shape" | "turn" | "x" | "y" | "z">;

/** The bricks shown filling any cell of a box: where a brick's neighbours are looked for. */
export type BricksIn = (box: Box) => readonly Brick[];

/** A placed brick's studs on top, or the columns its underside takes them in, as world columns (`columnKey`). */
function columns(brick: Placed, side: keyof ShapeStuds): number[] {
  const size = SHAPES[brick.shape];
  return SHAPE_STUDS[brick.shape][side].map((column) => {
    const [dx, dz] = turnColumn(column, size, brick.turn);
    return columnKey(brick.x + dx, brick.z + dz);
  });
}

/** Whether `upper` sits on `lower`'s top by a stud: over a column where `lower` has one and `upper`'s underside takes it. */
export function snapsOnto(upper: Placed, lower: Placed): boolean {
  if (upper.y !== lower.y + SHAPES[lower.shape].plates) return false;
  const studs = new Set(columns(lower, "top"));
  return columns(upper, "bottom").some((column) => studs.has(column));
}

/** Whether a brick holds on to the ground: on it, anywhere its underside takes a stud. */
export function onGround(brick: Placed): boolean {
  return brick.y === 0 && SHAPE_STUDS[brick.shape].bottom.length > 0;
}

/** The bricks a brick holds on to: those it sits on by a stud, and those sitting on it by one. */
export function heldBy(brick: Placed, bricksIn: BricksIn): Brick[] {
  const box = brickBox(brick);
  const above = bricksIn({ ...box, y: box.y + box.sy, sy: 1 }).filter((other) => snapsOnto(other, brick));
  const below = brick.y === 0 ? [] : bricksIn({ ...box, y: box.y - 1, sy: 1 }).filter((other) => snapsOnto(brick, other));
  return [...above, ...below];
}

/** Whether a brick placed as `brick` would hold on to anything: the ground, or a brick by a stud. */
export function holdsOn(brick: Placed, bricksIn: BricksIn): boolean {
  return onGround(brick) || heldBy(brick, bricksIn).length > 0;
}

/**
 * The bricks that would hold on to nothing if `brick` were removed: those holding on to it and to nothing else. A
 * brick already floating holds on to nothing to begin with, so it is never among them.
 */
export function strandedWithout(brick: Brick, bricksIn: BricksIn): Brick[] {
  return heldBy(brick, bricksIn).filter((other) => !onGround(other) && heldBy(other, bricksIn).every((b) => b.id === brick.id));
}
