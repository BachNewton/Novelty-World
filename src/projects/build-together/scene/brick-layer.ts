import * as THREE from "three/webgpu";
import { STUD, brickPlacement, type Vec3 } from "../building/grid";
import { PALETTE, isPaletteIndex } from "../building/palette";
import { MATERIALS, type Material } from "../building/material";
import type { ShapeId } from "../building/shapes";
import type { Brick, Cell } from "../building/types";
import type { BrickKit } from "./brick-kit";
import { SEE_THROUGH_LAYER } from "./cascades";
import { CHUNK_STUDS, chunkKey, type ChunkKey } from "../world/chunks";

/**
 * How many studs a side a region of the world is: a chunk, so a region's lamp light is its chunk's padded with its
 * neighbours'. Bricks are drawn as instances of their shape a region at a time,
 * so a region off screen is never drawn and an instance's matrix is held relative to its region's corner, which
 * keeps it exact however far from the world's origin it stands.
 */
const REGION = CHUNK_STUDS;
const FIRST_CAPACITY = 16;

/** The palette in the renderer's working colour space, made once. */
const COLORS = PALETTE.map((color) => new THREE.Color(color.hex));

function colorOf(index: number): THREE.Color {
  if (!isPaletteIndex(index)) throw new Error(`build together: no palette colour ${index}`);
  return COLORS[index];
}

/** What a ray met among the bricks: the brick, where on it, and the outward normal of the face, in the world. */
export interface BrickHit {
  id: string;
  point: Vec3;
  normal: Vec3;
  distance: number;
}

/** The region a brick is drawn in: the chunk of its corner. */
export function regionOf(cell: Cell): ChunkKey {
  return chunkKey(Math.floor(cell.x / REGION), Math.floor(cell.z / REGION));
}

/** The bricks of one shape and one material in one region, drawn as one instanced mesh. */
class Bucket {
  mesh: THREE.InstancedMesh;
  readonly ids: string[] = [];

  constructor(
    readonly key: string,
    private readonly kit: BrickKit,
    private readonly shape: ShapeId,
    readonly material: Material,
    readonly region: ChunkKey,
    private readonly origin: THREE.Vector3,
    private readonly parent: THREE.Object3D,
    /** Whether lamp light reaches its region, so it is drawn in the lamp-lit material. */
    private lamplit: boolean,
  ) {
    this.mesh = this.makeMesh(FIRST_CAPACITY);
  }

  /** Draws its bricks in the lamp-lit material, or the plain one. */
  light(lamplit: boolean): void {
    this.lamplit = lamplit;
    this.mesh.material = this.kit.of(this.material, lamplit);
  }

  /** A mesh holding `capacity` instances, its colours there before it is first drawn, so its pipeline has them. */
  private makeMesh(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.kit.geometry(this.shape), this.kit.of(this.material, this.lamplit), capacity);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.count = 0;
    mesh.position.copy(this.origin);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // See-through bricks are kept out of the sun's depth maps, so light passes them, and in its tint maps.
    if (this.material === MATERIALS.seeThrough) mesh.layers.set(SEE_THROUGH_LAYER);
    // The region names which of the lamps' light its bricks read (`lamp-light.ts`).
    mesh.userData = { bucket: this, region: this.region };
    this.parent.add(mesh);
    return mesh;
  }

  /**
   * Puts the instances in order from the farthest from `eye` to the nearest, by their middles, so the see-through
   * ones blend over what lies behind them. Returns whether the order changed.
   */
  sortFrom(eye: THREE.Vector3): boolean {
    const n = this.ids.length;
    const middle = this.mesh.geometry.boundingBox?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    const at = new THREE.Vector3();
    const far = this.ids.map((_, i) => {
      this.mesh.getMatrixAt(i, matrix);
      return at.copy(middle).applyMatrix4(matrix).add(this.mesh.position).distanceToSquared(eye);
    });
    const order = [...far.keys()].sort((a, b) => far[b] - far[a]);
    if (order.every((from, i) => from === i)) return false;
    const matrices = this.mesh.instanceMatrix.array.slice(0, n * 16);
    const colors = this.mesh.instanceColor?.array.slice(0, n * 3) ?? new Float32Array();
    const ids = [...this.ids];
    order.forEach((from, to) => {
      this.mesh.instanceMatrix.array.set(matrices.subarray(from * 16, from * 16 + 16), to * 16);
      this.mesh.instanceColor?.array.set(colors.subarray(from * 3, from * 3 + 3), to * 3);
      this.ids[to] = ids[from];
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor !== null) this.mesh.instanceColor.needsUpdate = true;
    return true;
  }

  private grow(): void {
    const old = this.mesh;
    const capacity = old.instanceMatrix.count * 2;
    this.mesh = this.makeMesh(capacity);
    this.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
    this.mesh.instanceColor?.array.set(old.instanceColor?.array ?? []);
    old.removeFromParent();
    old.dispose();
  }

  add(id: string, matrix: THREE.Matrix4, color: THREE.Color): void {
    if (this.ids.length === this.mesh.instanceMatrix.count) this.grow();
    const index = this.ids.length;
    this.ids.push(id);
    this.mesh.setMatrixAt(index, matrix);
    this.mesh.setColorAt(index, color);
    this.changed();
  }

  /** Redraws an instance where it is. */
  update(index: number, matrix: THREE.Matrix4, color: THREE.Color): void {
    this.mesh.setMatrixAt(index, matrix);
    this.mesh.setColorAt(index, color);
    this.changed();
  }

  /** Takes an instance out by moving the last one into its place. Returns the id that moved, if any. */
  remove(index: number): string | null {
    const last = this.ids.length - 1;
    let moved: string | null = null;
    if (index !== last) {
      const matrix = new THREE.Matrix4();
      const color = new THREE.Color();
      this.mesh.getMatrixAt(last, matrix);
      this.mesh.getColorAt(last, color);
      this.mesh.setMatrixAt(index, matrix);
      this.mesh.setColorAt(index, color);
      moved = this.ids[last];
      this.ids[index] = moved;
    }
    this.ids.pop();
    this.changed();
    return moved;
  }

  private changed(): void {
    this.mesh.count = this.ids.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor !== null) this.mesh.instanceColor.needsUpdate = true;
    // Its bounds cover its instances, worked out again when it is next culled.
    this.mesh.boundingSphere = null;
    this.mesh.boundingBox = null;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
  }
}

/**
 * Every brick of a world in one edge style, added and removed one at a time by id. A brick is an instance of its
 * shape's model, coloured from the palette; every brick of a material shares the kit's one material for it.
 */
export class BrickLayer {
  readonly object = new THREE.Group();
  private readonly buckets = new Map<string, Bucket>();
  private readonly placed = new Map<string, { bucket: Bucket; index: number }>();
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly unit = new THREE.Vector3(1, 1, 1);
  private readonly raycastHits: THREE.Intersection[] = [];
  /** Where the camera was when the see-through bricks were last put in order; null once they change. */
  private sortedFrom: THREE.Vector3 | null = null;
  /** How many buckets each region holds: a region with none has no bricks drawn. */
  private readonly regions = new Map<ChunkKey, number>();
  /** The regions lamp light reaches, whose bricks are drawn in the lamp-lit materials. */
  private readonly lamplit = new Set<ChunkKey>();

  constructor(
    private readonly kit: BrickKit,
    /** Told when a region's first brick is drawn and when its last goes. */
    private readonly onRegion: (region: ChunkKey) => void = () => undefined,
  ) {}

  /** Whether a region (the chunk of its corner) has bricks drawn. */
  hasRegion(region: ChunkKey): boolean {
    return this.regions.has(region);
  }

  /** Lamp light reaches a region's bricks, or no longer does: they are drawn in the lamp-lit materials only while it does. */
  light(region: ChunkKey, lamplit: boolean): void {
    if (lamplit) this.lamplit.add(region);
    else this.lamplit.delete(region);
    for (const bucket of this.buckets.values()) if (bucket.region === region) bucket.light(lamplit);
  }

  get size(): number {
    return this.placed.size;
  }

  has(id: string): boolean {
    return this.placed.has(id);
  }

  /**
   * Draws a brick, or redraws it as it is now if it was already drawn: in its own instance where its shape, region and
   * material are unchanged (a new colour), else moved to the mesh it now belongs in.
   */
  set(brick: Brick): void {
    const regionX = Math.floor(brick.x / REGION);
    const regionZ = Math.floor(brick.z / REGION);
    const key = `${regionX},${regionZ},${brick.shape},${brick.material}`;
    const at = this.placed.get(brick.id);
    if (at?.bucket.key === key) {
      at.bucket.update(at.index, this.matrixOf(brick, at.bucket), colorOf(brick.color));
      if (at.bucket.material === MATERIALS.seeThrough) this.sortedFrom = null;
      return;
    }
    if (at !== undefined) this.remove(brick.id);
    let bucket = this.buckets.get(key);
    if (bucket === undefined) {
      const origin = new THREE.Vector3(regionX * REGION * STUD, 0, regionZ * REGION * STUD);
      const region = chunkKey(regionX, regionZ);
      bucket = new Bucket(key, this.kit, brick.shape, brick.material, region, origin, this.object, this.lamplit.has(region));
      this.buckets.set(key, bucket);
      const held = this.regions.get(region) ?? 0;
      this.regions.set(region, held + 1);
      if (held === 0) this.onRegion(region);
    }
    if (bucket.material === MATERIALS.seeThrough) this.sortedFrom = null;
    this.placed.set(brick.id, { bucket, index: bucket.ids.length });
    bucket.add(brick.id, this.matrixOf(brick, bucket), colorOf(brick.color));
  }

  /** A brick's instance matrix, relative to its bucket's region. */
  private matrixOf(brick: Brick, bucket: Bucket): THREE.Matrix4 {
    const { position, rotationY } = brickPlacement(brick);
    this.turn.setFromAxisAngle(this.up, rotationY);
    const local = new THREE.Vector3(position.x, position.y, position.z).sub(bucket.mesh.position);
    return this.matrix.compose(local, this.turn, this.unit);
  }

  remove(id: string): void {
    const at = this.placed.get(id);
    if (at === undefined) return;
    if (at.bucket.material === MATERIALS.seeThrough) this.sortedFrom = null;
    this.placed.delete(id);
    const moved = at.bucket.remove(at.index);
    if (moved !== null) this.placed.set(moved, { bucket: at.bucket, index: at.index });
    if (at.bucket.ids.length === 0) {
      at.bucket.dispose();
      this.buckets.delete(at.bucket.key);
      this.letGo(at.bucket.region);
    }
  }

  /** Where the see-through bricks are: the bounds of each region's of each shape, in the world. */
  seeThroughBounds(): THREE.Sphere[] {
    const bounds: THREE.Sphere[] = [];
    for (const bucket of this.buckets.values()) {
      if (bucket.material !== MATERIALS.seeThrough) continue;
      if (bucket.mesh.boundingSphere === null) bucket.mesh.computeBoundingSphere();
      const local = bucket.mesh.boundingSphere;
      if (local !== null) bounds.push(local.clone().translate(bucket.mesh.position));
    }
    return bounds;
  }

  /**
   * Orders each region's see-through bricks of each shape from the farthest from the camera to the nearest, when
   * the camera has moved or they have changed. Three orders the meshes themselves by their middles.
   */
  sortSeeThrough(eye: THREE.Vector3): void {
    if (this.sortedFrom?.equals(eye) === true) return;
    this.sortedFrom = (this.sortedFrom ?? new THREE.Vector3()).copy(eye);
    for (const bucket of this.buckets.values()) {
      if (bucket.material !== MATERIALS.seeThrough || !bucket.sortFrom(eye)) continue;
      bucket.ids.forEach((id, index) => this.placed.set(id, { bucket, index }));
    }
  }

  private letGo(region: ChunkKey): void {
    const held = (this.regions.get(region) ?? 0) - 1;
    if (held > 0) {
      this.regions.set(region, held);
      return;
    }
    this.regions.delete(region);
    this.onRegion(region);
  }

  clear(): void {
    for (const bucket of this.buckets.values()) {
      bucket.dispose();
      this.letGo(bucket.region);
    }
    this.buckets.clear();
    this.placed.clear();
  }

  /** The nearest brick a ray meets, with the face it meets, or null. The ray passes through the bricks `passes` names: a piece being carried. */
  pick(raycaster: THREE.Raycaster, passes: ReadonlySet<string> | null = null): BrickHit | null {
    this.raycastHits.length = 0;
    const meshes = [...this.buckets.values()].map((bucket) => bucket.mesh);
    raycaster.intersectObjects(meshes, false, this.raycastHits);
    const idOf = (found: THREE.Intersection) =>
      found.instanceId === undefined ? undefined : (found.object.userData as { bucket: Bucket }).bucket.ids[found.instanceId];
    const hit = this.raycastHits.find((found) => {
      const id = idOf(found);
      return id === undefined || passes === null || !passes.has(id);
    });
    if (hit?.instanceId === undefined || hit.face === null || hit.face === undefined) return null;
    const bucket = (hit.object.userData as { bucket: Bucket }).bucket;
    const id = bucket.ids[hit.instanceId];
    const instance = new THREE.Matrix4();
    bucket.mesh.getMatrixAt(hit.instanceId, instance);
    instance.premultiply(bucket.mesh.matrixWorld);
    const normal = hit.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(instance)).normalize();
    return { id, point: { x: hit.point.x, y: hit.point.y, z: hit.point.z }, normal: { x: normal.x, y: normal.y, z: normal.z }, distance: hit.distance };
  }
}
