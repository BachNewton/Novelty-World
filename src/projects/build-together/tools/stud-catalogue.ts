// Measures where each of the kit's shapes has a stud on top and where its underside takes one, from the very models
// `scene/brick-kit.ts` draws, and writes them into `stud-catalogue.ts`. Rerun it whenever the kit changes:
//
//   npx tsx src/projects/build-together/tools/stud-catalogue.ts [shape ...]
//
// Naming shapes prints their columns as a picture from above (+x right, +z up) and writes nothing.
//
// A column has a stud on top where the model rises above the shape's height within half a stud of the column's
// middle: a slope's sloped face and a corner's empty column stay below it. A column takes a stud underneath where a
// stud standing under it would meet the model only at its base: rays up through the column's middle and round a
// stud's rim all meet the model at the base's height, where an inverted slope's underside rises away from it.

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { brickColumns, SHAPES, type ShapeId } from "../building/shapes";
import type { Column, ShapeStuds } from "../building/studs";
import { firstHit, inModel, kitModel as model, LAYER, PITCH } from "./kit-model";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../building/stud-catalogue.ts");

/** How far off a height still counts as at it: far under any feature of the models, far over their rounding. */
const EPSILON = 0.001;

/** The middle of a column of the unturned footprint, in the model. */
function middle(shape: ShapeId, [x, z]: Column): { x: number; z: number } {
  return inModel(shape, x + 0.5, z + 0.5);
}

/** The model's positions above `height` within `radius` of a column's middle. */
function above(mesh: THREE.Mesh, at: { x: number; z: number }, height: number, radius: number): THREE.Vector3[] {
  const positions = mesh.geometry.getAttribute("position");
  const found: THREE.Vector3[] = [];
  for (let i = 0; i < positions.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(positions, i);
    if (p.y > height + EPSILON && Math.hypot(p.x - at.x, p.z - at.z) < radius) found.push(p);
  }
  return found;
}

/** A stud's radius: its model's furthest reach from its axis, on a 1×1 plate. */
function studRadius(): number {
  const plate = model("plate-1x1");
  return Math.max(...above(plate, { x: 0, z: 0 }, LAYER, PITCH / 2).map((p) => Math.hypot(p.x, p.z)));
}

const RIM = studRadius();

/** Whether a stud standing under the column would meet the model at its base all round. */
function takesStud(mesh: THREE.Mesh, at: { x: number; z: number }): boolean {
  const points = [{ x: 0, z: 0 }, ...Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4) * RIM, z: Math.sin((i * Math.PI) / 4) * RIM }))];
  return points.every((offset) => {
    const hit = firstHit(mesh, { x: at.x + offset.x, z: at.z + offset.z }, "below");
    return hit !== null && Math.abs(hit) < EPSILON;
  });
}

function measure(shape: ShapeId): ShapeStuds {
  const mesh = model(shape);
  const size = SHAPES[shape];
  const top: Column[] = [];
  const bottom: Column[] = [];
  for (let x = 0; x < size.x; x++) {
    for (let z = 0; z < size.z; z++) {
      const at = middle(shape, [x, z]);
      if (above(mesh, at, size.plates * LAYER, PITCH / 2).length > 0) top.push([x, z]);
      if (takesStud(mesh, at)) bottom.push([x, z]);
    }
  }
  return { top, bottom };
}

/** The columns as seen from above, +x to the right and +z up: a stud on top `o`, a stud taken underneath `u`, both `8`. */
function picture(shape: ShapeId, studs: ShapeStuds): string {
  const size = SHAPES[shape];
  const has = (list: readonly Column[], x: number, z: number) => list.some(([cx, cz]) => cx === x && cz === z);
  const rows: string[] = [];
  for (let z = size.z - 1; z >= 0; z--) {
    let row = "";
    for (let x = 0; x < size.x; x++) {
      const t = has(studs.top, x, z);
      const b = has(studs.bottom, x, z);
      row += t && b ? "8" : t ? "o" : b ? "u" : ".";
    }
    rows.push(`  ${row}`);
  }
  return `${shape}\n${rows.join("\n")}`;
}

const named = process.argv.slice(2);
for (const shape of named) if (!(shape in SHAPES)) throw new Error(`stud catalogue: no shape ${shape}`);
const shapes = (named.length > 0 ? named : Object.keys(SHAPES)) as ShapeId[];
const measured = shapes.map((shape) => [shape, measure(shape)] as const);

if (named.length > 0) {
  for (const [shape, studs] of measured) console.log(picture(shape, studs));
} else {
  // A column the shape stands on with neither, or one with either that it doesn't stand on, is a model this tool misreads.
  for (const [shape, studs] of measured) {
    const standing = brickColumns({ shape, turn: 0, x: 0, y: 0, z: 0 });
    const stands = (x: number, z: number) => standing.some((c) => c.x === x && c.z === z);
    const either = [...studs.top, ...studs.bottom];
    const bare = standing.filter((c) => !either.some(([x, z]) => x === c.x && z === c.z));
    const outside = either.filter(([x, z]) => !stands(x, z));
    if (bare.length > 0 || outside.length > 0 || studs.bottom.length === 0) console.log(`suspect:\n${picture(shape, studs)}`);
  }
  const line = (columns: readonly Column[]) => `[${columns.map(([x, z]) => `[${x}, ${z}]`).join(", ")}]`;
  const entries = measured.map(([shape, studs]) => `  "${shape}": { top: ${line(studs.top)}, bottom: ${line(studs.bottom)} },`);
  writeFileSync(
    OUT,
    `import type { ShapeStuds } from "./studs";
import type { ShapeId } from "./shapes";

/**
 * Where each shape has a stud on top and where its underside takes one, by the columns of its unturned footprint,
 * as measured from the kit's models by \`tools/stud-catalogue.ts\`: rerun it whenever the kit changes.
 */
export const SHAPE_STUDS: Record<ShapeId, ShapeStuds> = {
${entries.join("\n")}
};
`,
  );
  console.log(`${OUT}: ${measured.length} shapes`);
}
