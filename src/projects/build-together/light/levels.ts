/**
 * Light's units: a level per channel, from 0 (none) to `MAX_LEVEL` (a lamp's own cell, or open sky), falling by a
 * fixed step for each cell it travels. The constants are for tuning by eye once light is drawn.
 */

/**
 * The fall for one step across, a stud, and for one step up or down, a plate. A stud is 2.5 plates, so a step up
 * costs 2 where a step across costs 5, and light reaches as far up as across in the world's own units.
 */
export const STEP_ACROSS = 5;
export const STEP_UP = 2;

/** A lamp's level, and full sky: 13 studs of reach across (and 32 plates up or down), where it reaches 0. */
export const MAX_LEVEL = 65;

/**
 * How much dimmer each level is than the one above it: a level is a logarithm of brightness, so light falls off
 * by the same ratio for each step, and at its reach it is 2% of a lamp's own brightness. Being logarithmic, a lamp's
 * colour keeps its hue as it spreads: each channel spreads by itself, and the ratio between two channels stays
 * the same at every distance until the dimmer one runs out, by when it is a few percent of the other.
 */
export const LEVEL_DIMMING = Math.pow(0.02, 1 / MAX_LEVEL);

/** The brightness a level stands for, 1 at `MAX_LEVEL` and 0 at 0: what a face reading the grid multiplies by. */
export function levelBrightness(level: number): number {
  return level <= 0 ? 0 : Math.pow(LEVEL_DIMMING, MAX_LEVEL - level);
}

/** A colour as red, green and blue, each linear brightness from 0 to 1. */
export type Rgb = readonly [number, number, number];

/** A glowing brick's colour as the levels it gives each channel of its own cells: the brightest is `MAX_LEVEL`'s. */
export function glowLevels(color: Rgb): [number, number, number] {
  return [levelOf(color[0]), levelOf(color[1]), levelOf(color[2])];
}

function levelOf(brightness: number): number {
  if (brightness <= 0) return 0;
  return Math.max(0, Math.round(MAX_LEVEL + Math.log(Math.min(1, brightness)) / -Math.log(LEVEL_DIMMING)));
}
