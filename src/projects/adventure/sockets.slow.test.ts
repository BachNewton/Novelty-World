import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { lipOf } from "@/shared/lib/physics/stand-ins";
import { walkingSurfaceOf, waySockets, type WalkingSurface, type WaySocket } from "@/shared/lib/physics/sockets";
import type { Grid } from "@/shared/lib/physics/stand-ins";
import { COLUMN, placementMatrix, shapesOf, WALKER } from "./colliders";
import { holdUp, walkedColumnsOf } from "./support";
import { SUPPORTS } from "./socket-catalogue";
import type { KitPiece } from "./kit";
import { joinsOf, MEET, waySocketsOf } from "./sockets";
import type { Placement } from "./town";
import { kitMeshes } from "./tools/kit-meshes";

const surfaces = new Map<KitPiece, WalkingSurface>();

/** A piece's walking surface, measured once from its file. */
function surfaceOf(piece: KitPiece): WalkingSurface {
  let surface = surfaces.get(piece);
  if (surface === undefined) {
    const meshes = kitMeshes(piece);
    surface = walkingSurfaceOf(meshes, shapesOf(piece, meshes), WALKER, COLUMN);
    surfaces.set(piece, surface);
  }
  return surface;
}

/** The height of a placement's walking surface at a point of the world, NaN where it has none: the point taken back into the piece's frame. */
function heightAt(p: Placement, x: number, z: number): number {
  const local = new THREE.Vector3(x, 0, z).applyMatrix4(placementMatrix(p).invert());
  const { grid, surface } = surfaceOf(p.piece);
  const i = Math.floor((local.x - grid.x0) / grid.step);
  const k = Math.floor((local.z - grid.z0) / grid.step);
  if (i < 0 || k < 0 || i >= grid.nx || k >= grid.nz) return NaN;
  return surface[k * grid.nx + i] + (p.y ?? 0);
}

/** The walking surface of some placements together at a point: the highest of theirs. */
const together = (ps: readonly Placement[], x: number, z: number): number => Math.max(...ps.map((p) => heightAt(p, x, z)).filter((h) => !Number.isNaN(h)));

describe("sockets measured from the kits' geometry", () => {
  it("a flight's sockets are its foot on the ground and its top, as wide as its walk", () => {
    const meshes = kitMeshes("stairs-wood");
    const sockets = waySockets(meshes, shapesOf("stairs-wood", meshes), WALKER, COLUMN);
    const by = (dx: number): WaySocket | undefined => sockets.find((s) => s.out[0] === dx && s.out[1] === 0);
    expect(sockets).toHaveLength(2);
    expect(by(-1)?.stretches).toEqual([{ from: -0.25, to: 0.25, y: 0 }]);
    expect(by(1)?.stretches).toEqual([{ from: -0.25, to: 0.25, y: 1 }]);
  });

  // Every join the sockets allow, laid as the joins view lays it, is walked across: the walking surface of the two pieces together
  // rises across the side where they meet no more steeply than a body walks. A turn, a mirror or a height put wrong breaks it.
  it.each<KitPiece>(["stairs-wood", "ground_pathStraight", "road-edge", "cliff_steps_stone"])("every join of %s is walked across where it meets", (piece) => {
    const base: Placement = { piece, x: 0, z: 0 };
    const reach = 1.5 * COLUMN;
    const rise = Math.tan(WALKER.maxSlope) * 2 * reach + lipOf(WALKER);
    const misses: string[] = [];
    for (const socket of waySocketsOf(base)) {
      for (const { placement, joined } of joinsOf(socket)) {
        if (!("stretches" in joined)) continue;
        for (const s of socket.stretches) {
          for (const t of joined.stretches) {
            if (Math.abs(s.y - t.y) > MEET) continue;
            const along = (Math.max(s.from, t.from) + Math.min(s.to, t.to)) / 2;
            const [mx, mz] = [socket.cell[0] + socket.out[0] / 2, socket.cell[1] + socket.out[1] / 2];
            const [ax, az] = socket.out[0] === 0 ? [mx + along, mz] : [mx, mz + along];
            const inside = together([base, placement], ax - socket.out[0] * reach, az - socket.out[1] * reach);
            const beyond = together([base, placement], ax + socket.out[0] * reach, az + socket.out[1] * reach);
            if (!(Math.abs(inside - beyond) <= rise)) misses.push(`${JSON.stringify(placement)}: ${inside.toFixed(3)} to ${beyond.toFixed(3)}`);
          }
        }
      }
    }
    expect(misses).toEqual([]);
  });

  const grids = new Map<KitPiece, Grid>();
  const solid = (piece: KitPiece): Grid => {
    let grid = grids.get(piece);
    if (grid === undefined) {
      grid = walkedColumnsOf(piece, kitMeshes(piece));
      grids.set(piece, grid);
    }
    return grid;
  };

  it("a tile of the ground at a height is raised terrain, held up by the cliffs round it", () => {
    const held = holdUp([{ piece: "stairs-wood", x: 0, z: 0 }, { piece: "ground_riverRocks", x: 1, z: 0, y: 1 }], solid);
    expect(held.failure).toBeNull();
    // The cliffs stand in every low cell round the raised one, the stair's among them.
    const cells = new Set(held.built.filter((p) => p.piece.startsWith("cliff_")).map((p) => `${p.x},${p.z}`));
    expect([...cells].sort()).toEqual(["0,-1", "0,0", "0,1", "1,-1", "1,1", "2,-1", "2,0", "2,1"]);
  });

  it("a flight tops out onto raised grass: the cliff's lip under its top stays under where a body walks", () => {
    expect(holdUp([{ piece: "stairs-wood", x: 0, z: 0 }, { piece: "ground_grass", x: 1, z: 0, y: 1 }], solid).failure).toBeNull();
  });

  it("a cliff under raised ground that would cut up through the piece beside it refuses the join", () => {
    expect(holdUp([{ piece: "wall-block-half", x: 0, z: 0 }, { piece: "ground_grass", x: 1, z: 0, y: 1 }], solid).failure).toMatch(/through wall-block-half/);
  });

  it("a piece at a height no stack reaches exactly stands on supports sunk into the ground", () => {
    const { built, failure } = holdUp([{ piece: "road", x: 0, z: 0, y: 0.35 }], solid);
    expect(failure).toBeNull();
    expect(built).toHaveLength(1);
    const support = SUPPORTS.find((s) => s.piece === built[0].piece);
    expect(Math.abs((built[0].y ?? 0) + (support?.foot ?? 0) + (support?.height ?? NaN) - 0.35)).toBeLessThanOrEqual(MEET);
    expect((built[0].y ?? 0) + (support?.foot ?? 0)).toBeLessThan(0);
  });

  it("a piece at a height stands on supports that reach it, in its cell", () => {
    const { built, failure } = holdUp([{ piece: "road", x: 3, z: 2, y: 1.5 }], solid);
    expect(failure).toBeNull();
    expect(built.every((p) => p.x === 3 && p.z === 2)).toBe(true);
    expect(built.reduce((sum, p) => sum + (SUPPORTS.find((s) => s.piece === p.piece)?.height ?? NaN), 0)).toBeCloseTo(1.5);
  });
});
