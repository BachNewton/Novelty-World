// Checks every piece's collision stand-ins against the piece as drawn, for every kit, by the rule they are fitted to:
// a stand-in is right only where the player touches it. For each piece it reports the furthest the stand-ins'
// top lies from the drawn surface where a player stands, how many columns the player walks through in the drawn
// piece the stand-ins block, whether a piece that is climbed (stairs, steps, ramps, bridges) can be, and how many
// shapes it takes, and lists the pieces that break the rule or take more shapes than a player could feel.
// Run it whenever a pack is added, or the fitting changes:
//
//   npx tsx src/projects/adventure/tools/stand-ins.ts [piece ...]

import { judge } from "@/shared/lib/physics/stand-ins";
import { colliderOf, COLUMN, fittingOf, shapesOf, WALKER } from "../colliders";
import { FANTASY_TOWN_PIECES } from "../fantasy-town";
import type { KitPiece } from "../kit";
import { NATURE_KIT_PIECES } from "../nature-kit";
import { kitMeshes } from "./kit-meshes";

/** More shapes than this for one piece is more than a player can feel: a staircase of boxes where a few would do. */
const MANY = 8;

const only = new Set(process.argv.slice(2));
const rows: { piece: KitPiece; surface: number; blocked: number; climbed: boolean | null; shapes: number; flags: string[] }[] = [];
for (const pieces of [FANTASY_TOWN_PIECES, NATURE_KIT_PIECES]) {
  for (const piece of pieces) {
    if (only.size > 0 && !only.has(piece)) continue;
    if (colliderOf(piece) === "none") continue;
    const meshes = kitMeshes(piece);
    const shapes = shapesOf(piece, meshes);
    const fitting = fittingOf(piece);
    let judged;
    try {
      judged = judge(meshes, shapes, WALKER, fitting, COLUMN);
    } catch (error) {
      console.log(piece, JSON.stringify(shapes.filter((s) => s.kind === "hull")).slice(0, 600));
      throw error;
    }
    const { surface, excess, blocked, climbed } = judged;
    const flags: string[] = [];
    // A closed doorway is meant to block its opening; every other piece keeps its gaps.
    if (blocked > 0 && colliderOf(piece) !== "closed") flags.push("gap blocked");
    if (excess > COLUMN) flags.push("surface off");
    if (climbed === false) flags.push("not climbable");
    if (shapes.length > MANY) flags.push("many shapes");
    rows.push({ piece, surface, blocked, climbed, shapes: shapes.length, flags });
  }
}

const total = rows.reduce((sum, row) => sum + row.shapes, 0);
console.log(`${rows.length} pieces, ${total} shapes; worst surface ${Math.max(...rows.map((r) => r.surface)).toFixed(3)}, most shapes ${Math.max(...rows.map((r) => r.shapes))}`);
const flagged = rows.filter((row) => row.flags.length > 0).sort((a, b) => b.flags.length - a.flags.length || b.surface - a.surface);
for (const row of only.size > 0 ? rows : flagged) {
  if (only.size > 0) console.log(JSON.stringify(shapesOf(row.piece, kitMeshes(row.piece)).map((s) => s.kind === "box" ? [s.min, s.max].map((v) => v.map((n) => +n.toFixed(2))) : s.kind === "hull" ? `hull y ${Math.min(...s.points.filter((_, j) => j % 3 === 1)).toFixed(2)}..${Math.max(...s.points.filter((_, j) => j % 3 === 1)).toFixed(2)} x ${Math.min(...s.points.filter((_, j) => j % 3 === 0)).toFixed(2)}..${Math.max(...s.points.filter((_, j) => j % 3 === 0)).toFixed(2)} z ${Math.min(...s.points.filter((_, j) => j % 3 === 2)).toFixed(2)}..${Math.max(...s.points.filter((_, j) => j % 3 === 2)).toFixed(2)}` : s)));
  console.log(`${row.piece.padEnd(34)} surface ${row.surface.toFixed(3)}  blocked ${String(row.blocked).padStart(3)}  climbed ${String(row.climbed).padEnd(5)}  shapes ${String(row.shapes).padStart(3)}  ${row.flags.join(", ")}`);
}
if (only.size === 0) console.log(`${flagged.length} flagged`);
