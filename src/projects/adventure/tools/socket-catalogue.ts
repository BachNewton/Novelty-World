// Measures the sockets of every piece of every kit that joins others (`familyOf` in `sockets.ts`), from its geometry
// as fitted to the world, and writes them into `socket-catalogue.ts`: a way's walking surface on each side of each
// cell it fills, read on its collision stand-ins by the rule they are fitted by, and a line's ends. Then it lists the
// suspect pieces for a look: a way with no socket, a climb that can't be got onto at its lowest, and a socket off the drawn surface by more than the piece's stand-ins may be. Rerun it whenever a pack is
// added, or the measuring or the fitting changes:
//
//   npx tsx src/projects/adventure/tools/socket-catalogue.ts [piece ...]
//
// Naming pieces prints their sockets and writes nothing.

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gridOf, lipOf } from "@/shared/lib/physics/stand-ins";
import { lineOutlineOf, lineSockets, supportOf, walkingSurfaceOf, waySockets, type LineSocket, type WaySocket } from "@/shared/lib/physics/sockets";
import { colliderOf, COLUMN, fittingOf, shapesOf, WALKER } from "../colliders";
import { EVERY_PIECE, type KitPiece } from "../kit";
import { FINE_RAISE_STEP } from "../editor/keys";
import { familyOf, MEET } from "../sockets";
import { kitMeshes } from "./kit-meshes";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../socket-catalogue.ts");

const named = process.argv.slice(2) as KitPiece[];
const ways: [KitPiece, WaySocket[]][] = [];
const lines: [KitPiece, LineSocket[]][] = [];

/**
 * The lines whose ends the rule misreads, set by hand from what it measures, each with its reason. The iron fences run
 * along their cell's −z side, their ends where the rail crosses the cell's edge: the end posts of the bordered fence's
 * column and gate stand a hair nearer the edge than the rail, and are read as reaching the corner; the damaged fence's
 * bent bars cross the edges wider than its rail runs. Each end is moved to where its rail crosses, keeping its height,
 * and seen along the line from there (`outlineAt`). The damaged fence's broken end, its bent bars splayed across it, is
 * the plain fence it was: it takes the outline of its whole end.
 */
type OutlineAt = (at: readonly [number, number], out: readonly [number, number]) => LineSocket["outline"];
const onRail = (sockets: LineSocket[], outlineAt: OutlineAt): LineSocket[] =>
  sockets.map((s) => {
    const x = Math.sign(s.at[0]) * 0.5;
    const [at, out]: [[number, number], [number, number]] = [[x, -0.325], [x > 0 ? 1 : -1, 0]];
    return { ...s, at, out, outline: outlineAt(at, out) };
  });
const wholeEnd = (sockets: LineSocket[], outlineAt: OutlineAt): LineSocket[] => {
  const ends = onRail(sockets, outlineAt);
  const whole = ends.reduce((a, b) => (b.outline.length < a.outline.length ? b : a));
  return ends.map((s) => ({ ...s, outline: whole.outline }));
};
const LINE_ENDS: Partial<Record<KitPiece, (measured: LineSocket[], outlineAt: OutlineAt) => LineSocket[]>> = {
  "graveyard/iron-fence-border-column": onRail,
  "graveyard/iron-fence-border-gate": onRail,
  "graveyard/iron-fence-damaged": wholeEnd,
};
const suspects: string[] = [];
const lip = lipOf(WALKER);

// The supports: every piece of every kit that holds up what is laid on it, how high, to the nearest step a placement is raised by, and
// where its foot is. A support a body walks across on top is a landing.
const supports: [KitPiece, number, number, number][] = [];
const landings = new Set<KitPiece>();
for (const piece of EVERY_PIECE) {
  // A climb's top is a slope, not a top to lay a piece on.
  if (colliderOf(piece) !== "solid" || fittingOf(piece).climbed) continue;
  const meshes = kitMeshes(piece);
  const shapes = shapesOf(piece, meshes);
  const held = supportOf(meshes, shapes, COLUMN, MEET);
  if (held === null) continue;
  supports.push([piece, Math.round(held.height / FINE_RAISE_STEP) * FINE_RAISE_STEP, shapes.length, Math.round(held.foot / FINE_RAISE_STEP) * FINE_RAISE_STEP]);
  if (waySockets(meshes, shapes, WALKER, COLUMN).length > 0) landings.add(piece);
}

// Climbs by their fitting, lines, flat ways and the ground by name, landings by the supports just measured.
const joining = EVERY_PIECE.filter((p) => familyOf(p, landings) !== null);

for (const piece of named.length > 0 ? named : joining) {
  const meshes = kitMeshes(piece);
  if (familyOf(piece, landings) === "line") {
    const sockets = LINE_ENDS[piece]?.(lineSockets(meshes, COLUMN), (at, out) => lineOutlineOf(meshes, at, out, COLUMN / 2)) ?? lineSockets(meshes, COLUMN);
    lines.push([piece, sockets]);
    if (sockets.length < 2) suspects.push(`${piece}: a line with ${sockets.length} end${sockets.length === 1 ? "" : "s"}`);
    continue;
  }
  const shapes = shapesOf(piece, meshes);
  const sockets = waySockets(meshes, shapes, WALKER, COLUMN);
  const cells = [...new Set(sockets.map((s) => s.cell.join(",")))].map((c) => c.split(",").map(Number));
  ways.push([piece, sockets]);
  if (sockets.length === 0) {
    suspects.push(`${piece}: a way with no socket`);
    continue;
  }
  const drawn = gridOf(meshes, COLUMN);
  const fitting = fittingOf(piece);
  if (familyOf(piece, landings) === "climb") {
    // Got onto at its lowest: somewhere a body stands on it in its own cells lower than every socket is a foot no way reaches.
    const { grid, surface, stand } = walkingSurfaceOf(meshes, shapes, WALKER, COLUMN);
    let lowest = Infinity;
    for (let k = 0; k < grid.nz; k++) {
      for (let i = 0; i < grid.nx; i++) {
        const [x, z] = [grid.x0 + (i + 0.5) * COLUMN, grid.z0 + (k + 0.5) * COLUMN];
        if (stand[k * grid.nx + i] === 1 && cells.some(([cx, cz]) => Math.abs(x - cx) < 0.5 && Math.abs(z - cz) < 0.5)) lowest = Math.min(lowest, surface[k * grid.nx + i]);
      }
    }
    const low = Math.min(...sockets.flatMap((s) => s.stretches.map((t) => t.y)));
    if (low - lowest > lip) suspects.push(`${piece}: a climb that can't be got onto: it is stood on at ${lowest.toFixed(3)}, its lowest socket at ${low}`);
  }
  // A socket floats off the walking surface where it lies further from the drawn surface at its side than the piece's stand-ins may.
  for (const s of sockets) {
    for (const t of s.stretches) {
      const middle = (t.from + t.to) / 2;
      const [x, z] = s.out[0] === 0 ? [s.cell[0] + middle, s.cell[1] + s.out[1] * (0.5 - COLUMN)] : [s.cell[0] + s.out[0] * (0.5 - COLUMN), s.cell[1] + middle];
      const i = Math.floor((x - drawn.x0) / COLUMN);
      const k = Math.floor((z - drawn.z0) / COLUMN);
      const top = i >= 0 && k >= 0 && i < drawn.nx && k < drawn.nz ? drawn.top[k * drawn.nx + i] : NaN;
      const allowed = fitting.climbed ? fitting.steps : fitting.tolerance;
      if (Number.isNaN(top) || Math.abs(top - t.y) > allowed) suspects.push(`${piece}: the socket out ${s.out.join(",")} of cell ${s.cell.join(",")} lies at ${t.y}, the drawn surface there at ${Number.isNaN(top) ? "nothing" : top.toFixed(3)}`);
    }
  }
}

if (named.length > 0) {
  for (const [piece, height] of supports) if (named.includes(piece)) console.log(piece, "holds up", height, landings.has(piece) ? "(a landing)" : "");
  for (const [piece, sockets] of ways) console.log(piece, JSON.stringify(sockets));
  for (const [piece, sockets] of lines) console.log(piece, JSON.stringify(sockets));
} else {
  const entry = ([piece, sockets]: [KitPiece, unknown[]]): string => `  ${JSON.stringify(piece)}: [\n${sockets.map((s) => `    ${JSON.stringify(s)},`).join("\n")}\n  ],`;
  writeFileSync(
    OUT,
    `import type { LineSocket, WaySocket } from "@/shared/lib/physics/sockets";
import type { KitPiece } from "./kit";

/**
 * Every joining piece's sockets, unturned, as measured from its geometry by
 * \`tools/socket-catalogue.ts\`: rerun it when a pack is added, or the measuring
 * or the fitting changes. A way's sockets, by the side of the cell it leaves.
 */
export const WAY_SOCKETS: Partial<Record<KitPiece, readonly WaySocket[]>> = {
${ways.map(entry).join("\n")}
};

/** A line's sockets, by its ends. */
export const LINE_SOCKETS: Partial<Record<KitPiece, readonly LineSocket[]>> = {
${lines.map(entry).join("\n")}
};

/**
 * The supports: every piece that holds up what is laid on it (\`supportOf\`), how high its top stands over its foot, and its foot in its
 * own frame where that isn't its origin, tallest first, the plainest (fewest stand-ins) first of a height.
 */
export const SUPPORTS: readonly { piece: KitPiece; height: number; foot?: number }[] = [
${supports
  .sort((a, b) => b[1] - a[1] || a[2] - b[2] || a[0].localeCompare(b[0]))
  .map(([piece, height, , foot]) => `  { piece: ${JSON.stringify(piece)}, height: ${+height.toFixed(2)}${foot === 0 ? "" : `, foot: ${+foot.toFixed(2)}`} },`)
  .join("\n")}
];

/** The landings: the supports a body walks across on top, which join ways as a landing. */
export const LANDINGS: readonly KitPiece[] = [
${[...landings].map((piece) => `  ${JSON.stringify(piece)},`).join("\n")}
];
`,
  );
  const count = (list: [KitPiece, unknown[]][]): number => list.reduce((n, [, s]) => n + s.length, 0);
  console.log(`${ways.length} ways with ${count(ways)} sockets, ${lines.length} lines with ${count(lines)} ends, ${supports.length} supports (${landings.size} landings): ${supports.map(([p, h]) => `${p} ${+h.toFixed(2)}`).join(", ")}`);
}
for (const suspect of suspects) console.log(suspect);
console.log(`${suspects.length} suspect`);
