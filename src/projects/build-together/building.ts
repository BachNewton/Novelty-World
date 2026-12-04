import { placementAgainst, type Vec3 } from "./grid";
import { bodyOverlapsCells, type Body } from "./physics";
import type { GhostBrick } from "./protocol";
import { brickCells } from "./shapes";
import { holdsOn, type BricksIn } from "./studs";
import type { Brick, Turn } from "./types";
import { brickBox, bricksOverlap } from "./world";

/**
 * Where a held brick would go, pure: against the face a player aims at, within their reach, never below the ground,
 * never into a brick already there, never floating, holding on to nothing by its studs, and, on foot, never where it
 * would trap them.
 */

/** How far a player on foot reaches from their eyes, in world units: about six studs, as a block game's arm. */
export const PLAY_REACH = 5;
/** How far a Design camera reaches: as far as a builder can sensibly see a brick. */
export const DESIGN_REACH = 160;

/** The brick in hand: its shape, its quarter turns and its colour. */
export type Held = Pick<Brick, "shape" | "turn" | "color">;

/** What a ray from the eye met: a brick (by id) or the ground, the point, the face's outward normal, and how far. */
export interface Aimed {
  brick: string | null;
  point: Vec3;
  normal: Vec3;
  distance: number;
}

/** Where a ray from `eye` along the unit vector `direction` meets the ground, within `reach`, or null. */
export function groundHit(eye: Vec3, direction: Vec3, reach: number): Aimed | null {
  if (direction.y >= 0 || eye.y <= 0) return null;
  const distance = -eye.y / direction.y;
  if (distance > reach) return null;
  return { brick: null, point: { x: eye.x + direction.x * distance, y: 0, z: eye.z + direction.z * distance }, normal: { x: 0, y: 1, z: 0 }, distance };
}

/** The nearer of a brick hit and a ground hit. */
export function nearer(a: Aimed | null, b: Aimed | null): Aimed | null {
  if (a === null) return b;
  if (b === null) return a;
  return a.distance <= b.distance ? a : b;
}

/**
 * The brick the held one would be, laid against the aimed face, or null where none can go: below the ground, into
 * a brick shown (`bricksIn`), where it would hold on to nothing, or, for a player on foot (`body`), where it would
 * fill a cell their body is in.
 */
export function ghostAt(aimed: Aimed, held: Held, body: Pick<Body, "x" | "y" | "z"> | null, bricksIn: BricksIn): GhostBrick | null {
  const cell = placementAgainst(aimed.point, aimed.normal, held.shape, held.turn);
  if (cell.y < 0) return null;
  const ghost: GhostBrick = { ...held, ...cell };
  if (body !== null && bodyOverlapsCells(body, brickCells({ ...ghost, id: "" }))) return null;
  if (bricksIn(brickBox(ghost)).some((brick) => bricksOverlap(brick, ghost))) return null;
  return holdsOn(ghost, bricksIn) ? ghost : null;
}

const NEXT_TURN: Record<Turn, Turn> = { 0: 1, 1: 2, 2: 3, 3: 0 };

export function nextTurn(turn: Turn): Turn {
  return NEXT_TURN[turn];
}
