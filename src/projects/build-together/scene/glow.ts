import * as THREE from "three/webgpu";
import { themeColor } from "@/shared/lib/three/theme-color";
import { brickPlacement } from "../building/grid";
import type { Brick } from "../building/types";
import type { BrickKit } from "./brick-kit";

/** How much of the glow's colour is added to the brick's, as a share of its own colour under the same light. */
export const GLOW_STRENGTH = 0.6;

/** The material a glow is drawn in: the kit's lit plastic in `color`, added over the brick at its own depth. */
export function glowMaterial(kit: BrickKit, color: THREE.Color, strength: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: kit.material.map,
    color,
    roughness: 1,
    metalness: 0,
    transparent: true,
    opacity: strength,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    // Pulled a hair toward the camera, so it never fights the brick's own faces for depth.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

/**
 * A brick lit up: the brick a Design tool would act on, or one a refused removal flashes (`BrickFlash`), drawn again
 * over itself and added to it, at its own depth
 * and only where its faces are seen, so it keeps its shape and its colour and simply glows. It is lit as the brick
 * is, so its faces keep their light and shade: in the site's danger colour, where a click would remove it.
 */
export class BrickGlow {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly color: THREE.Color;

  constructor(private readonly kit: BrickKit) {
    // The site's colour for taking away.
    this.color = themeColor("--color-brand-pink");
    this.material = glowMaterial(kit, this.color, GLOW_STRENGTH);
    this.mesh = new THREE.Mesh(kit.geometry("brick-1x1"), this.material);
    this.mesh.visible = false;
  }

  show(brick: Brick, strength = GLOW_STRENGTH): void {
    const { position, rotationY } = brickPlacement(brick);
    this.mesh.geometry = this.kit.geometry(brick.shape);
    this.mesh.position.set(position.x, position.y, position.z);
    this.mesh.rotation.set(0, rotationY, 0);
    this.material.color.copy(this.color);
    this.material.opacity = strength;
    this.mesh.visible = true;
  }

  /** How much of the glow's colour is added, while it shows. */
  setStrength(strength: number): void {
    this.material.opacity = strength;
  }

  hide(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.material.dispose();
  }
}

/** How long a flash lasts, in seconds, how many times it pulses, and how strongly its first pulse glows. */
const FLASH_SECONDS = 0.8;
const FLASH_PULSES = 2;
const FLASH_STRENGTH = 1;

/**
 * Bricks flashed red: those a removal would leave holding on to nothing, so the removal is refused and the player
 * sees what has to go first. They glow at full strength as the click lands and pulse once more, fainter, before
 * the glow fades out. Its age runs on the frame loop's time.
 */
export class BrickFlash {
  readonly object = new THREE.Group();
  private readonly glows: BrickGlow[] = [];
  private flashed: Brick[] = [];
  private age = FLASH_SECONDS;

  constructor(private readonly kit: BrickKit) {}

  show(bricks: readonly Brick[]): void {
    while (this.glows.length < bricks.length) {
      const glow = new BrickGlow(this.kit);
      this.glows.push(glow);
      this.object.add(glow.mesh);
    }
    this.glows.forEach((glow, i) => {
      if (i < bricks.length) glow.show(bricks[i], FLASH_STRENGTH);
      else glow.hide();
    });
    this.flashed = [...bricks];
    this.age = 0;
  }

  update(dt: number): void {
    if (this.flashed.length === 0) return;
    this.age += dt;
    if (this.age >= FLASH_SECONDS) {
      this.hide();
      return;
    }
    const t = this.age / FLASH_SECONDS;
    const strength = FLASH_STRENGTH * (1 - t) * Math.abs(Math.cos(Math.PI * FLASH_PULSES * t));
    for (const glow of this.glows) glow.setStrength(strength);
  }

  /** The ids of the bricks flashing now. */
  flashing(): string[] {
    return this.flashed.map((brick) => brick.id);
  }

  hide(): void {
    for (const glow of this.glows) glow.hide();
    this.flashed = [];
    this.age = FLASH_SECONDS;
  }

  dispose(): void {
    for (const glow of this.glows) glow.dispose();
    this.object.removeFromParent();
  }
}
