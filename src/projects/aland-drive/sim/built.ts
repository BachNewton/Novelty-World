import RAPIER from "@dimforge/rapier3d-compat";
import type { Vector3 } from "./car-state";
import { STANDING_GROUPS, WORLD_GROUPS } from "./groups";
import type { PhysicsCentre } from "./physics-centre";
import type { Surface } from "./surfaces";

/*
 * What's built on the land at run time, a home's floors, walls and drive, as the car meets it: the same boxes and
 * triangles that are drawn (`homes/plot.ts`), so a wheel stands on the surface the eye sees and never on the land
 * buried under it. The land's own blocks (`ground.ts`) are untouched: where the two lie over each other a ray finds
 * whichever is on top, as the depth test draws it.
 */

/** A box as it stands in the world: its middle, half its size along its own axes and its turn about the vertical. */
export interface BuiltBox {
  centre: Vector3;
  half: Vector3;
  yaw: number;
  surface: Surface;
  /** A standing car's, or the skin before a wall: it stops a car's body, and no wheel finds it. */
  bodyOnly?: boolean;
}

/** Triangles in their own metres from `at`, turned by `yaw`. */
export interface BuiltMesh {
  at: Vector3;
  yaw: number;
  positions: Float32Array;
  indices: Uint32Array;
  surface: Surface;
}

export interface Built {
  boxes: readonly BuiltBox[];
  meshes: readonly BuiltMesh[];
}

const turnedBy = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

export class BuiltGround {
  private readonly standing = new Map<string, RAPIER.Collider[]>();
  /** By collider handle. */
  private readonly surfaces = new Map<number, Surface>();

  constructor(
    private readonly rapier: RAPIER.World,
    private readonly centre: PhysicsCentre,
  ) {}

  /** Stands what's built under a name, in place of what stood under it before; null takes it away. A ray finds it from the world's next step. */
  set(name: string, built: Built | null): void {
    for (const collider of this.standing.get(name) ?? []) {
      this.surfaces.delete(collider.handle);
      this.rapier.removeCollider(collider, false);
    }
    this.standing.delete(name);
    if (built === null) return;
    const colliders: RAPIER.Collider[] = [];
    const add = (shape: RAPIER.ColliderDesc, at: Vector3, yaw: number, surface: Surface, groups: number = WORLD_GROUPS) => {
      const { x, y, z } = this.centre.toPhysics(at);
      const collider = this.rapier.createCollider(shape.setTranslation(x, y, z).setRotation(turnedBy(yaw)).setFriction(0.3).setCollisionGroups(groups));
      this.surfaces.set(collider.handle, surface);
      colliders.push(collider);
    };
    for (const { centre, half, yaw, surface, bodyOnly } of built.boxes) add(RAPIER.ColliderDesc.cuboid(...half), centre, yaw, surface, bodyOnly ? STANDING_GROUPS : WORLD_GROUPS);
    for (const { at, yaw, positions, indices, surface } of built.meshes) {
      if (indices.length > 0) add(RAPIER.ColliderDesc.trimesh(positions, indices), at, yaw, surface);
    }
    this.standing.set(name, colliders);
  }

  /** What a wheel stands on where its ray hit something built, or null where it hit the land. */
  surfaceOf(collider: RAPIER.Collider): Surface | null {
    return this.surfaces.get(collider.handle) ?? null;
  }
}
