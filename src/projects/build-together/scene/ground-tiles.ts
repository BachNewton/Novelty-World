import * as THREE from "three/webgpu";
import { STUD } from "../building/grid";
import type { StudProfile } from "./stud-field";

/**
 * The ground's studs as real geometry out to where they are averaged (`?ground=geometry`), for comparing cost and
 * look: square tiles of studs on the grid, each drawn as an instance of a tile's model in one of three levels of
 * detail by how wide a stud is on screen there: the kit's own stud, the same stud without its bevel, and a box. Only
 * tiles in view and not wholly averaged are drawn, nearest first.
 */

/** Studs along a tile's side. */
const TILE = 8;
/** A stud this many pixels wide or more is drawn as the kit's; this many or more as the plain prism; below, a box. */
const KIT_PIXELS = 12;
const PRISM_PIXELS = 4;
/** The most tiles drawn at each level. */
const MOST_TILES = 16384;

/** A tile's model: `stud` copied to every cell of a tile, its first cell's corner at the origin. */
function tileOf(stud: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = stud.getAttribute("position");
  const normal = stud.getAttribute("normal");
  const texcoord = stud.getAttribute("uv");
  const index = stud.getIndex();
  const corners = index === null ? Array.from({ length: position.count }, (_, i) => i) : Array.from(index.array);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i < TILE; i++) {
    for (let j = 0; j < TILE; j++) {
      for (const v of corners) {
        positions.push(position.getX(v) + (i + 0.5) * STUD, position.getY(v), position.getZ(v) + (j + 0.5) * STUD);
        normals.push(normal.getX(v), normal.getY(v), normal.getZ(v));
        uvs.push(texcoord.getX(v), texcoord.getY(v));
      }
    }
  }
  const tile = new THREE.BufferGeometry();
  tile.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  tile.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  tile.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  return tile;
}

/**
 * A stud as a prism of `sides` sides from the plate to the top, with no bevel, shaded as the kit's (its sides from
 * the base's shade to the shoulder's, its top the top's). A box (four sides) is as wide as the stud on average.
 */
function prismOf(profile: StudProfile, sides: number, column: number): THREE.BufferGeometry {
  const { top } = profile;
  const corner = sides === profile.sides ? profile.corner : Math.PI / 4;
  // A box's sides stand where the stud's cover the same area.
  const radius = sides === profile.sides ? profile.radius : Math.sqrt((profile.sides * Math.sin((2 * Math.PI) / profile.sides)) / 4) * profile.radius;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const at = (k: number): [number, number] => [Math.cos(corner + (2 * Math.PI * k) / sides) * radius, Math.sin(corner + (2 * Math.PI * k) / sides) * radius];
  for (let k = 0; k < sides; k++) {
    const [x0, z0] = at(k);
    const [x1, z1] = at(k + 1);
    const facing = corner + (Math.PI * (2 * k + 1)) / sides;
    const n = [Math.cos(facing), 0, Math.sin(facing)];
    // Facing out, counter-clockwise seen from outside.
    const quad: [number, number, number, number][] = [
      [x0, 0, z0, profile.baseShade],
      [x0, top, z0, profile.shoulderShade],
      [x1, top, z1, profile.shoulderShade],
      [x1, 0, z1, profile.baseShade],
    ];
    for (const v of [0, 1, 2, 0, 2, 3]) {
      positions.push(quad[v][0], quad[v][1], quad[v][2]);
      normals.push(...n);
      uvs.push(column, quad[v][3]);
    }
    if (k > 0 && k < sides - 1) {
      const [xa, za] = at(0);
      for (const [x, z] of [
        [xa, za],
        [x1, z1],
        [x0, z0],
      ]) {
        positions.push(x, top, z);
        normals.push(0, 1, 0);
        uvs.push(column, profile.topShade);
      }
    }
  }
  const prism = new THREE.BufferGeometry();
  prism.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  prism.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  prism.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  // Wound so its outside faces are front faces.
  const index = prism.getAttribute("position");
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  a.fromBufferAttribute(index, 0);
  b.fromBufferAttribute(index, 1);
  c.fromBufferAttribute(index, 2);
  const face = b.clone().sub(a).cross(c.clone().sub(a));
  if (face.dot(new THREE.Vector3(normals[0], normals[1], normals[2])) < 0) flip(prism);
  return prism;
}

function flip(geometry: THREE.BufferGeometry): void {
  for (const name of ["position", "normal", "uv"]) {
    const attribute = geometry.getAttribute(name);
    const size = attribute.itemSize;
    const array = attribute.array;
    for (let t = 0; t < attribute.count; t += 3) {
      for (let c = 0; c < size; c++) {
        const second = array[(t + 1) * size + c];
        array[(t + 1) * size + c] = array[(t + 2) * size + c];
        array[(t + 2) * size + c] = second;
      }
    }
  }
}

const frustum = new THREE.Frustum();
const viewProjection = new THREE.Matrix4();
const box = new THREE.Box3();
const matrix = new THREE.Matrix4();
const forward = new THREE.Vector3();

export class StudTiles {
  readonly object = new THREE.Group();
  private readonly levels: THREE.InstancedMesh[];
  /** The camera the last `update` chose tiles for, for a tool counting what they shade (`window.__studTiles`). */
  camera: THREE.PerspectiveCamera | null = null;
  /** Tiles drawn at each level, as the last `update` chose them. */
  readonly drawn = [0, 0, 0];
  private readonly radius: number;

  constructor(kitStud: THREE.BufferGeometry, profile: StudProfile, column: number, material: THREE.Material) {
    this.radius = profile.radius;
    Object.assign(globalThis, { __studTiles: this });
    const studs = [kitStud, prismOf(profile, profile.sides, column), prismOf(profile, 4, column)];
    this.levels = studs.map((stud) => {
      const mesh = new THREE.InstancedMesh(tileOf(stud), material, MOST_TILES);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      this.object.add(mesh);
      return mesh;
    });
  }

  /** Stands the tiles' meshes where the ground does, each itself, as what is drawn reads where it stands from its own object (the lamps' light does). */
  place(x: number, z: number): void {
    for (const level of this.levels) level.position.set(x, 0, z);
  }

  set material(material: THREE.Material) {
    for (const level of this.levels) level.material = material;
  }

  /** Triangles in one tile at each level. */
  get tileTriangles(): number[] {
    return this.levels.map((level) => level.geometry.getAttribute("position").count / 3);
  }

  /**
   * Chooses the tiles drawn, for `camera` drawing `height` pixels, the group standing at stud cell (`cellX`, `cellZ`):
   * every tile in view where some stud is still drawn, not wholly averaged (`averagedAt`, the share of a stud a pixel
   * covers, by its area, past which a stud is only its average).
   */
  update(camera: THREE.PerspectiveCamera, cellX: number, cellZ: number, height: number, averagedAt: number): void {
    this.camera = camera;
    const eye = camera.position;
    const above = Math.max(eye.y, 0.05);
    const focal = (camera.projectionMatrix.elements[5] * height) / 2;
    camera.getWorldDirection(forward);
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection, camera.coordinateSystem);
    // A pixel's footprint on the ground by its area, in square units, at a point of it.
    const area = (x: number, z: number) => {
      const dx = x - eye.x;
      const dz = z - eye.z;
      const distance = Math.hypot(dx, eye.y, dz);
      const along = Math.max((dx * forward.x - eye.y * forward.y + dz * forward.z) / distance, 0.01);
      return (along ** 3 * distance ** 3) / (focal * focal * above);
    };
    // Every stud is averaged where a pixel covers this much of the ground, with room for the shader's own measure.
    const averaged = (averagedAt * STUD) ** 2 * 1.3;
    // The farthest a point in view can lie and still be drawn: where the view's corners meet the ground at a slant.
    const across = Math.hypot(1, camera.aspect) / camera.projectionMatrix.elements[5];
    const leastAlong = 1 / Math.sqrt(1 + across * across);
    const reach = Math.cbrt((averaged * focal * focal * above) / leastAlong ** 3);
    const span = TILE * STUD;
    const lowX = Math.floor((eye.x - reach) / span);
    const highX = Math.floor((eye.x + reach) / span);
    const lowZ = Math.floor((eye.z - reach) / span);
    const highZ = Math.floor((eye.z + reach) / span);
    const chosen: { x: number; z: number; distance: number; level: number }[] = [];
    for (let tx = lowX; tx <= highX; tx++) {
      for (let tz = lowZ; tz <= highZ; tz++) {
        const x0 = tx * span;
        const z0 = tz * span;
        box.min.set(x0, 0, z0);
        box.max.set(x0 + span, 0.2, z0 + span);
        if (!frustum.intersectsBox(box)) continue;
        const nearX = Math.min(Math.max(eye.x, x0), x0 + span);
        const nearZ = Math.min(Math.max(eye.z, z0), z0 + span);
        const least = Math.min(area(x0, z0), area(x0 + span, z0), area(x0, z0 + span), area(x0 + span, z0 + span), area(nearX, nearZ));
        if (least > averaged) continue;
        const distance = Math.hypot(nearX - eye.x, eye.y, nearZ - eye.z);
        const wide = (2 * this.radius * focal) / distance;
        chosen.push({ x: tx * TILE, z: tz * TILE, distance, level: wide >= KIT_PIXELS ? 0 : wide >= PRISM_PIXELS ? 1 : 2 });
      }
    }
    chosen.sort((a, b) => a.distance - b.distance);
    const counts = [0, 0, 0];
    for (const tile of chosen) {
      const i = counts[tile.level];
      if (i >= MOST_TILES) continue;
      this.levels[tile.level].setMatrixAt(i, matrix.makeTranslation((tile.x - cellX) * STUD, 0, (tile.z - cellZ) * STUD));
      counts[tile.level] = i + 1;
    }
    this.levels.forEach((level, i) => {
      level.count = counts[i];
      level.visible = counts[i] > 0;
      level.instanceMatrix.needsUpdate = true;
      this.drawn[i] = counts[i];
    });
  }

  dispose(): void {
    for (const level of this.levels) {
      level.geometry.dispose();
      level.dispose();
    }
  }
}
