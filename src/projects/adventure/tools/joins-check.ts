// Lists the sockets in the code's world that meet nothing they join, as the ~ overlay marks them red: every way's and
// line's sockets (the map's pieces, and the ground's tiles and derived cliffs), each checked against the cell it faces,
// and sorted by what it meets there, for a judgement on whether the end is meant or a join that should be made:
//
// - a climb's end that joins nothing: a flight, ramp or bridge running into a wall, a drop or the wrong height;
// - a near miss: a way facing another at a height within a step of its own, but not at it;
// - a face: a way running into something a step or more above it;
// - a line's end beside another line's end that doesn't join it;
// - with --all, also a ledge (a raised way's edge over lower ground, as raised land's edge is), and a line's open end.
//
// Then whether everything is held up (`support.ts`), as the world places it:
//
// - floating: a placed piece whose foot is above the ground and on nothing in the world: no tile, cliff or other piece
//   reaches its foot's height under any of its columns or just beside them;
// - no stack: a joining piece at a height no supports stack to over the ground under it (`holdUp`);
// - cut through: a placed climb a cliff of the ground's derived round a raised tile beside it stands through (`holdUp`);
// - bridge unjoined: a bridge, held up by what it joins rather than by anything under it, that joins nothing held up,
//   directly or along a chain of bridges.
//
// Usage: npx tsx src/projects/adventure/tools/joins-check.ts [--all]

import * as THREE from "three";
import type { LineSocket, WaySocket } from "@/shared/lib/physics/sockets";
import { lipOf, type Grid } from "@/shared/lib/physics/stand-ins";
import { COLUMN, placementMatrix, WALKER } from "../colliders";
import { codeMap, piecesOf, placeOf } from "../editor/map";
import { groundCells, rampsOf } from "../ground";
import type { KitPiece } from "../kit";
import { cellOfSocket, familyOf, isBridge, lineSocketsOf, linesMeet, MEET, waySocketsAmong, waysMeet } from "../sockets";
import { holdUp, walkedColumnsOf } from "../support";
import type { Placement } from "../town";
import { kitMeshes } from "./kit-meshes";

/** The land itself: it offers its sockets to the ways beside it, and is no way to check. */
const LAND = "ground_grass";
/** How near in height a way facing another is for a miss to be a near one: the ground's own step, half a storey. */
const NEAR = 0.5;
/** How near another line's end must be for an end that doesn't join it to be one that plainly should. */
const NEAR_END = 0.3;

const all = process.argv.includes("--all");
const map = codeMap();
const placed = piecesOf(map);
const ground = groundCells(map.ground, rampsOf(placed)).flatMap((c) => (c.tile === null ? c.cliffs : [c.tile, ...c.cliffs]));

const key = (x: number, z: number): string => `${x},${z}`;
const r = (v: number): string => String(Math.round(v * 100) / 100);
const name = (p: Placement): string => `${p.piece}${p.y === undefined ? "" : ` y${r(p.y)}`}${p.turn === undefined ? "" : ` t${p.turn}`}${p.mirror === true ? " m" : ""}`;
const where = (p: Placement): string => `${name(p)} [${placeOf(map, p) ?? "ground"}]`;
const SIDES: Readonly<Record<string, string>> = { "1,0": "+x", "-1,0": "-x", "0,1": "+z", "0,-1": "-z" };
const side = (out: readonly [number, number]): string => SIDES[out.join(",")] ?? out.join(",");
const heights = (s: WaySocket): number[] => s.stretches.map((t) => t.y);

const ways = new Map<string, { socket: WaySocket; p: Placement }[]>();
const lines: { socket: LineSocket; p: Placement }[] = [];
// Only the topmost surface in a cell offers sockets: a support's top under the way laid on it is no way.
for (const { socket, placement: p } of waySocketsAmong([...placed, ...ground])) {
  const [x, z] = cellOfSocket(socket);
  ways.set(key(x, z), [...(ways.get(key(x, z)) ?? []), { socket, p }]);
}
for (const p of [...placed, ...ground]) for (const socket of lineSocketsOf(p)) lines.push({ socket, p });

type Kind = "climb end" | "near miss" | "face" | "line end" | "ledge" | "open line end";
const found: Record<Kind, string[]> = { "climb end": [], "near miss": [], face: [], "line end": [], ledge: [], "open line end": [] };

for (const sockets of ways.values()) {
  for (const { socket, p } of sockets) {
    if (p.piece === LAND) continue;
    const [x, z] = cellOfSocket(socket);
    const facing = (ways.get(key(x + socket.out[0], z + socket.out[1])) ?? []).filter((o) => o.socket.out[0] === -socket.out[0] && o.socket.out[1] === -socket.out[1]);
    if (facing.some((o) => waysMeet(socket, o.socket))) continue;
    const own = Math.max(...heights(socket));
    const top = Math.max(...facing.flatMap((o) => heights(o.socket)), -Infinity);
    const there = facing.map((o) => `${where(o.p)} at ${heights(o.socket).map(r).join("/")}`).join("; ") || "nothing";
    const line = `${where(p)} cell ${x},${z} side ${side(socket.out)} at ${heights(socket).map(r).join("/")}  ->  ${there}`;
    const nearest = Math.min(...facing.flatMap((o) => heights(o.socket).map((h) => Math.abs(h - own))));
    const kind: Kind =
      familyOf(p.piece as KitPiece) === "climb" ? "climb end" : nearest < NEAR ? "near miss" : top > own ? "face" : "ledge";
    found[kind].push(line);
  }
}
for (const { socket, p } of lines) {
  if (lines.some((o) => o.socket !== socket && linesMeet(socket, o.socket))) continue;
  const near = lines.filter((o) => o.socket !== socket && Math.hypot(o.socket.at[0] - socket.at[0], o.socket.at[1] - socket.at[1]) < NEAR_END);
  const there = near.map((o) => `${where(o.p)} end ${o.socket.at.map(r).join(",")} y${r(o.socket.y)} out ${o.socket.out.join(",")}`).join("; ") || "no line end near";
  found[near.length > 0 ? "line end" : "open line end"].push(`${where(p)} end ${socket.at.map(r).join(",")} y${r(socket.y)} out ${socket.out.join(",")}  ->  ${there}`);
}

// ---------------------------------------------------------------------------
// Held up

const solids = new Map<KitPiece, Grid>();
const solid = (piece: KitPiece): Grid => {
  let grid = solids.get(piece);
  if (grid === undefined) {
    grid = walkedColumnsOf(piece, kitMeshes(piece));
    solids.set(piece, grid);
  }
  return grid;
};
const lip = lipOf(WALKER);

const world = [...placed, ...ground];
const inverse = new Map(world.map((p) => [p, placementMatrix(p).invert()]));
/** The pieces whose footprint reaches each cell, by its −x, −z corner. */
const near = new Map<string, Placement[]>();
/** Each piece's foot, the lowest it reaches, and the points of the world its columns stand at. */
const feet = new Map<Placement, { foot: number; columns: [number, number][] }>();
const at = new THREE.Vector3();
for (const p of world) {
  const grid = solid(p.piece as KitPiece);
  const matrix = placementMatrix(p);
  const columns: [number, number][] = [];
  const cells = new Set<string>();
  for (let k = 0; k < grid.nz; k++) {
    for (let i = 0; i < grid.nx; i++) {
      if (Number.isNaN(grid.top[k * grid.nx + i])) continue;
      at.set(grid.x0 + (i + 0.5) * grid.step, 0, grid.z0 + (k + 0.5) * grid.step).applyMatrix4(matrix);
      cells.add(key(Math.floor(at.x), Math.floor(at.z)));
      columns.push([at.x, at.z]);
    }
  }
  feet.set(p, { foot: grid.base + (p.y ?? 0), columns });
  for (const c of cells) near.set(c, [...(near.get(c) ?? []), p]);
}

/** Whether a piece's column at a point of the world spans a height, within a lip: what stands there rests on it. */
function spans(p: Placement, x: number, z: number, y: number): boolean {
  const local = new THREE.Vector3(x, 0, z).applyMatrix4(inverse.get(p) ?? new THREE.Matrix4());
  const grid = solid(p.piece as KitPiece);
  const i = Math.floor((local.x - grid.x0) / grid.step);
  const k = Math.floor((local.z - grid.z0) / grid.step);
  if (i < 0 || k < 0 || i >= grid.nx || k >= grid.nz || Number.isNaN(grid.top[k * grid.nx + i])) return false;
  const lift = p.y ?? 0;
  return grid.bottom[k * grid.nx + i] + lift - lip <= y && y <= grid.top[k * grid.nx + i] + lift + lip;
}

/** Under a column, and a column's width to each side: a piece rests on what holds it from below, and on what it leans on at its foot, as a roof's ridge on the slopes beside it, moss on a face, an arch on its ends. */
const BESIDE: readonly (readonly [number, number])[] = [[0, 0], ...[1, 2].flatMap((n): [number, number][] => [[n * COLUMN, 0], [-n * COLUMN, 0], [0, n * COLUMN], [0, -n * COLUMN]])];

const held: Record<"floating" | "no stack" | "cut through" | "bridge unjoined", string[]> = { floating: [], "no stack": [], "cut through": [], "bridge unjoined": [] };
const failed = new Set<Placement>();
const tilesNear = (p: Placement): Placement[] =>
  ground.filter((g) => familyOf(g.piece as KitPiece) === "ground" && Math.abs(g.x - p.x) <= 2 && Math.abs(g.z - p.z) <= 2);
for (const p of placed) {
  if (isBridge(p.piece as KitPiece)) continue;
  const { foot, columns } = feet.get(p) ?? { foot: 0, columns: [] };
  const rests = (x: number, z: number): boolean => (near.get(key(Math.floor(x), Math.floor(z))) ?? []).some((o) => o !== p && spans(o, x, z, foot));
  if (foot > lip && !columns.some(([x, z]) => BESIDE.some(([dx, dz]) => rests(x + dx, z + dz)))) {
    held.floating.push(`${where(p)} foot at ${r(foot)}`);
    failed.add(p);
  }
  const family = familyOf(p.piece as KitPiece);
  if (family === null || family === "ground" || Math.abs(p.y ?? 0) <= MEET) {
    if (family !== "climb") continue;
  }
  const failure = holdUp([p, ...tilesNear(p)], solid).failure;
  if (failure === null) continue;
  held[failure.startsWith("nothing holds") ? "no stack" : "cut through"].push(`${where(p)}: ${failure}`);
  failed.add(p);
}

// Bridges, held up by what they join: each reached through joined sockets from a piece held up on its own, or the ground.
const holding = new Set<Placement>([...placed, ...ground].filter((p) => !isBridge(p.piece as KitPiece) && !failed.has(p)));
for (let grew = true; grew; ) {
  grew = false;
  for (const sockets of ways.values()) {
    for (const { socket, p } of sockets) {
      if (holding.has(p) || !isBridge(p.piece as KitPiece)) continue;
      const [x, z] = cellOfSocket(socket);
      if ((ways.get(key(x + socket.out[0], z + socket.out[1])) ?? []).some((o) => holding.has(o.p) && waysMeet(socket, o.socket))) {
        holding.add(p);
        grew = true;
      }
    }
  }
}
for (const p of placed) if (isBridge(p.piece as KitPiece) && !holding.has(p)) held["bridge unjoined"].push(`${where(p)}: joins nothing held up`);

const shown: Kind[] = all ? ["climb end", "near miss", "face", "line end", "ledge", "open line end"] : ["climb end", "near miss", "face", "line end"];
for (const kind of shown) {
  console.log(`\n== ${kind} (${found[kind].length})`);
  console.log(found[kind].sort().join("\n"));
}
for (const [kind, lines] of Object.entries(held)) {
  console.log(`\n== ${kind} (${lines.length})`);
  console.log(lines.sort().join("\n"));
}
const hidden = all ? 0 : found.ledge.length + found["open line end"].length;
const heldCount = Object.values(held).reduce((n, l) => n + l.length, 0);
console.log(`\n${shown.reduce((n, k) => n + found[k].length, 0)} socket(s) to judge${hidden > 0 ? `; ${hidden} ledges and open line ends left out (--all shows them)` : ""}; ${heldCount} piece(s) not held up.`);
