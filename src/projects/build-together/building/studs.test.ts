import { describe, expect, it } from "vitest";
import type { ShapeId } from "./shapes";
import { connected, cutOffWithout, holdsOn, type Shown } from "./studs";
import type { Brick, Turn } from "./types";
import { brickInBox, type Box } from "../world/world";

let ids = 0;
function brick(shape: ShapeId, x: number, y: number, z: number, turn: Turn = 0): Brick {
  return { id: `b${ids++}`, shape, turn, x, y, z, color: 0, material: 0 };
}
const among = (bricks: Brick[]) => (box: Box) => bricks.filter((b) => brickInBox(b, box));

describe("a brick holds on by its studs", () => {
  it("by a single corner stud, sitting on top or hanging under", () => {
    const below = brick("brick-2x2", 0, 0, 0);
    expect(holdsOn(brick("brick-2x2", 1, 3, 1), among([below]))).toBe(true);
    const above = brick("brick-2x2", 0, 6, 0);
    expect(holdsOn(brick("brick-2x2", 1, 3, 1), among([above]))).toBe(true);
    expect(holdsOn(brick("brick-2x2", 2, 3, 2), among([below, above]))).toBe(false);
  });

  it("not beside a brick with nothing under or over it", () => {
    const base = brick("brick-2x2", 0, 0, 0);
    const wall = brick("brick-2x2", 0, 3, 0);
    expect(holdsOn(brick("brick-2x2", 2, 3, 0), among([base, wall]))).toBe(false);
  });

  it("on a slope's studded row, not on its sloped face, however it is turned", () => {
    // Unturned, the slope's studs run along its +x column; a quarter turn puts them along its −z row.
    const slope = among([brick("brick-slope-2x2", 0, 0, 0)]);
    expect(holdsOn(brick("brick-1x1", 1, 3, 1), slope)).toBe(true);
    expect(holdsOn(brick("brick-1x1", 0, 3, 1), slope)).toBe(false);
    const turned = among([brick("brick-slope-2x2", 0, 0, 0, 1)]);
    expect(holdsOn(brick("brick-1x1", 0, 3, 0), turned)).toBe(true);
    expect(holdsOn(brick("brick-1x1", 0, 3, 1), turned)).toBe(false);
  });

  it("under an inverted slope only at its flat part", () => {
    const inverted = among([brick("brick-slope-inverted-2x2", 0, 6, 0)]);
    expect(holdsOn(brick("brick-1x1", 1, 3, 0), inverted)).toBe(true);
    expect(holdsOn(brick("brick-1x1", 0, 3, 0), inverted)).toBe(false);
  });
});

describe("every brick is connected to the ground", () => {
  const ids = (bricks: Brick[]) => bricks.map((b) => b.id).sort();
  const shown = (bricks: Brick[], loaded: (box: Box) => boolean = () => true): Shown => ({ bricksIn: among(bricks), loaded });

  /** A staircase of 2×2s up from a 1×8 on the ground, each holding the one below by a corner, and a 4×4 plate hung under the top one. */
  function staircase() {
    const base = brick("brick-1x8", 0, 0, 0);
    const steps = [brick("brick-2x2", 6, 3, 0), brick("brick-2x2", 7, 6, 1), brick("brick-2x2", 8, 9, 2), brick("brick-2x2", 9, 12, 3)];
    const plate = brick("plate-4x4", 10, 11, 4);
    return { base, steps, top: steps[3], plate, all: [base, ...steps, plate] };
  }

  it("refuses removing the bottom of a staircase, naming the whole staircase as cut off", () => {
    const { base, steps, plate, all } = staircase();
    expect(ids(cutOffWithout(base, shown(all)))).toEqual(ids([...steps, plate]));
    expect(ids(cutOffWithout(steps[0], shown(all)))).toEqual(ids([...steps.slice(1), plate]));
  });

  it("lets a group already floating be taken apart, brick by brick", () => {
    const { top, plate } = staircase();
    expect(cutOffWithout(top, shown([top, plate]))).toEqual([]);
    expect(cutOffWithout(plate, shown([top, plate]))).toEqual([]);
  });

  it("allows a removal that leaves everything held some other way", () => {
    const left = brick("brick-2x2", 0, 0, 0);
    const right = brick("brick-2x2", 2, 0, 0);
    const span = brick("brick-2x4", 0, 3, 0);
    expect(cutOffWithout(left, shown([left, right, span]))).toEqual([]);
    expect(cutOffWithout(span, shown([left, right, span]))).toEqual([]);
  });

  it("refuses a removal that cuts off a brick hanging under it", () => {
    const post = brick("brick-1x1", 0, 0, 0);
    const beam = brick("brick-1x4", 0, 3, 0);
    const lamp = brick("plate-1x1", 3, 2, 0);
    expect(cutOffWithout(beam, shown([post, beam, lamp]))).toEqual([lamp]);
    expect(ids(cutOffWithout(post, shown([post, beam, lamp])))).toEqual(ids([beam, lamp]));
  });

  it("counts a brick whose neighbours lie past what is loaded as connected", () => {
    const { base, all } = staircase();
    // Everything from x 9 on is unloaded: the third step's top reaches it.
    expect(cutOffWithout(base, shown(all, (box) => box.x + box.sx <= 9))).toEqual([]);
  });

  it("places a brick only where it holds on to something connected", () => {
    const { top, plate, all } = staircase();
    const onTop = { shape: "brick-1x1", turn: 0, x: 9, y: 15, z: 3 } as const;
    expect(connected(onTop, shown(all))).toBe(true);
    expect(connected(onTop, shown([top, plate]))).toBe(false);
  });
});
