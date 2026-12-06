import type { ChunkKey } from "./world/chunks";
import { brushSquare, decodeCells, isBrushSize, strokeChunks, type ChunkPaint, type GroundCell, type Stroke } from "./building/paint";
import { parseMaterial } from "./building/material";
import { isPaletteIndex } from "./building/palette";
import { isShapeId } from "./building/shapes";
import type { Brick, Cell, Turn } from "./building/types";
import { SpatialIndex, type SavedChange, type Style } from "./world/world";

/**
 * What travels between a client and the game's route (`/api/build-together`),
 * and between clients over the relay, with the parsers that check it. Both
 * ends parse what they receive: the route trusts nothing from a browser, and a
 * browser checks the relay's messages, which other browsers wrote.
 */

/** The relay's namespace for the game's rooms; each world is the room named by its id. */
export const GAME = "build-together";
export const API_PATH = "/api/build-together";

/** How far from the origin a brick may go, in studs or plates: far past anywhere anyone walks, and safe in the database's integers. Upward only: the ground is the floor. */
export const MAX_COORD = 1_000_000;
/** Longest world name, in characters. */
export const MAX_WORLD_NAME = 40;
/** Most chunks one load asks for: a square 32 chunks across. */
export const MAX_LOAD_CHUNKS = 1024;
/** Most changes one catch-up returns. A client further behind loads its chunks afresh, which is cheaper. */
export const CATCH_UP_LIMIT = 500;
/** How many worlds the list shows: the most recently changed. */
export const WORLD_LIST_LIMIT = 200;
/** Most squares one stroke of paint stamps: a stroke longer than this is sent as several. */
export const MAX_STAMPS = 256;
/** Most chunks one stroke of paint reaches: the biggest brush dragged far is sent as several. */
export const MAX_STROKE_CHUNKS = 64;
/** Most bricks one piece may be lifted and moved with: a big section of a build, sent whole in one change. */
export const MAX_PIECE = 1000;
/** Longest character id a message may name. */
const MAX_CHARACTER = 64;

/**
 * A world's numbers as the server read them at one moment: its last change's
 * sequence number, how many bricks it held then (the whole world's, however
 * little of it a client has loaded), and when that change was saved, as an ISO
 * time by the server's clock. Of two tallies of one world, the one with the
 * higher sequence number is the newer.
 */
export interface WorldTally {
  seq: number;
  bricks: number;
  updatedAt: string;
}

export interface WorldSummary extends WorldTally {
  id: string;
  name: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Ids are UUIDs as browsers and Postgres write them. A world's id is also its relay room's name. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function isCoord(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && Math.abs(value) <= MAX_COORD;
}

function isTurn(value: unknown): value is Turn {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

/**
 * A world's name as kept: trimmed, with every run of spaces made one, in
 * Unicode's composed form. Null when it is empty, too long, or holds a control
 * character. Names are unique ignoring case.
 */
export function normalizeWorldName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC").trim().replace(/\s+/g, " ");
  const length = [...name].length;
  if (length === 0 || length > MAX_WORLD_NAME) return null;
  if (/\p{Cc}/u.test(name)) return null;
  return name;
}

/** A brick, rebuilt from only its known fields, or null if any is wrong. One without a material is solid. */
export function parseBrick(value: unknown): Brick | null {
  if (!isRecord(value)) return null;
  const { id, shape, x, y, z, turn, color } = value;
  if (!isId(id) || typeof shape !== "string" || !isShapeId(shape)) return null;
  if (!isCoord(x) || !isCoord(y) || y < 0 || !isCoord(z) || !isTurn(turn)) return null;
  if (typeof color !== "number" || !isPaletteIndex(color)) return null;
  const material = parseMaterial(value.material);
  if (material === null) return null;
  return { id, shape, x, y, z, turn, color, material };
}

function parseSeq(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function parseStamp(value: unknown): GroundCell | null {
  if (!isRecord(value)) return null;
  const { x, z } = value;
  return typeof x === "number" && Number.isInteger(x) && typeof z === "number" && Number.isInteger(z) ? { x, z } : null;
}

/**
 * A stroke of paint, rebuilt from its known fields, or null if any is wrong: a palette colour, one of the brush's
 * sizes, and between one and `MAX_STAMPS` squares, every cell of them within `MAX_COORD` of the origin, reaching
 * no more than `MAX_STROKE_CHUNKS` chunks.
 */
export function parseStroke(value: unknown): Stroke | null {
  if (!isRecord(value)) return null;
  const { color, size } = value;
  if (typeof color !== "number" || !isPaletteIndex(color) || !isBrushSize(size)) return null;
  if (!Array.isArray(value.stamps) || value.stamps.length === 0 || value.stamps.length > MAX_STAMPS) return null;
  const stamps: GroundCell[] = [];
  for (const raw of value.stamps) {
    const stamp = parseStamp(raw);
    if (stamp === null) return null;
    const square = brushSquare(stamp, size);
    const inside = (corner: number) => corner >= -MAX_COORD && corner + size - 1 <= MAX_COORD;
    if (!inside(square.x) || !inside(square.z)) return null;
    stamps.push(stamp);
  }
  const stroke = { color, size, stamps };
  return strokeChunks(stroke).size > MAX_STROKE_CHUNKS ? null : stroke;
}

/**
 * A piece's bricks where it lands, rebuilt from their known fields, or null unless there are between one and
 * `MAX_PIECE` of them, each a well-formed brick, with no id twice and no two sharing a cell.
 */
export function parseMoved(value: unknown): Brick[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PIECE) return null;
  const bricks: Brick[] = [];
  const ids = new Set<string>();
  const index = new SpatialIndex();
  for (const raw of value) {
    const brick = parseBrick(raw);
    if (brick === null || ids.has(brick.id) || index.overlapping(brick).length > 0) return null;
    ids.add(brick.id);
    index.add(brick);
    bricks.push(brick);
  }
  return bricks;
}

/** A colour and material a brick is restyled to, rebuilt from its known fields, or null if either is wrong. One without a material is solid. */
export function parseStyle(value: unknown): Style | null {
  if (!isRecord(value)) return null;
  const { color } = value;
  if (typeof color !== "number" || !isPaletteIndex(color)) return null;
  const material = parseMaterial(value.material);
  return material === null ? null : { color, material };
}

export function parseSavedChange(value: unknown): SavedChange | null {
  if (!isRecord(value)) return null;
  const seq = parseSeq(value.seq);
  if (seq === null || seq === 0) return null;
  if ("paint" in value) {
    const paint = parseStroke(value.paint);
    return paint === null ? null : { seq, paint };
  }
  if ("restyle" in value) {
    const style = parseStyle(value.restyle);
    if (style === null || !isRecord(value.restyle) || !isId(value.restyle.id)) return null;
    return { seq, restyle: { id: value.restyle.id, ...style } };
  }
  if ("moved" in value) {
    const moved = parseMoved(value.moved);
    if (moved === null || !Array.isArray(value.removed) || !value.removed.every(isId)) return null;
    const pieceIds = new Set(moved.map((brick) => brick.id));
    return value.removed.some((id) => pieceIds.has(id)) ? null : { seq, moved, removed: value.removed };
  }
  if (!Array.isArray(value.removed) || !value.removed.every(isId)) return null;
  const placed = value.placed === null ? null : parseBrick(value.placed);
  if (placed === null && value.placed !== null) return null;
  if (placed === null && value.removed.length !== 1) return null;
  return { seq, placed, removed: value.removed };
}

const CHUNK_KEY = /^(-?\d{1,6}),(-?\d{1,6})$/;

export function isChunkKey(value: unknown): value is ChunkKey {
  if (typeof value !== "string") return false;
  const match = CHUNK_KEY.exec(value);
  // Canonical only ("-0" or "01" would name a chunk no brick is filed under).
  return match !== null && value === `${Number(match[1])},${Number(match[2])}`;
}

// ---- The route ------------------------------------------------------------

export type Request =
  | { op: "list" }
  | { op: "create"; name: string }
  | { op: "world"; world: string }
  /** Deletes a world for everyone: its bricks and its log go with it. */
  | { op: "delete"; world: string }
  /** The bricks of `chunks`, with the sequence number they were read at. */
  | { op: "load"; world: string; chunks: ChunkKey[] }
  /** The changes after sequence number `seq`. */
  | { op: "since"; world: string; seq: number }
  | { op: "place"; world: string; brick: Brick }
  | { op: "remove"; world: string; id: string }
  /** Moves a piece: every brick of it, under its own id, where it lands. The last change wins where it lands, as a placed brick's does. */
  | { op: "move"; world: string; bricks: Brick[] }
  /** Gives a placed brick a new colour and material where it stands. */
  | { op: "restyle"; world: string; id: string; style: Style }
  /** Paints the ground: the last stroke the server takes wins each cell. */
  | { op: "paint"; world: string; stroke: Stroke };

export type ListResponse = { worlds: WorldSummary[] };
export type CreateResponse = { world: WorldSummary } | { refused: "taken" };
export type WorldResponse = { world: WorldSummary };
/** Whether there was such a world to delete: deleting one already gone is no error. */
export type DeleteResponse = { deleted: boolean };
/** The bricks and the painted ground of the chunks asked for, as of the moment `tally` was read. A chunk without paint is bare. */
export type LoadResponse = { bricks: Brick[]; paint: ChunkPaint[]; tally: WorldTally };
/** Either the changes, or word that the client is too far behind for them and should load afresh. */
export type SinceResponse = { head: number; changes: SavedChange[] } | { head: number; reload: true };
/**
 * A change saved, or nothing to change (the brick was already gone, or already
 * in the style a restyle gives it): either way the world shows the result once
 * it has applied `tally.seq`, the world's last change after it. A placed brick
 * whose id was placed before is refused. A move is refused unless every brick of
 * its piece is still in the world, of the shape, colour and material it is sent
 * with. A stroke of paint is always saved.
 */
export type ChangeResponse = { change: SavedChange | null; tally: WorldTally } | { refused: Refusal };
export type Refusal = "duplicate" | "piece-changed";
export type ErrorResponse = { error: string };

/** A request from a browser, or null when it isn't a well-formed one. */
export function parseRequest(value: unknown): Request | null {
  if (!isRecord(value)) return null;
  switch (value.op) {
    case "list":
      return { op: "list" };
    case "create": {
      const name = normalizeWorldName(value.name);
      return name === null ? null : { op: "create", name };
    }
    case "world":
      return isId(value.world) ? { op: "world", world: value.world } : null;
    case "delete":
      return isId(value.world) ? { op: "delete", world: value.world } : null;
    case "load": {
      const { world, chunks } = value;
      if (!isId(world) || !Array.isArray(chunks) || chunks.length > MAX_LOAD_CHUNKS || !chunks.every(isChunkKey)) return null;
      return { op: "load", world, chunks: [...new Set(chunks)] };
    }
    case "since": {
      const seq = parseSeq(value.seq);
      return isId(value.world) && seq !== null ? { op: "since", world: value.world, seq } : null;
    }
    case "place": {
      const brick = parseBrick(value.brick);
      return isId(value.world) && brick !== null ? { op: "place", world: value.world, brick } : null;
    }
    case "remove":
      return isId(value.world) && isId(value.id) ? { op: "remove", world: value.world, id: value.id } : null;
    case "restyle": {
      const style = parseStyle(value.style);
      return isId(value.world) && isId(value.id) && style !== null ? { op: "restyle", world: value.world, id: value.id, style } : null;
    }
    case "paint": {
      const stroke = parseStroke(value.stroke);
      return isId(value.world) && stroke !== null ? { op: "paint", world: value.world, stroke } : null;
    }
    case "move": {
      const bricks = parseMoved(value.bricks);
      return isId(value.world) && bricks !== null ? { op: "move", world: value.world, bricks } : null;
    }
    default:
      return null;
  }
}

/** A painted chunk as a load returns it, or null unless its every cell is a palette colour. */
export function parseChunkPaint(value: unknown): ChunkPaint | null {
  if (!isRecord(value)) return null;
  const { chunk, cells } = value;
  if (!isChunkKey(chunk) || typeof cells !== "string" || decodeCells(cells) === null) return null;
  return { chunk, cells };
}

export function parseWorldTally(value: unknown): WorldTally | null {
  if (!isRecord(value)) return null;
  const { bricks, updatedAt } = value;
  const seq = parseSeq(value.seq);
  if (seq === null || typeof updatedAt !== "string" || Number.isNaN(Date.parse(updatedAt))) return null;
  if (typeof bricks !== "number" || !Number.isSafeInteger(bricks) || bricks < 0) return null;
  return { seq, bricks, updatedAt };
}

/** A world as the route sends it; null when malformed. */
export function parseWorldSummary(value: unknown): WorldSummary | null {
  if (!isRecord(value)) return null;
  const { id, name } = value;
  const tally = parseWorldTally(value);
  if (!isId(id) || typeof name !== "string" || tally === null) return null;
  return { id, name, ...tally };
}

// ---- The room list ----------------------------------------------------------------

/**
 * What a player lists about a world on the shared room list (the listing's
 * `detail`; the listing's code is the world's id and its name the player's).
 * A player in a world lists it as `here`: the world's name, so a world the
 * lobby's saved list lacks still shows, the player's character, and the
 * newest tally the server gave them. A player who deleted a world lists it as
 * `deleted`, so every lobby drops it and everyone in it learns it is gone.
 */
export type WorldListing =
  | { kind: "here"; world: string; character: string; tally: WorldTally }
  | { kind: "deleted" };

export function parseWorldListing(text: string): WorldListing | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  if (value.kind === "deleted") return { kind: "deleted" };
  if (value.kind !== "here") return null;
  const { world, character } = value;
  const tally = parseWorldTally(value.tally);
  if (typeof world !== "string" || normalizeWorldName(world) !== world || tally === null) return null;
  if (typeof character !== "string" || character.length === 0 || character.length > MAX_CHARACTER) return null;
  return { kind: "here", world, character, tally };
}

// ---- The relay --------------------------------------------------------------

/** A point in grid units: studs across (x, z) and plates up (y), as a brick's corner is, but fractional. */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Presence goes out this often while it changes: two sends a figure is drawn behind (`presence-timeline.ts`)
 * outlast the usual hold-ups of a message on the way.
 */
export const PRESENCE_INTERVAL_MS = 1000 / 20;

/** The loop a player's figure plays: how they move, as their own client saw it. */
export type Gait = "idle" | "walk" | "sprint";

/** A brick about to be placed: where it would go, before it has an id. */
export type GhostBrick = Omit<Brick, "id">;

/**
 * Where a player is and what they are doing: sent often over the relay, never saved.
 * A Play player stands at `position`; a Design player's figure hovers at their camera.
 */
export interface Presence {
  mode: "play" | "design";
  /** The Blocky Character they chose. */
  character: string;
  position: Point3;
  /** Which way the body faces: radians about the vertical. */
  facing: number;
  gait: Gait;
  /** The body stands on something: a rise between two presences that both stand is a step up, drawn eased, where a jump's is not. */
  grounded: boolean;
  /** Where the head looks: yaw about the vertical and pitch up from level, in radians. */
  look: { yaw: number; pitch: number };
  /** Where a Design player points, for the line drawn to it; null when nowhere. */
  aim: Point3 | null;
  /** The brick they are about to place, if any. */
  ghost: GhostBrick | null;
  /**
   * The piece they carry, if any: the brick they grabbed, and how the piece would move to where its ghost is. Each
   * player works the piece out from the grabbed brick in their own copy of the world, so it travels small however
   * big the piece.
   */
  carry: CarriedPiece | null;
}

/** A piece carried: the brick grabbed, and the move to where it would land (`building/piece.ts`). */
export interface CarriedPiece {
  grabbed: string;
  turn: Turn;
  offset: Cell;
}

/** A presence and when its player was so: the time of their frame, in ms on their own clock. */
export interface PresenceMessage {
  kind: "presence";
  presence: Presence;
  at: number;
}

/** Guest to host. */
export type GuestMessage = { kind: "change"; change: SavedChange } | PresenceMessage;

/** Host to guests: a guest's message passed on, or the host's own, naming the player (relay peer id) it came from. */
export type HostMessage = { kind: "change"; change: SavedChange; by: string } | (PresenceMessage & { by: string });


function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parsePoint(value: unknown): Point3 | null {
  if (!isRecord(value)) return null;
  const { x, y, z } = value;
  return isFiniteNumber(x) && isFiniteNumber(y) && isFiniteNumber(z) ? { x, y, z } : null;
}

function parseGhost(value: unknown): GhostBrick | null {
  // A ghost is a brick without its id: check it as one under a stand-in id.
  const brick = isRecord(value) ? parseBrick({ ...value, id: "00000000-0000-0000-0000-000000000000" }) : null;
  if (brick === null) return null;
  const { shape, x, y, z, turn, color, material } = brick;
  return { shape, x, y, z, turn, color, material };
}

function parseCarried(value: unknown): CarriedPiece | null {
  if (!isRecord(value) || !isId(value.grabbed) || !isTurn(value.turn) || !isRecord(value.offset)) return null;
  const { x, y, z } = value.offset;
  if (!isCoord(x) || !isCoord(y) || !isCoord(z)) return null;
  return { grabbed: value.grabbed, turn: value.turn, offset: { x, y, z } };
}

function isGait(value: unknown): value is Gait {
  return value === "idle" || value === "walk" || value === "sprint";
}

export function parsePresence(value: unknown): Presence | null {
  if (!isRecord(value)) return null;
  const { mode, character, facing, gait, look } = value;
  if (mode !== "play" && mode !== "design") return null;
  if (!isGait(gait) || typeof value.grounded !== "boolean") return null;
  if (typeof character !== "string" || character.length === 0 || character.length > MAX_CHARACTER) return null;
  const position = parsePoint(value.position);
  if (position === null || !isFiniteNumber(facing) || !isRecord(look)) return null;
  if (!isFiniteNumber(look.yaw) || !isFiniteNumber(look.pitch)) return null;
  const aim = value.aim === null ? null : parsePoint(value.aim);
  if (aim === null && value.aim !== null) return null;
  const ghost = value.ghost === null ? null : parseGhost(value.ghost);
  if (ghost === null && value.ghost !== null) return null;
  // The live site's older clients carry nothing, and say nothing of it.
  const carry = value.carry === undefined || value.carry === null ? null : parseCarried(value.carry);
  if (carry === null && value.carry !== undefined && value.carry !== null) return null;
  return { mode, character, position, facing, gait, grounded: value.grounded, look: { yaw: look.yaw, pitch: look.pitch }, aim, ghost, carry };
}

export function parseGuestMessage(value: unknown): GuestMessage | null {
  if (!isRecord(value)) return null;
  if (value.kind === "change") {
    const change = parseSavedChange(value.change);
    return change === null ? null : { kind: "change", change };
  }
  if (value.kind === "presence") {
    const presence = parsePresence(value.presence);
    return presence === null || !isFiniteNumber(value.at) ? null : { kind: "presence", presence, at: value.at };
  }
  return null;
}

export function parseHostMessage(value: unknown): HostMessage | null {
  if (!isRecord(value) || typeof value.by !== "string") return null;
  const message = parseGuestMessage(value);
  return message === null ? null : { ...message, by: value.by };
}
