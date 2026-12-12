/*
 * One server instance's CPU meter, pure. An instance is one process, and the
 * process's CPU time counts everything it did: every request it served, what
 * ran after each response, garbage collection. Each report reads that clock
 * and attributes what was used since the last report to the entry point
 * reporting, so every millisecond is counted once, whichever request used it.
 * What it holds is added to the day's totals only once it amounts to a
 * least, so a small request costs no write of its own.
 */

/** A piece of CPU use, as the meter adds it to a day's totals. */
export interface CpuUse {
  /** The entry point it is attributed to: a route's path, "pages" or "proxy". */
  part: string;
  /** A named share of the part's CPU that its own code measured; "" is the part's whole. A
   *  share is inside its part's whole, never beside it. */
  share: string;
  cpuMs: number;
  /** How many times it was counted: a part's reports, a share's own events. */
  events: number;
}

export interface InstanceMeter {
  /** Counts CPU a part measured for itself as a named share of that part. */
  share: (part: string, share: string, cpuMs: number, events: number) => void;
  /** Attributes the CPU used since the last report to `part`, then adds everything held to the
   *  day's totals if it amounts to the least. A failed add rejects, with what it took held again
   *  for the next report. */
  report: (part: string) => Promise<void>;
}

export interface InstanceMeterDeps {
  /** The CPU time the process has used since it started, in milliseconds. */
  cpu: () => number;
  /** Adds use to the day's totals. */
  add: (use: CpuUse[]) => Promise<void>;
  /** The least CPU, in milliseconds, worth a write. */
  least: number;
}

export function createInstanceMeter({ cpu, add, least }: InstanceMeterDeps): InstanceMeter {
  /** The clock's reading at the last report: the process's start counts from nothing, so the
   *  first report takes what starting the instance cost. */
  let mark = 0;
  const held = new Map<string, CpuUse>();

  function hold({ part, share, cpuMs, events }: CpuUse) {
    const key = JSON.stringify([part, share]);
    const before = held.get(key);
    held.set(key, { part, share, cpuMs: (before?.cpuMs ?? 0) + cpuMs, events: (before?.events ?? 0) + events });
  }

  return {
    share: (part, share, cpuMs, events) => hold({ part, share, cpuMs, events }),
    report: async (part) => {
      const now = cpu();
      hold({ part, share: "", cpuMs: now - mark, events: 1 });
      mark = now;
      let whole = 0;
      for (const use of held.values()) if (use.share === "") whole += use.cpuMs;
      if (whole < least) return;
      const taken = [...held.values()];
      held.clear();
      try {
        await add(taken);
      } catch (error) {
        for (const use of taken) hold(use);
        throw error;
      }
    },
  };
}

/** The CPU time this process has used since it started, user and system, in milliseconds. */
export function processCpuMs(): number {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
}
