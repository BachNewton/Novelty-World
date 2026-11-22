import type { Soup, V3 } from "../art/dealers/shell";
import type { LitRoom, Place, PlanRect, Space, Spot, Window } from "../walk-in/place";
import type { Surface } from "../sim/surfaces";
import type { Pad } from "./earthworks";
import type { DesignId, HomeListing } from "./listings";

/*
 * The home definition: what a design's art hands the system, as data (`homes/CLAUDE.md`). A design is written with
 * the builder (`homes/structure.ts`), which makes each wall, floor and pane once and gives it to everything that
 * needs it, so what is drawn, what is walked and what stops the car can't disagree.
 *
 * Everything is in the home's own metres: the garage's floor about y 0, +z towards the road.
 */

/** A room, lit by its own lamps and windows alone. */
export interface HomeRoom extends LitRoom {
  id: string;
}

/** A garage door: its opening's middle on the sill, and the way out through it as a yaw (0 out towards +z). */
export interface GarageDoor {
  at: V3;
  yaw: number;
  wideM: number;
  tallM: number;
  /** The room it opens, which the day comes into by it as far as it's open. */
  room: string;
}

/** A box of the building as the car meets it. */
export interface HomeBox extends Space {
  surface: Surface;
  /** A floor or a step: a wheel's to stand on. Everything else is in a car's body's way, a little before it. */
  floor?: boolean;
}

/** A place worth standing: the tools shoot and walk to these, and a test walks to each from the garage. */
export interface View {
  name: string;
  at: V3;
  yaw: number;
  pitch?: number;
}

/** Part of what stands on the ground, and the height its underside may not be below: the plot is stood so none is. */
export interface Footprint {
  rect: PlanRect;
  y: number;
}

/** The drawing, every soup in the home's own metres. */
export interface HomeArt {
  /** What is out in the weather, lit as the world is. */
  outside: Soup;
  /** The far version: the same outside simplified, its panes and doors shut. */
  far: Soup;
  /** Its panes and doors shut, alone: with the outside, the near version as it's seen from the swap. */
  shut: Soup;
  /** Every face that looks into a room, lit by that room. */
  inside: Soup;
  /** Each garage door's panel, hung from its top edge at the opening's middle: shut, and facing +z. */
  doorPanels: readonly Soup[];
}

export interface HomeDefinition extends HomeListing {
  design: DesignId;
  art: HomeArt;
  rooms: readonly HomeRoom[];
  /** Each pane with which way is out. */
  glass: readonly GlassPane[];
  place: Place;
  boxes: readonly HomeBox[];
  /** Where no car's body goes, with nothing drawn there: over every floor a balustrade guards, all the way up. */
  noCars: readonly Space[];
  doors: readonly GarageDoor[];
  /** Where cars stand in the garage, their noses to the doors: one more than the cars it starts with. */
  bays: readonly Spot[];
  /** Where a car that fits nowhere else is stood: on the forecourt, clear of everything. */
  standby: Spot;
  /** Where a player may get out of their car. */
  parking: readonly PlanRect[];
  footprints: readonly Footprint[];
  /** The forecourt's level tops, which the earthworks batter down to the land (`homes/earthworks.ts`). */
  pads: readonly Pad[];
  views: readonly View[];
}

export interface GlassPane extends Window {
  /** A unit vector out of the building. */
  out: V3;
}
