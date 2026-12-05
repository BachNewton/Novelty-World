import { describe, expect, it } from "vitest";
import { ghostAt, groundHit, PLAY_REACH, type Aimed, type Held } from "./building";
import { cellBeside, PLATE, STUD, type Vec3 } from "./grid";
import { brickColumns, type ShapeId } from "./shapes";
import type { Shown } from "./studs";
import type { Brick, Turn } from "./types";
import { brickInBox, type Box } from "../world/world";

const held = (shape: ShapeId, turn: Turn = 0): Held => ({ shape, turn, color: 0, material: 0 });
const BRICK = held("brick-1x1");
const UP = { x: 0, y: 1, z: 0 };

const among = (bricks: Brick[]): Shown => ({ bricksIn: (box: Box) => bricks.filter((brick) => brickInBox(brick, box)), loaded: () => true });
const EMPTY = among([]);
const standing = (id: string, shape: ShapeId, x: number, z: number, y = 0): Brick => ({ id, shape, turn: 0, color: 0, material: 0, x, y, z });

/** A ray meeting a face at a point given in studs across and plates up. */
const aim = (brick: string | null, x: number, y: number, z: number, normal: Vec3 = UP): Aimed => ({
  brick,
  point: { x: x * STUD, y: y * PLATE, z: z * STUD },
  normal,
  distance: 1,
});

describe("where a held brick goes", () => {
  it("is out of reach past the player's arm", () => {
    const eye = { x: 0, y: 1.6, z: 0 };
    const steep = { x: 0, y: -0.8, z: -0.6 };
    expect(groundHit(eye, steep, PLAY_REACH)).not.toBeNull();
    const shallow = { x: 0, y: -0.2, z: -Math.sqrt(1 - 0.04) };
    expect(groundHit(eye, shallow, PLAY_REACH)).toBeNull();
  });

  it("is centred on the aim point near the middle of a face", () => {
    const long = among([standing("a", "brick-1x8", 0, 0)]);
    expect(ghostAt(aim("a", 4.2, 3, 0.5), held("brick-1x4"), null, long)).toMatchObject({ x: 2, y: 3, z: 0 });
    // Aimed a little off the middle of a 2×2, a 2×2 still goes squarely on top of it.
    const square = among([standing("a", "brick-2x2", 0, 0)]);
    expect(ghostAt(aim("a", 1.1, 3, 1.1), held("brick-2x2"), null, square)).toMatchObject({ x: 0, y: 3, z: 0 });
  });

  it("reaches outward, holding by the one stud aimed at, at the end of a 1×8", () => {
    const long = among([standing("a", "brick-1x8", 0, 0)]);
    expect(ghostAt(aim("a", 7.7, 3, 0.5), held("brick-1x8"), null, long)).toMatchObject({ x: 7, y: 3, z: 0 });
    // On the stud itself, its top or its side, above the brick's top plate, it is the same.
    expect(ghostAt(aim("a", 7.5, 3.3, 0.5), held("brick-1x8"), null, long)).toMatchObject({ x: 7, y: 3, z: 0 });
    expect(ghostAt(aim("a", 7.3, 3.2, 0.5, { x: -1, y: 0, z: 0 }), held("brick-1x8"), null, long)).toMatchObject({ x: 7, y: 3, z: 0 });
    expect(ghostAt(aim("a", 0.3, 3, 0.5), held("brick-1x8"), null, long)).toMatchObject({ x: -7, y: 3, z: 0 });
  });

  it("reaches outward both ways from the corner stud of a 2×2", () => {
    const square = among([standing("a", "brick-2x2", 0, 0)]);
    expect(ghostAt(aim("a", 1.7, 3, 1.7), held("brick-2x4"), null, square)).toMatchObject({ x: 1, y: 3, z: 1 });
    expect(ghostAt(aim("a", 0.3, 3, 0.3), held("brick-2x4"), null, square)).toMatchObject({ x: -3, y: 3, z: -1 });
  });

  it("slides aside from a blocked spot to the nearest that still grabs the aimed stud", () => {
    const blocker = among([standing("b", "brick-1x1", 3, 4)]);
    expect(ghostAt(aim(null, 5.3, 0, 5.3), held("brick-2x4"), null, EMPTY)).toMatchObject({ x: 3, y: 0, z: 4 });
    expect(ghostAt(aim(null, 5.3, 0, 5.3), held("brick-2x4"), null, blocker)).toMatchObject({ x: 3, y: 0, z: 5 });
  });

  it("holds the ghost it last showed against a small wobble of the aim", () => {
    const four = held("brick-1x4");
    const ahead = { ...four, x: 3, y: 0, z: 0 };
    expect(ghostAt(aim(null, 4.45, 0, 0.5), four, null, EMPTY)).toMatchObject({ x: 2 });
    expect(ghostAt(aim(null, 4.45, 0, 0.5), four, null, EMPTY, ahead)).toMatchObject({ x: 3 });
    expect(ghostAt(aim(null, 4.1, 0, 0.5), four, null, EMPTY, ahead)).toMatchObject({ x: 2 });
  });

  it("is nowhere when no placement grabbing the aimed stud is valid", () => {
    // Under a brick on the ground every placement is below it.
    const b = among([standing("b", "brick-1x1", 0, 0)]);
    expect(ghostAt(aim("b", 0.5, 0, 0.5, { x: 0, y: -1, z: 0 }), BRICK, null, b)).toBeNull();
    expect(ghostAt(aim("b", 0.5, 3, 0.5), BRICK, null, b)).toMatchObject({ x: 0, y: 3, z: 0 });
    // Against the side of a brick standing on another, a brick beside it holds on to nothing.
    const stack = among([standing("low", "brick-1x1", 0, 0), standing("high", "brick-1x1", 0, 0, 3)]);
    expect(ghostAt(aim("high", 1 - 0.01, 4, 0.5, { x: 1, y: 0, z: 0 }), held("brick-2x2"), null, stack)).toBeNull();
  });

  it("never goes where it would trap the player on foot, though a designer can put it there", () => {
    const feet = { x: 0.5 * STUD, y: 0, z: 0.5 * STUD };
    expect(ghostAt(aim(null, 0.5, 0, 0.5), BRICK, feet, EMPTY)).toBeNull();
    expect(ghostAt(aim(null, 0.5, 0, 0.5), BRICK, null, EMPTY)).not.toBeNull();
    expect(ghostAt(aim(null, 1.5, 0, 0.5), BRICK, feet, EMPTY)).toMatchObject({ x: 1, y: 0, z: 0 });
  });

  it("always grabs the stud cell aimed at", () => {
    const world = among([standing("a", "brick-1x8", 0, 0), standing("c", "brick-2x2", 3, 1, 3)]);
    const faces: Aimed[] = [];
    for (let x = -0.95; x < 9; x += 0.3) {
      faces.push(aim("a", x, 3, 0.4), aim(null, x, 0, 2.6));
      faces.push(aim("a", x, 1.5, 1 - 0.01, { x: 0, y: 0, z: 1 }));
    }
    for (const face of faces) {
      for (const shape of ["brick-1x8", "brick-2x4", "brick-corner", "brick-slope-3x2"] as const) {
        for (const turn of [0, 1, 2, 3] as const) {
          const ghost = ghostAt(face, held(shape, turn), null, world);
          if (ghost === null) continue;
          const grabbed = cellBeside(face.point, face.normal);
          expect(brickColumns(ghost)).toContainEqual({ x: grabbed.x, y: ghost.y, z: grabbed.z });
        }
      }
    }
  });
});
