import { describe, expect, it } from "vitest";
import { MAX_COORD, MAX_STAMPS, MAX_WORLD_NAME, normalizeWorldName, parsePresence, parseRequest, parseSavedChange } from "./protocol";

const WORLD = "11111111-2222-4333-8444-555555555555";
const BRICK = { id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", shape: "brick-2x4", x: 0, y: 0, z: 0, turn: 0, color: 0, material: 1 };

const placing = (brick: unknown) => parseRequest({ op: "place", world: WORLD, brick });
const PRESENCE = {
  mode: "play",
  character: "character-a",
  position: { x: 1, y: 2, z: 3 },
  facing: 0,
  gait: "walk",
  grounded: true,
  look: { yaw: 0, pitch: 0 },
  aim: null,
  ghost: { shape: "plate-1x1", x: 0, y: 0, z: 0, turn: 0, color: 0, material: 1 },
  carry: null,
};

describe("a placed brick from a browser", () => {
  it("is rebuilt from its known fields only", () => {
    expect(placing({ ...BRICK, owner: "me", extra: { deep: true } })).toEqual({ op: "place", world: WORLD, brick: BRICK });
  });

  it("is refused when any field is out of the game's range", () => {
    for (const bad of [
      { x: 1.5 },
      { y: MAX_COORD + 1 },
      { z: "3" },
      { x: Number.NaN },
      { turn: 4 },
      { color: -1 },
      { color: 0.5 },
      { color: 999 },
      { shape: "toString" },
      { shape: "brick-3x3" },
      { id: "not-a-uuid" },
      { id: BRICK.id.toUpperCase() },
      { material: 3 },
      { material: -1 },
      { material: "see-through" },
      { material: null },
    ]) {
      expect(placing({ ...BRICK, ...bad })).toBeNull();
    }
  });
});

describe("a brick without a material", () => {
  const { material: _, ...older } = BRICK;

  it("is solid, from a browser, a saved change or a ghost, as every brick from before materials is", () => {
    expect(placing(older)).toEqual({ op: "place", world: WORLD, brick: { ...older, material: 0 } });
    expect(parseSavedChange({ seq: 3, placed: older, removed: [] })).toEqual({ seq: 3, placed: { ...older, material: 0 }, removed: [] });
    const { id: __, ...ghost } = older;
    expect(parsePresence({ ...PRESENCE, ghost })?.ghost).toEqual({ ...ghost, material: 0 });
  });
});

describe("world names", () => {
  it("are trimmed with their spaces collapsed", () => {
    expect(normalizeWorldName("  Big \t  Castle \n")).toBe("Big Castle");
  });

  it("are refused when empty, too long or holding control characters", () => {
    expect(normalizeWorldName("   ")).toBeNull();
    expect(normalizeWorldName("x".repeat(MAX_WORLD_NAME + 1))).toBeNull();
    expect(normalizeWorldName("bad\u0000name")).toBeNull();
    expect(normalizeWorldName(42)).toBeNull();
  });

  it("count characters, not UTF-16 units", () => {
    expect(normalizeWorldName("🧱".repeat(MAX_WORLD_NAME))).not.toBeNull();
  });
});

describe("a load", () => {
  it("takes only chunk names as the world files bricks under", () => {
    const load = (chunks: unknown) => parseRequest({ op: "load", world: WORLD, chunks });
    expect(load(["0,0", "-1,3", "-1,3"])).toEqual({ op: "load", world: WORLD, chunks: ["0,0", "-1,3"] });
    for (const bad of ["-0,0", "01,2", "1, 2", "1,2,3", "1.5,2", 7]) expect(load([bad])).toBeNull();
  });
});

describe("a saved change from another player", () => {
  it("is a placement, a removal of exactly one brick, or a stroke of paint", () => {
    expect(parseSavedChange({ seq: 3, paint: { color: 1, size: 1, stamps: [{ x: 0, z: 0 }] } })).not.toBeNull();
    expect(parseSavedChange({ seq: 3, paint: { color: 1, size: 5, stamps: [{ x: 0, z: 0 }] } })).toBeNull();
    expect(parseSavedChange({ seq: 3, placed: BRICK, removed: [] })).not.toBeNull();
    expect(parseSavedChange({ seq: 3, placed: null, removed: [BRICK.id] })).not.toBeNull();
    expect(parseSavedChange({ seq: 3, placed: null, removed: [] })).toBeNull();
    expect(parseSavedChange({ seq: 0, placed: BRICK, removed: [] })).toBeNull();
    expect(parseSavedChange({ seq: 3, placed: { ...BRICK, turn: 9 }, removed: [] })).toBeNull();
  });
});

describe("a stroke of paint from a browser", () => {
  const painting = (stroke: unknown) => parseRequest({ op: "paint", world: WORLD, stroke });
  const STROKE = { color: 5, size: 8, stamps: [{ x: -3, z: 40 }] };

  it("is rebuilt from its known fields only", () => {
    expect(painting({ ...STROKE, extra: 1, stamps: [{ x: -3, z: 40, y: 2 }] })).toEqual({ op: "paint", world: WORLD, stroke: STROKE });
  });

  it("is refused with a colour off the palette, a size the brush hasn't, or too few or too many squares", () => {
    for (const color of [-1, 24, 1.5]) expect(painting({ ...STROKE, color })).toBeNull();
    for (const size of [0, 3, 128, "8"]) expect(painting({ ...STROKE, size })).toBeNull();
    expect(painting({ ...STROKE, stamps: [] })).toBeNull();
    expect(painting({ ...STROKE, size: 1, stamps: Array.from({ length: MAX_STAMPS + 1 }, (_, x) => ({ x, z: 0 })) })).toBeNull();
    expect(painting({ ...STROKE, stamps: [{ x: 0.5, z: 0 }] })).toBeNull();
  });

  it("is refused when any cell of its squares is past the world's bounds, or it reaches too many chunks", () => {
    // A 2×2's extra row and column lie toward −x and −z.
    expect(painting({ ...STROKE, size: 2, stamps: [{ x: MAX_COORD, z: 1 - MAX_COORD }] })).not.toBeNull();
    expect(painting({ ...STROKE, size: 2, stamps: [{ x: -MAX_COORD, z: 0 }] })).toBeNull();
    expect(painting({ ...STROKE, size: 4, stamps: [{ x: MAX_COORD, z: 0 }] })).toBeNull();
    expect(painting({ ...STROKE, size: 1, stamps: Array.from({ length: 65 }, (_, i) => ({ x: i * 32, z: 0 })) })).toBeNull();
  });
});

describe("presence", () => {
  it("is refused with a non-finite number anywhere in it, or a gait there is no clip for", () => {
    const presence = PRESENCE;
    expect(parsePresence(presence)).toEqual(presence);
    expect(parsePresence({ ...presence, look: { yaw: Infinity, pitch: 0 } })).toBeNull();
    expect(parsePresence({ ...presence, aim: { x: 0, y: Number.NaN, z: 0 } })).toBeNull();
    expect(parsePresence({ ...presence, gait: "fly" })).toBeNull();
  });

  it("carries nothing from the live site's older clients, which send no carry", () => {
    const { carry: _, ...older } = PRESENCE;
    expect(parsePresence(older)?.carry).toBeNull();
    const carry = { grabbed: "00000000-0000-0000-0000-000000000001", turn: 1, offset: { x: 3, y: -6, z: 0 } };
    expect(parsePresence({ ...PRESENCE, carry })?.carry).toEqual(carry);
    expect(parsePresence({ ...PRESENCE, carry: { ...carry, offset: { x: 0.5, y: 0, z: 0 } } })).toBeNull();
  });
});
