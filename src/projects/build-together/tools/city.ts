/**
 * A city of bricks for measuring how the game copes with a big world, pure and seeded: the same seed and brick
 * count give the same world, brick for brick and id for id. Blocks of towers, houses and parks are laid on a grid of
 * streets round the world's middle, where a player arrives, tallest there and lower further out; blocks are built in
 * order of their distance from the middle until the count is reached, so a bigger count spreads the city wider.
 *
 * Every brick obeys the game's rules as the game's own modules state them: it shares no cell with another
 * (`SpatialIndex`, the server's overlap) and holds on by a stud (`holdsOn`). A brick that would break either is left
 * out and counted, so the builders below only propose.
 */

import { CHUNK_STUDS } from "../world/chunks";
import { MATERIALS } from "../building/material";
import { colorIndex } from "../building/palette";
import { brickColumns, SHAPES, turnColumn, turnedSize, type ShapeId } from "../building/shapes";
import { SHAPE_STUDS } from "../building/stud-catalogue";
import { holdsOn, type ShapeStuds } from "../building/studs";
import type { Brick, Turn } from "../building/types";
import { SpatialIndex } from "../world/world";

const TURNS: readonly Turn[] = [0, 1, 2, 3];

/** A street's width, in studs, and a block's: a block and the street beside it are one pitch of the grid. */
const STREET = 8;
const BLOCK = 32;
const PITCH = BLOCK + STREET;
/** A pavement's width round each block, inside it. */
const PAVEMENT = 2;
/** How far the city's height falls off from the middle, in studs, for 50,000 bricks; it grows with the root of the count. */
const FALLOFF = 70;
/** The tallest tower, in storeys. */
const MAX_STOREYS = 12;

/** A seeded random number in [0, 1): mulberry32. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A version-4 UUID drawn from `next`, so a seeded world's ids repeat. */
function uuid(next: () => number): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(next() * 16).toString(16));
  hex[12] = "4";
  hex[16] = "89ab"[Math.floor(next() * 4)];
  const s = hex.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/** A rectangle of stud columns, from its lowest corner. */
interface Rect {
  x: number;
  z: number;
  w: number;
  d: number;
}

function inset(r: Rect, by: number): Rect {
  return { x: r.x + by, z: r.z + by, w: r.w - 2 * by, d: r.d - 2 * by };
}

type Placed = Pick<Brick, "shape" | "turn" | "x" | "y" | "z">;

/** A placed brick's studs on top, or the columns its underside takes them in, as `"x,z"`. */
function studColumns(brick: Placed, side: keyof ShapeStuds): string[] {
  const size = SHAPES[brick.shape];
  return SHAPE_STUDS[brick.shape][side].map((column) => {
    const [dx, dz] = turnColumn(column, size, brick.turn);
    return `${brick.x + dx},${brick.z + dz}`;
  });
}

/** What a cell of a wall's course is: wall, glass, a lintel over a doorway (laid apart, so one brick spans it), or left open. */
type Role = "wall" | "glass" | "lintel" | "gap";

type Side = "south" | "north" | "west" | "east";

const BAR_LENGTHS = [8, 6, 4, 2, 1] as const;
type BarLength = (typeof BAR_LENGTHS)[number];
const BRICK_BARS: Record<BarLength, ShapeId> = { 1: "brick-1x1", 2: "brick-1x2", 4: "brick-1x4", 6: "brick-1x6", 8: "brick-1x8" };
const PLATE_BARS: Record<BarLength, ShapeId> = { 1: "plate-1x1", 2: "plate-1x2", 4: "plate-1x4", 6: "plate-1x6", 8: "plate-1x8" };
/** Plates two and four studs wide by their length along x, unturned. */
const WIDE_PLATES: Record<2 | 4, Partial<Record<number, ShapeId>>> = {
  2: { 2: "plate-2x2", 4: "plate-2x4", 6: "plate-2x6", 8: "plate-2x8" },
  4: { 4: "plate-4x4", 6: "plate-4x6", 8: "plate-4x8" },
};
/** Roof slopes two studs deep, by their width. */
const ROOF_SLOPES: Record<number, ShapeId> = { 1: "brick-slope-1x2", 2: "brick-slope-2x2", 3: "brick-slope-2x3", 4: "brick-slope-2x4" };
/** Eaves: inverted slopes two studs deep, by their width. */
const EAVES: Record<number, ShapeId> = { 1: "brick-slope-inverted-1x2", 2: "brick-slope-inverted-2x2" };

const c = colorIndex;
const WALLS = ["White", "Light grey", "Sand", "Tan", "Dark grey", "Red", "Dark red", "Brown", "Blue", "Navy", "Teal", "Dark green", "Yellow", "Lavender", "Orange", "Black"].map(c);
const GLASS = ["Light blue", "Sky", "Black", "Yellow"].map(c);
const ROOFS = ["Dark red", "Dark grey", "Blue", "Green", "Brown", "Black", "Teal", "Purple"].map(c);
const FLOORS = ["Light grey", "Dark grey", "Sand", "White"].map(c);

export interface City {
  bricks: Brick[];
  /** Bricks the builders proposed that the rules left out. */
  refused: { overlap: number; floating: number };
}

/** Builds the city: `count` bricks, from `seed`. */
export function buildCity(count: number, seed: number): City {
  const ids = seeded(seed);
  const index = new SpatialIndex();
  const bricks: Brick[] = [];
  const refused = { overlap: 0, floating: 0 };
  let rand = seeded(seed);

  const full = () => bricks.length >= count;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)];

  /** Places a brick if it shares no cell and holds on by a stud. */
  function put(shape: ShapeId, x: number, y: number, z: number, turn: Turn, color: number): boolean {
    if (full()) return false;
    const placed = { shape, x, y, z, turn };
    if (index.overlapping(placed).length > 0) {
      refused.overlap++;
      return false;
    }
    if (!holdsOn(placed, (box) => index.inBox(box))) {
      refused.floating++;
      return false;
    }
    const brick = { id: uuid(ids), ...placed, color, material: MATERIALS.solid };
    index.add(brick);
    bricks.push(brick);
    return true;
  }

  /** Places a shape at the first turn whose placement satisfies `fits`, at the corner `x`, `z` of its turned footprint. */
  function putTurned(shape: ShapeId, x: number, y: number, z: number, color: number, fits: (placed: Placed) => boolean): void {
    const turn = TURNS.find((t) => fits({ shape, x, y, z, turn: t }));
    if (turn === undefined) throw new Error(`city: no turn of ${shape} fits at ${x},${y},${z}`);
    put(shape, x, y, z, turn, color);
  }

  /** Splits `length` into bars, the first `first` long where it fits (for a running bond), the rest mostly long. */
  function bars(length: number, first: number): BarLength[] {
    const out: BarLength[] = [];
    for (let left = length; left > 0; ) {
      const fitting = BAR_LENGTHS.filter((l) => l <= left);
      const wanted = out.length === 0 ? fitting.find((l) => l <= first) : undefined;
      const next = wanted ?? pick(fitting.slice(0, 2));
      out.push(next);
      left -= next;
    }
    return out;
  }

  /** Bars along a line from `x`, `z`, one per cell of `length`, each cell's role from `role`, at plate `y`. */
  function line(x: number, z: number, axis: "x" | "z", length: number, y: number, first: number, role: (u: number) => Role, colors: Record<Exclude<Role, "gap">, number>): void {
    for (let u = 0; u < length; ) {
      const kind = role(u);
      let end = u;
      while (end < length && role(end) === kind) end++;
      if (kind !== "gap") {
        let at = u;
        for (const len of bars(end - u, u === 0 ? first : 8)) {
          put(BRICK_BARS[len], axis === "x" ? x + at : x, y, axis === "x" ? z : z + at, axis === "x" ? 0 : 1, colors[kind]);
          at += len;
        }
      }
      u = end;
    }
  }

  /**
   * One course of bricks round a rectangle at plate `y`. Alternate courses give the corners to the other pair of
   * sides, so the corners interlock; every sixth course turns the corners with L-shaped bricks.
   */
  function course(r: Rect, y: number, n: number, role: (side: Side, u: number, length: number) => Role, colors: Record<Exclude<Role, "gap">, number>): void {
    const lCorners = n % 6 === 5 && r.w >= 5 && r.d >= 5;
    const rowsOwnCorners = n % 2 === 0;
    const xFrom = lCorners ? 2 : rowsOwnCorners ? 0 : 1;
    const zFrom = lCorners ? 2 : rowsOwnCorners ? 1 : 0;
    const first = n % 2 === 0 ? 4 : 2;
    const sides: [Side, number, number, "x" | "z", number][] = [
      ["south", r.x + xFrom, r.z, "x", r.w - 2 * xFrom],
      ["north", r.x + xFrom, r.z + r.d - 1, "x", r.w - 2 * xFrom],
      ["west", r.x, r.z + zFrom, "z", r.d - 2 * zFrom],
      ["east", r.x + r.w - 1, r.z + zFrom, "z", r.d - 2 * zFrom],
    ];
    for (const [side, x, z, axis, length] of sides) {
      const offset = axis === "x" ? xFrom : zFrom;
      const full = axis === "x" ? r.w : r.d;
      line(x, z, axis, length, y, first, (u) => role(side, u + offset, full), colors);
    }
    if (!lCorners) return;
    // Each corner's L leaves empty the column diagonally inside the corner.
    const corners: [number, number, number, number][] = [
      [r.x, r.z, r.x + 1, r.z + 1],
      [r.x + r.w - 2, r.z, r.x + r.w - 2, r.z + 1],
      [r.x, r.z + r.d - 2, r.x + 1, r.z + r.d - 2],
      [r.x + r.w - 2, r.z + r.d - 2, r.x + r.w - 2, r.z + r.d - 2],
    ];
    for (const [x, z, ex, ez] of corners) {
      putTurned("brick-corner", x, y, z, colors.wall, (p) => !brickColumns(p).some((col) => col.x === ex && col.z === ez));
    }
  }

  /** A floor of plates over a rectangle at plate `y`, in strips across it, each strip's plates reaching its walls. */
  function floor(r: Rect, y: number, color: number): void {
    for (let z = r.z; z < r.z + r.d; ) {
      const left = r.z + r.d - z;
      const width: 2 | 4 = left >= 4 && rand() < 0.6 ? 4 : 2;
      const lengths = Object.keys(WIDE_PLATES[width]).map(Number);
      const splits: number[][] = [];
      if (lengths.includes(r.w)) splits.push([r.w]);
      for (const a of lengths) if (lengths.includes(r.w - a)) splits.push([a, r.w - a]);
      if (splits.length === 0) throw new Error(`city: no floor of plates spans ${r.w} studs`);
      let x = r.x;
      for (const length of pick(splits)) {
        const shape = WIDE_PLATES[width][length];
        if (shape === undefined) throw new Error(`city: no plate ${width}×${length}`);
        put(shape, x, y, z, 0, color);
        x += length;
      }
      z += width;
    }
  }

  /** Plates covering a rectangle, a row of bars along x for each z: where a roof is capped. */
  function cap(r: Rect, y: number, color: number): void {
    for (let z = r.z; z < r.z + r.d; z++) {
      let x = r.x;
      for (const len of bars(r.w, 8)) {
        put(PLATE_BARS[len], x, y, z, 0, color);
        x += len;
      }
    }
  }

  /**
   * A ring of slopes round a rectangle at plate `y`, two studs deep and falling outward: a corner slope at each corner,
   * then slopes along each side. With `eave`, the ring is inverted slopes straddling the rectangle's edge, taking
   * their studs on it and reaching a stud outside.
   */
  function slopeRing(r: Rect, y: number, color: number, eave: boolean): void {
    const out = eave ? 1 : 0;
    const box = { x: r.x - out, z: r.z - out, w: r.w + 2 * out, d: r.d + 2 * out };
    // A roof slope's studs are on its inner row; an eave takes studs only on the row over the rectangle's edge.
    const inner = (p: Placed, xs: number[], zs: number[]) =>
      studColumns(p, eave ? "bottom" : "top").every((col) => {
        const [x, z] = col.split(",").map(Number);
        return xs.includes(x) && zs.includes(z);
      });
    const corner = eave ? "brick-slope-corner-outside-inverted-2x2" : "brick-slope-corner-outside-2x2";
    const x0 = box.x;
    const x1 = box.x + box.w - 2;
    const z0 = box.z;
    const z1 = box.z + box.d - 2;
    putTurned(corner, x0, y, z0, color, (p) => inner(p, [x0 + 1], [z0 + 1]));
    putTurned(corner, x1, y, z0, color, (p) => inner(p, [x1], [z0 + 1]));
    putTurned(corner, x0, y, z1, color, (p) => inner(p, [x0 + 1], [z1]));
    putTurned(corner, x1, y, z1, color, (p) => inner(p, [x1], [z1]));
    const pieces = eave ? EAVES : ROOF_SLOPES;
    const widths = Object.keys(pieces).map(Number).sort((a, b) => b - a);
    const along = (length: number) => {
      const out: number[] = [];
      for (let left = length; left > 0; ) {
        const w = pick(widths.filter((x) => x <= left).slice(0, 2));
        out.push(w);
        left -= w;
      }
      return out;
    };
    const span = (from: number, length: number, place: (at: number, w: number) => void) => {
      let at = from;
      for (const w of along(length)) {
        place(at, w);
        at += w;
      }
    };
    const size = (p: Placed) => turnedSize(p);
    span(x0 + 2, box.w - 4, (at, w) => {
      putTurned(pieces[w], at, y, z0, color, (p) => size(p).z === 2 && inner(p, range(at, w), [z0 + 1]));
      putTurned(pieces[w], at, y, z1, color, (p) => size(p).z === 2 && inner(p, range(at, w), [z1]));
    });
    span(z0 + 2, box.d - 4, (at, w) => {
      putTurned(pieces[w], x0, y, at, color, (p) => size(p).x === 2 && inner(p, [x0 + 1], range(at, w)));
      putTurned(pieces[w], x1, y, at, color, (p) => size(p).x === 2 && inner(p, [x1], range(at, w)));
    });
  }

  /** A hipped roof on the rectangle's walls at plate `y`: rings of slopes, each a stud in and a brick up, then a cap. */
  function hipRoof(r: Rect, y: number, color: number): void {
    let ring = r;
    let at = y;
    while (Math.min(ring.w, ring.d) >= 4) {
      slopeRing(ring, at, color, false);
      ring = inset(ring, 1);
      at += 3;
    }
    if (ring.w > 0 && ring.d > 0) cap(ring, at, color);
  }

  /** A slim column of round bricks with a plate on top: a street lamp, a mast or a post. */
  function post(x: number, y: number, z: number, height: number, color: number, top: number): void {
    for (let i = 0; i < height; i++) put("brick-1x1-round", x, y + 3 * i, z, 0, color);
    put("plate-1x1-round", x, y + 3 * height, z, 0, top);
  }

  /** A tree: a trunk two bricks tall, a plate of leaves and four corner slopes over it. */
  function tree(x: number, y: number, z: number): void {
    const leaves = pick(["Green", "Dark green", "Lime", "Olive"].map(c));
    put("brick-1x1", x, y, z, 0, c("Brown"));
    put("brick-1x1", x, y + 3, z, 0, c("Brown"));
    put("plate-4x4", x - 1, y + 6, z - 1, 0, leaves);
    slopeRing({ x: x - 1, z: z - 1, w: 4, d: 4 }, y + 7, leaves, false);
  }

  /** A bench: a plate on two bricks. */
  function bench(x: number, y: number, z: number, alongX: boolean): void {
    const dx = alongX ? 3 : 0;
    const dz = alongX ? 0 : 3;
    put("brick-1x1", x, y, z, 0, c("Dark grey"));
    put("brick-1x1", x + dx, y, z + dz, 0, c("Dark grey"));
    put("plate-1x4", x, y + 3, z, alongX ? 0 : 1, c("Brown"));
  }

  /**
   * A tower: storeys of walls with windows of glass, a floor of plates on each, set back to leave a terrace every few
   * storeys where it is wide enough, and a roof of slopes, eaves under a parapet, or a parapet alone.
   */
  function tower(rect: Rect, storeys: number): void {
    const colors = { wall: pick(WALLS), glass: pick(GLASS), lintel: 0 };
    colors.lintel = colors.wall;
    const floorColor = pick(FLOORS);
    const courses = rand() < 0.5 ? 3 : 4;
    const setbackEvery = rand() < 0.4 ? 2 + Math.floor(rand() * 3) : 0;
    const windows = (_side: Side, u: number, length: number, n: number): Role =>
      n > 0 && n < courses - 1 && u >= 2 && u < length - 2 && u % 6 >= 4 ? "glass" : "wall";
    let r = rect;
    let y = 0;
    let n = 0;
    for (let s = 0; s < storeys && !full(); s++) {
      if (s > 0 && setbackEvery > 0 && s % setbackEvery === 0 && r.w >= 12 && r.d >= 12) {
        const terrace = r;
        r = inset(r, 2);
        course(terrace, y, n, (_side, u) => (u % 3 === 2 ? "gap" : "wall"), { ...colors, wall: floorColor });
      }
      for (let k = 0; k < courses; k++) {
        course(r, y, n++, (side, u, length) => windows(side, u, length, k), colors);
        y += 3;
      }
      floor(r, y, floorColor);
      y += 1;
    }
    const roof = pick(ROOFS);
    const style = rand();
    if (style < 0.35) slopeRing(r, y, roof, false);
    else if (style < 0.7) {
      slopeRing(r, y, colors.wall, true);
      course(inset(r, -1), y + 3, n, (_side, u) => (u % 2 === 1 ? "gap" : "wall"), colors);
    } else course(r, y, n, (_side, u) => (u % 3 === 2 ? "gap" : "wall"), colors);
    if (rand() < 0.3) post(r.x + Math.floor(r.w / 2), y + 1, r.z + Math.floor(r.d / 2), 2 + Math.floor(rand() * 4), c("Light grey"), c("Red"));
  }

  /** A house: walls with a doorway and windows, under a hipped roof. */
  function house(r: Rect): void {
    const colors = { wall: pick(WALLS), glass: pick(GLASS), lintel: 0 };
    colors.lintel = colors.wall;
    const courses = 3 + Math.floor(rand() * 3);
    const doorSide = pick<Side>(["south", "north", "west", "east"]);
    const role = (side: Side, u: number, length: number, k: number): Role => {
      if (side === doorSide && k < 2 && u >= 2 && u < 4) return "gap";
      if (side === doorSide && k === 2 && u >= 1 && u < 5) return "lintel";
      return k === 1 && u >= 1 && u < length - 1 && u % 3 === 2 ? "glass" : "wall";
    };
    let y = 0;
    for (let k = 0; k < courses; k++) {
      course(r, y, k, (side, u, length) => role(side, u, length, k), colors);
      y += 3;
    }
    hipRoof(r, y, pick(ROOFS));
  }

  /** A park: lawn of plates with a path across it, trees and benches. */
  function park(plot: Rect): void {
    const lawn = pick(["Green", "Lime", "Olive"].map(c));
    const pathAt = plot.z + 12;
    for (let z = plot.z; z < plot.z + plot.d; z += 4) {
      let x = plot.x;
      for (const length of [8, 8, 8, 4]) {
        const shape = WIDE_PLATES[4][length];
        if (shape !== undefined) put(shape, x, 0, z, 0, z === pathAt ? c("Tan") : lawn);
        x += length;
      }
    }
    for (let x = plot.x + 3; x < plot.x + plot.w - 3; x += 7) {
      for (let z = plot.z + 3; z < plot.z + plot.d - 3; z += 7) {
        if (Math.abs(z - pathAt) > 3 && rand() < 0.7) tree(x, 1, z);
      }
    }
    for (let x = plot.x + 2; x < plot.x + plot.w - 6; x += 9) bench(x, 1, pathAt + (rand() < 0.5 ? 0 : 3), true);
  }

  /** A block's pavement round its edge, the street to its west and south and their crossing, and lamps. */
  function streets(bx: number, bz: number): void {
    const road = c("Dark grey");
    const pave = c("Light grey");
    // The street west of the block, x from bx − 8, and south of it, z from bz − 8, with the crossing at their corner.
    for (const [x, z, w, d] of [
      [bx - STREET, bz - STREET, STREET, BLOCK + STREET],
      [bx, bz - STREET, BLOCK, STREET],
    ]) {
      for (let px = x; px < x + w; px += w === STREET ? 4 : 8) {
        for (let pz = z; pz < z + d; pz += w === STREET ? 8 : 4) put(w === STREET ? "plate-4x8" : "plate-4x8", px, 0, pz, w === STREET ? 1 : 0, road);
      }
    }
    for (const z of [bz, bz + BLOCK - PAVEMENT]) for (let x = bx; x < bx + BLOCK; x += 8) put("plate-2x8", x, 0, z, 0, pave);
    for (const x of [bx, bx + BLOCK - PAVEMENT]) for (let z = bz + PAVEMENT; z < bz + BLOCK - PAVEMENT; z += 8) put(z + 8 > bz + BLOCK - PAVEMENT ? "plate-2x4" : "plate-2x8", x, 0, z, 1, pave);
    for (const [x, z] of [
      [bx, bz],
      [bx + BLOCK - 1, bz],
      [bx, bz + BLOCK - 1],
      [bx + BLOCK - 1, bz + BLOCK - 1],
    ]) {
      post(x, 1, z, 3, c("Black"), c("Yellow"));
    }
  }

  /** How tall the city stands at a distance from the middle, from 1 there to nothing far out. */
  const falloff = FALLOFF * Math.sqrt(count / 50_000);
  const height = (distance: number) => Math.exp(-((distance / falloff) ** 2));

  /** A block of the grid: its pavement and streets, then towers, houses or a park by how central it is. */
  function block(i: number, j: number): void {
    rand = seeded(seed * 1_000_003 + (i + 5000) * 10_007 + (j + 5000));
    const bx = i * PITCH + STREET / 2;
    const bz = j * PITCH + STREET / 2;
    streets(bx, bz);
    const plot = { x: bx + PAVEMENT, z: bz + PAVEMENT, w: BLOCK - 2 * PAVEMENT, d: BLOCK - 2 * PAVEMENT };
    const h = height(Math.hypot(bx + BLOCK / 2, bz + BLOCK / 2));
    const central = Math.abs(i + 0.5) < 1 && Math.abs(j + 0.5) < 1;
    if (!central && rand() < 0.12) return park(plot);
    const storeys = () => Math.max(1, Math.round(MAX_STOREYS * h * (0.55 + 0.9 * rand())));
    const even = (from: number, to: number) => from + 2 * Math.floor(rand() * ((to - from) / 2 + 1));
    if (h > 0.25 || (h > 0.08 && rand() < 0.5)) {
      const layout = rand();
      if (layout < 0.5) {
        // Four towers, one to each quarter of the plot.
        for (const [qx, qz] of [[0, 0], [14, 0], [0, 14], [14, 14]]) {
          const w = even(8, 12);
          const d = even(8, 12);
          tower({ x: plot.x + qx + 1 + Math.floor(rand() * (13 - w)), z: plot.z + qz + 1 + Math.floor(rand() * (13 - d)), w, d }, storeys());
        }
      } else if (layout < 0.8) {
        // Two long towers side by side.
        for (const qz of [0, 14]) tower({ x: plot.x + 1 + Math.floor(rand() * 4), z: plot.z + qz + 1, w: even(14, 16), d: 12 }, storeys());
      } else {
        // One wide tower on a square of its own.
        cap({ x: plot.x, z: plot.z, w: plot.w, d: 4 }, 0, c("Sand"));
        tower({ x: plot.x + 6, z: plot.z + 6, w: 16, d: 16 }, storeys() + 2);
      }
    } else {
      // Houses, three by three, some lots left as gardens and more of them empty further out.
      const houses = Math.min(1, 0.15 + 4 * h);
      for (const qx of [0, 9, 18]) {
        for (const qz of [0, 9, 18]) {
          if (rand() > houses) continue;
          if (rand() < 0.2) {
            tree(plot.x + qx + 4, 0, plot.z + qz + 4);
            continue;
          }
          const w = even(6, 8);
          const d = even(6, 8);
          house({ x: plot.x + qx + Math.floor(rand() * (10 - w)), z: plot.z + qz + Math.floor(rand() * (10 - d)), w, d });
        }
      }
    }
  }

  // Blocks in order of their distance from the middle, until the count is reached.
  const reach = Math.ceil(Math.sqrt(count / 40) / 2) + 4;
  const order: [number, number][] = [];
  for (let i = -reach; i < reach; i++) for (let j = -reach; j < reach; j++) order.push([i, j]);
  const distance = ([i, j]: [number, number]) => Math.hypot(i + 0.5, j + 0.5);
  order.sort((a, b) => distance(a) - distance(b) || a[0] - b[0] || a[1] - b[1]);
  for (const [i, j] of order) {
    if (full()) break;
    block(i, j);
  }
  if (!full()) throw new Error(`city: the grid filled with ${bricks.length} of ${count} bricks`);
  return { bricks, refused };
}

function range(from: number, length: number): number[] {
  return Array.from({ length }, (_, i) => from + i);
}

/** The chunk size, re-exported for the CLI's reports. */
export { CHUNK_STUDS };
