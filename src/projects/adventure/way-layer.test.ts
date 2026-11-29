import { describe, expect, it } from "vitest";
import { flatGround, kindAt, levelled } from "./ground";
import { CHOICES, drawnWays, LEVEL, stepFrom, type WayEnd } from "./way-layer";

const UP_STEEP = CHOICES.findIndex((c) => c.slope === "steep" && c.up);
const DOWN_STEEP = CHOICES.findIndex((c) => c.slope === "steep" && !c.up);
const UP_GENTLE = CHOICES.findIndex((c) => c.slope === "gentle" && c.up);
const heading = (y: number): WayEnd => ({ x: 0, z: 0, y, dir: 0, onSlope: false });

describe("building a way a cell at a time", () => {
  it("climbs a steep slope from its foot, and goes down one with its foot below, climbing back toward where it came from", () => {
    expect(stepFrom(heading(0), "stone steps", CHOICES[UP_STEEP])).toEqual({
      cell: { x: 0, z: 1, y: 0, type: "stone steps", slope: "steep", up: 0 },
      end: { x: 0, z: 1, y: 2, dir: 0, onSlope: true },
    });
    expect(stepFrom(heading(2), "stone steps", CHOICES[DOWN_STEEP])).toEqual({
      cell: { x: 0, z: 1, y: 0, type: "stone steps", slope: "steep", up: 2 },
      end: { x: 0, z: 1, y: 0, dir: 0, onSlope: true },
    });
  });

  it("builds nothing its type has no piece for, nor below the ground's level", () => {
    expect(stepFrom(heading(0), "stone steps", CHOICES[UP_GENTLE])).toBeNull();
    expect(stepFrom(heading(0), "stone steps", CHOICES[LEVEL])).toBeNull();
    expect(stepFrom(heading(0), "track", CHOICES[UP_STEEP])).toBeNull();
    expect(stepFrom(heading(1), "stone steps", CHOICES[DOWN_STEEP])).toBeNull();
  });
});

describe("drawing ways over the land", () => {
  it("makes the land's grass the track under a level cell at the land's own height, and draws a tile of its own for one above it", () => {
    const ground = levelled(flatGround(), [[0, 0]], 2);
    const drawn = drawnWays([{ x: 0, z: 0, y: 2, type: "track" }, { x: 5, z: 5, y: 2, type: "track" }], ground);
    expect(kindAt(drawn.ground, 0, 0)).toBe("dirt");
    expect(kindAt(drawn.ground, 5, 5)).toBe("grass");
    expect(drawn.pieces).toEqual([expect.objectContaining({ x: 5, z: 5, y: 1 })]);
  });

  it("joins a level cell to a slope's head at its height, so the track runs onto it rather than ending in a bank", () => {
    const ways = [
      { x: 0, z: 0, y: 0, type: "stone steps", slope: "steep", up: 0 },
      { x: 0, z: 1, y: 2, type: "track" },
      { x: 0, z: 2, y: 2, type: "track" },
    ] as const;
    const tile = drawnWays(ways, flatGround()).pieces.find((p) => p.z === 1);
    expect(tile?.piece).toBe("ground_pathStraight");
  });
});
