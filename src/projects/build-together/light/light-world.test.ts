import { describe, expect, it } from "vitest";
import { MAX_LEVEL, STEP_ACROSS } from "./levels";
import { LightWorld } from "./light-world";
import type { LightBrick } from "./messages";
import { brick, difference, litWorld, loads, randomWalk, referenceDifference } from "./testing";

const WHITE = [1, 1, 1] as const;
const lamp = (x: number, y: number, z: number) => brick("plate-1x1", x, y, z, { glow: WHITE });

/** A wall of 1×1 bricks across the cells given, from plate 0 up to `plates`, leaving out the cells `gaps` says. */
function wall(columns: [number, number][], plates: number, gaps: (x: number, y: number, z: number) => boolean = () => false): LightBrick[] {
  const bricks: LightBrick[] = [];
  for (const [x, z] of columns) for (let y = 0; y < plates; y += 3) if (!gaps(x, y, z)) bricks.push(brick("brick-1x1", x, y, z));
  return bricks;
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from }, (_, i) => from + i);
}

describe("lamp light", () => {
  it("doesn't pass through a solid wall one stud thick", () => {
    const bricks = [lamp(2, 0, 0), ...wall(range(-30, 30).map((z) => [5, z]), 48)];
    const world = litWorld(bricks);
    expect(world.levelsAt(4, 1, 0)[0]).toBeGreaterThan(0);
    for (const y of [0, 3, 10]) for (const z of [-3, 0, 3]) expect(world.levelsAt(6, y, z).slice(0, 3)).toEqual([0, 0, 0]);
  });

  it("goes out through a doorway and round the corner, falling a step each stud", () => {
    // A roofed room inside x 1..9, z 1..9, its walls nine plates tall, with a doorway in the wall at x = 10.
    const edge = range(0, 11).flatMap((i) => [[i, 0], [i, 10], [0, i], [10, i]] as [number, number][]);
    const door = (x: number, y: number, z: number) => x === 10 && z === 8 && y < 6;
    const roof = range(0, 11).flatMap((x) => range(0, 11).map((z) => brick("plate-1x1", x, 9, z)));
    const world = litWorld([lamp(7, 0, 6), ...wall(edge, 9, door), ...roof]);
    const red = (x: number, z: number) => world.levelsAt(x, 0, z)[0];
    // Just out of the doorway, 4 across and 2 along: straight there.
    expect(red(11, 8)).toBe(MAX_LEVEL - 6 * STEP_ACROSS);
    // Behind the wall, as near the lamp as a line goes, but reached only round by the doorway: 10 studs.
    expect(red(11, 4)).toBe(MAX_LEVEL - 10 * STEP_ACROSS);
    // Inside, nothing walls it off.
    expect(red(9, 4)).toBe(MAX_LEVEL - 4 * STEP_ACROSS);
  });

  it("gives each channel its own reach, the brightest combining where two lamps meet", () => {
    const red = brick("plate-1x1", 0, 0, 0, { glow: [1, 0, 0] });
    const blue = brick("plate-1x1", 6, 0, 0, { glow: [0, 0, 1] });
    const world = litWorld([red, blue]);
    expect(world.levelsAt(3, 0, 0).slice(0, 3)).toEqual([MAX_LEVEL - 3 * STEP_ACROSS, 0, MAX_LEVEL - 3 * STEP_ACROSS]);
  });
});

describe("sky light", () => {
  // A roof of plates 32 studs square, six plates up on four posts, open all round.
  const roof: LightBrick[] = [];
  for (let x = 0; x < 32; x += 4) for (let z = 0; z < 32; z += 4) roof.push(brick("plate-4x4", x, 6, z));
  const posts = [[0, 0], [31, 0], [0, 31], [31, 31]].flatMap(([x, z]) => [brick("brick-1x1", x, 0, z), brick("brick-1x1", x, 3, z)]);
  const world = litWorld([...roof, ...posts, brick("brick-1x1", -20, 0, 5)]);

  it("is full outdoors, down to the ground", () => {
    expect(world.levelsAt(-5, 0, 16)[3]).toBe(MAX_LEVEL);
    expect(world.levelsAt(16, 7, 16)[3]).toBe(MAX_LEVEL);
  });

  it("is dim near the opening and dark deep under the roof", () => {
    expect(world.levelsAt(0, 0, 16)[3]).toBe(MAX_LEVEL - STEP_ACROSS);
    expect(world.levelsAt(3, 0, 16)[3]).toBe(MAX_LEVEL - 4 * STEP_ACROSS);
    expect(world.levelsAt(16, 0, 16)[3]).toBe(0);
  });

  it("is none inside a closed box", () => {
    const sides = range(0, 5).flatMap((i) => [[i, 0], [i, 4], [0, i], [4, i]] as [number, number][]);
    const lid = range(0, 5).flatMap((x) => range(0, 5).map((z) => brick("plate-1x1", x, 6, z)));
    const box = litWorld([...wall(sides, 6), ...lid]);
    expect(box.levelsAt(2, 0, 2)[3]).toBe(0);
  });

  it("passes through a brick light passes through", () => {
    const glass = range(0, 5).flatMap((x) => range(0, 5).map((z) => brick("plate-1x1", x, 6, z, { clear: true })));
    expect(litWorld(glass).levelsAt(2, 0, 2)[3]).toBe(MAX_LEVEL);
  });
});

describe("the edge of what is held", () => {
  it("takes a chunk not held as open sky, and the light changes as it loads and goes", () => {
    // A low roof at the west edge of chunk 0,0, walled on its other three sides: open only to the west.
    const roof = range(0, 3).flatMap((x) => range(4, 7).map((z) => brick("plate-1x1", x, 3, z)));
    const sides = [...range(0, 4).flatMap((x) => [[x, 3], [x, 7]] as [number, number][]), [3, 4], [3, 5], [3, 6]] as [number, number][];
    const bricks = [...roof, ...wall(sides, 3)];
    const world = new LightWorld();
    world.apply({ load: loads(bricks, ["0,0"]) });
    expect(world.levelsAt(0, 0, 5)[3]).toBe(MAX_LEVEL - STEP_ACROSS);

    const shut = wall([[-1, 5]], 3);
    world.apply({ load: [{ key: "-1,0", bricks: shut }] });
    expect(world.levelsAt(0, 0, 5)[3]).toBeLessThan(MAX_LEVEL - STEP_ACROSS);
    expect(difference(world, LightWorld.fromScratch(loads([...bricks, ...shut], ["0,0", "-1,0"])))).toBeNull();

    world.apply({ drop: ["-1,0"] });
    expect(difference(world, LightWorld.fromScratch(loads(bricks, ["0,0"])))).toBeNull();
  });

  it("carries lamp light into the next chunk, and keeps a grid for bare ground a lamp reaches", () => {
    const world = new LightWorld();
    const light = lamp(31, 0, 5);
    const reply = world.apply({ load: [...loads([light], ["0,0"]), { key: "1,0", bricks: [] }, { key: "2,0", bricks: [] }] });
    expect(world.levelsAt(33, 0, 5)[0]).toBe(MAX_LEVEL - 2 * STEP_ACROSS);
    expect(reply.lit.map((chunk) => chunk.key).sort()).toEqual(["0,0", "1,0"]);

    const gone = world.apply({ remove: [light.id] });
    expect(gone.bare.sort()).toEqual(["0,0", "1,0"]);
    expect(world.grids().size).toBe(0);
  });

  it("holds nothing for a chunk with no bricks and no lamp near", () => {
    const world = new LightWorld();
    const reply = world.apply({ load: [{ key: "0,0", bricks: [] }, { key: "5,5", bricks: [lamp(160, 0, 160)] }] });
    expect([...world.grids().keys()]).toEqual(["5,5"]);
    expect(reply.lit.map((chunk) => chunk.key)).toEqual(["5,5"]);
    expect(world.bytes().byChunk.has("0,0")).toBe(false);
  });
});

describe("the flood", () => {
  it("agrees with light worked out cell by cell until it settles", () => {
    const bricks = [
      lamp(30, 2, 5),
      brick("plate-1x1", 34, 0, 8, { glow: [0.2, 1, 0.5] }),
      ...range(0, 12).map((z) => brick("brick-1x1", 33, 0, z)),
      ...range(28, 36).map((x) => brick("brick-1x1", x, 3, 6, { clear: x % 3 === 0 })),
      brick("brick-2x4", 26, 4, 3, { turn: 1 }),
    ];
    const world = litWorld(bricks, 0);
    expect(referenceDifference(world, bricks)).toBeNull();
  }, 20_000);

  it("changed brick by brick, equals the world lit from scratch", () => {
    expect(randomWalk({ seed: 1, steps: 60, span: 24, tall: 18 })).toBeNull();
  }, 20_000);
});
