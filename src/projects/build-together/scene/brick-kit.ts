import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MODEL_SCALE } from "../grid";
import { SHAPES, type ShapeId } from "../shapes";

/** The kit's four edge styles. The owner chooses one from the side-by-side view (`?styles`). */
export const BRICK_STYLES = ["bevel", "none", "round", "square"] as const;
export type BrickStyle = (typeof BRICK_STYLES)[number];

const SHAPE_IDS = Object.keys(SHAPES) as ShapeId[];

/** The kit's files as Kenney ships them: every shape in every style, sharing one colour map beside them. */
function modelUrl(style: BrickStyle, shape: ShapeId): string {
  return `/build-together/bricks/${style}-hq-${shape}.glb`;
}

/**
 * One edge style's shapes, ready to draw: each shape's geometry in world units, and one material they all share.
 *
 * Every model's faces sample one column of the kit's colour map, a white that greys a little towards the bottom of
 * each side, so the kit's own shading stays and a brick takes its colour from what multiplies it: the colour of its
 * instance. One material therefore draws every shape in every colour.
 */
export interface BrickKit {
  style: BrickStyle;
  material: THREE.MeshStandardMaterial;
  geometry(shape: ShapeId): THREE.BufferGeometry;
  dispose(): void;
}

function onlyMesh(root: THREE.Object3D, url: string): THREE.Mesh {
  const meshes: THREE.Mesh[] = [];
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) meshes.push(child);
  });
  const [mesh] = meshes;
  if (meshes.length !== 1 || !(mesh.material instanceof THREE.MeshStandardMaterial)) {
    throw new Error(`build together: ${url} is not one mesh with one standard material`);
  }
  return mesh;
}

export async function loadBrickKit(style: BrickStyle): Promise<BrickKit> {
  const loader = new GLTFLoader();
  const loaded = await Promise.all(
    SHAPE_IDS.map(async (shape) => {
      const url = modelUrl(style, shape);
      return { shape, url, mesh: onlyMesh((await loader.loadAsync(url)).scene, url) };
    }),
  );

  // Each file loads its own copy of the colour map; the first is kept for every shape and the rest let go.
  const maps = loaded.map(({ mesh }) => (mesh.material as THREE.MeshStandardMaterial).map);
  const [map] = maps;
  if (map === null) throw new Error(`build together: the ${style} bricks have no colour map`);
  for (const other of maps.slice(1)) other?.dispose();
  // The models sample a smooth gradient in one column of the map, so it is filtered smoothly and without mipmaps,
  // which would blend the neighbouring swatches into a brick seen small.
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  // The models are closed, so only their outsides are drawn; the files mark them double-sided.
  const material = new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0, side: THREE.FrontSide });

  const geometries = new Map<ShapeId, THREE.BufferGeometry>();
  for (const { shape, mesh } of loaded) {
    mesh.updateWorldMatrix(true, false);
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    geometry.scale(MODEL_SCALE, MODEL_SCALE, MODEL_SCALE);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometries.set(shape, geometry);
    mesh.geometry.dispose();
  }

  return {
    style,
    material,
    geometry(shape) {
      const geometry = geometries.get(shape);
      if (geometry === undefined) throw new Error(`build together: no ${shape} in the ${style} bricks`);
      return geometry;
    },
    dispose() {
      for (const geometry of geometries.values()) geometry.dispose();
      material.dispose();
      map.dispose();
    },
  };
}
