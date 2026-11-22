import type { PlanRect } from "../walk-in/place";
import type { V3 } from "../art/dealers/shell";

/*
 * The ground a home makes for the car: its forecourt and its drive, level or graded on top and battered down at a
 * slope a car drives until they run under the real land. One set of triangles, drawn and driven and walked on, with
 * no step anywhere: where it lies over the land it is the surface, and where the land rises through it the land is,
 * to the eye by the depth test and to a wheel by its ray alike.
 */

/** How steeply an edge falls away to the land: a slope every car climbs. */
export const BATTER = 0.28;
/** The grid it's laid on, with a line of its own along every edge of a pad and of a floor it stops at. */
export const CELL_M = 0.5;
/** A line of the grid this near an edge's own gives way to it. */
const ON_EDGE_M = 1e-3;
/** A cell is laid until it's this far under the land, so its edge is never seen. */
const BURIED_M = 0.3;
/** The most an edge falls: past it a plot is too steep for a home (`tools/home-check.ts` says so). */
export const MOST_FILL_M = 4;

/** A level top. */
export interface Pad {
  rect: PlanRect;
  y: number;
}

/** A graded way along a line of points. */
export interface Graded {
  line: readonly V3[];
  halfWideM: number;
}

export interface Earthworks {
  positions: Float32Array;
  indices: Uint32Array;
  /** Its surface at a point, or null where it has none. */
  heightAt(x: number, z: number): number | null;
}

const outsideRect = ([x0, z0, x1, z1]: PlanRect, x: number, z: number) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));

function topOf(pads: readonly Pad[], ways: readonly Graded[], x: number, z: number): number {
  let top = -Infinity;
  for (const { rect, y } of pads) top = Math.max(top, y - BATTER * outsideRect(rect, x, z));
  for (const { line, halfWideM } of ways) {
    for (let index = 0; index < line.length - 1; index++) {
      const [[ax, ay, az], [bx, by, bz]] = [line[index], line[index + 1]];
      const [dx, dz] = [bx - ax, bz - az];
      const share = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const away = Math.hypot(x - ax - share * dx, z - az - share * dz);
      top = Math.max(top, ay + share * (by - ay) - BATTER * Math.max(0, away - halfWideM));
    }
  }
  return top;
}

/**
 * The grid's lines along one way: evenly spaced, and one exactly on every edge among them, so a top is level right up
 * to its edge and what's left out is exactly what's under a floor.
 */
function linesOf(from: number, to: number, edges: readonly number[]): number[] {
  const within = edges.filter((edge) => edge > from && edge < to);
  const lines = [...new Set(within)];
  for (let index = 0; index < Math.ceil((to - from) / CELL_M) + 1; index++) {
    const line = from + index * CELL_M;
    if (!within.some((edge) => Math.abs(edge - line) < ON_EDGE_M)) lines.push(line);
  }
  return lines.sort((a, b) => a - b);
}

/** The cell a coordinate is in, or -1 for none. */
function cellOf(lines: readonly number[], at: number): number {
  if (at < lines[0] || at >= lines[lines.length - 1]) return -1;
  let [low, high] = [0, lines.length - 1];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (lines[middle] <= at) low = middle;
    else high = middle;
  }
  return low;
}

/** Lays the earthworks over the land, leaving out what is under a building's own floors. */
export function layEarthworks(pads: readonly Pad[], ways: readonly Graded[], under: readonly PlanRect[], landAt: (x: number, z: number) => number): Earthworks {
  const xs = [...pads.flatMap(({ rect }) => [rect[0], rect[2]]), ...ways.flatMap(({ line, halfWideM }) => line.flatMap(([x]) => [x - halfWideM, x + halfWideM]))];
  const zs = [...pads.flatMap(({ rect }) => [rect[1], rect[3]]), ...ways.flatMap(({ line, halfWideM }) => line.flatMap(([, , z]) => [z - halfWideM, z + halfWideM]))];
  const reach = MOST_FILL_M / BATTER;
  const x0 = Math.floor((Math.min(...xs) - reach) / CELL_M) * CELL_M;
  const z0 = Math.floor((Math.min(...zs) - reach) / CELL_M) * CELL_M;
  const edges = [...pads.map(({ rect }) => rect), ...under];
  const acrossLines = linesOf(x0, Math.max(...xs) + reach, edges.flatMap((rect) => [rect[0], rect[2]]));
  const downLines = linesOf(z0, Math.max(...zs) + reach, edges.flatMap((rect) => [rect[1], rect[3]]));
  const [columns, rows] = [acrossLines.length, downLines.length];
  const tops = new Float32Array(columns * rows);
  const showing = new Uint8Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const [x, z] = [acrossLines[column], downLines[row]];
      const at = row * columns + column;
      tops[at] = topOf(pads, ways, x, z);
      showing[at] = tops[at] > landAt(x, z) - BURIED_M ? 1 : 0;
    }
  }

  const laid = new Uint8Array(columns * rows);
  const numbered = new Int32Array(columns * rows).fill(-1);
  const positions: number[] = [];
  const indices: number[] = [];
  const numberOf = (column: number, row: number) => {
    const at = row * columns + column;
    if (numbered[at] < 0) {
      numbered[at] = positions.length / 3;
      positions.push(acrossLines[column], tops[at], downLines[row]);
    }
    return numbered[at];
  };
  for (let row = 0; row < rows - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      const at = row * columns + column;
      if (!showing[at] && !showing[at + 1] && !showing[at + columns] && !showing[at + columns + 1]) continue;
      const [middleX, middleZ] = [(acrossLines[column] + acrossLines[column + 1]) / 2, (downLines[row] + downLines[row + 1]) / 2];
      if (under.some(([ux0, uz0, ux1, uz1]) => middleX > ux0 && middleX < ux1 && middleZ > uz0 && middleZ < uz1)) continue;
      laid[at] = 1;
      const [a, b, c, d] = [numberOf(column, row), numberOf(column + 1, row), numberOf(column, row + 1), numberOf(column + 1, row + 1)];
      indices.push(a, c, b, b, c, d);
    }
  }

  return {
    positions: Float32Array.from(positions),
    indices: Uint32Array.from(indices),
    heightAt(x, z) {
      const [column, row] = [cellOf(acrossLines, x), cellOf(downLines, z)];
      if (column < 0 || row < 0) return null;
      const at = row * columns + column;
      if (!laid[at]) return null;
      const [u, v] = [(x - acrossLines[column]) / (acrossLines[column + 1] - acrossLines[column]), (z - downLines[row]) / (downLines[row + 1] - downLines[row])];
      const [a, b, c, d] = [tops[at], tops[at + 1], tops[at + columns], tops[at + columns + 1]];
      return u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
    },
  };
}
