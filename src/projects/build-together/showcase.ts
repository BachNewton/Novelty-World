import { FAMILIES, PALETTE, colorIndex } from "./palette";
import type { ShapeId } from "./shapes";
import type { Brick, Turn } from "./types";

/** The side-by-side view of the edge styles (`?styles`), laid out on the grid. */

type Laid = Omit<Brick, "id">;

function laid(shape: ShapeId, x: number, y: number, z: number, turn: Turn, color: string): Laid {
  return { shape, x, y, z, turn, color: colorIndex(color) };
}

export function withIds(bricks: readonly Laid[], prefix: string): Brick[] {
  return bricks.map((brick, i) => ({ ...brick, id: `${prefix}-${i}` }));
}

/** How many studs apart the styles stand in the side-by-side view, across and, in rows, back to front: a row in front is far enough off not to hide the one behind. */
export const STYLE_SPACING = 18;
export const STYLE_ROW_SPACING = 22;

/**
 * One style's sample: a handful of shapes in front, and behind them every palette colour as a wall, each family a
 * column of 1×2 bricks from dark at the bottom to light at the top.
 */
export function styleSample(): Laid[] {
  const shapes = [
    laid("brick-2x4", 0, 0, 0, 0, "Red"),
    laid("brick-1x2", 1, 3, 0, 0, "Yellow"),
    laid("brick-2x2", 5, 0, 0, 0, "Blue"),
    laid("plate-2x2", 5, 3, 0, 0, "White"),
    laid("brick-slope-2x2", 8, 0, 0, 0, "Orange"),
    laid("plate-2x4", 0, 0, 3, 0, "Green"),
    laid("brick-corner", 5, 0, 3, 0, "Purple"),
    laid("brick-slope-corner-outside-2x2", 8, 0, 3, 0, "Teal"),
    laid("brick-1x1-round", 11, 0, 0, 0, "Pink"),
    laid("brick-1x1", 11, 0, 2, 0, "Sky"),
    laid("plate-1x1-round", 11, 0, 4, 0, "Lime"),
  ];
  const wall = FAMILIES.flatMap((family, column) => {
    const colors = PALETTE.filter((color) => color.family === family);
    return colors.map((color, k) => laid("brick-1x2", column * 2, (colors.length - 1 - k) * 3, -3, 0, color.name));
  });
  return [...shapes, ...wall];
}
