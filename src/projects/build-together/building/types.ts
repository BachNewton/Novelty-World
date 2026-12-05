import type { Material } from "./material";
import type { ShapeId } from "./shapes";

/** One stud across, one plate up: the building grid. */
export interface Cell {
  x: number;
  y: number;
  z: number;
}

export type Turn = 0 | 1 | 2 | 3;

/**
 * A brick in a world. `x` and `z` are the stud cell of its turned footprint's lowest corner,
 * `y` the plate it stands on, `turn` its quarter turns about the vertical, `color` an index into the palette and
 * `material` what it is made of, solid or see-through.
 */
export interface Brick extends Cell {
  id: string;
  shape: ShapeId;
  turn: Turn;
  color: number;
  material: Material;
}
