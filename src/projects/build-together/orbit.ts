import type { Vec3 } from "./grid";
import { PITCH_LIMIT, levelMove, lookDirection, yawOf, type Look } from "./look";

/**
 * Design mode's camera, pure: it orbits a target on the build, as an editor's camera does. The camera looks at the
 * target along `look` from `distance` away, so turning and tilting swing it round the target, sliding moves the
 * target over the ground at its own height, and zooming brings the camera nearer or further. It stays above the
 * target's horizon and the target stays above the ground, so the camera never goes under the ground.
 */

export interface Orbit {
  target: Vec3;
  /** Which way the camera looks at the target: always somewhat down. */
  look: Look;
  distance: number;
}

/** How near and how far the camera may be from its target, in world units: a brick's studs, to a whole build in the haze. */
export const ORBIT_DISTANCE = { min: 1.5, max: 100 };
/** The camera stays at least this far above the target's horizon, looking down at it. */
const LEAST_DROP = 0.05;
/** A camera stays this far above the ground, clear of the baseplate's studs. */
export const LOWEST_EYE = 0.25;
/** How fast WASD slides the target, in its distance from the camera each second; the run trebles it. */
const SLIDE_SPEED = 1.2;
const FAST_SLIDE = 3;
/** Where an orbit set from a view starts when it looked at nothing near: the ground this far ahead. */
const START_AHEAD = 8;
/** How far out and how steeply down Design mode's camera starts: back from the build, seeing round it. */
const START_DISTANCE = 16;
const START_PITCH = -0.6;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Where the camera is. */
export function orbitEye({ target, look, distance }: Orbit): Vec3 {
  const ahead = lookDirection(look);
  return { x: target.x - ahead.x * distance, y: target.y - ahead.y * distance, z: target.z - ahead.z * distance };
}

/** The orbit kept within its limits: its distance, the target on or above the ground, the camera above the target's horizon and the ground. */
export function settled({ target, look, distance }: Orbit): Orbit {
  const near = clamp(distance, ORBIT_DISTANCE.min, ORBIT_DISTANCE.max);
  const y = Math.max(0, target.y);
  // The camera's height over the target is the distance times the sine of the drop, so a target low enough asks for a steeper one.
  const drop = Math.max(LEAST_DROP, Math.asin(clamp((LOWEST_EYE - y) / near, 0, 1)));
  return { target: { ...target, y }, look: { yaw: look.yaw, pitch: clamp(look.pitch, -PITCH_LIMIT, -drop) }, distance: near };
}

/** Swung round the target, right and down by `turn` and `tilt` radians, as the look is steered on foot. */
export function turned(orbit: Orbit, turn: number, tilt: number): Orbit {
  return settled({ ...orbit, look: { yaw: orbit.look.yaw - turn, pitch: orbit.look.pitch - tilt } });
}

/** The target moved along the ground by a level step, at its own height. */
function shifted(orbit: Orbit, step: { x: number; z: number }): Orbit {
  return { ...orbit, target: { x: orbit.target.x + step.x, y: orbit.target.y, z: orbit.target.z + step.z } };
}

/** The target slid over the ground at its own height by a push (x to the right, y ahead, relative to the view), for `dt` seconds. */
export function slid(orbit: Orbit, push: { x: number; y: number }, fast: boolean, dt: number): Orbit {
  if (push.x === 0 && push.y === 0) return orbit;
  const move = levelMove(orbit.look.yaw, push);
  const speed = orbit.distance * SLIDE_SPEED * (fast ? FAST_SLIDE : 1) * dt;
  return shifted(orbit, { x: move.x * speed, z: move.z * speed });
}

/**
 * The target slid over the ground by a drag (right and down, in heights of the view), so what lies at the target's
 * depth follows the pointer across the screen: dragged down, the build comes toward the camera.
 */
export function panned(orbit: Orbit, drag: { x: number; y: number }, fov: number): Orbit {
  if (drag.x === 0 && drag.y === 0) return orbit;
  const viewHeight = 2 * Math.tan(fov / 2) * orbit.distance;
  return shifted(orbit, levelMove(orbit.look.yaw, { x: -drag.x * viewHeight, y: drag.y * viewHeight }));
}

/**
 * Zoomed by `factor` (under 1 nearer), toward `toward` where there is one: the whole view scaled about that point,
 * so it stays where it is on the screen. A zoom out that would take the target under the ground zooms on the
 * target instead.
 */
export function zoomed(orbit: Orbit, factor: number, toward: Vec3 | null): Orbit {
  const distance = clamp(orbit.distance * factor, ORBIT_DISTANCE.min, ORBIT_DISTANCE.max);
  const scale = distance / orbit.distance;
  if (toward !== null) {
    const target = {
      x: toward.x + (orbit.target.x - toward.x) * scale,
      y: toward.y + (orbit.target.y - toward.y) * scale,
      z: toward.z + (orbit.target.z - toward.z) * scale,
    };
    if (target.y >= 0) return settled({ target, look: orbit.look, distance });
  }
  return settled({ ...orbit, distance });
}

/**
 * The orbit a player on foot goes into Design mode with: round the point they aimed at, or else where they stand,
 * seen from well back and above, facing the way they faced.
 */
export function designStart(feet: Vec3, look: Look, aimed: Vec3 | null): Orbit {
  return settled({ target: aimed ?? feet, look: { yaw: look.yaw, pitch: START_PITCH }, distance: START_DISTANCE });
}

/**
 * The orbit with its camera at `eye`, looking along `look`: round the point it aims at, else where its view meets
 * the ground within the camera's reach, else the ground a little ahead. The camera turns only as far as it must to
 * look down at the target.
 */
export function orbitAt(eye: Vec3, look: Look, aimed: Vec3 | null): Orbit {
  const ahead = lookDirection(look);
  const reach = ahead.y < 0 ? eye.y / -ahead.y : Infinity;
  const target =
    aimed ??
    (reach <= ORBIT_DISTANCE.max
      ? { x: eye.x + ahead.x * reach, y: 0, z: eye.z + ahead.z * reach }
      : { x: eye.x - Math.sin(look.yaw) * START_AHEAD, y: 0, z: eye.z - Math.cos(look.yaw) * START_AHEAD });
  const to = { x: target.x - eye.x, y: target.y - eye.y, z: target.z - eye.z };
  const level = Math.hypot(to.x, to.z);
  return settled({ target, look: { yaw: level > 0 ? yawOf(to) : look.yaw, pitch: Math.atan2(to.y, level) }, distance: Math.hypot(level, to.y) });
}
