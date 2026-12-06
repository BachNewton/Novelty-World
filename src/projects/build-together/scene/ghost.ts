import * as THREE from "three/webgpu";
import { brickPlacement } from "../building/grid";
import { MATERIALS } from "../building/material";
import { paletteColor } from "../building/palette";
import type { Brick } from "../building/types";
import type { BrickKit } from "./brick-kit";

/** How strongly a ghost is drawn, as a share of the brick it shows: a solid brick at half, a see-through one at half its own. */
export const GHOST_OPACITY = 0.5;

/**
 * A ghost brick: where a player is about to place one, in its shape, turn, colour and material, drawn as that brick
 * at half its strength. It draws no shadow and hides nothing, and each ghost has its own materials, so several
 * players' ghosts take their own colours.
 */
export class GhostBrick {
  readonly mesh: THREE.Mesh;
  private readonly solid: THREE.MeshStandardMaterial;
  private readonly seeThrough: THREE.MeshStandardNodeMaterial;
  private readonly glowing: THREE.MeshBasicNodeMaterial;

  constructor(private readonly kit: BrickKit) {
    this.solid = kit.material.clone();
    this.solid.transparent = true;
    this.solid.opacity = GHOST_OPACITY;
    this.solid.depthWrite = false;
    this.seeThrough = kit.seeThrough.clone();
    this.seeThrough.opacity = kit.seeThrough.opacity * GHOST_OPACITY;
    this.glowing = kit.glowing.clone();
    this.glowing.transparent = true;
    this.glowing.opacity = GHOST_OPACITY;
    this.glowing.depthWrite = false;
    this.mesh = new THREE.Mesh(kit.geometry("brick-1x1"), this.solid);
    this.mesh.visible = false;
  }

  show(brick: Omit<Brick, "id">): void {
    const { position, rotationY } = brickPlacement(brick);
    this.mesh.geometry = this.kit.geometry(brick.shape);
    this.mesh.position.set(position.x, position.y, position.z);
    this.mesh.rotation.set(0, rotationY, 0);
    const material = { [MATERIALS.solid]: this.solid, [MATERIALS.seeThrough]: this.seeThrough, [MATERIALS.glowing]: this.glowing }[brick.material];
    material.color.set(paletteColor(brick.color).hex);
    // A glowing brick is drawn brighter than its colour.
    if (material === this.glowing) material.color.multiply(this.kit.glowing.color);
    this.mesh.material = material;
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.solid.dispose();
    this.seeThrough.dispose();
    this.glowing.dispose();
  }
}
