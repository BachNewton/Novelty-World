import { cellAt, cellBeside, cornersAgainst, facing, PLATE, STUD, type Vec3 } from "./grid";
import { bodyOverlapsCells, type Body } from "../body/physics";
import type { GhostBrick } from "../protocol";
import { brickCells, brickColumns, SHAPES, turnedSize } from "./shapes";
import { connected, type BricksIn, type Shown } from "./studs";
import type { Brick, Cell, Turn } from "./types";
import { brickBox, bricksOverlap } from "../world/world";

/**
 * Where a held brick would go, pure: against the face a player aims at, within their reach, grabbing the stud they
 * aim at, never below the ground, never into a brick already there, never cut off from the ground by its studs, and,
 * on foot, never where it would trap them.
 */

/**
 * How close to the edge of the aimed brick's face, in studs, the held brick begins to be pushed outward past it.
 * On a face too narrow for it the push begins at the face's middle.
 */
export const EDGE_PUSH_FROM = 2;
/** How close to the edge, in studs, the push is whole: the held brick reaches as far out as it can and still grab the aimed stud. */
export const EDGE_PUSH_FULL = 1;
/**
 * How much nearer, in studs, another placement must be to where the aim wants the brick before the ghost leaves the
 * one it last showed, so a wobble of the aim doesn't flip it back and forth.
 */
export const STICKINESS = 0.3;

const UP: Vec3 = { x: 0, y: 1, z: 0 };

/** How far a player on foot reaches from their eyes, in world units: about six studs, as a block game's arm. */
export const PLAY_REACH = 5;
/** How far a Design camera reaches: as far as a builder can sensibly see a brick. */
export const DESIGN_REACH = 160;

/** The brick in hand: its shape, its quarter turns and its colour. */
export type Held = Pick<Brick, "shape" | "turn" | "color" | "material">;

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
 * Where the aim wants the held brick's middle along one axis across the face, in studs: on the aim point, pushed
 * outward as the aim nears an edge of the aimed brick's face (`face`, its extent along the axis), until at the edge
 * the brick reaches out as far as it goes. On the ground there is no edge, and it stays on the aim point.
 */
function wantedMiddle(at: number, length: number, face: readonly [number, number] | null): number {
  if (face === null) return at;
  const half = (face[1] - face[0]) / 2;
  const fromMiddle = at - (face[0] + face[1]) / 2;
  const toEdge = Math.max(0, half - Math.abs(fromMiddle));
  const from = Math.min(EDGE_PUSH_FROM, half);
  const full = Math.min(EDGE_PUSH_FULL, from / 2);
  const push = Math.min(1, Math.max(0, (from - toEdge) / (from - full)));
  return at + Math.sign(fromMiddle) * push * (length / 2);
}

/**
 * The brick the held one would be, laid against the aimed face, or null where none can go. Every placement that
 * grabs the stud cell just outside the face, under the aim point, is a candidate; they are ranked by how near their
 * middle is to where the aim wants it (`wantedMiddle`), and the best that `fits` is the ghost. The ghost last
 * shown (`last`) stays while it fits and is nearly as good as the best.
 */
export function ghostAt(
  aimed: Aimed,
  held: Held,
  body: Pick<Body, "x" | "y" | "z"> | null,
  shown: Shown,
  last: GhostBrick | null = null,
): GhostBrick | null {
  const size = turnedSize(held);
  const ranked = rankedAgainst(aimed, { x: size.x, y: SHAPES[held.shape].plates, z: size.z }, shown.bricksIn, (corner, grabbed) =>
    brickColumns({ ...held, ...corner }).some((column) => column.x === grabbed.x && column.z === grabbed.z),
  );
  const chosen = chooseRanked(
    ranked,
    (corner) => fits({ ...held, ...corner }, body, shown),
    (corner) => last !== null && sameGhost({ ...held, ...corner }, last),
  );
  return chosen === null ? null : { ...held, ...chosen };
}

/** A corner a box could be laid at against the aimed face, and how far its middle is from where the aim wants it, in studs. */
export interface Ranked {
  corner: Cell;
  distance: number;
}

/**
 * Every corner at which a box `size` long (studs across, plates up) laid against the aimed face `grabs` the stud cell
 * just outside the face under the aim point, nearest first to where the aim wants the box's middle: what a single
 * brick's ghost and a carried piece both land by.
 */
export function rankedAgainst(aimed: Aimed, size: Vec3, bricksIn: BricksIn, grabs: (corner: Cell, grabbed: Cell) => boolean): Ranked[] {
  const { point } = aimed;
  const target = aimedBrick(aimed, bricksIn);
  // Any face of a stud, its side as much as its top, is the brick's top at that stud.
  const onStud = target !== null && point.y > (target.y + SHAPES[target.shape].plates) * PLATE;
  const normal = onStud ? UP : aimed.normal;
  const grabbed = cellBeside(point, normal);
  const across = (["x", "z"] as const).filter((axis) => axis !== facing(normal));
  const wanted = across.map((axis) => {
    const face = target === null ? null : ([target[axis], target[axis] + turnedSize(target)[axis]] as const);
    return wantedMiddle(point[axis] / STUD, size[axis], face);
  });
  const distance = (cell: Cell) => Math.hypot(...across.map((axis, i) => cell[axis] + size[axis] / 2 - wanted[i]));
  return cornersAgainst(point, normal, size)
    .filter((corner) => grabs(corner, grabbed))
    .map((corner) => ({ corner, distance: distance(corner) }))
    .sort((a, b) => a.distance - b.distance);
}

/**
 * The best of the ranked corners that `fits`, checked lazily in rank order; the one last shown (`isLast`) stays while
 * it fits and is within `STICKINESS` of the best. Null when none fits.
 */
export function chooseRanked(ranked: readonly Ranked[], fits: (corner: Cell) => boolean, isLast: (corner: Cell) => boolean): Cell | null {
  const best = ranked.find(({ corner }) => fits(corner));
  if (best === undefined) return null;
  const kept = ranked.find(({ corner }) => isLast(corner));
  return kept !== undefined && kept.distance <= best.distance + STICKINESS && fits(kept.corner) ? kept.corner : best.corner;
}

/**
 * Whether a brick may go where `ghost` is: not below the ground, not into a brick shown, connected to the ground by
 * its studs, and, for a player on foot (`body`), not into a cell their body is in.
 */
export function fits(ghost: GhostBrick, body: Pick<Body, "x" | "y" | "z"> | null, shown: Shown): boolean {
  return (
    ghost.y >= 0 &&
    !(body !== null && bodyOverlapsCells(body, brickCells({ ...ghost, id: "" }))) &&
    !shown.bricksIn(brickBox(ghost)).some((brick) => bricksOverlap(brick, ghost)) &&
    connected(ghost, shown)
  );
}

/** The brick whose face was aimed at, found round the point (which may be on a stud, above the brick's top plate); null on the ground. */
function aimedBrick(aimed: Aimed, bricksIn: BricksIn): Brick | null {
  if (aimed.brick === null) return null;
  const at = cellAt(aimed.point);
  return bricksIn({ x: at.x - 1, y: at.y - 1, z: at.z - 1, sx: 3, sy: 3, sz: 3 }).find((brick) => brick.id === aimed.brick) ?? null;
}

function sameGhost(a: GhostBrick, b: GhostBrick): boolean {
  return a.shape === b.shape && a.turn === b.turn && a.x === b.x && a.y === b.y && a.z === b.z;
}

const NEXT_TURN: Record<Turn, Turn> = { 0: 1, 1: 2, 2: 3, 3: 0 };

export function nextTurn(turn: Turn): Turn {
  return NEXT_TURN[turn];
}
