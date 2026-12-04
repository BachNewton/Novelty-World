import { describe, expect, it } from "vitest";
import { ghostAt, groundHit, PLAY_REACH, type Aimed, type Held } from "./building";
import { PLATE, STUD } from "./grid";
import type { Brick } from "./types";
import { brickInBox, type Box } from "./world";

const BRICK: Held = { shape: "brick-1x1", turn: 0, color: 0 };

const EMPTY = () => [];
const among = (bricks: Brick[]) => (box: Box) => bricks.filter((brick) => brickInBox(brick, box));

describe("where a held brick goes", () => {
  it("is out of reach past the player's arm", () => {
    const eye = { x: 0, y: 1.6, z: 0 };
    const steep = { x: 0, y: -0.8, z: -0.6 };
    expect(groundHit(eye, steep, PLAY_REACH)).not.toBeNull();
    const shallow = { x: 0, y: -0.2, z: -Math.sqrt(1 - 0.04) };
    expect(groundHit(eye, shallow, PLAY_REACH)).toBeNull();
  });

  it("never goes below the ground, even against the underside of a brick on it", () => {
    const underside: Aimed = { brick: "b", point: { x: 0.4, y: 0, z: 0.4 }, normal: { x: 0, y: -1, z: 0 }, distance: 1 };
    const b = among([{ ...BRICK, id: "b", x: 0, y: 0, z: 0 }]);
    expect(ghostAt(underside, BRICK, null, b)).toBeNull();
    const top: Aimed = { brick: "b", point: { x: 0.4, y: 3 * PLATE, z: 0.4 }, normal: { x: 0, y: 1, z: 0 }, distance: 1 };
    expect(ghostAt(top, BRICK, null, b)).toMatchObject({ x: 0, y: 3, z: 0 });
  });

  it("never goes where it would trap the player on foot, though a designer can put it there", () => {
    const feet = { x: 0.5 * STUD, y: 0, z: 0.5 * STUD };
    const underFoot: Aimed = { brick: null, point: { x: feet.x, y: 0, z: feet.z }, normal: { x: 0, y: 1, z: 0 }, distance: 1.6 };
    expect(ghostAt(underFoot, BRICK, feet, EMPTY)).toBeNull();
    expect(ghostAt(underFoot, BRICK, null, EMPTY)).not.toBeNull();
    const beside: Aimed = { ...underFoot, point: { x: feet.x + STUD, y: 0, z: feet.z } };
    expect(ghostAt(beside, BRICK, feet, EMPTY)).toMatchObject({ x: 1, y: 0, z: 0 });
  });
});
