import { describe, expect, it } from "vitest";
import { brickLight, MATERIALS, type Material } from "../building/material";
import type { Brick } from "../building/types";
import { chunkKey, chunkOf, type ChunkKey } from "../world/chunks";
import { brickBox, BrickWorld, type BrickDiff } from "../world/world";
import { lightRequest } from "./light-feed";
import { LightWorld } from "./light-world";
import { lightBrick } from "./messages";
import { difference, seeded } from "./testing";

let next = 0;
function brick(x: number, z: number, material: Material, color = 11): Brick {
  next += 1;
  return { id: `00000000-0000-0000-0000-${String(next).padStart(12, "0")}`, shape: "brick-2x2", x, y: 0, z, turn: 0, color, material };
}

/** The light of what the world shows, worked out from scratch: what the worker fed by the diffs must hold. */
function shownLight(world: BrickWorld): LightWorld {
  const loading = new Set(world.loadingChunks());
  const held = world.heldChunks().filter((key) => !loading.has(key));
  const byChunk = new Map<ChunkKey, Brick[]>(held.map((key) => [key, []]));
  for (const b of world.bricks()) byChunk.get(chunkOf(b))?.push(b);
  return LightWorld.fromScratch([...byChunk].map(([key, bricks]) => ({ key, bricks: bricks.map((b) => lightBrick(b, brickLight(b.material, b.color))) })));
}

describe("the light worker fed from the world's diffs", () => {
  // The worker's copy of the bricks and chunks is a second copy of the world shown: every kind of step the world
  // takes (loads, saved and pending changes, drops, starting over) must reach it, or a lamp lights what isn't there.
  it("holds the light of exactly what the world shows, step after step", () => {
    const random = seeded(7);
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    const keys = [-1, 0, 1].flatMap((cx) => [-1, 0].map((cz) => chunkKey(cx, cz)));
    const world = new BrickWorld();
    const worker = new LightWorld();
    const sent = new Set<ChunkKey>();
    let seq = 0;
    const feed = (diff: BrickDiff) => {
      const request = lightRequest(world, diff, sent);
      if (request !== null) worker.apply(request);
      expect(difference(worker, shownLight(world))).toBeNull();
    };
    const somewhere = (material: Material) => brick(Math.floor(random() * 90) - 32, Math.floor(random() * 58) - 32, material, Math.floor(random() * 24));
    const materials = [MATERIALS.solid, MATERIALS.seeThrough, MATERIALS.glowing] as const;

    world.requestChunks(keys);
    feed(world.receiveLoad(keys, seq, Array.from({ length: 12 }, () => somewhere(pick(materials))).filter((b) => keys.includes(chunkOf(b)))));
    for (let step = 0; step < 40; step++) {
      const roll = random();
      if (roll < 0.35) {
        seq += 1;
        const placed = somewhere(pick(materials));
        feed(world.receive({ seq, placed, removed: world.inBox(brickBox(placed)).map((b) => b.id) }));
      } else if (roll < 0.55) {
        const shown = [...world.bricks()];
        if (shown.length === 0) continue;
        seq += 1;
        feed(world.receive({ seq, placed: null, removed: [pick(shown).id] }));
      } else if (roll < 0.68) {
        feed(world.addPending({ kind: "place", brick: somewhere(pick(materials)) }).diff);
      } else if (roll < 0.78) {
        // A piece of one brick moved, often into another chunk: its light leaves the one place and lights the other.
        const saved = [...world.bricks()].filter((b) => !world.isPending(b.id));
        if (saved.length === 0) continue;
        const from = pick(saved);
        const to = somewhere(from.material);
        const moved = { ...from, x: to.x, z: to.z };
        const pending = random() < 0.5;
        if (pending) {
          feed(world.addPending({ kind: "move", bricks: [moved] }).diff);
        } else {
          seq += 1;
          feed(world.receive({ seq, moved: [moved], removed: world.inBox(brickBox(moved)).filter((b) => b.id !== from.id).map((b) => b.id) }));
        }
      } else if (roll < 0.85) {
        const key = pick(keys);
        const saved = [...world.bricks()].filter((b) => chunkOf(b) === key && !world.isPending(b.id));
        feed(world.dropChunks([key]));
        world.requestChunks([key]);
        feed(world.receiveLoad([key], seq, saved));
      } else {
        const reloading = world.rejoin();
        feed(world.receiveLoad(reloading, seq, [...world.bricks()].filter((b) => !world.isPending(b.id))));
      }
    }
  });
});
