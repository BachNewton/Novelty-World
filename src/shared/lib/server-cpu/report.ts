import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { after } from "next/server";
import { createAdminClient } from "@/shared/lib/supabase/server-admin";
import { createInstanceMeter, processCpuMs, type CpuUse, type InstanceMeter } from "./instance-meter";

/*
 * The server's CPU meter, as server code reports to it: each instance adds
 * what its process used to the day's totals (`server_cpu`,
 * `supabase/server-cpu.sql`), by the entry point that reported it. See the
 * folder's CLAUDE.md for what it counts and what it can't see.
 */

/** The least CPU an instance holds before it writes: a quarter of a second. An instance that
 *  stops holding less loses it, which is the price of not writing for every small request. */
export const REPORT_LEAST_MS = 250;

/** Whether this process's CPU is the hosting plan's: a function on Vercel. Not a build there,
 *  whose CPU the plan counts apart, and not a dev machine or a test's own server. */
function onHostingPlan(): boolean {
  return process.env.VERCEL !== undefined && process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD;
}

async function addToDay(use: CpuUse[]): Promise<void> {
  const { error } = await createAdminClient().rpc("server_cpu_add", {
    p_use: use.map(({ part, share, cpuMs, events }) => ({ part, share, cpu_ms: cpuMs, events })),
  });
  if (error) throw new Error(`Adding to the server's CPU meter: ${error.message}`);
}

// One meter a process, whichever bundle's copy of this module asks: a route's and the proxy's
// are separate copies in one process on a server that runs both.
const instance = globalThis as typeof globalThis & { serverCpuMeter?: InstanceMeter };

function meter(): InstanceMeter {
  instance.serverCpuMeter ??= createInstanceMeter({ cpu: processCpuMs, add: addToDay, least: REPORT_LEAST_MS });
  return instance.serverCpuMeter;
}

/** Reports this instance's CPU since its last report, as `part`'s. The meter is a reading and
 *  never a gate, so it never fails its caller: a write that fails is said in the server's log,
 *  and what it held waits for the next report. */
export async function reportServerCpu(part: string): Promise<void> {
  if (!onHostingPlan()) return;
  try {
    await meter().report(part);
  } catch (error) {
    console.error(`The server's CPU meter couldn't write at ${part}; what it holds waits for the next report`, error);
  }
}

/** Reports once this response is out, so no request waits on the meter. Every server entry
 *  point calls it with its own name: a route handler with its path. */
export function meterServerCpu(part: string): void {
  after(() => reportServerCpu(part));
}

/** Counts CPU that `part`'s code measured for itself as a named share of the part, written with
 *  the instance's next report. */
export function noteCpuShare(part: string, share: string, cpuMs: number, events: number): void {
  if (onHostingPlan()) meter().share(part, share, cpuMs, events);
}
