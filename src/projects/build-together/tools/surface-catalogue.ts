// Measures where each of the kit's shapes is solid, from the very models `scene/brick-kit.ts` draws, finer than its
// cells where its model doesn't fill them (a slope's sloped face, an inverted slope's underside), and writes it into
// `surface-catalogue.ts`. Rerun it whenever the kit changes:
//
//   npx tsx src/projects/build-together/tools/surface-catalogue.ts [shape ...]
//
// Naming shapes prints their columns' surfaces as a picture from above (+x right, +z up) and writes nothing.
//
// Each stud column is cut into GRID × GRID sub-columns, and each sub-column is solid from the highest the model's
// underside reaches over it to the lowest its top does, by rays down and up through points spread over it: the
// largest box over it that lies inside the model. The studs don't count, as they don't for a whole cell, and nor do
// the rounded edges round a footprint (points stay MARGIN inside it) or the corners a round shape leaves empty, too
// narrow for a body. Only the columns the stud catalogue finds without a stud on top or without a flat base to take
// one are measured: a column with both is flat at the shape's height and at its base, whole whatever its rounding.
// A column measured solid through all its sub-columns is whole too, and left out.

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PLATE } from "../building/grid";
import { brickColumns, SHAPES, type ShapeId } from "../building/shapes";
import { SHAPE_STUDS } from "../building/stud-catalogue";
import { firstHit, inModel, kitModel, LAYER } from "./kit-model";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../body/surface-catalogue.ts");

/**
 * Sub-columns a stud's side is cut into: eight makes each rise up the kit's steepest slope (45°) a tenth of a unit,
 * under a third of a step, and keeps it so for a run's longest frame.
 */
const GRID = 8;
/** How far inside the footprint's edge, in studs, the rounding of the models' edges is passed. */
const MARGIN = 0.1;
/** Sample points along each side of a sub-column. */
const SAMPLES = 3;
/** Heights are kept to a hundredth of a plate, rounded inward so the box stays inside the model. */
const PRECISION = 100;
/** How far from whole, in plates, a sub-column still counts as whole. */
const WHOLE = 0.02;

interface Span {
  bottom: number;
  top: number;
}

interface MeasuredColumn {
  column: [number, number];
  spans: Span[];
}

function measure(shape: ShapeId): MeasuredColumn[] {
  const mesh = kitModel(shape);
  const size = SHAPES[shape];
  const clamp = (value: number, length: number) => Math.min(length - MARGIN, Math.max(MARGIN, value));
  const flat = (side: "top" | "bottom", x: number, z: number) => SHAPE_STUDS[shape][side].some(([cx, cz]) => cx === x && cz === z);
  const columns = brickColumns({ shape, turn: 0, x: 0, y: 0, z: 0 }).filter(({ x, z }) => !flat("top", x, z) || !flat("bottom", x, z));
  return columns.map(({ x, z }) => {
    const spans: Span[] = [];
    for (let i = 0; i < GRID; i++) {
      for (let k = 0; k < GRID; k++) {
        let bottom = 0;
        let top: number = size.plates;
        for (let a = 0; a < SAMPLES; a++) {
          for (let b = 0; b < SAMPLES; b++) {
            const at = inModel(
              shape,
              clamp(x + (i + a / (SAMPLES - 1)) / GRID, size.x),
              clamp(z + (k + b / (SAMPLES - 1)) / GRID, size.z),
            );
            const down = firstHit(mesh, at, "above");
            const up = firstHit(mesh, at, "below");
            // A ray that misses passes beside a round shape's side, in a corner of its cell too narrow for a body.
            if (down === null || up === null) continue;
            top = Math.min(top, down / LAYER);
            bottom = Math.max(bottom, up / LAYER);
          }
        }
        top = Math.floor(top * PRECISION) / PRECISION;
        bottom = Math.ceil(bottom * PRECISION) / PRECISION;
        spans.push(top - bottom > 0 ? { bottom, top } : { bottom: 0, top: 0 });
      }
    }
    return { column: [x, z] as [number, number], spans };
  });
}

const isWhole = (shape: ShapeId, span: Span) => span.bottom <= WHOLE && span.top >= SHAPES[shape].plates - WHOLE;

/** The sub-columns' tops as seen from above, a column's GRID rows at a time, `|` between studs; an underside raised shows as `^bottom`. */
function picture(shape: ShapeId, columns: readonly MeasuredColumn[]): string {
  const size = SHAPES[shape];
  const rows: string[] = [];
  for (let row = size.z * GRID - 1; row >= 0; row--) {
    const cells: string[] = [];
    for (let across = 0; across < size.x * GRID; across++) {
      const x = Math.floor(across / GRID);
      const z = Math.floor(row / GRID);
      const found = columns.find(({ column }) => column[0] === x && column[1] === z);
      const span = found?.spans[(across % GRID) * GRID + (row % GRID)];
      const text = span === undefined ? "   " : span.top === 0 ? " · " : span.bottom > 0 ? `^${span.bottom.toFixed(1)}` : span.top.toFixed(1);
      cells.push((across % GRID === 0 && across > 0 ? "|" : " ") + text.padStart(4));
    }
    rows.push(cells.join(""));
    if (row % GRID === 0 && row > 0) rows.push("");
  }
  return `${shape}\n${rows.join("\n")}`;
}

/**
 * What a body walking over the shape meets, in plates: the steepest rise between neighbouring sub-columns, and the
 * lowest it stands at its outline, the ledge it first steps onto from the ground.
 */
function rises(shape: ShapeId, columns: readonly MeasuredColumn[]): { steepest: number; lip: number } {
  const size = SHAPES[shape];
  const across = size.x * GRID;
  const along = size.z * GRID;
  const top = (gx: number, gz: number): number => {
    const found = columns.find(({ column }) => column[0] === Math.floor(gx / GRID) && column[1] === Math.floor(gz / GRID));
    if (found === undefined) return size.plates;
    const span = found.spans[(gx % GRID) * GRID + (gz % GRID)];
    return span.bottom > 0 ? size.plates : span.top;
  };
  let steepest = 0;
  let lip: number = size.plates;
  for (let gx = 0; gx < across; gx++) {
    for (let gz = 0; gz < along; gz++) {
      const here = top(gx, gz);
      if (gx + 1 < across) steepest = Math.max(steepest, Math.abs(top(gx + 1, gz) - here));
      if (gz + 1 < along) steepest = Math.max(steepest, Math.abs(top(gx, gz + 1) - here));
      if (gx === 0 || gz === 0 || gx === across - 1 || gz === along - 1) lip = Math.min(lip, here);
    }
  }
  return { steepest, lip };
}

const named = process.argv.slice(2);
for (const shape of named) if (!(shape in SHAPES)) throw new Error(`surface catalogue: no shape ${shape}`);
const shapes = (named.length > 0 ? named : Object.keys(SHAPES)) as ShapeId[];
const measured = shapes
  .map((shape) => [shape, measure(shape).filter(({ spans }) => !spans.every((span) => isWhole(shape, span)))] as const)
  .filter(([, columns]) => columns.length > 0);

if (named.length > 0) {
  for (const [shape, columns] of measured) console.log(`${picture(shape, columns)}\n`);
}
for (const [shape, columns] of measured) {
  const { steepest, lip } = rises(shape, columns);
  const units = (plates: number) => `${plates.toFixed(2)} plates (${(plates * PLATE).toFixed(3)} units)`;
  console.log(`${shape}: ${columns.length} columns not whole; steepest rise ${units(steepest)}, lowest edge ${units(lip)}`);
}
if (named.length === 0) {
  const numbers = (values: readonly number[]) => (values.every((v) => v === values[0]) ? `${values[0]}` : `[${values.join(", ")}]`);
  const entries = measured.map(
    ([shape, columns]) =>
      `  "${shape}": [\n${columns
        .map(
          ({ column, spans }) =>
            `    { column: [${column[0]}, ${column[1]}], bottom: ${numbers(spans.map((s) => s.bottom))}, top: ${numbers(spans.map((s) => s.top))} },`,
        )
        .join("\n")}\n  ],`,
  );
  writeFileSync(
    OUT,
    `import type { ShapeSurfaces } from "./physics";
import type { ShapeId } from "../building/shapes";

/** Sub-columns a stud's side is cut into where a shape's model doesn't fill its cells. */
export const SURFACE_GRID = ${GRID};

/**
 * Where each shape's model is solid in the columns of its unturned footprint it doesn't fill whole, as measured from
 * the kit's models by \`tools/surface-catalogue.ts\`: rerun it whenever the kit changes. Every shape's other columns,
 * and every column of the shapes not here, are solid through the shape's height.
 */
export const SHAPE_SURFACES: Partial<Record<ShapeId, ShapeSurfaces>> = {
${entries.join("\n")}
};
`,
  );
  console.log(`${OUT}: ${measured.length} shapes`);
}
