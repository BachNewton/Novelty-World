import {
  API_PATH,
  isRecord,
  parseBrick,
  parseChunkPaint,
  parseSavedChange,
  parseWorldSummary,
  parseWorldTally,
  type ChangeResponse,
  type LoadResponse,
  type Request,
  type SinceResponse,
  type WorldSummary,
} from "../protocol";
import type { SavedChange } from "./world";

/**
 * The game's route as the browser calls it. Everything here is the route's
 * own reply, so a reply that doesn't parse is a bug and throws.
 */

export interface ApiReply {
  status: number;
  body: unknown;
}

/** How a request reaches the route: `fetch` in the browser; a tool can call the route's handler directly. */
export type WorldApi = (request: Request) => Promise<ApiReply>;

export const fetchApi: WorldApi = async (request) => {
  const response = await fetch(API_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  return { status: response.status, body: await response.json() };
};

/** The route answered with an error: its status and message. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function fail(request: Request, reply: ApiReply): never {
  const message = isRecord(reply.body) && typeof reply.body.error === "string" ? reply.body.error : JSON.stringify(reply.body);
  throw new ApiError(reply.status, `build together: ${request.op} failed (${reply.status}): ${message}`);
}

function malformed(request: Request, body: unknown): never {
  throw new Error(`build together: the reply to ${request.op} is malformed: ${JSON.stringify(body)}`);
}

async function call(api: WorldApi, request: Request, ok: (status: number) => boolean = (s) => s === 200): Promise<ApiReply> {
  const reply = await api(request);
  if (!ok(reply.status)) fail(request, reply);
  return reply;
}

function summaryOf(request: Request, value: unknown): WorldSummary {
  return parseWorldSummary(value) ?? malformed(request, value);
}

function changeOf(request: Request, value: unknown): SavedChange {
  return parseSavedChange(value) ?? malformed(request, value);
}

/** The worlds to join, most recently changed first. */
export async function listWorlds(api: WorldApi = fetchApi): Promise<WorldSummary[]> {
  const request: Request = { op: "list" };
  const { body } = await call(api, request);
  if (!isRecord(body) || !Array.isArray(body.worlds)) return malformed(request, body);
  return body.worlds.map((w) => summaryOf(request, w));
}

/** A new world, or "taken" when a world has that name already (ignoring case). Check the name with `normalizeWorldName` first. */
export async function createWorld(name: string, api: WorldApi = fetchApi): Promise<WorldSummary | "taken"> {
  const request: Request = { op: "create", name };
  const { status, body } = await call(api, request, (s) => s === 200 || s === 409);
  if (status === 409) return "taken";
  return isRecord(body) ? summaryOf(request, body.world) : malformed(request, body);
}

/** A world by its id, or null when there is none. */
export async function findWorld(id: string, api: WorldApi = fetchApi): Promise<WorldSummary | null> {
  const request: Request = { op: "world", world: id };
  const { status, body } = await call(api, request, (s) => s === 200 || s === 404);
  if (status === 404) return null;
  return isRecord(body) ? summaryOf(request, body.world) : malformed(request, body);
}

/** Deletes a world for everyone; false when it was already gone. */
export async function deleteWorld(id: string, api: WorldApi = fetchApi): Promise<boolean> {
  const request: Request = { op: "delete", world: id };
  const { body } = await call(api, request);
  return isRecord(body) && typeof body.deleted === "boolean" ? body.deleted : malformed(request, body);
}

/** True for the route's answer that a world isn't there: it was deleted, or never was. */
export function isNoWorld(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

export async function loadChunks(api: WorldApi, world: string, chunks: string[]): Promise<LoadResponse> {
  const request: Request = { op: "load", world, chunks };
  const { body } = await call(api, request);
  if (!isRecord(body) || !Array.isArray(body.bricks) || !Array.isArray(body.paint)) return malformed(request, body);
  return {
    bricks: body.bricks.map((b) => parseBrick(b) ?? malformed(request, b)),
    paint: body.paint.map((p) => parseChunkPaint(p) ?? malformed(request, p)),
    tally: parseWorldTally(body.tally) ?? malformed(request, body),
  };
}

export async function changesSince(api: WorldApi, world: string, seq: number): Promise<SinceResponse> {
  const request: Request = { op: "since", world, seq };
  const { body } = await call(api, request);
  if (!isRecord(body) || typeof body.head !== "number") return malformed(request, body);
  if (body.reload === true) return { head: body.head, reload: true };
  if (!Array.isArray(body.changes)) return malformed(request, body);
  return { head: body.head, changes: body.changes.map((c) => changeOf(request, c)) };
}

/** Places, removes or restyles a brick, paints the ground or moves a piece. A refusal (409) is an answer, not an error. */
export async function sendChange(
  api: WorldApi,
  request: Extract<Request, { op: "place" | "remove" | "restyle" | "paint" | "move" }>,
): Promise<ChangeResponse> {
  const { status, body } = await call(api, request, (s) => s === 200 || s === 409);
  if (status === 409) {
    const refused = isRecord(body) ? body.refused : null;
    return refused === "duplicate" || refused === "piece-changed" ? { refused } : malformed(request, body);
  }
  const tally = isRecord(body) ? parseWorldTally(body.tally) : null;
  if (!isRecord(body) || tally === null) return malformed(request, body);
  return { change: body.change === null ? null : changeOf(request, body.change), tally };
}
