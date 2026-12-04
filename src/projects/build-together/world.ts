import { brickColumns, SHAPES, turnedSize } from "./shapes";
import type { Brick, Cell } from "./types";

/**
 * A world as one client holds it: the bricks of the chunks round its player,
 * kept current by the server's saved changes, applied in sequence order, with
 * the player's own changes shown at once while they wait to be saved.
 *
 * Pure: no I/O and no clock. The session (`session.ts`) feeds it what arrives
 * from the server and the relay, and asks it what to fetch.
 */

/** A chunk is a column of the world this many studs square: the size of the toy system's big baseplate. */
export const CHUNK_STUDS = 32;

/** A chunk's name, `"cx,cz"`: on the wire, in the database and as a map key. */
export type ChunkKey = string;

export function chunkKey(cx: number, cz: number): ChunkKey {
  return `${cx},${cz}`;
}

/** The chunk a brick belongs to: the one holding its corner stud. */
export function chunkOf(brick: Pick<Brick, "x" | "z">): ChunkKey {
  return chunkKey(Math.floor(brick.x / CHUNK_STUDS), Math.floor(brick.z / CHUNK_STUDS));
}

/** Every chunk within `radius` studs of `point` along each axis. */
export function chunksAround(point: { x: number; z: number }, radius: number): ChunkKey[] {
  const keys: ChunkKey[] = [];
  const cx0 = Math.floor((point.x - radius) / CHUNK_STUDS);
  const cx1 = Math.floor((point.x + radius) / CHUNK_STUDS);
  const cz0 = Math.floor((point.z - radius) / CHUNK_STUDS);
  const cz1 = Math.floor((point.z + radius) / CHUNK_STUDS);
  for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) keys.push(chunkKey(cx, cz));
  return keys;
}

/** A box of grid cells, from its lowest corner cell, in studs across and plates up. */
export interface Box extends Cell {
  sx: number;
  sy: number;
  sz: number;
}

type Placed = Pick<Brick, "x" | "y" | "z" | "shape" | "turn">;

/** The box round a brick: its turned footprint through its height. An L-shaped corner leaves one column of it empty. */
export function brickBox(brick: Placed): Box {
  const size = turnedSize(brick);
  return { x: brick.x, y: brick.y, z: brick.z, sx: size.x, sy: size.plates, sz: size.z };
}

export function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.sx && b.x < a.x + a.sx && a.y < b.y + b.sy && b.y < a.y + a.sy && a.z < b.z + b.sz && b.z < a.z + a.sz
  );
}

/**
 * A stud column as one number, for the database's overlap test: unique for
 * every column within `MAX_COORD` (2^20) of the origin, and exact in a double.
 */
export function columnKey(x: number, z: number): number {
  return (x + 2 ** 20) * 2 ** 21 + (z + 2 ** 20);
}

/**
 * Whether two bricks share a grid cell: a stud column both stand on, at a
 * height both fill. A brick fills its whole height in every column it stands
 * on, which is what lets the database test overlap by columns and heights.
 */
export function bricksOverlap(a: Placed, b: Placed): boolean {
  if (!boxesOverlap(brickBox(a), brickBox(b))) return false;
  const columns = new Set(brickColumns(a).map((c) => columnKey(c.x, c.z)));
  return brickColumns(b).some((c) => columns.has(columnKey(c.x, c.z)));
}

/** Whether a brick fills any cell of `box`. */
export function brickInBox(brick: Placed, box: Box): boolean {
  if (!boxesOverlap(brickBox(brick), box)) return false;
  return brickColumns(brick).some((c) => c.x >= box.x && c.x < box.x + box.sx && c.z >= box.z && c.z < box.z + box.sz);
}

const SIZES = Object.values(SHAPES);
/** The longest footprint of any shape, in studs. */
export const MAX_FOOTPRINT = Math.max(...SIZES.map((s) => Math.max(s.x, s.z)));
/** The tallest shape, in plates. */
const MAX_PLATES = Math.max(...SIZES.map((s) => s.plates));

/** Every chunk a brick overlapping `box` can belong to: its corner is at most a footprint behind the box. */
export function chunksReaching(box: Box): ChunkKey[] {
  const reach = MAX_FOOTPRINT - 1;
  return chunksBetween(box.x - reach, box.x + box.sx - 1, box.z - reach, box.z + box.sz - 1);
}

function chunksBetween(x0: number, x1: number, z0: number, z1: number): ChunkKey[] {
  const keys: ChunkKey[] = [];
  for (let cx = Math.floor(x0 / CHUNK_STUDS); cx <= Math.floor(x1 / CHUNK_STUDS); cx++) {
    for (let cz = Math.floor(z0 / CHUNK_STUDS); cz <= Math.floor(z1 / CHUNK_STUDS); cz++) keys.push(chunkKey(cx, cz));
  }
  return keys;
}

/**
 * Bricks by where they are, for finding what overlaps a brick or a box. Each brick sits in
 * the bucket of its corner; buckets are a footprint wide and a brick tall, so a
 * box's overlaps are in the few buckets at most one bucket behind it.
 * Overlapping bricks are allowed: a client briefly holds them while chunks
 * loaded at different moments catch up with each other.
 */
export class SpatialIndex {
  private readonly buckets = new Map<string, Map<string, Brick>>();
  private static readonly XZ = MAX_FOOTPRINT;
  private static readonly Y = MAX_PLATES;

  private static key(x: number, y: number, z: number): string {
    return `${x},${y},${z}`;
  }

  private static bucketOf(brick: Brick): string {
    return SpatialIndex.key(
      Math.floor(brick.x / SpatialIndex.XZ),
      Math.floor(brick.y / SpatialIndex.Y),
      Math.floor(brick.z / SpatialIndex.XZ),
    );
  }

  add(brick: Brick): void {
    const key = SpatialIndex.bucketOf(brick);
    let bucket = this.buckets.get(key);
    if (bucket === undefined) {
      bucket = new Map();
      this.buckets.set(key, bucket);
    }
    bucket.set(brick.id, brick);
  }

  remove(brick: Brick): void {
    const key = SpatialIndex.bucketOf(brick);
    const bucket = this.buckets.get(key);
    bucket?.delete(brick.id);
    if (bucket?.size === 0) this.buckets.delete(key);
  }

  /** The bricks that share a cell with `brick`. */
  overlapping(brick: Placed): Brick[] {
    return this.near(brickBox(brick)).filter((b) => bricksOverlap(b, brick));
  }

  /** The bricks filling any cell of `box`. */
  inBox(box: Box): Brick[] {
    return this.near(box).filter((b) => brickInBox(b, box));
  }

  /** The bricks whose boxes overlap `box`. */
  private near(box: Box): Brick[] {
    const { XZ, Y } = SpatialIndex;
    const found: Brick[] = [];
    const bx0 = Math.floor((box.x - XZ + 1) / XZ);
    const bx1 = Math.floor((box.x + box.sx - 1) / XZ);
    const by0 = Math.floor((box.y - Y + 1) / Y);
    const by1 = Math.floor((box.y + box.sy - 1) / Y);
    const bz0 = Math.floor((box.z - XZ + 1) / XZ);
    const bz1 = Math.floor((box.z + box.sz - 1) / XZ);
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        for (let bz = bz0; bz <= bz1; bz++) {
          const bucket = this.buckets.get(SpatialIndex.key(bx, by, bz));
          if (bucket === undefined) continue;
          for (const brick of bucket.values()) if (boxesOverlap(box, brickBox(brick))) found.push(brick);
        }
      }
    }
    return found;
  }
}

/** A change as the server saved it: the world's `seq`-th, placing a brick (removing what it overlapped) or removing one. */
export interface SavedChange {
  seq: number;
  placed: Brick | null;
  /** The ids it removed: what the placed brick overlapped, or the one brick removed. */
  removed: string[];
}

/** What a step changed in the bricks shown. */
export interface BrickDiff {
  added: Brick[];
  removed: Brick[];
  /** This player's changes that stopped being pending, saved or refused, by the brick placed or removed. */
  settled: string[];
}

/** One of this player's own changes, shown before it is saved. */
export type PendingChange = { kind: "place"; brick: Brick } | { kind: "remove"; id: string };

/** A pending change as the world holds it: handed back to `settlePending`. */
export interface Pending {
  change: PendingChange;
  /** Once the server has answered: the sequence number after which the world shows its result. */
  settledAt: number | null;
}

type ChunkState = { loading: true } | { loading: false; at: number };

function sameBrick(a: Brick, b: Brick): boolean {
  return (
    a.id === b.id && a.shape === b.shape && a.x === b.x && a.y === b.y && a.z === b.z && a.turn === b.turn && a.color === b.color
  );
}

export class BrickWorld {
  /** The saved bricks of the chunks held. */
  private readonly saved = new Map<string, Brick>();
  private readonly index = new SpatialIndex();
  private readonly byChunk = new Map<ChunkKey, Set<string>>();
  private readonly chunks = new Map<ChunkKey, ChunkState>();
  /** The last change applied, every one before it applied too; null until the first load says where the world is. */
  private seq: number | null = null;
  /** Changes received ahead of the next one due, by sequence number. */
  private readonly ahead = new Map<number, SavedChange>();
  /** Changes applied while a chunk was loading, replayed into it if they are newer than what it loads. */
  private replay: SavedChange[] = [];
  private pending: Pending[] = [];
  /** While a step runs: each brick it touched, as it was shown before. */
  private before: Map<string, Brick | undefined> | null = null;
  /** While a step runs: the pending changes it resolved. */
  private settled: string[] = [];

  /** The last sequence number applied, or null while the world waits for its first load. */
  get appliedSeq(): number | null {
    return this.seq;
  }

  /** A change is missing: one after it arrived, and the server must be asked for what came between. */
  hasGap(): boolean {
    return this.seq !== null && this.ahead.size > 0;
  }

  isLoading(): boolean {
    for (const state of this.chunks.values()) if (state.loading) return true;
    return false;
  }

  /** The chunks this world holds or is loading. */
  heldChunks(): ChunkKey[] {
    return [...this.chunks.keys()];
  }

  // ---- Chunks -----------------------------------------------------------

  /** Marks the chunks not yet held as loading and returns them: the ones to fetch. */
  requestChunks(keys: Iterable<ChunkKey>): ChunkKey[] {
    const fetch: ChunkKey[] = [];
    for (const key of keys) {
      if (this.chunks.has(key)) continue;
      this.chunks.set(key, { loading: true });
      fetch.push(key);
    }
    return fetch;
  }

  /** Lets go of chunks: their bricks leave, and a load still on its way for them is ignored. */
  dropChunks(keys: Iterable<ChunkKey>): BrickDiff {
    return this.step(() => {
      for (const key of keys) {
        this.clearChunk(key);
        this.chunks.delete(key);
      }
      if (!this.isLoading()) this.replay = [];
    });
  }

  /**
   * Starts over from the server, as if joining again: every chunk held is
   * loaded afresh, and its bricks stay shown until that load replaces them.
   * Returns the chunks to fetch, in one load.
   */
  rejoin(): ChunkKey[] {
    this.seq = null;
    this.replay = [];
    for (const key of this.chunks.keys()) this.chunks.set(key, { loading: true });
    return [...this.chunks.keys()];
  }

  /**
   * The bricks of `keys` as the server read them at sequence number `at`.
   * The first load sets where the world is, and the changes received while it
   * was on its way that are newer are applied on top. A later load's chunks are
   * brought up to the world's changes applied meanwhile that are newer than it.
   */
  receiveLoad(keys: readonly ChunkKey[], at: number, bricks: readonly Brick[]): BrickDiff {
    return this.step(() => {
      const accepted = new Set<ChunkKey>();
      for (const key of keys) {
        if (this.chunks.get(key)?.loading !== true) continue;
        this.clearChunk(key);
        this.chunks.set(key, { loading: false, at });
        accepted.add(key);
      }
      for (const brick of bricks) {
        const key = chunkOf(brick);
        if (!keys.includes(key)) throw new Error(`build together: loaded brick ${brick.id} is outside the chunks asked for`);
        if (accepted.has(key)) this.addSaved(brick);
      }
      if (this.seq === null) {
        this.seq = at;
        for (const seq of this.ahead.keys()) if (seq <= at) this.ahead.delete(seq);
      } else {
        for (const change of this.replay) if (change.seq > at) this.applyTo(change, accepted);
      }
      this.drain();
      if (!this.isLoading()) this.replay = [];
    });
  }

  // ---- Saved changes ----------------------------------------------------

  /** A saved change, from the relay or the server, in any order and any number of times. */
  receive(change: SavedChange): BrickDiff {
    return this.step(() => {
      if (this.seq !== null && change.seq <= this.seq) return;
      this.ahead.set(change.seq, change);
      this.drain();
    });
  }

  private drain(): void {
    if (this.seq === null) return;
    for (let next = this.ahead.get(this.seq + 1); next !== undefined; next = this.ahead.get(this.seq + 1)) {
      this.ahead.delete(next.seq);
      this.apply(next);
    }
    this.settle();
  }

  /** The next change in order. A placed brick goes in only where its chunk was loaded before it. */
  private apply(change: SavedChange): void {
    for (const id of change.removed) this.removeSaved(id);
    if (change.placed !== null) {
      const state = this.chunks.get(chunkOf(change.placed));
      if (state?.loading === false && state.at < change.seq) this.addSaved(change.placed);
    }
    this.seq = change.seq;
    if (this.isLoading()) this.replay.push(change);
  }

  /** A change newer than a freshly loaded chunk, for that chunk only. */
  private applyTo(change: SavedChange, keys: ReadonlySet<ChunkKey>): void {
    for (const id of change.removed) {
      const brick = this.saved.get(id);
      if (brick !== undefined && keys.has(chunkOf(brick))) this.removeSaved(id);
    }
    if (change.placed !== null && keys.has(chunkOf(change.placed))) this.addSaved(change.placed);
  }

  // ---- This player's own changes -----------------------------------------

  /** Shows one of this player's changes at once, until `settlePending` resolves it. */
  addPending(change: PendingChange): { pending: Pending; diff: BrickDiff } {
    const pending: Pending = { change, settledAt: null };
    const diff = this.step(() => {
      this.touchPending(change);
      this.pending.push(pending);
    });
    return { pending, diff };
  }

  /**
   * The server's answer to a pending change: saved, so its result shows once
   * the world has applied sequence number `at` (its own, or the world's head
   * when there was nothing to change); or refused (null), so it is undone now.
   */
  settlePending(pending: Pending, at: number | null): BrickDiff {
    return this.step(() => {
      if (at === null) this.dropPending(pending);
      else pending.settledAt = at;
      this.settle();
    });
  }

  private settle(): void {
    const seq = this.seq;
    if (seq === null) return;
    for (const pending of [...this.pending]) {
      if (pending.settledAt !== null && pending.settledAt <= seq) this.dropPending(pending);
    }
  }

  private dropPending(pending: Pending): void {
    this.touchPending(pending.change);
    this.pending = this.pending.filter((p) => p !== pending);
    this.settled.push(pending.change.kind === "place" ? pending.change.brick.id : pending.change.id);
  }

  private touchPending(change: PendingChange): void {
    if (change.kind === "remove") {
      this.touch(change.id);
      return;
    }
    this.touch(change.brick.id);
    for (const brick of this.index.overlapping(change.brick)) this.touch(brick.id);
    for (const p of this.pending) {
      if (p.change.kind === "place" && bricksOverlap(p.change.brick, change.brick)) this.touch(p.change.brick.id);
    }
  }

  // ---- What is shown ----------------------------------------------------

  /**
   * The brick shown under `id`: this player's newest pending change to it, else
   * the saved one, unless a newer pending brick overlaps it or a pending
   * removal takes it.
   */
  brick(id: string): Brick | undefined {
    let found: Brick | undefined;
    let from = -1;
    for (let i = this.pending.length - 1; i >= 0 && found === undefined; i--) {
      const change = this.pending[i].change;
      if (change.kind === "remove" && change.id === id) return undefined;
      if (change.kind === "place" && change.brick.id === id) {
        found = change.brick;
        from = i;
      }
    }
    found ??= this.saved.get(id);
    if (found === undefined) return undefined;
    for (let i = from + 1; i < this.pending.length; i++) {
      const change = this.pending[i].change;
      if (change.kind === "place" && change.brick.id !== id && bricksOverlap(change.brick, found)) return undefined;
    }
    return found;
  }

  isPending(id: string): boolean {
    return this.pending.some((p) => (p.change.kind === "place" ? p.change.brick.id : p.change.id) === id);
  }

  /** Every brick shown. */
  *bricks(): IterableIterator<Brick> {
    for (const brick of this.saved.values()) if (this.brick(brick.id) === brick) yield brick;
    for (const p of this.pending) {
      if (p.change.kind === "place" && this.brick(p.change.brick.id) === p.change.brick) yield p.change.brick;
    }
  }

  /** The bricks shown filling any cell of `box`. */
  inBox(box: Box): Brick[] {
    const found = new Map<string, Brick>();
    const consider = (brick: Brick) => {
      if (this.brick(brick.id) === brick && brickInBox(brick, box)) found.set(brick.id, brick);
    };
    for (const brick of this.index.inBox(box)) consider(brick);
    for (const p of this.pending) if (p.change.kind === "place") consider(p.change.brick);
    return [...found.values()];
  }

  /** The brick shown filling `cell`, if any. */
  at(cell: Cell): Brick | undefined {
    return this.inBox({ ...cell, sx: 1, sy: 1, sz: 1 })[0];
  }

  // ---- Bookkeeping ------------------------------------------------------

  private addSaved(brick: Brick): void {
    const existing = this.saved.get(brick.id);
    if (existing !== undefined) {
      if (!sameBrick(existing, brick)) throw new Error(`build together: brick ${brick.id} saved twice, differently`);
      return;
    }
    this.touch(brick.id);
    this.saved.set(brick.id, brick);
    this.index.add(brick);
    const key = chunkOf(brick);
    let ids = this.byChunk.get(key);
    if (ids === undefined) {
      ids = new Set();
      this.byChunk.set(key, ids);
    }
    ids.add(brick.id);
  }

  private removeSaved(id: string): void {
    const brick = this.saved.get(id);
    if (brick === undefined) return;
    this.touch(id);
    this.saved.delete(id);
    this.index.remove(brick);
    this.byChunk.get(chunkOf(brick))?.delete(id);
  }

  private clearChunk(key: ChunkKey): void {
    for (const id of [...(this.byChunk.get(key) ?? [])]) this.removeSaved(id);
    this.byChunk.delete(key);
  }

  private touch(id: string): void {
    if (this.before === null) throw new Error("build together: a brick changed outside a step");
    if (!this.before.has(id)) this.before.set(id, this.brick(id));
  }

  /** Runs a change to the world and reports what it changed in the bricks shown. */
  private step(run: () => void): BrickDiff {
    const outer = this.before;
    this.before ??= new Map();
    run();
    if (outer !== null) return { added: [], removed: [], settled: [] };
    const touched = this.before;
    this.before = null;
    const diff: BrickDiff = { added: [], removed: [], settled: this.settled };
    this.settled = [];
    for (const [id, was] of touched) {
      const now = this.brick(id);
      if (was !== undefined && now !== undefined && sameBrick(was, now)) continue;
      if (was !== undefined) diff.removed.push(was);
      if (now !== undefined) diff.added.push(now);
    }
    return diff;
  }
}
