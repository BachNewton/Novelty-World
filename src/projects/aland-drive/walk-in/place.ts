import type { Paint, V3 } from "../art/dealers/shell";

/*
 * A place the player walks on foot in the live world, as data: what they stand on, what stops them, and how it's lit.
 * A dealership's room and a home are both one (`dealership/interior.ts`, `homes/home.ts`), so every one is walked,
 * lit and seen out of by the same system (`walk-in/CLAUDE.md`).
 *
 * Everything is in the place's own metres: +y up, +z the side towards the street. A yaw turns about +y, anticlockwise
 * seen from above, and yaw 0 faces -z, as a car's nose does at yaw 0.
 */

/** A point on the plan: x and z. */
export type PlanPoint = readonly [x: number, z: number];

/** A closed outline on the plan, its corners in order either way round. */
export type PlanOutline = readonly PlanPoint[];

/** A rectangle from above: x0, z0, x1, z1. */
export type PlanRect = readonly [x0: number, z0: number, x1: number, z1: number];

export const rectOutline = ([x0, z0, x1, z1]: PlanRect): PlanOutline => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/** The heights a solid takes up: every height, unless it says. */
interface Standing {
  bottom?: number;
  top?: number;
}

/** Something the player can't walk through: a box turned by its yaw, or a round post, for as high as it stands. */
export type Solid = Standing & ({ kind: "box"; centre: PlanPoint; half: PlanPoint; yaw?: number } | { kind: "round"; centre: PlanPoint; radiusM: number });

/** A height that changes evenly along the line from one point to the other and is held past each end: stairs, a ramp. */
export interface Slope {
  from: V3;
  to: V3;
}

/**
 * Something to stand on. Level, on a slope, or the land itself as it lies (`ground`), which is never the sea. Floors
 * may lie over each other, as an upper floor does over a lower: the body stands on the highest within a step of it.
 */
export interface Floor {
  outline: PlanOutline;
  height: number | Slope | "ground";
}

/** Where one car stands: the floor under its middle and the way its nose points. */
export interface Spot {
  at: V3;
  yaw: number;
}

/** A box in the place's own metres. */
export interface Space {
  low: V3;
  high: V3;
}

/** A flat pane, a parallelogram, its four corners in order round it: what's outside is seen and the day comes in through it. */
export interface Window {
  corners: readonly [V3, V3, V3, V3];
}

/**
 * One source of light. A point shines all round; a spot down a cone about its aim; a strip, a tube or a run of
 * panels, from every point between its two ends. Each is as bright as `power` at itself and half that at `reachM`.
 * A spot's `aim` is a direction, the way it shines from `at` (any length: [0, -1, 0] is straight down), never a point
 * it shines at; `coneDeg` is the cone's whole width.
 */
export type Lamp =
  | { kind: "point"; at: V3; paint: Paint; power: number; reachM: number }
  | { kind: "spot"; at: V3; aim: V3; coneDeg: number; paint: Paint; power: number; reachM: number }
  | { kind: "strip"; from: V3; to: V3; paint: Paint; power: number; reachM: number };

/** A room's own light: its lamps, and what every surface gets whatever it faces. The day comes in through its windows besides. */
export interface RoomLight {
  /** The light every surface gets, whatever it faces: a delivery hall's bright even light is high, a yacht's evening low. 0 to 1. */
  ambient: number;
  ambientPaint: Paint;
  lamps: readonly Lamp[];
  /** What a glossy surface mirrors at a glancing angle: the floor's look, then the ceiling's. */
  mirrors: readonly [low: Paint, high: Paint];
}

/** A room as it's lit: a pixel sums the lamps and windows of the room it is in and no other's. */
export interface LitRoom {
  /** The room's space, as boxes; the first room that holds a point is the one that lights it. */
  spaces: readonly Space[];
  windows: readonly Window[];
  /** Openings with no glass that the day comes in by, whose share open can change: a garage's door. */
  openings?: readonly Window[];
  light: RoomLight;
}

/** The most rooms, and boxes of rooms, a place may have: the light is one shader for every place, sized for these. */
export const MOST_ROOMS = 6;
export const MOST_SPACES = 8;
/** The most lamps, and windows with openings, a room may have, and all a place's rooms together. */
export const MOST_LAMPS = 16;
export const MOST_WINDOWS = 20;
export const MOST_LAMPS_A_PLACE = 40;
export const MOST_WINDOWS_A_PLACE = 56;

/** What the body walks. */
export interface Place {
  /** The body keeps its radius inside this: a room's floor, or a plot's edge. */
  within: PlanOutline;
  floors: readonly Floor[];
  solids: readonly Solid[];
}
