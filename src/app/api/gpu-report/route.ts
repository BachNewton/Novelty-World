import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/shared/lib/supabase/server-admin";

/** A report is a few dozen log lines; anything much bigger isn't one. */
const MAX_BYTES = 32_000;

/** Keeps a page's GPU report (`src/shared/lib/three/gpu-log.ts`) and answers with its number. */
export async function POST(request: NextRequest) {
  const text = await request.text();
  if (text.length > MAX_BYTES) return NextResponse.json({ error: "Too big for a report" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "That isn't JSON" }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || !("reason" in body) || typeof body.reason !== "string") {
    return NextResponse.json({ error: "A report needs a reason" }, { status: 400 });
  }
  const { data, error } = await createAdminClient()
    .from("gpu_reports")
    .insert({ reason: body.reason.slice(0, 500), user_agent: request.headers.get("user-agent") ?? "", report: body })
    .select("id")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ id: (data as { id: number }).id });
}
