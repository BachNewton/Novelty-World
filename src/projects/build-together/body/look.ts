import type { Vec3 } from "../building/grid";

/**
 * Which way a player looks, pure. `yaw` 0 looks toward −z, and a growing yaw turns the view left (anticlockwise
 * seen from above, as three.js turns about +y); `pitch` is how far the view looks up from level.
 */

/** How far up or down a player can look: short of straight, where the view would spin about itself. */
export const PITCH_LIMIT = 1.5;
/** How far the head turns from the body before the body turns with it. */
export const HEAD_YAW_LIMIT = 1.0;
/** How far the head tips up or down; the eyes do the rest. */
export const HEAD_PITCH_LIMIT = 0.7;

export interface Look {
  yaw: number;
  pitch: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The shortest signed turn from `from` to `to`, in −π..π. */
export function angleBetween(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/** The look turned by the mouse or a stick: right and down by `turn` and `tilt` radians. */
export function steer(look: Look, turn: number, tilt: number): Look {
  return { yaw: look.yaw - turn, pitch: clamp(look.pitch - tilt, -PITCH_LIMIT, PITCH_LIMIT) };
}

/** The unit vector the view looks along. */
export function lookDirection(look: Look): Vec3 {
  const level = Math.cos(look.pitch);
  return { x: -Math.sin(look.yaw) * level, y: Math.sin(look.pitch), z: -Math.cos(look.yaw) * level };
}

/** A push (x to the right, y ahead, each −1 to 1) as a level direction, relative to the view's yaw. */
export function levelMove(yaw: number, push: { x: number; y: number }): { x: number; z: number } {
  const forward = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  const right = { x: -forward.z, z: forward.x };
  return { x: forward.x * push.y + right.x * push.x, z: forward.z * push.y + right.z * push.x };
}

/** The yaw of a level direction. */
export function yawOf(direction: { x: number; z: number }): number {
  return Math.atan2(-direction.x, -direction.z);
}

/**
 * Which way the body faces, given where the player looks: while walking it faces the way they look; standing, it
 * stays put until the head would turn past its limit, then turns just enough to keep the head within it.
 */
export function bodyFacing(facing: number, look: Look, moving: boolean): number {
  if (moving) return look.yaw;
  const off = angleBetween(facing, look.yaw);
  if (Math.abs(off) <= HEAD_YAW_LIMIT) return facing;
  return look.yaw - Math.sign(off) * HEAD_YAW_LIMIT;
}

/** How fast the body turns to face the way it walks in the third-person view, in radians a second: half a turn in a quarter of a second. */
export const WALK_TURN_SPEED = 12;

/**
 * Which way the body faces in the third-person view, where the camera looks at it rather than out of it: walking,
 * it turns toward the way it walks, the shorter way round, at `WALK_TURN_SPEED`; standing (`walk` null), it stays
 * facing where it last walked.
 */
export function walkFacing(facing: number, walk: { x: number; z: number } | null, dt: number): number {
  if (walk === null) return facing;
  const off = angleBetween(facing, yawOf(walk));
  const step = WALK_TURN_SPEED * dt;
  return Math.abs(off) <= step ? facing + off : facing + Math.sign(off) * step;
}

/** How the head turns on the body to look where the player looks, within its limits. */
export function headTurn(facing: number, look: Look): Look {
  return {
    yaw: clamp(angleBetween(facing, look.yaw), -HEAD_YAW_LIMIT, HEAD_YAW_LIMIT),
    pitch: clamp(look.pitch, -HEAD_PITCH_LIMIT, HEAD_PITCH_LIMIT),
  };
}
