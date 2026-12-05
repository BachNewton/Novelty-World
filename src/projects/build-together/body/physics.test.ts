import { describe, expect, it } from "vitest";
import { PLATE, STUD } from "../building/grid";
import { BODY_WIDTH, JUMP_SPEED, WALK_SPEED, fillsOf, freeBody, stepBody, type Body, type FillOf } from "./physics";
import type { ShapeId } from "../building/shapes";
import type { Turn } from "../building/types";

const DT = 1 / 60;

function solidOf(bricks: { shape: ShapeId; x: number; y: number; z: number; turn?: Turn }[]): FillOf {
  return fillsOf(bricks.map((b) => ({ turn: 0, ...b })));
}

function standing(x: number, z: number, y = 0): Body {
  return { x, y, z, vy: 0, onGround: true };
}

/** Walks along +x at walking speed for `seconds`, jumping when asked. */
function walk(body: Body, solid: FillOf, seconds: number, jump = false): Body {
  let b = body;
  for (let t = 0; t < seconds; t += DT) b = stepBody(b, { vx: WALK_SPEED, vz: 0, jump }, DT, solid);
  return b;
}

/** Walks at walking speed along `x` and `z` (a level direction) until `until` holds, every step's body in order. */
function walkUntil(body: Body, solid: FillOf, x: number, z: number, until: (b: Body) => boolean): Body[] {
  const path = [body];
  for (let step = 0; step < 600 && !until(path[path.length - 1]); step++) {
    path.push(stepBody(path[path.length - 1], { vx: x * WALK_SPEED, vz: z * WALK_SPEED, jump: false }, DT, solid));
  }
  return path;
}

describe("a body among the bricks", () => {
  it("stands on the ground and never falls through it", () => {
    let body: Body = { x: 0.4, y: 3, z: 0.4, vy: -40, onGround: false };
    for (let i = 0; i < 120; i++) body = stepBody(body, { vx: 0, vz: 0, jump: false }, 0.1, () => undefined);
    expect(body.y).toBe(0);
    expect(body.onGround).toBe(true);
  });

  it("is stopped at a brick's face, however slow the frame", () => {
    const wall = solidOf([{ shape: "brick-1x1", x: 5, y: 0, z: 0 }]);
    const body = stepBody(standing(0.4, 0.4), { vx: 100, vz: 0, jump: false }, 0.5, wall);
    expect(body.x + BODY_WIDTH / 2).toBeCloseTo(5 * STUD);
  });

  it("walks up onto a plate without jumping, but not onto a brick", () => {
    const plate = walk(standing(0.4, 0.4), solidOf([{ shape: "plate-2x8", x: 2, y: 0, z: 0 }]), 1);
    expect(plate.y).toBeCloseTo(PLATE);
    expect(plate.x).toBeGreaterThan(2 * STUD);
    const brick = walk(standing(0.4, 0.4), solidOf([{ shape: "brick-2x8", x: 2, y: 0, z: 0 }]), 1);
    expect(brick.y).toBe(0);
    expect(brick.x + BODY_WIDTH / 2).toBeCloseTo(2 * STUD);
  });

  it("jumps onto a brick, but not onto a brick and a plate", () => {
    const brick = solidOf([{ shape: "brick-2x8", x: 2, y: 0, z: 0 }]);
    const landed = walk(walk(standing(0.4, 0.4), brick, 0.2, true), brick, 0.8);
    expect(landed.y).toBeCloseTo(3 * PLATE);
    expect(landed.x).toBeGreaterThan(2 * STUD);
    const higher = solidOf([
      { shape: "brick-2x8", x: 2, y: 0, z: 0 },
      { shape: "plate-2x8", x: 2, y: 3, z: 0 },
    ]);
    const stopped = walk(standing(0.4, 0.4), higher, 1.2, true);
    expect(stopped.x + BODY_WIDTH / 2).toBeLessThanOrEqual(2 * STUD + 1e-9);
  });

  it("walks through a doorway one stud wide and two bricks tall", () => {
    // Two pillars a stud apart, z −1 and z 1, under a lintel; the body walks along x through the gap at z 0.
    const door = solidOf([
      { shape: "brick-1x1", x: 3, y: 0, z: -1 },
      { shape: "brick-1x1", x: 3, y: 3, z: -1 },
      { shape: "brick-1x1", x: 3, y: 0, z: 1 },
      { shape: "brick-1x1", x: 3, y: 3, z: 1 },
      { shape: "plate-1x4", x: 3, y: 6, z: -1 },
    ]);
    const through = walk(standing(0.4, 0.5 * STUD), door, 2);
    expect(through.x).toBeGreaterThan(5 * STUD);
  });

  it("bumps its head and comes back down under a low ceiling", () => {
    const ceiling = solidOf([{ shape: "plate-4x8", x: -2, y: 7, z: -2 }]);
    let body = stepBody(standing(0.4, 0.4), { vx: 0, vz: 0, jump: true }, DT, ceiling);
    expect(body.vy).toBeCloseTo(JUMP_SPEED - 26 * DT);
    let highest = 0;
    for (let i = 0; i < 90; i++) {
      body = stepBody(body, { vx: 0, vz: 0, jump: false }, DT, ceiling);
      highest = Math.max(highest, body.y + 1.8);
    }
    expect(highest).toBeLessThanOrEqual(7 * PLATE + 1e-9);
    expect(body.y).toBe(0);
  });

  it("is lifted onto the top of a brick placed where it stands", () => {
    const solid = solidOf([{ shape: "brick-2x2", x: 0, y: 0, z: 0 }, { shape: "plate-2x2", x: 0, y: 3, z: 0 }]);
    expect(freeBody(standing(0.8, 0.8), solid).y).toBeCloseTo(4 * PLATE);
    const clear = standing(5, 5);
    expect(freeBody(clear, solid)).toBe(clear);
  });

  describe("on a slope", () => {
    // A 2×2 slope rises toward +x from its low edge at x 2 to its top row, x 3, a brick high.
    const slope = solidOf([{ shape: "brick-slope-2x2", x: 2, y: 0, z: 0 }]);

    it("walks up a slope's face onto its top without jumping, never leaving the ground", () => {
      const path = walkUntil(standing(0.4, STUD), slope, 1, 0, (b) => b.x > 3.5 * STUD - BODY_WIDTH / 2);
      expect(path.every((b) => b.onGround)).toBe(true);
      expect(path[path.length - 1].y).toBeCloseTo(3 * PLATE);
    });

    it("walks up a turned slope the way it is turned", () => {
      // A 3×2 slope a quarter turn round rises toward −z, to its top row at z 0.
      const turned = solidOf([{ shape: "brick-slope-3x2", x: 0, y: 0, z: 0, turn: 1 }]);
      const path = walkUntil(standing(STUD, 5 * STUD), turned, 0, -1, (b) => b.z < 0.5 * STUD);
      expect(path.every((b) => b.onGround)).toBe(true);
      expect(path[path.length - 1].y).toBeCloseTo(3 * PLATE);
    });

    it("is stopped by a slope's high back face", () => {
      const path = walkUntil(standing(6 * STUD, STUD), slope, -1, 0, (b) => b.x < STUD);
      const end = path[path.length - 1];
      expect(end.y).toBe(0);
      expect(end.x - BODY_WIDTH / 2).toBeCloseTo(4 * STUD);
    });

    it("walks down a slope on the ground all the way, never falling", () => {
      const path = walkUntil(standing(3.5 * STUD, STUD, 3 * PLATE), slope, -1, 0, (b) => b.x < STUD);
      expect(path.every((b) => b.onGround)).toBe(true);
      expect(path.every((b, i) => i === 0 || b.y <= path[i - 1].y)).toBe(true);
      expect(path[path.length - 1].y).toBe(0);
    });
  });
});
