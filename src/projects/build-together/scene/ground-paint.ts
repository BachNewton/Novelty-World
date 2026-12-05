import * as THREE from "three/webgpu";
import { CHUNK_STUDS, type ChunkKey } from "../world/chunks";
import { BARE, CHUNK_CELLS } from "../building/paint";
import { PALETTE } from "../building/palette";
import { DROP_MARGIN, VIEW_DISTANCE } from "../world/view";

/**
 * The ground's colours, for the ground's shader and the real studs to read: one texel a stud cell, in a square
 * `RING` cells across that the world wraps round, so a chunk always has the same place in it (its coordinates modulo
 * the square) and nothing moves as the player does. A chunk let go is painted bare. Every cell within half the square
 * of where the world is held round (`viewFocus`) has a place of its own, and every chunk held lies within that, so
 * each of those cells reads its own chunk's colours, or bare; the ground draws every cell further out bare. Its colours
 * are the palette's in sRGB, read back linear, with mipmaps, so a field of studs too small to draw averages its
 * colours as the picture of a stud averages its light.
 */

/** The furthest a held cell lies from the focus's cell along either axis: the farthest view, the drop margin and the chunk that rounds it out. */
const HELD_REACH = VIEW_DISTANCE.max + DROP_MARGIN + CHUNK_STUDS;
/** The square's side, in cells: past twice the held reach, at the next power of two, which the texture's wrapping wants. */
export const RING = 2 ** (Math.floor(Math.log2(2 * HELD_REACH)) + 1);

const CHUNKS_ACROSS = RING / CHUNK_STUDS;

function srgbBytes(index: number): [number, number, number] {
  const value = Number.parseInt(PALETTE[index].hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

export class GroundPaint {
  readonly texture: THREE.DataTexture;
  /** Bare ground's colour, linear, for the cells beyond the held square. */
  readonly bare = new THREE.Color(PALETTE[BARE].hex);
  private readonly data = new Uint8Array(RING * RING * 4);
  private readonly colors = PALETTE.map((_, index) => srgbBytes(index));
  private changed = false;

  constructor() {
    const [r, g, b] = this.colors[BARE];
    for (let i = 0; i < RING * RING; i++) this.data.set([r, g, b, 255], i * 4);
    this.texture = new THREE.DataTexture(this.data, RING, RING, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.wrapT = THREE.RepeatWrapping;
    // A cell seen big is its own colour to the edge; seen small, levels of averages, blended between, never a cell
    // smeared into its neighbours by the bilinear filter.
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.NearestMipmapLinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.needsUpdate = true;
  }

  /** A chunk's colours, one a cell in the chunk's order, or null for a bare chunk. Uploaded by the next `upload`. */
  setChunk(key: ChunkKey, cells: Uint8Array | null): void {
    if (cells !== null && cells.length !== CHUNK_CELLS) throw new Error(`build together: chunk ${key}'s paint has ${cells.length} cells`);
    const [cx, cz] = key.split(",").map(Number);
    const x0 = (((cx % CHUNKS_ACROSS) + CHUNKS_ACROSS) % CHUNKS_ACROSS) * CHUNK_STUDS;
    const z0 = (((cz % CHUNKS_ACROSS) + CHUNKS_ACROSS) % CHUNKS_ACROSS) * CHUNK_STUDS;
    for (let z = 0; z < CHUNK_STUDS; z++) {
      for (let x = 0; x < CHUNK_STUDS; x++) {
        const [r, g, b] = this.colors[cells === null ? BARE : cells[z * CHUNK_STUDS + x]];
        const at = ((z0 + z) * RING + x0 + x) * 4;
        this.data[at] = r;
        this.data[at + 1] = g;
        this.data[at + 2] = b;
      }
    }
    this.changed = true;
  }

  /** Sends what changed since the last frame to the GPU, at most once a frame. */
  upload(): void {
    if (!this.changed) return;
    this.changed = false;
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
