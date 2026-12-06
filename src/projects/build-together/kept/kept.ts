import type { Held } from "../building/building";
import { CHARACTERS } from "./characters";
import type { Mode, Tool, View } from "../input/controls";
import { PLATE, STUD, type Vec3 } from "../building/grid";
import { PITCH_LIMIT, type Look } from "../body/look";
import { settled, type Orbit } from "../body/orbit";
import { isBrushSize, type BrushSize } from "../building/paint";
import { isMaterial, type Material } from "../building/material";
import { isPaletteIndex } from "../building/palette";
import { MAX_COORD } from "../protocol";
import { isShapeId, type ShapeId } from "../building/shapes";
import { VIEW_DISTANCE } from "../world/view";

/**
 * What this browser keeps between visits, read back part by part: each part that is missing, of an older shape or
 * malformed falls back to its default alone, and the rest is kept. The hand and the graphics settings are the
 * player's on this device, the same in every world; where they were is each world's own, kept by the world's id.
 */

/** The hand as kept: the character, the hotbar and the slot held or the open hand, the colour and material, the turn, and Design's tool and brush. */
export interface KeptHand {
  character: string;
  slots: ShapeId[];
  slot: number;
  open: boolean;
  color: number;
  material: Material;
  turn: Held["turn"];
  tool: Tool;
  brush: BrushSize;
}

/** Where a player was in one world: Play mode's feet, look and view, or Design mode's orbit. */
export interface Place {
  mode: Mode;
  view: View;
  /** The feet, in world units; null for the world's own start. */
  at: Vec3 | null;
  look: Look | null;
  /** Design mode's camera; null for the one Design starts with. */
  orbit: Orbit | null;
}

/** Every value of each kind, so a kind gaining one fails to type-check here until it is kept. */
const MODES: Record<Mode, true> = { play: true, design: true };
const VIEWS: Record<View, true> = { "first-person": true, "third-person": true };
const TOOLS: Record<Tool, true> = { place: true, remove: true, paint: true, lift: true };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const oneOf = <K extends string>(kinds: Record<K, true>, value: unknown): value is K => typeof value === "string" && Object.hasOwn(kinds, value);
const isShape = (value: unknown): value is ShapeId => typeof value === "string" && isShapeId(value);

/** The hand kept, each part checked: one that isn't what it should be is the default's. */
export function keptHand(value: unknown, defaults: KeptHand): KeptHand {
  const kept = isRecord(value) ? value : {};
  const { character, slots, slot, open, color, material, turn, tool, brush } = kept;
  const hotbar =
    Array.isArray(slots) && slots.length === defaults.slots.length && slots.every(isShape) && new Set(slots).size === slots.length ? slots : defaults.slots;
  return {
    character: typeof character === "string" && CHARACTERS.includes(character) ? character : defaults.character,
    slots: hotbar,
    slot: typeof slot === "number" && Number.isInteger(slot) && slot >= 0 && slot < hotbar.length ? slot : defaults.slot,
    open: typeof open === "boolean" ? open : defaults.open,
    color: typeof color === "number" && isPaletteIndex(color) ? color : defaults.color,
    material: isMaterial(material) ? material : defaults.material,
    turn: turn === 0 || turn === 1 || turn === 2 || turn === 3 ? turn : defaults.turn,
    tool: oneOf(TOOLS, tool) ? tool : defaults.tool,
    brush: isBrushSize(brush) ? brush : defaults.brush,
  };
}

/**
 * The graphics settings as kept: how far the world is loaded and drawn, in studs, whether sunlight through
 * see-through bricks takes their colour (off, it passes them, and they cast no shadow), and whether glowing bricks
 * light what is round them (off, they still look lit).
 */
export interface KeptGraphics {
  viewDistance: number;
  colouredShadows: boolean;
  glowLight: boolean;
}

/** A view distance the Graphics menu's slider can stop at. */
export function isViewDistance(value: unknown): value is number {
  const { min, max, step } = VIEW_DISTANCE;
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max && (value - min) % step === 0;
}

/** The graphics settings kept, each part checked: one that isn't what it should be is the default's. */
export function keptGraphics(value: unknown, defaults: KeptGraphics): KeptGraphics {
  const kept = isRecord(value) ? value : {};
  return {
    viewDistance: isViewDistance(kept.viewDistance) ? kept.viewDistance : defaults.viewDistance,
    colouredShadows: typeof kept.colouredShadows === "boolean" ? kept.colouredShadows : defaults.colouredShadows,
    glowLight: typeof kept.glowLight === "boolean" ? kept.glowLight : defaults.glowLight,
  };
}

/** A point within the world's bounds, in world units, at or above the ground. */
function point(value: unknown): Vec3 | null {
  if (!isRecord(value)) return null;
  const { x, y, z } = value;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(z)) return null;
  if (Math.abs(x) > MAX_COORD * STUD || Math.abs(z) > MAX_COORD * STUD || Math.abs(y) > MAX_COORD * PLATE) return null;
  return { x, y: Math.max(0, y), z };
}

function look(value: unknown): Look | null {
  if (!isRecord(value) || !isFiniteNumber(value.yaw) || !isFiniteNumber(value.pitch)) return null;
  return { yaw: value.yaw, pitch: Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, value.pitch)) };
}

function orbit(value: unknown): Orbit | null {
  if (!isRecord(value)) return null;
  const target = point(value.target);
  const facing = look(value.look);
  if (target === null || facing === null || !isFiniteNumber(value.distance)) return null;
  return settled({ target, look: facing, distance: value.distance });
}

/** Where a player was, read from what was kept, each part checked: one that isn't what it should be is the default's. */
export function placeFrom(value: unknown): Place {
  const kept = isRecord(value) ? value : {};
  return {
    mode: oneOf(MODES, kept.mode) ? kept.mode : "play",
    view: oneOf(VIEWS, kept.view) ? kept.view : "first-person",
    at: point(kept.at),
    look: look(kept.look),
    orbit: orbit(kept.orbit),
  };
}

/** The key a world's place is kept under. */
export function placeKey(world: string): string {
  return `build-together:place:${world}`;
}

/** Where the player was in a world: the defaults for a world never visited, or kept in a form that isn't JSON. */
export function readPlace(storage: Pick<Storage, "getItem">, world: string): Place {
  const raw = storage.getItem(placeKey(world));
  if (raw === null) return placeFrom(null);
  try {
    return placeFrom(JSON.parse(raw));
  } catch {
    // Text that isn't JSON is a kept place of no shape at all: every part is the default's.
    return placeFrom(null);
  }
}

export function keepPlace(storage: Pick<Storage, "setItem">, world: string, place: Place): void {
  storage.setItem(placeKey(world), JSON.stringify(place));
}

/** A deleted world's place goes with it. */
export function forgetPlace(storage: Pick<Storage, "removeItem">, world: string): void {
  storage.removeItem(placeKey(world));
}

/**
 * The debug menu's overlays as kept, each on or off: the sun's shadow boxes, its direction, where the ground changes
 * how it is drawn, the chunks held, and the frame meter.
 */
export interface KeptDebug {
  shadowBoxes: boolean;
  sunDirection: boolean;
  groundBands: boolean;
  chunks: boolean;
  frameMeter: boolean;
}

/** The debug overlays kept, each checked: one that isn't a yes or a no is the default's. */
export function keptDebug(value: unknown, defaults: KeptDebug): KeptDebug {
  const kept = isRecord(value) ? value : {};
  const shown = (key: keyof KeptDebug) => {
    const part = kept[key];
    return typeof part === "boolean" ? part : defaults[key];
  };
  return {
    shadowBoxes: shown("shadowBoxes"),
    sunDirection: shown("sunDirection"),
    groundBands: shown("groundBands"),
    chunks: shown("chunks"),
    frameMeter: shown("frameMeter"),
  };
}
