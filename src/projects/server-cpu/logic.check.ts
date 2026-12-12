import { describe, expect, it } from "vitest";
import { cpuTime, windowDays } from "./logic";

// The reading's window and figures, checked as they were built: run by name, by no suite.
describe("the server CPU reading", () => {
  it("covers thirty UTC days, oldest first, ending today", () => {
    const days = windowDays(new Date("2026-03-30T23:59:59Z"));
    expect(days).toHaveLength(30);
    expect([days[0], days[29]]).toEqual(["2026-03-01", "2026-03-30"]);
    // Across a month's and a year's end.
    expect(windowDays(new Date("2026-01-10T00:00:00Z"))[0]).toBe("2025-12-12");
  });

  it("writes a time in its two largest units", () => {
    expect(cpuTime(0)).toBe("0ms");
    expect(cpuTime(0.097)).toBe("<1ms");
    expect(cpuTime(0.6)).toBe("1ms");
    expect(cpuTime(38.4)).toBe("38ms");
    expect(cpuTime(4_210)).toBe("4.2s");
    expect(cpuTime(725_000)).toBe("12m 5s");
    expect(cpuTime(3_599_600)).toBe("1h 0m");
    expect(cpuTime(4_320_000)).toBe("1h 12m");
    expect(cpuTime(4 * 3_600_000)).toBe("4h 0m");
  });
});
