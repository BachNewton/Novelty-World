import { MAX_PIECE, type CarriedPiece } from "../protocol";
import { chooseRanked, nextTurn, rankedAgainst, type Aimed } from "./building";
import { brickCells, turnedSize } from "./shapes";
import { connectedWithout, cutOffWithoutAll, holdersAbove, type Shown } from "./studs";
import type { Brick, Cell, Turn } from "./types";
import { boundsOf, brickBox, bricksOverlap, type Box } from "../world/world";

/**
 * Lifting a piece and setting it down elsewhere, pure. A piece is a brick grabbed and everything resting on it, up
 * and up, with whatever would be left holding on to nothing once it is gone; it moves whole, turned about its own
 * middle in quarter turns, and lands only where it is connected to the ground as a single brick would be.
 */

/** What grabbing a brick lifts: its piece, or a refusal and the bricks to flash for it. */
export type Lift = { piece: Brick[] } | { refused: "too-big" | "unloaded"; flash: Brick[] };

/**
 * The piece grabbing `grabbed` lifts: it, every brick sitting on it by a stud, every brick sitting on those, and so
 * on up, a brick resting on the piece and on bricks outside it coming too; then every brick that lifting those would
 * cut off from the ground (a brick hanging under the piece's edge, and what hangs from that), with everything resting
 * on them, until the piece cuts nothing off. So the world left behind is connected as it was. Refused when the piece
 * grows past `MAX_PIECE`, or reaches past what is loaded, where what rests on it can't be seen; the grabbed brick
 * flashes.
 */
export function liftPiece(grabbed: Brick, shown: Shown): Lift {
  const piece = new Map<string, Brick>();
  const rising: Brick[] = [];
  const take = (brick: Brick) => {
    if (piece.has(brick.id)) return;
    piece.set(brick.id, brick);
    rising.push(brick);
  };
  take(grabbed);
  for (;;) {
    for (let brick = rising.pop(); brick !== undefined; brick = rising.pop()) {
      const box = brickBox(brick);
      if (!shown.loaded({ ...box, y: box.y + box.sy, sy: 1 })) return { refused: "unloaded", flash: [grabbed] };
      holdersAbove(brick, shown.bricksIn).forEach(take);
      if (piece.size > MAX_PIECE) return { refused: "too-big", flash: [grabbed] };
    }
    const cut = cutOffWithoutAll([...piece.values()], shown);
    if (cut.length === 0) return { piece: [...piece.values()] };
    cut.forEach(take);
  }
}

/**
 * A brick turned `turn` quarter turns about the stud corner (`x`, `z`), anticlockwise seen from above as a brick
 * turns: its footprint turns about that corner, and the brick turns with it.
 */
export function turnedAbout(brick: Brick, turn: Turn, x: number, z: number): Brick {
  let turned = brick;
  for (let i = 0; i < turn; i++) {
    const size = turnedSize(turned);
    turned = { ...turned, x: x + (turned.z - z), z: z - (turned.x + size.x - x), turn: nextTurn(turned.turn) };
  }
  return turned;
}

/**
 * The piece's bricks where a carry puts them: each turned `carry.turn` quarter turns about the grabbed brick's corner,
 * then moved by `carry.offset`. Both ends work it out from the grabbed brick, so a carry travels as a few numbers.
 */
export function carried(piece: readonly Brick[], grabbed: Brick, carry: Omit<CarriedPiece, "grabbed">): Brick[] {
  return shifted(
    piece.map((brick) => turnedAbout(brick, carry.turn, grabbed.x, grabbed.z)),
    carry.offset,
  );
}

/** Bricks moved by `offset`, unturned. */
export function shifted(bricks: readonly Brick[], offset: Cell): Brick[] {
  return bricks.map((brick) => ({ ...brick, x: brick.x + offset.x, y: brick.y + offset.y, z: brick.z + offset.z }));
}

/** Whether a carry leaves every brick where it was: dropping a piece back where it was lifted from. */
export function isStill(carry: Omit<CarriedPiece, "grabbed">): boolean {
  return carry.turn === 0 && carry.offset.x === 0 && carry.offset.y === 0 && carry.offset.z === 0;
}

/** A piece turned one way, laid out for landing: its bricks turned in place, the box round them and the cells they fill. */
export interface Layout {
  turn: Turn;
  bricks: Brick[];
  box: Box;
  /** Every cell a brick of it fills, as `x,y,z`. */
  cells: Set<string>;
}

const key = (cell: Cell) => `${cell.x},${cell.y},${cell.z}`;

export function layoutOf(piece: readonly Brick[], grabbed: Brick, turn: Turn): Layout {
  const bricks = carried(piece, grabbed, { turn, offset: { x: 0, y: 0, z: 0 } });
  return { turn, bricks, box: boundsOf(bricks), cells: new Set(bricks.flatMap(brickCells).map(key)) };
}

/**
 * Whether a piece may land as `moved`, its bricks `pieceIds` lifted from where they were: never below the ground,
 * never into a brick outside the piece, and connected to the ground with the piece gone from where it was, as a
 * single brick is. Its own bricks hold together as they did, so one holding on is the piece holding on.
 */
export function landsAt(moved: readonly Brick[], pieceIds: ReadonlySet<string>, shown: Shown): boolean {
  if (moved.some((brick) => brick.y < 0)) return false;
  const outside = (bricks: readonly Brick[]) => bricks.filter((brick) => !pieceIds.has(brick.id));
  if (outside(shown.bricksIn(boundsOf(moved))).length > 0) {
    for (const brick of moved) if (outside(shown.bricksIn(brickBox(brick))).some((other) => bricksOverlap(other, brick))) return false;
  }
  return connectedWithout(moved, shown, pieceIds);
}

/**
 * How many of the best-ranked places a landing tries: as many as a single brick's ghost has at most, so a pointer
 * where no place is found costs a bounded search, however big the piece.
 */
export const LANDINGS_TRIED = 64;

/**
 * Where a carried piece would land, laid out as `layout`, against the face aimed at: as a single brick's ghost lands,
 * the piece's box laid against the face so that a brick of it fills the stud cell aimed at, the best-ranked place
 * `landsAt` allows, and the carry last shown (`last`) kept while it is nearly as good. `allows` answers `landsAt` for
 * a carry, and may remember its answers while the world stays as it is. Null where it can't land.
 */
export function landing(
  aimed: Aimed,
  layout: Layout,
  shown: Shown,
  allows: (offset: Cell) => boolean,
  last: Omit<CarriedPiece, "grabbed"> | null,
): Omit<CarriedPiece, "grabbed"> | null {
  const { box, cells, turn } = layout;
  const ranked = rankedAgainst(aimed, { x: box.sx, y: box.sy, z: box.sz }, shown.bricksIn, (corner, grabbed) =>
    cells.has(key({ x: grabbed.x - corner.x + box.x, y: grabbed.y - corner.y + box.y, z: grabbed.z - corner.z + box.z })),
  ).slice(0, LANDINGS_TRIED);
  const offset = (corner: Cell): Cell => ({ x: corner.x - box.x, y: corner.y - box.y, z: corner.z - box.z });
  const chosen = chooseRanked(
    ranked,
    (corner) => allows(offset(corner)),
    (corner) => {
      if (last?.turn !== turn) return false;
      const at = offset(corner);
      return at.x === last.offset.x && at.y === last.offset.y && at.z === last.offset.z;
    },
  );
  return chosen === null ? null : { turn, offset: offset(chosen) };
}
