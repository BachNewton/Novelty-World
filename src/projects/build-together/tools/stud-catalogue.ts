// Measures where each of the kit's shapes has a stud on top and where its underside takes one, from the very models
// `scene/brick-kit.ts` draws, and writes them into `stud-catalogue.ts`. Rerun it whenever the kit changes:
//
//   npx tsx src/projects/build-together/tools/stud-catalogue.ts [shape ...]
//
// Naming shapes prints their columns as a picture from above (+x right, +z up) and writes nothing.
//
// A column has a stud on top where the model rises above the shape's height within half a stud of the column's
// middle: a slope's sloped face and a corner's empty column stay below it. A column takes a stud underneath where a
// stud standing under it would meet the model only at its base: rays up through the column's middle and round a
// stud's rim all meet the model at the base's height, where an inverted slope's underside rises away from it.

/* eslint-disable security/detect-non-literal-fs-filename -- a tool reading the kit's own folder and writing its catalogue */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { MODEL_SCALE, PLATE, STUD } from "../grid";
import { brickColumns, SHAPES, type ShapeId } from "../shapes";
import type { Column, ShapeStuds } from "../studs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "../stud-catalogue.ts");
const BRICKS = join(HERE, "../../../../public/build-together/bricks");

/** The grid in the models' own units. */
const PITCH = STUD / MODEL_SCALE;
const LAYER = PLATE / MODEL_SCALE;
/** How far off a height still counts as at it: far under any feature of the models, far over their rounding. */
const EPSILON = 0.001;

interface Gltf {
  nodes: { mesh?: number; translation?: unknown; rotation?: unknown; scale?: unknown; matrix?: unknown }[];
  meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

/** A shape's model as the kit ships it: one mesh, on a node with no transform of its own, so its positions are the shape's. */
function model(shape: ShapeId): THREE.Mesh {
  const file = readFileSync(join(BRICKS, `round-hq-${shape}.glb`));
  const jsonLength = file.readUInt32LE(12);
  const gltf = JSON.parse(file.subarray(20, 20 + jsonLength).toString("utf8")) as Gltf;
  const bin = file.subarray(20 + jsonLength + 8);
  const [node] = gltf.nodes;
  if (gltf.nodes.length !== 1 || node.mesh === undefined || gltf.meshes[node.mesh].primitives.length !== 1) {
    throw new Error(`stud catalogue: ${shape} is not one mesh on one node`);
  }
  if (node.translation !== undefined || node.rotation !== undefined || node.scale !== undefined || node.matrix !== undefined) {
    throw new Error(`stud catalogue: ${shape}'s node moves its mesh, which this tool doesn't follow`);
  }
  const [primitive] = gltf.meshes[node.mesh].primitives;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(floats(gltf, bin, primitive.attributes.POSITION), 3));
  geometry.setIndex(Array.from(indices(gltf, bin, primitive.indices)));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
}

function floats(gltf: Gltf, bin: Buffer, index: number): Float32Array {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const stride = (view.byteStride ?? 12) / 4;
  const raw = new Float32Array(bin.buffer, bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0), (accessor.count - 1) * stride + 3);
  const out = new Float32Array(accessor.count * 3);
  for (let i = 0; i < accessor.count; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = raw[i * stride + k];
  return out;
}

function indices(gltf: Gltf, bin: Buffer, index: number): Uint8Array | Uint16Array | Uint32Array {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const start = bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const bytes = accessor.componentType === 5121 ? 1 : accessor.componentType === 5123 ? 2 : 4;
  const raw = bin.buffer.slice(start, start + accessor.count * bytes);
  return bytes === 1 ? new Uint8Array(raw) : bytes === 2 ? new Uint16Array(raw) : new Uint32Array(raw);
}

/** The middle of a column of the unturned footprint, in the model, whose origin is the footprint's middle. */
function middle(shape: ShapeId, [x, z]: Column): { x: number; z: number } {
  const size = SHAPES[shape];
  return { x: (x + 0.5 - size.x / 2) * PITCH, z: (z + 0.5 - size.z / 2) * PITCH };
}

/** The model's positions above `height` within `radius` of a column's middle. */
function above(mesh: THREE.Mesh, at: { x: number; z: number }, height: number, radius: number): THREE.Vector3[] {
  const positions = mesh.geometry.getAttribute("position");
  const found: THREE.Vector3[] = [];
  for (let i = 0; i < positions.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(positions, i);
    if (p.y > height + EPSILON && Math.hypot(p.x - at.x, p.z - at.z) < radius) found.push(p);
  }
  return found;
}

/** A stud's radius: its model's furthest reach from its axis, on a 1×1 plate. */
function studRadius(): number {
  const plate = model("plate-1x1");
  return Math.max(...above(plate, { x: 0, z: 0 }, LAYER, PITCH / 2).map((p) => Math.hypot(p.x, p.z)));
}

const RIM = studRadius();
const raycaster = new THREE.Raycaster();

/** Whether a stud standing under the column would meet the model at its base all round. */
function takesStud(mesh: THREE.Mesh, at: { x: number; z: number }): boolean {
  const points = [{ x: 0, z: 0 }, ...Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4) * RIM, z: Math.sin((i * Math.PI) / 4) * RIM }))];
  return points.every((offset) => {
    raycaster.set(new THREE.Vector3(at.x + offset.x, -1, at.z + offset.z), new THREE.Vector3(0, 1, 0));
    const hits = raycaster.intersectObject(mesh);
    return hits.length > 0 && Math.abs(hits[0].point.y) < EPSILON;
  });
}

function measure(shape: ShapeId): ShapeStuds {
  const mesh = model(shape);
  const size = SHAPES[shape];
  const top: Column[] = [];
  const bottom: Column[] = [];
  for (let x = 0; x < size.x; x++) {
    for (let z = 0; z < size.z; z++) {
      const at = middle(shape, [x, z]);
      if (above(mesh, at, size.plates * LAYER, PITCH / 2).length > 0) top.push([x, z]);
      if (takesStud(mesh, at)) bottom.push([x, z]);
    }
  }
  return { top, bottom };
}

/** The columns as seen from above, +x to the right and +z up: a stud on top `o`, a stud taken underneath `u`, both `8`. */
function picture(shape: ShapeId, studs: ShapeStuds): string {
  const size = SHAPES[shape];
  const has = (list: readonly Column[], x: number, z: number) => list.some(([cx, cz]) => cx === x && cz === z);
  const rows: string[] = [];
  for (let z = size.z - 1; z >= 0; z--) {
    let row = "";
    for (let x = 0; x < size.x; x++) {
      const t = has(studs.top, x, z);
      const b = has(studs.bottom, x, z);
      row += t && b ? "8" : t ? "o" : b ? "u" : ".";
    }
    rows.push(`  ${row}`);
  }
  return `${shape}\n${rows.join("\n")}`;
}

const named = process.argv.slice(2);
for (const shape of named) if (!(shape in SHAPES)) throw new Error(`stud catalogue: no shape ${shape}`);
const shapes = (named.length > 0 ? named : Object.keys(SHAPES)) as ShapeId[];
const measured = shapes.map((shape) => [shape, measure(shape)] as const);

if (named.length > 0) {
  for (const [shape, studs] of measured) console.log(picture(shape, studs));
} else {
  // A column the shape stands on with neither, or one with either that it doesn't stand on, is a model this tool misreads.
  for (const [shape, studs] of measured) {
    const standing = brickColumns({ shape, turn: 0, x: 0, y: 0, z: 0 });
    const stands = (x: number, z: number) => standing.some((c) => c.x === x && c.z === z);
    const either = [...studs.top, ...studs.bottom];
    const bare = standing.filter((c) => !either.some(([x, z]) => x === c.x && z === c.z));
    const outside = either.filter(([x, z]) => !stands(x, z));
    if (bare.length > 0 || outside.length > 0 || studs.bottom.length === 0) console.log(`suspect:\n${picture(shape, studs)}`);
  }
  const line = (columns: readonly Column[]) => `[${columns.map(([x, z]) => `[${x}, ${z}]`).join(", ")}]`;
  const entries = measured.map(([shape, studs]) => `  "${shape}": { top: ${line(studs.top)}, bottom: ${line(studs.bottom)} },`);
  writeFileSync(
    OUT,
    `import type { ShapeStuds } from "./studs";
import type { ShapeId } from "./shapes";

/**
 * Where each shape has a stud on top and where its underside takes one, by the columns of its unturned footprint,
 * as measured from the kit's models by \`tools/stud-catalogue.ts\`: rerun it whenever the kit changes.
 */
export const SHAPE_STUDS: Record<ShapeId, ShapeStuds> = {
${entries.join("\n")}
};
`,
  );
  console.log(`${OUT}: ${measured.length} shapes`);
}
