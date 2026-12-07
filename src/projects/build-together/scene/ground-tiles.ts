import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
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

/**
 * Every tile in view of `camera`, drawing `height` pixels, where some stud is still drawn, not wholly averaged
 * (`averagedAt`, the share of a stud a pixel covers, by its area, past which a stud is only its average): its first
 * cell, in world cells, and the distance from the camera to its nearest point, nearest first.
 */
export function tilesInView(camera: THREE.PerspectiveCamera, height: number, averagedAt: number): { x: number; z: number; distance: number }[] {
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
  const chosen: { x: number; z: number; distance: number }[] = [];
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
      chosen.push({ x: tx * TILE, z: tz * TILE, distance: Math.hypot(nearX - eye.x, eye.y, nearZ - eye.z) });
    }
  }
  return chosen.sort((a, b) => a.distance - b.distance);
}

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
    const focal = (camera.projectionMatrix.elements[5] * height) / 2;
    const chosen = tilesInView(camera, height, averagedAt).map((tile) => {
      const wide = (2 * this.radius * focal) / tile.distance;
      return { ...tile, level: wide >= KIT_PIXELS ? 0 : wide >= PRISM_PIXELS ? 1 : 2 };
    });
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

/**
 * The fog ground's studs (`?ground=fog`): tiles as the comparison's, in three levels by how wide a stud is on screen,
 * but each level is the one before it reshaped all the way, so a tile changes level unseen. A stud's shape follows its
 * own width on screen, vertex by vertex: from `PRISM_FROM` pixels down to `PRISM_AT` the kit's stud lifts its shoulder
 * to its top and widens its top to its sides, a plain prism; from `BOX_FROM` down to `BOX_AT` the prism's corners
 * slide round onto a square box of the same area, its sides turning to the box's. A tile is drawn as a prism or a box
 * only where every stud in it has finished becoming one, so the swap changes no pixel.
 *
 * Each level carries, beside its own vertex, how far it moves to the prism (`studPrism`), from there to the box
 * (`studBox`), and the box's normal (`studBoxNormal`), interleaved in one buffer.
 */
export const PRISM_FROM = 16;
export const PRISM_AT = 12;
export const BOX_FROM = 6;
export const BOX_AT = 4;
const MORPH_STRIDE = 9;

interface Vertex {
  p: [number, number, number];
  n: [number, number, number];
  uv: [number, number];
  prism: [number, number, number];
  box: [number, number, number];
  boxNormal: [number, number, number];
}

function levelGeometry(triangles: Vertex[][]): THREE.BufferGeometry {
  const vertices = triangles.flat();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices.flatMap((v) => v.p), 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(vertices.flatMap((v) => v.n), 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(vertices.flatMap((v) => v.uv), 2));
  const morph = new THREE.InterleavedBuffer(
    new Float32Array(vertices.flatMap((v) => [v.prism[0] - v.p[0], v.prism[1] - v.p[1], v.prism[2] - v.p[2], v.box[0] - v.prism[0], v.box[1] - v.prism[1], v.box[2] - v.prism[2], ...v.boxNormal])),
    MORPH_STRIDE,
  );
  geometry.setAttribute("studPrism", new THREE.InterleavedBufferAttribute(morph, 3, 0));
  geometry.setAttribute("studBox", new THREE.InterleavedBufferAttribute(morph, 3, 3));
  geometry.setAttribute("studBoxNormal", new THREE.InterleavedBufferAttribute(morph, 3, 6));
  return geometry;
}

/** A triangle wound so its front faces `toward`. */
function facingOut(triangle: Vertex[], toward: [number, number, number]): Vertex[] {
  const [a, b, c] = triangle.map((v) => new THREE.Vector3(...v.p));
  const face = b.sub(a).cross(c.sub(a));
  return face.dot(new THREE.Vector3(...toward)) < 0 ? [triangle[0], triangle[2], triangle[1]] : triangle;
}

/** The fog ground's three levels of a stud, each reshaping into the next: the kit's, the prism, the box. */
export function fogStudLevels(stud: THREE.BufferGeometry, profile: StudProfile, column: number): THREE.BufferGeometry[] {
  const { sides, corner, radius, shoulder, top, topRadius } = profile;
  if (sides % 4 !== 0) throw new Error(`build together: a stud of ${sides} sides has no square of its own corners`);
  const position = stud.getAttribute("position");
  const normal = stud.getAttribute("normal");
  const texcoord = stud.getAttribute("uv");
  const level = (y: number) => (Math.abs(y) < 1e-4 ? 0 : Math.abs(y - shoulder) < 1e-4 ? 1 : Math.abs(y - top) < 1e-4 ? 2 : -1);
  // The box: corners on four of the stud's own, its sides square to the grid's diagonals of them, as big by area.
  const half = radius * Math.sqrt((sides * Math.sin((2 * Math.PI) / sides)) / 8);
  const faces = [0, 1, 2, 3].map((k) => corner + Math.PI / 4 + (k * Math.PI) / 2);
  const faceOf = (x: number, z: number) => {
    const angle = Math.atan2(z, x);
    return faces.reduce((best, face) => (Math.cos(angle - face) > Math.cos(angle - best) ? face : best));
  };
  const onBox = (x: number, z: number): [number, number] => {
    const out = Math.hypot(x, z);
    if (out < 1e-6) return [x, z];
    const reach = half / Math.cos(Math.atan2(z, x) - faceOf(x, z));
    return [(x / out) * reach, (z / out) * reach];
  };
  const widen = radius / topRadius;

  const sideTris: Vertex[][] = [];
  const topTris: Vertex[][] = [];
  const bevelTris: Vertex[][] = [];
  const shades = { base: [] as number[], shoulder: [] as number[], top: [] as number[] };
  const index = stud.getIndex();
  const count = index === null ? position.count : index.count;
  for (let t = 0; t < count; t += 3) {
    const triangle: Vertex[] = [];
    const levels = new Set<number>();
    for (let c = 0; c < 3; c++) {
      const i = index === null ? t + c : index.getX(t + c);
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      const at = level(y);
      if (at < 0) throw new Error("build together: the stud has a vertex off its three rings");
      levels.add(at);
      const prism: [number, number, number] = at === 1 ? [x, top, z] : at === 2 ? [x * widen, top, z * widen] : [x, y, z];
      const [bx, bz] = onBox(prism[0], prism[2]);
      triangle.push({ p: [x, y, z], n: [normal.getX(i), normal.getY(i), normal.getZ(i)], uv: [texcoord.getX(i), texcoord.getY(i)], prism, box: [bx, prism[1], bz], boxNormal: [0, 1, 0] });
    }
    if (levels.has(0)) {
      // A side: the box's side it becomes, by its middle.
      const mx = triangle.reduce((sum, v) => sum + v.p[0], 0);
      const mz = triangle.reduce((sum, v) => sum + v.p[2], 0);
      const face = faceOf(mx, mz);
      for (const v of triangle) v.boxNormal = [Math.cos(face), 0, Math.sin(face)];
      for (const v of triangle) (v.p[1] < shoulder / 2 ? shades.base : shades.shoulder).push(v.uv[1]);
      sideTris.push(triangle);
    } else if (levels.has(1)) {
      bevelTris.push(triangle);
    } else {
      for (const v of triangle) shades.top.push(v.uv[1]);
      topTris.push(triangle);
    }
  }

  const kit = levelGeometry([...sideTris, ...bevelTris, ...topTris]);
  const asPrism = (v: Vertex): Vertex => ({ ...v, p: v.prism });
  const prism = levelGeometry([...sideTris, ...topTris].map((triangle) => triangle.map(asPrism)));

  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const flat = (p: [number, number, number], n: [number, number, number], shade: number): Vertex => ({ p, n, uv: [column, shade], prism: p, box: p, boxNormal: n });
  const cornerAt = (k: number): [number, number] => {
    const angle = corner + (k * Math.PI) / 2;
    return [Math.cos(angle) * half * Math.SQRT2, Math.sin(angle) * half * Math.SQRT2];
  };
  const boxTris: Vertex[][] = [];
  for (let k = 0; k < 4; k++) {
    const [x0, z0] = cornerAt(k);
    const [x1, z1] = cornerAt(k + 1);
    const n: [number, number, number] = [Math.cos(faces[k]), 0, Math.sin(faces[k])];
    const low0 = flat([x0, 0, z0], n, mean(shades.base));
    const low1 = flat([x1, 0, z1], n, mean(shades.base));
    const high0 = flat([x0, top, z0], n, mean(shades.shoulder));
    const high1 = flat([x1, top, z1], n, mean(shades.shoulder));
    boxTris.push(facingOut([low0, high0, high1], n), facingOut([low0, high1, low1], n));
  }
  const up: [number, number, number] = [0, 1, 0];
  const corners = [0, 1, 2, 3].map((k) => {
    const [x, z] = cornerAt(k);
    return flat([x, top, z], up, mean(shades.top));
  });
  boxTris.push(facingOut([corners[0], corners[1], corners[2]], up), facingOut([corners[0], corners[2], corners[3]], up));
  return [kit, prism, levelGeometry(boxTris)];
}

/** A tile's model of a fog level: `stud` copied to every cell of a tile, its first cell's corner at the origin, its morph alongside. */
function fogTileOf(stud: THREE.BufferGeometry): THREE.BufferGeometry {
  const tile = tileOf(stud);
  const morph = stud.getAttribute("studPrism") as THREE.InterleavedBufferAttribute;
  const source = morph.data.array as Float32Array;
  const data = new Float32Array(source.length * TILE * TILE);
  for (let k = 0; k < TILE * TILE; k++) data.set(source, k * source.length);
  const buffer = new THREE.InterleavedBuffer(data, MORPH_STRIDE);
  tile.setAttribute("studPrism", new THREE.InterleavedBufferAttribute(buffer, 3, 0));
  tile.setAttribute("studBox", new THREE.InterleavedBufferAttribute(buffer, 3, 3));
  tile.setAttribute("studBoxNormal", new THREE.InterleavedBufferAttribute(buffer, 3, 6));
  return tile;
}

/**
 * The fog ground's studs: tiles in view, not wholly averaged, that `wanted` says hold studs (by their first and last
 * cells, in world cells), each at the simplest level every stud in it has finished becoming.
 */
export class FogTiles {
  readonly object = new THREE.Group();
  private readonly levels: THREE.InstancedMesh[];
  /** How many pixels a stud's diameter covers per unit of distance, for the morph, as the last `update` set it. */
  readonly focal = uniform(1000);
  /** Pixels a unit of the view's distance spans, and where the camera looks, for a stud's footprint on screen. */
  readonly pixels = uniform(1000);
  readonly forward = uniform(new THREE.Vector3(0, 0, -1));
  readonly drawn = [0, 0, 0];
  private readonly radius: number;
  /** The tiles the last `update` drew, as a key, so an unchanged choice sends nothing to the GPU. */
  private chosen = "";
  /** The camera the last `update` chose tiles for, for a tool counting what they shade (`window.__studTiles`). */
  camera: THREE.PerspectiveCamera | null = null;
  /**
   * With `?fogLevels=kit`, every tile is drawn as the kit's studs, reshaped as far as each stud's width says, for a
   * tool to prove that drawing a tile at a simpler level changes no pixel.
   */
  private readonly kitOnly = typeof location !== "undefined" && new URLSearchParams(location.search).get("fogLevels") === "kit";

  /** Its levels, in a material given by `material` before they are drawn. */
  constructor(studs: THREE.BufferGeometry[], profile: StudProfile) {
    this.radius = profile.radius;
    Object.assign(globalThis, { __studTiles: this });
    this.levels = studs.map((stud) => {
      const mesh = new THREE.InstancedMesh(fogTileOf(stud), undefined, MOST_TILES);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      // Drawn after everything solid, so a stud hidden by a brick is never shaded.
      mesh.renderOrder = 1;
      this.object.add(mesh);
      return mesh;
    });
  }

  place(x: number, z: number): void {
    for (const level of this.levels) level.position.set(x, 0, z);
  }

  set material(material: THREE.Material) {
    for (const level of this.levels) level.material = material;
  }

  get tileTriangles(): number[] {
    return this.levels.map((level) => level.geometry.getAttribute("position").count / 3);
  }

  /** A tile of every level at the ground's middle. */
  standIn(): void {
    this.chosen = "";
    for (const level of this.levels) {
      level.setMatrixAt(0, matrix.identity());
      level.count = Math.max(level.count, 1);
      level.visible = true;
      level.instanceMatrix.needsUpdate = true;
    }
  }

  update(camera: THREE.PerspectiveCamera, cellX: number, cellZ: number, height: number, averagedAt: number, wanted: (x0: number, z0: number, x1: number, z1: number) => boolean): void {
    this.camera = camera;
    const focal = (camera.projectionMatrix.elements[5] * height) / 2;
    this.focal.value = 2 * this.radius * focal;
    this.pixels.value = focal;
    camera.getWorldDirection(this.forward.value);
    const chosen: [number, number][][] = [[], [], []];
    for (const tile of tilesInView(camera, height, averagedAt)) {
      if (!wanted(tile.x, tile.z, tile.x + TILE - 1, tile.z + TILE - 1)) continue;
      // The widest any stud of the tile is: its nearest point's, a hair wider for the GPU's rounding.
      const wide = (this.focal.value / tile.distance) * 1.01;
      const level = this.kitOnly || wide > PRISM_AT ? 0 : wide > BOX_AT ? 1 : 2;
      if (chosen[level].length < MOST_TILES) chosen[level].push([tile.x - cellX, tile.z - cellZ]);
    }
    // Only a level whose tiles changed is sent to the GPU again, and only as many matrices as it draws.
    const key = chosen.map((tiles) => tiles.join(";")).join("|");
    if (key === this.chosen) return;
    this.chosen = key;
    this.levels.forEach((level, i) => {
      chosen[i].forEach(([x, z], k) => level.setMatrixAt(k, matrix.makeTranslation(x * STUD, 0, z * STUD)));
      level.count = chosen[i].length;
      level.visible = level.count > 0;
      level.instanceMatrix.clearUpdateRanges();
      level.instanceMatrix.addUpdateRange(0, level.count * 16);
      level.instanceMatrix.needsUpdate = true;
      this.drawn[i] = level.count;
    });
  }

  dispose(): void {
    for (const level of this.levels) {
      level.geometry.dispose();
      level.dispose();
    }
  }
}
