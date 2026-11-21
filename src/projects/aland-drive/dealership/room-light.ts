import { Vector3, Vector4, type Matrix4, type Node } from "three/webgpu";
import { acos, cross, float, Fn, Loop, mix, select, smoothstep, uniformArray, vec3 } from "three/tsl";
import { themeColor } from "@/shared/lib/three/theme-color";
import { sharedUniform } from "../art/shared-uniform";
import { SUN_AMBIENT, SUN_SHARE, type LampLight } from "../art/dealers/material";
import type { LiveSun } from "../art/sun";
import type { Paint } from "../art/dealers/shell";
import { MOST_LAMPS, MOST_WINDOWS, type Lamp, type RoomLight, type Window } from "./interior";

/*
 * A room's light as uniforms, so every room is lit by one shader, built before the drive: a room's light is numbers
 * written into it on entering, in the scene's metres, where the room stands. Two lights are summed, each over only as
 * many as the room has:
 *
 * - Its lamps. Each is a segment, a point's two ends the same, with an optional cone, so points, spots and strips are one sum.
 * - The day through its windows, at the hour's light, as the world outside is lit by it. Each pane is a patch of sky:
 *   what a face takes from it is the pane's form factor, worked out exactly from its four corners (Lambert's formula
 *   for a polygon), so the light falls off away from a window and with how a face is turned to it, and a face that
 *   can't see it gets none. And the sun shines in where its ray through a point passes through a pane, so a patch of
 *   sunlight lies on the floor and climbs the cars as the hour moves it. Nothing in the room casts a shadow.
 *
 * The game has no exposure of its own: a colour is its light. By day the eye is set for the day outside, so the room's
 * own light counts for less than by night, and a sunny window reads brighter than a lamp-lit wall, as it does to an eye.
 */

/** A spot's light fades over this much of its cone's edge. */
const CONE_SOFTNESS = 0.12;
/** What a face takes of the light from all round it (the lamps' reach, the sky's): a point's whole sum is a face turned every way at once. */
const ALL_ROUND = 0.5;
/** The share of the room's own light (its ambient and lamps) seen by full day, against all of it by night. */
const OWN_LIGHT_BY_DAY = 0.6;
/** How bright the day is, the hour's light on white, where the eye starts to set itself for it and where it is set. */
const DAY_FROM = 0.2;
const DAY_FULL = 0.8;

const linear = (paint: Paint) => {
  const { r, g, b } = themeColor(`--color-aland-drive-${paint}`);
  return new Vector3(r, g, b);
};

/** What the room takes from the world outside. */
export interface Daylight {
  /** The live sun, as long as it is strong. */
  sun: LiveSun;
  /** The hour's light on a white surface outdoors, as the world's colours take it. */
  light: Node<"vec3">;
}

export interface RoomLighting extends LampLight {
  /** A room's light and windows, its own metres placed in the scene by `frame`. */
  set(light: RoomLight, windows: readonly Window[], frame: Matrix4): void;
  /** Where the cars take their direct light from, for a car's sun: down, as strong as the room's lamps. */
  readonly overhead: LiveSun["toSun"];
}

export function createRoomLighting(day: Daylight): RoomLighting {
  const blank = (count: number) => Array.from({ length: count }, () => new Vector4());
  /** From: a point's place, a strip's first end; w its reach. */
  const from = blank(MOST_LAMPS);
  /** To: a strip's other end, or the same place again; w the cosine of a spot's cone, below -1 for none. */
  const to = blank(MOST_LAMPS);
  /** Its colour at its brightness. */
  const colour = blank(MOST_LAMPS);
  /** Where a spot aims. */
  const aim = blank(MOST_LAMPS);
  const fromNode = uniformArray<"vec4">(from, "vec4");
  const toNode = uniformArray<"vec4">(to, "vec4");
  const colourNode = uniformArray<"vec4">(colour, "vec4");
  const aimNode = uniformArray<"vec4">(aim, "vec4");
  const ambientLight = sharedUniform(new Vector3());
  const low = sharedUniform(new Vector3());
  const high = sharedUniform(new Vector3());
  const overhead = sharedUniform(new Vector3(0, 0.3, 0));
  const count = sharedUniform(0, "int");
  /** Each pane's four corners, an array for each. */
  const corners = [0, 1, 2, 3].map(() => blank(MOST_WINDOWS));
  const cornerNodes = corners.map((each) => uniformArray<"vec4">(each, "vec4"));
  const panes = sharedUniform(0, "int");

  /** One lamp's light at a point, and the way to the lamp from it. */
  const lampAt = (index: Node<"int">, position: Node<"vec3">) => {
    const a = fromNode.element(index);
    const b = toNode.element(index);
    const along = b.xyz.sub(a.xyz);
    const share = position.sub(a.xyz).dot(along).div(along.dot(along).max(1e-6)).clamp(0, 1);
    const offset = a.xyz.add(along.mul(share)).sub(position);
    const distance = offset.length().max(1e-3);
    const direction = offset.div(distance);
    const falloff = float(1).div(float(1).add(distance.div(a.w).pow(2)));
    const cone = smoothstep(b.w, b.w.add(CONE_SOFTNESS), direction.negate().dot(aimNode.element(index).xyz));
    return { light: colourNode.element(index).xyz.mul(falloff).mul(cone), direction };
  };

  const daylit = smoothstep(float(DAY_FROM), float(DAY_FULL), day.light.dot(vec3(0.2126, 0.7152, 0.0722)));
  const ownSeen = mix(float(1), float(OWN_LIGHT_BY_DAY), daylit);
  const ambient = ambientLight.mul(ownSeen);
  const toSun = day.sun.toSun;
  const towardsSun = toSun.div(toSun.length().max(1e-6));
  /**
   * One pane seen from a point: the sky it shows as a vector, whose dot with a face's normal is the share of a whole
   * sky's light that face takes from it, and whether the sun's ray through the point passes through it.
   */
  const paneAt = (index: Node<"int">, position: Node<"vec3">) => {
    const at = cornerNodes.map((node) => node.element(index).xyz);
    const rays = at.map((corner) => corner.sub(position).normalize());
    let sky: Node<"vec3"> = vec3(0, 0, 0);
    rays.forEach((ray, k) => {
      const next = rays[(k + 1) % 4];
      const across = cross(ray, next);
      sky = sky.add(across.mul(acos(ray.dot(next).clamp(-1, 1)).div(across.length().max(1e-6))));
    });
    // Its way is round the pane's corners, which a room may give either way round: towards the pane is what lights.
    const middle = at[0].add(at[2]).mul(0.5).sub(position);
    const seen = sky.mul(select(sky.dot(middle).lessThan(0), float(-1), float(1)).div(2 * Math.PI));
    const normal = cross(at[1].sub(at[0]), at[2].sub(at[0]));
    const facing = normal.dot(towardsSun);
    const along = at[0].sub(position).dot(normal).div(select(facing.abs().lessThan(1e-6), float(1e-6), facing));
    const hit = position.add(towardsSun.mul(along));
    let inside = along.greaterThan(0);
    at.forEach((corner, k) => {
      inside = inside.and(cross(at[(k + 1) % 4].sub(corner), hit.sub(corner)).dot(normal).greaterThanEqual(0));
    });
    return { sky: seen, sunlit: select(inside, float(1), float(0)) };
  };

  /** The day reaching a point through every pane, on a face turned to `normal`, or all round it for null. */
  const daylightAt = (position: Node<"vec3">, normal: Node<"vec3"> | null) => {
    const sky = float(0).toVar();
    const sunlit = float(0).toVar();
    Loop({ start: 0, end: panes, type: "int", condition: "<" }, ({ i }: { i: Node<"int"> }) => {
      const pane = paneAt(i, position);
      sky.addAssign(normal === null ? pane.sky.length().mul(ALL_ROUND) : normal.dot(pane.sky).max(0));
      sunlit.assign(sunlit.max(pane.sunlit));
    });
    const sun = normal === null ? toSun.length().mul(ALL_ROUND) : normal.dot(toSun).max(0);
    return day.light.mul(sky.mul(SUN_AMBIENT).add(sunlit.mul(sun).mul(SUN_SHARE)));
  };

  // Each sums only the room's own lamps and panes: a room of five pays for five.
  const reaching = Fn(([position]: [Node<"vec3">]) => {
    const sum = vec3(0, 0, 0).toVar();
    Loop({ start: 0, end: count, type: "int", condition: "<" }, ({ i }: { i: Node<"int"> }) => {
      sum.addAssign(lampAt(i, position).light);
    });
    return sum.mul(ownSeen).add(daylightAt(position, null));
  });
  const facing = Fn(([position, normal]: [Node<"vec3">, Node<"vec3">]) => {
    const sum = vec3(0, 0, 0).toVar();
    Loop({ start: 0, end: count, type: "int", condition: "<" }, ({ i }: { i: Node<"int"> }) => {
      const { light, direction } = lampAt(i, position);
      sum.addAssign(light.mul(normal.dot(direction).max(0)));
    });
    return sum.mul(ownSeen).add(daylightAt(position, normal));
  });
  const glinting = Fn(([position, mirrored]: [Node<"vec3">, Node<"vec3">]) => {
    const sum = vec3(0, 0, 0).toVar();
    Loop({ start: 0, end: count, type: "int", condition: "<" }, ({ i }: { i: Node<"int"> }) => {
      const { light, direction } = lampAt(i, position);
      sum.addAssign(light.mul(mirrored.dot(direction).max(0).pow(180)));
    });
    return sum.mul(ownSeen);
  });

  const placed = new Vector3();
  const write = (index: number, lamp: Lamp | undefined, frame: Matrix4) => {
    if (!lamp) {
      from[index].set(0, -1000, 0, 1);
      to[index].set(0, -1000, 0, -2);
      colour[index].set(0, 0, 0, 0);
      aim[index].set(0, -1, 0, 0);
      return;
    }
    const [start, end] = lamp.kind === "strip" ? [lamp.from, lamp.to] : [lamp.at, lamp.at];
    placed.set(...start).applyMatrix4(frame);
    from[index].set(placed.x, placed.y, placed.z, lamp.reachM);
    placed.set(...end).applyMatrix4(frame);
    to[index].set(placed.x, placed.y, placed.z, lamp.kind === "spot" ? Math.cos(((lamp.coneDeg / 2) * Math.PI) / 180) : -2);
    const c = linear(lamp.paint).multiplyScalar(lamp.power);
    colour[index].set(c.x, c.y, c.z, 0);
    const way = lamp.kind === "spot" ? placed.set(...lamp.aim).transformDirection(frame) : placed.set(0, 0, 0);
    aim[index].set(way.x, way.y, way.z, 0);
  };

  return {
    ambient,
    mirrors: [low, high],
    overhead,
    set(light, windows, frame) {
      if (light.lamps.length > MOST_LAMPS) throw new Error(`${light.lamps.length} lamps, more than ${MOST_LAMPS}`);
      if (windows.length > MOST_WINDOWS) throw new Error(`${windows.length} windows, more than ${MOST_WINDOWS}`);
      for (let index = 0; index < MOST_LAMPS; index++) write(index, light.lamps[index], frame);
      count.value = light.lamps.length;
      windows.forEach(({ corners: pane }, index) => {
        pane.forEach((corner, k) => {
          placed.set(...corner).applyMatrix4(frame);
          corners[k][index].set(placed.x, placed.y, placed.z, 0);
        });
      });
      panes.value = windows.length;
      ambientLight.value.copy(linear(light.ambientPaint).multiplyScalar(light.ambient));
      low.value.copy(linear(light.mirrors[0]));
      high.value.copy(linear(light.mirrors[1]));
      const brightest = light.lamps.reduce((sum, lamp) => sum + lamp.power, 0) / Math.max(light.lamps.length, 1);
      overhead.value.set(0, 0.25 + 0.4 * brightest, 0);
    },
    at(position, normal, mirrored) {
      return { sum: normal === null ? reaching(position) : facing(position, normal), highlight: mirrored === null ? vec3(0, 0, 0) : glinting(position, mirrored) };
    },
  };
}
