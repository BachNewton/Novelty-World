import * as THREE from "three/webgpu";
import { themeColor } from "@/shared/lib/three/theme-color";
import type { Character } from "../characters";
import { townTextureUrl, type TownTexture } from "../fantasy-town";
import { isNaturePiece, NATURE_LIFT, type KitPiece } from "../kit";
import "./tokens.css";

/** The Nature Kit's materials, by name, repainted in the town kit's palette; the rest keep the kit's own colours. */
const NATURE_PAINT: ReadonlyMap<string, string> = new Map([
  ["grass", "--color-adventure-grass"],
  ["leafsGreen", "--color-adventure-leaves"],
  ["leafsDark", "--color-adventure-leaves-dark"],
  ["dirt", "--color-adventure-dirt"],
  ["dirtDark", "--color-adventure-dirt-dark"],
]);

const fitted = new WeakSet<THREE.Object3D>();

/**
 * A correction to Kenney's art, made as the files load. Kenney's Graveyard Kit
 * 5.0 ships its two green pines with the faces under each tier of needles
 * pointing at an orange swatch of the kit's colour map, so they draw with an
 * orange band under every tier. The GLB and the OBJ in the download agree, and
 * three.js draws exactly what they say, yet Kenney's own previews show those
 * faces dark green, the green column's dark end the rest of each tier shades
 * into. We take the files to be a slip in the kit (most likely its colour map
 * was rearranged after the previews were drawn) and draw the pines as the
 * previews show them: those faces are pointed at the dark end of the needles'
 * own green. Our intent is to show Kenney's trees as Kenney drew them, not to
 * repaint the kit: the files stay as Kenney ships them, only these two pieces'
 * loaded UVs change, and only inside the orange swatch. If a later release of
 * the kit fixes its files, this goes.
 */
const MISPAINTED_PINES: ReadonlySet<KitPiece> = new Set(["graveyard/pine", "graveyard/pine-crooked"]);
/** The orange swatch the pines' undersides point at, in the kit's colour map's UV space (bottom row, eighth column)... */
const ORANGE_SWATCH = { u: [0.4375, 0.5], v: [0.75, 1] } as const;
/** ...and the dark end of the green column the rest of their needles take, where those faces are pointed instead. */
const DARK_NEEDLES = { u: 0.71875, v: 0.74 } as const;

/**
 * A piece's file, fitted to the world: the kits were made apart, so each
 * piece's height and colours are brought to one ground and one palette. Fits
 * a file's scene once, however often it is asked. The lift goes on the
 * scene's children: placing a piece sets the scene's own position.
 */
export function fitPiece(piece: KitPiece, scene: THREE.Object3D): THREE.Object3D {
  if (fitted.has(scene)) return scene;
  if (MISPAINTED_PINES.has(piece)) {
    fitted.add(scene);
    repaintPineUndersides(scene);
    return scene;
  }
  if (!isNaturePiece(piece)) return scene;
  fitted.add(scene);
  for (const child of scene.children) child.position.y += NATURE_LIFT;
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
      if (material instanceof THREE.MeshStandardMaterial) paintNature(material);
    }
  });
  return scene;
}

/** Point a green pine's undersides at its needles' dark green rather than the orange its file gives them (see `MISPAINTED_PINES`). */
function repaintPineUndersides(scene: THREE.Object3D): void {
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const uv = (child.geometry as THREE.BufferGeometry).getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      const [u, v] = [uv.getX(i), uv.getY(i)];
      const orange = u >= ORANGE_SWATCH.u[0] && u <= ORANGE_SWATCH.u[1] && v >= ORANGE_SWATCH.v[0] && v <= ORANGE_SWATCH.v[1];
      if (orange) uv.setXY(i, DARK_NEEDLES.u, DARK_NEEDLES.v);
    }
    uv.needsUpdate = true;
  });
}

const stood = new WeakSet<THREE.Object3D>();

/**
 * A character's file, fitted to the world: a family whose feet stand above its
 * files' origin is lowered onto them, so it stands on the ground as the others
 * do. Lowered on the scene's children, above the nodes its clips move. A
 * character with no legs to stand on floats as made. Fits a file's scene once,
 * however often it is asked.
 */
export function fitCharacter(character: Character, scene: THREE.Object3D): THREE.Object3D {
  if (stood.has(scene)) return scene;
  stood.add(scene);
  if (scene.getObjectByName("leg-left") === undefined) return scene;
  for (const child of scene.children) child.position.y -= character.family.feet;
  return scene;
}

/**
 * The Nature Kit's files mark every material wholly metallic, which with nothing
 * to reflect draws it near black, and write their colours as the screen shows
 * them where glTF means them linear, which washes them out. So each is made
 * matte, and its colour read as it was meant, or repainted in the town's palette.
 */
function paintNature(material: THREE.MeshStandardMaterial): void {
  material.metalness = 0;
  const token = NATURE_PAINT.get(material.name);
  if (token === undefined) material.color.convertSRGBToLinear();
  else material.color.copy(themeColor(token));
}

/**
 * The town kit's other colour maps, put on its pieces' materials: each map
 * loads once, and each material gets one copy for each map, shared by every
 * piece drawn in it, so pieces in another texture merge with each other as
 * pieces in the kit's own do. The copy keeps the kit's own map's sampling and
 * colour space, taking only the other map's image, since the maps are laid out
 * alike.
 */
export class TownTextures {
  private readonly loading = new Map<TownTexture, Promise<THREE.Texture>>();
  private readonly loaded = new Map<TownTexture, THREE.Texture>();
  private readonly painted = new WeakMap<THREE.Material, Map<TownTexture, THREE.Material>>();
  private readonly loader = new THREE.TextureLoader();

  /** Load the maps not loaded yet. */
  async load(textures: Iterable<TownTexture | undefined>): Promise<void> {
    await Promise.all(
      [...new Set(textures)].map(async (texture) => {
        if (texture === undefined || this.loaded.has(texture)) return;
        let loading = this.loading.get(texture);
        if (loading === undefined) {
          loading = this.loader.loadAsync(townTextureUrl(texture));
          this.loading.set(texture, loading);
        }
        this.loaded.set(texture, await loading);
      }),
    );
  }

  /** A material in a texture once its map has loaded, or as it is without one or with no map of its own to change, such as the kit's water. */
  paint(material: THREE.Material, texture: TownTexture | undefined): THREE.Material {
    if (texture === undefined || !(material instanceof THREE.MeshStandardMaterial) || material.map === null) return material;
    let byTexture = this.painted.get(material);
    if (byTexture === undefined) {
      byTexture = new Map();
      this.painted.set(material, byTexture);
    }
    let copy = byTexture.get(texture);
    if (copy === undefined) {
      const image = this.loaded.get(texture);
      if (image === undefined) throw new Error(`adventure: the town kit's ${texture} isn't loaded`);
      const map = material.map.clone();
      map.source = image.source;
      map.needsUpdate = true;
      const painted = material.clone();
      painted.name = `${material.name} ${texture}`;
      painted.map = map;
      copy = painted;
      byTexture.set(texture, copy);
    }
    return copy;
  }
}
