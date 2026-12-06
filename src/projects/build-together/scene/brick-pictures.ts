import * as THREE from "three/webgpu";
import { forceWebGL } from "@/shared/lib/three/backend";
import { STUD } from "../building/grid";
import { MATERIALS, type Material } from "../building/material";
import { paletteColor } from "../building/palette";
import type { ShapeId } from "../building/shapes";
import { loadBrickKit, type BrickKit } from "./brick-kit";
import { skyFill, sunlight } from "./stage";

/** A shape's picture, and its size in studs, so every picture can be shown at one stud size. */
export interface BrickPicture {
  url: string;
  width: number;
  height: number;
}

/**
 * The view every picture is drawn from: a three-quarter view from above, mostly from the front, a little from the
 * right. A slope falls toward the front and a corner's empty column is front left, so both face it; the sun (front
 * left) lights the top and front and leaves the right side in the sky's fill, so a brick's three faces differ and
 * its height reads against its footprint.
 */
const FROM = new THREE.Vector3(-0.6, 0.75, 1).normalize();
/** Pixels per stud the pictures are drawn at: twice the largest the picker shows a stud. */
const PIXELS_PER_STUD = 44;
const PIXELS_PER_UNIT = PIXELS_PER_STUD / STUD;
/** The drawing canvas, big enough for the largest shape; each picture is cut from its top-left corner. */
const CANVAS_WIDTH = 512;
const CANVAS_HEIGHT = 384;
/** Room round each shape for its antialiased edge, in world units. */
const MARGIN = 2 / PIXELS_PER_UNIT;

/**
 * Pictures of the kit's shapes, drawn from the kit's own models, lit as the world lights them, each in a palette
 * colour and a material on a transparent background, all at one scale so a 1×1 is small and a 2×8 long. A colour's pictures are
 * drawn the first time they are asked for and kept: drawing each in its colour, rather than tinting a white one,
 * keeps the shading the game's tone mapping gives that colour, which compresses a white's lit faces far more than
 * a dark colour's. Each is copied off the canvas in the same task it was drawn in, while the canvas still holds it.
 */
export class BrickPictures {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(0, 1, 1, 0, 0.1, 50);
  private readonly solid: THREE.MeshStandardMaterial;
  private readonly seeThrough: THREE.MeshStandardNodeMaterial;
  private readonly glowing: THREE.MeshBasicNodeMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly copy = document.createElement("canvas");
  private readonly context: CanvasRenderingContext2D;
  private readonly drawn = new Map<string, BrickPicture>();

  private constructor(
    private readonly renderer: THREE.WebGPURenderer,
    private readonly kit: BrickKit,
  ) {
    const context = this.copy.getContext("2d");
    if (context === null) throw new Error("build together: no 2D canvas for the brick pictures");
    this.context = context;
    this.solid = kit.material.clone();
    this.seeThrough = kit.seeThrough.clone();
    this.glowing = kit.glowing.clone();
    this.mesh = new THREE.Mesh(kit.geometry("brick-1x1"), this.solid);
    this.scene.add(skyFill(), sunlight(), this.mesh);
    this.camera.position.copy(FROM).multiplyScalar(20);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
  }

  static async create(): Promise<BrickPictures> {
    const renderer = new THREE.WebGPURenderer({ antialias: true, alpha: true, forceWebGL: await forceWebGL() });
    let kit: BrickKit | null = null;
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(CANVAS_WIDTH, CANVAS_HEIGHT);
      renderer.toneMapping = THREE.NeutralToneMapping;
      await renderer.init();
      kit = await loadBrickKit();
      const pictures = new BrickPictures(renderer, kit);
      await renderer.compileAsync(pictures.scene, pictures.camera);
      for (const material of [pictures.seeThrough, pictures.glowing]) {
        pictures.mesh.material = material;
        await renderer.compileAsync(pictures.scene, pictures.camera);
      }
      return pictures;
    } catch (error) {
      kit?.dispose();
      renderer.dispose();
      throw error;
    }
  }

  /** The shape's picture in the palette colour `color` and in `material`, a see-through brick showing what it is drawn on through it. */
  picture(shape: ShapeId, color: number, material: Material): BrickPicture {
    const key = `${color}:${material}:${shape}`;
    const kept = this.drawn.get(key);
    if (kept !== undefined) return kept;
    const picture = this.draw(shape, color, material);
    this.drawn.set(key, picture);
    return picture;
  }

  private draw(shape: ShapeId, color: number, material: Material): BrickPicture {
    const geometry = this.kit.geometry(shape);
    this.mesh.geometry = geometry;
    const drawnIn = { [MATERIALS.solid]: this.solid, [MATERIALS.seeThrough]: this.seeThrough, [MATERIALS.glowing]: this.glowing }[material];
    drawnIn.color.set(paletteColor(color).hex);
    if (drawnIn === this.glowing) drawnIn.color.multiply(this.kit.glowing.color);
    this.mesh.material = drawnIn;

    // The shape's box as the camera sees it, framed in the canvas's top-left corner at the fixed scale.
    const box = geometry.boundingBox;
    if (box === null) throw new Error(`build together: ${shape} has no bounding box`);
    const seen = new THREE.Box3();
    const corner = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      seen.expandByPoint(corner.applyMatrix4(this.camera.matrixWorldInverse));
    }
    seen.expandByScalar(MARGIN);
    const width = Math.ceil((seen.max.x - seen.min.x) * PIXELS_PER_UNIT);
    const height = Math.ceil((seen.max.y - seen.min.y) * PIXELS_PER_UNIT);
    if (width > CANVAS_WIDTH || height > CANVAS_HEIGHT) throw new Error(`build together: ${shape}'s picture (${width}×${height}) is bigger than its canvas`);
    Object.assign(this.camera, {
      left: seen.min.x,
      right: seen.min.x + CANVAS_WIDTH / PIXELS_PER_UNIT,
      top: seen.max.y,
      bottom: seen.max.y - CANVAS_HEIGHT / PIXELS_PER_UNIT,
    });
    this.camera.updateProjectionMatrix();

    this.renderer.render(this.scene, this.camera);
    this.copy.width = width;
    this.copy.height = height;
    this.context.clearRect(0, 0, width, height);
    this.context.drawImage(this.renderer.domElement, 0, 0, width, height, 0, 0, width, height);
    return { url: this.copy.toDataURL("image/png"), width: width / PIXELS_PER_STUD, height: height / PIXELS_PER_STUD };
  }

  dispose(): void {
    this.solid.dispose();
    this.seeThrough.dispose();
    this.glowing.dispose();
    this.kit.dispose();
    this.renderer.dispose();
  }
}
