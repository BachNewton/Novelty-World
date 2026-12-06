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

export type Axis = "x" | "y" | "z";

/** The axis a face mostly faces along; a slope's diagonal face counts as facing up or down. */
export function facing(normal: Vec3): Axis {
  const ax = Math.abs(normal.x);
  const ay = Math.abs(normal.y);
  const az = Math.abs(normal.z);
  if (ay >= ax && ay >= az) return "y";
  return ax >= az ? "x" : "z";
}

/**
 * Every corner cell of a brick laid against a face whose footprint covers the cell just outside it, under the
 * point. Along the way the face looks, the brick starts in that cell and reaches away from the face. Against a side
 * face it stands on the plate the point is at and slides only across the face, along the ground; against a top or
 * bottom face it slides both ways across it.
 */
export function placementsAgainst(point: Vec3, normal: Vec3, shape: ShapeId, turn: Turn): Cell[] {
  const size = turnedSize({ shape, turn });
  return cornersAgainst(point, normal, { x: size.x, y: SHAPES[shape].plates, z: size.z });
}

/** The same for any box of cells `lengths` long along each axis: a whole piece of bricks laid against the face. */
export function cornersAgainst(point: Vec3, normal: Vec3, lengths: Vec3): Cell[] {
  const beside = cellBeside(point, normal);
  const axis = facing(normal);
  const corner = (along: Axis): number[] => {
    if (along === axis) return [normal[axis] > 0 ? beside[axis] : beside[axis] - (lengths[axis] - 1)];
    if (along === "y") return [beside.y];
    const span: number[] = [];
    for (let start = beside[along] - lengths[along] + 1; start <= beside[along]; start++) span.push(start);
    return span;
  };
  const cells: Cell[] = [];
  for (const x of corner("x")) for (const z of corner("z")) for (const y of corner("y")) cells.push({ x, y, z });
  return cells;
}
