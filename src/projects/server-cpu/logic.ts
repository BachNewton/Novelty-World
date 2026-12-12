/*
 * Reading the server's CPU meter (`src/shared/lib/server-cpu/`): the days'
 * rows as a total beside the hosting plan's allowance, a series by day, and
 * the parts the CPU is attributed to.
 */

/** A row of the meter's table (`server_cpu`, `supabase/server-cpu.sql`): what one part, or one
 *  named share of a part, used on one UTC day. */
export interface ServerCpuRow {
  /** The day, as `YYYY-MM-DD`. */
  day: string;
  part: string;
  /** "" for the part's whole; else a share inside it. */
  share: string;
  cpu_ms: number;
  events: number;
}

/** The hours of function CPU the hosting plan includes (Vercel's Hobby plan), for the whole
 *  account, over the days below. */
export const PLAN_CPU_HOURS = 4;

/** The plan counts a rolling window: a day's use stops counting this many days later. */
export const WINDOW_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The window's UTC days as the table names them, oldest first, ending on `now`'s. */
export function windowDays(now: Date): string[] {
  return Array.from({ length: WINDOW_DAYS }, (_, i) => new Date(now.getTime() - (WINDOW_DAYS - 1 - i) * DAY_MS).toISOString().slice(0, 10));
}

export interface Cost {
  cpuMs: number;
  /** How many times it was counted: a part's reports, a share's own events. */
  events: number;
}

export interface PartUse extends Cost {
  part: string;
  /** The shares of this part its code measured, the one that cost the most first. */
  shares: (Cost & { share: string })[];
}

export interface Usage {
  /** Every part's CPU together, in milliseconds. A share is inside its part, so it adds nothing. */
  cpuMs: number;
  /** Every day of the window, oldest first. */
  days: { day: string; cpuMs: number }[];
  /** The part that cost the most first. */
  parts: PartUse[];
}

const dearestFirst = <T extends Cost>(name: (use: T) => string) => (a: T, b: T) => b.cpuMs - a.cpuMs || name(a).localeCompare(name(b));

/** The rows that fall on `days`, as one reading. */
export function readUsage(rows: readonly ServerCpuRow[], days: readonly string[]): Usage {
  const byDay = new Map(days.map((day) => [day, 0]));
  const parts = new Map<string, PartUse>();
  for (const { day, part, share, cpu_ms, events } of rows) {
    const dayMs = byDay.get(day);
    if (dayMs === undefined) continue;
    const held = parts.get(part) ?? { part, cpuMs: 0, events: 0, shares: [] };
    parts.set(part, held);
    if (share === "") {
      byDay.set(day, dayMs + cpu_ms);
      held.cpuMs += cpu_ms;
      held.events += events;
      continue;
    }
    const before = held.shares.find((s) => s.share === share);
    if (before) {
      before.cpuMs += cpu_ms;
      before.events += events;
    } else held.shares.push({ share, cpuMs: cpu_ms, events });
  }
  const ranked = [...parts.values()].sort(dearestFirst((p) => p.part));
  for (const part of ranked) part.shares.sort(dearestFirst((s) => s.share));
  return {
    cpuMs: ranked.reduce((sum, part) => sum + part.cpuMs, 0),
    days: days.map((day) => ({ day, cpuMs: byDay.get(day) ?? 0 })),
    parts: ranked,
  };
}

/** A CPU time in its two largest units: "1h 12m", "12m 5s", "4.2s", "38ms", and "<1ms" for a
 *  time that would round to none. */
export function cpuTime(ms: number): string {
  if (ms > 0 && ms < 0.5) return "<1ms";
  if (ms < 1000) return `${Math.round(ms).toString()}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 3600) return `${Math.floor(seconds / 60).toString()}m ${(seconds % 60).toString()}s`;
  const minutes = Math.round(ms / 60_000);
  return `${Math.floor(minutes / 60).toString()}h ${(minutes % 60).toString()}m`;
}
