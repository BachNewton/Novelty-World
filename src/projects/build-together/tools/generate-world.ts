// Builds a big world for measuring how Build Together copes with one, in the real database: a seeded city of
// bricks (`city.ts`), checked against the game's own rules in memory, then saved through the database's own
// `build_together_place`, called inside the database brick by brick in generation order, so every brick takes its
// sequence number, its change-log row and its overlap check exactly as one placed through the route does.
//
//   npx tsx src/projects/build-together/tools/generate-world.ts plan   [--bricks N] [--seed S]
//   npx tsx src/projects/build-together/tools/generate-world.ts size
//   npx tsx src/projects/build-together/tools/generate-world.ts write  [--bricks N] [--seed S] [--name NAME]
//   npx tsx src/projects/build-together/tools/generate-world.ts verify [--bricks N] [--seed S] [--name NAME]
//   npx tsx src/projects/build-together/tools/generate-world.ts delete [--bricks N] [--name NAME]
//   npx tsx src/projects/build-together/tools/generate-world.ts floating [--bricks N] [--name NAME | --world ID]
//
// `plan` builds the city in memory and reports it, touching nothing. `size` reports the database's size and the
// game's tables'. `write` makes the world (named "Stress test 50k" for 50,000 bricks by default) and places every
// brick, in batches that each commit whole; run again after a failure, it resumes, since a brick id placed before is
// refused as a duplicate and skipped. A placement that removed anything (an overlap) stops the batch and rolls it
// back. `verify` loads chunks through `build_together_load` and holds them, the tally and the log to the city.
// `delete` deletes the world through `build_together_delete`, as the lobby does. `floating` reads any world's bricks
// (by name, or by id with `--world`), changing nothing, and reports those not connected to the ground; `verify` ends
// with it too.
//
// It reaches the database with `psql` on the aws-1-eu-north-1 pooler, keyed by `.env.local`.

/* eslint-disable security/detect-non-literal-fs-filename -- a tool writing its own batch file to the system's temp folder */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chunkOf, chunksAround, type ChunkKey } from "../world/chunks";
import { normalizeWorldName, parseBrick } from "../protocol";
import { brickColumns, type ShapeId } from "../building/shapes";
import type { Brick } from "../building/types";
import { VIEW_DISTANCE } from "../world/view";
import { floating } from "../building/studs";
import { brickBox, chunksReaching, columnKey, SpatialIndex } from "../world/world";
import { buildCity } from "./city";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
/** Bricks placed in one transaction. */
const BATCH = 2000;

const [command = "plan", ...rest] = process.argv.slice(2);
const flags: Partial<Record<string, string>> = Object.fromEntries(rest.flatMap((a, i) => (a.startsWith("--") ? [[a.slice(2), rest[i + 1]]] : [])));
const count = Number(flags.bricks ?? 50_000);
const seed = Number(flags.seed ?? 1);
const scale = count >= 1_000_000 && count % 1_000_000 === 0 ? `${count / 1_000_000}M` : `${Math.round(count / 1000)}k`;
const name: string = normalizeWorldName(flags.name ?? `Stress test ${scale}`) ?? fail("generate-world: bad --name");
if (!Number.isInteger(count) || count <= 0 || !Number.isInteger(seed)) fail("generate-world: bad --bricks or --seed");

function fail(message: string): never {
  throw new Error(message);
}

/** Runs SQL through psql, with psql's own variables (`:'name'`), and returns its unaligned output, or shows it as it comes with `progress`. */
function psql(sql: string, vars: Record<string, string> = {}, progress = false): string {
  process.loadEnvFile(join(ROOT, ".env.local"));
  const ref = process.env.SUPABASE_PROJECT_REF;
  const password = process.env.SUPABASE_DB_PASSWORD;
  if (ref === undefined || password === undefined) throw new Error("generate-world: .env.local has no SUPABASE_PROJECT_REF or SUPABASE_DB_PASSWORD");
  const url = `postgresql://postgres.${ref}@aws-1-eu-north-1.pooler.supabase.com:5432/postgres`;
  const args = [url, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", ...Object.entries(vars).flatMap(([k, v]) => ["-v", `${k}=${v}`])];
  const options = { input: sql, env: { ...process.env, PGPASSWORD: password }, maxBuffer: 1 << 30 };
  if (progress) {
    execFileSync("psql", args, { ...options, stdio: ["pipe", "inherit", "inherit"] });
    return "";
  }
  return execFileSync("psql", args, { ...options, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"] }).trim();
}

/** The world's id and tally, or null when there is no world of that name. */
function findWorld(): { id: string; seq: number; bricks: number } | null {
  const row = psql("select id || '|' || seq || '|' || bricks from build_together_worlds where lower(name) = lower(:'name');", { name });
  if (row === "") return null;
  const [id, seq, bricks] = row.split("|");
  return { id, seq: Number(seq), bricks: Number(bricks) };
}

function city() {
  const started = performance.now();
  const built = buildCity(count, seed);
  console.log(`Built ${built.bricks.length} bricks from seed ${seed} in ${((performance.now() - started) / 1000).toFixed(1)} s (context only); the rules left out ${built.refused.overlap} overlapping and ${built.refused.floating} floating.`);
  return built.bricks;
}

function report(bricks: Brick[]): void {
  const shapes = new Map<ShapeId, number>();
  const chunks = new Map<ChunkKey, number>();
  let top = 0;
  let reach = 0;
  for (const b of bricks) {
    shapes.set(b.shape, (shapes.get(b.shape) ?? 0) + 1);
    const key = chunkOf(b);
    chunks.set(key, (chunks.get(key) ?? 0) + 1);
    top = Math.max(top, b.y + brickBox(b).sy);
    reach = Math.max(reach, Math.abs(b.x), Math.abs(b.z));
  }
  console.log(`\nBy shape (${shapes.size} of the kit's shapes):`);
  for (const [shape, n] of [...shapes].sort((a, b) => b[1] - a[1])) console.log(`  ${shape.padEnd(42)} ${n}`);
  const sorted = [...chunks].sort((a, b) => b[1] - a[1]);
  console.log(`\n${chunks.size} chunks hold bricks; the densest: ${sorted.slice(0, 5).map(([k, n]) => `${k} (${n})`).join(", ")}`);
  console.log(`Reaches ${reach} studs from the middle along an axis, and ${top} plates up.`);
  const around = (x: number, z: number) => {
    const keys = chunksAround({ x, z }, VIEW_DISTANCE.start);
    return { chunks: keys.length, bricks: keys.reduce((sum, k) => sum + (chunks.get(k) ?? 0), 0) };
  };
  const [densest] = sorted[0][0].split(",").map(Number);
  console.log(`Held round the middle: ${JSON.stringify(around(0, 0))}; round the densest chunk (x ${densest * 32 + 16}): ${JSON.stringify(around(densest * 32 + 16, Number(sorted[0][0].split(",")[1]) * 32 + 16))}`);
  for (const r of [160, 240, 320, 400, 480]) console.log(`  round (${r}, 0): ${JSON.stringify(around(r, 0))}`);
}

/** A brick as the route passes it to `build_together_place`. */
function placing(b: Brick) {
  const box = brickBox(b);
  return { brick: { id: b.id, shape: b.shape, x: b.x, y: b.y, z: b.z, turn: b.turn, color: b.color }, columns: brickColumns(b).map((col) => columnKey(col.x, col.z)), plates: box.sy, chunk: chunkOf(b), reach: chunksReaching(box) };
}

function write(bricks: Brick[]): void {
  for (const b of bricks) if (parseBrick(b) === null) throw new Error(`generate-world: the route would refuse ${JSON.stringify(b)}`);
  let world = findWorld();
  if (world === null) {
    psql("insert into build_together_worlds (name) values (:'name');", { name });
    world = findWorld();
    if (world === null) throw new Error("generate-world: the world wasn't made");
    console.log(`Made the world ${name}: ${world.id}`);
  } else console.log(`Resuming the world ${name} (${world.id}) at ${world.bricks} bricks, change ${world.seq}`);
  const dir = mkdtempSync(join(tmpdir(), "bt-world-"));
  try {
    const file = join(dir, "place.sql");
    const parts = ["set statement_timeout = 0;"];
    for (let from = 0; from < bricks.length; from += BATCH) {
      const batch = JSON.stringify(bricks.slice(from, from + BATCH).map(placing));
      parts.push(`do $place$
declare
  v_item jsonb;
  v_done jsonb;
begin
  for v_item in select value from jsonb_array_elements($json$${batch}$json$::jsonb) with ordinality as e(value, n) order by n loop
    v_done := build_together_place(
      '${world.id}', v_item -> 'brick',
      array(select jsonb_array_elements_text(v_item -> 'columns'))::bigint[], (v_item ->> 'plates')::integer,
      v_item ->> 'chunk', array(select jsonb_array_elements_text(v_item -> 'reach'))
    );
    if v_done is null then raise exception 'no such world'; end if;
    if v_done ? 'duplicate' then continue; end if;
    if jsonb_array_length(v_done -> 'change' -> 'removed') > 0 then
      raise exception 'brick % overlapped %', v_item -> 'brick' ->> 'id', v_done -> 'change' -> 'removed';
    end if;
  end loop;
end
$place$;
\\echo ${Math.min(from + BATCH, bricks.length)} of ${bricks.length}`);
    }
    writeFileSync(file, parts.join("\n"));
    const started = performance.now();
    psql(`\\i '${file.replaceAll("\\", "/")}'`, {}, true);
    console.log(`Placed in ${((performance.now() - started) / 1000).toFixed(0)} s (context only)`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function verify(bricks: Brick[]): void {
  const world = findWorld();
  if (world === null) throw new Error(`generate-world: no world ${name}`);
  const problems: string[] = [];
  if (world.seq !== bricks.length || world.bricks !== bricks.length) problems.push(`tally is change ${world.seq} and ${world.bricks} bricks, not ${bricks.length}`);
  const [logged, first, last, removing] = psql(
    "select count(*) || '|' || min(seq) || '|' || max(seq) || '|' || count(*) filter (where cardinality(removed) > 0) from build_together_changes where world_id = :'id';",
    { id: world.id },
  ).split("|").map(Number);
  if (logged !== bricks.length || first !== 1 || last !== bricks.length || removing !== 0) problems.push(`the log holds ${logged} changes, ${first} to ${last}, ${removing} removing`);
  const byChunk = new Map<ChunkKey, Brick[]>();
  for (const b of bricks) byChunk.set(chunkOf(b), [...(byChunk.get(chunkOf(b)) ?? []), b]);
  const densest = [...byChunk].sort((a, b) => b[1].length - a[1].length)[0][0];
  const furthest = [...byChunk.keys()].sort((a, b) => Math.hypot(...b.split(",").map(Number)) - Math.hypot(...a.split(",").map(Number)))[0];
  const asked = [...new Set(["0,0", "-1,0", "0,-1", "-1,-1", densest, furthest, "500,500"])];
  const loaded = JSON.parse(psql("select build_together_load(:'id', string_to_array(:'chunks', ';'));", { id: world.id, chunks: asked.join(";") })) as { bricks: unknown[]; tally: { seq: number; bricks: number } };
  const want = new Map(asked.flatMap((k) => byChunk.get(k) ?? []).map((b) => [b.id, b]));
  if (loaded.tally.seq !== bricks.length || loaded.tally.bricks !== bricks.length) problems.push(`the load's tally is ${JSON.stringify(loaded.tally)}`);
  if (loaded.bricks.length !== want.size) problems.push(`the load returned ${loaded.bricks.length} bricks of ${want.size}`);
  for (const raw of loaded.bricks) {
    const got = parseBrick(raw);
    const expected = got === null ? undefined : want.get(got.id);
    if (got === null || expected === undefined || JSON.stringify(got) !== JSON.stringify({ ...expected })) problems.push(`loaded ${JSON.stringify(raw)}, not as generated`);
  }
  console.log(`Loaded chunks ${asked.join(" ")} through build_together_load: ${loaded.bricks.length} bricks, tally ${JSON.stringify(loaded.tally)}`);
  if (problems.length > 0) throw new Error(`generate-world: ${name} doesn't match:\n${problems.slice(0, 20).join("\n")}`);
  console.log(`Verified ${name} (${world.id}): ${bricks.length} bricks, changes 1 to ${bricks.length} with none removing, and the loaded chunks brick for brick.`);
  reportFloating(world.id);
}

/** Reports the bricks of the world `id` not connected to the ground, reading it whole and changing nothing. */
function reportFloating(id: string): void {
  const rows = JSON.parse(
    psql("select coalesce(json_agg(to_jsonb(b) - 'world_id' - 'columns' - 'plates' - 'chunk'), '[]') from build_together_bricks b where world_id = :'id';", { id }),
  ) as unknown[];
  const index = new SpatialIndex();
  const bricks = rows.map((raw) => parseBrick(raw) ?? fail(`generate-world: the world holds a malformed brick ${JSON.stringify(raw)}`));
  for (const b of bricks) index.add(b);
  const found = floating(bricks, (box) => index.inBox(box));
  console.log(`${found.length} of ${bricks.length} bricks in ${id} are not connected to the ground.`);
  for (const b of found.slice(0, 20)) console.log(`  ${b.id} ${b.shape} at x ${b.x}, y ${b.y}, z ${b.z}`);
}

function size(): void {
  console.log(
    psql(`select 'database ' || pg_size_pretty(pg_database_size(current_database())) || ' (' || pg_database_size(current_database()) || ' bytes)';
select rpad(c.relname, 24) || ' rows ' || lpad(c.reltuples::bigint::text, 9) || '  total ' || lpad(pg_total_relation_size(c.oid)::text, 11) || '  heap ' || lpad(pg_relation_size(c.oid)::text, 11) || '  toast ' || lpad(coalesce(pg_total_relation_size(nullif(c.reltoastrelid, 0)), 0)::text, 9) || '  indexes ' || lpad(pg_indexes_size(c.oid)::text, 11)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'build_together%' order by c.relname;
select rpad(i.relname, 40) || lpad(pg_relation_size(i.oid)::text, 11)
  from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class t on t.oid = x.indrelid
  where t.relname like 'build_together%' order by t.relname, i.relname;`),
  );
}

switch (command) {
  case "plan":
    report(city());
    break;
  case "size":
    size();
    break;
  case "write": {
    const bricks = city();
    write(bricks);
    verify(bricks);
    break;
  }
  case "verify":
    verify(city());
    break;
  case "delete": {
    const world = findWorld();
    if (world === null) throw new Error(`generate-world: no world ${name}`);
    console.log(`Deleted ${name} (${world.id}): ${psql("select build_together_delete(:'id');", { id: world.id })}`);
    break;
  }
  case "floating":
    reportFloating(flags.world ?? findWorld()?.id ?? fail(`generate-world: no world ${name}`));
    break;
  default:
    throw new Error(`generate-world: no command ${command}; plan, size, write, verify, delete or floating`);
}
