import { PLATE, STUD, type Vec3 } from "../building/grid";
import { brickColumns, SHAPES, turnColumn, type ShapeId } from "../building/shapes";
import { SHAPE_SURFACES, SURFACE_GRID } from "./surface-catalogue";
import type { Brick, Cell } from "../building/types";

/**
 * A player's body on foot, pure: a box that walks, runs, jumps and falls among the bricks. A brick is solid through
 * the grid's cells it fills, boxes a stud across and a plate tall, but where its model doesn't fill a column (a
 * slope's sloped face, an inverted slope's underside) the column is cut finer, into sub-columns each solid only
 * where the model is, as measured into `surface-catalogue.ts`. Everything below plate 0 is solid: the ground is the
 * floor.
 *
 * Each move is clipped one axis at a time against the boxes it would sweep through, so a body slides along a wall
 * it meets at an angle and can never pass through a brick however far a slow frame carries it. A body on the ground
 * that is stopped steps up onto what stopped it if that is no higher than a plate, and is kept on the ground going
 * down by as much: so it walks up and down a plate, and up and down a slope a sub-column at a time.
 */

/** The body's box, in world units: slimmer than a stud, so a gap one stud wide lets it through; under two bricks, so a doorway two bricks tall does. */
export const BODY_WIDTH = 0.6;
export const BODY_HEIGHT = 1.8;
/** Where the eyes are, above the feet. */
export const EYE_HEIGHT = 1.6;
/** The highest ledge walked onto or off without jumping or falling: a plate. A brick takes a jump. */
export const STEP_HEIGHT = PLATE + 0.01;
export const WALK_SPEED = 4.3;
export const RUN_SPEED = 6.5;
export const GRAVITY = 26;
/** Enough to land on a brick, short of a brick and a plate. */
export const JUMP_HEIGHT = 1.15;
export const JUMP_SPEED = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
const MAX_FALL = 40;
/** Overlaps thinner than this are touching, not overlapping: a body resting on a face stays clear of it. */
const EPSILON = 1e-6;

/** A body: its feet's middle, in world units, how fast it rises, and whether it stands on something. */
export interface Body {
  x: number;
  y: number;
  z: number;
  vy: number;
  onGround: boolean;
}

/** Heights in plates from a brick's base: one for each sub-column of a stud column (`SURFACE_GRID` × `SURFACE_GRID`, by x and then z), or one for them all. */
export type Heights = number | readonly number[];

/** Where a shape's model is solid in one column of its unturned footprint: over each sub-column, from `bottom` to `top`. */
export interface ColumnSurface {
  column: readonly [number, number];
  bottom: Heights;
  top: Heights;
}

/** The columns of a shape's unturned footprint its model doesn't fill whole. */
export type ShapeSurfaces = readonly ColumnSurface[];

/** A column of a placed brick its model doesn't fill whole: its base's plate, and each sub-column's span from it, turned as the brick is. */
interface PartColumn {
  base: number;
  bottom: readonly number[];
  top: readonly number[];
}

/** What fills a cell: the whole of it, or the column of a brick its model fills only partly. */
export type Fill = "whole" | PartColumn;

/** What fills a grid cell, if any brick does. Cells below the ground needn't be answered: they're whole. */
export type FillOf = (cell: Cell) => Fill | undefined;

/** What the player asks of the body this step: a level velocity in world units a second, and whether to jump. */
export interface Stride {
  vx: number;
  vz: number;
  jump: boolean;
}

interface Aabb {
  min: Vec3;
  max: Vec3;
}

type Axis = "x" | "y" | "z";
const SUB = STUD / SURFACE_GRID;

function boxOf(at: Vec3): Aabb {
  const half = BODY_WIDTH / 2;
  return { min: { x: at.x - half, y: at.y, z: at.z - half }, max: { x: at.x + half, y: at.y + BODY_HEIGHT, z: at.z + half } };
}

function shifted(box: Aabb, axis: Axis, by: number): Aabb {
  return { min: { ...box.min, [axis]: box.min[axis] + by }, max: { ...box.max, [axis]: box.max[axis] + by } };
}

/** The indices of cells `size` long that a span reaches, a face exactly on a cell's edge not reaching into it. */
function cellRange(size: number, from: number, to: number): [number, number] {
  return [Math.floor((from + EPSILON) / size), Math.ceil((to - EPSILON) / size) - 1];
}

const columnKey = (x: number, z: number) => `${x},${z}`;
const cellKey = (x: number, y: number, z: number) => `${x},${y},${z}`;

const asList = (heights: Heights): readonly number[] => (typeof heights === "number" ? Array<number>(SURFACE_GRID * SURFACE_GRID).fill(heights) : heights);

/** A shape's partly filled columns turned as a brick is, by their place in the turned footprint (`columnKey`); worked out once each. */
const turnedSurfaces = new Map<string, Map<string, Omit<PartColumn, "base">>>();

function surfacesOf(shape: ShapeId, turn: Brick["turn"]): Map<string, Omit<PartColumn, "base">> {
  const key = `${shape}/${turn}`;
  let turned = turnedSurfaces.get(key);
  if (turned === undefined) {
    turned = new Map();
    const grid = { x: SURFACE_GRID, z: SURFACE_GRID, plates: 0 };
    for (const surface of SHAPE_SURFACES[shape] ?? []) {
      const bottom = asList(surface.bottom);
      const top = asList(surface.top);
      const turnedBottom = Array<number>(bottom.length);
      const turnedTop = Array<number>(top.length);
      for (let i = 0; i < SURFACE_GRID; i++) {
        for (let k = 0; k < SURFACE_GRID; k++) {
          const [ti, tk] = turnColumn([i, k], grid, turn);
          turnedBottom[ti * SURFACE_GRID + tk] = bottom[i * SURFACE_GRID + k];
          turnedTop[ti * SURFACE_GRID + tk] = top[i * SURFACE_GRID + k];
        }
      }
      const [x, z] = turnColumn(surface.column, SHAPES[shape], turn);
      turned.set(columnKey(x, z), { bottom: turnedBottom, top: turnedTop });
    }
    turnedSurfaces.set(key, turned);
  }
  return turned;
}

/** What the bricks fill, as the body meets them. */
export function fillsOf(bricks: Iterable<Pick<Brick, "shape" | "turn" | "x" | "y" | "z">>): FillOf {
  const fills = new Map<string, Fill>();
  for (const brick of bricks) {
    const surfaces = surfacesOf(brick.shape, brick.turn);
    for (const column of brickColumns(brick)) {
      const surface = surfaces.get(columnKey(column.x - brick.x, column.z - brick.z));
      const fill: Fill = surface === undefined ? "whole" : { base: brick.y, ...surface };
      for (let dy = 0; dy < SHAPES[brick.shape].plates; dy++) fills.set(cellKey(column.x, brick.y + dy, column.z), fill);
    }
  }
  return (cell) => fills.get(cellKey(cell.x, cell.y, cell.z));
}

/**
 * Calls `visit` with each solid box reaching into `region` (a face exactly on its edge not reaching in): each whole
 * cell, and in a partly filled one, the part of each sub-column its brick's model fills.
 */
function eachSolid(region: Aabb, fillOf: FillOf, visit: (solid: Aabb) => void): void {
  const [x0, x1] = cellRange(STUD, region.min.x, region.max.x);
  const [y0, y1] = cellRange(PLATE, region.min.y, region.max.y);
  const [z0, z1] = cellRange(STUD, region.min.z, region.max.z);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        const fill = y < 0 ? "whole" : fillOf({ x, y, z });
        if (fill === undefined) continue;
        if (fill === "whole") {
          visit({ min: { x: x * STUD, y: y * PLATE, z: z * STUD }, max: { x: (x + 1) * STUD, y: (y + 1) * PLATE, z: (z + 1) * STUD } });
          continue;
        }
        const [i0, i1] = cellRange(SUB, region.min.x - x * STUD, region.max.x - x * STUD);
        const [k0, k1] = cellRange(SUB, region.min.z - z * STUD, region.max.z - z * STUD);
        for (let i = Math.max(0, i0); i <= Math.min(SURFACE_GRID - 1, i1); i++) {
          for (let k = Math.max(0, k0); k <= Math.min(SURFACE_GRID - 1, k1); k++) {
            const low = Math.max(y, fill.base + fill.bottom[i * SURFACE_GRID + k]) * PLATE;
            const high = Math.min(y + 1, fill.base + fill.top[i * SURFACE_GRID + k]) * PLATE;
            if (high <= low || low >= region.max.y - EPSILON || high <= region.min.y + EPSILON) continue;
            const left = x * STUD + i * SUB;
            const back = z * STUD + k * SUB;
            visit({ min: { x: left, y: low, z: back }, max: { x: left + SUB, y: high, z: back + SUB } });
          }
        }
      }
    }
  }
}

/** How far the box can go along `axis`, up to `by`, before it meets something solid. */
function clip(box: Aabb, axis: Axis, by: number, fillOf: FillOf): number {
  if (by === 0) return 0;
  const swept: Aabb = {
    min: { ...box.min, [axis]: Math.min(box.min[axis], box.min[axis] + by) },
    max: { ...box.max, [axis]: Math.max(box.max[axis], box.max[axis] + by) },
  };
  let allowed = by;
  eachSolid(swept, fillOf, (solid) => {
    // A solid the box already overlaps doesn't stop it: only one ahead of it does.
    if (by > 0 && solid.min[axis] >= box.max[axis] - EPSILON) allowed = Math.min(allowed, solid.min[axis] - box.max[axis]);
    if (by < 0 && solid.max[axis] <= box.min[axis] + EPSILON) allowed = Math.max(allowed, solid.max[axis] - box.min[axis]);
  });
  return by > 0 ? Math.max(0, allowed) : Math.min(0, allowed);
}

/** The level move, x then z, from `box`: where it ends up. */
function slide(box: Aabb, dx: number, dz: number, fillOf: FillOf): Aabb {
  const afterX = shifted(box, "x", clip(box, "x", dx, fillOf));
  return shifted(afterX, "z", clip(afterX, "z", dz, fillOf));
}

const travelled = (from: Aabb, to: Aabb) => Math.hypot(to.min.x - from.min.x, to.min.z - from.min.z);

const bodyAt = (box: Aabb, vy: number, onGround: boolean): Body => ({
  x: (box.min.x + box.max.x) / 2,
  y: box.min.y,
  z: (box.min.z + box.max.z) / 2,
  vy,
  onGround,
});

/** One step of `dt` seconds. */
export function stepBody(body: Body, stride: Stride, dt: number, fillOf: FillOf): Body {
  const start = boxOf(body);
  const dx = stride.vx * dt;
  const dz = stride.vz * dt;

  let moved = slide(start, dx, dz, fillOf);
  const blocked = travelled(start, moved) < Math.hypot(dx, dz) - EPSILON;
  if (blocked && body.onGround) {
    // Up a plate, across, and back down onto whatever is there: taken if it gets further.
    const up = clip(start, "y", STEP_HEIGHT, fillOf);
    const across = slide(shifted(start, "y", up), dx, dz, fillOf);
    const over = shifted(across, "y", clip(across, "y", -up, fillOf));
    if (travelled(start, over) > travelled(start, moved) + EPSILON) moved = over;
  }

  const jumping = body.onGround && stride.jump;
  if (body.onGround && !jumping) {
    // Kept on the ground going down a plate or a slope, as it steps up one, rather than falling off each.
    const down = clip(moved, "y", -STEP_HEIGHT, fillOf);
    if (down > -STEP_HEIGHT) return bodyAt(shifted(moved, "y", down), 0, true);
  }

  let vy = jumping ? JUMP_SPEED : body.vy;
  vy = Math.max(-MAX_FALL, vy - GRAVITY * dt);
  const dy = vy * dt;
  const rise = clip(moved, "y", dy, fillOf);
  const landed = dy < 0 && rise > dy;
  const bumped = dy > 0 && rise < dy;
  return bodyAt(shifted(moved, "y", rise), landed || bumped ? 0 : vy, landed);
}

/** How far one step raised (or, below 0, lowered) the body by stepping up or down a ledge: 0 for anything else, a jump or a fall moving it smoothly. */
export function stepped(before: Body, after: Body): number {
  return before.onGround && after.onGround ? after.y - before.y : 0;
}

/**
 * The body lifted clear of any brick it is inside (one placed where it stood, or a spot it arrived at), onto the
 * top of what it overlaps. A body already clear is returned as it is.
 */
export function freeBody(body: Body, fillOf: FillOf): Body {
  let y = body.y;
  // Each pass lifts the body above at least one more solid; a column of bricks is climbed a pass a cell at most.
  for (let pass = 0; pass < 1000; pass++) {
    let top = -Infinity;
    eachSolid(boxOf({ x: body.x, y, z: body.z }), fillOf, (solid) => {
      top = Math.max(top, solid.max.y);
    });
    if (top === -Infinity) return y === body.y ? body : { ...body, y, vy: 0, onGround: true };
    y = top;
  }
  throw new Error("build together: no room for the body above a thousand plates of bricks");
}

/** Whether a box of grid cells overlaps the body: a brick there would trap it. */
export function bodyOverlapsCells(body: Pick<Body, "x" | "y" | "z">, cells: readonly Cell[]): boolean {
  const box = boxOf(body);
  return cells.some(
    (c) =>
      c.x * STUD < box.max.x - EPSILON &&
      (c.x + 1) * STUD > box.min.x + EPSILON &&
      c.y * PLATE < box.max.y - EPSILON &&
      (c.y + 1) * PLATE > box.min.y + EPSILON &&
      c.z * STUD < box.max.z - EPSILON &&
      (c.z + 1) * STUD > box.min.z + EPSILON,
  );
}
