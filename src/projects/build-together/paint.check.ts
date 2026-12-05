import { describe, expect, it } from "vitest";
import { BRUSH_SIZES, stampsBetween, type GroundCell } from "./paint";

describe("a stroke dragged between two cells", () => {
  const moves: [GroundCell, GroundCell][] = [
    [{ x: 0, z: 0 }, { x: 0, z: 0 }],
    [{ x: 0, z: 0 }, { x: 1, z: 0 }],
    [{ x: 0, z: 0 }, { x: 37, z: 5 }],
    [{ x: -3, z: 10 }, { x: -90, z: -71 }],
    [{ x: 4, z: -4 }, { x: -4, z: 300 }],
  ];

  it("steps at most half the brush along each axis (a cell for the smallest) and ends where it was dragged to", () => {
    for (const size of BRUSH_SIZES) {
      for (const [from, to] of moves) {
        const stamps = stampsBetween(from, to, size);
        expect(stamps.at(-1) ?? from).toEqual(to);
        let last = from;
        for (const stamp of stamps) {
          expect(Math.max(Math.abs(stamp.x - last.x), Math.abs(stamp.z - last.z))).toBeLessThanOrEqual(Math.max(1, size / 2));
          expect(stamp).not.toEqual(last);
          last = stamp;
        }
      }
    }
  });
});
