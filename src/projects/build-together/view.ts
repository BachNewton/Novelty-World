import { CHUNK_STUDS } from "./chunks";
import type { Mode } from "./controls";
import { STUD, type Vec3 } from "./grid";
import { ORBIT_DISTANCE } from "./orbit";
import { RUN_SPEED } from "./physics";
import { SHAPES } from "./shapes";

/**
 * How far a player sees, and so how much of the world is held round them, pure. Everything is measured across the
 * ground from the focus (`viewFocus`). The world fades into the sky's
 * haze to fully hidden at the view distance, and is held a margin further out, so the haze has hidden the edge of
 * what is held before anyone could see it, whichever way the chunks lie and while the next ones load.
 */

/** How far the player sees, in studs, before the haze hides everything: the one dial. The bricks held, loaded and drawn grow with its square. */
export const VIEW_DISTANCE = 140;

/**
 * Where the world is held and the haze measured from, in world units across the ground: the feet in Play, either
 * view; in Design, halfway from the camera to what it orbits, so at any zoom both stay in the haze's clear half.
 */
export function viewFocus(mode: Mode, feet: Vec3, eye: Vec3, target: Vec3): { x: number; z: number } {
  return mode === "play" ? { x: feet.x, z: feet.z } : { x: (eye.x + target.x) / 2, z: (eye.z + target.z) / 2 };
}

/** How far the focus moves, in studs, before the world held round them is brought up to date. */
export const REFOCUS = 4;
/**
 * How long a chunk that comes into the load radius may take to arrive, in seconds: two of the route's round trips
 * for a row of chunks, since a load still on its way holds the next back.
 */
const LOAD_WAIT = 1;
/** How far a brick reaches past the chunk it is kept in, in studs: it is kept by its corner stud, and the longest is 8. */
const BRICK_OVERHANG = Math.max(...Object.values(SHAPES).flatMap(({ x, z }) => [x, z])) - 1;
/**
 * How much further than it can be seen the world is held, in studs: the focus may be a refocus step from where the
 * world was last held round; a brick kept in a chunk just outside reaches in by its overhang; and a player running
 * on while the next row of chunks loads goes as far as the load takes. The chunks held are every one the square of
 * the load radius touches, so the circle the haze hides everything beyond lies inside them.
 */
export const LOAD_MARGIN = REFOCUS + BRICK_OVERHANG + (RUN_SPEED / STUD) * LOAD_WAIT;
/** How far round the focus the world is held, in studs. */
export const LOAD_RADIUS = VIEW_DISTANCE + LOAD_MARGIN;
/** A held chunk is let go once this far outside the load radius, so walking along a chunk's edge doesn't load and drop it over and over. */
export const DROP_MARGIN = CHUNK_STUDS;

/** Where the haze begins, as a share of the view distance: the near half clear, the far half thickening into the sky. */
const HAZE_BEGINS = 0.5;
/** The haze across the ground from the focus, in world units: where it begins, and where it has hidden everything. */
export const HAZE = { from: VIEW_DISTANCE * HAZE_BEGINS * STUD, to: VIEW_DISTANCE * STUD };

/** How much a point this far across the ground from the focus (world units) is hidden by the haze, from 0 to 1: the shader's smoothstep. */
export function hazeAt(distance: number): number {
  const t = Math.min(Math.max((distance - HAZE.from) / (HAZE.to - HAZE.from), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * How far across the ground from the camera anything still shows, in world units: the camera is at most half its
 * orbit's reach from the focus, and the haze hides everything past the view distance from that.
 */
export const SEEN_ACROSS = ORBIT_DISTANCE.max / 2 + HAZE.to;
/** How far from the camera anything still shows, in world units: as far across, and a build as tall again. */
export const SEEN_FROM_CAMERA = Math.hypot(SEEN_ACROSS, SEEN_ACROSS);
