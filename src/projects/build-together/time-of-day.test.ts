import { describe, expect, it } from "vitest";
import { CYCLE_MS, LIGHT_STEP_MS, LOWEST_LIGHT, MOON_CYCLE_NIGHTS, SUNRISE, SUNSET, lightingAt, momentAt } from "./time-of-day";

const DAY_MS = CYCLE_MS;
/** A moment well into the clock, as `Date.now()` gives. */
const NOW = 1_790_000_000_000;

describe("the time of day", () => {
  it("is the same for everyone from the same clock, and wraps with the cycle", () => {
    const midnight = Math.ceil(NOW / DAY_MS) * DAY_MS;
    expect(momentAt(midnight).time).toBe(0);
    expect(momentAt(midnight + DAY_MS / 2).time).toBeCloseTo(0.5, 12);
    for (const ms of [NOW, NOW + 12_345, 0, -7 * DAY_MS + 1_000]) {
      const moment = momentAt(ms);
      expect(moment.time).toBeGreaterThanOrEqual(0);
      expect(moment.time).toBeLessThan(1);
      const later = momentAt(ms + DAY_MS * MOON_CYCLE_NIGHTS);
      expect(later.time).toBeCloseTo(moment.time, 9);
      expect(later.phase).toBeCloseTo(moment.phase, 9);
    }
  });

  it("keeps one moon phase through each night, across midnight, and steps it once a night round the cycle of nights", () => {
    const midnight = Math.ceil(NOW / DAY_MS) * DAY_MS;
    const night = momentAt(midnight).phase;
    expect(momentAt(midnight - (1 - SUNSET) * DAY_MS).phase).toBe(night);
    expect(momentAt(midnight + SUNRISE * DAY_MS).phase).toBe(night);
    const phases = new Set<number>();
    for (let n = 0; n < MOON_CYCLE_NIGHTS; n++) phases.add(momentAt(midnight + n * DAY_MS).phase);
    expect(phases.size).toBe(MOON_CYCLE_NIGHTS);
    expect(momentAt(midnight + MOON_CYCLE_NIGHTS * DAY_MS).phase).toBeCloseTo(night, 9);
  });
});

describe("the light through the day", () => {
  /** Every light step through a whole cycle. */
  const steps = Array.from({ length: CYCLE_MS / LIGHT_STEP_MS }, (_, i) => NOW + i * LIGHT_STEP_MS);

  it("never shines from under the lowest the ground's studs allow, and the sun never from under the horizon", () => {
    for (const ms of steps) {
      const { key } = lightingAt(momentAt(ms));
      expect(Math.asin(key.direction.y)).toBeGreaterThanOrEqual(LOWEST_LIGHT - 1e-9);
      expect(Math.hypot(key.direction.x, key.direction.y, key.direction.z)).toBeCloseTo(1, 9);
      if (key.from === "sun" && key.strength > 0) expect(lightingAt(momentAt(ms)).sun.y).toBeGreaterThan(Math.sin(LOWEST_LIGHT) - 1e-9);
    }
  });

  it("turns only at a step, so shadows hold still between", () => {
    for (const ms of steps.slice(0, 200)) {
      const a = lightingAt(momentAt(ms)).key;
      const b = lightingAt(momentAt(ms + LIGHT_STEP_MS - 1)).key;
      expect(b.direction).toEqual(a.direction);
    }
  });

  it("hands over from the sun to the moon and back only while neither shines", () => {
    let last = lightingAt(momentAt(steps[0])).key;
    let handovers = 0;
    for (const ms of steps.slice(1)) {
      const key = lightingAt(momentAt(ms)).key;
      if (key.from !== last.from) {
        handovers += 1;
        expect(last.strength).toBe(0);
        expect(key.strength).toBe(0);
      }
      last = key;
    }
    expect(handovers).toBe(2);
  });
});
