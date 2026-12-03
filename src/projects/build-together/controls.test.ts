import { describe, expect, it } from "vitest";
import { mouseDown, rightRelease } from "./controls";

describe("the right mouse button in Design mode", () => {
  it("looks round when dragged and removes only when clicked, while the left uses the tool", () => {
    expect(mouseDown("design", "right", "place")).toBeNull();
    expect(rightRelease({ x: 100, y: 100 }, { x: 103, y: 98 })).toBe("remove");
    expect(rightRelease({ x: 100, y: 100 }, { x: 160, y: 100 })).toBeNull();
    expect(mouseDown("design", "left", "eyedropper")).toBe("eyedropper");
  });
});
