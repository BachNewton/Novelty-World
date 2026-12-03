import { isPaletteIndex } from "./palette";
import { isShapeId } from "./shapes";
import type { Brick, Turn } from "./types";
import type { ChunkKey, SavedChange } from "./world";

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

export interface WorldSummary {
  id: string;
  name: string;
  /** How many bricks it holds. */
  bricks: number;
  /** When it last changed, as an ISO time. */
  updatedAt: string;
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

/** A brick, rebuilt from only its known fields, or null if any is wrong. */
export function parseBrick(value: unknown): Brick | null {
  if (!isRecord(value)) return null;
  const { id, shape, x, y, z, turn, color } = value;
  if (!isId(id) || typeof shape !== "string" || !isShapeId(shape)) return null;
  if (!isCoord(x) || !isCoord(y) || y < 0 || !isCoord(z) || !isTurn(turn)) return null;
  if (typeof color !== "number" || !isPaletteIndex(color)) return null;
  return { id, shape, x, y, z, turn, color };
}

function parseSeq(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function parseSavedChange(value: unknown): SavedChange | null {
  if (!isRecord(value)) return null;
  const seq = parseSeq(value.seq);
  if (seq === null || seq === 0 || !Array.isArray(value.removed) || !value.removed.every(isId)) return null;
  const placed = value.placed === null ? null : parseBrick(value.placed);
  if (placed === null && value.placed !== null) return null;
  if (placed === null && value.removed.length !== 1) return null;
  return { seq, placed, removed: value.removed };
}

const CHUNK_KEY = /^(-?\d{1,6}),(-?\d{1,6})$/;

function isChunkKey(value: unknown): value is ChunkKey {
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
  /** The bricks of `chunks`, with the sequence number they were read at. */
  | { op: "load"; world: string; chunks: ChunkKey[] }
  /** The changes after sequence number `seq`. */
  | { op: "since"; world: string; seq: number }
  | { op: "place"; world: string; brick: Brick }
  | { op: "remove"; world: string; id: string };

export type ListResponse = { worlds: WorldSummary[] };
export type CreateResponse = { world: WorldSummary } | { refused: "taken" };
export type WorldResponse = { world: WorldSummary };
export type LoadResponse = { seq: number; bricks: Brick[] };
/** Either the changes, or word that the client is too far behind for them and should load afresh. */
export type SinceResponse = { head: number; changes: SavedChange[] } | { head: number; reload: true };
/**
 * A change saved, or nothing to change (the brick was already gone): either
 * way the world shows the result once it has applied `at`. A placed brick
 * whose id was placed before is refused.
 */
export type ChangeResponse = { change: SavedChange | null; at: number } | { refused: "duplicate" };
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
    default:
      return null;
  }
}

/** A world as the route sends it; null when malformed. */
export function parseWorldSummary(value: unknown): WorldSummary | null {
  if (!isRecord(value)) return null;
  const { id, name, bricks, updatedAt } = value;
  if (!isId(id) || typeof name !== "string" || typeof updatedAt !== "string") return null;
  if (typeof bricks !== "number" || !Number.isSafeInteger(bricks) || bricks < 0) return null;
  return { id, name, bricks, updatedAt };
}

// ---- The relay --------------------------------------------------------------

/** A point in grid units: studs across (x, z) and plates up (y), as a brick's corner is, but fractional. */
export interface Point3 {
  x: number;
  y: number;
  z: number;
}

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
  /** Where the head looks: yaw about the vertical and pitch up from level, in radians. */
  look: { yaw: number; pitch: number };
  /** Where a Design player points, for the line drawn to it; null when nowhere. */
  aim: Point3 | null;
  /** The brick they are about to place, if any. */
  ghost: GhostBrick | null;
}

/** Guest to host. */
export type GuestMessage = { kind: "change"; change: SavedChange } | { kind: "presence"; presence: Presence };

/** Host to guests: a guest's message passed on, or the host's own, naming the player (relay peer id) it came from. */
export type HostMessage =
  | { kind: "change"; change: SavedChange; by: string }
  | { kind: "presence"; presence: Presence; by: string };

const MAX_CHARACTER = 64;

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
  const { shape, x, y, z, turn, color } = brick;
  return { shape, x, y, z, turn, color };
}

export function parsePresence(value: unknown): Presence | null {
  if (!isRecord(value)) return null;
  const { mode, character, facing, look } = value;
  if (mode !== "play" && mode !== "design") return null;
  if (typeof character !== "string" || character.length === 0 || character.length > MAX_CHARACTER) return null;
  const position = parsePoint(value.position);
  if (position === null || !isFiniteNumber(facing) || !isRecord(look)) return null;
  if (!isFiniteNumber(look.yaw) || !isFiniteNumber(look.pitch)) return null;
  const aim = value.aim === null ? null : parsePoint(value.aim);
  if (aim === null && value.aim !== null) return null;
  const ghost = value.ghost === null ? null : parseGhost(value.ghost);
  if (ghost === null && value.ghost !== null) return null;
  return { mode, character, position, facing, look: { yaw: look.yaw, pitch: look.pitch }, aim, ghost };
}

export function parseGuestMessage(value: unknown): GuestMessage | null {
  if (!isRecord(value)) return null;
  if (value.kind === "change") {
    const change = parseSavedChange(value.change);
    return change === null ? null : { kind: "change", change };
  }
  if (value.kind === "presence") {
    const presence = parsePresence(value.presence);
    return presence === null ? null : { kind: "presence", presence };
  }
  return null;
}

export function parseHostMessage(value: unknown): HostMessage | null {
  if (!isRecord(value) || typeof value.by !== "string") return null;
  const message = parseGuestMessage(value);
  return message === null ? null : { ...message, by: value.by };
}
