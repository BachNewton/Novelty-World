-- GPU reports: what a page's renderers went through (started, lost, refused), sent by the page itself when its 3D
-- fails or its graphics are lost, so a failure on a device nobody can debug from (a console, a phone) can be read
-- here. Written only by /api/gpu-report. Idempotent: safe to re-run.

create table if not exists public.gpu_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  reason text not null,
  user_agent text not null,
  report jsonb not null
);

alter table public.gpu_reports enable row level security;

-- Every write goes through the route with the service role, which bypasses RLS. No policy exists, so the table is
-- closed to everyone else; reports are read with psql.
