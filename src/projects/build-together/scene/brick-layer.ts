import * as THREE from "three/webgpu";
import { STUD, brickPlacement, type Vec3 } from "../grid";
import { PALETTE, isPaletteIndex } from "../palette";
import type { ShapeId } from "../shapes";
import type { Brick } from "../types";
import type { BrickKit } from "./brick-kit";

/**
 * How many studs a side a region of the world is. Bricks are drawn as instances of their shape a region at a time,
 * so a region off screen is never drawn and an instance's matrix is held relative to its region's corner, which
 * keeps it exact however far from the world's origin it stands.
 */
const REGION = 32;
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

/** The bricks of one shape in one region, drawn as one instanced mesh. */
class Bucket {
  mesh: THREE.InstancedMesh;
  readonly ids: string[] = [];

  constructor(
    readonly key: string,
    private readonly kit: BrickKit,
    private readonly shape: ShapeId,
    private readonly origin: THREE.Vector3,
    private readonly parent: THREE.Object3D,
  ) {
    this.mesh = this.makeMesh(FIRST_CAPACITY);
  }

  /** A mesh holding `capacity` instances, its colours there before it is first drawn, so its pipeline has them. */
  private makeMesh(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.kit.geometry(this.shape), this.kit.material, capacity);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.count = 0;
    mesh.position.copy(this.origin);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { bucket: this };
    this.parent.add(mesh);
    return mesh;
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
 * shape's model, coloured from the palette; all of them share the kit's one material.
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

  constructor(private readonly kit: BrickKit) {}

  get size(): number {
    return this.placed.size;
  }

  has(id: string): boolean {
    return this.placed.has(id);
  }

  /** Draws a brick, or redraws it where it is now if it was already drawn. */
  set(brick: Brick): void {
    if (this.placed.has(brick.id)) this.remove(brick.id);
    const regionX = Math.floor(brick.x / REGION);
    const regionZ = Math.floor(brick.z / REGION);
    const key = `${regionX},${regionZ},${brick.shape}`;
    let bucket = this.buckets.get(key);
    if (bucket === undefined) {
      const origin = new THREE.Vector3(regionX * REGION * STUD, 0, regionZ * REGION * STUD);
      bucket = new Bucket(key, this.kit, brick.shape, origin, this.object);
      this.buckets.set(key, bucket);
    }
    const { position, rotationY } = brickPlacement(brick);
    this.turn.setFromAxisAngle(this.up, rotationY);
    const local = new THREE.Vector3(position.x, position.y, position.z).sub(bucket.mesh.position);
    this.matrix.compose(local, this.turn, this.unit);
    this.placed.set(brick.id, { bucket, index: bucket.ids.length });
    bucket.add(brick.id, this.matrix, colorOf(brick.color));
  }

  remove(id: string): void {
    const at = this.placed.get(id);
    if (at === undefined) return;
    this.placed.delete(id);
    const moved = at.bucket.remove(at.index);
    if (moved !== null) this.placed.set(moved, { bucket: at.bucket, index: at.index });
    if (at.bucket.ids.length === 0) {
      at.bucket.dispose();
      this.buckets.delete(at.bucket.key);
    }
  }

  clear(): void {
    for (const bucket of this.buckets.values()) bucket.dispose();
    this.buckets.clear();
    this.placed.clear();
  }

  /** The nearest brick a ray meets, with the face it meets, or null. */
  pick(raycaster: THREE.Raycaster): BrickHit | null {
    this.raycastHits.length = 0;
    const meshes = [...this.buckets.values()].map((bucket) => bucket.mesh);
    raycaster.intersectObjects(meshes, false, this.raycastHits);
    const hit = this.raycastHits.at(0);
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
