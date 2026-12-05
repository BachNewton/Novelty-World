import { CHUNK_STUDS, chunkKey, chunkOf, type ChunkKey } from "../world/chunks";
import { brickColumns, SHAPES, turnedSize } from "../building/shapes";
import { glowLevels, MAX_LEVEL, STEP_ACROSS, STEP_UP } from "./levels";
import type { ChunkLight, LightBrick, LightReply, LightRequest, LightWork } from "./messages";

/**
 * The light grid: a level of sky light and three of lamp light in every cell (a stud across, a plate up) of the
 * chunks held, spread through open cells by a flood from the sky and from glowing bricks, and kept up to date
 * brick by brick. Pure: the worker only passes messages to it.
 *
 * A cell is one of three kinds. OPEN: light passes into it (empty, or a brick light passes through). OPAQUE: a
 * brick, which holds only its own glow and lets nothing in. VIRTUAL: a cell outside every grid, which is open sky
 * holding no lamp light: above a chunk's span, in a chunk not held, and in a chunk that needs no grid. Below plate 0
 * is the ground, opaque and dark.
 */

const SIDE = CHUNK_STUDS;
const LAYER = SIDE * SIDE;
const SKY = 3;
const CHANNELS = 4;

const VIRTUAL = 0;
const OPEN = 1;
const OPAQUE = 2;

/** Cells above a chunk's tallest brick (or the tallest lamp shining into it) kept in its grid, so its top faces and light over its rooftops have cells. */
export const HEADROOM = 3;
/** A grid's height is a whole number of these, so it changes rarely as bricks go up and down. */
export const SPAN_STEP = 8;
/** How far a lamp's light can reach across, in studs: the chunks this near a lamp keep a grid for its light. */
const REACH = Math.ceil(MAX_LEVEL / STEP_ACROSS);

/** A cell's place in the world's grids: its chunk's slot times this, plus its index in the chunk. */
const SLOT_SPAN = 2 ** 24;
const MAX_HEIGHT = SLOT_SPAN / LAYER;
/** A neighbour that is a virtual cell, or the ground under plate 0. */
const OUTSIDE = -1;
const GROUND = -2;

const NOT_FRESH = Number.MAX_SAFE_INTEGER;

const UP = 4;
const DOWN = 5;

/** What a cell is to light, packed: its kind, and its glow's three levels above it. */
function packCell(kind: number, glow: number): number {
  return kind | (glow << 2);
}

function packGlow(brick: LightBrick): number {
  if (brick.glow === null) return 0;
  const [r, g, b] = glowLevels(brick.glow);
  return r | (g << 7) | (b << 14);
}

class Chunk {
  height = 0;
  kind = new Uint8Array(0);
  light = new Uint8Array(0);
  /** The glow of the cells that have one, by index: their levels packed seven bits a channel. */
  readonly glow = new Map<number, number>();
  /** The chunks along +x, −x, +z and −z that have grids. */
  readonly next: (Chunk | null)[] = [null, null, null, null];
  dirty = false;
  /** While a change is applied: where the cells this grid grew by begin, every one of them changed. */
  fresh = NOT_FRESH;

  constructor(
    readonly key: ChunkKey,
    readonly cx: number,
    readonly cz: number,
    readonly base: number,
  ) {}

  resize(height: number): void {
    if (height > MAX_HEIGHT) throw new Error(`light: chunk ${this.key} would be ${height} plates tall, past the grid's ${MAX_HEIGHT}`);
    const kind = new Uint8Array(height * LAYER);
    const light = new Uint8Array(height * LAYER * CHANNELS);
    const kept = Math.min(height, this.height) * LAYER;
    kind.set(this.kind.subarray(0, kept));
    light.set(this.light.subarray(0, kept * CHANNELS));
    for (let i = kept; i < height * LAYER; i++) light[i * CHANNELS + SKY] = MAX_LEVEL;
    for (const index of this.glow.keys()) if (index >= kept) this.glow.delete(index);
    this.kind = kind;
    this.light = light;
    this.height = height;
    this.dirty = true;
  }
}

/** The rectangle of stud columns a brick stands in: its turned footprint. */
function footprint(brick: LightBrick): { x0: number; x1: number; z0: number; z1: number } {
  const size = turnedSize(brick);
  return { x0: brick.x, x1: brick.x + size.x, z0: brick.z, z1: brick.z + size.z };
}

function brickTop(brick: LightBrick): number {
  return brick.y + SHAPES[brick.shape].plates;
}

function parseKey(key: ChunkKey): [number, number] {
  const [cx, cz] = key.split(",").map(Number);
  return [cx, cz];
}

export class LightWorld {
  private readonly bricks = new Map<string, LightBrick>();
  /** The bricks by the chunk of their corner stud, as they are loaded and let go. */
  private readonly cornered = new Map<ChunkKey, Set<string>>();
  /** The bricks by every chunk they stand in. */
  private readonly touching = new Map<ChunkKey, Set<string>>();
  private readonly glowing = new Map<string, LightBrick>();
  private readonly held = new Set<ChunkKey>();
  private readonly chunks = new Map<ChunkKey, Chunk>();
  private readonly slots: (Chunk | null)[] = [];
  private readonly freeSlots: number[] = [];
  private readonly buckets: number[][] = Array.from({ length: MAX_LEVEL + 1 }, () => []);
  private work: LightWork = { removed: 0, spread: 0 };

  /** A world lit from scratch with every cell flooded at once: what any sequence of `apply` must equal. */
  static fromScratch(load: NonNullable<LightRequest["load"]>): LightWorld {
    const world = new LightWorld();
    for (const { key, bricks } of load) {
      world.held.add(key);
      for (const brick of bricks) world.remember(brick);
    }
    for (const key of world.held) {
      const height = world.wantedHeight(key);
      if (height === 0) continue;
      const chunk = world.makeChunk(key);
      chunk.resize(height);
      chunk.kind.fill(OPEN);
    }
    for (const brick of world.bricks.values()) {
      world.forCells(brick, (chunk, index) => {
        chunk.kind[index] = brick.clear ? OPEN : OPAQUE;
        const glow = packGlow(brick);
        if (glow !== 0) chunk.glow.set(index, glow);
      });
    }
    world.floodAll();
    for (const chunk of world.chunks.values()) chunk.dirty = false;
    return world;
  }

  /** Applies a change and answers with the light of every chunk it changed. */
  apply(request: LightRequest): LightReply {
    this.work = { removed: 0, spread: 0 };
    const removed: LightBrick[] = [];
    const placed: LightBrick[] = [];
    const affected = new Set<ChunkKey>();
    const forget = (id: string) => {
      const brick = this.bricks.get(id);
      if (brick === undefined) return;
      this.forgetBrick(brick);
      removed.push(brick);
    };

    for (const key of request.drop ?? []) {
      this.held.delete(key);
      affected.add(key);
      for (const id of [...(this.cornered.get(key) ?? [])]) forget(id);
    }
    for (const id of request.remove ?? []) forget(id);
    for (const { key, bricks } of request.load ?? []) {
      this.held.add(key);
      affected.add(key);
      for (const id of [...(this.cornered.get(key) ?? [])]) forget(id);
      placed.push(...bricks);
    }
    placed.push(...(request.place ?? []));
    for (const brick of placed) {
      if (this.bricks.has(brick.id)) forget(brick.id);
      this.remember(brick);
    }
    for (const brick of [...removed, ...placed]) for (const key of this.chunksAffectedBy(brick)) affected.add(key);

    // Grids grow, appear and shrink to their spans: new cells start as the virtual cells they were, and the
    // cells a grid gives up become virtual before they go, so either way the light outside sees no jump.
    const targets = new Map<number, number>();
    const shrinking: [Chunk, number][] = [];
    const grown: [Chunk, number][] = [];
    for (const key of affected) {
      const wanted = this.held.has(key) ? this.wantedHeight(key) : 0;
      const chunk = this.chunks.get(key);
      const height = chunk?.height ?? 0;
      if (wanted > height) {
        const growing = chunk ?? this.makeChunk(key);
        growing.resize(wanted);
        growing.fresh = height * LAYER;
        grown.push([growing, height]);
      } else if (chunk !== undefined && wanted < height) {
        shrinking.push([chunk, wanted]);
      }
    }
    for (const brick of removed) this.forCells(brick, (chunk, index) => targets.set(chunk.base + index, packCell(OPEN, 0)));
    for (const [chunk, from] of grown) {
      for (let index = from * LAYER; index < chunk.height * LAYER; index++) targets.set(chunk.base + index, packCell(OPEN, 0));
      for (const id of this.touching.get(chunk.key) ?? []) {
        const brick = this.bricks.get(id);
        if (brick === undefined) throw new Error(`light: brick ${id} is indexed but not held`);
        this.forCells(brick, (cellChunk, index) => {
          if (cellChunk === chunk && index >= from * LAYER) targets.set(chunk.base + index, this.brickCell(brick));
        });
      }
    }
    for (const brick of placed) this.forCells(brick, (chunk, index) => targets.set(chunk.base + index, this.brickCell(brick)));
    for (const [chunk, wanted] of shrinking) {
      for (let index = wanted * LAYER; index < chunk.height * LAYER; index++) targets.set(chunk.base + index, packCell(VIRTUAL, 0));
    }

    const changed: number[] = [];
    for (const [id, target] of targets) {
      const chunk = this.chunkAt(id);
      const index = id - chunk.base;
      const kind = target & 3;
      const glow = target >> 2;
      if (chunk.kind[index] === kind && (chunk.glow.get(index) ?? 0) === glow) continue;
      chunk.kind[index] = kind;
      if (glow === 0) chunk.glow.delete(index);
      else chunk.glow.set(index, glow);
      changed.push(id);
    }
    if (changed.length > 0) for (let channel = 0; channel < CHANNELS; channel++) this.relight(changed, channel);
    for (const [chunk] of grown) chunk.fresh = NOT_FRESH;

    const bare: ChunkKey[] = [];
    for (const [chunk, wanted] of shrinking) {
      if (wanted === 0) {
        this.dropChunk(chunk);
        bare.push(chunk.key);
      } else {
        chunk.resize(wanted);
      }
    }
    return { lit: this.takeDirty(), bare, work: this.work };
  }

  /** Every grid's light, by chunk: for comparing two worlds. */
  grids(): Map<ChunkKey, { height: number; light: Uint8Array }> {
    const grids = new Map<ChunkKey, { height: number; light: Uint8Array }>();
    for (const chunk of this.chunks.values()) grids.set(chunk.key, { height: chunk.height, light: chunk.light });
    return grids;
  }

  /** The levels at a cell, red, green, blue and sky: what a face in front of it would read. */
  levelsAt(x: number, y: number, z: number): [number, number, number, number] {
    if (y < 0) return [0, 0, 0, 0];
    const chunk = this.chunks.get(chunkOf({ x, z }));
    if (chunk === undefined || y >= chunk.height) return [0, 0, 0, MAX_LEVEL];
    const at = (((y * SIDE + (z - chunk.cz * SIDE)) * SIDE + (x - chunk.cx * SIDE)) * CHANNELS);
    return [chunk.light[at], chunk.light[at + 1], chunk.light[at + 2], chunk.light[at + SKY]];
  }

  /** The memory the grids hold, in bytes: each cell's kind and its four levels. */
  bytes(): { total: number; byChunk: Map<ChunkKey, number> } {
    const byChunk = new Map<ChunkKey, number>();
    let total = 0;
    for (const chunk of this.chunks.values()) {
      const bytes = chunk.kind.byteLength + chunk.light.byteLength;
      byChunk.set(chunk.key, bytes);
      total += bytes;
    }
    return { total, byChunk };
  }

  get lastWork(): LightWork {
    return this.work;
  }

  // The bricks held, and the chunks that need a grid.

  private remember(brick: LightBrick): void {
    this.bricks.set(brick.id, brick);
    addTo(this.cornered, chunkOf(brick), brick.id);
    for (const key of this.chunksStoodIn(brick)) addTo(this.touching, key, brick.id);
    if (brick.glow !== null) this.glowing.set(brick.id, brick);
  }

  private forgetBrick(brick: LightBrick): void {
    this.bricks.delete(brick.id);
    removeFrom(this.cornered, chunkOf(brick), brick.id);
    for (const key of this.chunksStoodIn(brick)) removeFrom(this.touching, key, brick.id);
    this.glowing.delete(brick.id);
  }

  private chunksStoodIn(brick: LightBrick): Set<ChunkKey> {
    return new Set(brickColumns(brick).map((column) => chunkOf(column)));
  }

  /** The chunks whose grids a brick can change: those it stands in, and for a lamp every chunk within its reach. */
  private chunksAffectedBy(brick: LightBrick): ChunkKey[] {
    if (brick.glow === null) return [...this.chunksStoodIn(brick)];
    const { x0, x1, z0, z1 } = footprint(brick);
    const keys: ChunkKey[] = [];
    for (let cx = Math.floor((x0 - REACH) / SIDE); cx <= Math.floor((x1 - 1 + REACH) / SIDE); cx++) {
      for (let cz = Math.floor((z0 - REACH) / SIDE); cz <= Math.floor((z1 - 1 + REACH) / SIDE); cz++) keys.push(chunkKey(cx, cz));
    }
    return keys;
  }

  /**
   * A held chunk's grid reaches from plate 0 to its tallest brick, or the tallest lamp whose light could reach it,
   * plus the headroom, in whole steps; a chunk with neither needs no grid. So bare ground beside a lamp has cells
   * to be lit in, and a field far from any lamp costs nothing.
   */
  private wantedHeight(key: ChunkKey): number {
    let top = 0;
    for (const id of this.touching.get(key) ?? []) {
      const brick = this.bricks.get(id);
      if (brick !== undefined) top = Math.max(top, brickTop(brick));
    }
    const [cx, cz] = parseKey(key);
    for (const lamp of this.glowing.values()) {
      const { x0, x1, z0, z1 } = footprint(lamp);
      const dx = Math.max(0, cx * SIDE - (x1 - 1), x0 - (cx * SIDE + SIDE - 1));
      const dz = Math.max(0, cz * SIDE - (z1 - 1), z0 - (cz * SIDE + SIDE - 1));
      if ((dx + dz) * STEP_ACROSS < MAX_LEVEL) top = Math.max(top, brickTop(lamp));
    }
    return top === 0 ? 0 : Math.ceil((top + HEADROOM) / SPAN_STEP) * SPAN_STEP;
  }

  private brickCell(brick: LightBrick): number {
    return packCell(brick.clear ? OPEN : OPAQUE, packGlow(brick));
  }

  /** Calls `visit` with each cell of the brick that lies in a grid. */
  private forCells(brick: LightBrick, visit: (chunk: Chunk, index: number) => void): void {
    const plates = SHAPES[brick.shape].plates;
    for (const column of brickColumns(brick)) {
      const chunk = this.chunks.get(chunkOf(column));
      if (chunk === undefined) continue;
      const column0 = (column.z - chunk.cz * SIDE) * SIDE + (column.x - chunk.cx * SIDE);
      for (let y = brick.y; y < brick.y + plates && y < chunk.height; y++) visit(chunk, y * LAYER + column0);
    }
  }

  // The grids.

  private makeChunk(key: ChunkKey): Chunk {
    const [cx, cz] = parseKey(key);
    const slot = this.freeSlots.pop() ?? this.slots.length;
    const chunk = new Chunk(key, cx, cz, slot * SLOT_SPAN);
    this.slots[slot] = chunk;
    this.chunks.set(key, chunk);
    const near = [chunkKey(cx + 1, cz), chunkKey(cx - 1, cz), chunkKey(cx, cz + 1), chunkKey(cx, cz - 1)];
    near.forEach((nearKey, side) => {
      const other = this.chunks.get(nearKey);
      if (other === undefined) return;
      chunk.next[side] = other;
      other.next[side ^ 1] = chunk;
    });
    return chunk;
  }

  private dropChunk(chunk: Chunk): void {
    chunk.next.forEach((other, side) => {
      if (other !== null) other.next[side ^ 1] = null;
    });
    this.chunks.delete(chunk.key);
    const slot = chunk.base / SLOT_SPAN;
    this.slots[slot] = null;
    this.freeSlots.push(slot);
  }

  private chunkAt(id: number): Chunk {
    const chunk = this.slots.at(Math.floor(id / SLOT_SPAN));
    if (chunk === null || chunk === undefined) throw new Error(`light: no grid holds cell ${id}`);
    return chunk;
  }

  private takeDirty(): ChunkLight[] {
    const lit: ChunkLight[] = [];
    for (const chunk of this.chunks.values()) {
      if (!chunk.dirty) continue;
      chunk.dirty = false;
      lit.push({ key: chunk.key, cx: chunk.cx, cz: chunk.cz, height: chunk.height, light: chunk.light.slice() });
    }
    return lit;
  }

  /** The cell beside one, as its place in the grids, or `OUTSIDE` or `GROUND`. */
  private neighbour(chunk: Chunk, index: number, direction: number): number {
    const x = index & (SIDE - 1);
    const z = (index >> 5) & (SIDE - 1);
    switch (direction) {
      case 0:
        return x < SIDE - 1 ? chunk.base + index + 1 : across(chunk.next[0], index - (SIDE - 1));
      case 1:
        return x > 0 ? chunk.base + index - 1 : across(chunk.next[1], index + (SIDE - 1));
      case 2:
        return z < SIDE - 1 ? chunk.base + index + SIDE : across(chunk.next[2], index - (SIDE - 1) * SIDE);
      case 3:
        return z > 0 ? chunk.base + index - SIDE : across(chunk.next[3], index + (SIDE - 1) * SIDE);
      case UP:
        return index + LAYER < chunk.height * LAYER ? chunk.base + index + LAYER : OUTSIDE;
      default:
        return index >= LAYER ? chunk.base + index - LAYER : GROUND;
    }
  }

  /**
   * A cell's own light on a channel, before any spreads into it: a virtual cell's sky, a cell's glow, and for an
   * open cell the sky straight from the virtual cells beside it.
   */
  private base(chunk: Chunk, index: number, channel: number): number {
    const kind = chunk.kind[index];
    if (kind === VIRTUAL) return channel === SKY ? MAX_LEVEL : 0;
    if (channel !== SKY) return chunk.glow.size === 0 ? 0 : ((chunk.glow.get(index) ?? 0) >> (channel * 7)) & 127;
    if (kind === OPAQUE) return 0;
    let level = 0;
    for (let direction = 0; direction < 6; direction++) {
      const id = this.neighbour(chunk, index, direction);
      if (id === GROUND) continue;
      if (id !== OUTSIDE) {
        const other = this.chunkAt(id);
        if (other.kind[id - other.base] !== VIRTUAL) continue;
      }
      if (direction === UP) return MAX_LEVEL;
      level = Math.max(level, MAX_LEVEL - (direction === DOWN ? STEP_UP : STEP_ACROSS));
    }
    return level;
  }

  /** Every grid's light worked out at once from each cell's own. */
  private floodAll(): void {
    for (let channel = 0; channel < CHANNELS; channel++) {
      for (const chunk of this.chunks.values()) {
        for (let index = 0; index < chunk.height * LAYER; index++) {
          const level = this.base(chunk, index, channel);
          chunk.light[index * CHANNELS + channel] = level;
          if (level > 0) this.buckets[level].push(chunk.base + index);
        }
        chunk.dirty = true;
      }
      this.spread(channel);
    }
  }

  /**
   * Relights one channel after the cells `changed` changed kind or glow, as block games do: first every cell whose
   * light could have come through a changed cell is taken back to its own, outward from the changes while each
   * next cell is dimmer by at least the step between them; then light spreads again from the changed cells and
   * from every cell left lit at the edge of what was taken back. Only cells whose light could change are visited.
   */
  private relight(changed: number[], channel: number): void {
    const queue: number[] = [];
    const was: number[] = [];
    const set = (chunk: Chunk, index: number, level: number) => {
      const at = index * CHANNELS + channel;
      if (chunk.light[at] === level) return;
      chunk.light[at] = level;
      chunk.dirty = true;
    };
    for (const id of changed) {
      const chunk = this.chunkAt(id);
      const index = id - chunk.base;
      const level = this.base(chunk, index, channel);
      if (!this.amidFresh(chunk, index)) {
        queue.push(id);
        was.push(chunk.light[index * CHANNELS + channel]);
      }
      set(chunk, index, level);
      if (level > 0) this.buckets[level].push(id);
    }
    for (let i = 0; i < queue.length; i++) {
      this.work.removed++;
      const chunk = this.chunkAt(queue[i]);
      const index = queue[i] - chunk.base;
      const old = was[i];
      for (let direction = 0; direction < 6; direction++) {
        const id = this.neighbour(chunk, index, direction);
        if (id < 0) continue;
        const other = this.chunkAt(id);
        const at = id - other.base;
        const level = other.light[at * CHANNELS + channel];
        if (level === 0) continue;
        if (other.kind[at] === OPEN && level <= old - step(direction, channel, old)) {
          const own = this.base(other, at, channel);
          if (own < level) {
            set(other, at, own);
            queue.push(id);
            was.push(level);
            if (own > 0) this.buckets[own].push(id);
            continue;
          }
        }
        this.buckets[level].push(id);
      }
    }
    this.spread(channel);
  }

  /**
   * Whether a cell is new to its grid with nothing but new cells round it. Taking light back from it would only
   * revisit cells already taken back to their own and queued to spread, so a grid that grows (a chunk loaded) is
   * taken back only along its edge with the cells it had.
   */
  private amidFresh(chunk: Chunk, index: number): boolean {
    if (index < chunk.fresh) return false;
    for (let direction = 0; direction < 6; direction++) {
      const id = this.neighbour(chunk, index, direction);
      if (id < 0) continue;
      const other = this.chunkAt(id);
      if (id - other.base < other.fresh) return false;
    }
    return true;
  }

  /** Spreads light from the cells in the buckets, brightest first, so each cell is settled the first time it is taken. */
  private spread(channel: number): void {
    for (let level = MAX_LEVEL; level > 0; level--) {
      const bucket = this.buckets[level];
      for (let i = 0; i < bucket.length; i++) {
        const chunk = this.chunkAt(bucket[i]);
        const index = bucket[i] - chunk.base;
        if (chunk.light[index * CHANNELS + channel] !== level) continue;
        this.work.spread++;
        for (let direction = 0; direction < 6; direction++) {
          const id = this.neighbour(chunk, index, direction);
          if (id < 0) continue;
          const other = this.chunkAt(id);
          const at = id - other.base;
          if (other.kind[at] !== OPEN) continue;
          const reached = level - step(direction, channel, level);
          if (reached <= other.light[at * CHANNELS + channel]) continue;
          other.light[at * CHANNELS + channel] = reached;
          other.dirty = true;
          this.buckets[reached].push(id);
        }
      }
      bucket.length = 0;
    }
  }
}

/**
 * The fall from a cell at `level` to its neighbour that way: a stud across, a plate up or down, and nothing at all
 * straight down from full sky, so open sky reaches the ground undimmed down every column with nothing over it.
 */
function step(direction: number, channel: number, level: number): number {
  if (direction < UP) return STEP_ACROSS;
  return direction === DOWN && channel === SKY && level === MAX_LEVEL ? 0 : STEP_UP;
}

function across(chunk: Chunk | null, index: number): number {
  return chunk !== null && index < chunk.height * LAYER ? chunk.base + index : OUTSIDE;
}

function addTo(map: Map<ChunkKey, Set<string>>, key: ChunkKey, id: string): void {
  let set = map.get(key);
  if (set === undefined) {
    set = new Set();
    map.set(key, set);
  }
  set.add(id);
}

function removeFrom(map: Map<ChunkKey, Set<string>>, key: ChunkKey, id: string): void {
  const set = map.get(key);
  if (set === undefined) return;
  set.delete(id);
  if (set.size === 0) map.delete(key);
}
