import { heightAt, kindAt, onGround, painted, type GroundLayer } from "./ground";
import type { NaturePiece } from "./nature-kit";
import type { Placement } from "./town";
import { laidShapeAt, tilePiece, type Cell } from "./ways";

/**
 * The map's ways, a layer of their own over the terrain, built as
 * RollerCoaster Tycoon 2 builds a footpath: a cell at a time, each of a
 * **type**, going a **direction**, on a **slope**. Direction and slope are
 * abstract (four ways; steep or gentle, up or down, or level); a type is art,
 * and has a piece for some slopes and not others, which the builder looks up:
 * a slope its type has no piece for can't be built. A slope rises however far
 * its art does: steep is a storey, gentle less.
 *
 * The terrain and the ways are two systems: a way never changes the land's
 * heights, nor asks what is under it. Where a level cell lies on the land at
 * the land's own height, the art goes together by the land's tile changing:
 * the grass there becomes the Nature Kit's dirt track, joining the land's own
 * dirt. Anywhere else, a level cell is the track's tile on its own at its
 * height, its shape from its neighbours in the way, and a slope is its piece.
 */

/** How a cell climbs, abstractly: steep or gentle. */
export type Slope = "gentle" | "steep";

export const SLOPES: readonly Slope[] = ["gentle", "steep"];

/** A type of way: whether it has a level cell (its tiles shaped by their neighbours), and its piece for each slope it has, unturned climbing toward +z, with how far it rises in half storeys. */
export interface WayType {
  level: boolean;
  slopes: Readonly<Partial<Record<Slope, { piece: NaturePiece; rise: number }>>>;
}

/** The Nature Kit's ways: its dirt track, level only, and its climbs in grey stone and red rock. */
export const WAY_TYPES = {
  track: { level: true, slopes: {} },
  "stone ramp": { level: false, slopes: { gentle: { piece: "cliff_blockSlopeHalfWalls_stone", rise: 1 }, steep: { piece: "cliff_blockSlopeWalls_stone", rise: 2 } } },
  "stone steps": { level: false, slopes: { steep: { piece: "cliff_steps_stone", rise: 2 } } },
  "rock ramp": { level: false, slopes: { gentle: { piece: "cliff_blockSlopeHalfWalls_rock", rise: 1 }, steep: { piece: "cliff_blockSlopeWalls_rock", rise: 2 } } },
  "rock steps": { level: false, slopes: { steep: { piece: "cliff_steps_rock", rise: 2 } } },
} as const satisfies Record<string, WayType>;

export type WayTypeName = keyof typeof WAY_TYPES;

export const TYPE_NAMES = Object.keys(WAY_TYPES) as WayTypeName[];

const typeOf = (name: WayTypeName): WayType => WAY_TYPES[name];

/** The piece that shows a type: its level tile, or else its steepest slope. */
export function typePiece(name: WayTypeName): NaturePiece {
  const type = typeOf(name);
  return type.level ? "ground_pathStraight" : (type.slopes.steep ?? type.slopes.gentle ?? fail(name)).piece;
}

/** The four ways, each a piece's turn: unturned toward +z, and each turn a quarter on, as a piece is turned. */
export const DIRS: readonly Cell[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** A cell of a way: where it is, the height of its foot in half storeys, its type, and for a slope, which and the way it climbs (an index into `DIRS`). */
export interface WayCell {
  x: number;
  z: number;
  y: number;
  type: WayTypeName;
  slope?: Slope;
  up?: number;
}

/** A way's open end: the cell it goes on from, its height there in half storeys, the way it is heading, and whether that cell is a slope, which can't turn. */
export interface WayEnd {
  x: number;
  z: number;
  y: number;
  dir: number;
  onSlope: boolean;
}

/** What the next cell does, abstractly: level, or a slope up or down. */
export interface Choice {
  slope: Slope | null;
  up: boolean;
}

/** Every choice, from steep down to steep up. */
export const CHOICES: readonly Choice[] = [
  { slope: "steep", up: false },
  { slope: "gentle", up: false },
  { slope: null, up: true },
  { slope: "gentle", up: true },
  { slope: "steep", up: true },
];

export const LEVEL = 2;

/** Whether a type has a piece for a choice. */
export function hasChoice(name: WayTypeName, { slope }: Choice): boolean {
  const type = typeOf(name);
  return slope === null ? type.level : type.slopes[slope] !== undefined;
}

/** How far a cell rises, in half storeys. */
export function riseOf(cell: WayCell): number {
  return cell.slope === undefined ? 0 : (typeOf(cell.type).slopes[cell.slope]?.rise ?? fail(`${cell.type} ${cell.slope}`));
}

/** The height a cell's side lies at, in half storeys: a level cell's every side at its own, a slope's foot at its foot and its head at its top, and null for a slope's walled sides. */
export function sideHeight(cell: WayCell, dir: number): number | null {
  if (cell.slope === undefined) return cell.y;
  const up = cell.up ?? 0;
  if (dir === up) return cell.y + riseOf(cell);
  if (dir === (up + 2) % 4) return cell.y;
  return null;
}

/** The next cell from an end, of a type and a choice, and where the way goes on from there; null where the type has no piece for the choice, or it would go below the ground's level. */
export function stepFrom(end: WayEnd, type: WayTypeName, choice: Choice): { cell: WayCell; end: WayEnd } | null {
  if (!hasChoice(type, choice)) return null;
  const [dx, dz] = DIRS[end.dir];
  const [x, z] = [end.x + dx, end.z + dz];
  if (choice.slope === null) return { cell: { x, z, y: end.y, type }, end: { x, z, y: end.y, dir: end.dir, onSlope: false } };
  const rise = typeOf(type).slopes[choice.slope]?.rise ?? 0;
  if (choice.up) return { cell: { x, z, y: end.y, type, slope: choice.slope, up: end.dir }, end: { x, z, y: end.y + rise, dir: end.dir, onSlope: true } };
  if (end.y - rise < 0) return null;
  return { cell: { x, z, y: end.y - rise, type, slope: choice.slope, up: (end.dir + 2) % 4 }, end: { x, z, y: end.y - rise, dir: end.dir, onSlope: true } };
}

/** The ways with a cell laid: any cell it would stand in the way of, in its cell and its heights, taken out. */
export function laid(ways: readonly WayCell[], cell: WayCell): WayCell[] {
  const top = (c: WayCell): number => c.y + riseOf(c);
  return [...ways.filter((c) => c.x !== cell.x || c.z !== cell.z || top(c) < cell.y || c.y > top(cell)), cell];
}

/** Whether a flat cell lies on the land, at the land's own height: there the land's grass becomes the track. */
export function onLand(cell: WayCell, ground: GroundLayer): boolean {
  return cell.slope === undefined && onGround(cell.x, cell.z) && kindAt(ground, cell.x, cell.z) !== "empty" && heightAt(ground, cell.x, cell.z) === cell.y;
}

/** Whether a way's cell joins its neighbour on one side: the neighbour's side facing it lies at the same height. */
function joinsBeside(ways: readonly WayCell[], cell: WayCell, dir: number): boolean {
  const h = sideHeight(cell, dir);
  if (h === null) return false;
  const [dx, dz] = DIRS[dir];
  return ways.some((n) => n.x === cell.x + dx && n.z === cell.z + dz && sideHeight(n, (dir + 2) % 4) === h);
}

/** A cell as the piece that draws it where the land doesn't: a slope's piece, or the track's tile shaped by the neighbours it joins. */
export function pieceOf(ways: readonly WayCell[], cell: WayCell): Placement {
  const lift = cell.y === 0 ? {} : { y: cell.y / 2 };
  if (cell.slope !== undefined) return { piece: typeOf(cell.type).slopes[cell.slope]?.piece ?? fail(`${cell.type} ${cell.slope}`), x: cell.x, z: cell.z, ...lift, ...(cell.up === 0 || cell.up === undefined ? {} : { turn: cell.up }) };
  const joined = new Set(DIRS.map((_, dir) => dir).filter((dir) => joinsBeside(ways, cell, dir)).map((dir) => `${cell.x + DIRS[dir][0]},${cell.z + DIRS[dir][1]}`));
  const shape = laidShapeAt(cell.x, cell.z, (x, z) => (x === cell.x && z === cell.z) || joined.has(`${x},${z}`));
  return { piece: tilePiece("path", shape.name), x: cell.x, z: cell.z, ...lift, turn: shape.turn };
}

/**
 * How the ways are drawn over a ground: the ground with the land's grass
 * become the track under each flat cell that lies on it, and a piece for every
 * other cell, each with the cell it draws.
 */
export function drawnWays(ways: readonly WayCell[], ground: GroundLayer): { ground: GroundLayer; pieces: Placement[]; cells: Map<Placement, WayCell> } {
  const onIt = ways.filter((c) => onLand(c, ground));
  const cells = new Map<Placement, WayCell>();
  for (const cell of ways) if (!onIt.includes(cell)) cells.set(pieceOf(ways, cell), cell);
  return { ground: painted(ground, onIt.map((c) => [c.x, c.z] as const), "dirt"), pieces: [...cells.keys()], cells };
}

function fail(what: string): never {
  throw new Error(`adventure: no way type has a piece for ${what}`);
}
