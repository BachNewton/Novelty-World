import * as THREE from "three/webgpu";
import { brickColumns } from "../building/shapes";
import { BARE } from "../building/paint";
import type { Brick } from "../building/types";
import { CHUNK_STUDS, type ChunkKey } from "../world/chunks";
import { RING } from "./ground-paint";

/**
 * How far each stud cell of the ground lies from the nearest thing built, for the fog ground (`?ground=fog`): a brick
 * standing on any of its columns, or paint on the ground. Kept on the CPU and sent to the GPU as a texture laid out as
 * the paint is (`ground-paint.ts`): a square `RING` cells across that the world wraps round, here a texel every
 * `TEXEL` cells, so the ground reads it with the paint's own coordinates and bilinear filtering smooths it.
 *
 * Only the square of `RING` cells round `centre` is worked out, which holds every chunk held; the centre moves in
 * whole steps of `CENTRE_STEP` cells, so walking reworks nothing until it crosses one. A distance is a chamfer
 * distance between texels' middles (within a few percent of the straight one), worked out again whenever what is built
 * changes, and what is shown eases toward it over a fraction of a second, so studs rise round a new brick and the haze
 * draws back from it rather than either jumping.
 */

/** Cells along a texel's side. */
export const TEXEL = 4;
/** Texels along the field's side. */
export const FIELD_TEXELS = RING / TEXEL;
/** How far the field's centre moves at a time, in cells. */
const CENTRE_STEP = 64;
/** The distance given where nothing is built anywhere in the square, in studs: past any haze. */
export const FAR_AWAY = 4096;
/** How fast what is shown eases toward what is worked out: the share of the way left that is closed each second is 1 − e^(−1/EASE). */
const EASE = 0.12;
/** Close enough, in studs, that what is shown has arrived. */
const ARRIVED = 0.02;

const STRAIGHT = TEXEL;
const DIAGONAL = TEXEL * Math.SQRT2;
const TEXELS_A_CHUNK = CHUNK_STUDS / TEXEL;

const wrap = (value: number, size: number) => ((value % size) + size) % size;

export class BuildField {
  readonly texture: THREE.DataTexture;
  /** The square's centre, in world cells. */
  readonly centre = { x: 0, z: 0 };
  /** Built cells in each texel of each chunk: bricks' columns and painted cells apart. */
  private readonly brickCells = new Map<ChunkKey, Uint16Array>();
  private readonly paintCells = new Map<ChunkKey, Uint16Array>();
  /** The columns each brick stands on, by its id, so a brick removed or moved takes back exactly what it gave. */
  private readonly columns = new Map<string, { x: number; z: number }[]>();
  /** Worked out, and shown, in studs; each a texel of the square, its first the square's lowest corner. */
  private readonly target = new Float32Array(FIELD_TEXELS * FIELD_TEXELS).fill(FAR_AWAY);
  private readonly shown = new Float32Array(FIELD_TEXELS * FIELD_TEXELS).fill(FAR_AWAY);
  private readonly data = new Uint16Array(FIELD_TEXELS * FIELD_TEXELS);
  private changed = true;
  private easing = true;
  private placed = false;
  /** Counted work, for a tool: times the field was worked out, and frames it eased. */
  readonly work = { rebuilt: 0, eased: 0 };

  constructor() {
    Object.assign(globalThis, { __buildField: this });
    this.data.fill(THREE.DataUtils.toHalfFloat(FAR_AWAY));
    this.texture = new THREE.DataTexture(this.data, FIELD_TEXELS, FIELD_TEXELS, THREE.RedFormat, THREE.HalfFloatType);
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  /** A brick shown, or shown somewhere new. */
  set(brick: Brick): void {
    this.remove(brick.id);
    const columns = brickColumns(brick).map(({ x, z }) => ({ x, z }));
    this.columns.set(brick.id, columns);
    for (const column of columns) this.count(this.brickCells, column, 1);
    this.changed = true;
  }

  remove(id: string): void {
    const columns = this.columns.get(id);
    if (columns === undefined) return;
    this.columns.delete(id);
    for (const column of columns) this.count(this.brickCells, column, -1);
    this.changed = true;
  }

  /** A chunk's paint, one colour a cell in the chunk's order, or null for a bare chunk. */
  paint(key: ChunkKey, cells: Uint8Array | null): void {
    const counts = new Uint16Array(TEXELS_A_CHUNK * TEXELS_A_CHUNK);
    if (cells !== null) {
      for (let z = 0; z < CHUNK_STUDS; z++) {
        for (let x = 0; x < CHUNK_STUDS; x++) {
          if (cells[z * CHUNK_STUDS + x] !== BARE) counts[Math.floor(z / TEXEL) * TEXELS_A_CHUNK + Math.floor(x / TEXEL)] += 1;
        }
      }
    }
    if (counts.some((n) => n > 0)) this.paintCells.set(key, counts);
    else this.paintCells.delete(key);
    this.changed = true;
  }

  private count(cells: Map<ChunkKey, Uint16Array>, column: { x: number; z: number }, by: number): void {
    const cx = Math.floor(column.x / CHUNK_STUDS);
    const cz = Math.floor(column.z / CHUNK_STUDS);
    const key = `${cx},${cz}`;
    let counts = cells.get(key);
    if (counts === undefined) {
      counts = new Uint16Array(TEXELS_A_CHUNK * TEXELS_A_CHUNK);
      cells.set(key, counts);
    }
    const tx = Math.floor((column.x - cx * CHUNK_STUDS) / TEXEL);
    const tz = Math.floor((column.z - cz * CHUNK_STUDS) / TEXEL);
    counts[tz * TEXELS_A_CHUNK + tx] += by;
  }

  /**
   * Brings the field up to date for a frame `dt` seconds after the last, held round `focus` (in world cells): works
   * it out again if what is built changed or the square moved, eases what is shown, and sends it to the GPU if it moved.
   */
  update(focus: { x: number; z: number }, dt: number): void {
    const x = Math.round(focus.x / CENTRE_STEP) * CENTRE_STEP;
    const z = Math.round(focus.z / CENTRE_STEP) * CENTRE_STEP;
    const moved = x !== this.centre.x || z !== this.centre.z;
    if (moved) {
      // Texels whose place in the square now stands for other cells have nothing to ease from.
      const before = this.corner();
      this.centre.x = x;
      this.centre.z = z;
      this.rebuild();
      this.arrive(before);
    } else if (this.changed) {
      this.rebuild();
    }
    if (!this.placed) {
      this.placed = true;
      this.shown.set(this.target);
      this.easing = true;
    }
    if (this.easing) this.ease(dt);
  }

  /** The square's lowest corner, in texels of the world. */
  private corner(): { x: number; z: number } {
    return { x: (this.centre.x - RING / 2) / TEXEL, z: (this.centre.z - RING / 2) / TEXEL };
  }

  private rebuild(): void {
    this.changed = false;
    this.work.rebuilt += 1;
    const n = FIELD_TEXELS;
    const d = this.target;
    d.fill(FAR_AWAY);
    const corner = this.corner();
    const chunks = n / TEXELS_A_CHUNK;
    const c0x = corner.x / TEXELS_A_CHUNK;
    const c0z = corner.z / TEXELS_A_CHUNK;
    for (const cells of [this.brickCells, this.paintCells]) {
      for (const [key, counts] of cells) {
        const [cx, cz] = key.split(",").map(Number);
        const ox = cx - c0x;
        const oz = cz - c0z;
        if (ox < 0 || oz < 0 || ox >= chunks || oz >= chunks) continue;
        for (let j = 0; j < TEXELS_A_CHUNK; j++) {
          for (let i = 0; i < TEXELS_A_CHUNK; i++) {
            if (counts[j * TEXELS_A_CHUNK + i] > 0) d[(oz * TEXELS_A_CHUNK + j) * n + ox * TEXELS_A_CHUNK + i] = 0;
          }
        }
      }
    }
    // Two passes of a chamfer: down and right from the corner taking the texels behind, then back taking those ahead.
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        let v = d[k];
        if (i > 0) v = Math.min(v, d[k - 1] + STRAIGHT);
        if (j > 0) {
          v = Math.min(v, d[k - n] + STRAIGHT);
          if (i > 0) v = Math.min(v, d[k - n - 1] + DIAGONAL);
          if (i < n - 1) v = Math.min(v, d[k - n + 1] + DIAGONAL);
        }
        d[k] = v;
      }
    }
    for (let j = n - 1; j >= 0; j--) {
      for (let i = n - 1; i >= 0; i--) {
        const k = j * n + i;
        let v = d[k];
        if (i < n - 1) v = Math.min(v, d[k + 1] + STRAIGHT);
        if (j < n - 1) {
          v = Math.min(v, d[k + n] + STRAIGHT);
          if (i < n - 1) v = Math.min(v, d[k + n + 1] + DIAGONAL);
          if (i > 0) v = Math.min(v, d[k + n - 1] + DIAGONAL);
        }
        d[k] = v;
      }
    }
    this.easing = true;
  }

  /** Where the square moved from `before`, its texels that stand for cells it didn't hold take what is worked out at once. */
  private arrive(before: { x: number; z: number }): void {
    const now = this.corner();
    const n = FIELD_TEXELS;
    // What was shown stays with the cells it stood for, at their place in the new square.
    const kept = new Float32Array(this.shown);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const bi = i + now.x - before.x;
        const bj = j + now.z - before.z;
        const k = j * n + i;
        this.shown[k] = bi >= 0 && bj >= 0 && bi < n && bj < n ? kept[bj * n + bi] : this.target[k];
      }
    }
  }

  private ease(dt: number): void {
    const n = FIELD_TEXELS;
    const share = 1 - Math.exp(-Math.min(dt, 0.25) / EASE);
    const corner = this.corner();
    const toHalf = THREE.DataUtils.toHalfFloat;
    let moving = false;
    for (let j = 0; j < n; j++) {
      const row = wrap(corner.z + j, n) * n;
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const gap = this.target[k] - this.shown[k];
        if (Math.abs(gap) > ARRIVED) {
          this.shown[k] += gap * share;
          moving = true;
        } else {
          this.shown[k] = this.target[k];
        }
        this.data[row + wrap(corner.x + i, n)] = toHalf(this.shown[k]);
      }
    }
    this.work.eased += 1;
    this.easing = moving;
    this.texture.needsUpdate = true;
  }

  /** Whether what is shown has arrived at what is worked out, for a tool to wait on. */
  get settled(): boolean {
    return !this.easing && !this.changed;
  }

  /** The least distance shown, in studs, over the cells from (`x0`, `z0`) to (`x1`, `z1`) (world cells, the far ones excluded), as the GPU's filtering can read it there. */
  nearest(x0: number, z0: number, x1: number, z1: number): number {
    const n = FIELD_TEXELS;
    const corner = this.corner();
    // A texel's middle stands for its cells; filtering reads the texels whose middles lie within a texel of a cell.
    const i0 = Math.max(0, Math.floor(x0 / TEXEL - 0.5) - corner.x);
    const j0 = Math.max(0, Math.floor(z0 / TEXEL - 0.5) - corner.z);
    const i1 = Math.min(n - 1, Math.ceil(x1 / TEXEL - 0.5) - corner.x);
    const j1 = Math.min(n - 1, Math.ceil(z1 / TEXEL - 0.5) - corner.z);
    let least = FAR_AWAY;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) least = Math.min(least, this.shown[j * n + i]);
    return least;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
