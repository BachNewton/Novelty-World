import { SHAPES, turnColumn } from "./shapes";
import { SHAPE_STUDS } from "./stud-catalogue";
import type { Brick } from "./types";
import { brickBox, columnKey, type Box } from "../world/world";

/**
 * How bricks hold together, pure: by their studs, as the toy's do. A brick holds on to another where one sits on the
 * other's top over a column where the lower has a stud and the upper's underside takes it, whichever of the two is
 * placed second (so a brick can hang under another by its own studs). The whole ground is studded, so a brick on it
 * holds on wherever its underside takes a stud. Every brick is connected to the ground, hold by hold: a brick goes
 * only where it holds on to the ground or to a brick connected to it, and a brick can't be removed while that would
 * cut any brick off from the ground.
 */

/** A stud column of a shape's unturned footprint, `[x, z]` from its lowest corner. */
export type Column = readonly [number, number];

/** Where a shape has studs, by the columns of its unturned footprint. */
export interface ShapeStuds {
  /** The columns with a stud on top. */
  top: readonly Column[];
  /** The columns whose underside takes a stud: flat at the base, where a slope's underside isn't. */
  bottom: readonly Column[];
}

type Placed = Pick<Brick, "shape" | "turn" | "x" | "y" | "z">;

/** The bricks shown filling any cell of a box: where a brick's neighbours are looked for. */
export type BricksIn = (box: Box) => readonly Brick[];

/**
 * The bricks a player's game holds, as the search for the ground sees them: those shown in a box, and whether every
 * brick that could fill a box is known, its chunks loaded. Past what is loaded the search can't see, so a brick
 * whose neighbours lie there counts as connected to the ground.
 */
export interface Shown {
  bricksIn: BricksIn;
  loaded: (box: Box) => boolean;
}

/** A placed brick's studs on top, or the columns its underside takes them in, as world columns (`columnKey`). */
function columns(brick: Placed, side: keyof ShapeStuds): number[] {
  const size = SHAPES[brick.shape];
  return SHAPE_STUDS[brick.shape][side].map((column) => {
    const [dx, dz] = turnColumn(column, size, brick.turn);
    return columnKey(brick.x + dx, brick.z + dz);
  });
}

/** Whether `upper` sits on `lower`'s top by a stud: over a column where `lower` has one and `upper`'s underside takes it. */
export function snapsOnto(upper: Placed, lower: Placed): boolean {
  if (upper.y !== lower.y + SHAPES[lower.shape].plates) return false;
  const studs = new Set(columns(lower, "top"));
  return columns(upper, "bottom").some((column) => studs.has(column));
}

/** Whether a brick holds on to the ground: on it, anywhere its underside takes a stud. */
export function onGround(brick: Placed): boolean {
  return brick.y === 0 && SHAPE_STUDS[brick.shape].bottom.length > 0;
}

/** The boxes a brick's holds are looked for in: the layer of cells just above it, and the one just below. */
function besideBoxes(brick: Placed): { above: Box; below: Box } {
  const box = brickBox(brick);
  return { above: { ...box, y: box.y + box.sy, sy: 1 }, below: { ...box, y: box.y - 1, sy: 1 } };
}

/** The bricks a brick holds on to: those it sits on by a stud, and those sitting on it by one. */
export function heldBy(brick: Placed, bricksIn: BricksIn): Brick[] {
  return [...holdersAbove(brick, bricksIn), ...holdersBelow(brick, bricksIn)];
}

/** The bricks sitting on a brick's top by a stud: what rests on it. */
export function holdersAbove(brick: Placed, bricksIn: BricksIn): Brick[] {
  return bricksIn(besideBoxes(brick).above).filter((other) => snapsOnto(other, brick));
}

function holdersBelow(brick: Placed, bricksIn: BricksIn): Brick[] {
  return brick.y === 0 ? [] : bricksIn(besideBoxes(brick).below).filter((other) => snapsOnto(brick, other));
}

/** Whether a brick placed as `brick` would hold on to anything: the ground, or a brick by a stud. */
export function holdsOn(brick: Placed, bricksIn: BricksIn): boolean {
  return onGround(brick) || heldBy(brick, bricksIn).length > 0;
}

/** What a search for the ground found: whether it reached it, and the bricks it reached. */
interface Reached {
  grounded: boolean;
  bricks: Brick[];
}

/**
 * Searches outward from `from` through stud holds, both ways, never through the bricks `without`, until it reaches a
 * brick on the ground or one whose neighbours lie past what is loaded. It goes down first, depth first, so in an
 * ordinary build it walks straight down to the ground; a group that never gets there it walks whole. On reaching the
 * ground the bricks it reached are all connected to it; otherwise they are every brick connected to `from`.
 */
function searchGround(from: readonly Brick[], shown: Shown, without: ReadonlySet<string>): Reached {
  const reached = new Map<string, Brick>();
  const stack: Brick[] = [];
  const visit = (brick: Brick) => {
    if (without.has(brick.id) || reached.has(brick.id)) return;
    reached.set(brick.id, brick);
    stack.push(brick);
  };
  from.forEach(visit);
  for (let brick = stack.pop(); brick !== undefined; brick = stack.pop()) {
    const { above, below } = besideBoxes(brick);
    if (onGround(brick) || !shown.loaded(above) || !shown.loaded(below)) return { grounded: true, bricks: [...reached.values()] };
    // Pushed last, the bricks below are visited first.
    holdersAbove(brick, shown.bricksIn).forEach(visit);
    holdersBelow(brick, shown.bricksIn).forEach(visit);
  }
  return { grounded: false, bricks: [...reached.values()] };
}

const NONE: ReadonlySet<string> = new Set();

/** Whether a brick placed as `brick` would be connected to the ground: on it, or holding on to a brick that is. */
export function connected(brick: Placed, shown: Shown): boolean {
  return connectedWithout([brick], shown, NONE);
}

/**
 * Whether bricks placed as `bricks`, holding together as one group, would be connected to the ground with the bricks
 * `without` gone: one of them on it, or holding on to a brick that is.
 */
export function connectedWithout(bricks: readonly Placed[], shown: Shown, without: ReadonlySet<string>): boolean {
  if (bricks.some(onGround)) return true;
  const holders = bricks.flatMap((brick) => heldBy(brick, shown.bricksIn)).filter((holder) => !without.has(holder.id));
  return holders.length > 0 && searchGround(holders, shown, without).grounded;
}

/**
 * The bricks that removing `brick` would cut off from the ground: each brick holding on to it is searched from,
 * without it, until the ground is found or its group is walked whole, and a group already found either way isn't
 * searched again. A brick that was itself cut off from the ground before cuts nothing grounded off, so a floating
 * group can always be taken apart.
 */
export function cutOffWithout(brick: Brick, shown: Shown): Brick[] {
  return cutOffWithoutAll([brick], shown);
}

/** The bricks that removing every brick of `bricks` at once would cut off from the ground, as `cutOffWithout` finds them. */
export function cutOffWithoutAll(bricks: readonly Brick[], shown: Shown): Brick[] {
  const gone = new Set(bricks.map((brick) => brick.id));
  const decided = new Set<string>();
  const cut: Brick[] = [];
  for (const start of bricks.flatMap((brick) => heldBy(brick, shown.bricksIn))) {
    if (gone.has(start.id) || decided.has(start.id)) continue;
    const { grounded, bricks: group } = searchGround([start], shown, gone);
    for (const b of group) decided.add(b.id);
    if (!grounded) cut.push(...group);
  }
  if (cut.length === 0 || !searchGround(bricks, shown, NONE).grounded) return [];
  return cut;
}

/** The bricks of `bricks` not connected to the ground, all of them known. */
export function floating(bricks: readonly Brick[], bricksIn: BricksIn): Brick[] {
  const shown: Shown = { bricksIn, loaded: () => true };
  const decided = new Set<string>();
  const found: Brick[] = [];
  for (const start of bricks) {
    if (decided.has(start.id)) continue;
    const { grounded, bricks: group } = searchGround([start], shown, NONE);
    for (const b of group) decided.add(b.id);
    if (!grounded) found.push(...group);
  }
  return found;
}
