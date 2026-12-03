import * as THREE from "three/webgpu";
import { themeColor } from "@/shared/lib/three/theme-color";
import { brickPlacement } from "../grid";
import type { Brick } from "../types";
import type { BrickKit } from "./brick-kit";

/** How much of the glow's colour is added to the brick's, as a share of its own colour under the same light. */
const STRENGTH = 0.6;

export type GlowKind = "remove" | "take";

/**
 * A brick lit up: the brick a Design tool would act on, drawn again over itself and added to it, at its own depth
 * and only where its faces are seen, so it keeps its shape and its colour and simply glows. It is lit as the brick
 * is, so its faces keep their light and shade: red where a click would remove it, white where it would take its
 * shape and colour.
 */
export class BrickGlow {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly colors: Record<GlowKind, THREE.Color>;

  constructor(private readonly kit: BrickKit) {
    // The site's colours for taking away and for plain text.
    this.colors = { remove: themeColor("--color-brand-pink"), take: themeColor("--color-text-primary") };
    this.material = new THREE.MeshStandardMaterial({
      map: kit.material.map,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: STRENGTH,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
      // Pulled a hair toward the camera, so it never fights the brick's own faces for depth.
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      // Added to a brick the haze has already faded, the haze's own colour would glow too.
      fog: false,
    });
    this.mesh = new THREE.Mesh(kit.geometry("brick-1x1"), this.material);
    this.mesh.visible = false;
  }

  show(brick: Brick, kind: GlowKind): void {
    const { position, rotationY } = brickPlacement(brick);
    this.mesh.geometry = this.kit.geometry(brick.shape);
    this.mesh.position.set(position.x, position.y, position.z);
    this.mesh.rotation.set(0, rotationY, 0);
    this.material.color.copy(this.colors[kind]);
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
