import { colorIndex, PALETTE } from "./palette";

/**
 * The palette as a grid of three columns, pure: how the colour held is stepped through, and how the HUD lays it out
 * while it steps. Each row is a group of like colours, lightest to darkest, so similar colours sit together. The
 * grid's reading order (along a row, then down to the next) is the order the colour steps in, and every move wraps:
 * along a row, past its end, to the next row's start, and down a column, past the bottom, to its top.
 */

export const COLOR_GRID_COLUMNS = 3;

const ROWS = [
  ["White", "Light grey", "Dark grey"],
  ["Sand", "Tan", "Brown"],
  ["Pink", "Red", "Dark red"],
  ["Yellow", "Orange", "Gold"],
  ["Lime", "Olive", "Green"],
  ["Teal", "Dark green", "Black"],
  ["Light blue", "Sky", "Blue"],
  ["Lavender", "Purple", "Navy"],
];

/** The palette's indices in the grid's reading order. */
export const COLOR_GRID: readonly number[] = ROWS.flat().map(colorIndex);

if (COLOR_GRID.length !== PALETTE.length || new Set(COLOR_GRID).size !== PALETTE.length) {
  throw new Error("build together: the colour grid must hold every palette colour once");
}

/** A move through the grid: the previous or next colour in reading order, or a row up or down in the same column. */
export type ColorMove = "previous" | "next" | "up" | "down";

const MOVE_BY: Record<ColorMove, number> = { previous: -1, next: 1, up: -COLOR_GRID_COLUMNS, down: COLOR_GRID_COLUMNS };

/** The colour a move from `color` (a palette index) lands on, wrapping round the grid. */
export function moveColor(color: number, move: ColorMove): number {
  const at = COLOR_GRID.indexOf(color);
  if (at === -1) throw new Error(`build together: no palette colour ${color} in the grid`);
  const length = COLOR_GRID.length;
  return COLOR_GRID[(((at + MOVE_BY[move]) % length) + length) % length];
}
