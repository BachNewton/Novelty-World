import { brickColumns, SHAPES, turnedSize } from "../building/shapes";
import { chunkKey, chunkOf, CHUNK_STUDS, type ChunkKey } from "./chunks";
import {
  BARE,
  bareChunk,
  cellIndex,
  decodeCells,
  paintRuns,
  strokeCovers,
  strokeRuns,
  type ChunkPaint,
  type GroundCell,
  type Run,
  type Stroke,
} from "../building/paint";
import type { Material } from "../building/material";
import type { Brick, Cell } from "../building/types";

/**
 * A world as one client holds it: the bricks and the ground's paint of the
 * chunks round its player, kept current by the server's saved changes, applied
 * in sequence order, with the player's own changes shown at once while they
 * wait to be saved.
 *
 * Pure: no I/O and no clock. The session (`session.ts`) feeds it what arrives
 * from the server and the relay, and asks it what to fetch.
 */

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

/** A change to bricks as the server saved it: the world's `seq`-th, placing a brick (removing what it overlapped) or removing one. */
export interface BrickChange {
  seq: number;
  placed: Brick | null;
  /** The ids it removed: what the placed brick overlapped, or the one brick removed. */
  removed: string[];
}

/** A stroke of paint on the ground as the server saved it: the world's `seq`-th change. */
export interface PaintChange {
  seq: number;
  paint: Stroke;
}

/**
 * A piece of bricks moved as the server saved it: the world's `seq`-th change. Every brick of the piece is given
 * whole where it landed, under its own id, so a client that held none of it before can show it; `removed` are the ids
 * the piece overlapped where it landed.
 */
export interface MoveChange {
  seq: number;
  moved: Brick[];
  removed: string[];
}

/** A brick's colour and material: what a restyle gives it. */
export interface Style {
  color: number;
  material: Material;
}

/** A placed brick given a new colour and material where it stands, as the server saved it: the world's `seq`-th change. */
export interface RestyleChange {
  seq: number;
  restyle: Style & { id: string };
}

export type SavedChange = BrickChange | PaintChange | RestyleChange | MoveChange;

export function isPaintChange(change: SavedChange): change is PaintChange {
  return "paint" in change;
}

export function isRestyleChange(change: SavedChange): change is RestyleChange {
  return "restyle" in change;
}

/** Whether a brick already has a style, so restyling it to that changes nothing. */
export function hasStyle(brick: Style, style: Style): boolean {
  return brick.color === style.color && brick.material === style.material;
}

export function isMoveChange(change: SavedChange): change is MoveChange {
  return "moved" in change;
}

/** The bounds of a group of bricks: the box holding every one. */
export function boundsOf(bricks: readonly Placed[]): Box {
  if (bricks.length === 0) throw new Error("build together: no bricks to bound");
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const brick of bricks) {
    const box = brickBox(brick);
    x0 = Math.min(x0, box.x);
    y0 = Math.min(y0, box.y);
    z0 = Math.min(z0, box.z);
    x1 = Math.max(x1, box.x + box.sx);
    y1 = Math.max(y1, box.y + box.sy);
    z1 = Math.max(z1, box.z + box.sz);
  }
  return { x: x0, y: y0, z: z0, sx: x1 - x0, sy: y1 - y0, sz: z1 - z0 };
}

/** What a step changed in the bricks and the ground shown. */
export interface BrickDiff {
  added: Brick[];
  removed: Brick[];
  /** This player's changes to bricks that stopped being pending, saved or refused, by the brick placed or removed. */
  settled: string[];
  /** The chunks whose ground may show other colours now. */
  painted: ChunkKey[];
  /** The chunks whose load arrived, every brick of theirs now shown, and the chunks let go. */
  loaded: ChunkKey[];
  dropped: ChunkKey[];
}

/** One of this player's own changes, shown before it is saved. A move gives every brick of its piece where it lands. */
export type PendingChange =
  | { kind: "place"; brick: Brick }
  | { kind: "remove"; id: string }
  | { kind: "restyle"; id: string; style: Style }
  | { kind: "paint"; stroke: Stroke }
  | { kind: "move"; bricks: Brick[] };

/** The bricks a pending change to bricks is about: placed, removed, restyled or moved. */
function pendingBricks(change: PendingChange): string[] {
  switch (change.kind) {
    case "place":
      return [change.brick.id];
    case "remove":
    case "restyle":
      return [change.id];
    case "move":
      return change.bricks.map((brick) => brick.id);
    case "paint":
      return [];
  }
}

/** A pending change as the world holds it: handed back to `settlePending`. */
export interface Pending {
  change: PendingChange;
  /** Once the server has answered: the sequence number after which the world shows its result. */
  settledAt: number | null;
}

type ChunkState = { loading: true } | { loading: false; at: number };

/** A pending move's bricks by id, and their bounds, worked out once each: they are looked up for every brick shown. */
const movedOf = new WeakMap<readonly Brick[], { byId: Map<string, Brick>; bounds: Box }>();
function movedBricks(bricks: readonly Brick[]): { byId: Map<string, Brick>; bounds: Box } {
  let found = movedOf.get(bricks);
  if (found === undefined) {
    found = { byId: new Map(bricks.map((brick) => [brick.id, brick])), bounds: boundsOf(bricks) };
    movedOf.set(bricks, found);
  }
  return found;
}

/** The brick a pending change puts in the world under `id`: the brick placed, or a moved brick where it lands. */
function placedUnder(change: PendingChange, id: string): Brick | undefined {
  if (change.kind === "place") return change.brick.id === id ? change.brick : undefined;
  if (change.kind === "move") return movedBricks(change.bricks).byId.get(id);
  return undefined;
}

/** Every brick a pending change puts in the world. */
function placedBy(change: PendingChange): readonly Brick[] {
  return change.kind === "place" ? [change.brick] : change.kind === "move" ? change.bricks : [];
}

/** Whether a pending change puts a brick other than `brick` itself into a cell `brick` fills: the last change wins. */
function coversOther(change: PendingChange, brick: Brick): boolean {
  if (change.kind === "place") return change.brick.id !== brick.id && bricksOverlap(change.brick, brick);
  if (change.kind !== "move") return false;
  const { byId, bounds } = movedBricks(change.bricks);
  if (byId.has(brick.id) || !boxesOverlap(bounds, brickBox(brick))) return false;
  return change.bricks.some((moved) => bricksOverlap(moved, brick));
}

function sameBrick(a: Brick, b: Brick): boolean {
  return (
    a.id === b.id &&
    a.shape === b.shape &&
    a.x === b.x &&
    a.y === b.y &&
    a.z === b.z &&
    a.turn === b.turn &&
    a.color === b.color &&
    a.material === b.material
  );
}

/** A stroke's runs, worked out once each: a stroke is applied once saved, and again in every pending overlay. */
const runsOf = new WeakMap<Pick<Stroke, "size" | "stamps">, Map<ChunkKey, Run[]>>();
function cachedRuns(stroke: Stroke): Map<ChunkKey, Run[]> {
  let runs = runsOf.get(stroke);
  if (runs === undefined) {
    runs = strokeRuns(stroke);
    runsOf.set(stroke, runs);
  }
  return runs;
}

export class BrickWorld {
  /** The saved bricks of the chunks held. */
  private readonly saved = new Map<string, Brick>();
  /** The sequence number each saved brick is known as of: a brick moves under its id, and of two places known for it, the later is where it is. */
  private readonly savedAt = new Map<string, number>();
  private readonly index = new SpatialIndex();
  private readonly byChunk = new Map<ChunkKey, Set<string>>();
  /** The saved colours of the ground of the chunks held that have any paint; a chunk held without is bare. */
  private readonly paint = new Map<ChunkKey, Uint8Array>();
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
  /** While a step runs: the pending changes to bricks it resolved. */
  private settled: string[] = [];
  /** While a step runs: the chunks whose ground it may have changed. */
  private painted = new Set<ChunkKey>();
  /** While a step runs: the chunks it loaded and let go. */
  private loadedChunks: ChunkKey[] = [];
  private droppedChunks: ChunkKey[] = [];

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

  /** Whether every brick that could fill a cell of `box` is known: each chunk one could belong to held and loaded. */
  loaded(box: Box): boolean {
    return chunksReaching(box).every((key) => this.chunks.get(key)?.loading === false);
  }

  /** The chunks this world holds or is loading. */
  heldChunks(): ChunkKey[] {
    return [...this.chunks.keys()];
  }

  /** The chunks asked for whose load hasn't arrived. */
  loadingChunks(): ChunkKey[] {
    return [...this.chunks].filter(([, state]) => state.loading).map(([key]) => key);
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

  /** Lets go of chunks: their bricks and paint leave, and a load still on its way for them is ignored. */
  dropChunks(keys: Iterable<ChunkKey>): BrickDiff {
    return this.step(() => {
      for (const key of keys) {
        this.clearChunk(key);
        if (this.chunks.delete(key)) this.droppedChunks.push(key);
      }
      if (!this.isLoading()) this.replay = [];
    });
  }

  /**
   * Starts over from the server, as if joining again: every chunk held is
   * loaded afresh, and its bricks and paint stay shown until that load
   * replaces them. Returns the chunks to fetch, in one load.
   */
  rejoin(): ChunkKey[] {
    this.seq = null;
    this.replay = [];
    for (const key of this.chunks.keys()) this.chunks.set(key, { loading: true });
    return [...this.chunks.keys()];
  }

  /**
   * The bricks and painted ground of `keys` as the server read them at
   * sequence number `at`. The first load sets where the world is, and the
   * changes received while it was on its way that are newer are applied on
   * top. A later load's chunks are brought up to the world's changes applied
   * meanwhile that are newer than it.
   */
  receiveLoad(keys: readonly ChunkKey[], at: number, bricks: readonly Brick[], paint: readonly ChunkPaint[] = []): BrickDiff {
    return this.step(() => {
      const accepted = new Set<ChunkKey>();
      for (const key of keys) {
        if (this.chunks.get(key)?.loading !== true) continue;
        this.clearChunk(key);
        this.chunks.set(key, { loading: false, at });
        accepted.add(key);
        this.loadedChunks.push(key);
      }
      for (const brick of bricks) {
        const key = chunkOf(brick);
        if (!keys.includes(key)) throw new Error(`build together: loaded brick ${brick.id} is outside the chunks asked for`);
        if (accepted.has(key)) this.addSaved(brick, at);
      }
      for (const { chunk, cells } of paint) {
        if (!keys.includes(chunk)) throw new Error(`build together: loaded paint for chunk ${chunk} is outside the chunks asked for`);
        const decoded = decodeCells(cells);
        if (decoded === null) throw new Error(`build together: loaded paint for chunk ${chunk} is malformed`);
        if (accepted.has(chunk)) {
          this.paint.set(chunk, decoded);
          this.painted.add(chunk);
        }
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

  /** Whether a chunk was loaded before change `seq`, so the change is not in it yet. */
  private loadedBefore(key: ChunkKey, seq: number): boolean {
    const state = this.chunks.get(key);
    return state?.loading === false && state.at < seq;
  }

  /**
   * The next change in order. A placed brick or a stroke goes in only where its chunk was loaded before it. A moved
   * brick leaves wherever it was held from before the move, and lands where its new chunk was loaded before it.
   */
  private apply(change: SavedChange): void {
    if (isPaintChange(change)) {
      for (const [key, runs] of cachedRuns(change.paint)) {
        if (this.loadedBefore(key, change.seq)) this.paintSaved(key, runs, change.paint.color);
      }
    } else if (isRestyleChange(change)) {
      if (this.knownBefore(change.restyle.id, change.seq)) this.restyleSaved(change.restyle.id, change.restyle, change.seq);
    } else if (isMoveChange(change)) {
      for (const brick of change.moved) if (this.knownBefore(brick.id, change.seq)) this.removeSaved(brick.id);
      for (const id of change.removed) this.removeSaved(id);
      for (const brick of change.moved) if (this.loadedBefore(chunkOf(brick), change.seq)) this.addSaved(brick, change.seq);
    } else {
      for (const id of change.removed) this.removeSaved(id);
      if (change.placed !== null && this.loadedBefore(chunkOf(change.placed), change.seq)) this.addSaved(change.placed, change.seq);
    }
    this.seq = change.seq;
    if (this.isLoading()) this.replay.push(change);
  }

  /** Whether the saved brick `id` is held as it was known before change `seq`. */
  private knownBefore(id: string, seq: number): boolean {
    const at = this.savedAt.get(id);
    return at !== undefined && at < seq;
  }

  /** A change newer than a freshly loaded chunk, for that chunk only. */
  private applyTo(change: SavedChange, keys: ReadonlySet<ChunkKey>): void {
    if (isPaintChange(change)) {
      for (const [key, runs] of cachedRuns(change.paint)) if (keys.has(key)) this.paintSaved(key, runs, change.paint.color);
      return;
    }
    if (isRestyleChange(change)) {
      const brick = this.saved.get(change.restyle.id);
      if (brick !== undefined && keys.has(chunkOf(brick)) && this.knownBefore(brick.id, change.seq)) this.restyleSaved(brick.id, change.restyle, change.seq);
      return;
    }
    const inKeys = (id: string) => {
      const brick = this.saved.get(id);
      return brick !== undefined && keys.has(chunkOf(brick));
    };
    const moved = isMoveChange(change) ? change.moved : [];
    for (const brick of moved) if (inKeys(brick.id) && this.knownBefore(brick.id, change.seq)) this.removeSaved(brick.id);
    for (const id of change.removed) if (inKeys(id)) this.removeSaved(id);
    const placed = isMoveChange(change) ? change.moved : change.placed === null ? [] : [change.placed];
    for (const brick of placed) if (keys.has(chunkOf(brick))) this.addSaved(brick, change.seq);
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
    this.settled.push(...pendingBricks(pending.change));
  }

  private touchPending(change: PendingChange): void {
    if (change.kind === "paint") {
      for (const key of cachedRuns(change.stroke).keys()) this.painted.add(key);
      return;
    }
    if (change.kind === "remove" || change.kind === "restyle") {
      this.touch(change.id);
      return;
    }
    for (const placed of placedBy(change)) {
      this.touch(placed.id);
      for (const brick of this.index.overlapping(placed)) this.touch(brick.id);
      for (const p of this.pending) {
        for (const brick of placedBy(p.change)) if (bricksOverlap(brick, placed)) this.touch(brick.id);
      }
    }
  }

  // ---- What is shown ----------------------------------------------------

  /**
   * The brick shown under `id`: this player's newest pending change to it, else
   * the saved one, unless a newer pending brick overlaps it or a pending
   * removal takes it; in the style of this player's newest pending restyle of
   * it, if any.
   */
  brick(id: string): Brick | undefined {
    const found = this.unstyled(id);
    return found === undefined ? undefined : this.styled(found);
  }

  /** The brick object shown under `id`, as placed or saved, before any pending restyle. */
  private unstyled(id: string): Brick | undefined {
    let found: Brick | undefined;
    let from = -1;
    for (let i = this.pending.length - 1; i >= 0 && found === undefined; i--) {
      const change = this.pending[i].change;
      if (change.kind === "remove" && change.id === id) return undefined;
      found = placedUnder(change, id);
      from = i;
    }
    if (found === undefined) {
      found = this.saved.get(id);
      from = -1;
    }
    if (found === undefined) return undefined;
    for (let i = from + 1; i < this.pending.length; i++) if (coversOther(this.pending[i].change, found)) return undefined;
    return found;
  }

  /** `brick` in the style of this player's newest pending restyle of it, or as it is when there is none. */
  private styled(brick: Brick): Brick {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const change = this.pending[i].change;
      if (change.kind === "restyle" && change.id === brick.id) return { ...brick, ...change.style };
    }
    return brick;
  }

  isPending(id: string): boolean {
    return this.pending.some((p) => pendingBricks(p.change).includes(id));
  }

  /** Every brick shown. */
  *bricks(): IterableIterator<Brick> {
    for (const brick of this.saved.values()) if (this.unstyled(brick.id) === brick) yield this.styled(brick);
    for (const p of this.pending) for (const brick of placedBy(p.change)) if (this.unstyled(brick.id) === brick) yield this.styled(brick);
  }

  /** The bricks shown filling any cell of `box`. */
  inBox(box: Box): Brick[] {
    const found = new Map<string, Brick>();
    const consider = (brick: Brick) => {
      if (this.unstyled(brick.id) === brick && brickInBox(brick, box)) found.set(brick.id, this.styled(brick));
    };
    for (const brick of this.index.inBox(box)) consider(brick);
    for (const { change } of this.pending) {
      if (change.kind === "place") consider(change.brick);
      else if (change.kind === "move" && boxesOverlap(movedBricks(change.bricks).bounds, box)) change.bricks.forEach(consider);
    }
    return [...found.values()];
  }

  /** The brick shown filling `cell`, if any. */
  at(cell: Cell): Brick | undefined {
    return this.inBox({ ...cell, sx: 1, sy: 1, sz: 1 })[0];
  }

  /** The colour shown on a cell of the ground: this player's newest pending stroke over it, else the saved colour. */
  groundColor(cell: GroundCell): number {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const change = this.pending[i].change;
      if (change.kind === "paint" && strokeCovers(change.stroke, cell)) return change.stroke.color;
    }
    return this.paint.get(chunkOf(cell))?.[cellIndex(cell)] ?? BARE;
  }

  /** The colours shown on a chunk's ground, one a cell in the chunk's order, or null where all of it is bare. */
  groundOf(key: ChunkKey): Uint8Array | null {
    const saved = this.paint.get(key);
    let shown: Uint8Array | null = null;
    for (const { change } of this.pending) {
      if (change.kind !== "paint") continue;
      const runs = cachedRuns(change.stroke).get(key);
      if (runs === undefined) continue;
      shown ??= saved === undefined ? bareChunk() : saved.slice();
      paintRuns(shown, runs, change.stroke.color);
    }
    return shown ?? (saved === undefined ? null : saved.slice());
  }

  // ---- Bookkeeping ------------------------------------------------------

  /** A saved brick as known at sequence number `at`. A brick held already in another place keeps the place known later. */
  private addSaved(brick: Brick, at: number): void {
    const existing = this.saved.get(brick.id);
    if (existing !== undefined) {
      const known = this.savedAt.get(brick.id) ?? at;
      if (sameBrick(existing, brick)) {
        this.savedAt.set(brick.id, Math.max(known, at));
        return;
      }
      if (known === at) throw new Error(`build together: brick ${brick.id} saved twice, differently, as of one change`);
      if (known > at) return;
      this.removeSaved(brick.id);
    }
    this.touch(brick.id);
    this.saved.set(brick.id, brick);
    this.savedAt.set(brick.id, at);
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
    this.savedAt.delete(id);
    this.index.remove(brick);
    this.byChunk.get(chunkOf(brick))?.delete(id);
  }

  /** Gives a saved brick a new style where it stands; one not held is no concern of this client's. */
  private restyleSaved(id: string, style: Style, seq: number): void {
    const brick = this.saved.get(id);
    if (brick === undefined) return;
    this.touch(id);
    const restyled: Brick = { ...brick, color: style.color, material: style.material };
    this.saved.set(id, restyled);
    this.savedAt.set(id, seq);
    this.index.remove(brick);
    this.index.add(restyled);
  }

  private paintSaved(key: ChunkKey, runs: readonly Run[], color: number): void {
    let cells = this.paint.get(key);
    if (cells === undefined) {
      cells = bareChunk();
      this.paint.set(key, cells);
    }
    paintRuns(cells, runs, color);
    this.painted.add(key);
  }

  private clearChunk(key: ChunkKey): void {
    for (const id of [...(this.byChunk.get(key) ?? [])]) this.removeSaved(id);
    this.byChunk.delete(key);
    if (this.paint.delete(key)) this.painted.add(key);
  }

  private touch(id: string): void {
    if (this.before === null) throw new Error("build together: a brick changed outside a step");
    if (!this.before.has(id)) this.before.set(id, this.brick(id));
  }

  /** Runs a change to the world and reports what it changed in the bricks and the ground shown. */
  private step(run: () => void): BrickDiff {
    const outer = this.before;
    this.before ??= new Map();
    run();
    if (outer !== null) return { added: [], removed: [], settled: [], painted: [], loaded: [], dropped: [] };
    const touched = this.before;
    this.before = null;
    const diff: BrickDiff = { added: [], removed: [], settled: this.settled, painted: [...this.painted], loaded: this.loadedChunks, dropped: this.droppedChunks };
    this.settled = [];
    this.painted = new Set();
    this.loadedChunks = [];
    this.droppedChunks = [];
    for (const [id, was] of touched) {
      const now = this.brick(id);
      if (was !== undefined && now !== undefined && sameBrick(was, now)) continue;
      if (was !== undefined) diff.removed.push(was);
      if (now !== undefined) diff.added.push(now);
    }
    return diff;
  }
}
