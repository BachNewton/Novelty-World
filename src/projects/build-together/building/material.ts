import type { BrickLight } from "../light/messages";
import type { Rgb } from "../light/levels";
import { paletteColor } from "./palette";

/**
 * What a brick is made of, beside its colour: solid, the kit's plastic; see-through, tinted as the toy's transparent
 * plastic is; or glowing, lit from within and lighting what is round it in its own colour. Any palette colour comes
 * in each. A brick's `material` is its number, as it is saved and sent, so a number is kept for good once worlds hold
 * bricks: a material is only ever added at the end. A brick saved or sent without one is solid.
 */
export const MATERIALS = { solid: 0, seeThrough: 1, glowing: 2 } as const;
export type Material = (typeof MATERIALS)[keyof typeof MATERIALS];

/** Every material in its order, the hand's switch stepping through them. */
export const MATERIAL_ORDER: readonly Material[] = Object.values(MATERIALS);

/** Each material's name for people. */
export const MATERIAL_NAMES: Record<Material, string> = { 0: "Solid", 1: "See-through", 2: "Glowing" };

export function isMaterial(value: unknown): value is Material {
  return MATERIAL_ORDER.includes(value as Material);
}

/** The material after `material` in the switch's order, wrapping. */
export function nextMaterial(material: Material): Material {
  return MATERIAL_ORDER[(MATERIAL_ORDER.indexOf(material) + 1) % MATERIAL_ORDER.length];
}

/**
 * A material as a message or a saved brick gives it: absent is solid, which every brick saved and every message
 * sent before materials existed is; anything else not a material is null.
 */
export function parseMaterial(value: unknown): Material | null {
  if (value === undefined) return MATERIALS.solid;
  return isMaterial(value) ? value : null;
}

/**
 * How bright a colour's light is against its brightest channel, linear: a colour whose brightest channel reaches
 * this glows at full strength, and a darker one (black, the dark grey, navy, the dark green, brown) as much dimmer
 * as it is darker, so a black lamp gives little light rather than white light.
 */
const FULL_GLOW = 0.25;

function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * The light a glowing brick of a palette colour gives: the colour's own hue at full strength (its brightest channel
 * 1), dimmed only for the darkest colours (`FULL_GLOW`).
 */
export function glowColor(color: number): Rgb {
  const value = Number.parseInt(paletteColor(color).hex.slice(1), 16);
  const rgb = [linear((value >> 16) & 0xff), linear((value >> 8) & 0xff), linear(value & 0xff)];
  const brightest = Math.max(...rgb);
  const strength = Math.min(1, brightest / FULL_GLOW);
  return [(rgb[0] / brightest) * strength, (rgb[1] / brightest) * strength, (rgb[2] / brightest) * strength];
}

/** What light makes of a brick of `material` and palette colour `color`: a lamp if it glows, open if light passes it. */
export function brickLight(material: Material, color: number): BrickLight {
  return { glow: material === MATERIALS.glowing ? glowColor(color) : null, clear: material === MATERIALS.seeThrough };
}
