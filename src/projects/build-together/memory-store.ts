import type { WorldSummary, WorldTally } from "./protocol";
import type { WorldStore } from "./server";
import { chunkOf, type ChunkKey } from "./world/chunks";
import { bareChunk, encodeCells, isBare, paintRuns, strokeRuns } from "./building/paint";
import type { Brick } from "./building/types";
import { hasStyle, SpatialIndex, type MoveChange, type PaintChange, type RestyleChange, type SavedChange } from "./world/world";

/**
 * The world store's local stand-in: worlds kept in the route's own memory, so
 * e2e runs never reach Supabase. It keeps the same rules as the database's
 * functions (`supabase/build-together.sql`); one Node process runs one request's
 * change at a time, which is what serialises a world's changes here.
 */

interface MemoryWorld {
  summary: WorldSummary;
  /** Orders the list by last change when two fall in the same millisecond. */
  touched: number;
  bricks: Map<string, Brick>;
  index: SpatialIndex;
  /** The ground's colours of each chunk with any paint. */
  paint: Map<ChunkKey, Uint8Array>;
  changes: SavedChange[];
  /** Every id ever placed. */
  placed: Set<string>;
}

export function createMemoryStore(): WorldStore {
  const worlds = new Map<string, MemoryWorld>();
  let clock = 0;

  function changed(world: MemoryWorld, change: SavedChange): void {
    world.changes.push(change);
    world.summary = { ...world.summary, seq: change.seq, bricks: world.bricks.size, updatedAt: new Date().toISOString() };
    world.touched = ++clock;
  }

  const head = (world: MemoryWorld) => world.changes.length;
  const tally = ({ summary: { seq, bricks, updatedAt } }: MemoryWorld): WorldTally => ({ seq, bricks, updatedAt });

  return {
    list(limit) {
      const sorted = [...worlds.values()].sort((a, b) => b.touched - a.touched);
      return Promise.resolve(sorted.slice(0, limit).map((w) => w.summary));
    },
    create(name) {
      const key = name.toLowerCase();
      for (const world of worlds.values()) if (world.summary.name.toLowerCase() === key) return Promise.resolve("taken");
      const summary: WorldSummary = { id: crypto.randomUUID(), name, seq: 0, bricks: 0, updatedAt: new Date().toISOString() };
      worlds.set(summary.id, {
        summary,
        touched: ++clock,
        bricks: new Map(),
        index: new SpatialIndex(),
        paint: new Map(),
        changes: [],
        placed: new Set(),
      });
      return Promise.resolve(summary);
    },
    world(id) {
      return Promise.resolve(worlds.get(id)?.summary ?? null);
    },
    delete(id) {
      return Promise.resolve(worlds.delete(id));
    },
    load(id, chunks) {
      const world = worlds.get(id);
      if (world === undefined) return Promise.resolve(null);
      const wanted = new Set(chunks);
      const bricks = [...world.bricks.values()].filter((b) => wanted.has(chunkOf(b)));
      const paint = chunks.flatMap((chunk) => {
        const cells = world.paint.get(chunk);
        return cells === undefined ? [] : [{ chunk, cells: encodeCells(cells) }];
      });
      return Promise.resolve({ bricks, paint, tally: tally(world) });
    },
    since(id, seq, limit) {
      const world = worlds.get(id);
      if (world === undefined) return Promise.resolve(null);
      return Promise.resolve({ head: head(world), changes: world.changes.slice(seq, seq + limit) });
    },
    place(id, brick) {
      const world = worlds.get(id);
      if (world === undefined) return Promise.resolve(null);
      if (world.placed.has(brick.id)) return Promise.resolve("duplicate");
      const removed = world.index.overlapping(brick);
      for (const gone of removed) {
        world.bricks.delete(gone.id);
        world.index.remove(gone);
      }
      world.bricks.set(brick.id, brick);
      world.index.add(brick);
      world.placed.add(brick.id);
      const change: SavedChange = { seq: head(world) + 1, placed: brick, removed: removed.map((b) => b.id).sort() };
      changed(world, change);
      return Promise.resolve({ change, tally: tally(world) });
    },
    remove(id, brickId) {
      const world = worlds.get(id);
      if (world === undefined) return Promise.resolve(null);
      const brick = world.bricks.get(brickId);
      if (brick === undefined) return Promise.resolve({ change: null, tally: tally(world) });
      world.bricks.delete(brickId);
      world.index.remove(brick);
      const change: SavedChange = { seq: head(world) + 1, placed: null, removed: [brickId] };
      changed(world, change);
      return Promise.resolve({ change, tally: tally(world) });
    },
    restyle(id, brickId, style) {
      const world = worlds.get(id);
      if (world === undefined) return Promise.resolve(null);
      const brick = world.bricks.get(brickId);
      if (brick === undefined || hasStyle(brick, style)) return Promise.resolve({ change: null, tally: tally(world) });
      const restyled: Brick = { ...brick, ...style };
      world.bricks.set(brickId, restyled);
      world.index.remove(brick);
      world.index.add(restyled);
      const change: RestyleChange = { seq: head(world) + 1, restyle: { id: brickId, ...style } };
      changed(world, change);
      return Promise.resolve({ change, tally: tally(world) });
    },
    paint(id, stroke) {
      const world = worlds.get(id);
      if (world === undefined) return Promise.resolve(null);
      for (const [chunk, runs] of strokeRuns(stroke)) {
        const cells = world.paint.get(chunk) ?? bareChunk();
        paintRuns(cells, runs, stroke.color);
        // A chunk painted back to bare is kept as nothing, as one never painted is.
        if (isBare(cells)) world.paint.delete(chunk);
        else world.paint.set(chunk, cells);
      }
      const change: PaintChange = { seq: head(world) + 1, paint: stroke };
      changed(world, change);
      return Promise.resolve({ change, tally: tally(world) });
    },
    move(id, bricks) {
      const world = worlds.get(id);
      if (world === undefined) return Promise.resolve(null);
      const unchanged = bricks.every((brick) => {
        const was = world.bricks.get(brick.id);
        return was !== undefined && was.shape === brick.shape && was.color === brick.color && was.material === brick.material;
      });
      if (!unchanged) return Promise.resolve("piece-changed");
      for (const brick of bricks) world.index.remove(world.bricks.get(brick.id) ?? brick);
      const removed = new Map<string, Brick>();
      for (const brick of bricks) for (const gone of world.index.overlapping(brick)) removed.set(gone.id, gone);
      for (const gone of removed.values()) {
        world.bricks.delete(gone.id);
        world.index.remove(gone);
      }
      for (const brick of bricks) {
        world.bricks.set(brick.id, brick);
        world.index.add(brick);
      }
      const change: MoveChange = { seq: head(world) + 1, moved: bricks, removed: [...removed.keys()].sort() };
      changed(world, change);
      return Promise.resolve({ change, tally: tally(world) });
    },
  };
}
