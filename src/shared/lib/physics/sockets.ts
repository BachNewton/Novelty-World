import * as THREE from "three";
import { FOOT, footRunOf, gridOf, lipOf, readGrid, shapesGrid, type Grid, type Meshes, type Shape, type Walker } from "./stand-ins";

/**
 * Sockets: where one piece of a modular kit joins the next, measured from its
 * geometry, never read from its name, so a kit not yet added is measured, not
 * described. Two kinds of piece join, and each has its own socket:
 *
 * - **A way** (a path, paving, a flight of steps, a ramp, a bridge, a landing,
 *   a tile of the ground) fills cells, and on each side of each cell it fills,
 *   where a body can walk across that side, its socket is its walking surface
 *   there: each stretch of the side at one height a body is wide enough to
 *   cross, and that height. The walking surface is what the body really meets
 *   (the piece's collision stand-ins, or the drawn surface of a piece too low
 *   to have any, which the ground under it holds), and a stretch is walkable by
 *   the stand-ins' own reading of where a body stands (`readGrid`), so a socket
 *   says walkable exactly where collision does. Where the surface runs on past
 *   the side down to the ground, as a flight's slope does at its foot, the
 *   socket is at the ground.
 * - **A line** (a fence, a hedge) runs along the cells' edges, and its socket is
 *   each end where the next piece joins: its place on the cell's edge or
 *   corner, the line's height there, and the way it leaves.
 *
 * Two way sockets join across a side when their stretches meet at one height,
 * stretch for stretch, or one is open (a single stretch across the whole side,
 * as level ground or a landing offers) and every stretch of the other lies at
 * its height. Two line sockets join where their ends meet at one height,
 * leaving opposite ways, so the line runs on. A way's cells have their middles
 * on whole numbers in its own frame, as a model made on a one-unit grid has.
 */

/** A way across the grid: a step out of a cell across one of its sides, or for a line also a diagonal. */
export type Direction = readonly [dx: number, dz: number];

/**
 * A stretch of a side a body can walk across, from one end to the other along
 * the side, from its middle, and its height; `sunk` where the surface beside
 * it on its side is ground a lip higher that a body could stand on, a bank or
 * a shoulder (a track's bed between its grass), so it runs on only into a
 * stretch sunk as it is. A rail, a rope or a post beside it sinks nothing.
 */
export interface Stretch {
  from: number;
  to: number;
  y: number;
  sunk?: true;
}

/**
 * A way's socket on one side of one of its cells: the cell by its middle, the
 * way out across the side, and the stretches of the side a body walks across.
 * Along a side facing ±x, a stretch runs along z; facing ±z, along x.
 */
export interface WaySocket {
  cell: Direction;
  out: Direction;
  stretches: readonly Stretch[];
}

/**
 * A line's socket at one of its ends: where it is on the cell's edge or
 * corner, the line's height there, the way it leaves the piece, and its
 * outline: the end seen along the line, as rows a column high from the ground
 * up, each the height of its middle and the span across the line it fills
 * there (from its left, looking out of the piece, to its right). A plinth, a
 * rail and a post each show in it at their heights.
 */
export interface LineSocket {
  at: readonly [x: number, z: number];
  y: number;
  out: Direction;
  outline: readonly (readonly [y: number, from: number, to: number])[];
}

/**
 * How much a side's surface changes height for the eye to see a seam: where
 * it does, a side's surface is two stretches, not one (a curb beside paving, a
 * track's sunk bed beside the grass).
 */
export const SEAM = 0.02;
/** How near the ends of two stretches must be to meet: two columns of the grid sockets are read on. */
export const ALONG = 0.1;
/** How near two ends of a line must be to meet. */
export const LINE_AT = 0.05;

const SIDES: readonly Direction[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** The axis along a side: z for one facing ±x, x for one facing ±z. */
const alongOf = (out: Direction): Direction => (out[0] === 0 ? [1, 0] : [0, 1]);

/**
 * The cells a model fills, by their middles: every cell at least a quarter
 * covered by its footprint, so a rail or a base standing a little past a side
 * adds none.
 */
export function cellsOf(grid: Grid): Direction[] {
  const counts = new Map<string, number>();
  for (let k = 0; k < grid.nz; k++) {
    for (let i = 0; i < grid.nx; i++) {
      if (Number.isNaN(grid.top[k * grid.nx + i])) continue;
      const key = `${Math.round(grid.x0 + (i + 0.5) * grid.step)},${Math.round(grid.z0 + (k + 0.5) * grid.step)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const quarter = 0.25 / (grid.step * grid.step);
  return [...counts].filter(([, n]) => n >= quarter).map(([key]) => key.split(",").map(Number) as unknown as Direction);
}

/** A way's walking surface on a grid round it: each column's height where a body meets it, NaN where nothing is, and where a body's middle stands on it. */
export interface WalkingSurface {
  /** The drawn model's grid, its columns' edges on whole multiples of the step, reaching past the model as far as a flight runs out. */
  grid: Grid;
  surface: Float32Array;
  stand: Uint8Array;
}

/**
 * A way's walking surface: its stand-ins' tops below a body's height, and
 * where none stands, its drawn surface no higher than a lip, which the ground
 * under it holds; and where a body stands on it, by the stand-ins' own reading.
 */
export function walkingSurfaceOf(meshes: Meshes, shapes: readonly Shape[], walker: Walker, step: number): WalkingSurface {
  const grid = gridOf(meshes, step, Math.ceil((footRunOf(walker) + step) / step + 1) * step, true);
  const lip = lipOf(walker);
  const met = shapesGrid(shapes, grid);
  const surface = met.top.map((t, at) => {
    if (!Number.isNaN(t)) return met.bottom[at] - grid.base < walker.height ? t : NaN;
    return grid.top[at] - grid.base <= lip ? grid.top[at] : NaN;
  });
  const { stand } = readGrid({ ...grid, top: surface, bottom: surface.map((t) => (Number.isNaN(t) ? NaN : grid.base)) }, walker, { tolerance: Infinity, steps: Infinity, climbed: false });
  return { grid, surface, stand };
}

/**
 * A way's sockets, measured from its meshes and its stand-ins on a grid `step`
 * apart: on each outer side of each cell it fills, the stretches a body
 * walks across, as the module's opening says.
 */
export function waySockets(meshes: Meshes, shapes: readonly Shape[], walker: Walker, step: number): WaySocket[] {
  const run = footRunOf(walker) + step;
  const { grid: drawn, surface, stand } = walkingSurfaceOf(meshes, shapes, walker, step);
  const { nx, nz, base } = drawn;
  const lip = lipOf(walker);
  const columnAt = (x: number, z: number): number => {
    const i = Math.floor((x - drawn.x0) / step);
    const k = Math.floor((z - drawn.z0) / step);
    return i < 0 || k < 0 || i >= nx || k >= nz ? -1 : k * nx + i;
  };
  const surfaceAt = (x: number, z: number): number => {
    const at = columnAt(x, z);
    return at < 0 ? NaN : surface[at];
  };
  const cells = cellsOf(drawn);
  const filled = new Set(cells.map(([x, z]) => `${x},${z}`));
  const depth = Math.ceil((2 * walker.passing) / step);
  /** How far the surface may rise or fall across a body's half-width under it: as steep as it walks, and a lip. */
  const rise = Math.tan(walker.maxSlope) * walker.radius + lip;
  const sockets: WaySocket[] = [];
  for (const cell of cells) {
    for (const out of SIDES) {
      if (filled.has(`${cell[0] + out[0]},${cell[1] + out[1]}`)) continue;
      const along = alongOf(out);
      const middle = [cell[0] + out[0] / 2, cell[1] + out[1] / 2];
      const at = (t: number, d: number): [number, number] => [middle[0] + along[0] * t - out[0] * d, middle[1] + along[1] * t - out[1] * d];
      // Each column along the side: the surface's height at the side, and whether a body stands within reach inside it.
      const heights: number[] = [];
      const walked: boolean[] = [];
      const banks: boolean[] = [];
      const ts: number[] = [];
      for (let t = -0.5 + step / 2; t < 0.5; t += step) {
        ts.push(t);
        let h = surfaceAt(...at(t, step / 2));
        // Where a surface low enough to be a foot runs on past the side down to the ground, as a flight's slope does, the socket is the ground's.
        let low = Infinity;
        for (let k = 0; (k + 0.5) * step <= run; k++) {
          const beyond = surfaceAt(...at(t, -(k + 0.5) * step));
          if (!Number.isNaN(beyond)) low = Math.min(low, beyond);
        }
        if (h - base <= FOOT && low - base <= lip) h = base;
        heights.push(h);
        // Whether a body could stand on the surface at the side here, within its reach in from the side and as high: a bank beside a sunk
        // stretch is ground, not a rail, a rope or a post.
        let bank = false;
        for (let k = 0; k < depth && !bank; k++) {
          const column = columnAt(...at(t, (k + 0.5) * step));
          bank = column >= 0 && stand[column] === 1 && Math.abs(surface[column] - h) <= lip;
        }
        banks.push(bank);
        // A body stands within reach inside it, on the surface the side leads onto: no higher or lower than a slope it walks from the side.
        const side = surfaceAt(...at(t, step / 2));
        let stands = false;
        for (let k = 0; k < depth && !stands; k++) {
          const column = columnAt(...at(t, (k + 0.5) * step));
          stands = column >= 0 && stand[column] === 1 && Math.abs(surface[column] - side) <= Math.tan(walker.maxSlope) * k * step + lip;
        }
        // And the surface goes on in from the side, as a body walks it, for a body's width: a wall's top along the side is no way in.
        // Where the piece has nothing, between a path's boards, the ground under it holds the body.
        const walkedOn = (d: number): number => {
          const h = surfaceAt(...at(t, d));
          return Number.isNaN(h) ? base : h;
        };
        // Judged over a body's half-width, as it stands on a slope, so a seam between two stand-ins is no step.
        const stride = Math.round(walker.radius / step);
        let goes = true;
        for (let k = stride; goes && (k - stride) * step < 2 * walker.passing; k++) goes = Math.abs(walkedOn((k + 0.5) * step) - walkedOn((k - stride + 0.5) * step)) <= rise;
        walked.push(stands && goes);
      }
      const stretches = stretchesOf(ts, heights, walked, banks, step, walker);
      if (stretches.length > 0) sockets.push({ cell, out, stretches });
    }
  }
  return sockets;
}

/**
 * Runs of one height along a side where a body walks in, each as wide as a
 * body crosses, and whether a bank stands beside it on the side: surface a
 * body could stand on (`banks`), a lip higher. Only ground makes a stretch
 * sunk; a rail, a rope or a post beside it, however high, doesn't.
 */
function stretchesOf(ts: readonly number[], heights: readonly number[], walked: readonly boolean[], banks: readonly boolean[], step: number, walker: Walker): Stretch[] {
  const widest = 2 * walker.passing;
  const lip = lipOf(walker);
  const reach = Math.round(BANK / step);
  const stretches: Stretch[] = [];
  let first = 0;
  const close = (last: number): void => {
    if (last < first || Number.isNaN(heights[first])) return;
    const from = ts[first] - step / 2;
    const to = ts[last] + step / 2;
    if (to - from < widest - 1e-6 || !near[first]) return;
    const sorted = heights.slice(first, last + 1).sort((a, b) => a - b);
    const y = sorted[Math.floor(sorted.length / 2)];
    // Sunk: beside it on either hand, a bank a lip higher, give or take a seam, that a body could stand on: ground it steps down from.
    const beside = [...range(Math.max(0, first - reach), first), ...range(last + 1, Math.min(heights.length, last + 1 + reach))];
    const sunk = beside.some((j) => banks[j] && heights[j] - y > lip - SEAM && heights[j] - y <= lip + SEAM);
    stretches.push({ from: round(Math.max(-0.5, from)), to: round(Math.min(0.5, to)), y: round(y), ...(sunk ? { sunk: true as const } : {}) });
  };
  // Walked: within a body's half-width of where a body walks in across the side, since its middle walks there and its sides beside it.
  const reachOut = Math.round(walker.radius / step);
  const near = ts.map((_, j) => walked.slice(Math.max(0, j - reachOut), j + reachOut + 1).some(Boolean));
  for (let j = 1; j <= ts.length; j++) {
    const breaks = j === ts.length || near[j] !== near[first] || Number.isNaN(heights[j]) !== Number.isNaN(heights[first]) || Math.abs(heights[j] - heights[first]) > SEAM;
    if (!breaks) continue;
    close(j - 1);
    first = j;
  }
  return stretches;
}

/**
 * A line's sockets, measured from its meshes on a grid `step` apart: its two
 * ends, where the line's footprint crosses its one cell's edge at the columns
 * furthest apart along it (so a bend running close beside an edge between its
 * ends has no end there), each at the middle of where it touches the edge, or
 * at the cell's corner where it comes that near one, leaving the way the line
 * runs into it, at the line's height there.
 */
export function lineSockets(meshes: Meshes, step: number): LineSocket[] {
  const grid = gridOf(meshes, step, 0, true);
  const { nx, nz } = grid;
  const columns: [number, number, number][] = [];
  for (let k = 0; k < nz; k++) {
    for (let i = 0; i < nx; i++) {
      const top = grid.top[k * nx + i];
      if (!Number.isNaN(top)) columns.push([grid.x0 + (i + 0.5) * step, grid.z0 + (k + 0.5) * step, top]);
    }
  }
  if (columns.some(([x, z]) => Math.abs(x) > 0.5 + 2 * step || Math.abs(z) > 0.5 + 2 * step)) throw new Error("sockets: a line reaches past its one cell");
  // Where it touches each edge, in runs along the edge; touching most of an edge is the line running along it, not out across it.
  const touches: { out: Direction; from: number; to: number; members: Set<number> }[] = [];
  for (const out of SIDES) {
    const across = alongOf(out);
    const touching = columns
      .map((c, i) => ({ i, t: across[0] * c[0] + across[1] * c[1], d: out[0] * c[0] + out[1] * c[1] }))
      .filter(({ d }) => d >= 0.5 - LINE_TOUCH)
      .sort((a, b) => a.t - b.t);
    if (new Set(touching.map(({ t }) => Math.round(t / step))).size * step > 0.5) continue;
    let first = 0;
    for (let j = 1; j <= touching.length; j++) {
      if (j < touching.length && touching[j].t - touching[j - 1].t <= 2 * step) continue;
      const run = touching.slice(first, j);
      first = j;
      touches.push({ out, from: run[0].t - step / 2, to: run[run.length - 1].t + step / 2, members: new Set(run.map((r) => r.i)) });
    }
  }
  // Along the line: how far each column is from one, walking from column to column across no wider gap than a gate's.
  const along = (from: number): number[] => {
    const far = new Array<number>(columns.length).fill(Infinity);
    const done = new Array<boolean>(columns.length).fill(false);
    far[from] = 0;
    for (;;) {
      let at = -1;
      for (let i = 0; i < columns.length; i++) if (!done[i] && far[i] < Infinity && (at < 0 || far[i] < far[at])) at = i;
      if (at < 0) return far;
      done[at] = true;
      for (let next = 0; next < columns.length; next++) {
        const gap = Math.hypot(columns[at][0] - columns[next][0], columns[at][1] - columns[next][1]);
        if (!done[next] && gap <= LINE_GAP + 1e-6) far[next] = Math.min(far[next], far[at] + gap);
      }
    }
  };
  const furthest = (far: readonly number[]): number => far.reduce((best, d, i) => (d < Infinity && d > far[best] ? i : best), 0);
  const first = furthest(along(0));
  const second = furthest(along(first));
  const sockets: LineSocket[] = [];
  for (const end of [first, second]) {
    const met = touches.filter((t) => t.members.has(end));
    if (met.length === 0) continue;
    // Where it crosses an edge it touches it no wider than it is thick: at a corner, both edges; else the shortest touch holding it.
    const shortest = met.reduce((a, b) => (b.to - b.from < a.to - a.from ? b : a));
    const crossing = met.filter((t) => t.to - t.from <= LINE_THICK);
    const at = (t: (typeof touches)[number]): [number, number] => {
      const across = alongOf(t.out);
      const mid = (t.from + t.to) / 2;
      return [t.out[0] * 0.5 + across[0] * mid, t.out[1] * 0.5 + across[1] * mid];
    };
    // Where it crosses: the middle of its touch, or of both where it touches two edges at a corner.
    const points = crossing.length > 1 ? crossing.map(at) : [at(shortest)];
    const [cx, cz] = [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];
    // The way it leaves: from the line round its end to where it crosses.
    const nearby = columns.filter((c) => Math.hypot(c[0] - cx, c[1] - cz) <= LINE_REACH);
    const [mx, mz] = [nearby.reduce((sum, c) => sum + c[0], 0) / nearby.length, nearby.reduce((sum, c) => sum + c[1], 0) / nearby.length];
    const angle = Math.round(Math.atan2(cz - mz, cx - mx) / (Math.PI / 4)) * (Math.PI / 4);
    // Near a corner, at it: the corner is where a line along either edge, or across the cell, meets the next.
    const cornered = crossing.length > 1 || (Math.abs(Math.abs(cx) - 0.5) <= LINE_CORNER && Math.abs(Math.abs(cz) - 0.5) <= LINE_CORNER);
    const [x, z] = cornered ? [Math.sign(cx) * 0.5, Math.sign(cz) * 0.5] : [cx, cz];
    const out: Direction = [Math.round(Math.cos(angle)), Math.round(Math.sin(angle))];
    sockets.push({ at: [round(x), round(z)], y: round(Math.max(...nearby.map((c) => c[2]))), out, outline: lineOutlineOf(meshes, [x, z], out, step / 2) });
  }
  return sockets;
}

/**
 * A line's outline at an end: the model seen along the line, out of the piece
 * at a point, as what reaches within `LINE_TOUCH` of the end, in rows `step`
 * high, each the span across the line it fills: what the next piece's end
 * meets there.
 */
export function lineOutlineOf(meshes: Meshes, at: readonly [number, number], out: Direction, step: number): [number, number, number][] {
  const length = Math.hypot(out[0], out[1]);
  const [ux, uz] = [out[0] / length, out[1] / length];
  // Seen along the line: across it as x, height as z, and how far along toward the end as y, so a column's top is how near the end it reaches.
  const view = new THREE.Matrix4().set(-uz, 0, ux, 0, ux, 0, uz, 0, 0, 1, 0, 0, 0, 0, 0, 1);
  const seen = meshes.map((mesh) => {
    const turned = new THREE.Mesh(mesh.geometry);
    turned.matrixAutoUpdate = false;
    turned.matrixWorld.multiplyMatrices(view, mesh.matrixWorld);
    return turned;
  });
  const grid = gridOf(seen, step, 0, true);
  const end = ux * at[0] + uz * at[1];
  const rows: [number, number, number][] = [];
  for (let k = 0; k < grid.nz; k++) {
    let [from, to] = [Infinity, -Infinity];
    for (let i = 0; i < grid.nx; i++) {
      if (!(grid.top[k * grid.nx + i] >= end - LINE_TOUCH)) continue;
      // Across from the end's own point: the across axis is (−uz, ux), so the end's point lies at −uz·x + ux·z on it.
      const across = grid.x0 + (i + 0.5) * step - (-uz * at[0] + ux * at[1]);
      [from, to] = [Math.min(from, across - step / 2), Math.max(to, across + step / 2)];
    }
    if (from <= to) rows.push([round(grid.z0 + (k + 0.5) * step), round(from), round(to)]);
  }
  return rows;
}

/**
 * Whether two line ends' outlines match, within the tolerances ends join by:
 * they stand on one foot, within `meet`, and each row of one has a row of the
 * other within `meet` of its height, as wide within `LINE_AT`. So a rail on a stone base meets only rails
 * on that base, and a column a column: variants never join each other.
 */
function outlinesMatch(a: LineSocket["outline"], b: LineSocket["outline"], meet: number): boolean {
  const width = ([, from, to]: readonly [number, number, number]): number => to - from;
  // A row no wider than a bar is a bar ending at the edge, not a rail, a plinth or a column.
  const covered = (p: LineSocket["outline"], q: LineSocket["outline"]): boolean =>
    p.every((row) => width(row) <= LINE_BAR || q.some((other) => within(row[0], other[0], meet) && Math.abs(width(row) - width(other)) <= LINE_AT));
  // And both stand on one foot: a line raised to meet another's top is not the same line.
  const foot = (rows: LineSocket["outline"]): number => Math.min(...rows.map(([y]) => y));
  return a.length > 0 && b.length > 0 && within(foot(a), foot(b), meet) && covered(a, b) && covered(b, a);
}

/** How wide a bar is, at most, crossing a line's end: the iron fences' bars and their tips, two bent together where a fence is broken. */
const LINE_BAR = 0.1;

/** The widest gap a line runs on across: a gate's opening, the Graveyard Kit's iron gate between its posts the widest. */
const LINE_GAP = 0.6;
/** How thick the thickest line is, where it crosses an edge: a large hedge. */
const LINE_THICK = 0.45;
/** How near its cell's edge a line's column is to touch it. */
const LINE_TOUCH = 0.075;
/** How near a corner an end is to be at it: nearer than a line runs inside the edge it hugs (the Graveyard Kit's stone walls run a tenth of a cell inside theirs). */
const LINE_CORNER = 0.075;
/** How far round its end the way a line leaves and its height are read. */
const LINE_REACH = 0.2;

const round = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** Where a piece is put: its turns (a quarter each, anticlockwise seen from above, taking +x to −z), whether it is mirrored across z first, and where its origin goes. */
export interface Put {
  turn: number;
  mirror: boolean;
  x: number;
  y: number;
  z: number;
}

/** A point of a piece's frame on the ground, where a put takes it, without its move. */
function turned(p: readonly [number, number], put: Put): [number, number] {
  let [x, z] = [p[0], put.mirror ? -p[1] : p[1]];
  for (let t = 0; t < ((put.turn % 4) + 4) % 4; t++) [x, z] = [z, -x];
  return [x + 0, z + 0];
}

/** A way's socket where a put takes it: its cell, its way out and its stretches in the world. */
export function putWaySocket(socket: WaySocket, put: Put): WaySocket {
  const out = turned(socket.out, put);
  const cellAt = turned(socket.cell, put);
  const cell: Direction = [cellAt[0] + put.x, cellAt[1] + put.z];
  const along = alongOf(socket.out);
  const newAlong = alongOf(out);
  const stretches = socket.stretches
    .map((s) => {
      const [a, b] = [turned([along[0] * s.from, along[1] * s.from], put), turned([along[0] * s.to, along[1] * s.to], put)];
      const [ta, tb] = [a[0] * newAlong[0] + a[1] * newAlong[1], b[0] * newAlong[0] + b[1] * newAlong[1]];
      return { ...s, from: Math.min(ta, tb), to: Math.max(ta, tb), y: s.y + put.y };
    })
    .sort((a, b) => a.from - b.from);
  return { cell, out, stretches };
}

/** A line's socket where a put takes it. */
export function putLineSocket(socket: LineSocket, put: Put): LineSocket {
  const at = turned(socket.at, put);
  return { at: [at[0] + put.x, at[1] + put.z], y: socket.y + put.y, out: turned(socket.out, put), outline: socket.outline.map(([y, from, to]) => [y + put.y, from, to] as const) };
}

/** Whether a socket is open: one stretch across its whole side, as level ground or a landing offers. */
export function isOpen(socket: WaySocket): boolean {
  return socket.stretches.length === 1 && socket.stretches[0].from <= -0.5 + ALONG && socket.stretches[0].to >= 0.5 - ALONG;
}

/** Whether two heights lie within a distance, a float's rounding aside: heights are kept to the millimetre. */
const within = (a: number, b: number, distance: number): boolean => Math.abs(a - b) <= distance + 1e-9;

/** Whether two way sockets, where they are put, face each other across one side: the cell one leaves by is the other's, each leaving toward the other. */
export function facing(a: WaySocket, b: WaySocket): boolean {
  const near = (p: number, q: number): boolean => Math.abs(p - q) < 1e-6;
  return near(a.cell[0] + a.out[0], b.cell[0]) && near(a.cell[1] + a.out[1], b.cell[1]) && a.out[0] === -b.out[0] && a.out[1] === -b.out[1];
}

/**
 * Whether two way sockets facing each other join, their heights `meet` apart
 * at most (the lip a walker rides over): their stretches meet at one height, sunk where the
 * other's is, or one is open and the other's all lie at its height, none sunk
 * (a track's bed never runs out into a field's side).
 */
export function waysJoin(a: WaySocket, b: WaySocket, meet: number): boolean {
  if (!facing(a, b)) return false;
  const level = (open: WaySocket, other: WaySocket): boolean => isOpen(open) && other.stretches.every((s) => s.sunk !== true && within(s.y, open.stretches[0].y, meet));
  if (level(a, b) || level(b, a)) return true;
  return (
    a.stretches.length === b.stretches.length &&
    a.stretches.every((s, i) => {
      const t = b.stretches[i];
      return Math.abs(s.from - t.from) <= ALONG && Math.abs(s.to - t.to) <= ALONG && within(s.y, t.y, meet) && s.sunk === t.sunk;
    })
  );
}

/** Whether two line sockets join: their ends meet at one height, `meet` apart at most, the line running on, straight or turning, and their outlines match. */
export function linesJoin(a: LineSocket, b: LineSocket, meet: number): boolean {
  // Leaving opposite ways, or turning at most a right angle: two lines heading the same way are side by side, not one after the other.
  const turn = a.out[0] * b.out[0] + a.out[1] * b.out[1];
  return Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) <= LINE_AT && within(a.y, b.y, meet) && turn <= 0 && outlinesMatch(a.outline, b.outline, meet);
}

/** How far along a side beside a stretch a bank is looked for. */
const BANK = 0.15;

/** How far across its cell a support's top reaches, each way: all of it, but for the bevels at its edges. */
const COVERED = 0.9;
/** How near each corner of its cell a support's top reaches: a quarter of the cell, as a post at the corner does. */
const CORNER = 0.25;

/** What a support holds up: how high its top stands above its foot, and where its foot is in its own frame. */
export interface Support {
  height: number;
  foot: number;
}

/**
 * What a piece holds up, or null where it holds up nothing: a support is a
 * solid piece in one cell whose top, the drawn surface within `meet` of its
 * highest (what a walker steps across), reaches across its whole cell and to
 * each of its corners, so what is laid on it rests at its corners and can't
 * tip: a block, a plinth, a rock's rough top, a frame of posts. Its stand-ins
 * reach down to its foot, where the ground holds it. A post, a lamppost or a
 * tree has a top in the middle only, and a curved wall doesn't reach every
 * corner: neither holds anything up.
 */
export function supportOf(meshes: Meshes, shapes: readonly Shape[], step: number, meet: number): Support | null {
  if (shapes.length === 0) return null;
  const grid = gridOf(meshes, step, 0, true);
  const cells = cellsOf(grid);
  if (cells.length !== 1 || cells[0][0] !== 0 || cells[0][1] !== 0) return null;
  const met = shapesGrid(shapes, grid);
  let footed = false;
  for (let at = 0; at < met.bottom.length; at++) if (met.bottom[at] - grid.base <= step) footed = true;
  if (!footed) return null;
  const inCell: number[] = [];
  let top = -Infinity;
  for (let k = 0; k < grid.nz; k++) {
    for (let i = 0; i < grid.nx; i++) {
      const [x, z] = [grid.x0 + (i + 0.5) * step, grid.z0 + (k + 0.5) * step];
      if (Math.abs(x) > 0.5 || Math.abs(z) > 0.5 || Number.isNaN(grid.top[k * grid.nx + i])) continue;
      inCell.push(k * grid.nx + i);
      top = Math.max(top, grid.top[k * grid.nx + i]);
    }
  }
  const corners = new Set<number>();
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const at of inCell) {
    if (grid.top[at] < top - meet) continue;
    const [x, z] = [grid.x0 + ((at % grid.nx) + 0.5) * step, grid.z0 + (Math.floor(at / grid.nx) + 0.5) * step];
    if (Math.abs(Math.abs(x) - 0.5) <= CORNER && Math.abs(Math.abs(z) - 0.5) <= CORNER) corners.add((x < 0 ? 0 : 1) + (z < 0 ? 0 : 2));
    [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
  }
  if (corners.size < 4 || x1 - x0 + step < COVERED || z1 - z0 + step < COVERED) return null;
  return { height: top - grid.base, foot: grid.base };
}
