import { describe, expect, it } from "vitest";
import { clickRelease, mouseDown, padAction, wheelAction } from "./controls";

describe("Design mode's camera controls", () => {
  it("leaves the left button to the tool, and acts on a right or middle click only when it barely moved", () => {
    expect(mouseDown("design", "left", "eyedropper")).toBe("eyedropper");
    expect(mouseDown("design", "right", "place")).toBeNull();
    expect(mouseDown("design", "middle", "place")).toBeNull();
    expect(clickRelease("right", { x: 100, y: 100 }, { x: 103, y: 98 })).toBe("remove");
    expect(clickRelease("middle", { x: 100, y: 100 }, { x: 101, y: 101 })).toBe("eyedropper");
    expect(clickRelease("right", { x: 100, y: 100 }, { x: 160, y: 100 })).toBeNull();
    expect(clickRelease("middle", { x: 100, y: 100 }, { x: 100, y: 160 })).toBeNull();
  });

  it("zooms on the pad's triggers and the wheel without also building or changing the shape", () => {
    for (const tool of ["place", "paint"] as const) {
      expect(padAction("RT", "design", tool)).toBeNull();
      expect(padAction("LT", "design", tool)).toBeNull();
    }
    expect(padAction("RB", "design", "place")).toBe("place");
    expect(padAction("RB", "design", "paint")).toBe("paint");
    expect(padAction("LB", "design", "place")).toBe("remove");
    expect(wheelAction(100, "design")).toBeNull();
    expect(wheelAction(100, "play")).toBe("next-shape");
  });
});
