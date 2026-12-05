import type { Vec3 } from "../building/grid";
import { lookDirection, type Look } from "./look";
import { LOWEST_EYE } from "./orbit";

/**
 * Play mode's third-person camera, pure: a chase camera behind the player's own figure, centred on it. It swings
 * round the figure's head with the look, as an orbit does, a little above the line it looks along so the figure
 * stands just under the middle of the view and what lies ahead shows over its head. It never stands behind a brick
 * or under the ground: it comes in along its line from the head to stay in front of whatever is in the way, at
 * once, and goes back out smoothly once the way is clear, so a wall it passes doesn't make it jump in and out.
 */

/** How near and how far the camera may be from the head, in world units: from a figure filling the view to one small in its place. */
export const CHASE_DISTANCE = { min: 2, max: 12, start: 4.5 };
/** How far above the line it looks along the camera rides, as a share of its distance: the head sits that far under the middle of the view. */
const LIFT = 0.15;
/** How far short of a brick in the way the camera stops, clear of the near plane's corners. */
const WALL_GAP = 0.25;
/** How fast the camera goes back out once the way is clear: the gap closes by this power of e a second. */
const EASE_OUT = 5;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The distance zoomed by `factor` (under 1 nearer), within its limits. */
export function chaseZoomed(distance: number, factor: number): number {
  return clamp(distance * factor, CHASE_DISTANCE.min, CHASE_DISTANCE.max);
}

/** The line from the head out to where the camera wants to be at `distance`, looking along `look`: its direction, and how long it is. */
export function chaseLine(look: Look, distance: number): { direction: Vec3; length: number } {
  const ahead = lookDirection(look);
  const back = { x: -ahead.x, y: -ahead.y + LIFT, z: -ahead.z };
  const length = Math.hypot(back.x, back.y, back.z);
  return { direction: { x: back.x / length, y: back.y / length, z: back.z / length }, length: length * distance };
}

/**
 * How far out along the line from `head` the camera may go: as far as it wants, but short of the first brick on
 * the line (`blocked`, its distance from the head, or null) and never under the ground.
 */
export function chaseRoom(head: Vec3, direction: Vec3, wanted: number, blocked: number | null): number {
  let room = wanted;
  if (blocked !== null) room = Math.min(room, blocked - WALL_GAP);
  if (direction.y < 0) room = Math.min(room, (head.y - LOWEST_EYE) / -direction.y);
  return Math.max(0, room);
}

/** How far out the camera stands this frame, from `shown` last frame: in at once to what there is room for, back out smoothly. */
export function chaseFollow(shown: number, room: number, dt: number): number {
  if (room <= shown) return room;
  return room - (room - shown) * Math.exp(-EASE_OUT * dt);
}

/** Where the camera stands, `out` along the line from the head. */
export function chaseEye(head: Vec3, direction: Vec3, out: number): Vec3 {
  return { x: head.x + direction.x * out, y: head.y + direction.y * out, z: head.z + direction.z * out };
}
