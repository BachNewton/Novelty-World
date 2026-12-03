import type { createAdminClient } from "@/shared/lib/supabase/server-admin";
import { isRecord, parseBrick, parseSavedChange, type WorldSummary } from "./protocol";
import type { WorldStore } from "./server";
import { brickColumns } from "./shapes";
import { brickBox, chunkOf, chunksReaching, columnKey, type SavedChange } from "./world";

/** The world store on Supabase (`supabase/build-together.sql`), with the service role: server code only. */

type Db = ReturnType<typeof createAdminClient>;

const WORLDS = "build_together_worlds";
const WORLD_COLUMNS = "id, name, bricks, updated_at";
// Postgres's unique-violation code: the name is taken.
const UNIQUE_VIOLATION = "23505";

interface WorldRow {
  id: string;
  name: string;
  bricks: number;
  updated_at: string;
}

function summary(row: WorldRow): WorldSummary {
  return { id: row.id, name: row.name, bricks: row.bricks, updatedAt: row.updated_at };
}

function malformed(what: string, value: unknown): never {
  throw new Error(`Build Together: ${what} came back malformed: ${JSON.stringify(value)}`);
}

function change(value: unknown): SavedChange {
  return parseSavedChange(value) ?? malformed("a saved change", value);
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
    async load(world, chunks) {
      const data = await rpc("build_together_load", { p_world: world, p_chunks: chunks });
      if (data === null) return null;
      if (!isRecord(data) || typeof data.seq !== "number" || !Array.isArray(data.bricks)) return malformed("a load", data);
      return { seq: data.seq, bricks: data.bricks.map((b) => parseBrick(b) ?? malformed("a brick", b)) };
    },
    async since(world, seq, limit) {
      const data = await rpc("build_together_since", { p_world: world, p_since: seq, p_limit: limit });
      if (data === null) return null;
      if (!isRecord(data) || typeof data.head !== "number" || !Array.isArray(data.changes)) return malformed("a catch-up", data);
      return { head: data.head, changes: data.changes.map(change) };
    },
    async place(world, brick) {
      const box = brickBox(brick);
      const data = await rpc("build_together_place", {
        p_world: world,
        p_brick: brick,
        p_columns: brickColumns(brick).map((c) => columnKey(c.x, c.z)),
        p_plates: box.sy,
        p_chunk: chunkOf(brick),
        p_reach: chunksReaching(box),
      });
      if (data === null) return null;
      if (isRecord(data) && data.duplicate === true) return "duplicate";
      return change(data);
    },
    async remove(world, id) {
      const data = await rpc("build_together_remove", { p_world: world, p_id: id });
      if (data === null) return null;
      if (!isRecord(data) || typeof data.head !== "number") return malformed("a removal", data);
      return { change: data.change === null ? null : change(data.change), head: data.head };
    },
  };
}
