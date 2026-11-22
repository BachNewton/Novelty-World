import { Matrix4, Vector3, Vector4, type Node } from "three/webgpu";
import { Break, cross, float, Fn, If, int, inverseSqrt, Loop, mix, select, smoothstep, uniformArray, varying, vec3, vec4, positionWorld } from "three/tsl";
import { themeColor } from "@/shared/lib/three/theme-color";
import { sharedUniform } from "../art/shared-uniform";
import { SUN_AMBIENT, SUN_SHARE, type LampLight } from "../art/dealers/material";
import type { LiveSun } from "../art/sun";
import type { Paint, V3 } from "../art/dealers/shell";
import { skyPatches, type SkyPatch } from "./panes";
import { MOST_LAMPS_A_PLACE, MOST_ROOMS, MOST_SPACES, MOST_WINDOWS_A_PLACE, type Lamp, type LitRoom, type RoomLight, type Window } from "./place";

/*
 * A place's light as uniforms, so every place is lit by one shader, built before the drive: its light is numbers
 * written into it on entering, in the scene's metres, where it stands. A place has rooms (a dealership one, a home
 * several), and a point sums only its own room's:
 *
 * - The room's lamps. Each is a segment, a point's two ends the same, with an optional cone, so points, spots and
 *   strips are one sum.
 * - The day through its windows, at the hour's light, as the world outside is lit by it. Each patch of sky, panes
 *   with only mullions between making one (`walk-in/panes.ts`), gives a face its form factor, from its four corners
 *   (Lambert's formula for a polygon, each edge's angle by a fitted curve rather than an arccosine), and within a hand
 *   or two of the glass its panes one by one, so a mullion's side is lit by the pane beside it. So the light falls
 *   off away from a window and with how a face is turned to it, and a face that can't see it gets none. And the sun
 *   shines in where its ray through a point passes through a pane, mullions and all, so a patch of sunlight lies on
 *   the floor and climbs the cars as the hour moves it: asked only of a face turned to a sun that's up, and only
 *   until a pane answers. Nothing in a room casts a shadow.
 *
 * What falls off smoothly, the lamps and the sky, a car takes at its vertices, which are a hand apart, and only the
 * sun's patch at each pixel.
 *
 * The game has no exposure of its own: a colour is its light. By day the eye is set for the day outside, so the room's
 * own light counts for less than by night, and a sunny window reads brighter than a lamp-lit wall, as it does to an eye.
 */

/** A spot's light fades over this much of its cone's edge. */
const CONE_SOFTNESS = 0.12;
/** What a point takes of the light from all round it (the lamps' reach, the sky's): a point's whole sum is a face turned every way at once. */
const ALL_ROUND = 0.5;
/** A car takes a little more of a room's ambient than the room does, its gloss catching what's round it. */
const CAR_AMBIENT_LIFT = 1.15;
/** The share of the room's own light (its ambient and lamps) seen by full day, against all of it by night. */
const OWN_LIGHT_BY_DAY = 0.6;
/** How bright the day is, the hour's light on white, where the eye starts to set itself for it and where it is set. */
const DAY_FROM = 0.2;
const DAY_FULL = 0.8;
/** Under this the sun is down, or hidden, and no patch of it is looked for. */
const SUN_UP = 0.002;
/** Nearer a patch's glass than this its panes are summed apart: past it their mullions change its light under a hundredth. */
const PANES_APART_M = 0.4;
/** A face asks which room it's in from this far in front of it, where it can't be in a wall. */
const IN_FRONT_M = 0.03;
const HIGHLIGHT_POWER = 180;
/** A face with less gloss than this takes no highlight, and works none out. */
const NO_GLOSS = 0.001;

// What the one array holds, in rows of four: each kind's records after the last's.
const ROOM_ROWS = 5;
const SPACE_ROWS = 2;
const LAMP_ROWS = 4;
const PATCH_ROWS = 5;
const PANE_ROWS = 4;
const SPACES_AT = MOST_ROOMS * ROOM_ROWS;
const LAMPS_AT = SPACES_AT + MOST_SPACES * SPACE_ROWS;
const PATCHES_AT = LAMPS_AT + MOST_LAMPS_A_PLACE * LAMP_ROWS;
// A patch of several panes has each of them after the patches too.
const PANES_AT = PATCHES_AT + 2 * MOST_WINDOWS_A_PLACE * PATCH_ROWS;
const ROWS = PANES_AT + MOST_WINDOWS_A_PLACE * PANE_ROWS;

const linear = (paint: Paint) => {
  const { r, g, b } = themeColor(`--color-aland-drive-${paint}`);
  return new Vector3(r, g, b);
};

/** An edge's share of a polygon's form factor, by the cosine of the angle it spans: its angle over its sine, over 2π (Hill's fit, within a 0.3%). */
const edgeShare = (cosine: Node<"float">) => {
  const size = cosine.abs();
  const fitted = float(0.8543985).add(float(0.4965155).add(size.mul(0.0145206)).mul(size)).div(float(3.417594).add(float(4.1616724).add(size).mul(size)));
  const obtuse = inverseSqrt(float(1).sub(cosine.mul(cosine)).max(1e-7)).mul(0.5).sub(fitted);
  return mix(obtuse, fitted, select(cosine.greaterThan(0), float(1), float(0)));
};

/** What the room takes from the world outside. */
export interface Daylight {
  /** The live sun, as long as it is strong. */
  sun: LiveSun;
  /**
   * The hour's light on a white surface outdoors, as the world's colours take it: a node of its own at each place it's
   * read, since a car's paint and its lining are two branches, and a node two branches share is nothing in the second.
   */
  light: () => Node<"vec3">;
}

export interface RoomLighting extends LampLight {
  /** The place's own ambient, and what its glass mirrors: the dealership's, or a home's `elsewhere` room's. */
  readonly ambient: Node<"vec3">;
  readonly mirrors: readonly [Node<"vec3">, Node<"vec3">];
  /** A place of one room, its own metres placed in the scene by `frame`: a dealership. */
  set(light: RoomLight, windows: readonly Window[], frame: Matrix4): void;
  /** A place of several rooms, each point lit by the room it's in and one in none by `elsewhere`'s. */
  setRooms(rooms: readonly LitRoom[], frame: Matrix4, elsewhere: number): void;
  /** Lights nowhere: no place has the light. */
  clear(): void;
  /** How far open each of the rooms' openings is, in the rooms' order, from 0 to 1: the day comes in so far. */
  setOpen(opening: number, share: number): void;
  /** True where a point is in one of the place's rooms: none are, in a place of one. */
  indoors(position: Node<"vec3">): Node<"bool">;
  /** A car standing in the place: its colour under the light reaching it. */
  onCar(colour: Node<"vec3">): Node<"vec3">;
  /** 1 where a car's surface is in one of the place's rooms, blended over the triangle a room's edge crosses. */
  readonly carIndoors: Node<"float">;
  /** Where the cars take their direct light from, for a car's sun: down, as strong as the room's lamps. */
  readonly overhead: LiveSun["toSun"];
}

interface Opening {
  patch: number;
  pane: number;
  corners: readonly [Vector3, Vector3, Vector3, Vector3];
}

export function createRoomLighting(day: Daylight): RoomLighting {
  const data = Array.from({ length: ROWS }, () => new Vector4());
  const table = uniformArray<"vec4">(data, "vec4");
  const ambientLight = sharedUniform(new Vector3());
  const low = sharedUniform(new Vector3());
  const high = sharedUniform(new Vector3());
  const overhead = sharedUniform(new Vector3(0, 0.3, 0));
  const toPlace = sharedUniform(new Matrix4());
  const spaces = sharedUniform(0, "int");
  const elsewhere = sharedUniform(0, "int");

  const rowOf = (base: number, size: number, index: Node<"int">, row: number) => table.element(index.mul(size).add(base + row));
  const whole = (value: Node<"float">) => int(value.add(0.5));

  const ownSeenNow = () => mix(float(1), float(OWN_LIGHT_BY_DAY), smoothstep(float(DAY_FROM), float(DAY_FULL), day.light().dot(vec3(0.2126, 0.7152, 0.0722))));
  const ambient = ambientLight.mul(ownSeenNow());
  const toSun = day.sun.toSun;
  const towardsSun = toSun.div(toSun.length().max(1e-6));

  /** The room a point is in, or `none`. Statements in the function it's called from. */
  const findRoom = (position: Node<"vec3">, none: Node<"int">) => {
    const room = none.toVar();
    If(spaces.greaterThan(0), () => {
      const local = toPlace.mul(vec4(position, 1)).xyz.toVar();
      Loop({ start: 0, end: spaces, type: "int", condition: "<" }, ({ i }: { i: Node<"int"> }) => {
        const lowest = rowOf(SPACES_AT, SPACE_ROWS, i, 0);
        const highest = rowOf(SPACES_AT, SPACE_ROWS, i, 1);
        If(local.greaterThanEqual(lowest.xyz).all().and(local.lessThanEqual(highest.xyz).all()), () => {
          room.assign(whole(lowest.w));
          Break();
        });
      });
    });
    return room;
  };

  /** A room's lamps summed at a point, on a face turned to `normal` or all round it, and their highlight along `mirrored` where it's glossy. */
  const sumLamps = (room: Node<"int">, position: Node<"vec3">, normal: Node<"vec3"> | null, shiny: { mirrored: Node<"vec3">; gloss: Node<"float"> } | null) => {
    const sum = vec3(0, 0, 0).toVar();
    const highlight = vec3(0, 0, 0).toVar();
    const ranges = rowOf(0, ROOM_ROWS, room, 0).toVar();
    Loop({ start: whole(ranges.x), end: whole(ranges.y), type: "int", condition: "<" }, ({ i }: { i: Node<"int"> }) => {
      const a = rowOf(LAMPS_AT, LAMP_ROWS, i, 0).toVar();
      const b = rowOf(LAMPS_AT, LAMP_ROWS, i, 1).toVar();
      const along = b.xyz.sub(a.xyz).toVar();
      const share = position.sub(a.xyz).dot(along).div(along.dot(along).max(1e-6)).clamp(0, 1);
      const offset = a.xyz.add(along.mul(share)).sub(position).toVar();
      const distance = offset.length().max(1e-3).toVar();
      const direction = offset.div(distance).toVar();
      const over = distance.div(a.w);
      const falloff = float(1).div(float(1).add(over.mul(over)));
      const cone = smoothstep(b.w, b.w.add(CONE_SOFTNESS), direction.negate().dot(rowOf(LAMPS_AT, LAMP_ROWS, i, 3).xyz));
      const light = rowOf(LAMPS_AT, LAMP_ROWS, i, 2).xyz.mul(falloff).mul(cone).toVar();
      sum.addAssign(normal === null ? light : light.mul(normal.dot(direction).max(0)));
      if (shiny) {
        If(shiny.gloss.greaterThan(NO_GLOSS), () => {
          highlight.addAssign(light.mul(shiny.mirrored.dot(direction).max(0).pow(HIGHLIGHT_POWER)));
        });
      }
    });
    return { sum, highlight };
  };

  /** The sky through one patch, as a share of a whole one, on a face turned to `normal` or all round a point for null. */
  const patchSky = (patch: Node<"int">, position: Node<"vec3">, normal: Node<"vec3"> | null) => {
    const corners = [0, 1, 2, 3].map((corner) => rowOf(PATCHES_AT, PATCH_ROWS, patch, corner).toVar());
    const rays = corners.map((corner) => corner.xyz.sub(position).normalize().toVar());
    const seen = vec3(0, 0, 0).toVar();
    rays.forEach((ray, corner) => {
      const next = rays[(corner + 1) % 4];
      seen.addAssign(cross(ray, next).mul(edgeShare(ray.dot(next).clamp(-1, 1))));
    });
    if (normal === null) return seen.length().mul(ALL_ROUND).mul(corners[0].w);
    // Its way is round the patch's corners, which a room may give either way round: towards the patch is what lights.
    const middle = corners[0].xyz.add(corners[2].xyz).mul(0.5).sub(position);
    const towards = select(seen.dot(middle).lessThan(0), float(-1), float(1));
    return normal.dot(seen).mul(towards).max(0).mul(corners[0].w);
  };

  /** The share of a whole sky a face takes through a room's patches, or a point all round it for null. */
  const sumSky = (room: Node<"int">, position: Node<"vec3">, normal: Node<"vec3"> | null) => {
    const sky = float(0).toVar();
    const ranges = rowOf(0, ROOM_ROWS, room, 0).toVar();
    Loop({ start: whole(ranges.z), end: whole(ranges.w), type: "int", condition: "<" }, ({ i }: { i: Node<"int"> }) => {
      if (normal === null) {
        // A car's vertices are never in the glass: the whole patch is what they see.
        sky.addAssign(patchSky(i, position, null));
        return;
      }
      const plane = rowOf(PATCHES_AT, PATCH_ROWS, i, 4).toVar();
      const first = whole(rowOf(PATCHES_AT, PATCH_ROWS, i, 1).w).toVar();
      const count = whole(rowOf(PATCHES_AT, PATCH_ROWS, i, 2).w).toVar();
      If(count.greaterThan(0).and(position.dot(plane.xyz).sub(plane.w).abs().lessThan(PANES_APART_M)), () => {
        // Its own loop's index shadows the patch's, which nothing in here reads.
        Loop({ start: 0, end: count, type: "int", condition: "<" }, ({ i: member }: { i: Node<"int"> }) => {
          sky.addAssign(patchSky(first.add(member), position, normal));
        });
      }).Else(() => {
        sky.addAssign(patchSky(i, position, normal));
      });
    });
    return sky;
  };

  /** The sun's share on a face it shines on through one of a room's panes, or none. */
  const sumSun = (room: Node<"int">, position: Node<"vec3">, normal: Node<"vec3"> | null) => {
    const turned = (normal === null ? toSun.length().mul(ALL_ROUND) : normal.dot(toSun)).toVar();
    const sunned = float(0).toVar();
    If(turned.greaterThan(SUN_UP), () => {
      const ranges = rowOf(0, ROOM_ROWS, room, 1).toVar();
      const ray = towardsSun.toVar();
      Loop({ start: whole(ranges.x), end: whole(ranges.y), type: "int", condition: "<" }, ({ i }: { i: Node<"int"> }) => {
        const offset = position.sub(rowOf(PANES_AT, PANE_ROWS, i, 0).xyz).toVar();
        const facing = rowOf(PANES_AT, PANE_ROWS, i, 3).xyz.toVar();
        const through = facing.dot(ray).toVar();
        const before = facing.dot(offset).negate().toVar();
        // The pane is ahead along the ray where both are of one sign.
        If(before.mul(through).greaterThan(0), () => {
          const hit = offset.add(ray.mul(before.div(through))).toVar();
          const across = hit.dot(rowOf(PANES_AT, PANE_ROWS, i, 1).xyz).toVar();
          const up = hit.dot(rowOf(PANES_AT, PANE_ROWS, i, 2).xyz).toVar();
          If(across.greaterThan(0).and(across.lessThan(1)).and(up.greaterThan(0)).and(up.lessThan(1)), () => {
            sunned.assign(turned);
            Break();
          });
        });
      });
    });
    return sunned.mul(SUN_SHARE);
  };

  // A car's share of what falls off smoothly and, beside it, whether it's indoors, worked out at its vertices: one
  // varying, and one node for every car's material.
  const aroundCar = varying(
    Fn(([at]: [Node<"vec3">]) => {
      // Read before any branch: three writes a varying where it's first read, and `positionWorld` is every fragment's
      // too, which the haze measures from. In a branch it would be zero, the scene's origin, wherever no home is lit.
      const position = at.toVar();
      const found = findRoom(position, int(-1));
      const indoors = select(found.lessThan(0), float(0), float(1)).toVar();
      const room = select(found.lessThan(0), elsewhere, found).toVar();
      const ownSeen = ownSeenNow().toVar();
      const { sum } = sumLamps(room, position, null, null);
      const own = rowOf(0, ROOM_ROWS, room, 2).xyz.mul(CAR_AMBIENT_LIFT).add(sum).mul(ownSeen);
      return vec4(own.add(day.light().mul(sumSky(room, position, null).mul(SUN_AMBIENT))), indoors);
    })(positionWorld),
  );
  const sunOnCar = Fn(([position]: [Node<"vec3">]) => day.light().mul(sumSun(findRoom(position, elsewhere), position, null)));

  const placed = new Vector3();
  const setRow = (row: number, { x, y, z }: { x: number; y: number; z: number }, w = 0) => data[row].set(x, y, z, w);
  const inScene = (frame: Matrix4, at: V3) => new Vector3(...at).applyMatrix4(frame);

  const writeLamp = (index: number, lamp: Lamp, frame: Matrix4) => {
    const row = LAMPS_AT + index * LAMP_ROWS;
    const [start, end] = lamp.kind === "strip" ? [lamp.from, lamp.to] : [lamp.at, lamp.at];
    setRow(row, placed.set(...start).applyMatrix4(frame), lamp.reachM);
    setRow(row + 1, placed.set(...end).applyMatrix4(frame), lamp.kind === "spot" ? Math.cos(((lamp.coneDeg / 2) * Math.PI) / 180) : -2);
    setRow(row + 2, linear(lamp.paint).multiplyScalar(lamp.power));
    setRow(row + 3, lamp.kind === "spot" ? placed.set(...lamp.aim).transformDirection(frame) : placed.set(0, 0, 0));
  };
  const writePatch = (index: number, corners: readonly Vector3[], share: number, members = { first: 0, count: 0 }) => {
    const row = PATCHES_AT + index * PATCH_ROWS;
    const ofCorner = [share, members.first, members.count, 0];
    corners.forEach((corner, k) => setRow(row + k, corner, ofCorner[k]));
    const facing = new Vector3().crossVectors(corners[1].clone().sub(corners[0]), corners[3].clone().sub(corners[0])).normalize();
    setRow(row + 4, facing, facing.dot(corners[0]));
  };
  const writePane = (index: number, [a, b, , d]: readonly Vector3[]) => {
    const row = PANES_AT + index * PANE_ROWS;
    const across = b.clone().sub(a);
    const up = d.clone().sub(a);
    const facing = new Vector3().crossVectors(across, up).normalize();
    setRow(row, a);
    // Where across it and up it a point of it is, from 0 to 1; a pane shut to nothing holds no point.
    setRow(row + 1, across.lengthSq() > 0 ? across.divideScalar(across.lengthSq()) : across);
    setRow(row + 2, up.lengthSq() > 0 ? up.divideScalar(up.lengthSq()) : up);
    setRow(row + 3, facing);
  };

  let openings: Opening[] = [];

  function setRooms(rooms: readonly LitRoom[], frame: Matrix4, none: number) {
    const boxes = rooms.flatMap((room, index) => room.spaces.map((space) => ({ space, index })));
    const patches: SkyPatch[][] = rooms.map(({ windows }) => skyPatches(windows));
    const counted = (count: (room: LitRoom, index: number) => number) => rooms.reduce((sum, room, index) => sum + count(room, index), 0);
    const totals = [
      ["rooms", rooms.length, MOST_ROOMS],
      ["boxes of rooms", boxes.length, MOST_SPACES],
      ["lamps", counted(({ light }) => light.lamps.length), MOST_LAMPS_A_PLACE],
      ["windows", counted(({ windows, openings: open = [] }) => windows.length + open.length), MOST_WINDOWS_A_PLACE],
    ] as const;
    for (const [what, count, most] of totals) if (count > most) throw new Error(`${count} ${what}, more than ${most}`);

    boxes.forEach(({ space, index }, box) => {
      data[SPACES_AT + box * SPACE_ROWS].set(...space.low, index);
      data[SPACES_AT + box * SPACE_ROWS + 1].set(...space.high, 0);
    });
    spaces.value = boxes.length;
    elsewhere.value = none;
    toPlace.value.copy(frame).invert();

    openings = [];
    let [lamp, patch, pane] = [0, 0, 0];
    // Where the patches' own panes are written, after every room's patches.
    let member = counted(({ openings: open = [] }, index) => patches[index].length + open.length);
    rooms.forEach(({ light, windows, openings: open = [] }, index) => {
      const row = index * ROOM_ROWS;
      const [firstLamp, firstPatch, firstPane] = [lamp, patch, pane];
      for (const each of light.lamps) writeLamp(lamp++, each, frame);
      for (const { corners, share, panes } of patches[index]) {
        const members = { first: member, count: panes.length > 1 ? panes.length : 0 };
        writePatch(patch++, corners.map((corner) => inScene(frame, corner)), share, members);
        if (members.count === 0) continue;
        for (const each of panes) writePatch(member++, each.map((corner) => inScene(frame, corner)), 1);
      }
      for (const { corners } of windows) writePane(pane++, corners.map((corner) => inScene(frame, corner)));
      for (const { corners } of open) {
        const whole: Opening["corners"] = [inScene(frame, corners[0]), inScene(frame, corners[1]), inScene(frame, corners[2]), inScene(frame, corners[3])];
        openings.push({ patch, pane, corners: whole });
        writePatch(patch++, whole, 1);
        writePane(pane++, whole);
      }
      data[row].set(firstLamp, lamp, firstPatch, patch);
      data[row + 1].set(firstPane, pane, 0, 0);
      setRow(row + 2, linear(light.ambientPaint).multiplyScalar(light.ambient));
      setRow(row + 3, linear(light.mirrors[0]));
      setRow(row + 4, linear(light.mirrors[1]));
    });

    const { light } = rooms[none];
    ambientLight.value.copy(linear(light.ambientPaint).multiplyScalar(light.ambient));
    low.value.copy(linear(light.mirrors[0]));
    high.value.copy(linear(light.mirrors[1]));
    const brightest = light.lamps.reduce((sum, each) => sum + each.power, 0) / Math.max(light.lamps.length, 1);
    overhead.value.set(0, 0.25 + 0.4 * brightest, 0);
  }

  return {
    ambient,
    mirrors: [low, high],
    overhead,
    set: (light, windows, frame) => setRooms([{ spaces: [], windows, light }], frame, 0),
    setRooms,
    clear() {
      for (let row = 0; row < SPACES_AT; row++) data[row].set(0, 0, 0, 0);
      spaces.value = 0;
      elsewhere.value = 0;
      openings = [];
    },
    setOpen(opening, share) {
      const { patch, pane, corners } = openings[opening];
      const [a, b, c, d] = corners;
      const opened = [a, b, b.clone().lerp(c, share), a.clone().lerp(d, share)];
      writePatch(patch, opened, share > 0 ? 1 : 0);
      writePane(pane, opened);
    },
    indoors: Fn(([position]: [Node<"vec3">]) => findRoom(position, int(-1)).greaterThanEqual(0)),
    onCar: (colour) => colour.mul(aroundCar.xyz.add(sunOnCar(positionWorld))),
    carIndoors: aroundCar.w,
    at(position, normal, mirrored, gloss) {
      const room = findRoom(position.add(normal.mul(IN_FRONT_M)), elsewhere);
      const ownSeen = ownSeenNow().toVar();
      const { sum, highlight } = sumLamps(room, position, normal, { mirrored, gloss });
      const sky = sumSky(room, position, normal);
      const sun = sumSun(room, position, normal);
      return {
        ambient: rowOf(0, ROOM_ROWS, room, 2).xyz.mul(ownSeen),
        mirrors: [rowOf(0, ROOM_ROWS, room, 3).xyz, rowOf(0, ROOM_ROWS, room, 4).xyz],
        sum: sum.mul(ownSeen).add(day.light().mul(sky.mul(SUN_AMBIENT).add(sun))),
        highlight: highlight.mul(ownSeen),
      };
    },
  };
}
