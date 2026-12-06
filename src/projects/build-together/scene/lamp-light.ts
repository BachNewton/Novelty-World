import * as THREE from "three/webgpu";
import { Fn, If, abs, exp2, float, floor, int, ivec3, max, min, mod, modelPosition, normalWorld, positionWorld, step, texture, texture3D, uniform, vec2, vec3 } from "three/tsl";
import { PLATE, STUD } from "../building/grid";
import { CHUNK_STUDS, type ChunkKey } from "../world/chunks";
import { LEVEL_DIMMING, MAX_LEVEL, REACH_BRIGHTNESS } from "../light/levels";
import { lampGrid, padRegion, PAD_BEFORE, PADDED, regionsReading, type LampGrid } from "../light/lamp-grids";
import type { LightReply, LightWork } from "../light/messages";
import { RING } from "./ground-paint";

/**
 * How bright a lamp's own light is where it is fullest, as a share of a face's own colour: the term added to every
 * lit face is its colour times the lamp's colour times this, falling with distance as `levelBrightness` does.
 */
const LAMP_STRENGTH = 2.2;

const CHANNELS = 4;
const CHUNKS_ACROSS = RING / CHUNK_STUDS;
/** A level's brightness is `LEVEL_DIMMING` to the power of how far below `MAX_LEVEL` it is: in base 2, per level. */
const LOG2_DIMMING = Math.log2(LEVEL_DIMMING);
/** Below this, an axis of a face's normal reads nothing: a flat face reads one plane of cells, not three. */
const LEAST_AXIS = 0.02;

type Levels = THREE.Node<"vec3">;
type Scalar = THREE.Node<"float">;

/**
 * A cell's lamp light as brightness, from its levels (0 to `MAX_LEVEL`): its brightest channel's is `levelBrightness`,
 * fading to nothing at the reach, and the others keep their ratio to it, so the fade doesn't redden an orange lamp's
 * edge by taking its weaker green away faster than its red.
 */
const brightness = (levels: Levels) => {
  const raw = step(0.5, levels).mul(exp2(float(MAX_LEVEL).sub(levels).mul(LOG2_DIMMING))).toVar();
  const brightest = max(raw.x, max(raw.y, raw.z));
  return raw.mul(max(brightest.sub(REACH_BRIGHTNESS), 0).div(max(brightest, 1e-6).mul(1 - REACH_BRIGHTNESS)));
};

/** Whether a cell holds any lamp light, as 1 or 0: a cell holding none is dark or a brick's, and is left out of an average. */
const holds = (levels: Levels) => step(0.5, max(levels.x, max(levels.y, levels.z)));

/**
 * Smooth lamp light on a plane of cells, the block-game way: at a point `u`, `v` in the plane (in cells), the four
 * cells whose middles surround it, weighted by how near, leaving out those holding no light (a brick's cell, or a
 * dark one), so a wall or a floor beside a brick isn't darkened by it, and leaving out the cell diagonal to the
 * point's own unless one of the two between them holds light, so light doesn't round a corner through a wall.
 * `read` gives a cell's levels by its offset from the lower of the four. The light, and the weight it was found with.
 */
function smoothOnPlane(u: Scalar, v: Scalar, read: (du: number, dv: number) => Levels): { light: Levels; weight: Scalar } {
  const tu = u.sub(0.5);
  const tv = v.sub(0.5);
  const fu = tu.sub(floor(tu)).toVar();
  const fv = tv.sub(floor(tv)).toVar();
  // Which of the four is the point's own cell, along each way: 0 the lower, 1 the upper.
  const ou = step(0.5, fu);
  const ov = step(0.5, fv);
  const corners = [0, 1].flatMap((du) => [0, 1].map((dv) => ({ du, dv, levels: read(du, dv).toVar() })));
  const held = corners.map(({ levels }) => holds(levels).toVar());
  const pick = (u1: Scalar, v1: Scalar) => {
    const [h00, h01, h10, h11] = held;
    return h00.mul(u1.oneMinus()).mul(v1.oneMinus()).add(h10.mul(u1).mul(v1.oneMinus())).add(h01.mul(u1.oneMinus()).mul(v1)).add(h11.mul(u1).mul(v1));
  };
  const throughSide = max(pick(ou, ov.oneMinus()), pick(ou.oneMinus(), ov));
  const light = vec3(0).toVar();
  const weight = float(0).toVar();
  corners.forEach(({ du, dv, levels }, i) => {
    const near = (du === 1 ? fu : fu.oneMinus()).mul(dv === 1 ? fv : fv.oneMinus());
    const diagonal = abs(float(du).sub(ou)).mul(abs(float(dv).sub(ov)));
    const w = near.mul(held[i]).mul(float(1).sub(diagonal.mul(throughSide.oneMinus())));
    light.addAssign(brightness(levels).mul(w));
    weight.addAssign(w);
  });
  return { light: light.div(max(weight, 1e-4)), weight };
}

/**
 * The lamps' light where it is drawn: for the placed bricks, each region's lamp light as a 3D texture padded with its
 * neighbours' (`padRegion`); for the ground, the plate-0 layer of every held chunk in one texture round the focus,
 * laid out as the ground's paint is (`ground-paint.ts`), in layers a row of chunks each, so a chunk relit sends its
 * row, not the whole square. Only the lamp channels are drawn: the sky's is read by
 * nothing. A face reads the cells in front of it, smoothed; brightness is `levelBrightness`, and the light added is
 * the face's colour times it, as light adds.
 *
 * The worker's grids arrive with `receive`; what they change is uploaded once a frame by `upload`. A region's texture
 * is made only while it has bricks drawn and reads any lamp light, so a world with no glowing bricks holds none.
 */
export class LampLight {
  /** The lamps' light at the face of a placed brick being drawn, its strength included. */
  readonly bricks: THREE.Node<"vec3">;
  private readonly grids = new Map<ChunkKey, LampGrid>();
  private readonly regions = new Map<ChunkKey, { texture: THREE.Data3DTexture; height: number }>();
  private readonly staleRegions = new Set<ChunkKey>();
  private readonly staleGround = new Set<ChunkKey>();
  private readonly empty = new THREE.Data3DTexture(new Uint8Array(CHANNELS), 1, 1, 1);
  private readonly groundData = new Uint8Array(RING * RING * CHANNELS);
  readonly groundTexture: THREE.DataArrayTexture;
  /** Whether any ground cell holds lamp light, so the ground reads nothing while none does. */
  private readonly groundLit = uniform(0);
  private groundChunks = new Set<ChunkKey>();
  /** The work counted: what the worker did, and what was made and sent to the GPU. */
  readonly counted = { replies: 0, work: { removed: 0, spread: 0 } as LightWork, uploads: 0, bytes: 0, groundBytes: 0 };

  constructor() {
    for (const texture of [this.empty]) {
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.NearestFilter;
      texture.needsUpdate = true;
    }
    // The square's rows of chunks are its layers, one after the other in the data as rows of cells are.
    this.groundTexture = new THREE.DataArrayTexture(this.groundData, RING, CHUNK_STUDS, CHUNKS_ACROSS);
    this.groundTexture.wrapS = THREE.RepeatWrapping;
    this.groundTexture.magFilter = THREE.NearestFilter;
    this.groundTexture.minFilter = THREE.NearestFilter;
    this.groundTexture.generateMipmaps = false;
    this.groundTexture.needsUpdate = true;
    this.bricks = this.bricksNode();
  }

  /**
   * The bricks' reader. Every placed brick's material shares it; which region's texture it reads, and how tall that
   * is, are set per object as it is drawn, from the region its mesh is (`userData.region`).
   */
  private bricksNode(): THREE.Node<"vec3"> {
    const field = texture3D(this.empty);
    const drawing = new THREE.Vector2();
    const region = uniform(new THREE.Vector2()).onObjectUpdate(({ object }) => {
      const key = (object?.userData as { region?: ChunkKey } | undefined)?.region;
      if (key === undefined) throw new Error("build together: a placed brick's mesh names no region");
      const lit = this.regions.get(key);
      field.value = lit?.texture ?? this.empty;
      return drawing.set(lit === undefined ? 0 : 1, lit?.height ?? 1);
    });
    return Fn(() => {
      const out = vec3(0).toVar();
      If(region.x.greaterThan(0.5), () => {
        const height = region.y;
        // In cells of the padded grid: the region's corner is its cell (PAD_BEFORE, 0, PAD_BEFORE).
        const local = positionWorld.sub(modelPosition);
        const q = vec3(local.x.div(STUD).add(PAD_BEFORE), local.y.div(PLATE), local.z.div(STUD).add(PAD_BEFORE)).toVar();
        const n = normalWorld.toVar();
        const read = (x: Scalar, y: Scalar, z: Scalar): Levels => {
          const inside = step(0, y).mul(step(y, height.sub(1)));
          const at = ivec3(int(min(max(x, 0), PADDED - 1)), int(min(max(z, 0), PADDED - 1)), int(min(max(y, 0), height.sub(1))));
          return field.load(at).rgb.mul(255).mul(inside);
        };
        const total = vec3(0).toVar();
        const weight = float(0).toVar();
        // A face reads the cells in front of it along each way its normal faces, weighted by how much it faces it:
        // a flat face one plane of them, a rounded edge or a slope (whose face lies inside its own cells) those beside it.
        for (const axis of ["x", "y", "z"] as const) {
          const along = n[axis];
          const share = along.mul(along);
          If(share.greaterThan(LEAST_AXIS), () => {
            const layer = floor(q[axis].add(along.sign().mul(0.5)));
            const [u, v] = axis === "x" ? (["y", "z"] as const) : axis === "y" ? (["x", "z"] as const) : (["x", "y"] as const);
            const lu = floor(q[u].sub(0.5));
            const lv = floor(q[v].sub(0.5));
            const plane = smoothOnPlane(q[u], q[v], (du, dv) => {
              const cu = lu.add(du);
              const cv = lv.add(dv);
              const cell = { [axis]: layer, [u]: cu, [v]: cv } as Record<"x" | "y" | "z", Scalar>;
              return read(cell.x, cell.y, cell.z);
            });
            const found = step(1e-4, plane.weight).mul(share);
            total.addAssign(plane.light.mul(found));
            weight.addAssign(found);
          });
        }
        out.assign(total.div(max(weight, 1e-4)));
      });
      return out.mul(LAMP_STRENGTH);
    })();
  }

  /**
   * The ground's reader: the lamps' light at a point on the ground, `at` its place in the ground's own space and
   * `ring` that space's cell in the square, with its strength. Cells further than half the square from `held` (the
   * cell the world is held round, in the ground's own cells) hold none.
   */
  groundNode(at: THREE.Node<"vec2">, ring: THREE.Node<"vec2">, held: THREE.Node<"vec2">): THREE.Node<"vec3"> {
    return Fn(() => {
      const out = vec3(0).toVar();
      If(this.groundLit.greaterThan(0.5), () => {
        const cells = at.div(STUD).toVar();
        const lu = floor(cells.x.sub(0.5));
        const lv = floor(cells.y.sub(0.5));
        const plane = smoothOnPlane(cells.x, cells.y, (du, dv) => {
          const cell = vec2(lu.add(du), lv.add(dv));
          const inSquare = step(max(abs(cell.x.sub(held.x)), abs(cell.y.sub(held.y))), RING / 2 - 1);
          const square = mod(ring.add(cell), RING);
          const layer = floor(square.y.div(CHUNK_STUDS));
          const at = vec2(square.x.add(0.5).div(RING), square.y.sub(layer.mul(CHUNK_STUDS)).add(0.5).div(CHUNK_STUDS));
          return texture(this.groundTexture, at).depth(layer).level(float(0)).rgb.mul(255).mul(inSquare);
        });
        out.assign(plane.light);
      });
      return out.mul(LAMP_STRENGTH);
    })();
  }

  /** The worker's answer: the grids of the chunks it relit, and those that hold none now. */
  receive(reply: LightReply): void {
    this.counted.replies += 1;
    this.counted.work = { removed: this.counted.work.removed + reply.work.removed, spread: this.counted.work.spread + reply.work.spread };
    for (const chunk of reply.lit) this.setGrid(chunk.key, lampGrid(chunk));
    for (const key of reply.bare) this.setGrid(key, null);
  }

  private setGrid(key: ChunkKey, grid: LampGrid | null): void {
    const had = this.grids.has(key);
    if (grid === null) {
      if (!had) return;
      this.grids.delete(key);
    } else {
      this.grids.set(key, grid);
    }
    for (const region of regionsReading(key)) this.staleRegions.add(region);
    this.staleGround.add(key);
  }

  /** A region's bricks appeared or all went: its texture is made or let go at the next upload. */
  regionChanged(region: ChunkKey): void {
    this.staleRegions.add(region);
  }

  /** Lets go of every grid and texture: the light switched off. */
  clear(): void {
    for (const key of this.grids.keys()) this.setGrid(key, null);
  }

  /**
   * Remakes what changed since the last frame and sends it to the GPU, at most once a frame. `drawn` says whether a
   * region has bricks drawn, and so wants its texture.
   */
  upload(drawn: (region: ChunkKey) => boolean): void {
    for (const region of this.staleRegions) {
      const kept = this.regions.get(region);
      const padded = drawn(region) ? padRegion(region, this.grids) : null;
      if (padded === null) {
        kept?.texture.dispose();
        this.regions.delete(region);
        continue;
      }
      if (kept?.height === padded.height) {
        (kept.texture.image as { data: Uint8Array }).data = padded.data;
        kept.texture.needsUpdate = true;
      } else {
        kept?.texture.dispose();
        const texture = new THREE.Data3DTexture(padded.data, PADDED, PADDED, padded.height);
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.needsUpdate = true;
        this.regions.set(region, { texture, height: padded.height });
      }
      this.counted.uploads += 1;
      this.counted.bytes += padded.data.byteLength;
    }
    this.staleRegions.clear();
    if (this.staleGround.size === 0) return;
    const rows = new Set<number>();
    for (const key of this.staleGround) rows.add(this.groundChunk(key));
    this.staleGround.clear();
    for (const row of rows) this.groundTexture.addLayerUpdate(row);
    this.groundLit.value = this.groundChunks.size > 0 ? 1 : 0;
    this.groundTexture.needsUpdate = true;
    this.counted.groundBytes += rows.size * RING * CHUNK_STUDS * CHANNELS;
  }

  /** Writes a chunk's plate-0 layer into the ground's square, or clears it. Returns the layer it is in. */
  private groundChunk(key: ChunkKey): number {
    const grid = this.grids.get(key);
    const [cx, cz] = key.split(",").map(Number);
    const x0 = (((cx % CHUNKS_ACROSS) + CHUNKS_ACROSS) % CHUNKS_ACROSS) * CHUNK_STUDS;
    const z0 = (((cz % CHUNKS_ACROSS) + CHUNKS_ACROSS) % CHUNKS_ACROSS) * CHUNK_STUDS;
    for (let z = 0; z < CHUNK_STUDS; z++) {
      const to = ((z0 + z) * RING + x0) * CHANNELS;
      if (grid === undefined) this.groundData.fill(0, to, to + CHUNK_STUDS * CHANNELS);
      else this.groundData.set(grid.light.subarray(z * CHUNK_STUDS * CHANNELS, (z + 1) * CHUNK_STUDS * CHANNELS), to);
    }
    if (grid === undefined) this.groundChunks.delete(key);
    else this.groundChunks.add(key);
    return z0 / CHUNK_STUDS;
  }

  /** What is held (chunks with lamp light, regions' textures) and what it has cost so far, for the probe. */
  get state() {
    return { chunks: this.grids.size, textures: this.regions.size, ...this.counted };
  }

  dispose(): void {
    for (const { texture } of this.regions.values()) texture.dispose();
    this.regions.clear();
    this.empty.dispose();
    this.groundTexture.dispose();
  }
}
