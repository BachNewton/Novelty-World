import { describe, expect, it } from "vitest";
import { actsIn, clickRelease, keyAction, keyMove, mouseDown, padAction, wheelAction, type Action } from "./controls";

describe("Design mode's camera controls", () => {
  it("leaves the left button to the tool, and acts on a right or middle click only when it barely moved", () => {
    expect(mouseDown("design", "left", "remove")).toBe("remove");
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
    expect(wheelAction(100, "design", "first-person")).toBeNull();
    expect(wheelAction(100, "play", "first-person")).toBe("next-shape");
  });
});

describe("Play mode's third-person view", () => {
  it("is switched by the right stick's click in Play, which takes up the brush in Design", () => {
    expect(padAction("RS", "play", "place")).toBe("view");
    expect(padAction("RS", "design", "place")).toBe("brush");
  });

  it("zooms on the wheel and builds nothing, leaving the view, the mode and the menu", () => {
    expect(wheelAction(100, "play", "third-person")).toBeNull();
    const building: (Action | "slot")[] = ["place", "remove", "eyedropper", "turn", "picker", "next-shape", "next-color", "slot", "paint", "brush"];
    for (const action of building) expect(actsIn(action, "third-person")).toBe(false);
    for (const action of ["view", "mode", "menu"] as const) expect(actsIn(action, "third-person")).toBe(true);
  });
});

describe("the colour on the keyboard", () => {
  it("is moved by WASD with Alt held as by the arrows, and WASD without Alt act on nothing", () => {
    const arrows = { KeyA: "ArrowLeft", KeyD: "ArrowRight", KeyW: "ArrowUp", KeyS: "ArrowDown" };
    for (const [key, arrow] of Object.entries(arrows)) {
      expect(keyAction(key, true)).toBe(keyAction(arrow, false));
      expect(keyAction(key, false)).toBeNull();
    }
  });

  it("stops WASD walking while Alt is held, and walks again once it is let go", () => {
    expect(keyMove(new Set(["KeyW", "KeyD"]))).toEqual({ x: 1, y: 1 });
    expect(keyMove(new Set(["KeyW", "AltLeft"]))).toEqual({ x: 0, y: 0 });
    expect(keyMove(new Set(["KeyA", "AltRight"]))).toEqual({ x: 0, y: 0 });
  });
});
