import { describe, expect, it } from "vitest";
import { MAX_PIECE, type Presence } from "../protocol";
import type { Aimed } from "./building";
import { STUD } from "./grid";
import { landing, landsAt, layoutOf, liftPiece, shifted } from "./piece";
import type { Shown } from "./studs";
import type { Brick } from "./types";
import { SpatialIndex, type Box } from "../world/world";

/**
 * What lifting and carrying a big piece costs, counted rather than timed: the bricks it walks and the box queries it
 * makes to lift it, to try a landing, and what travels for it. Run with `npm run check -- <this file>`.
 */

let ids = 0;
const id = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;

/** A building of `floors` floors of a 8×8 ring of 2×4s and 1×2s, on a slab of 4×8 plates, beside a 2,000-brick neighbourhood. */
function city(floors: number): { world: Brick[]; base: Brick } {
  const world: Brick[] = [];
  const add = (b: Omit<Brick, "id" | "color" | "material">) => {
    const brick = { ...b, id: id(), color: 3, material: 0 } as Brick;
    world.push(brick);
    return brick;
  };
  for (let x = 0; x < 40; x++) for (let z = 0; z < 50; z++) add({ shape: "brick-1x1", x: x * 2 + 40, y: 0, z: z * 2, turn: 0 });
  add({ shape: "brick-2x8", x: 0, y: 0, z: 0, turn: 1 });
  const base = add({ shape: "plate-4x8", x: 0, y: 3, z: 0, turn: 0 });
  add({ shape: "plate-4x8", x: 0, y: 3, z: 4, turn: 0 });
  for (let floor = 0; floor < floors; floor++) {
    const y = 4 + floor * 3;
    const odd = floor % 2;
    add({ shape: "brick-2x4", x: odd, y, z: 0, turn: 0 });
    add({ shape: "brick-2x4", x: 4 + odd, y, z: 0, turn: odd === 1 ? 1 : 0 });
    add({ shape: "brick-2x4", x: odd, y, z: 6, turn: 0 });
    add({ shape: "brick-2x4", x: 4, y, z: 6, turn: 0 });
    add({ shape: "brick-1x2", x: 0, y, z: 2, turn: 1 });
    add({ shape: "brick-1x2", x: 0, y, z: 4, turn: 1 });
    add({ shape: "brick-1x2", x: 7, y, z: 2, turn: 1 });
    add({ shape: "brick-1x2", x: 7, y, z: 4, turn: 1 });
  }
  return { world, base };
}

function counted(bricks: Brick[]): { shown: Shown; queries: () => number } {
  const index = new SpatialIndex();
  for (const brick of bricks) index.add(brick);
  let queries = 0;
  return {
    shown: {
      bricksIn: (box: Box) => {
        queries += 1;
        return index.inBox(box);
      },
      loaded: () => true,
    },
    queries: () => queries,
  };
}

describe("what a big piece costs", () => {
  it("lifting it, carrying it across the ground and sending it", () => {
    const floors = Math.floor((MAX_PIECE - 3) / 8);
    const { world, base } = city(floors);
    const { shown, queries } = counted(world);
    const lift = liftPiece(base, shown);
    if (!("piece" in lift)) throw new Error(`refused: ${lift.refused}`);
    const liftQueries = queries();
    const pieceIds = new Set(lift.piece.map((b) => b.id));
    const layout = layoutOf(lift.piece, base, 1);
    let tried = 0;
    let worst = 0;
    // The pointer swept across the ground, a stud a frame, and over the neighbourhood, where most places overlap.
    for (let x = -30; x < 120; x++) {
      const before = queries();
      const aimed: Aimed = { brick: null, point: { x: (x + 0.5) * STUD, y: 0, z: 20.5 * STUD }, normal: { x: 0, y: 1, z: 0 }, distance: 1 };
      landing(aimed, layout, shown, (offset) => {
        tried += 1;
        return landsAt(shifted(layout.bricks, offset), pieceIds, shown);
      }, null);
      worst = Math.max(worst, queries() - before);
    }
    const carry: Presence["carry"] = { grabbed: base.id, turn: 1, offset: { x: -123456, y: 0, z: 654321 } };
    const report = {
      bricks: world.length,
      piece: lift.piece.length,
      liftQueries,
      landingsTriedOver150Frames: tried,
      worstFrameQueries: worst,
      presenceCarryBytes: JSON.stringify(carry).length,
      moveRequestBytes: JSON.stringify({ op: "move", world: base.id, bricks: shifted(layout.bricks, { x: 0, y: 0, z: 0 }) }).length,
    };
    console.log(report);
    expect(lift.piece.length).toBeLessThanOrEqual(MAX_PIECE);
  });
});
