import * as THREE from "three/webgpu";
import { themeColor } from "@/shared/lib/three/theme-color";
import { PLATE, STUD, brickPlacement } from "../building/grid";
import { MATERIALS, type Material } from "../building/material";
import { PALETTE } from "../building/palette";
import type { ShapeId } from "../building/shapes";
import type { Brick, Cell } from "../building/types";
import { boundsOf } from "../world/world";
import type { BrickKit } from "./brick-kit";
import { GHOST_OPACITY } from "./ghost";
import { GLOW_STRENGTH, glowMaterial } from "./glow";

/** The palette in the renderer's working colour space, made once. */
const COLORS = PALETTE.map((color) => new THREE.Color(color.hex));

/**
 * A piece of bricks drawn whole, as instances: one instanced mesh for each shape and material in it, so a piece of
 * hundreds of bricks is a few dozen draws. The instances are written once, as `show` lays the piece out, relative to
 * its box's corner; moving it after only moves the group, so a carried piece following the pointer rewrites nothing.
 */
class PieceMeshes {
  readonly object = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  /** The bricks drawn and the corner they were laid out from, so showing the same piece again rewrites nothing. */
  private shown: { bricks: readonly Brick[]; corner: Cell } | null = null;

  constructor(
    private readonly kit: BrickKit,
    private readonly materialOf: (material: Material) => THREE.Material,
    private readonly coloured: boolean,
  ) {
    this.object.visible = false;
  }

  /** Draws `bricks`, laid out once for these bricks, moved by `offset` in grid cells. */
  show(bricks: readonly Brick[], offset: Cell = { x: 0, y: 0, z: 0 }): void {
    if (this.shown?.bricks !== bricks) this.layOut(bricks);
    const corner = this.shown?.corner ?? offset;
    this.object.position.set((corner.x + offset.x) * STUD, (corner.y + offset.y) * PLATE, (corner.z + offset.z) * STUD);
    this.object.visible = true;
  }

  private layOut(bricks: readonly Brick[]): void {
    this.clear();
    const box = boundsOf(bricks);
    const corner = { x: box.x, y: box.y, z: box.z };
    const groups = new Map<string, { shape: ShapeId; material: Material; bricks: Brick[] }>();
    for (const brick of bricks) {
      const key = `${brick.shape},${brick.material}`;
      let group = groups.get(key);
      if (group === undefined) {
        group = { shape: brick.shape, material: brick.material, bricks: [] };
        groups.set(key, group);
      }
      group.bricks.push(brick);
    }
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const unit = new THREE.Vector3(1, 1, 1);
    const at = new THREE.Vector3();
    for (const group of groups.values()) {
      const mesh = new THREE.InstancedMesh(this.kit.geometry(group.shape), this.materialOf(group.material), group.bricks.length);
      if (this.coloured) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(group.bricks.length * 3), 3);
      group.bricks.forEach((brick, i) => {
        const { position, rotationY } = brickPlacement({ ...brick, x: brick.x - corner.x, y: brick.y - corner.y, z: brick.z - corner.z });
        matrix.compose(at.set(position.x, position.y, position.z), turn.setFromAxisAngle(up, rotationY), unit);
        mesh.setMatrixAt(i, matrix);
        if (this.coloured) mesh.setColorAt(i, COLORS[brick.color]);
      });
      // A ghost and a glow draw over the world, never into its shadows.
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.object.add(mesh);
      this.meshes.push(mesh);
    }
    this.shown = { bricks, corner };
  }

  hide(): void {
    this.object.visible = false;
  }

  private clear(): void {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.meshes = [];
    this.shown = null;
  }

  dispose(): void {
    this.clear();
    this.object.removeFromParent();
  }
}

/**
 * A carried piece's ghost: every brick of it where it would land, drawn as a ghost brick is, at half its strength in
 * its own colour and material (a glowing one as bright as it is drawn), drawing no shadow and hiding nothing.
 */
export class PieceGhost extends PieceMeshes {
  private readonly materials: THREE.Material[];

  constructor(kit: BrickKit) {
    const solid = kit.material.clone();
    solid.transparent = true;
    solid.opacity = GHOST_OPACITY;
    solid.depthWrite = false;
    const seeThrough = kit.seeThrough.clone();
    seeThrough.opacity = kit.seeThrough.opacity * GHOST_OPACITY;
    // The instance's colour multiplies the glowing material's own brightness, as a glowing brick is drawn.
    const glowing = kit.glowing.clone();
    glowing.transparent = true;
    glowing.opacity = GHOST_OPACITY;
    glowing.depthWrite = false;
    const of: Record<Material, THREE.Material> = { [MATERIALS.solid]: solid, [MATERIALS.seeThrough]: seeThrough, [MATERIALS.glowing]: glowing };
    super(kit, (material) => of[material], true);
    this.materials = [solid, seeThrough, glowing];
  }

  override dispose(): void {
    super.dispose();
    for (const material of this.materials) material.dispose();
  }
}

/**
 * The bricks of a piece lifted, lit up where they stand in the site's orange, the colour it marks what is the
 * player's own with, as the eraser lights the brick it would take away. Added over a brick of any material at its
 * own depth, it lights glass and lamps as it lights plastic.
 */
export class PieceGlow extends PieceMeshes {
  private readonly material: THREE.MeshStandardMaterial;

  constructor(kit: BrickKit) {
    const material = glowMaterial(kit, themeColor("--color-brand-orange"), GLOW_STRENGTH);
    super(kit, () => material, false);
    this.material = material;
  }

  override dispose(): void {
    super.dispose();
    this.material.dispose();
  }
}
