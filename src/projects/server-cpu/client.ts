"use client";

import { createClient } from "@/shared/lib/supabase/client";
import type { ServerCpuRow } from "./logic";

/** Rows the API returns per request, at most: its default row limit. */
const PAGE = 1000;

/** The meter's rows from the UTC day `since` on, read with the anon key. A page at a time: a
 *  row a part or share a day is more than one request returns once the parts are many. */
export async function loadServerCpu(since: string): Promise<ServerCpuRow[]> {
  const supabase = createClient();
  const rows: ServerCpuRow[] = [];
  for (;;) {
    const { data, error } = await supabase
      .from("server_cpu")
      .select("day, part, share, cpu_ms, events")
      .gte("day", since)
      .order("day")
      .order("part")
      .order("share")
      .range(rows.length, rows.length + PAGE - 1)
      .returns<ServerCpuRow[]>();
    if (error) throw new Error(`Reading the server's CPU meter: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}
