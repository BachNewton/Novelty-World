-- Build Together: shared worlds of toy bricks. Every change goes through the
-- game's route (/api/build-together) with the service role, which calls the
-- functions below; clients never write. Idempotent: safe to re-run.
--
-- A world's changes are numbered 1, 2, 3... with none skipped: each change
-- takes the world's row lock, so one world's changes are saved one at a time,
-- in the order they take the lock. The live bricks are kept apart from the log
-- of changes, so loading stays fast however long the log grows. Every load and
-- change returns the world's tally, read under the same lock or snapshot: its
-- last change's number, how many bricks it holds and when it last changed.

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
-- the brick's corner stud (src/projects/build-together/world.ts). For the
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

-- Every change ever saved, in order: the brick placed (null for a removal) and
-- the ids it removed. A client that missed changes reads them from here.
create table if not exists public.build_together_changes (
  world_id text not null references public.build_together_worlds (id) on delete cascade,
  seq bigint not null,
  placed jsonb,
  removed text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (world_id, seq)
);

-- A brick id is placed at most once in a world, so a removed brick never comes back under its id.
create unique index if not exists build_together_changes_placed
  on public.build_together_changes (world_id, (placed ->> 'id'))
  where placed is not null;

alter table public.build_together_worlds enable row level security;
alter table public.build_together_bricks enable row level security;
alter table public.build_together_changes enable row level security;

-- Read-only to everyone; every write is the route's, with the service role,
-- which bypasses RLS. No insert, update or delete policy exists.
drop policy if exists "build_together_worlds read" on public.build_together_worlds;
create policy "build_together_worlds read" on public.build_together_worlds for select using (true);
drop policy if exists "build_together_bricks read" on public.build_together_bricks;
create policy "build_together_bricks read" on public.build_together_bricks for select using (true);
drop policy if exists "build_together_changes read" on public.build_together_changes;
create policy "build_together_changes read" on public.build_together_changes for select using (true);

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
  insert into build_together_bricks (world_id, id, shape, x, y, z, turn, color, columns, plates, chunk)
    values (
      p_world, p_brick ->> 'id', p_brick ->> 'shape',
      (p_brick ->> 'x')::integer, v_y, (p_brick ->> 'z')::integer,
      (p_brick ->> 'turn')::smallint, (p_brick ->> 'color')::smallint,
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

-- The bricks of the chunks asked for, with the world's tally they were read
-- at. One statement, so both are read at one moment. Null when there is no
-- such world.
create or replace function public.build_together_load(p_world text, p_chunks text[]) returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'tally', jsonb_build_object('seq', w.seq, 'bricks', w.bricks, 'updatedAt', w.updated_at),
    'bricks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'shape', b.shape, 'x', b.x, 'y', b.y, 'z', b.z, 'turn', b.turn, 'color', b.color
      ))
      from build_together_bricks b
      where b.world_id = w.id and b.chunk = any (p_chunks)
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
      select jsonb_agg(jsonb_build_object('seq', c.seq, 'placed', c.placed, 'removed', to_jsonb(c.removed)) order by c.seq)
      from (
        select seq, placed, removed from build_together_changes
        where world_id = w.id and seq > p_since
        order by seq
        limit p_limit
      ) c
    ), '[]'::jsonb)
  )
  from build_together_worlds w
  where w.id = p_world
$$;

-- Deletes a world for everyone: its bricks and its log go with it, by their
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
revoke all on function public.build_together_load(text, text[]) from public, anon, authenticated;
grant execute on function public.build_together_load(text, text[]) to service_role;
revoke all on function public.build_together_since(text, bigint, integer) from public, anon, authenticated;
grant execute on function public.build_together_since(text, bigint, integer) to service_role;
revoke all on function public.build_together_delete(text) from public, anon, authenticated;
grant execute on function public.build_together_delete(text) to service_role;
