import type { Soup, V3 } from "../art/dealers/shell";
import type { PlanOutline, PlanPoint, RoomLight, Solid, Spot as StandingSpot, Window } from "../walk-in/place";
import type { Maker, Origin } from "../sim/cars/character";
import type { Tier } from "../sim/tiers";

/*
 * The interior definition: what a dealership's art hands the walk-in system, as data. Every place that sells cars
 * builds one of these and the system reads nothing else, so a new dealership is art and a line in the registry, never
 * code in the system. `dealership/CLAUDE.md` explains each part and the rules a room keeps.
 *
 * Everything is in the room's own metres: +y up, the floor you walk on at y = 0, and the same axes as the dealership's
 * exterior model, its street side +z. A yaw turns about +y, anticlockwise seen from above, and yaw 0 faces -z.
 */

export { MOST_LAMPS, MOST_WINDOWS } from "../walk-in/place";
export type { Lamp, PlanOutline, PlanPoint, RoomLight, Solid, Window } from "../walk-in/place";

/** Which cars it sells: every car in the car list that matches all the fields given (`sim/cars.ts`'s entries). */
export interface Stock {
  makers?: readonly Maker[];
  /** A tier, or null for a car outside the tiers. */
  tiers?: readonly (Tier | null)[];
  from?: readonly Origin[];
}

/** Where one car stands: the floor under its middle (its y the floor's height there, a plinth's top or a lift's deck) and the way its nose points. */
export interface Spot extends StandingSpot {
  /** A spot on a turntable rides it: its `at` is the table's centre at its deck's height. */
  turntable?: number;
}

/** A part of the room that turns, with the car on its spot: a turntable's deck, centred on its own axis. */
export interface Turntable {
  soup: Soup;
  /** Its axis, on the floor. */
  centre: V3;
  /** One whole turn takes this long. */
  turnSeconds: number;
}

/** The way in and out: where the player stands on entering, facing into the room, and how near it they must be to leave. */
export interface Door {
  at: PlanPoint;
  yaw: number;
  reachM: number;
}

export interface DealerInterior {
  /** As shown on the prompt at its door. */
  name: string;
  /** The room's origin in the exterior model's own frame: a yacht's car deck is above its waterline. */
  origin?: V3;
  /** The room's still art, one soup of the dealer kit (`art/dealers/shell.ts`), lit by `light`; a part with glow 1 shines by itself. */
  room: Soup;
  turntables: readonly Turntable[];
  stock: Stock;
  /** The spots in the order cars fill them: the finest place first. */
  spots: readonly Spot[];
  /** The floor the player may walk, as its outline. */
  floor: PlanOutline;
  /** What stands on the floor. A car on a spot is solid by itself, from its own footprint. */
  solids: readonly Solid[];
  windows: readonly Window[];
  light: RoomLight;
  door: Door;
}
