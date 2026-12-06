import { brickLight } from "../building/material";
import type { Brick } from "../building/types";
import { chunkOf, type ChunkKey } from "../world/chunks";
import type { BrickDiff } from "../world/world";
import type { WorldView } from "../world/session";
import { lightBrick, type LightRequest } from "./messages";

function asLight(brick: Brick) {
  return lightBrick(brick, brickLight(brick.material, brick.color));
}

/** Each chunk's bricks among `keys`, by the chunk of their corner stud, every chunk named even with none. */
function bricksOf(world: WorldView, keys: readonly ChunkKey[]): NonNullable<LightRequest["load"]> {
  const byChunk = new Map(keys.map((key) => [key, [] as ReturnType<typeof asLight>[]]));
  for (const brick of world.bricks()) byChunk.get(chunkOf(brick))?.push(asLight(brick));
  return [...byChunk].map(([key, bricks]) => ({ key, bricks }));
}

/**
 * What the light worker is told, from the world as shown: the chunks loaded with their bricks, the chunks let go, and
 * the bricks placed and removed between, each through its material's `BrickLight`. `sent` is the chunks the worker
 * holds, kept up to date here.
 */
export function lightRequest(world: WorldView, diff: BrickDiff, sent: Set<ChunkKey>): LightRequest | null {
  const loaded = new Set(diff.loaded);
  const dropped = diff.dropped.filter((key) => sent.has(key));
  const gone = new Set(dropped);
  const place = diff.added.filter((brick) => !loaded.has(chunkOf(brick))).map(asLight);
  const remove = diff.removed.filter((brick) => !loaded.has(chunkOf(brick)) && !gone.has(chunkOf(brick))).map((brick) => brick.id);
  for (const key of dropped) sent.delete(key);
  for (const key of loaded) sent.add(key);
  if (loaded.size === 0 && dropped.length === 0 && place.length === 0 && remove.length === 0) return null;
  return { load: bricksOf(world, diff.loaded), drop: dropped, place, remove };
}

/** Everything the world shows loaded, for a worker starting afresh. */
export function lightOfWorld(world: WorldView, sent: Set<ChunkKey>): LightRequest {
  const loading = new Set(world.loadingChunks());
  const keys = world.heldChunks().filter((key) => !loading.has(key));
  sent.clear();
  for (const key of keys) sent.add(key);
  return { load: bricksOf(world, keys) };
}
