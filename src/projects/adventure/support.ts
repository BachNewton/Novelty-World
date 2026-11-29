import * as THREE from "three";
import { walkingSurfaceOf } from "@/shared/lib/physics/sockets";
import { lipOf, type Grid, type Meshes } from "@/shared/lib/physics/stand-ins";
import { cliffPieces, type Terrain } from "./cliffs";
import { COLUMN, placementMatrix, shapesOf, WALKER } from "./colliders";
import { kitOf, type KitPiece } from "./kit";
import { SUPPORTS } from "./socket-catalogue";
import { cellOfSocket, familyOf, isBridge, MEET, waySocketsOf } from "./sockets";
import type { Placement } from "./town";

/**
 * The second rule a join keeps, after its sockets meet: **everything is held
 * up.** A piece at a height stands on something, all the way down to the
 * ground. A tile of the ground is terrain: it is never placed at a height but
 * lies on its cell raised to it, with the cliffs `cliffs.ts` derives round a
 * rise standing in the low cells beside it. Any other piece stands on a stack
 * of supports in each cell it fills, each a piece measured to hold up what is
 * laid on it (`SUPPORTS`, `supportOf`), the fewest that reach its height,
 * sunk into the ground where they stand taller than it needs: the ground
 * holds a sunk support, as it holds a piece sunk into it. A bridge stands on
 * nothing: it is held up by the pieces it joins (`isBridge`), a chain of them
 * from one end that is.
 *
 * What holds a piece up may not cut through another: a cliff derived under a
 * raised tile, standing in a cell another piece of the join fills, either lies
 * wholly inside that piece (a block, a flight of the kit's own steps, which
 * stands in a face's place as the ground's steps face does), so the piece
 * stands for the face and it is left out, or touches nothing of it above a
 * lip (a road or a tile the face stands on); anything between is the support
 * cutting through the piece, and the join is no join.
 */

/** How much of a cliff a piece must hold inside it to stand in the cliff's place: all of it, but for the columns its edges mark past the piece. */
const WHOLLY = 0.9;

/** A piece's columns in its own frame (`walkedColumnsOf`), from its file in a tool or its loaded meshes in the page. */
export type SolidOf = (piece: KitPiece) => Grid;

/**
 * A piece's columns as what holds it up is judged against: drawn, and where a
 * body walks on it, as high as that walking surface (a flight's slope over its
 * treads), since a cliff that stands no higher than where a body walks doesn't
 * cut the walk.
 */
export function walkedColumnsOf(piece: KitPiece, meshes: Meshes): Grid {
  const { grid, surface } = walkingSurfaceOf(meshes, shapesOf(piece, meshes), WALKER, COLUMN);
  return { ...grid, top: grid.top.map((t, at) => (Number.isNaN(surface[at]) ? t : Number.isNaN(t) ? surface[at] : Math.max(t, surface[at]))) };
}

export interface Held {
  /** What holds the pieces up: the supports stacked under them and the cliffs standing round raised tiles. */
  built: Placement[];
  /** Why the pieces can't all be held up, or null where they are. */
  failure: string | null;
  /** What about holding them up is more than the plain case (nothing, one block of the piece's own kit, a raised tile whose cliffs touch nothing): a stack, a support from the other kit, a cliff a piece stands for. */
  unusual: string[];
}

/** The cells a placement fills, by their −x, −z corners. */
function cellsOf(p: Placement): (readonly [number, number])[] {
  const cells = waySocketsOf(p).map(cellOfSocket);
  return cells.length > 0 ? [...new Map(cells.map((c) => [c.join(","), c])).values()] : [[p.x, p.z]];
}

/**
 * The fewest supports, tallest first, that stack to a height, sunk into the
 * ground where they stand taller than it (the ground holds a sunk support), or
 * null where none do: of a count, the one sunk least.
 */
function stackTo(height: number, prefer: (piece: KitPiece) => boolean): { stack: KitPiece[]; sunk: number } | null {
  // One support of each height: of the piece's own kit where there is one, and the first of them, the plainest (`SUPPORTS`' order).
  const kinds: [number, KitPiece][] = [];
  for (const own of [true, false]) {
    for (const { piece, height } of SUPPORTS) if (prefer(piece) === own && !kinds.some(([h]) => h === height)) kinds.push([height, piece]);
  }
  kinds.sort((a, b) => b[0] - a[0]);
  let best: { stack: KitPiece[]; sunk: number } | null = null;
  const search = (left: number, from: number, stack: KitPiece[]): void => {
    if (left <= MEET) {
      const sunk = Math.max(0, -left);
      if (best === null || stack.length < best.stack.length || (stack.length === best.stack.length && sunk < best.sunk)) best = { stack: [...stack], sunk };
      return;
    }
    if (best !== null && stack.length + 1 > best.stack.length) return;
    for (let i = from; i < kinds.length; i++) search(left - kinds[i][0], i, [...stack, kinds[i][1]]);
  };
  search(height, 0, []);
  return best;
}

/** A placement's drawn top at a point of the world, NaN where it has nothing there. */
function topAt(p: Placement, solid: SolidOf, x: number, z: number): number {
  const local = new THREE.Vector3(x, 0, z).applyMatrix4(placementMatrix(p).invert());
  const grid = solid(p.piece);
  const i = Math.floor((local.x - grid.x0) / grid.step);
  const k = Math.floor((local.z - grid.z0) / grid.step);
  if (i < 0 || k < 0 || i >= grid.nx || k >= grid.nz) return NaN;
  return grid.top[k * grid.nx + i] + (p.y ?? 0);
}

/** Every point of the world a placement has a column at, with its foot and top there. */
function columnsOf(p: Placement, solid: SolidOf): [number, number, number, number][] {
  const grid = solid(p.piece);
  const matrix = placementMatrix(p);
  const columns: [number, number, number, number][] = [];
  const at = new THREE.Vector3();
  for (let k = 0; k < grid.nz; k++) {
    for (let i = 0; i < grid.nx; i++) {
      const top = grid.top[k * grid.nx + i];
      if (Number.isNaN(top)) continue;
      at.set(grid.x0 + (i + 0.5) * grid.step, 0, grid.z0 + (k + 0.5) * grid.step).applyMatrix4(matrix);
      columns.push([at.x, at.z, grid.bottom[k * grid.nx + i] + (p.y ?? 0), top + (p.y ?? 0)]);
    }
  }
  return columns;
}

/** How the pieces of a join are held up, standing on the ground at height 0. */
export function holdUp(pieces: readonly Placement[], solid: SolidOf): Held {
  const built: Placement[] = [];
  const unusual: string[] = [];
  // The terrain: each tile's cell raised to its height, every other cell the ground's level.
  const levels = new Map<string, number>();
  const water = new Set<string>();
  for (const p of pieces) {
    if (familyOf(p.piece) !== "ground") continue;
    const level = (p.y ?? 0) * 2;
    if (!Number.isInteger(level) || level < 0) return { built, failure: `${p.piece} lies off the ground's levels, at ${p.y ?? 0}`, unusual };
    const key = `${p.x},${p.z}`;
    if (levels.has(key) && levels.get(key) !== level) return { built, failure: `two heights of ground in ${key}`, unusual };
    levels.set(key, level);
    if (p.piece.startsWith("ground_river")) water.add(key);
  }
  // Every other piece on a stack of supports in each of its cells, the fewest that reach its height, of its own kit where they can be.
  const others = pieces.filter((p) => familyOf(p.piece) !== "ground");
  for (const p of others) {
    const y = p.y ?? 0;
    // A bridge is held up by what it joins, and asks for nothing under it.
    if (Math.abs(y) <= MEET || isBridge(p.piece)) continue;
    for (const [x, z] of cellsOf(p)) {
      const ground = (levels.get(`${x},${z}`) ?? 0) / 2;
      if (Math.abs(y - ground) <= MEET) continue;
      // Sunk into the ground, which holds it.
      if (y < ground) {
        unusual.push(`${p.piece} sunk ${round(ground - y)}`);
        continue;
      }
      const held = stackTo(y - ground, (s) => kitOf(s) === kitOf(p.piece));
      if (held === null) return { built, failure: `nothing holds ${p.piece} up ${y - ground}`, unusual };
      const { stack, sunk } = held;
      if (stack.length > 1 || stack.some((s) => kitOf(s) !== kitOf(p.piece))) unusual.push(`${p.piece} on ${stack.join(" on ")}`);
      if (sunk > MEET) unusual.push(`${p.piece} on ${stack.join(" on ")} sunk ${+sunk.toFixed(3)}`);
      let at = round(ground - sunk);
      for (const support of stack) {
        const { height, foot = 0 } = SUPPORTS.find((s) => s.piece === support) ?? { height: 0 };
        const y = round(at - foot);
        built.push({ piece: support, x, z, ...(y === 0 ? {} : { y }) });
        at = round(at + height);
      }
    }
  }
  // The cliffs round each raised tile, in the low cells beside it.
  const terrain: Terrain = {
    level: (x, z) => levels.get(`${x},${z}`) ?? 0,
    ground: () => true,
    water: (x, z) => water.has(`${x},${z}`),
    cliff: () => ({ rock: "stone", edge: "plain" }),
    face: () => undefined,
  };
  const low = new Set<string>();
  for (const key of levels.keys()) {
    const [x, z] = key.split(",").map(Number);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) low.add(`${x + dx},${z + dz}`);
  }
  // Every cliff is built, one that cuts through a piece too, so a join that fails is seen as far as it goes.
  let failure: string | null = null;
  const solids = [...others, ...built];
  const lip = lipOf(WALKER);
  for (const key of low) {
    const [x, z] = key.split(",").map(Number);
    for (const cliff of cliffPieces(terrain, x, z)) {
      const columns = columnsOf(cliff, solid);
      let replaced = false;
      for (const p of solids) {
        let touched = 0;
        let covered = 0;
        for (const [cx, cz, foot, top] of columns) {
          const own = topAt(p, solid, cx, cz);
          // Nothing there, or no more than a lip over the cliff's foot, which stands on it as on a tile.
          if (Number.isNaN(own) || own - foot <= lip) continue;
          touched++;
          if (own >= top - MEET) covered++;
        }
        if (touched === 0) continue;
        if (covered < touched) failure ??= `the ${cliff.piece} under the raised ground stands through ${p.piece}`;
        // Inside it wholly, but for the columns at its very edges: the piece stands for the cliff.
        else if (covered >= WHOLLY * columns.length) {
          replaced = true;
          unusual.push(`${p.piece} stands for ${cliff.piece}`);
        }
      }
      if (!replaced) built.push(cliff);
    }
  }
  return { built, failure, unusual };
}

const round = (v: number): number => Math.round(v * 1000) / 1000 + 0;
