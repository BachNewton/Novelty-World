import {
  CATCH_UP_LIMIT,
  WORLD_LIST_LIMIT,
  type ChangeResponse,
  type CreateResponse,
  type DeleteResponse,
  type ErrorResponse,
  type ListResponse,
  type LoadResponse,
  type Request,
  type SinceResponse,
  type WorldResponse,
  type WorldSummary,
  type WorldTally,
} from "./protocol";
import type { ChunkKey } from "./world/chunks";
import type { Stroke } from "./building/paint";
import type { Brick } from "./building/types";
import type { MoveChange, PaintChange, RestyleChange, SavedChange, Style } from "./world/world";

/**
 * Where worlds are kept, as the route sees it: Supabase in production
 * (`supabase-store.ts`), memory in e2e runs (`memory-store.ts`). Every change
 * to one world is taken one at a time and given the world's next sequence
 * number, with no number skipped; a placed brick removes every brick it
 * overlaps, a moved piece every brick outside it that it overlaps where it
 * lands, a restyle gives a brick its colour and material where it stands, and a
 * stroke of paint sets every cell of the ground it covers. Every
 * load and change comes with the world's tally read at the same moment.
 */
export interface WorldStore {
  list(limit: number): Promise<WorldSummary[]>;
  /** "taken" when another world has the name, ignoring case. */
  create(name: string): Promise<WorldSummary | "taken">;
  world(id: string): Promise<WorldSummary | null>;
  /** Deletes the world, its bricks and its log at once; false when there was no such world. */
  delete(id: string): Promise<boolean>;
  /** The bricks and painted ground of `chunks` and the world's tally, as of one moment. */
  load(world: string, chunks: ChunkKey[]): Promise<LoadResponse | null>;
  /** The world's head, and up to `limit` of the changes after `seq`, in order. */
  since(world: string, seq: number, limit: number): Promise<{ head: number; changes: SavedChange[] } | null>;
  /** "duplicate" when a brick with this id was placed in the world before. */
  place(world: string, brick: Brick): Promise<{ change: SavedChange; tally: WorldTally } | "duplicate" | null>;
  /** The change, or null when the brick was not there, beside the world's tally after it. */
  remove(world: string, id: string): Promise<{ change: SavedChange | null; tally: WorldTally } | null>;
  /** The change, or null when the brick was not there or already had the style, beside the world's tally after it. */
  restyle(world: string, id: string, style: Style): Promise<{ change: RestyleChange | null; tally: WorldTally } | null>;
  paint(world: string, stroke: Stroke): Promise<{ change: PaintChange; tally: WorldTally } | null>;
  /**
   * Moves a piece, every brick at once: `bricks` are where they land, under their own ids. "piece-changed" when any
   * of them isn't in the world, or is there in another shape, colour or material.
   */
  move(world: string, bricks: Brick[]): Promise<{ change: MoveChange; tally: WorldTally } | "piece-changed" | null>;
}

export type Reply =
  | ListResponse
  | CreateResponse
  | WorldResponse
  | DeleteResponse
  | LoadResponse
  | SinceResponse
  | ChangeResponse
  | ErrorResponse;

const NO_WORLD = { status: 404, body: { error: "No such world" } } as const;

/** The route's answer to a well-formed request: an HTTP status and its body. */
export async function handle(store: WorldStore, request: Request): Promise<{ status: number; body: Reply }> {
  switch (request.op) {
    case "list":
      return { status: 200, body: { worlds: await store.list(WORLD_LIST_LIMIT) } };
    case "create": {
      const world = await store.create(request.name);
      return world === "taken" ? { status: 409, body: { refused: "taken" } } : { status: 200, body: { world } };
    }
    case "world": {
      const world = await store.world(request.world);
      return world === null ? NO_WORLD : { status: 200, body: { world } };
    }
    case "delete":
      return { status: 200, body: { deleted: await store.delete(request.world) } };
    case "load": {
      const loaded = await store.load(request.world, request.chunks);
      return loaded === null ? NO_WORLD : { status: 200, body: loaded };
    }
    case "since": {
      const found = await store.since(request.world, request.seq, CATCH_UP_LIMIT);
      if (found === null) return NO_WORLD;
      if (request.seq > found.head) return { status: 400, body: { error: "That is past the world's last change" } };
      if (found.head - request.seq > CATCH_UP_LIMIT) return { status: 200, body: { head: found.head, reload: true } };
      return { status: 200, body: found };
    }
    case "place": {
      const placed = await store.place(request.world, request.brick);
      if (placed === null) return NO_WORLD;
      if (placed === "duplicate") return { status: 409, body: { refused: "duplicate" } };
      return { status: 200, body: placed };
    }
    case "remove": {
      const removed = await store.remove(request.world, request.id);
      return removed === null ? NO_WORLD : { status: 200, body: removed };
    }
    case "restyle": {
      const restyled = await store.restyle(request.world, request.id, request.style);
      return restyled === null ? NO_WORLD : { status: 200, body: restyled };
    }
    case "paint": {
      const painted = await store.paint(request.world, request.stroke);
      return painted === null ? NO_WORLD : { status: 200, body: painted };
    }
    case "move": {
      const moved = await store.move(request.world, request.bricks);
      if (moved === null) return NO_WORLD;
      if (moved === "piece-changed") return { status: 409, body: { refused: "piece-changed" } };
      return { status: 200, body: moved };
    }
  }
}
