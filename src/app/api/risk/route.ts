import { after, NextResponse, type NextRequest } from "next/server";
import { generateRoomCode } from "@/shared/lib/peer/protocol";
import { meterServerCpu, noteCpuShare, reportServerCpu } from "@/shared/lib/server-cpu/report";
import { createAdminClient } from "@/shared/lib/supabase/server-admin";
import { ENGINE } from "@/projects/risk/play-engine";
import { parseRequest, type Response } from "@/projects/risk/online/protocol";
import { drive, handle, type ServerDeps } from "@/projects/risk/online/server";
import { botToMove } from "@/projects/risk/online/table";
import { supabaseStore } from "@/projects/risk/online/supabase-store";

// Bots play inside this function after its response has gone (`after`). A drive
// makes a bounded number of decisions, then hands on to a fresh request, so this
// is a ceiling for one drive, not a turn's time limit.
export const maxDuration = 300;

/** This route's name in the site's CPU meter, where each bot is a share of it. */
const PART = "/api/risk";

function deps(): ServerDeps {
  return {
    engine: ENGINE,
    store: supabaseStore(createAdminClient()),
    noteBotCpu: (use) => {
      for (const [bot, { cpuMs, decisions }] of use) noteCpuShare(PART, bot, cpuMs, decisions);
    },
    newId: generateRoomCode,
    newSeed: () => crypto.randomUUID(),
  };
}

/** Plays the bot seats once this response is out. When a drive runs out of decisions it
 *  nudges the route again, so the next stretch runs in a request of its own. The drive is where
 *  this route's CPU goes, so the instance reports as it ends. */
function driveAfter(server: ServerDeps, gameId: string, origin: string) {
  after(async () => {
    try {
      if ((await drive(server, gameId)) === "more") {
        await fetch(new URL("/api/risk", origin), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ op: "nudge", game: gameId }),
        });
      }
    } finally {
      await reportServerCpu(PART);
    }
  });
}

export async function POST(request: NextRequest): Promise<NextResponse<Response>> {
  meterServerCpu(PART);
  const parsed = parseRequest(await request.json());
  if (!parsed) return NextResponse.json({ ok: false, reason: "That isn't a Risk request", row: null }, { status: 400 });
  const server = deps();
  const response = await handle(server, parsed);
  if (parsed.op !== "delete" && response.row && botToMove(server.engine, response.row)) driveAfter(server, response.row.id, request.nextUrl.origin);
  return NextResponse.json(response);
}
