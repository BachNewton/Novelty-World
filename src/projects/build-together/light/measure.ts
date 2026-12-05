/**
 * Counts what the light grid costs on the stress city ("Stress test 50k", `tools/city.ts`, seed 1), in memory: a
 * full compute of every chunk with bricks, the same reached by loading every chunk at once, and single changes
 * (a brick placed in the open, a roof brick removed over the tallest open space under one, a lamp placed and
 * removed), each as the cells it visited and the chunks it relit, with the grids' bytes. Counts, never times.
 *
 *   npm run slot -- cores:1 -- npx tsx src/projects/build-together/light/measure.ts [--bricks 50000] [--lamps 300]
 */

import { chunkOf, chunksAround, type ChunkKey } from "../world/chunks";
import { colorIndex } from "../building/palette";
import { brickColumns, SHAPES } from "../building/shapes";
import { buildCity } from "../tools/city";
import { SpatialIndex } from "../world/world";
import { MAX_LEVEL, type Rgb } from "./levels";
import { VIEW_DISTANCE } from "../world/view";
import { LightWorld } from "./light-world";
import { lightBrick, type LightBrick, type LightReply } from "./messages";

const args = process.argv.slice(2);
const flag = (name: string, fallback: number) => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? fallback : Number(args[at + 1]);
};
const count = flag("bricks", 50_000);
const lampCount = flag("lamps", 300);

const WARM: Rgb = [1, 0.8, 0.55];
const yellow = colorIndex("Yellow");

const city = buildCity(count, 1);
const lampTops = city.bricks
  .filter((b) => b.shape === "plate-1x1-round" && b.color === yellow)
  .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
  .slice(0, lampCount);
const lit = new Set(lampTops.map((b) => b.id));
const bricks: LightBrick[] = city.bricks.map((b) => lightBrick(b, { glow: lit.has(b.id) ? WARM : null, clear: false }));

const byChunk = new Map<ChunkKey, LightBrick[]>();
for (const b of bricks) {
  const key = chunkOf(b);
  byChunk.set(key, [...(byChunk.get(key) ?? []), b]);
}
const load = [...byChunk].map(([key, chunkBricks]) => ({ key, bricks: chunkBricks }));

const kb = (bytes: number) => `${(bytes / 1024).toFixed(0)} KB`;
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const scratch = LightWorld.fromScratch(load);
const { total, byChunk: chunkBytes } = scratch.bytes();
const sizes = [...chunkBytes.values()].sort((a, b) => a - b);
const heights = [...scratch.grids().values()].map((g) => g.height).sort((a, b) => a - b);
const cells = heights.reduce((sum, h) => sum + h * 1024, 0);
console.log(`City: ${bricks.length} bricks in ${byChunk.size} chunks, ${lampTops.length} lamps glowing.`);
console.log(`Grids: ${sizes.length} chunks, ${cells.toLocaleString()} cells, ${mb(total)} (5 bytes a cell: its kind and four levels; the texture alone is 4).`);
console.log(
  `  height in plates: min ${heights[0]}, median ${heights[heights.length >> 1]}, max ${heights[heights.length - 1]}; ` +
    `bytes a chunk: min ${kb(sizes[0])}, median ${kb(sizes[sizes.length >> 1])}, max ${kb(sizes[sizes.length - 1])}`,
);
const show = (label: string, work: { removed: number; spread: number }, relit?: number) =>
  console.log(`${label}: ${work.removed.toLocaleString()} cells taken back, ${work.spread.toLocaleString()} spread from${relit === undefined ? "" : `, ${relit} chunks relit`}`);
show("Full compute, all four channels", scratch.lastWork);

const loaded = new LightWorld();
show("Every chunk loaded at once into an empty world", loaded.apply({ load }).work);

// Single changes, each applied to the city lit from scratch and undone.
const index = new SpatialIndex();
for (const b of city.bricks) index.add(b);
const report = (label: string, reply: LightReply) => show(label, reply.work, reply.lit.length);

function placeAndUndo(label: string, placed: LightBrick): void {
  const overlapping = index.overlapping(placed);
  if (overlapping.length > 0) throw new Error(`${label}: the spot holds ${overlapping.length} bricks`);
  report(label, scratch.apply({ place: [placed] }));
  report(`  and removed again`, scratch.apply({ remove: [placed.id] }));
}

/** The lowest free spot over the road at a column, by its top. */
function onTop(x: number, z: number): number {
  let y = 0;
  for (const b of index.inBox({ x, y: 0, z, sx: 1, sy: 10_000, sz: 1 })) y = Math.max(y, b.y + SHAPES[b.shape].plates);
  return y;
}

placeAndUndo("A 2Ã—4 brick placed in the open, on a street", { id: "open", shape: "brick-2x4", turn: 0, x: -2, y: onTop(-2, 20), z: 20, glow: null, clear: false });

// The roof brick that keeps the most sky from the open cells straight under it (down to the next brick or the
// ground), by the levels they lack: taking it away lets the sky down into the darkest interior it covers.
const filled = new Set<string>();
for (const b of city.bricks) for (const c of brickColumns(b)) for (let dy = 0; dy < SHAPES[b.shape].plates; dy++) filled.add(`${c.x},${c.y + dy},${c.z}`);
let roof: LightBrick | null = null;
let roofDark = 0;
for (const b of bricks) {
  const top = b.y + SHAPES[b.shape].plates;
  const columns = brickColumns(b);
  if (columns.some((c) => filled.has(`${c.x},${top},${c.z}`))) continue;
  let dark = 0;
  for (const c of columns) for (let y = b.y - 1; y >= 0 && !filled.has(`${c.x},${y},${c.z}`); y--) dark += MAX_LEVEL - scratch.levelsAt(c.x, y, c.z)[3];
  if (dark > roofDark) {
    roof = b;
    roofDark = dark;
  }
}
if (roof === null) throw new Error("no roof brick found");
const removedRoof = roof;
report(`A roof brick (${removedRoof.shape} at plate ${removedRoof.y}, ${roofDark} levels of sky kept from the cells under it) removed`, scratch.apply({ remove: [removedRoof.id] }));
report(`  and put back`, scratch.apply({ place: [removedRoof] }));

// A hall far from the city, 16 studs square inside and 120 plates tall, walled and roofed all round, and one
// brick of its roof taken away: the sky falls the whole height of the hall.
const hall: LightBrick[] = [];
const [hx, hz] = [2000, 2000];
const walls: [number, number][] = [];
for (let i = 0; i < 18; i++) walls.push([hx + i, hz], [hx + i, hz + 17], [hx, hz + i], [hx + 17, hz + i]);
for (let y = 0; y < 123; y += 3) for (const [x, z] of walls) hall.push({ id: `hall-${x}-${y}-${z}`, shape: "brick-1x1", turn: 0, x, y, z, glow: null, clear: false });
for (let x = hx + 1; x < hx + 17; x += 2) for (let z = hz + 1; z < hz + 17; z += 2) hall.push({ id: `roof-${x}-${z}`, shape: "plate-2x2", turn: 0, x, y: 120, z, glow: null, clear: false });
const hallKeys = new Set(hall.map((b) => chunkOf(b)));
scratch.apply({ load: [...hallKeys].map((key) => ({ key, bricks: hall.filter((b) => chunkOf(b) === key) })) });
const skylight = hall.find((b) => b.id === `roof-${hx + 9}-${hz + 9}`);
if (skylight === undefined) throw new Error("no skylight brick");
report("A 2×2 plate taken off the roof of a hall 120 plates tall", scratch.apply({ remove: [skylight.id] }));
report("  and put back", scratch.apply({ place: [skylight] }));
scratch.apply({ drop: [...hallKeys] });

const street = { x: -2, z: 60 };
placeAndUndo("A lamp placed on a street", { id: "lamp", shape: "plate-1x1", turn: 0, x: street.x, y: onTop(street.x, street.z), z: street.z, glow: WARM, clear: false });
const cityLamp = bricks.find((b) => b.id === lampTops[0].id);
if (cityLamp === undefined) throw new Error("the lamp is not among the bricks");
report(`One of the city's lamps removed`, scratch.apply({ remove: [cityLamp.id] }));
report(`  and put back`, scratch.apply({ place: [cityLamp] }));

// What a player standing at the city's middle holds, at the default view distance.
const near = chunksAround({ x: 0, z: 0 }, VIEW_DISTANCE.start);
let nearBytes = 0;
let nearCells = 0;
let plain = 0;
let plainSections = 0;
let sections = 0;
for (const [key, grid] of scratch.grids()) {
  if (!near.includes(key)) continue;
  nearBytes += scratch.bytes().byChunk.get(key) ?? 0;
  nearCells += grid.light.length / 4;
  for (let section = 0; section < grid.height; section += 16) {
    let allPlain = true;
    for (let i = section * 1024; i < Math.min(grid.height, section + 16) * 1024; i++) {
      const isPlain = grid.light[i * 4] === 0 && grid.light[i * 4 + 1] === 0 && grid.light[i * 4 + 2] === 0 && grid.light[i * 4 + 3] === MAX_LEVEL;
      if (isPlain) plain++;
      else allPlain = false;
    }
    sections++;
    if (allPlain) plainSections++;
  }
}
console.log(
  `Held round the city's middle at the default view distance (${VIEW_DISTANCE.start} studs): ${near.length} chunks, ` +
    `${nearCells.toLocaleString()} cells, ${mb(nearBytes)}; ${((100 * plain) / nearCells).toFixed(0)}% of cells are plain open sky, ` +
    `and ${plainSections} of ${sections} sections 16 plates tall are nothing else.`,
);
