import { chunkKey, chunkOf, CHUNK_STUDS, type ChunkKey } from "../world/chunks";
import { brickColumns, SHAPES, type ShapeId } from "../building/shapes";
import type { Turn } from "../building/types";
import { glowLevels, MAX_LEVEL, STEP_ACROSS, STEP_UP, type Rgb } from "./levels";
import { LightWorld } from "./light-world";
import type { LightBrick, LightRequest } from "./messages";

/** Helpers for the light grid's tests: bricks, worlds held whole, and a slow reference to check the flood against. */

let nextId = 0;

export function brick(shape: ShapeId, x: number, y: number, z: number, options: { turn?: Turn; glow?: Rgb; clear?: boolean } = {}): LightBrick {
  return { id: `b${nextId++}`, shape, turn: options.turn ?? 0, x, y, z, glow: options.glow ?? null, clear: options.clear ?? false };
}

/** Loads for the chunks `held`, each with the bricks cornered in it. */
export function loads(bricks: LightBrick[], held: Iterable<ChunkKey>): NonNullable<LightRequest["load"]> {
  return [...held].map((key) => ({ key, bricks: bricks.filter((b) => chunkOf(b) === key) }));
}

/** Every chunk any of the bricks stands in, and those round them out to `margin` chunks. */
export function chunksAround(bricks: LightBrick[], margin = 1): Set<ChunkKey> {
  const keys = new Set<ChunkKey>();
  for (const b of bricks) {
    const cx = Math.floor(b.x / CHUNK_STUDS);
    const cz = Math.floor(b.z / CHUNK_STUDS);
    for (let dx = -margin; dx <= margin; dx++) for (let dz = -margin; dz <= margin; dz++) keys.add(chunkKey(cx + dx, cz + dz));
  }
  return keys;
}

/** A world with every chunk round the bricks held, lit from scratch. */
export function litWorld(bricks: LightBrick[], margin = 1): LightWorld {
  return LightWorld.fromScratch(loads(bricks, chunksAround(bricks, margin)));
}

/** Where two worlds' grids first differ, or null where they hold the same chunks, heights and levels. */
export function difference(a: LightWorld, b: LightWorld): string | null {
  const ga = a.grids();
  const gb = b.grids();
  for (const key of new Set([...ga.keys(), ...gb.keys()])) {
    const x = ga.get(key);
    const y = gb.get(key);
    if (x === undefined || y === undefined) return `chunk ${key}: a grid in only one (${x?.height ?? "none"} / ${y?.height ?? "none"})`;
    if (x.height !== y.height) return `chunk ${key}: heights ${x.height} / ${y.height}`;
    for (let i = 0; i < x.light.length; i++) {
      if (x.light[i] !== y.light[i]) {
        const cell = i >> 2;
        const at = `x ${cell & 31}, z ${(cell >> 5) & 31}, y ${cell >> 10}`;
        return `chunk ${key} at ${at}, channel ${i & 3}: ${x.light[i]} / ${y.light[i]}`;
      }
    }
  }
  return null;
}

/**
 * Light worked out the slow way, independently of the flood: every cell of the grids `world` holds starts at its
 * own light and takes the best of its neighbours' less the step, over and over until nothing changes. The grids'
 * extents come from `world`; which cells are bricks, their glow and everything else come from `bricks` alone.
 */
export function referenceDifference(world: LightWorld, bricks: LightBrick[]): string | null {
  const grids = world.grids();
  const cells = new Map<string, { solid: boolean; glow: [number, number, number] }>();
  for (const b of bricks) {
    for (const column of brickColumns(b)) {
      if (!grids.has(chunkOf(column))) continue;
      for (let y = b.y; y < b.y + SHAPES[b.shape].plates; y++) {
        cells.set(`${column.x},${y},${column.z}`, { solid: !b.clear, glow: b.glow === null ? [0, 0, 0] : glowLevels(b.glow) });
      }
    }
  }
  const inGrid = (x: number, y: number, z: number) => {
    const grid = grids.get(chunkOf({ x, z }));
    return grid !== undefined && y >= 0 && y < grid.height;
  };
  const value = new Map<string, number[]>();
  const levels = (x: number, y: number, z: number): number[] => {
    if (y < 0) return [0, 0, 0, 0];
    if (!inGrid(x, y, z)) return [0, 0, 0, MAX_LEVEL];
    return value.get(`${x},${y},${z}`) ?? [0, 0, 0, 0];
  };
  const all: [number, number, number][] = [];
  for (const [key, grid] of grids) {
    const [cx, cz] = key.split(",").map(Number);
    for (let y = 0; y < grid.height; y++) {
      for (let z = 0; z < CHUNK_STUDS; z++) for (let x = 0; x < CHUNK_STUDS; x++) all.push([cx * CHUNK_STUDS + x, y, cz * CHUNK_STUDS + z]);
    }
  }
  const sides: [number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
  for (let changed = true; changed; ) {
    changed = false;
    for (const [x, y, z] of all) {
      const cell = cells.get(`${x},${y},${z}`);
      const next = cell === undefined ? [0, 0, 0, 0] : [...cell.glow, 0];
      if (cell === undefined || !cell.solid) {
        for (const [dx, dy, dz] of sides) {
          const from = levels(x + dx, y + dy, z + dz);
          for (let channel = 0; channel < 4; channel++) {
            const fall = dy === 0 ? STEP_ACROSS : dy === 1 && channel === 3 && from[channel] === MAX_LEVEL ? 0 : STEP_UP;
            next[channel] = Math.max(next[channel], from[channel] - fall);
          }
        }
      }
      const key = `${x},${y},${z}`;
      const old = value.get(key) ?? [0, 0, 0, 0];
      if (next.some((level, channel) => level !== old[channel])) {
        value.set(key, next);
        changed = true;
      }
    }
  }
  for (const [x, y, z] of all) {
    const want = levels(x, y, z);
    const got = world.levelsAt(x, y, z);
    for (let channel = 0; channel < 4; channel++) {
      if (want[channel] !== got[channel]) return `${x},${y},${z} channel ${channel}: reference ${want[channel]}, grid ${got[channel]}`;
    }
  }
  return null;
}

const SHAPE_IDS = Object.keys(SHAPES) as ShapeId[];

/** A seeded random number in [0, 1): mulberry32. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A random walk of changes as a client sees them, checked after each step against the world lit from scratch:
 * bricks placed and removed (never two in a cell, as the world never allows), some glowing in random colours and
 * some letting light through, and chunks loaded and let go, the bricks of a chunk not held being the server's alone.
 * Returns the first step whose light differs, or null.
 */
export function randomWalk(options: { seed: number; steps: number; span: number; tall: number; checkEvery?: number }): string | null {
  const rand = seeded(options.seed);
  const all = new Map<string, LightBrick>();
  const filled = new Set<string>();
  const held = new Set<ChunkKey>();
  const origin = CHUNK_STUDS - Math.floor(options.span / 2);
  const area = new Set<ChunkKey>();
  for (let x = origin - CHUNK_STUDS; x < origin + options.span + CHUNK_STUDS; x += CHUNK_STUDS) {
    for (let z = origin - CHUNK_STUDS; z < origin + options.span + CHUNK_STUDS; z += CHUNK_STUDS) area.add(chunkOf({ x, z }));
  }
  const world = new LightWorld();
  const cellsOf = (b: LightBrick) => brickColumns(b).flatMap((c) => Array.from({ length: SHAPES[b.shape].plates }, (_, dy) => `${c.x},${b.y + dy},${c.z}`));
  const glow = (): Rgb | undefined => (rand() < 0.15 ? [rand(), rand(), rand()] : undefined);
  for (const key of area) if (rand() < 0.7) held.add(key);
  world.apply({ load: loads([], held) });
  for (let stepIndex = 0; stepIndex < options.steps; stepIndex++) {
    const roll = rand();
    if (roll < 0.06) {
      const key = [...area][Math.floor(rand() * area.size)];
      const cornered = [...all.values()].filter((b) => chunkOf(b) === key);
      if (held.has(key)) {
        held.delete(key);
        world.apply({ drop: [key] });
      } else {
        held.add(key);
        world.apply({ load: [{ key, bricks: cornered }] });
      }
    } else if (roll < 0.35 && all.size > 0) {
      const ids = [...all.keys()];
      const gone = all.get(ids[Math.floor(rand() * ids.length)]);
      if (gone === undefined) throw new Error("random walk: no such brick");
      all.delete(gone.id);
      for (const cell of cellsOf(gone)) filled.delete(cell);
      if (held.has(chunkOf(gone))) world.apply({ remove: [gone.id] });
    } else {
      const shape = SHAPE_IDS[Math.floor(rand() * SHAPE_IDS.length)];
      const placed = brick(shape, origin + Math.floor(rand() * options.span), Math.floor(rand() * options.tall), origin + Math.floor(rand() * options.span), {
        turn: Math.floor(rand() * 4) as Turn,
        glow: glow(),
        clear: rand() < 0.1,
      });
      const cells = cellsOf(placed);
      if (cells.some((cell) => filled.has(cell))) continue;
      for (const cell of cells) filled.add(cell);
      all.set(placed.id, placed);
      if (held.has(chunkOf(placed))) world.apply({ place: [placed] });
    }
    if (stepIndex % (options.checkEvery ?? 1) !== 0) continue;
    const scratch = LightWorld.fromScratch(loads([...all.values()], held));
    const differs = difference(world, scratch);
    if (differs !== null) return `step ${stepIndex}: ${differs}`;
  }
  return null;
}
