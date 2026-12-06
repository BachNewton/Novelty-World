-- Build Together: shared worlds of toy bricks. Every change goes through the
-- game's route (/api/build-together) with the service role, which calls the
-- functions below; clients never write. Idempotent: safe to re-run.
--
-- A world's changes are numbered 1, 2, 3... with none skipped: each change
-- takes the world's row lock, so one world's changes are saved one at a time,
-- in the order they take the lock. The live bricks and the ground's paint are
-- kept apart from the log of changes, so loading stays fast however long the
-- log grows. Every load and change returns the world's tally, read under the
-- same lock or snapshot: its last change's number, how many bricks it holds
-- and when it last changed.

create table if not exists public.build_together_worlds (
  id text primary key default gen_random_uuid()::text,
  -- Trimmed, spaces collapsed; unique ignoring case (the index below).
  name text not null,
  -- The last change's sequence number: 0 for a new world.
  seq bigint not null default 0,
  -- How many bricks it holds, kept by the change functions for the world list.
  bricks integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists build_together_worlds_name on public.build_together_worlds (lower(name));
create index if not exists build_together_worlds_updated on public.build_together_worlds (updated_at desc);

-- The bricks in the world now. `chunk` is "cx,cz", the 32-stud column holding
-- the brick's corner stud (src/projects/build-together/world/chunks.ts). For the
-- overlap test, `columns` are the stud columns it stands on, each as one
-- number (`columnKey`), and `plates` its height: a brick fills every plate of
-- its height in each of its columns. An L-shaped corner stands on three of
-- its footprint's four.
create table if not exists public.build_together_bricks (
  world_id text not null references public.build_together_worlds (id) on delete cascade,
  id text not null,
  shape text not null,
  x integer not null,
  y integer not null,
  z integer not null,
  turn smallint not null,
  color smallint not null,
  columns bigint[] not null,
  plates smallint not null,
  chunk text not null,
  primary key (world_id, id)
);

create index if not exists build_together_bricks_chunk on public.build_together_bricks (world_id, chunk);

-- What a brick is made of beside its colour, by its number (src/projects/build-together/building/material.ts): 0 solid,
-- 1 see-through, 2 glowing. A brick placed without one is solid.
alter table public.build_together_bricks add column if not exists material smallint not null default 0;

-- The ground's paint: for each chunk with any, its 32×32 stud cells' colours,
-- one character a cell (a palette colour's code, src/projects/build-together/building/paint.ts),
-- row by row along x. A chunk never painted, or painted back to bare, has no row.
create table if not exists public.build_together_paint (
  world_id text not null references public.build_together_worlds (id) on delete cascade,
  chunk text not null,
  cells text not null check (char_length(cells) = 1024),
  primary key (world_id, chunk)
);

-- Every change ever saved, in order: the brick placed (null for a removal; one logged without a material is solid) and
-- the ids it removed, the stroke of paint, the restyle, or the piece moved. A client that missed changes reads them from here.
create table if not exists public.build_together_changes (
  world_id text not null references public.build_together_worlds (id) on delete cascade,
  seq bigint not null,
  placed jsonb,
  removed text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (world_id, seq)
);

-- A stroke of paint, as the route checked it: {"color", "size", "stamps"}. Null for a brick's change.
alter table public.build_together_changes add column if not exists paint jsonb;

-- A brick given a new colour and material where it stands: {"id", "color", "material"}. Null for every other change.
alter table public.build_together_changes add column if not exists restyle jsonb;
-- A moved piece: every brick of it where it landed, under its own id, as the route checked them; `removed` holds the
-- ids it overlapped there. Null for any other change.
alter table public.build_together_changes add column if not exists moved jsonb;

-- A brick id is placed at most once in a world, so a removed brick never comes back under its id.
create unique index if not exists build_together_changes_placed
  on public.build_together_changes (world_id, (placed ->> 'id'))
  where placed is not null;

alter table public.build_together_worlds enable row level security;
alter table public.build_together_bricks enable row level security;
alter table public.build_together_changes enable row level security;
alter table public.build_together_paint enable row level security;

-- Read-only to everyone; every write is the route's, with the service role,
-- which bypasses RLS. No insert, update or delete policy exists.
drop policy if exists "build_together_worlds read" on public.build_together_worlds;
create policy "build_together_worlds read" on public.build_together_worlds for select using (true);
drop policy if exists "build_together_bricks read" on public.build_together_bricks;
create policy "build_together_bricks read" on public.build_together_bricks for select using (true);
drop policy if exists "build_together_changes read" on public.build_together_changes;
create policy "build_together_changes read" on public.build_together_changes for select using (true);
drop policy if exists "build_together_paint read" on public.build_together_paint;
create policy "build_together_paint read" on public.build_together_paint for select using (true);

-- Places a brick: removes every brick it shares a cell with (the last change
-- wins), saves it and logs the change, under the world's next sequence number.
-- `p_brick` is the brick as the route checked it; the route also passes its
-- columns and height, its chunk, and the chunks a brick overlapping it can be in.
-- Returns {"change": <the change>, "tally": <the world's tally after it>},
-- {"duplicate": true} when the id was placed before, or null when there is no
-- such world.
create or replace function public.build_together_place(
  p_world text,
  p_brick jsonb,
  p_columns bigint[],
  p_plates integer,
  p_chunk text,
  p_reach text[]
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_seq bigint;
  v_y integer := (p_brick ->> 'y')::integer;
  v_removed text[];
  v_tally jsonb;
begin
  select seq into v_seq from build_together_worlds where id = p_world for update;
  if not found then
    return null;
  end if;
  if exists (
    select 1 from build_together_changes
    where world_id = p_world and placed is not null and placed ->> 'id' = p_brick ->> 'id'
  ) then
    return jsonb_build_object('duplicate', true);
  end if;
  v_seq := v_seq + 1;
  with gone as (
    delete from build_together_bricks b
    where b.world_id = p_world
      and b.chunk = any (p_reach)
      and b.y < v_y + p_plates and v_y < b.y + b.plates
      and b.columns && p_columns
    returning b.id
  )
  select coalesce(array_agg(gone.id order by gone.id), '{}') into v_removed from gone;
  insert into build_together_bricks (world_id, id, shape, x, y, z, turn, color, material, columns, plates, chunk)
    values (
      p_world, p_brick ->> 'id', p_brick ->> 'shape',
      (p_brick ->> 'x')::integer, v_y, (p_brick ->> 'z')::integer,
      (p_brick ->> 'turn')::smallint, (p_brick ->> 'color')::smallint,
      coalesce((p_brick ->> 'material')::smallint, 0),
      p_columns, p_plates, p_chunk
    );
  insert into build_together_changes (world_id, seq, placed, removed) values (p_world, v_seq, p_brick, v_removed);
  update build_together_worlds
    set seq = v_seq, bricks = bricks + 1 - cardinality(v_removed), updated_at = now()
    where id = p_world
    returning jsonb_build_object('seq', seq, 'bricks', bricks, 'updatedAt', updated_at) into v_tally;
  return jsonb_build_object(
    'change', jsonb_build_object('seq', v_seq, 'placed', p_brick, 'removed', to_jsonb(v_removed)),
    'tally', v_tally
  );
end;
$$;

-- Removes a brick by id. Returns {"change": <the change or null>, "tally": <the
-- world's tally after it>}: a brick already gone changes nothing and takes no
-- number. Null when there is no such world.
create or replace function public.build_together_remove(p_world text, p_id text) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_seq bigint;
  v_tally jsonb;
begin
  select seq, jsonb_build_object('seq', seq, 'bricks', bricks, 'updatedAt', updated_at)
    into v_seq, v_tally
    from build_together_worlds where id = p_world for update;
  if not found then
    return null;
  end if;
  delete from build_together_bricks where world_id = p_world and id = p_id;
  if not found then
    return jsonb_build_object('change', null, 'tally', v_tally);
  end if;
  v_seq := v_seq + 1;
  insert into build_together_changes (world_id, seq, placed, removed) values (p_world, v_seq, null, array[p_id]);
  update build_together_worlds set seq = v_seq, bricks = bricks - 1, updated_at = now() where id = p_world
    returning jsonb_build_object('seq', seq, 'bricks', bricks, 'updatedAt', updated_at) into v_tally;
  return jsonb_build_object(
    'change', jsonb_build_object('seq', v_seq, 'placed', null, 'removed', to_jsonb(array[p_id])),
    'tally', v_tally
  );
end;
$$;

-- Gives a brick a new colour and material where it stands, and logs the
-- change, under the world's next sequence number. Returns {"change": <the
-- change or null>, "tally": <the world's tally after it>}: a brick already gone,
-- or already in that colour and material, changes nothing and takes no number.
-- Null when there is no such world.
create or replace function public.build_together_restyle(
  p_world text,
  p_id text,
  p_color smallint,
  p_material smallint
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_seq bigint;
  v_restyle jsonb := jsonb_build_object('id', p_id, 'color', p_color, 'material', p_material);
  v_tally jsonb;
begin
  select seq, jsonb_build_object('seq', seq, 'bricks', bricks, 'updatedAt', updated_at)
    into v_seq, v_tally
    from build_together_worlds where id = p_world for update;
  if not found then
    return null;
  end if;
  update build_together_bricks set color = p_color, material = p_material
    where world_id = p_world and id = p_id and (color, material) is distinct from (p_color, p_material);
  if not found then
    return jsonb_build_object('change', null, 'tally', v_tally);
  end if;
  v_seq := v_seq + 1;
  insert into build_together_changes (world_id, seq, restyle) values (p_world, v_seq, v_restyle);
  update build_together_worlds set seq = v_seq, updated_at = now() where id = p_world
    returning jsonb_build_object('seq', seq, 'bricks', bricks, 'updatedAt', updated_at) into v_tally;
  return jsonb_build_object('change', jsonb_build_object('seq', v_seq, 'restyle', v_restyle), 'tally', v_tally);
end;
$$;

-- Paints the ground: sets every cell a stroke covers to its colour (the last
-- change wins each cell) and logs the stroke, under the world's next sequence
-- number. The route passes the stroke as it checked it, its colour's code
-- (`p_fill`), bare ground's (`p_bare`), and the cells it covers as runs in each
-- chunk's cells: [{"chunk": "cx,cz", "runs": [[start, length], ...]}, ...],
-- starts counted from 0. A chunk left all bare loses its row. Returns
-- {"change": <the change>, "tally": <the world's tally after it>}, or null when
-- there is no such world.
create or replace function public.build_together_paint(
  p_world text,
  p_stroke jsonb,
  p_fill text,
  p_bare text,
  p_runs jsonb
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_seq bigint;
  v_chunk record;
  v_run jsonb;
  v_cells text;
  v_tally jsonb;
begin
  select seq into v_seq from build_together_worlds where id = p_world for update;
  if not found then
    return null;
  end if;
  v_seq := v_seq + 1;
  for v_chunk in select r.chunk, r.runs from jsonb_to_recordset(p_runs) as r(chunk text, runs jsonb) loop
    select cells into v_cells from build_together_paint where world_id = p_world and chunk = v_chunk.chunk;
    if not found then
      v_cells := repeat(p_bare, 1024);
    end if;
    for v_run in select value from jsonb_array_elements(v_chunk.runs) loop
      v_cells := overlay(v_cells placing repeat(p_fill, (v_run ->> 1)::integer) from (v_run ->> 0)::integer + 1 for (v_run ->> 1)::integer);
    end loop;
    if v_cells = repeat(p_bare, 1024) then
      delete from build_together_paint where world_id = p_world and chunk = v_chunk.chunk;
    else
      insert into build_together_paint (world_id, chunk, cells) values (p_world, v_chunk.chunk, v_cells)
        on conflict (world_id, chunk) do update set cells = excluded.cells;
    end if;
  end loop;
  insert into build_together_changes (world_id, seq, paint) values (p_world, v_seq, p_stroke);
  update build_together_worlds set seq = v_seq, updated_at = now() where id = p_world
    returning jsonb_build_object('seq', seq, 'bricks', bricks, 'updatedAt', updated_at) into v_tally;
  return jsonb_build_object('change', jsonb_build_object('seq', v_seq, 'paint', p_stroke), 'tally', v_tally);
end;
$$;

-- Moves a piece, every brick of it at once: each lands where `p_moved` puts it,
-- under its own id, and every brick outside the piece that a landed brick shares
-- a cell with is removed (the last change wins), under the world's next sequence
-- number. `p_moved` is the piece as the route checked it; `p_landing` gives, for
-- each of its bricks, what the route works out for placing it:
-- [{"id", "columns", "plates", "chunk", "reach"}, ...]. A brick may change chunk.
-- Returns {"change": <the change>, "tally": <the world's tally after it>},
-- {"refused": "piece-changed"} unless every brick of the piece is in the world
-- in the shape, colour and material sent, or null when there is no such world.
create or replace function public.build_together_move(p_world text, p_moved jsonb, p_landing jsonb) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_seq bigint;
  v_ids text[];
  v_removed text[];
  v_tally jsonb;
begin
  select seq into v_seq from build_together_worlds where id = p_world for update;
  if not found then
    return null;
  end if;
  select array_agg(m ->> 'id') into v_ids from jsonb_array_elements(p_moved) m;
  if (
    select count(*) from build_together_bricks b
    join jsonb_array_elements(p_moved) m on b.id = m ->> 'id'
    where b.world_id = p_world
      and b.shape = m ->> 'shape'
      and b.color = (m ->> 'color')::smallint
      and b.material = coalesce((m ->> 'material')::smallint, 0)
  ) <> cardinality(v_ids) then
    return jsonb_build_object('refused', 'piece-changed');
  end if;
  v_seq := v_seq + 1;
  with landing as (
    select
      (m ->> 'y')::integer as y,
      (l ->> 'plates')::integer as plates,
      array(select jsonb_array_elements_text(l -> 'columns')::bigint) as columns,
      array(select jsonb_array_elements_text(l -> 'reach')) as reach
    from jsonb_array_elements(p_moved) m
    join jsonb_array_elements(p_landing) l on l ->> 'id' = m ->> 'id'
  ),
  gone as (
    delete from build_together_bricks b
    using landing l
    where b.world_id = p_world
      and not (b.id = any (v_ids))
      and b.chunk = any (l.reach)
      and b.y < l.y + l.plates and l.y < b.y + b.plates
      and b.columns && l.columns
    returning b.id
  )
  select coalesce(array_agg(distinct gone.id order by gone.id), '{}') into v_removed from gone;
  update build_together_bricks b
    set x = (m ->> 'x')::integer, y = (m ->> 'y')::integer, z = (m ->> 'z')::integer, turn = (m ->> 'turn')::smallint,
      columns = array(select jsonb_array_elements_text(l -> 'columns')::bigint),
      plates = (l ->> 'plates')::smallint,
      chunk = l ->> 'chunk'
    from jsonb_array_elements(p_moved) m
    join jsonb_array_elements(p_landing) l on l ->> 'id' = m ->> 'id'
    where b.world_id = p_world and b.id = m ->> 'id';
  insert into build_together_changes (world_id, seq, moved, removed) values (p_world, v_seq, p_moved, v_removed);
  update build_together_worlds
    set seq = v_seq, bricks = bricks - cardinality(v_removed), updated_at = now()
    where id = p_world
    returning jsonb_build_object('seq', seq, 'bricks', bricks, 'updatedAt', updated_at) into v_tally;
  return jsonb_build_object(
    'change', jsonb_build_object('seq', v_seq, 'moved', p_moved, 'removed', to_jsonb(v_removed)),
    'tally', v_tally
  );
end;
$$;

-- The bricks and the painted ground of the chunks asked for, with the world's
-- tally they were read at. One statement, so all are read at one moment. Null
-- when there is no such world.
create or replace function public.build_together_load(p_world text, p_chunks text[]) returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'tally', jsonb_build_object('seq', w.seq, 'bricks', w.bricks, 'updatedAt', w.updated_at),
    'bricks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'shape', b.shape, 'x', b.x, 'y', b.y, 'z', b.z, 'turn', b.turn, 'color', b.color, 'material', b.material
      ))
      from build_together_bricks b
      where b.world_id = w.id and b.chunk = any (p_chunks)
    ), '[]'::jsonb),
    'paint', coalesce((
      select jsonb_agg(jsonb_build_object('chunk', p.chunk, 'cells', p.cells))
      from build_together_paint p
      where p.world_id = w.id and p.chunk = any (p_chunks)
    ), '[]'::jsonb)
  )
  from build_together_worlds w
  where w.id = p_world
$$;

-- The world's head and up to `p_limit` of the changes after `p_since`, in
-- order, read at one moment. Null when there is no such world.
create or replace function public.build_together_since(p_world text, p_since bigint, p_limit integer) returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'head', w.seq,
    'changes', coalesce((
      select jsonb_agg(
        case when c.paint is not null then jsonb_build_object('seq', c.seq, 'paint', c.paint)
        when c.restyle is not null then jsonb_build_object('seq', c.seq, 'restyle', c.restyle)
        when c.moved is not null then jsonb_build_object('seq', c.seq, 'moved', c.moved, 'removed', to_jsonb(c.removed))
        else jsonb_build_object('seq', c.seq, 'placed', c.placed, 'removed', to_jsonb(c.removed)) end
        order by c.seq
      )
      from (
        select seq, placed, removed, paint, restyle, moved from build_together_changes
        where world_id = w.id and seq > p_since
        order by seq
        limit p_limit
      ) c
    ), '[]'::jsonb)
  )
  from build_together_worlds w
  where w.id = p_world
$$;

-- Deletes a world for everyone: its bricks, its paint and its log go with it, by their
-- foreign keys' cascade, in the one statement. It waits for the world's row
-- lock, so a change being saved finishes first, and a change after it finds no
-- world. Returns whether there was such a world.
create or replace function public.build_together_delete(p_world text) returns boolean
language sql
set search_path = public
as $$
  with gone as (delete from build_together_worlds where id = p_world returning id)
  select exists (select 1 from gone)
$$;

-- Only the route's service role may call them.
revoke all on function public.build_together_place(text, jsonb, bigint[], integer, text, text[]) from public, anon, authenticated;
grant execute on function public.build_together_place(text, jsonb, bigint[], integer, text, text[]) to service_role;
revoke all on function public.build_together_remove(text, text) from public, anon, authenticated;
grant execute on function public.build_together_remove(text, text) to service_role;
revoke all on function public.build_together_restyle(text, text, smallint, smallint) from public, anon, authenticated;
grant execute on function public.build_together_restyle(text, text, smallint, smallint) to service_role;
revoke all on function public.build_together_paint(text, jsonb, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.build_together_paint(text, jsonb, text, text, jsonb) to service_role;
revoke all on function public.build_together_move(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.build_together_move(text, jsonb, jsonb) to service_role;
revoke all on function public.build_together_load(text, text[]) from public, anon, authenticated;
grant execute on function public.build_together_load(text, text[]) to service_role;
revoke all on function public.build_together_since(text, bigint, integer) from public, anon, authenticated;
grant execute on function public.build_together_since(text, bigint, integer) to service_role;
revoke all on function public.build_together_delete(text) from public, anon, authenticated;
grant execute on function public.build_together_delete(text) to service_role;
