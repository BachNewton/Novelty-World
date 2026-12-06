import { describe, expect, it } from "vitest";
import { MAX_PIECE } from "../protocol";
import type { Aimed } from "./building";
import { PLATE, STUD } from "./grid";
import { carried, isStill, landing, landsAt, layoutOf, liftPiece, shifted } from "./piece";
import { brickCells, SHAPES, type ShapeId } from "./shapes";
import type { Shown } from "./studs";
import type { Brick, Turn } from "./types";
import { brickInBox, type Box } from "../world/world";

let ids = 0;
function brick(shape: ShapeId, x: number, y: number, z: number, turn: Turn = 0): Brick {
  return { id: `b${ids++}`, shape, turn, x, y, z, color: 0, material: 0 };
}
const shown = (bricks: Brick[], loaded: (box: Box) => boolean = () => true): Shown => ({
  bricksIn: (box) => bricks.filter((b) => brickInBox(b, box)),
  loaded,
});
const idsOf = (bricks: readonly Brick[]) => bricks.map((b) => b.id).sort();
const pieceOf = (grabbed: Brick, all: Brick[]) => {
  const lift = liftPiece(grabbed, shown(all));
  if (!("piece" in lift)) throw new Error(`refused: ${lift.refused}`);
  return lift.piece;
};

/** A tower of three sections, each a 2×4 under a 2×2: A on the ground, B on A, C on B. */
function tower() {
  const a = [brick("brick-2x4", 0, 0, 0), brick("brick-2x2", 1, 3, 0)];
  const b = [brick("brick-2x4", 0, 6, 0), brick("brick-2x2", 1, 9, 0)];
  const c = [brick("brick-2x4", 0, 12, 0), brick("brick-2x2", 1, 15, 0)];
  return { a, b, c, all: [...a, ...b, ...c] };
}

describe("what grabbing a brick lifts", () => {
  it("is the brick and everything resting on it, up and up, and nothing below", () => {
    const { b, c, all } = tower();
    expect(idsOf(pieceOf(c[0], all))).toEqual(idsOf(c));
    expect(idsOf(pieceOf(b[0], all))).toEqual(idsOf([...b, ...c]));
    // Grabbed in the middle of a section, only what rests on that brick comes.
    expect(idsOf(pieceOf(c[1], all))).toEqual(idsOf([c[1]]));
  });

  it("takes a brick resting on the piece and on a brick outside it, and what rests on that", () => {
    const left = brick("brick-2x2", 0, 0, 0);
    const right = brick("brick-2x2", 4, 0, 0);
    const span = brick("brick-1x6", 0, 3, 0);
    const onSpan = brick("brick-1x1", 5, 6, 0);
    const piece = pieceOf(left, [left, right, span, onSpan]);
    expect(idsOf(piece)).toEqual(idsOf([left, span, onSpan]));
  });

  it("takes a brick hanging under the piece's edge, and what hangs from that, with nothing else holding them", () => {
    const post = brick("brick-1x1", 0, 0, 0);
    const beam = brick("brick-1x4", 0, 3, 0);
    const lamp = brick("plate-1x1", 3, 2, 0);
    const shade = brick("plate-1x1", 3, 1, 0);
    expect(idsOf(pieceOf(beam, [post, beam, lamp, shade]))).toEqual(idsOf([beam, lamp, shade]));
  });

  it("leaves a brick under the piece that is held some other way", () => {
    const post = brick("brick-1x1", 0, 0, 0);
    const beam = brick("brick-1x4", 0, 3, 0);
    // Hung under the beam's end, and standing on its own post too.
    const pillar = brick("brick-1x1", 3, 0, 0);
    expect(idsOf(pieceOf(beam, [post, beam, pillar]))).toEqual(idsOf([beam]));
  });

  it("is refused past the most a piece may be, and where what rests on it can't be seen", () => {
    const stack = Array.from({ length: MAX_PIECE + 1 }, (_, i) => brick("plate-1x1", 0, i, 0));
    const big = liftPiece(stack[0], shown(stack));
    expect(big).toEqual({ refused: "too-big", flash: [stack[0]] });
    expect("piece" in liftPiece(stack[1], shown(stack))).toBe(true);
    const { c, all } = tower();
    // Nothing above plate 15 is loaded: the top brick's top is out of sight.
    expect(liftPiece(c[0], shown(all, (box) => box.y < 18))).toEqual({ refused: "unloaded", flash: [c[0]] });
  });
});

describe("a piece turned", () => {
  it("fills the cells its bricks filled, each turned a quarter about the corner, for every shape and turn", () => {
    const cell = (x: number, y: number, z: number) => `${x},${y},${z}`;
    for (const shape of Object.keys(SHAPES) as ShapeId[]) {
      for (const turn of [0, 1, 2, 3] as const) {
        const b = brick(shape, 3, 2, -5, turn);
        const grabbed = brick("brick-1x1", 1, 0, 2);
        const [moved] = carried([b], grabbed, { turn: 1, offset: { x: 0, y: 0, z: 0 } });
        // A quarter turn anticlockwise from above about the stud corner (1, 2) takes the cell at (x, z) to (1 + (z − 2), 2 − (x − 1) − 1).
        const expected = brickCells(b).map((c) => cell(1 + (c.z - 2), c.y, 2 - (c.x - 1) - 1));
        expect(new Set(brickCells(moved).map((c) => cell(c.x, c.y, c.z)))).toEqual(new Set(expected));
      }
    }
  });
});

describe("where a carried piece lands", () => {
  const { b, c, all } = tower();
  const pieceIds = new Set(c.map((brick) => brick.id));
  const world = shown(all);

  it("on the ground, or on a brick outside the piece, and nowhere it would float", () => {
    expect(landsAt(shifted(c, { x: 10, y: -12, z: 0 }), pieceIds, world)).toBe(true);
    expect(landsAt(shifted(c, { x: 10, y: -11, z: 0 }), pieceIds, world)).toBe(false);
    // On top of its own old place it would hold on to nothing that stays.
    expect(landsAt(shifted(c, { x: 0, y: 6, z: 0 }), pieceIds, world)).toBe(false);
  });

  it("never below the ground, nor into a brick outside the piece, though into its own old place", () => {
    expect(landsAt(shifted(c, { x: 10, y: -13, z: 0 }), pieceIds, world)).toBe(false);
    expect(landsAt(shifted(c, { x: 0, y: -3, z: 0 }), pieceIds, world)).toBe(false);
    // One stud along, still on B, through where it stands now.
    expect(landsAt(shifted(c, { x: 1, y: 0, z: 0 }), pieceIds, world)).toBe(true);
  });

  it("hanging under a brick outside the piece, as a single brick may", () => {
    const shelf = brick("brick-2x4", 6, 0, 0);
    const roof = brick("brick-2x4", 6, 9, 0);
    const pillar = brick("brick-1x1", 9, 3, 0);
    const pillar2 = brick("brick-1x1", 9, 6, 0);
    const room = shown([...all, shelf, roof, pillar, pillar2]);
    // A 2×2 piece of one brick hanging under the roof's free end, held by its studs.
    const lamp = [brick("brick-2x2", 0, 0, 10)];
    expect(landsAt(shifted(lamp, { x: 6, y: 6, z: -10 }), new Set([lamp[0].id]), room)).toBe(true);
    expect(landsAt(shifted(lamp, { x: 6, y: 5, z: -10 }), new Set([lamp[0].id]), room)).toBe(false);
  });

  it("aimed at the top of the section it came off, is put back exactly where it was", () => {
    const layout = layoutOf(c, c[0], 0);
    const top = b[1];
    const aimed: Aimed = { brick: top.id, point: { x: 2 * STUD, y: 12 * PLATE, z: 1 * STUD }, normal: { x: 0, y: 1, z: 0 }, distance: 1 };
    const allows = (offset: { x: number; y: number; z: number }) => landsAt(shifted(layout.bricks, offset), pieceIds, world);
    // Aimed at B's top, the 2×4 lands on B's 2×2 where C's own bricks stand, and nothing has moved.
    const at = landing(aimed, layout, world, allows, null);
    expect(at).not.toBeNull();
    expect(at !== null && isStill(at)).toBe(true);
  });

  it("turns about its own middle, so a turned piece still lands centred where it is aimed", () => {
    const piece = [brick("brick-1x4", 0, 0, 0), brick("brick-1x1", 3, 3, 0)];
    const ids = new Set(piece.map((p) => p.id));
    const ground: Aimed = { brick: null, point: { x: 20.5 * STUD, y: 0, z: 20.5 * STUD }, normal: { x: 0, y: 1, z: 0 }, distance: 1 };
    const empty = shown([]);
    const allows = (layout: ReturnType<typeof layoutOf>) => (offset: { x: number; y: number; z: number }) =>
      landsAt(shifted(layout.bricks, offset), ids, empty);
    for (const turn of [0, 1, 2, 3] as const) {
      const layout = layoutOf(piece, piece[0], turn);
      const at = landing(ground, layout, empty, allows(layout), null);
      expect(at).not.toBeNull();
      if (at === null) continue;
      const moved = shifted(layout.bricks, at.offset);
      const xs = moved.flatMap(brickCells).map((cell) => cell.x);
      const zs = moved.flatMap(brickCells).map((cell) => cell.z);
      // The 4-stud piece's middle on the aimed stud's: within half a stud either way.
      expect(Math.abs((Math.min(...xs) + Math.max(...xs) + 1) / 2 - 20.5)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((Math.min(...zs) + Math.max(...zs) + 1) / 2 - 20.5)).toBeLessThanOrEqual(0.5);
    }
  });
});
