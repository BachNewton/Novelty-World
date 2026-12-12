import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/shared/lib/supabase/server-admin";
import { createMemoryStore } from "@/projects/build-together/memory-store";
import { parseRequest } from "@/projects/build-together/protocol";
import { handle, type WorldStore } from "@/projects/build-together/server";
import { supabaseStore } from "@/projects/build-together/supabase-store";
import { meterServerCpu } from "@/shared/lib/server-cpu/report";

/**
 * `BUILD_TOGETHER_STORE=memory` keeps worlds in this server's memory instead
 * of Supabase: e2e runs set it (playwright.config.ts), so no test reaches the
 * database. The store lives on `globalThis` so a dev server's module reloads
 * keep it.
 */
const STORE_ENV = "BUILD_TOGETHER_STORE";

const memory = globalThis as typeof globalThis & { buildTogetherMemoryStore?: WorldStore };

function store(): WorldStore {
  const kind = process.env[STORE_ENV];
  if (kind === undefined) return supabaseStore(createAdminClient());
  if (kind !== "memory") throw new Error(`${STORE_ENV}=${kind} is not "memory"`);
  if (process.env.VERCEL !== undefined) throw new Error(`${STORE_ENV}=memory would lose every world on Vercel`);
  memory.buildTogetherMemoryStore ??= createMemoryStore();
  return memory.buildTogetherMemoryStore;
}

export async function POST(request: NextRequest) {
  meterServerCpu("/api/build-together");
  const parsed = parseRequest(await request.json().catch(() => null));
  if (parsed === null) return NextResponse.json({ error: "That isn't a Build Together request" }, { status: 400 });
  const { status, body } = await handle(store(), parsed);
  return NextResponse.json(body, { status });
}
