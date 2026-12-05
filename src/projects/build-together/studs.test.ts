import { describe, expect, it } from "vitest";
import type { ShapeId } from "./shapes";
import { holdsOn, strandedWithout } from "./studs";
import type { Brick, Turn } from "./types";
import { brickInBox, type Box } from "./world";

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

describe("a brick can't be removed while another holds on to it alone", () => {
  it("names the bricks it would strand, and none once they hold on elsewhere too", () => {
    const base = brick("brick-2x2", 0, 0, 0);
    const perched = brick("brick-2x2", 1, 3, 1);
    expect(strandedWithout(base, among([base, perched]))).toEqual([perched]);
    const pillar = brick("brick-1x1", 2, 0, 2);
    expect(strandedWithout(base, among([base, perched, pillar]))).toEqual([]);
  });

  it("names a brick hanging under it", () => {
    const post = brick("brick-1x1", 0, 0, 0);
    const beam = brick("brick-1x4", 0, 3, 0);
    const lamp = brick("plate-1x1", 3, 2, 0);
    expect(strandedWithout(beam, among([post, beam, lamp]))).toEqual([lamp]);
  });
});
