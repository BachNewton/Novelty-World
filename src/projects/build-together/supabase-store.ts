import type { createAdminClient } from "@/shared/lib/supabase/server-admin";
import { chunkOf } from "./world/chunks";
import { BARE, colorCode, strokeRuns } from "./building/paint";
import { isRecord, parseBrick, parseChunkPaint, parseSavedChange, parseWorldTally, type WorldSummary, type WorldTally } from "./protocol";
import type { WorldStore } from "./server";
import { brickColumns } from "./building/shapes";
import type { Brick } from "./building/types";
import { brickBox, chunksReaching, columnKey, isMoveChange, isPaintChange, isRestyleChange, type SavedChange } from "./world/world";

/** The world store on Supabase (`supabase/build-together.sql`), with the service role: server code only. */

type Db = ReturnType<typeof createAdminClient>;

const WORLDS = "build_together_worlds";
const WORLD_COLUMNS = "id, name, seq, bricks, updated_at";
// Postgres's unique-violation code: the name is taken.
const UNIQUE_VIOLATION = "23505";

interface WorldRow {
  id: string;
  name: string;
  seq: number;
  bricks: number;
  updated_at: string;
}

function summary(row: WorldRow): WorldSummary {
  return { id: row.id, name: row.name, seq: row.seq, bricks: row.bricks, updatedAt: row.updated_at };
}

function malformed(what: string, value: unknown): never {
  throw new Error(`Build Together: ${what} came back malformed: ${JSON.stringify(value)}`);
}

function change(value: unknown): SavedChange {
  return parseSavedChange(value) ?? malformed("a saved change", value);
}

function tally(value: unknown): WorldTally {
  return parseWorldTally(value) ?? malformed("a world's tally", value);
}

/** What the database files a brick under, worked out here: its stud columns and height for overlaps, its chunk, and the chunks a brick overlapping it can be in. */
function landing(brick: Brick) {
  const box = brickBox(brick);
  return { columns: brickColumns(brick).map((c) => columnKey(c.x, c.z)), plates: box.sy, chunk: chunkOf(brick), reach: chunksReaching(box) };
}

export function supabaseStore(db: Db): WorldStore {
  async function rpc(fn: string, args: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await db.rpc(fn, args);
    if (error) throw new Error(`Build Together: ${fn}: ${error.message}`);
    return data;
  }

  return {
    async list(limit) {
      const { data, error } = await db
        .from(WORLDS)
        .select(WORLD_COLUMNS)
        .order("updated_at", { ascending: false })
        .limit(limit)
        .returns<WorldRow[]>();
      if (error) throw new Error(`Build Together: listing worlds: ${error.message}`);
      return data.map(summary);
    },
    async create(name) {
      const { data, error } = await db.from(WORLDS).insert({ name }).select(WORLD_COLUMNS).single<WorldRow>();
      if (error?.code === UNIQUE_VIOLATION) return "taken";
      if (error) throw new Error(`Build Together: creating world ${name}: ${error.message}`);
      return summary(data);
    },
    async world(id) {
      const { data, error } = await db.from(WORLDS).select(WORLD_COLUMNS).eq("id", id).maybeSingle<WorldRow>();
      if (error) throw new Error(`Build Together: reading world ${id}: ${error.message}`);
      return data === null ? null : summary(data);
    },
    async delete(id) {
      const data = await rpc("build_together_delete", { p_world: id });
      return typeof data === "boolean" ? data : malformed("a deletion", data);
    },
    async load(world, chunks) {
      const data = await rpc("build_together_load", { p_world: world, p_chunks: chunks });
      if (data === null) return null;
      if (!isRecord(data) || !Array.isArray(data.bricks) || !Array.isArray(data.paint)) return malformed("a load", data);
      return {
        bricks: data.bricks.map((b) => parseBrick(b) ?? malformed("a brick", b)),
        paint: data.paint.map((p) => parseChunkPaint(p) ?? malformed("a chunk's paint", p)),
        tally: tally(data.tally),
      };
    },
    async since(world, seq, limit) {
      const data = await rpc("build_together_since", { p_world: world, p_since: seq, p_limit: limit });
      if (data === null) return null;
      if (!isRecord(data) || typeof data.head !== "number" || !Array.isArray(data.changes)) return malformed("a catch-up", data);
      return { head: data.head, changes: data.changes.map(change) };
    },
    async place(world, brick) {
      const { columns, plates, chunk, reach } = landing(brick);
      const data = await rpc("build_together_place", {
        p_world: world,
        p_brick: brick,
        p_columns: columns,
        p_plates: plates,
        p_chunk: chunk,
        p_reach: reach,
      });
      if (data === null) return null;
      if (!isRecord(data)) return malformed("a placing", data);
      if (data.duplicate === true) return "duplicate";
      return { change: change(data.change), tally: tally(data.tally) };
    },
    async remove(world, id) {
      const data = await rpc("build_together_remove", { p_world: world, p_id: id });
      if (data === null) return null;
      if (!isRecord(data)) return malformed("a removal", data);
      return { change: data.change === null ? null : change(data.change), tally: tally(data.tally) };
    },
    async restyle(world, id, style) {
      const data = await rpc("build_together_restyle", { p_world: world, p_id: id, p_color: style.color, p_material: style.material });
      if (data === null) return null;
      if (!isRecord(data)) return malformed("a restyle", data);
      if (data.change === null) return { change: null, tally: tally(data.tally) };
      const saved = change(data.change);
      return { change: isRestyleChange(saved) ? saved : malformed("a restyle", data), tally: tally(data.tally) };
    },
    async paint(world, stroke) {
      // The database paints the very cells the client does: each chunk's runs, worked out here.
      const runs = [...strokeRuns(stroke)].map(([chunk, chunkRuns]) => ({ chunk, runs: chunkRuns }));
      const data = await rpc("build_together_paint", {
        p_world: world,
        p_stroke: stroke,
        p_fill: colorCode(stroke.color),
        p_bare: colorCode(BARE),
        p_runs: runs,
      });
      if (data === null) return null;
      if (!isRecord(data)) return malformed("a stroke of paint", data);
      const saved = change(data.change);
      return { change: isPaintChange(saved) ? saved : malformed("a stroke of paint", data), tally: tally(data.tally) };
    },
    async move(world, bricks) {
      const data = await rpc("build_together_move", {
        p_world: world,
        p_moved: bricks,
        p_landing: bricks.map((brick) => ({ id: brick.id, ...landing(brick) })),
      });
      if (data === null) return null;
      if (!isRecord(data)) return malformed("a move", data);
      if (data.refused === "piece-changed") return "piece-changed";
      const saved = change(data.change);
      return { change: isMoveChange(saved) ? saved : malformed("a move", data), tally: tally(data.tally) };
    },
  };
}
