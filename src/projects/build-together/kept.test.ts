import { describe, expect, it } from "vitest";
import { forgetPlace, keepPlace, keptDebug, keptGraphics, keptHand, placeKey, readPlace, type KeptDebug, type KeptHand, type Place } from "./kept";

const DEFAULT_HAND: KeptHand = {
  character: "character-a",
  slots: ["brick-1x1", "brick-1x2", "brick-2x2"],
  slot: 0,
  open: false,
  color: 4,
  material: 0,
  turn: 0,
  tool: "place",
  brush: 4,
};

function memoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

const CASTLE = "00000000-0000-4000-8000-000000000001";
const HARBOUR = "00000000-0000-4000-8000-000000000002";

const DESIGNING: Place = {
  mode: "design",
  view: "first-person",
  at: { x: 12.4, y: 2.88, z: -40.2 },
  look: { yaw: 1.2, pitch: -0.6 },
  orbit: { target: { x: 20, y: 0.96, z: -30 }, look: { yaw: 2.5, pitch: -0.7 }, distance: 24 },
};

describe("the hand kept", () => {
  it("keeps every good part and falls back for each bad one alone", () => {
    const kept = { character: "character-q", slots: ["plate-1x1", "brick-1x1", "brick-2x4"], slot: 9, open: "yes", color: 999, material: 1, turn: 3, tool: "eyedropper", brush: 16 };
    expect(keptHand(kept, DEFAULT_HAND)).toEqual({
      character: "character-q",
      slots: ["plate-1x1", "brick-1x1", "brick-2x4"],
      slot: DEFAULT_HAND.slot,
      open: DEFAULT_HAND.open,
      color: DEFAULT_HAND.color,
      material: 1,
      turn: 3,
      tool: DEFAULT_HAND.tool,
      brush: 16,
    });
  });

  it("takes the default hotbar for one of another length, an unknown shape or a shape twice", () => {
    for (const slots of [["brick-1x1"], ["brick-1x1", "brick-1x2", "no-such-brick"], ["brick-1x1", "brick-1x1", "brick-2x2"], "brick-1x1"]) {
      expect(keptHand({ slots }, DEFAULT_HAND).slots).toEqual(DEFAULT_HAND.slots);
    }
  });

  it("holds a solid brick for a hand kept before materials, or a material it doesn't know", () => {
    for (const material of [undefined, 7, "see-through", null]) expect(keptHand({ ...DEFAULT_HAND, material }, DEFAULT_HAND).material).toBe(0);
  });

  it("is the default hand for nothing kept, or something that isn't a hand", () => {
    expect(keptHand(undefined, DEFAULT_HAND)).toEqual(DEFAULT_HAND);
    expect(keptHand([1, 2, 3], DEFAULT_HAND)).toEqual(DEFAULT_HAND);
  });
});

describe("where the player was", () => {
  it("comes back as it was kept, for each world on its own", () => {
    const storage = memoryStorage();
    const walking: Place = { mode: "play", view: "third-person", at: { x: -3, y: 0, z: 5 }, look: { yaw: -1, pitch: 0.2 }, orbit: null };
    keepPlace(storage, CASTLE, DESIGNING);
    keepPlace(storage, HARBOUR, walking);
    expect(readPlace(storage, CASTLE)).toEqual(DESIGNING);
    expect(readPlace(storage, HARBOUR)).toEqual(walking);
    forgetPlace(storage, CASTLE);
    expect(readPlace(storage, CASTLE)).toEqual({ mode: "play", view: "first-person", at: null, look: null, orbit: null });
    expect(readPlace(storage, HARBOUR)).toEqual(walking);
  });

  it("falls back for each bad part alone and keeps the rest", () => {
    const storage = memoryStorage();
    storage.setItem(placeKey(CASTLE), JSON.stringify({ ...DESIGNING, view: "sideways", at: { x: 1, y: "high", z: 2 }, look: { yaw: 1 } }));
    expect(readPlace(storage, CASTLE)).toEqual({ ...DESIGNING, view: "first-person", at: null, look: null });
    storage.setItem(placeKey(HARBOUR), JSON.stringify({ ...DESIGNING, mode: "fly", orbit: { target: DESIGNING.at } }));
    expect(readPlace(storage, HARBOUR)).toEqual({ ...DESIGNING, mode: "play", orbit: null });
  });

  it("is the defaults for text that isn't JSON", () => {
    const storage = memoryStorage();
    storage.setItem(placeKey(CASTLE), "{not json");
    expect(readPlace(storage, CASTLE)).toEqual({ mode: "play", view: "first-person", at: null, look: null, orbit: null });
  });

  it("is never past the world's bounds, under the ground, or an orbit out of its limits", () => {
    const storage = memoryStorage();
    const kept = { ...DESIGNING, at: { x: 1e12, y: 0, z: 0 }, orbit: { target: { x: 0, y: -5, z: 0 }, look: { yaw: 0, pitch: 0.5 }, distance: 1e6 } };
    storage.setItem(placeKey(CASTLE), JSON.stringify(kept));
    const place = readPlace(storage, CASTLE);
    expect(place.at).toBeNull();
    expect(place.orbit?.target.y).toBe(0);
    expect(place.orbit?.look.pitch).toBeLessThan(0);
    expect(place.orbit?.distance).toBe(100);
  });
});

describe("the graphics settings kept", () => {
  const DEFAULTS = { viewDistance: 140, colouredShadows: true };

  it("keeps a view distance the slider stops at", () => {
    expect(keptGraphics({ viewDistance: 320 }, DEFAULTS)).toEqual({ ...DEFAULTS, viewDistance: 320 });
  });

  it("keeps coloured shadows switched off, and has them on when kept before the switch or malformed", () => {
    expect(keptGraphics({ viewDistance: 320, colouredShadows: false }, DEFAULTS)).toEqual({ viewDistance: 320, colouredShadows: false });
    for (const colouredShadows of [undefined, "off", 0]) expect(keptGraphics({ colouredShadows }, DEFAULTS)).toEqual(DEFAULTS);
  });

  it("falls back for a malformed view distance", () => {
    for (const viewDistance of ["200", null, Number.NaN, 200.5]) expect(keptGraphics({ viewDistance }, DEFAULTS)).toEqual(DEFAULTS);
    expect(keptGraphics("not settings", DEFAULTS)).toEqual(DEFAULTS);
  });

  it("falls back for one out of range or between the slider's stops", () => {
    for (const viewDistance of [20, 340, 10_000, 150]) expect(keptGraphics({ viewDistance }, DEFAULTS)).toEqual(DEFAULTS);
  });

  it("falls back for settings of an older shape", () => {
    expect(keptGraphics({ view: { distance: 200 } }, DEFAULTS)).toEqual(DEFAULTS);
  });
});

describe("the debug overlays kept", () => {
  const DEFAULTS: KeptDebug = { shadowBoxes: false, sunDirection: false, groundBands: false, chunks: false, frameMeter: true };

  it("keeps each overlay's switch", () => {
    const shown: KeptDebug = { shadowBoxes: true, sunDirection: false, groundBands: true, chunks: true, frameMeter: false };
    expect(keptDebug(shown, DEFAULTS)).toEqual(shown);
  });

  it("falls back for a switch that isn't a yes or a no, keeping the rest", () => {
    for (const chunks of ["true", 1, null, {}]) expect(keptDebug({ chunks, shadowBoxes: true }, DEFAULTS)).toEqual({ ...DEFAULTS, shadowBoxes: true });
    expect(keptDebug("not settings", DEFAULTS)).toEqual(DEFAULTS);
    expect(keptDebug([true, true], DEFAULTS)).toEqual(DEFAULTS);
  });
});
