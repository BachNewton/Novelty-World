import { describe, expect, it } from "vitest";
import { COLOR_GRID, COLOR_GRID_COLUMNS, moveColor } from "./color-grid";

const at = (cell: number) => COLOR_GRID[cell];
const last = COLOR_GRID.length - 1;
const bottomRow = COLOR_GRID.length - COLOR_GRID_COLUMNS;

describe("moving round the palette's grid", () => {
  it("steps along a row in reading order, wrapping from a row's end to the next row's start and round the ends", () => {
    expect(moveColor(at(0), "next")).toBe(at(1));
    expect(moveColor(at(COLOR_GRID_COLUMNS - 1), "next")).toBe(at(COLOR_GRID_COLUMNS));
    expect(moveColor(at(COLOR_GRID_COLUMNS), "previous")).toBe(at(COLOR_GRID_COLUMNS - 1));
    expect(moveColor(at(last), "next")).toBe(at(0));
    expect(moveColor(at(0), "previous")).toBe(at(last));
  });

  it("moves a row up or down in the same column, wrapping between the top and bottom rows", () => {
    expect(moveColor(at(1), "down")).toBe(at(1 + COLOR_GRID_COLUMNS));
    expect(moveColor(at(1 + COLOR_GRID_COLUMNS), "up")).toBe(at(1));
    for (let column = 0; column < COLOR_GRID_COLUMNS; column++) {
      expect(moveColor(at(column), "up")).toBe(at(bottomRow + column));
      expect(moveColor(at(bottomRow + column), "down")).toBe(at(column));
    }
  });
});
