import { describe, expect, it } from "vitest";
import { randomWalk } from "./testing";

/*
 * The incremental update against the world lit from scratch over long random walks: wider than a chunk (lamps and
 * roofs across chunk edges, chunks loaded and let go among them), and taller than a lamp's reach up and down, so
 * grids grow and shrink and the sky falls the height of tall builds. The unit test walks one small patch briefly.
 */
describe("the light grid changed brick by brick", () => {
  it.each([
    { seed: 11, span: 40, tall: 40 },
    { seed: 12, span: 70, tall: 60 },
    { seed: 13, span: 20, tall: 90 },
  ])("equals the world lit from scratch (seed $seed, $span studs square, $tall plates tall)", ({ seed, span, tall }) => {
    expect(randomWalk({ seed, steps: 300, span, tall, checkEvery: 4 })).toBeNull();
  }, 120_000);
});
