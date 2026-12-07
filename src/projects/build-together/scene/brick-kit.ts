import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { diffuseColor, vec4 } from "three/tsl";
import { MODEL_SCALE } from "../building/grid";
import { MATERIALS, type Material } from "../building/material";
import { takesNoTint } from "./cascades";
import { SHAPES, type ShapeId } from "../building/shapes";

const SHAPE_IDS = Object.keys(SHAPES) as ShapeId[];

/** How much of a see-through brick's own colour covers what lies behind it, and how glossy its plastic is. */
const SEE_THROUGH_OPACITY = 0.45;
const SEE_THROUGH_ROUGHNESS = 0.35;
/**
 * How bright a glowing brick is drawn, against its own colour unlit: a little past it, so it reads as giving light
 * beside a solid brick of its colour in full sun, and the tone mapping keeps its hue.
 */
const GLOW_BRIGHTNESS = 1.25;

/** The kit's files as Kenney ships them, in its round edge style, sharing one colour map beside them. */
function modelUrl(shape: ShapeId): string {
  return `/build-together/bricks/round-hq-${shape}.glb`;
}

/**
 * The kit's shapes, ready to draw: each shape's geometry in world units, and one material they all share.
 *
 * Every model's faces sample one column of the kit's colour map, a white that greys a little towards the bottom of
 * each side, so the kit's own shading stays and a brick takes its colour from what multiplies it: the colour of its
 * instance. One material therefore draws every shape in every colour, a second every shape see-through, and a third
 * every shape glowing.
 */
export interface BrickKit {
  /** The solid bricks' material, lit by the sun and the sky alone: what ghosts, glows and pictures are drawn from. */
  material: THREE.MeshStandardMaterial;
  /**
   * The see-through bricks' material: the same plastic tinted by the instance's colour, the scene behind showing
   * through, a little glossier. It hides nothing (it writes no depth), so whatever lies behind is drawn first
   * and shows; and in the sun's tint maps it casts its colour (`cascades.ts`).
   */
  seeThrough: THREE.MeshStandardNodeMaterial;
  /**
   * The glowing bricks' material: the instance's colour unlit and a little brighter, the kit's own shading kept, so
   * a glowing brick looks the same by day and by night and in shadow. It is opaque and casts the sun's shadow.
   */
  glowing: THREE.MeshBasicNodeMaterial;
  /**
   * The material a placed brick of `material` is drawn in: with the lamps' light added where `lamplit` and the kit was
   * loaded with it, and without a trace of it anywhere else, so lamp light costs nothing where no lamp is.
   */
  of(material: Material, lamplit?: boolean): THREE.Material;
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

/** A see-through material over the kit's colour map: it takes no tint from the sun's tint maps, and casts its colour into them. */
function seeThroughMaterial(map: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const seeThrough = new THREE.MeshStandardNodeMaterial({
    map,
    roughness: SEE_THROUGH_ROUGHNESS,
    metalness: 0,
    side: THREE.FrontSide,
    transparent: true,
    opacity: SEE_THROUGH_OPACITY,
    depthWrite: false,
  });
  // In the tint maps every face counts, the side toward the sun and the side away (`cascades.ts`), each casting
  // the instance's colour, which multiplies this.
  seeThrough.shadowSide = THREE.DoubleSide;
  seeThrough.castShadowNode = vec4(1);
  takesNoTint(seeThrough);
  return seeThrough;
}

/**
 * Loads the kit. `lamp`, when given, is the lamps' light where a placed brick's face is drawn (`lamp-light.ts`):
 * the placed solid and see-through bricks lit by lamps add their colour times it, as light adds.
 */
export async function loadBrickKit(lamp: THREE.Node<"vec3"> | null = null): Promise<BrickKit> {
  const loader = new GLTFLoader();
  const loaded = await Promise.all(
    SHAPE_IDS.map(async (shape) => {
      const url = modelUrl(shape);
      return { shape, url, mesh: onlyMesh((await loader.loadAsync(url)).scene, url) };
    }),
  );

  // Each file loads its own copy of the colour map; the first is kept for every shape and the rest let go.
  const maps = loaded.map(({ mesh }) => (mesh.material as THREE.MeshStandardMaterial).map);
  const [map] = maps;
  if (map === null) throw new Error("build together: the bricks have no colour map");
  for (const other of maps.slice(1)) other?.dispose();
  // The models sample a smooth gradient in one column of the map, so it is filtered smoothly and without mipmaps,
  // which would blend the neighbouring swatches into a brick seen small.
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  // The models are closed, so only their outsides are drawn; the files mark them double-sided.
  const material = new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0, side: THREE.FrontSide });
  const seeThrough = seeThroughMaterial(map);
  const glowing = new THREE.MeshBasicNodeMaterial({ map, side: THREE.FrontSide });
  glowing.color.setScalar(GLOW_BRIGHTNESS);
  const placed: Record<Material, THREE.Material> = { [MATERIALS.solid]: material, [MATERIALS.seeThrough]: seeThrough, [MATERIALS.glowing]: glowing };
  const lamplit = { ...placed };
  if (lamp !== null) {
    const solid = new THREE.MeshStandardNodeMaterial({ map, roughness: 1, metalness: 0, side: THREE.FrontSide });
    const clear = seeThroughMaterial(map);
    // Lamp light adds as the other lights do: the face's own colour times the light's.
    for (const lit of [solid, clear]) lit.emissiveNode = diffuseColor.rgb.mul(lamp);
    lamplit[MATERIALS.solid] = solid;
    lamplit[MATERIALS.seeThrough] = clear;
  }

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
    material,
    seeThrough,
    glowing,
    of: (kind, lit = false) => (lit ? lamplit : placed)[kind],
    geometry(shape) {
      const geometry = geometries.get(shape);
      if (geometry === undefined) throw new Error(`build together: no ${shape} in the brick kit`);
      return geometry;
    },
    dispose() {
      for (const geometry of geometries.values()) geometry.dispose();
      for (const used of new Set([material, seeThrough, glowing, ...Object.values(lamplit)])) used.dispose();
      map.dispose();
    },
  };
}
