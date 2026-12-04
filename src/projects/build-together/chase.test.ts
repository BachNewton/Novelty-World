import { describe, expect, it } from "vitest";
import { chaseEye, chaseFollow, chaseLine, chaseRoom } from "./chase";
import { LOWEST_EYE } from "./orbit";

describe("the third-person camera", () => {
  const head = { x: 0, y: 1.6, z: 0 };

  it("stands short of a brick in the way and never under the ground, looking up from low", () => {
    const behind = chaseLine({ yaw: 0, pitch: -0.3 }, 6);
    expect(chaseRoom(head, behind.direction, behind.length, 2)).toBeLessThan(2);
    expect(chaseRoom(head, behind.direction, behind.length, null)).toBe(behind.length);

    const under = chaseLine({ yaw: 0, pitch: 1.2 }, 6);
    const room = chaseRoom(head, under.direction, under.length, null);
    expect(chaseEye(head, under.direction, room).y).toBeGreaterThanOrEqual(LOWEST_EYE - 1e-9);
  });

  it("comes in at once and goes back out smoothly", () => {
    expect(chaseFollow(5, 1, 0.016)).toBe(1);
    const out = chaseFollow(1, 5, 0.016);
    expect(out).toBeGreaterThan(1);
    expect(out).toBeLessThan(5);
  });
});
