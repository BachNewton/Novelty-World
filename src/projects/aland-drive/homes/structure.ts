import { SHUT_GLASS, Shell, type Paint, type Place as Placed, type Soup, type V3 } from "../art/dealers/shell";
import type { Floor, Lamp, PlanRect, Solid, Space, Spot, Window } from "../walk-in/place";
import { rectOutline } from "../walk-in/place";
import { HEAD_M } from "../walk-in/walk";
import type { Surface } from "../sim/surfaces";
import type { Pad } from "./earthworks";
import { sortBlocks, sortPieces, type Block, type Coat, type Sorted } from "./faces";
import type { Footprint, GarageDoor, GlassPane, HomeBox, HomeDefinition, HomeRoom, View } from "./home";
import { LISTINGS, type DesignId } from "./listings";

/*
 * What a home's design is written with: rooms, then the walls, floors, windows, stairs and furniture in them, in the
 * home's own metres. Each is said once and gives everything that needs it what it needs: the drawing near and far
 * (`faces.ts` sorts its faces between out in the world and in a room's light), the walk's floors and solids, the
 * car's boxes, and each room's windows. So the house can't be drawn one way and walked or driven another.
 *
 * The rules a design keeps are `homes/rules.ts`'s, and `homes/CLAUDE.md` says how to write one.
 */

/** Which way something runs. */
export type Along = "x" | "z";

/** An opening through a wall. */
export interface Gap {
  from: number;
  to: number;
  bottom: number;
  top: number;
}

export interface RoomSpec {
  id: string;
  spaces: readonly Space[];
  walls: Coat;
  floor: Coat;
  ceiling: Coat;
  light: {
    ambient: number;
    ambientPaint: Paint;
    lamps: readonly Lamp[];
    mirrors: readonly [low: Paint, high: Paint];
  };
}

interface BlockOptions {
  /** What its faces wear in a room, where the room's own lining isn't wanted. */
  inside?: Coat;
  /** Its faces in a room wear that room's walls, floor and ceiling. */
  lined?: boolean;
  /** Only the near version has it. */
  detail?: boolean;
  /** Stops the body and the car: what isn't detail does, unless it says. */
  stops?: boolean;
  shaded?: readonly [foot: number, head: number];
  /** What a tyre on it is on. */
  surface?: Surface;
  /** A floor or a step (`HomeBox.floor`). */
  floor?: boolean;
}

interface Span {
  along: Along;
  /** Its middle's place across the way it runs. */
  at: number;
  from: number;
  to: number;
  bottom: number;
  top: number;
}

interface WallSpec extends Span {
  thickM: number;
  /** The heights its shade runs between, its own unless given: a wall built in two lifts takes the two's. */
  shaded?: readonly [foot: number, head: number];
  coat: Coat;
  inside?: Coat;
  gaps?: readonly Gap[];
}

interface WindowSpec extends Span {
  /** Which way along its axis across is out of the building. */
  out: 1 | -1;
  /** How many panes across. */
  bays: number;
  /** Heights of bars across it. */
  bars?: readonly number[];
  frame: Coat;
  frameM?: number;
  /** The rooms its day comes into. */
  rooms: readonly string[];
}

interface StairsSpec {
  /** The middle of its foot and of its head, in line along x or along z. */
  from: V3;
  to: V3;
  wideM: number;
  coat: Coat;
  /** Open treads, or closed down to this height. */
  foot: number | "open";
  /** A rail down which sides, seen from its foot looking up. */
  rails: readonly ("left" | "right")[];
  rail: Coat;
}

interface PieceOptions {
  /** Its footprint in its own metres and how tall it stands, where it's in the body's and the car's way. */
  solid?: { rect: PlanRect; tallM: number };
  /** Only the near version has it. */
  detail?: boolean;
}

const RAIL_TALL_M = 1.05;
const RAIL_BAR_M = 0.05;
const POST_EVERY_M = 1.5;
const FRAME_DEEP_M = 0.12;
const GLASS_THICK_M = 0.05;
/** A car meets a window this deep, as the wall round it is: its body rides over a low sill, its drawn nose doesn't. */
const SHUT_DEEP_M = 0.3;
const RISE_M = 0.19;
/** A balustrade this near a floor's edge and its top guards that floor. */
const GUARDS_M = 0.15;
/**
 * A guarded floor is no car's this far up: a rise in the land throws a car metres over a rail, so no height of rail
 * stops one, and this is over any house and any jump.
 */
const NO_CARS_UP_M = 30;
const TREAD_THICK_M = 0.06;
/** A post's ends and a bar's, past what they meet, so no two share a plane. */
const PROUD_M = 0.004;

const point = (along: Along, a: number, y: number, across: number): V3 => (along === "x" ? [a, y, across] : [across, y, a]);

function spanBox({ along, at, from, to, bottom, top }: Span, thickM: number): Space {
  return { low: point(along, from, bottom, at - thickM / 2), high: point(along, to, top, at + thickM / 2) };
}

/** Soups as one. */
export function joinSoups(soups: readonly Soup[]): Soup {
  const joined = (part: (soup: Soup) => Float32Array) => {
    const arrays = soups.map(part);
    const all = new Float32Array(arrays.reduce((sum, array) => sum + array.length, 0));
    let at = 0;
    for (const array of arrays) {
      all.set(array, at);
      at += array.length;
    }
    return all;
  };
  return { positions: joined((soup) => soup.positions), normals: joined((soup) => soup.normals), surface: joined((soup) => soup.surface), triangles: soups.reduce((sum, soup) => sum + soup.triangles, 0) };
}

export class House {
  private readonly blocks: Block[] = [];
  private readonly near = new Shell("near");
  private readonly far = new Shell("far");
  /** The panes and doors shut. */
  private readonly shut = new Shell("far");
  private readonly solids: Solid[] = [];
  private readonly boxes: HomeBox[] = [];
  private readonly guards: Space[] = [];
  private readonly slabs: Space[] = [];
  private readonly floors: Floor[] = [];
  private readonly glass: GlassPane[] = [];
  private readonly doors: GarageDoor[] = [];
  private readonly panels: ReturnType<Shell["build"]>[] = [];
  private readonly rooms: (RoomSpec & { windows: Window[]; openings: Window[] })[];

  constructor(
    readonly design: DesignId,
    rooms: readonly RoomSpec[],
  ) {
    this.rooms = rooms.map((room) => ({ ...room, windows: [], openings: [] }));
  }

  private room(id: string) {
    const room = this.rooms.find((candidate) => candidate.id === id);
    if (!room) throw new Error(`${this.design} has no room ${id}`);
    return room;
  }

  private blocksBody({ low, high }: Space): void {
    this.solids.push({ kind: "box", centre: [(low[0] + high[0]) / 2, (low[2] + high[2]) / 2], half: [(high[0] - low[0]) / 2, (high[2] - low[2]) / 2], bottom: low[1], top: high[1] });
  }

  /** A box: the one thing the building is made of. */
  block(low: V3, high: V3, coat: Coat, { inside, lined = false, detail = false, stops = !detail, shaded, surface = "asphalt", floor = false }: BlockOptions = {}): this {
    if (low.some((value, axis) => value >= high[axis])) throw new Error(`a box turned inside out at ${low.join()}`);
    this.blocks.push({ low, high, coat, inside, lined, detail, shaded });
    if (stops) {
      this.boxes.push({ low, high, surface, floor });
      this.blocksBody({ low, high });
    }
    return this;
  }

  /** A wall with its openings, lined by each room it faces. */
  wall(spec: WallSpec): this {
    const { along, at, from, to, bottom, top, thickM, coat, inside, gaps = [], shaded = [bottom, top] } = spec;
    const options: BlockOptions = { inside, lined: true, shaded };
    const piece = (a0: number, a1: number, y0: number, y1: number) => {
      if (a1 - a0 < 1e-6 || y1 - y0 < 1e-6) return;
      const { low, high } = spanBox({ along, at, from: a0, to: a1, bottom: y0, top: y1 }, thickM);
      this.block(low, high, coat, options);
    };
    let reached = from;
    for (const gap of [...gaps].sort((a, b) => a.from - b.from)) {
      if (gap.from < reached - 1e-6 || gap.to > to + 1e-6) throw new Error(`an opening past its wall or over another at ${gap.from}`);
      piece(reached, gap.from, bottom, top);
      piece(gap.from, gap.to, bottom, gap.bottom);
      piece(gap.from, gap.to, gap.top, top);
      reached = gap.to;
    }
    piece(reached, to, bottom, top);
    return this;
  }

  /** Something to stand on and drive on: a slab whose top is the floor, lined where it's in a room. */
  floor(rect: PlanRect, y: number, thickM: number, coat: Coat, options: Pick<BlockOptions, "inside" | "surface"> = {}): this {
    const [x0, z0, x1, z1] = rect;
    this.block([x0, y - thickM, z0], [x1, y, z1], coat, { lined: true, floor: true, ...options });
    this.floors.push({ outline: rectOutline(rect), height: y });
    this.slabs.push({ low: [x0, y - thickM, z0], high: [x1, y, z1] });
    return this;
  }

  /** Glass in a frame: seen through, walked into by nobody, and the day through it into its rooms. */
  window(spec: WindowSpec): this {
    const { along, at, from, to, bottom, top, out, bays, bars = [], frame, frameM = 0.07, rooms } = spec;
    const framing = (a0: number, a1: number, y0: number, y1: number, deep: number, detail: boolean) => {
      const { low, high } = spanBox({ along, at, from: a0, to: a1, bottom: y0, top: y1 }, deep);
      this.block(low, high, frame, { detail, stops: false, inside: frame });
    };
    framing(from, to, bottom, bottom + frameM, FRAME_DEEP_M, false);
    framing(from, to, top - frameM, top, FRAME_DEEP_M, false);
    const [low0, high0] = [bottom + frameM, top - frameM];
    framing(from, from + frameM, low0, high0, FRAME_DEEP_M, false);
    framing(to - frameM, to, low0, high0, FRAME_DEEP_M, false);
    const step = (to - from) / bays;
    for (let bay = 1; bay < bays; bay++) framing(from + bay * step - frameM / 2, from + bay * step + frameM / 2, low0, high0, FRAME_DEEP_M, false);
    const rows = [low0, ...[...bars].sort((a, b) => a - b), high0];
    for (let bay = 0; bay < bays; bay++) {
      const [a0, a1] = [from + bay * step + (bay === 0 ? frameM : frameM / 2), from + (bay + 1) * step - (bay === bays - 1 ? frameM : frameM / 2)];
      for (const bar of bars) framing(a0, a1, bar - frameM / 2, bar + frameM / 2, FRAME_DEEP_M - 0.02, false);
      for (let row = 0; row < rows.length - 1; row++) {
        const [y0, y1] = [rows[row] + (row === 0 ? 0 : frameM / 2), rows[row + 1] - (row === rows.length - 2 ? 0 : frameM / 2)];
        const corners: Window["corners"] = [point(along, a0, y0, at), point(along, a1, y0, at), point(along, a1, y1, at), point(along, a0, y1, at)];
        this.glass.push({ corners, out: along === "x" ? [0, 0, out] : [out, 0, 0] });
        for (const id of rooms) this.room(id).windows.push({ corners });
      }
    }
    this.boxes.push({ ...spanBox({ along, at, from, to, bottom, top }, SHUT_DEEP_M), surface: "asphalt" });
    this.blocksBody(spanBox({ along, at, from, to, bottom, top }, GLASS_THICK_M));
    return this;
  }

  /** An opening with no glass in it, always open: the day comes into its rooms by it. */
  opening({ along, at, from, to, bottom, top, rooms }: Span & { rooms: readonly string[] }): this {
    const corners: Window["corners"] = [point(along, from, bottom, at), point(along, to, bottom, at), point(along, to, top, at), point(along, from, top, at)];
    for (const id of rooms) this.room(id).windows.push({ corners });
    return this;
  }

  /** A glass balustrade along an edge: no light comes by it, and no body gets over it. */
  balustrade({ along, at, from, to, y, out, rail }: { along: Along; at: number; from: number; to: number; y: number; out: 1 | -1; rail: Coat }): this {
    const bar = (a0: number, a1: number, y0: number, y1: number, deep: number, detail: boolean) => {
      const { low, high } = spanBox({ along, at, from: a0, to: a1, bottom: y0, top: y1 }, deep);
      this.block(low, high, rail, { detail, stops: false, inside: rail });
    };
    const head = y + RAIL_TALL_M;
    bar(from, to, head - RAIL_BAR_M, head, 0.07, false);
    const count = Math.max(1, Math.round((to - from) / POST_EVERY_M));
    for (let post = 0; post <= count; post++) {
      const a = Math.min(to - RAIL_BAR_M, from + ((to - from) * post) / count);
      bar(a, a + RAIL_BAR_M, y + PROUD_M, head - RAIL_BAR_M, RAIL_BAR_M, true);
    }
    const [y0, y1] = [y + 0.08, head - RAIL_BAR_M];
    this.glass.push({ corners: [point(along, from, y0, at), point(along, to, y0, at), point(along, to, y1, at), point(along, from, y1, at)], out: along === "x" ? [0, 0, out] : [out, 0, 0] });
    const shut = spanBox({ along, at, from, to, bottom: y, top: head }, 0.1);
    this.boxes.push({ ...shut, surface: "asphalt" });
    this.guards.push(shut);
    this.blocksBody(shut);
    return this;
  }

  /** Stairs, walked as the slope through their nosings, with the treads drawn and in the car's way. */
  stairs({ from, to, wideM, coat, foot, rails, rail }: StairsSpec): this {
    const along: Along = Math.abs(to[0] - from[0]) > Math.abs(to[2] - from[2]) ? "x" : "z";
    const axis = along === "x" ? 0 : 2;
    const centre = along === "x" ? from[2] : from[0];
    const way = Math.sign(to[axis] - from[axis]);
    const run = Math.abs(to[axis] - from[axis]);
    const rise = to[1] - from[1];
    if (rise <= 0) throw new Error("stairs are given from their foot up to their head");
    const count = Math.ceil(rise / RISE_M);
    const railAt = (side: "left" | "right") => {
      // Going up, right of the way (wayX, wayZ) is (-wayZ, wayX).
      const right = along === "x" ? way : -way;
      return centre + (side === "right" ? right : -right) * (wideM / 2);
    };
    for (let step = 0; step < count; step++) {
      const [near, beyond] = [from[axis] + (way * run * step) / count, from[axis] + (way * run * (step + 1)) / count];
      const top = from[1] + (rise * (step + 1)) / count - PROUD_M;
      const [a0, a1] = [Math.min(near, beyond), Math.max(near, beyond)];
      const tread = spanBox({ along, at: centre, from: a0, to: a1, bottom: foot === "open" ? top - TREAD_THICK_M : foot, top }, wideM);
      this.block(tread.low, tread.high, coat, { inside: coat, stops: false });
      this.boxes.push({ ...tread, surface: "asphalt", floor: true });
      // The body goes on and off a stair by its ends: each step's side is in its way from the stair's foot to a rail's
      // height over it, so nobody walks in under it and up through its treads.
      for (const side of ["left", "right"] as const) {
        const edge = railAt(side);
        const railed = spanBox({ along, at: edge, from: a0, to: a1, bottom: foot === "open" ? from[1] : foot, top: top + RAIL_TALL_M }, RAIL_BAR_M);
        this.blocksBody(railed);
        // To a car it's as tall all the way down as at the head: the land may bury a stair's foot and leave a rail's stub.
        if (rails.includes(side)) this.boxes.push({ low: railed.low, high: [railed.high[0], to[1] + RAIL_TALL_M, railed.high[2]], surface: "asphalt" });
        if (rails.includes(side) && step % 2 === 0) {
          const middle = (a0 + a1) / 2;
          const post = spanBox({ along, at: edge, from: middle - 0.02, to: middle + 0.02, bottom: top + PROUD_M, top: top + RAIL_TALL_M - 0.06 }, 0.04);
          this.block(post.low, post.high, rail, { inside: rail, detail: true, stops: false });
        }
      }
    }
    for (const side of rails) {
      const edge = railAt(side);
      const start = point(along, from[axis], from[1] + RAIL_TALL_M - 0.05, edge);
      const end = point(along, to[axis], to[1] + RAIL_TALL_M - 0.05, edge);
      this.piece({}, (shell) => shell.bar(start, end, RAIL_BAR_M, rail.paint, rail.finish));
    }
    // Nobody walks in at its high end from underneath it.
    if (rise > HEAD_M) this.blocksBody(spanBox({ along, at: centre, from: to[axis] - 0.03, to: to[axis] + 0.03, bottom: from[1], top: to[1] - 0.8 }, wideM));
    const side = wideM / 2;
    const [a0, a1] = [Math.min(from[axis], to[axis]), Math.max(from[axis], to[axis])];
    const rect: PlanRect = along === "x" ? [a0, centre - side, a1, centre + side] : [centre - side, a0, centre + side, a1];
    this.floors.push({ outline: rectOutline(rect), height: { from, to } });
    return this;
  }

  /** Anything that isn't boxes, drawn at its own origin by the kit's shell and stood at a place. */
  piece(place: Placed, draw: (shell: Shell) => void, { solid, detail = false }: PieceOptions = {}): this {
    this.near.within(place, () => draw(this.near));
    if (!detail) this.far.within(place, () => draw(this.far));
    if (!solid) return this;
    const { x = 0, y = 0, z = 0, yaw = 0 } = place;
    const [x0, z0, x1, z1] = solid.rect;
    const [midX, midZ] = [(x0 + x1) / 2, (z0 + z1) / 2];
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    const [centreX, centreZ] = [x + midX * cos + midZ * sin, z - midX * sin + midZ * cos];
    const [halfX, halfZ] = [(x1 - x0) / 2, (z1 - z0) / 2];
    this.solids.push({ kind: "box", centre: [centreX, centreZ], half: [halfX, halfZ], yaw, bottom: y, top: y + solid.tallM });
    const [spanX, spanZ] = [Math.abs(halfX * cos) + Math.abs(halfZ * sin), Math.abs(halfX * sin) + Math.abs(halfZ * cos)];
    this.boxes.push({ low: [centreX - spanX, y, centreZ - spanZ], high: [centreX + spanX, y + solid.tallM, centreZ + spanZ], surface: "asphalt" });
    return this;
  }

  /** An up-and-over door in an opening the wall already has: the day comes into its room as far as it's open. */
  garageDoor(door: GarageDoor, coat: Coat, trim: Coat): this {
    const { at, yaw, wideM, tallM, room } = door;
    const panel = new Shell("near");
    const half = wideM / 2 - 0.03;
    panel.box([-half, -tallM + 0.01, -0.06], [half, 0, 0], coat.paint, coat.finish, []);
    for (let line = 1; line < 5; line++) {
      const y = (-tallM * line) / 5;
      panel.box([-half + 0.05, y - 0.02, 0], [half - 0.05, y + 0.02, 0.018], trim.paint, trim.finish, ["north"]);
    }
    panel.box([-0.22, -tallM + 0.25, 0], [0.22, -tallM + 0.31, 0.05], trim.paint, trim.finish, ["north"]);
    this.panels.push(panel.build());
    this.doors.push(door);
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    const corner = (u: number, v: number): V3 => [at[0] + u * cos, at[1] + v, at[2] - u * sin];
    this.room(room).openings.push({ corners: [corner(-wideM / 2, 0), corner(wideM / 2, 0), corner(wideM / 2, tallM), corner(-wideM / 2, tallM)] });
    this.shut.within({ x: at[0], y: at[1] + tallM, z: at[2], yaw }, () => this.shut.box([-half, -tallM + 0.01, -0.06], [half, 0, 0], coat.paint, coat.finish, []));
    return this;
  }

  /** The room over every floor with a balustrade along it. */
  private guardedFloors(): Space[] {
    const guarded = ({ low, high }: Space) =>
      this.guards.some(
        (guard) =>
          Math.abs(guard.low[1] - high[1]) < GUARDS_M &&
          guard.low[0] < high[0] + GUARDS_M && guard.high[0] > low[0] - GUARDS_M &&
          guard.low[2] < high[2] + GUARDS_M && guard.high[2] > low[2] - GUARDS_M,
      );
    return this.slabs.filter(guarded).map(({ low, high }) => ({ low: [low[0], high[1], low[2]], high: [high[0], high[1] + NO_CARS_UP_M, high[2]] }));
  }

  build(rest: {
    /** The edge of where the player walks. */
    within: readonly (readonly [number, number])[];
    /** Where they may walk on the land as it lies. */
    land: readonly PlanRect[];
    bays: readonly Spot[];
    standby: Spot;
    parking: readonly PlanRect[];
    footprints: readonly Footprint[];
    pads: readonly Pad[];
    views: readonly View[];
  }): HomeDefinition {
    const { within, land, ...data } = rest;
    const near: Sorted = { outside: new Shell(), inside: new Shell() };
    sortBlocks(this.blocks, this.rooms, near);
    sortPieces(this.near.build(), this.rooms, near);
    // From far off nothing is seen into a room: the far version is the outside alone, its glass and doors shut.
    const far: Sorted = { outside: new Shell(), inside: new Shell() };
    sortBlocks(this.blocks.filter((block) => !block.detail), this.rooms, far);
    sortPieces(this.far.build(), this.rooms, far);
    for (const { corners, out } of this.glass) {
      const [a, b, c, d] = corners;
      const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]];
      const facing = (u[1] * v[2] - u[2] * v[1]) * out[0] + (u[2] * v[0] - u[0] * v[2]) * out[1] + (u[0] * v[1] - u[1] * v[0]) * out[2];
      const shut = facing >= 0 ? corners : ([b, a, d, c] as const);
      this.shut.quad(...shut, "wall-glass", SHUT_GLASS);
    }
    const shut = this.shut.build();
    const rooms = this.rooms.map(({ id, spaces, windows, openings, light }): HomeRoom => ({ id, spaces, windows, openings, light }));
    return {
      ...LISTINGS[this.design],
      ...data,
      design: this.design,
      art: { outside: near.outside.build(), inside: near.inside.build(), far: joinSoups([far.outside.build(), shut]), shut, doorPanels: this.panels },
      rooms,
      glass: this.glass,
      place: { within, floors: [...this.floors, ...land.map((rect): Floor => ({ outline: rectOutline(rect), height: "ground" }))], solids: this.solids },
      boxes: this.boxes,
      noCars: this.guardedFloors(),
      doors: this.doors,
    };
  }
}
