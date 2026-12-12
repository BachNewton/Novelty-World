import { describe, expect, it } from "vitest";
import { createInstanceMeter, type CpuUse } from "./instance-meter";

/** A meter over a CPU clock the test sets, keeping what it adds; `down` makes the next add fail. */
function metered(least: number) {
  const clock = { cpu: 0, down: false };
  const added: CpuUse[][] = [];
  const meter = createInstanceMeter({
    cpu: () => clock.cpu,
    least,
    add: (use) => {
      if (clock.down) return Promise.reject(new Error("the database is down"));
      added.push(use);
      return Promise.resolve();
    },
  });
  /** Everything added so far, summed by part and share. */
  const totals = () => {
    const sum: Record<string, number> = {};
    for (const { part, share, cpuMs } of added.flat()) sum[`${part}|${share}`] = (sum[`${part}|${share}`] ?? 0) + cpuMs;
    return sum;
  };
  return { clock, meter, added, totals };
}

describe("an instance's CPU meter", () => {
  it("counts every millisecond once, for the part that reported it, and writes only at the least", async () => {
    const { clock, meter, added, totals } = metered(250);
    // What starting the instance cost goes to the first report.
    clock.cpu = 100;
    await meter.report("/api/a");
    clock.cpu = 180;
    await meter.report("/api/b");
    expect(added).toEqual([]);
    clock.cpu = 400;
    await meter.report("/api/a");
    expect(added).toHaveLength(1);
    expect(totals()).toEqual({ "/api/a|": 320, "/api/b|": 80 });
    // Nothing is counted again, and the next write waits for the least again.
    clock.cpu = 500;
    await meter.report("/api/b");
    expect(added).toHaveLength(1);
    clock.cpu = 700;
    await meter.report("/api/b");
    expect(totals()).toEqual({ "/api/a|": 320, "/api/b|": 380 });
  });

  it("keeps a share inside its part: written with it, and never toward the least", async () => {
    const { clock, meter, added, totals } = metered(250);
    meter.share("/api/a", "bot", 9_000, 3);
    clock.cpu = 100;
    await meter.report("/api/a");
    expect(added).toEqual([]);
    clock.cpu = 300;
    await meter.report("/api/a");
    expect(totals()).toEqual({ "/api/a|": 300, "/api/a|bot": 9_000 });
    expect(added.flat().find((use) => use.share === "bot")?.events).toBe(3);
  });

  it("holds what a failed write took, and adds it once with the next", async () => {
    const { clock, meter, totals } = metered(250);
    meter.share("/api/a", "bot", 40, 1);
    clock.cpu = 300;
    clock.down = true;
    await expect(meter.report("/api/a")).rejects.toThrow("the database is down");
    clock.down = false;
    clock.cpu = 310;
    await meter.report("/api/b");
    expect(totals()).toEqual({ "/api/a|": 300, "/api/a|bot": 40, "/api/b|": 10 });
  });
});
