// The kit's models as the measuring tools read them: each shape's mesh in the models' own units, from the very files
// `scene/brick-kit.ts` draws, and rays cast up and down through it.

/* eslint-disable security/detect-non-literal-fs-filename -- a tool reading the kit's own folder */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { MODEL_SCALE, PLATE, STUD } from "../building/grid";
import { SHAPES, type ShapeId } from "../building/shapes";

const BRICKS = join(dirname(fileURLToPath(import.meta.url)), "../../../../public/build-together/bricks");

/** The grid in the models' own units. */
export const PITCH = STUD / MODEL_SCALE;
export const LAYER = PLATE / MODEL_SCALE;

interface Gltf {
  nodes: { mesh?: number; translation?: unknown; rotation?: unknown; scale?: unknown; matrix?: unknown }[];
  meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

/** A shape's model as the kit ships it: one mesh, on a node with no transform of its own, so its positions are the shape's. */
export function kitModel(shape: ShapeId): THREE.Mesh {
  const file = readFileSync(join(BRICKS, `round-hq-${shape}.glb`));
  const jsonLength = file.readUInt32LE(12);
  const gltf = JSON.parse(file.subarray(20, 20 + jsonLength).toString("utf8")) as Gltf;
  const bin = file.subarray(20 + jsonLength + 8);
  const [node] = gltf.nodes;
  if (gltf.nodes.length !== 1 || node.mesh === undefined || gltf.meshes[node.mesh].primitives.length !== 1) {
    throw new Error(`kit model: ${shape} is not one mesh on one node`);
  }
  if (node.translation !== undefined || node.rotation !== undefined || node.scale !== undefined || node.matrix !== undefined) {
    throw new Error(`kit model: ${shape}'s node moves its mesh, which the tools don't follow`);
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

/** A point of the unturned footprint, in studs from its lowest corner, in the model, whose origin is the footprint's middle. */
export function inModel(shape: ShapeId, x: number, z: number): { x: number; z: number } {
  const size = SHAPES[shape];
  return { x: (x - size.x / 2) * PITCH, z: (z - size.z / 2) * PITCH };
}

const raycaster = new THREE.Raycaster();

/** Where a vertical ray through `at` first meets the model, coming down from above it or up from below: its height, or null where it misses. */
export function firstHit(mesh: THREE.Mesh, at: { x: number; z: number }, from: "above" | "below"): number | null {
  raycaster.set(new THREE.Vector3(at.x, from === "above" ? 1 : -1, at.z), new THREE.Vector3(0, from === "above" ? -1 : 1, 0));
  const [hit] = raycaster.intersectObject(mesh);
  return (hit as THREE.Intersection | undefined)?.point.y ?? null;
}
