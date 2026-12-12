-- The server's CPU meter (src/shared/lib/server-cpu/): the CPU time the site's
-- server instances used, added up by UTC day and by the entry point that
-- reported it. The hosting plan includes only so much function CPU a month,
-- and the Server CPU tool (src/projects/server-cpu/) shows this beside it.
-- It is a reading: nothing reads it to change what the site does.
-- Idempotent: safe to re-run.

create table if not exists public.server_cpu (
  day date not null,
  -- The entry point the CPU is attributed to: a route's path, 'pages' for
  -- page rendering, 'proxy'.
  part text not null,
  -- '' for the part's whole. Anything else names a share of the part's CPU
  -- that its own code measured (a bot, within Risk's route): it is inside the
  -- part's whole, so a total sums only the rows whose share is ''.
  share text not null default '',
  cpu_ms double precision not null default 0,
  -- How many times it was counted: a part's reports, a share's own events.
  events integer not null default 0,
  primary key (day, part, share)
);

alter table public.server_cpu enable row level security;

-- Everyone reads; only server code writes, with the service role, which
-- bypasses RLS, through server_cpu_add below.
drop policy if exists "server_cpu read" on public.server_cpu;
create policy "server_cpu read"
  on public.server_cpu for select
  using (true);

-- Adds an instance's use, a list of {"part", "share", "cpu_ms", "events"}
-- naming each part and share once, to today's totals. The increment is in
-- place, so instances that report at once all count.
create or replace function public.server_cpu_add(p_use jsonb) returns void
language sql
set search_path = public
as $$
  insert into public.server_cpu as held (day, part, share, cpu_ms, events)
    select (now() at time zone 'utc')::date, used.part, used.share, used.cpu_ms, used.events
    from jsonb_to_recordset(p_use) as used(part text, share text, cpu_ms double precision, events integer)
  on conflict (day, part, share) do update
    set cpu_ms = held.cpu_ms + excluded.cpu_ms,
        events = held.events + excluded.events;
$$;

revoke all on function public.server_cpu_add(jsonb) from public, anon, authenticated;
grant execute on function public.server_cpu_add(jsonb) to service_role;
