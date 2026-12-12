import { describe, expect, it } from "vitest";
import { readUsage } from "./logic";

describe("reading the server's CPU", () => {
  it("counts a share inside its part: the whole and the days sum the parts alone", () => {
    const usage = readUsage(
      [
        { day: "2026-03-01", part: "/api/risk", share: "", cpu_ms: 900, events: 3 },
        { day: "2026-03-01", part: "/api/risk", share: "learned-v4", cpu_ms: 700, events: 10 },
        { day: "2026-03-02", part: "/api/risk", share: "learned-v4", cpu_ms: 100, events: 2 },
        { day: "2026-03-02", part: "/api/risk", share: "greedy", cpu_ms: 5, events: 40 },
        { day: "2026-03-02", part: "/api/risk", share: "", cpu_ms: 200, events: 1 },
        { day: "2026-03-02", part: "proxy", share: "", cpu_ms: 50, events: 30 },
        // Outside the window.
        { day: "2026-02-27", part: "proxy", share: "", cpu_ms: 9_999, events: 1 },
      ],
      ["2026-02-28", "2026-03-01", "2026-03-02"],
    );
    expect(usage).toEqual({
      cpuMs: 1150,
      days: [
        { day: "2026-02-28", cpuMs: 0 },
        { day: "2026-03-01", cpuMs: 900 },
        { day: "2026-03-02", cpuMs: 250 },
      ],
      parts: [
        {
          part: "/api/risk",
          cpuMs: 1100,
          events: 4,
          shares: [
            { share: "learned-v4", cpuMs: 800, events: 12 },
            { share: "greedy", cpuMs: 5, events: 40 },
          ],
        },
        { part: "proxy", cpuMs: 50, events: 30, shares: [] },
      ],
    });
  });
});
