import { describe, expect, it } from "vitest";
import type { Vec3 } from "./grid";
import { lookDirection } from "./look";
import { ORBIT_DISTANCE, orbitEye, orbitFrom, panned, slid, turned, zoomed, type Orbit } from "./orbit";

const start: Orbit = { target: { x: 2, y: 0, z: -3 }, look: { yaw: 0.6, pitch: -0.5 }, distance: 12 };

/** Where `point` lies across the view, as the cosines of its direction from the camera against the camera's own axes. */
function onScreen(orbit: Orbit, point: Vec3): { right: number; up: number } {
  const eye = orbitEye(orbit);
  const ahead = lookDirection(orbit.look);
  const right = { x: Math.cos(orbit.look.yaw), y: 0, z: -Math.sin(orbit.look.yaw) };
  const up = { x: right.y * ahead.z - right.z * ahead.y, y: right.z * ahead.x - right.x * ahead.z, z: right.x * ahead.y - right.y * ahead.x };
  const to = { x: point.x - eye.x, y: point.y - eye.y, z: point.z - eye.z };
  const depth = to.x * ahead.x + to.y * ahead.y + to.z * ahead.z;
  return { right: (to.x * right.x + to.y * right.y + to.z * right.z) / depth, up: (to.x * up.x + to.y * up.y + to.z * up.z) / depth };
}

describe("Design mode's orbit camera", () => {
  it("zooms toward the point under the pointer, which stays where it is on the screen", () => {
    const cases = [
      { factor: 0.5, pointed: { x: 6, y: 1.92, z: -9 } },
      { factor: 1.6, pointed: { x: -1, y: 0, z: -8 } },
    ];
    for (const { factor, pointed } of cases) {
      const before = onScreen(start, pointed);
      const after = zoomed(start, factor, pointed);
      expect(after.distance).toBeCloseTo(start.distance * factor);
      expect(onScreen(after, pointed).right).toBeCloseTo(before.right, 6);
      expect(onScreen(after, pointed).up).toBeCloseTo(before.up, 6);
    }
  });

  it("never takes the camera or its target under the ground, whatever it is asked", () => {
    let orbit = start;
    const steps = [
      (o: Orbit) => turned(o, 0.3, -2),
      (o: Orbit) => zoomed(o, 0.01, { x: 0, y: 6, z: 0 }),
      (o: Orbit) => zoomed(o, 50, { x: 3, y: 9, z: -1 }),
      (o: Orbit) => slid(o, { x: 1, y: 1 }, true, 0.5),
      (o: Orbit) => panned(o, { x: -0.4, y: 0.8 }, 1.2),
      (o: Orbit) => turned(o, -1, 5),
    ];
    for (const step of [...steps, ...steps]) {
      orbit = step(orbit);
      expect(orbit.target.y).toBeGreaterThanOrEqual(0);
      expect(orbitEye(orbit).y).toBeGreaterThan(orbit.target.y);
      expect(orbitEye(orbit).y).toBeGreaterThanOrEqual(0.25 - 1e-9);
      expect(orbit.distance).toBeGreaterThanOrEqual(ORBIT_DISTANCE.min);
      expect(orbit.distance).toBeLessThanOrEqual(ORBIT_DISTANCE.max);
    }
  });

  it("starts from a player's view with the camera at their eyes, looking at what they aimed at", () => {
    const eye = { x: 1, y: 1.6, z: 4 };
    const look = { yaw: 0.4, pitch: -0.35 };
    const ahead = lookDirection(look);
    const aimed = { x: eye.x + ahead.x * 3, y: eye.y + ahead.y * 3, z: eye.z + ahead.z * 3 };
    for (const orbit of [orbitFrom(eye, look, aimed), orbitFrom(eye, look, null)]) {
      const at = orbitEye(orbit);
      expect(at.x).toBeCloseTo(eye.x);
      expect(at.y).toBeCloseTo(eye.y);
      expect(at.z).toBeCloseTo(eye.z);
      expect(orbit.look.yaw).toBeCloseTo(look.yaw);
      expect(orbit.look.pitch).toBeCloseTo(look.pitch);
    }
  });
});
