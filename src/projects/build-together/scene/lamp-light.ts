import * as THREE from "three/webgpu";
import { Fn, If, abs, float, floor, int, ivec3, max, min, mod, modelPosition, normalWorld, positionWorld, step, texture, texture3D, uniform, vec2, vec3 } from "three/tsl";
import { PLATE, STUD } from "../building/grid";
import { CHUNK_STUDS, type ChunkKey } from "../world/chunks";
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
/** Below this, an axis of a face's normal reads nothing: a flat face reads one plane of cells, not three. */
const LEAST_AXIS = 0.02;

/** A cell's lamp light as `lampBrightness` gives it: red, green and blue as brightness, and whether it holds any. */
type Cell = THREE.Node<"vec4">;
type Light = THREE.Node<"vec3">;
type Scalar = THREE.Node<"float">;

/**
 * Smooth lamp light on a plane of cells, the block-game way: at a point `u`, `v` in the plane (in cells), the four
 * cells whose middles surround it, weighted by how near, leaving out those holding no light (a brick's cell, or a
 * dark one), so a wall or a floor beside a brick isn't darkened by it, and leaving out the cell diagonal to the
 * point's own unless one of the two between them holds light, so light doesn't round a corner through a wall.
 * `read` gives a cell's light by its offset from the lower of the four. The light, and the weight it was found with.
 */
function smoothOnPlane(u: Scalar, v: Scalar, read: (du: number, dv: number) => Cell): { light: Light; weight: Scalar } {
  const tu = u.sub(0.5);
  const tv = v.sub(0.5);
  const fu = tu.sub(floor(tu)).toVar();
  const fv = tv.sub(floor(tv)).toVar();
  // Which of the four is the point's own cell, along each way: 0 the lower, 1 the upper.
  const ou = step(0.5, fu);
  const ov = step(0.5, fv);
  const corners = [0, 1].flatMap((du) => [0, 1].map((dv) => ({ du, dv, cell: read(du, dv).toVar() })));
  const held = corners.map(({ cell }) => cell.a);
  const pick = (u1: Scalar, v1: Scalar) => {
    const [h00, h01, h10, h11] = held;
    return h00.mul(u1.oneMinus()).mul(v1.oneMinus()).add(h10.mul(u1).mul(v1.oneMinus())).add(h01.mul(u1.oneMinus()).mul(v1)).add(h11.mul(u1).mul(v1));
  };
  const throughSide = max(pick(ou, ov.oneMinus()), pick(ou.oneMinus(), ov));
  const light = vec3(0).toVar();
  const weight = float(0).toVar();
  corners.forEach(({ du, dv, cell }, i) => {
    const near = (du === 1 ? fu : fu.oneMinus()).mul(dv === 1 ? fv : fv.oneMinus());
    const diagonal = abs(float(du).sub(ou)).mul(abs(float(dv).sub(ov)));
    const w = near.mul(held[i]).mul(float(1).sub(diagonal.mul(throughSide.oneMinus())));
    light.addAssign(cell.rgb.mul(w));
    weight.addAssign(w);
  });
  return { light: light.div(max(weight, 1e-4)), weight };
}

/** What is drawn lamp-lit only while lamp light reaches it: the regions' bricks and the ground. */
export interface LampLit {
  /** Whether a region has bricks drawn, and so wants its texture. */
  drawn(region: ChunkKey): boolean;
  region(region: ChunkKey, lit: boolean): void;
  ground(lit: boolean): void;
}

/** A region's lamp light as its bricks read it: its padded texture, how tall that is, and the box round its lit cells. */
interface RegionLight {
  texture: THREE.Data3DTexture;
  height: number;
  lit: CellBox3;
}

/** A box of cells in a region's padded grid, its least and greatest x, plate and z, inclusive; empty where least passes greatest. */
interface CellBox3 {
  min: THREE.Vector3;
  max: THREE.Vector3;
}

const NO_CELLS: CellBox3 = { min: new THREE.Vector3(1, 1, 1), max: new THREE.Vector3(0, 0, 0) };

/** The box round the cells of a region's padded grid that hold lamp light. */
function litCells3(data: Uint16Array, height: number): CellBox3 {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let y = 0; y < height; y++) {
    for (let z = 0; z < PADDED; z++) {
      for (let x = 0; x < PADDED; x++) {
        if (data[((y * PADDED + z) * PADDED + x) * CHANNELS + 3] === 0) continue;
        [x, y, z].forEach((at, axis) => {
          min[axis] = Math.min(min[axis], at);
          max[axis] = Math.max(max[axis], at);
        });
      }
    }
  }
  return min[0] === Infinity ? NO_CELLS : { min: new THREE.Vector3(...min), max: new THREE.Vector3(...max) };
}

/** A box of cells on the ground, their least and greatest x and z, inclusive. */
interface CellBox {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

/** The box round the cells of a chunk's plate-0 layer that hold lamp light, in world cells, or null when none does. */
function litCells(light: Uint16Array, x0: number, z0: number): CellBox | null {
  let box: CellBox | null = null;
  for (let z = 0; z < CHUNK_STUDS; z++) {
    for (let x = 0; x < CHUNK_STUDS; x++) {
      const at = (z * CHUNK_STUDS + x) * CHANNELS;
      if (light[at + 3] === 0) continue;
      if (box === null) box = { minX: x0 + x, minZ: z0 + z, maxX: x0 + x, maxZ: z0 + z };
      else {
        box.minX = Math.min(box.minX, x0 + x);
        box.minZ = Math.min(box.minZ, z0 + z);
        box.maxX = Math.max(box.maxX, x0 + x);
        box.maxZ = Math.max(box.maxZ, z0 + z);
      }
    }
  }
  return box;
}

function unionOf(boxes: Iterable<CellBox>): CellBox | null {
  let union: CellBox | null = null;
  for (const box of boxes) {
    union =
      union === null
        ? { ...box }
        : { minX: Math.min(union.minX, box.minX), minZ: Math.min(union.minZ, box.minZ), maxX: Math.max(union.maxX, box.maxX), maxZ: Math.max(union.maxZ, box.maxZ) };
  }
  return union;
}

/**
 * The lamps' light where it is drawn: for the placed bricks, each region's lamp light as a 3D texture padded with its
 * neighbours' (`padRegion`); for the ground, the plate-0 layer of every held chunk in one texture round the focus,
 * laid out as the ground's paint is (`ground-paint.ts`), in layers a row of chunks each, so a chunk relit sends its
 * row, not the whole square. Only the lamp channels are drawn: the sky's is read by
 * nothing. Each cell is held as its brightness (`lampBrightness`), worked out once as it arrives. A face reads the
 * cells in front of it, smoothed, and the light added is the face's colour times it, as light adds. The ground reads
 * only within the box round its lit cells: everywhere else, all four cells it would read are dark.
 *
 * The worker's grids arrive with `receive`; what they change is uploaded once a frame by `upload`. A region's texture
 * is made only while it has bricks drawn and reads any lamp light, so a world with no glowing bricks holds none. A
 * region's bricks, and the ground, are drawn in materials that read lamp light only while it reaches them (`LampLit`),
 * and in the plain ones everywhere else, so lamp light costs nothing where no lamp is.
 */
export class LampLight {
  /** The lamps' light at the face of a placed brick being drawn, its strength included. */
  readonly bricks: THREE.Node<"vec3">;
  private readonly grids = new Map<ChunkKey, LampGrid>();
  private readonly regions = new Map<ChunkKey, RegionLight>();
  /** Regions that read as dark while the lamp-lit materials are compiled, before any lamp light has arrived. */
  private readonly standIns = new Map<ChunkKey, RegionLight>();
  private readonly staleRegions = new Set<ChunkKey>();
  private readonly staleGround = new Set<ChunkKey>();
  private readonly empty = new THREE.Data3DTexture(new Uint16Array(CHANNELS), 1, 1, 1);
  private readonly groundData = new Uint16Array(RING * RING * CHANNELS);
  readonly groundTexture: THREE.DataArrayTexture;
  /** Each chunk's ground cells holding lamp light, as the box round them in world cells. */
  private readonly groundLit = new Map<ChunkKey, CellBox>();
  /** The box round every ground cell holding lamp light, in world cells: null while none does. */
  private groundBox: CellBox | null = null;
  /** The work counted: what the worker did, and what was made and sent to the GPU. */
  readonly counted = { replies: 0, work: { removed: 0, spread: 0 } as LightWork, uploads: 0, bytes: 0, groundBytes: 0 };

  constructor() {
    this.empty.type = THREE.HalfFloatType;
    this.empty.magFilter = THREE.NearestFilter;
    this.empty.minFilter = THREE.NearestFilter;
    this.empty.needsUpdate = true;
    // The square's rows of chunks are its layers, one after the other in the data as rows of cells are.
    this.groundTexture = new THREE.DataArrayTexture(this.groundData, RING, CHUNK_STUDS, CHUNKS_ACROSS);
    this.groundTexture.type = THREE.HalfFloatType;
    this.groundTexture.wrapS = THREE.RepeatWrapping;
    this.groundTexture.magFilter = THREE.NearestFilter;
    this.groundTexture.minFilter = THREE.NearestFilter;
    this.groundTexture.generateMipmaps = false;
    this.groundTexture.needsUpdate = true;
    this.bricks = this.bricksNode();
  }

  /**
   * The bricks' reader, for the lamp-lit materials, which only the bricks of a region with lamp light are drawn in
   * (`upload` says which). Which region's texture it reads, and how tall that is, are set per object as it is drawn,
   * from the region its mesh is (`userData.region`).
   */
  private bricksNode(): THREE.Node<"vec3"> {
    const field = texture3D(this.empty);
    const lightOf = (object: THREE.Object3D | null): RegionLight => {
      const key = (object?.userData as { region?: ChunkKey } | undefined)?.region;
      if (key === undefined) throw new Error("build together: a placed brick's mesh names no region");
      const light = this.regions.get(key) ?? this.standIns.get(key);
      if (light === undefined) throw new Error(`build together: region ${key}'s bricks are drawn lamp-lit, but it has no lamp light`);
      return light;
    };
    const height = uniform(1).onObjectUpdate(({ object }) => {
      const light = lightOf(object);
      field.value = light.texture;
      return light.height;
    });
    const least = uniform(new THREE.Vector3()).onObjectUpdate(({ object }) => lightOf(object).lit.min);
    const greatest = uniform(new THREE.Vector3()).onObjectUpdate(({ object }) => lightOf(object).lit.max);
    return Fn(() => {
      // In cells of the padded grid: the region's corner is its cell (PAD_BEFORE, 0, PAD_BEFORE).
      const local = positionWorld.sub(modelPosition);
      const q = vec3(local.x.div(STUD).add(PAD_BEFORE), local.y.div(PLATE), local.z.div(STUD).add(PAD_BEFORE)).toVar();
      const n = normalWorld.toVar();
      const read = (x: Scalar, y: Scalar, z: Scalar): Cell => {
        const inside = step(0, y).mul(step(y, height.sub(1)));
        const at = ivec3(int(min(max(x, 0), PADDED - 1)), int(min(max(z, 0), PADDED - 1)), int(min(max(y, 0), height.sub(1))));
        return field.load(at).mul(inside);
      };
      const total = vec3(0).toVar();
      const weight = float(0).toVar();
      // Every cell a face reads lies within a cell of its own; beyond a cell of the box round the lit ones, all are dark.
      const own = floor(q);
      const from = least.sub(1);
      const to = greatest.add(1);
      const near = own.x.greaterThanEqual(from.x).and(own.x.lessThanEqual(to.x)).and(own.y.greaterThanEqual(from.y)).and(own.y.lessThanEqual(to.y)).and(own.z.greaterThanEqual(from.z)).and(own.z.lessThanEqual(to.z)).toVar();
      // A face reads the cells in front of it along each way its normal faces, weighted by how much it faces it:
      // a flat face one plane of them, a rounded edge or a slope (whose face lies inside its own cells) those beside it.
      for (const axis of ["x", "y", "z"] as const) {
        const along = n[axis];
        const share = along.mul(along);
        If(near.and(share.greaterThan(LEAST_AXIS)), () => {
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
      return total.div(max(weight, 1e-4)).mul(LAMP_STRENGTH);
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
      const cells = at.div(STUD).toVar();
      const lu = floor(cells.x.sub(0.5)).toVar();
      const lv = floor(cells.y.sub(0.5)).toVar();
      // The four cells read lie in the box round the lit cells, or all of them are dark and the light is none.
      const box = this.groundBoxNode();
      const near = lu.add(1).greaterThanEqual(box.x).and(lu.lessThanEqual(box.z)).and(lv.add(1).greaterThanEqual(box.y)).and(lv.lessThanEqual(box.w));
      If(near, () => {
        const plane = smoothOnPlane(cells.x, cells.y, (du, dv) => {
          const cell = vec2(lu.add(du), lv.add(dv));
          const inSquare = step(max(abs(cell.x.sub(held.x)), abs(cell.y.sub(held.y))), RING / 2 - 1);
          const square = mod(ring.add(cell), RING);
          const layer = floor(square.y.div(CHUNK_STUDS));
          const at = vec2(square.x.add(0.5).div(RING), square.y.sub(layer.mul(CHUNK_STUDS)).add(0.5).div(CHUNK_STUDS));
          return texture(this.groundTexture, at).depth(layer).level(float(0)).mul(inSquare);
        });
        out.assign(plane.light);
      });
      return out.mul(LAMP_STRENGTH);
    })();
  }

  /**
   * The box round the lit ground cells in the drawing ground's own cells (x, z least; x, z greatest), set as each
   * piece of the ground is drawn from where it stands; an empty box while no ground cell is lit.
   */
  private groundBoxNode(): THREE.Node<"vec4"> {
    const box = new THREE.Vector4();
    return uniform(box).onObjectUpdate(({ object }) => {
      const lit = this.groundBox;
      if (object === null) throw new Error("build together: the ground's lamp light is drawn on no object");
      if (lit === null) return box.set(1, 1, 0, 0);
      const cellX = Math.round(object.position.x / STUD);
      const cellZ = Math.round(object.position.z / STUD);
      return box.set(lit.minX - cellX, lit.minZ - cellZ, lit.maxX - cellX, lit.maxZ - cellZ);
    });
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

  /**
   * Has `region` read as dark, so its bricks can be drawn in the lamp-lit materials while their pipelines are built
   * before any lamp light has arrived; `null` lets every stand-in go.
   */
  standIn(region: ChunkKey | null): void {
    if (region === null) this.standIns.clear();
    else this.standIns.set(region, { texture: this.empty, height: 1, lit: NO_CELLS });
  }

  /** Whether lamp light reaches a region's bricks: whether it has a texture. */
  lights(region: ChunkKey): boolean {
    return this.regions.has(region);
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
   * Remakes what changed since the last frame and sends it to the GPU, at most once a frame, and tells `lit` where lamp
   * light has come to or gone from: a region's bricks as its texture is made or let go, and the ground as its first
   * cell is lit or its last goes dark, so each is drawn lamp-lit only while lamp light reaches it.
   */
  upload(lit: LampLit): void {
    for (const region of this.staleRegions) {
      const kept = this.regions.get(region);
      const padded = lit.drawn(region) ? padRegion(region, this.grids) : null;
      if (padded === null) {
        if (kept === undefined) continue;
        kept.texture.dispose();
        this.regions.delete(region);
        lit.region(region, false);
        continue;
      }
      if (kept === undefined) lit.region(region, true);
      if (kept?.height === padded.height) {
        (kept.texture.image as { data: Uint16Array }).data = padded.data;
        kept.texture.needsUpdate = true;
        kept.lit = litCells3(padded.data, padded.height);
      } else {
        kept?.texture.dispose();
        const texture = new THREE.Data3DTexture(padded.data, PADDED, PADDED, padded.height);
        texture.type = THREE.HalfFloatType;
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.needsUpdate = true;
        this.regions.set(region, { texture, height: padded.height, lit: litCells3(padded.data, padded.height) });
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
    const wasLit = this.groundBox !== null;
    this.groundBox = unionOf(this.groundLit.values());
    if (wasLit !== (this.groundBox !== null)) lit.ground(this.groundBox !== null);
    this.groundTexture.needsUpdate = true;
    this.counted.groundBytes += rows.size * RING * CHUNK_STUDS * CHANNELS * Uint16Array.BYTES_PER_ELEMENT;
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
    const lit = grid === undefined ? null : litCells(grid.light, cx * CHUNK_STUDS, cz * CHUNK_STUDS);
    if (lit === null) this.groundLit.delete(key);
    else this.groundLit.set(key, lit);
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
