import { describe, expect, it } from "vitest";
import { COLOR_GRID, COLOR_GRID_COLUMNS, moveColor } from "./color-grid";

const at = (cell: number) => COLOR_GRID[cell];
const bottomRow = COLOR_GRID.length - COLOR_GRID_COLUMNS;

describe("moving round the palette's grid", () => {
  it("moves a row up or down in the same column, wrapping between the top and bottom rows", () => {
    expect(moveColor(at(1), "down")).toBe(at(1 + COLOR_GRID_COLUMNS));
    expect(moveColor(at(1 + COLOR_GRID_COLUMNS), "up")).toBe(at(1));
    for (let column = 0; column < COLOR_GRID_COLUMNS; column++) {
      expect(moveColor(at(column), "up")).toBe(at(bottomRow + column));
      expect(moveColor(at(bottomRow + column), "down")).toBe(at(column));
    }
  });
});
