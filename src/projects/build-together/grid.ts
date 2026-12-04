import { SHAPES, turnedSize, type ShapeId } from "./shapes";
import type { Brick, Cell, Turn } from "./types";

/**
 * The kit's models are drawn ten times their size, so the world is in metre-like units: a stud 0.8 across, a
 * plate 0.32 tall and a brick 0.96, about a block of a block game. The camera's near plane, a physics engine's
 * tolerances and a walking speed all behave at that scale, where they would need retuning at the models' own.
 */
export const MODEL_SCALE = 10;
export const STUD = 0.8;
export const PLATE = 0.32;

/** How far a point on a face is moved off it to tell the cell in front from the cell behind: past the bricks' inset, short of any feature. */
const NUDGE = STUD / 40;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Where a brick's model goes: its origin (the middle of its footprint, at its base) and its turn about +y in radians. */
export interface BrickPlacement {
  position: Vec3;
  rotationY: number;
}

type Placed = Pick<Brick, "shape" | "turn" | "x" | "y" | "z">;

/**
 * The model turns about its own origin, the middle of its footprint, so the turned footprint keeps that middle:
 * the corner cell and the turned size together put it where the footprint lies.
 */
export function brickPlacement(brick: Placed): BrickPlacement {
  const size = turnedSize(brick);
  return {
    position: { x: (brick.x + size.x / 2) * STUD, y: brick.y * PLATE, z: (brick.z + size.z / 2) * STUD },
    rotationY: (brick.turn * Math.PI) / 2,
  };
}

/** The grid cell a world point lies in. */
export function cellAt(point: Vec3): Cell {
  return { x: Math.floor(point.x / STUD), y: Math.floor(point.y / PLATE), z: Math.floor(point.z / STUD) };
}

/** The middle of a grid cell, in the world. */
export function cellCentre(cell: Cell): Vec3 {
  return { x: (cell.x + 0.5) * STUD, y: (cell.y + 0.5) * PLATE, z: (cell.z + 0.5) * STUD };
}

/** The cell just outside a face, from a point on it and its outward normal: where a brick laid against it starts. */
export function cellBeside(point: Vec3, normal: Vec3): Cell {
  return cellAt({ x: point.x + normal.x * NUDGE, y: point.y + normal.y * NUDGE, z: point.z + normal.z * NUDGE });
}

type Axis = "x" | "y" | "z";

/** The axis a face mostly faces along; a slope's diagonal face counts as facing up or down. */
function facing(normal: Vec3): Axis {
  const ax = Math.abs(normal.x);
  const ay = Math.abs(normal.y);
  const az = Math.abs(normal.z);
  if (ay >= ax && ay >= az) return "y";
  return ax >= az ? "x" : "z";
}

/**
 * The corner cell of a brick laid against a face. Along the way the face looks, the brick starts in the cell just
 * outside it and reaches away from it; across the face, its footprint is centred on the point as nearly as the
 * studs allow. A brick against a side face stands on the plate the point is at.
 */
export function placementAgainst(point: Vec3, normal: Vec3, shape: ShapeId, turn: Turn): Cell {
  const beside = cellBeside(point, normal);
  const size = turnedSize({ shape, turn });
  const plates = SHAPES[shape].plates;
  const axis = facing(normal);
  const outside: Vec3 = { x: point.x + normal.x * NUDGE, y: point.y, z: point.z + normal.z * NUDGE };
  const along = (n: number, cell: number, length: number) => (n > 0 ? cell : cell - (length - 1));
  const centred = (at: number, length: number) => Math.round(at / STUD - length / 2);
  return {
    x: axis === "x" ? along(normal.x, beside.x, size.x) : centred(outside.x, size.x),
    y: axis === "y" ? along(normal.y, beside.y, plates) : beside.y,
    z: axis === "z" ? along(normal.z, beside.z, size.z) : centred(outside.z, size.z),
  };
}
