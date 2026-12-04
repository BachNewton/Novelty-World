import { PLATE, STUD, type Vec3 } from "./grid";
import type { Cell } from "./types";

/**
 * A player's body on foot, pure: a box that walks, runs, jumps and falls among the grid's filled cells, which are
 * boxes a stud across and a plate tall. Every brick counts as the cells it fills, so a slope is solid through its
 * box. Everything below plate 0 is solid: the ground is the floor.
 *
 * Each move is clipped one axis at a time against the cells it would sweep through, so a body slides along a wall
 * it meets at an angle and can never pass through a cell however far a slow frame carries it. A body on the ground
 * that is stopped by a cell steps up onto it if it is no higher than a plate.
 */

/** The body's box, in world units: slimmer than a stud, so a gap one stud wide lets it through; under two bricks, so a doorway two bricks tall does. */
export const BODY_WIDTH = 0.6;
export const BODY_HEIGHT = 1.8;
/** Where the eyes are, above the feet. */
export const EYE_HEIGHT = 1.6;
/** The highest ledge walked onto without jumping: a plate. A brick takes a jump. */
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

/** Whether a grid cell is filled by a brick. Cells below the ground needn't be answered: they always are. */
export type IsSolid = (cell: Cell) => boolean;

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
const CELL_SIZE: Record<Axis, number> = { x: STUD, y: PLATE, z: STUD };

function boxOf(at: Vec3): Aabb {
  const half = BODY_WIDTH / 2;
  return { min: { x: at.x - half, y: at.y, z: at.z - half }, max: { x: at.x + half, y: at.y + BODY_HEIGHT, z: at.z + half } };
}

function shifted(box: Aabb, axis: Axis, by: number): Aabb {
  return { min: { ...box.min, [axis]: box.min[axis] + by }, max: { ...box.max, [axis]: box.max[axis] + by } };
}

/** The cell indices a span of world space reaches along one axis, a face exactly on a cell's edge not reaching into it. */
function cellRange(axis: Axis, from: number, to: number): [number, number] {
  const size = CELL_SIZE[axis];
  return [Math.floor((from + EPSILON) / size), Math.ceil((to - EPSILON) / size) - 1];
}

function withFloor(isSolid: IsSolid): IsSolid {
  return (cell) => cell.y < 0 || isSolid(cell);
}

/** How far the box can go along `axis`, up to `by`, before it meets a filled cell. */
function clip(box: Aabb, axis: Axis, by: number, isSolid: IsSolid): number {
  if (by === 0) return 0;
  const swept: Aabb = {
    min: { ...box.min, [axis]: Math.min(box.min[axis], box.min[axis] + by) },
    max: { ...box.max, [axis]: Math.max(box.max[axis], box.max[axis] + by) },
  };
  const [x0, x1] = cellRange("x", swept.min.x, swept.max.x);
  const [y0, y1] = cellRange("y", swept.min.y, swept.max.y);
  const [z0, z1] = cellRange("z", swept.min.z, swept.max.z);
  const size = CELL_SIZE[axis];
  let allowed = by;
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        const cell = { x, y, z };
        if (!isSolid(cell)) continue;
        const low = cell[axis] * size;
        const high = low + size;
        // A cell the box already overlaps doesn't stop it: only one ahead of it does.
        if (by > 0 && low >= box.max[axis] - EPSILON) allowed = Math.min(allowed, low - box.max[axis]);
        if (by < 0 && high <= box.min[axis] + EPSILON) allowed = Math.max(allowed, high - box.min[axis]);
      }
    }
  }
  return by > 0 ? Math.max(0, allowed) : Math.min(0, allowed);
}

function overlapping(box: Aabb, isSolid: IsSolid): Cell[] {
  const [x0, x1] = cellRange("x", box.min.x, box.max.x);
  const [y0, y1] = cellRange("y", box.min.y, box.max.y);
  const [z0, z1] = cellRange("z", box.min.z, box.max.z);
  const cells: Cell[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (isSolid({ x, y, z })) cells.push({ x, y, z });
  return cells;
}

/** The level move, x then z, from `box`: where it ends up. */
function slide(box: Aabb, dx: number, dz: number, isSolid: IsSolid): Aabb {
  const afterX = shifted(box, "x", clip(box, "x", dx, isSolid));
  return shifted(afterX, "z", clip(afterX, "z", dz, isSolid));
}

const travelled = (from: Aabb, to: Aabb) => Math.hypot(to.min.x - from.min.x, to.min.z - from.min.z);

/** One step of `dt` seconds. */
export function stepBody(body: Body, stride: Stride, dt: number, solid: IsSolid): Body {
  const isSolid = withFloor(solid);
  const start = boxOf(body);
  const dx = stride.vx * dt;
  const dz = stride.vz * dt;

  let moved = slide(start, dx, dz, isSolid);
  const blocked = travelled(start, moved) < Math.hypot(dx, dz) - EPSILON;
  if (blocked && body.onGround) {
    // Up a plate, across, and back down onto whatever is there: taken if it gets further.
    const up = clip(start, "y", STEP_HEIGHT, isSolid);
    const across = slide(shifted(start, "y", up), dx, dz, isSolid);
    const stepped = shifted(across, "y", clip(across, "y", -up, isSolid));
    if (travelled(start, stepped) > travelled(start, moved) + EPSILON) moved = stepped;
  }

  let vy = body.onGround && stride.jump ? JUMP_SPEED : body.vy;
  vy = Math.max(-MAX_FALL, vy - GRAVITY * dt);
  const dy = vy * dt;
  const rise = clip(moved, "y", dy, isSolid);
  const landed = dy < 0 && rise > dy;
  const bumped = dy > 0 && rise < dy;
  moved = shifted(moved, "y", rise);

  return {
    x: (moved.min.x + moved.max.x) / 2,
    y: moved.min.y,
    z: (moved.min.z + moved.max.z) / 2,
    vy: landed || bumped ? 0 : vy,
    onGround: landed,
  };
}

/** How far one step raised the body by stepping up a ledge: 0 for anything else, a jump or a fall moving it smoothly. */
export function steppedUp(before: Body, after: Body): number {
  return before.onGround && after.onGround && after.y > before.y ? after.y - before.y : 0;
}

/**
 * The body lifted clear of any brick it is inside (one placed where it stood, or a spot it arrived at), onto the
 * top of what it overlaps. A body already clear is returned as it is.
 */
export function freeBody(body: Body, solid: IsSolid): Body {
  const isSolid = withFloor(solid);
  let y = body.y;
  // Each pass lifts the body above at least one more cell; a column of bricks is climbed a pass a cell at most.
  for (let pass = 0; pass < 1000; pass++) {
    const cells = overlapping(boxOf({ x: body.x, y, z: body.z }), isSolid);
    if (cells.length === 0) return y === body.y ? body : { ...body, y, vy: 0, onGround: true };
    y = Math.max(...cells.map((cell) => (cell.y + 1) * PLATE));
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
