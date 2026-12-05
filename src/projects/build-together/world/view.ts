import { CHUNK_STUDS } from "./chunks";
import type { Mode } from "../input/controls";
import type { Vec3 } from "../building/grid";
import { ORBIT_DISTANCE } from "../body/orbit";

/**
 * How far a player sees, pure: the world is loaded and drawn round one point (`viewFocus`) out to the view
 * distance, the player's own setting (`graphics.ts`), and the ground reaches past it to the horizon.
 */

/** How far round the focus the world is loaded and drawn, in studs: the Graphics menu's slider, its stops and where it starts. The bricks held grow with its square. */
export const VIEW_DISTANCE = { min: 40, max: 320, step: 20, start: 140 } as const;

/** Where the world is loaded round, and the shadow sharpest: the feet in Play, either view, and what the camera orbits in Design. */
export function viewFocus(mode: Mode, feet: Vec3, target: Vec3): Vec3 {
  return mode === "play" ? feet : target;
}

/** How far the focus moves, in studs, before the world held round it is brought up to date. */
export const REFOCUS = 4;
/** A held chunk is let go once this far outside the view distance, so walking along a chunk's edge doesn't load and drop it over and over. */
export const DROP_MARGIN = CHUNK_STUDS;

/** The camera's view from top to bottom, in degrees. */
export const FIELD_OF_VIEW = 70;
/** A pixel of a 1440-tall screen at that view, in radians, as seen at the middle of the screen. */
const PIXEL = (2 * Math.tan(((FIELD_OF_VIEW / 2) * Math.PI) / 180)) / 1440;
/**
 * How far the ground reaches from the camera, in world units: a plane ending this far off lies under its horizon by
 * the eye's height over this distance, so from as high as Design's farthest orbit its edge is within a pixel of the
 * horizon and the ground meets the sky there.
 */
export const GROUND_REACH = ORBIT_DISTANCE.max / PIXEL;
/** The camera's far plane: past the ground's farthest corner from any camera. */
export const FAR = 2 * GROUND_REACH;
