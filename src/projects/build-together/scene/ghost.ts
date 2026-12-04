import * as THREE from "three/webgpu";
import { brickPlacement } from "../grid";
import { paletteColor } from "../palette";
import type { Brick } from "../types";
import type { BrickKit } from "./brick-kit";

/** How much of the scene behind shows through a ghost. */
const GHOST_OPACITY = 0.5;

/**
 * A see-through brick: where a player is about to place one, in its shape, turn and colour. It draws no shadow and
 * hides nothing, and each ghost has its own material, so several players' ghosts take their own colours.
 */
export class GhostBrick {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshStandardMaterial;

  constructor(private readonly kit: BrickKit) {
    this.material = kit.material.clone();
    this.material.transparent = true;
    this.material.opacity = GHOST_OPACITY;
    this.material.depthWrite = false;
    this.mesh = new THREE.Mesh(kit.geometry("brick-1x1"), this.material);
    this.mesh.visible = false;
  }

  show(brick: Omit<Brick, "id">): void {
    const { position, rotationY } = brickPlacement(brick);
    this.mesh.geometry = this.kit.geometry(brick.shape);
    this.mesh.position.set(position.x, position.y, position.z);
    this.mesh.rotation.set(0, rotationY, 0);
    this.material.color.set(paletteColor(brick.color).hex);
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.material.dispose();
  }
}
