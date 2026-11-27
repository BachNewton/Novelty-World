// A kit piece's meshes read straight from its GLB file, for tools that measure pieces without a browser: each mesh's
// positions and triangles placed in the piece's frame through its nodes' transforms, and lifted as `scene/kit-fit.ts`
// fits the piece to the world, so what a tool measures is what the world stands. Nothing is drawn.

/* eslint-disable security/detect-non-literal-fs-filename -- a tool reading the kits' own folders */
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { isNaturePiece, NATURE_LIFT, type KitPiece } from "../kit";

const FOLDERS = { town: "public/adventure/fantasy-town", nature: "public/adventure/nature-kit" } as const;

interface Gltf {
  scenes: { nodes: number[] }[];
  scene?: number;
  nodes: { mesh?: number; children?: number[]; translation?: [number, number, number]; rotation?: [number, number, number, number]; scale?: [number, number, number] }[];
  meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[];
  accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}

/** A piece's meshes as fitted to the world, each placed in the piece's frame by its `matrixWorld`. */
export function kitMeshes(piece: KitPiece): THREE.Mesh[] {
  const file = readFileSync(`${isNaturePiece(piece) ? FOLDERS.nature : FOLDERS.town}/${piece}.glb`);
  const jsonLength = file.readUInt32LE(12);
  const gltf = JSON.parse(file.subarray(20, 20 + jsonLength).toString("utf8")) as Gltf;
  const bin = file.subarray(20 + jsonLength + 8);
  const meshes: THREE.Mesh[] = [];
  const lift = new THREE.Matrix4().makeTranslation(0, isNaturePiece(piece) ? NATURE_LIFT : 0, 0);
  const visit = (index: number, parent: THREE.Matrix4): void => {
    const node = gltf.nodes[index];
    const own = new THREE.Matrix4().compose(
      new THREE.Vector3(...(node.translation ?? [0, 0, 0])),
      new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
      new THREE.Vector3(...(node.scale ?? [1, 1, 1])),
    );
    const world = parent.clone().multiply(own);
    if (node.mesh !== undefined) for (const primitive of gltf.meshes[node.mesh].primitives) meshes.push(meshOf(gltf, bin, primitive, world));
    for (const child of node.children ?? []) visit(child, world);
  };
  for (const root of gltf.scenes[gltf.scene ?? 0].nodes) visit(root, lift);
  return meshes;
}

function meshOf(gltf: Gltf, bin: Buffer, primitive: Gltf["meshes"][number]["primitives"][number], world: THREE.Matrix4): THREE.Mesh {
  const accessor = gltf.accessors[primitive.attributes.POSITION];
  const view = gltf.bufferViews[accessor.bufferView];
  const stride = (view.byteStride ?? 12) / 4;
  const floats = new Float32Array(bin.buffer, bin.byteOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0), (accessor.count - 1) * stride + 3);
  const positions = new Float32Array(accessor.count * 3);
  for (let i = 0; i < accessor.count; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = floats[i * stride + k];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const ia = gltf.accessors[primitive.indices];
  const iv = gltf.bufferViews[ia.bufferView];
  const start = bin.byteOffset + (iv.byteOffset ?? 0) + (ia.byteOffset ?? 0);
  const bytes = ia.componentType === 5121 ? 1 : ia.componentType === 5123 ? 2 : 4;
  const raw = bin.buffer.slice(start, start + ia.count * bytes);
  const index = bytes === 1 ? new Uint8Array(raw) : bytes === 2 ? new Uint16Array(raw) : new Uint32Array(raw);
  geometry.setIndex(Array.from(index));
  const mesh = new THREE.Mesh(geometry);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(world);
  mesh.updateMatrixWorld(true);
  return mesh;
}
