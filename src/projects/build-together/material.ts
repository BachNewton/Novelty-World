/**
 * What a brick is made of, beside its colour: solid, the kit's plastic, or see-through, tinted as the toy's
 * transparent plastic is. Any palette colour comes in either. A brick's `material` is its number, as it is saved
 * and sent, so a number is kept for good once worlds hold bricks: a material is only ever added at the end. A brick
 * saved or sent without one is solid.
 */
export const MATERIALS = { solid: 0, seeThrough: 1 } as const;
export type Material = (typeof MATERIALS)[keyof typeof MATERIALS];

/** Every material in its order, the hand's switch stepping through them. */
export const MATERIAL_ORDER: readonly Material[] = Object.values(MATERIALS);

/** Each material's name for people. */
export const MATERIAL_NAMES: Record<Material, string> = { 0: "Solid", 1: "See-through" };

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
