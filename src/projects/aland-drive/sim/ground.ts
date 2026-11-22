import RAPIER from "@dimforge/rapier3d-compat";
import { patchIndices } from "../render/tile";
import type { BuiltGround } from "./built";
import { WORLD_GROUPS } from "./groups";
import type { PhysicsCentre } from "./physics-centre";
import { SURFACES, type Condition } from "./surfaces";
import { BLOCK_M, WALL_FLOATS, type Ground, type World } from "./world";

/*
 * What the car can touch: the drawn triangles themselves, ground and road, in
 * square blocks on one lattice for the whole world, with only the blocks round
 * the simulated cars loaded into Rapier. A block doesn't care which tile its heights or
 * roads come from, so a tile's edge is nothing to the car. The block is a
 * triangle mesh rather than Rapier's heightfield because a mesh is the same
 * triangles as the render by construction, diagonal included.
 *
 * Each block knows what each of its triangles is, so a wheel's ray tells it
 * the surface under that wheel: a road triangle is its road's, the ground the
 * world's. The condition is every surface's at once, as weather would set it,
 * except on sea ice that bears a car, which is ice whatever the weather. There the
 * ground is the frozen water's surface, so the car drives on it rather than sinking.
 *
 * A block's triangles are laid from its own north-west corner, and its collider
 * is put at that corner as Rapier has it (`physics-centre.ts`), so its corners
 * are as precise anywhere in the world as at its origin, and moving the physics
 * centre moves a block rather than building it again.
 */

const BLOCK_CELLS = 30;
const REACH_BLOCKS = 1;
/** Buildings to the car are only walls, from under the ground to above any car. */
const WALL_BELOW_M = 1;
const WALL_TALL_M = 6;

const blockKey = (row: number, column: number) => row * 65536 + column;

/** A loaded block's triangles in the order its mesh has them: the ground's, then each road triangle's surface, then the cut ground's and the walls', which are the ground's. */
interface BlockSurfaces {
  triangles: number;
  groundTriangles: number;
  roads: Uint8Array;
}

export class GroundBlocks {
  private readonly loaded = new Map<number, { collider: RAPIER.Collider; stamp: number }>();
  /** By collider handle. */
  private readonly surfaces = new Map<number, BlockSurfaces>();
  /** What the weather has made of every surface. */
  condition: Condition = "dry";
  private readonly patch = patchIndices(BLOCK_CELLS);
  private readonly stepM: number;
  /** Colliders built since the start: what moving round the world has cost. */
  built = 0;

  constructor(
    private readonly rapier: RAPIER.World,
    private readonly world: World,
    private readonly centre: PhysicsCentre,
    private readonly builtGround?: BuiltGround,
  ) {
    this.stepM = BLOCK_M / BLOCK_CELLS;
  }

  private letGo(key: number): void {
    const block = this.loaded.get(key);
    if (!block) return;
    this.rapier.removeCollider(block.collider, false);
    this.surfaces.delete(block.collider.handle);
    this.loaded.delete(key);
  }

  /** What a block was built from: the tiles its corners and a road's or wall's reach beyond them lie in. Only their changing can change it. */
  private stampOf(row: number, column: number): number {
    let stamp = this.world.iceRevision * 65537 + this.world.placedRevision;
    for (const r of [row - 1, row + 2]) {
      for (const c of [column - 1, column + 2]) stamp = stamp * 31 + (this.world.tileAt(c * BLOCK_M, r * BLOCK_M)?.revision ?? 0);
    }
    return stamp;
  }

  /** What a wheel's ray landed on: the road triangle's surface in the weather's condition, or the ground's own where it hit the land. */
  groundUnder(hit: RAPIER.RayColliderIntersection, x: number, z: number): Ground {
    const built = this.builtGround?.surfaceOf(hit.collider);
    if (built) return { surface: built, condition: this.condition };
    const block = this.surfaces.get(hit.collider.handle);
    // Not a block: the world's edge, whose wall no wheel rolls on but one may brush.
    if (!block || hit.featureId === undefined) return this.world.groundUnder(x, z, this.condition);
    // Rapier numbers a triangle hit from beneath as its index plus the mesh's count, and a ribbon may be wound either way.
    const road = (hit.featureId % block.triangles) - block.groundTriangles;
    return road >= 0 && road < block.roads.length ? { surface: SURFACES[block.roads[road]], condition: this.condition } : this.world.groundUnder(x, z, this.condition);
  }

  /** How many blocks are loaded now. */
  get loadedBlocks(): number {
    return this.loaded.size;
  }

  /** Loads the blocks round some places, the cars, and lets go of the rest: cars close together share theirs. New detail under a block rebuilds it, so a car stands on the best ground known; detail landing anywhere else costs nothing. */
  around(places: readonly { x: number; z: number }[]): void {
    const wanted = new Set<number>();
    for (const { x, z } of places) {
      const column = Math.floor(x / BLOCK_M);
      const row = Math.floor(z / BLOCK_M);
      for (let r = row - REACH_BLOCKS; r <= row + REACH_BLOCKS; r++) {
        for (let c = column - REACH_BLOCKS; c <= column + REACH_BLOCKS; c++) {
          const key = blockKey(r, c);
          if (wanted.has(key) || !this.world.tileAt((c + 0.5) * BLOCK_M, (r + 0.5) * BLOCK_M)) continue;
          wanted.add(key);
          const stamp = this.stampOf(r, c);
          const block = this.loaded.get(key);
          if (block?.stamp === stamp) continue;
          this.letGo(key);
          this.loaded.set(key, { collider: this.build(r, c), stamp });
        }
      }
    }
    for (const key of this.loaded.keys()) {
      if (!wanted.has(key)) this.letGo(key);
    }
  }

  private build(row: number, column: number): RAPIER.Collider {
    const { world, stepM } = this;
    const across = BLOCK_CELLS + 1;
    const road: { positions: Float32Array; indices: Uint32Array; triangle: number }[] = [];
    const roadSurfaces: number[] = [];
    world.forRoadsInBlock(column, row, (ribbon, triangle, surface) => {
      road.push({ positions: ribbon.positions, indices: ribbon.indices, triangle });
      roadSurfaces.push(surface);
    });
    // Where the paving cuts the ground, the cut ground's triangles stand in for the grid's. They come after the roads,
    // with no surface of their own listed: past the roads is the ground's.
    world.forCutInBlock(column, row, (cut, triangle) => {
      road.push({ positions: cut.positions, indices: cut.indices, triangle });
    });
    const walls: { from: Float32Array; at: number }[] = [];
    world.forWallsInBlock(column, row, (from, at) => {
      walls.push({ from, at });
    });
    const vertices = new Float32Array((across * across + road.length * 3 + walls.length * 4) * 3);
    const indices = new Uint32Array(this.patch.length + road.length * 3 + walls.length * 6);
    const top = row * BLOCK_CELLS;
    const left = column * BLOCK_CELLS;
    const westM = column * BLOCK_M;
    const northM = row * BLOCK_M;
    for (let r = 0; r < across; r++) {
      for (let c = 0; c < across; c++) {
        const at = (r * across + c) * 3;
        vertices[at] = c * stepM;
        vertices[at + 1] = world.drivenNode(left + c, top + r);
        vertices[at + 2] = r * stepM;
      }
    }
    let next = 0;
    for (let cell = 0; cell < BLOCK_CELLS * BLOCK_CELLS; cell++) {
      if (world.isCut(left + (cell % BLOCK_CELLS), top + Math.floor(cell / BLOCK_CELLS))) continue;
      indices.set(this.patch.subarray(cell * 6, cell * 6 + 6), next);
      next += 6;
    }
    const groundTriangles = next / 3;
    let vertex = across * across;
    for (const { positions, indices: ribbonIndices, triangle } of road) {
      for (let corner = 0; corner < 3; corner++) {
        const from = ribbonIndices[triangle + corner] * 3;
        vertices.set([positions[from] - westM, positions[from + 1], positions[from + 2] - northM], vertex * 3);
        indices[next++] = vertex++;
      }
    }
    for (const { from, at } of walls) {
      const [x1, z1, x2, z2, stands1, stands2] = from.subarray(at, at + WALL_FLOATS);
      const foot1 = Number.isNaN(stands1) ? world.height(x1, z1) - WALL_BELOW_M : stands1;
      const foot2 = Number.isNaN(stands2) ? world.height(x2, z2) - WALL_BELOW_M : stands2;
      const [e1, s1, e2, s2] = [x1 - westM, z1 - northM, x2 - westM, z2 - northM];
      vertices.set([e1, foot1, s1, e2, foot2, s2, e2, foot2 + WALL_TALL_M, s2, e1, foot1 + WALL_TALL_M, s1], vertex * 3);
      indices.set([vertex, vertex + 1, vertex + 2, vertex, vertex + 2, vertex + 3], next);
      vertex += 4;
      next += 6;
    }
    this.built++;
    const { x, y, z } = this.centre.toPhysics([westM, 0, northM]);
    const collider = this.rapier.createCollider(
      RAPIER.ColliderDesc.trimesh(vertices, indices.subarray(0, next)).setTranslation(x, y, z).setFriction(0.3).setCollisionGroups(WORLD_GROUPS),
    );
    this.surfaces.set(collider.handle, { triangles: next / 3, groundTriangles, roads: Uint8Array.from(roadSurfaces) });
    return collider;
  }
}
