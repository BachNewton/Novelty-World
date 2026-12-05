/**
 * The ground's stud, pure: the kit's stud measured from its model (a many-sided side, a bevelled shoulder and a flat
 * top, each with the model's own normals and shades), which the ground's shader draws as an endless field
 * (`scene/baseplate.ts`), the very shape the real studs near the camera are.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A normal at a ring of the stud: how far it faces out from the stud's axis, and how far up. */
export interface RingNormal {
  out: number;
  up: number;
}

/** The stud: its base on the ground at y = 0, centred on its axis. */
export interface StudProfile {
  /** How many sides it has, and the angle round from +x (toward +z) of the corner they start from. */
  sides: number;
  corner: number;
  /** The side's radius to its corners, from the base up to the shoulder. */
  radius: number;
  /** Where the side meets the bevel. */
  shoulder: number;
  /** The flat top's height and radius to its corners. */
  top: number;
  topRadius: number;
  /** The normals at the base, the shoulder and the top's edge; the flat top faces straight up. */
  baseNormal: RingNormal;
  shoulderNormal: RingNormal;
  edgeNormal: RingNormal;
  /** Where the colour map is sampled at the base, the shoulder and the top. */
  baseShade: number;
  shoulderShade: number;
  topShade: number;
}

/**
 * The stud of the kit's model, given as its triangles' vertices (positions and normals in xyz, base at y = 0,
 * centred on its axis) and each vertex's shade. Its rings are polygons with their corners at one set of angles.
 */
export function measureStud(positions: ArrayLike<number>, normals: ArrayLike<number>, shades: ArrayLike<number>): StudProfile {
  const vertices = Array.from({ length: shades.length }, (_, i) => ({
    y: positions[i * 3 + 1],
    radius: Math.hypot(positions[i * 3], positions[i * 3 + 2]),
    angle: Math.atan2(positions[i * 3 + 2], positions[i * 3]),
    out: Math.hypot(normals[i * 3], normals[i * 3 + 2]),
    up: normals[i * 3 + 1],
    shade: shades[i],
  }));
  const levels = [...new Set(vertices.map((v) => Math.round(v.y * 1e4) / 1e4))].sort((a, b) => a - b);
  if (levels.length !== 3) throw new Error(`build together: the stud has ${levels.length} rings, not a base, a shoulder and a top`);
  const ring = (level: number) => vertices.filter((v) => Math.abs(v.y - level) < 1e-4);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  // A ring's own vertices, without the flat top's, which face straight up.
  const rim = (level: number) => ring(level).filter((v) => v.up < 0.999);

  const sides = new Set(ring(levels[0]).map((v) => Math.round(((v.angle + 2 * Math.PI) % (2 * Math.PI)) * 1e3))).size;
  const step = (2 * Math.PI) / sides;
  const radiusOf = (level: number) => Math.max(...ring(level).map((v) => v.radius));
  const normalOf = (level: number): RingNormal => ({ out: mean(rim(level).map((v) => v.out)), up: mean(rim(level).map((v) => v.up)) });
  const shadeOf = (level: number) => mean(ring(level).map((v) => v.shade));

  return {
    sides,
    corner: ((ring(levels[0])[0].angle % step) + step) % step,
    radius: radiusOf(levels[0]),
    shoulder: levels[1],
    top: levels[2],
    topRadius: radiusOf(levels[2]),
    baseNormal: normalOf(levels[0]),
    shoulderNormal: normalOf(levels[1]),
    edgeNormal: normalOf(levels[2]),
    baseShade: shadeOf(levels[0]),
    shoulderShade: shadeOf(levels[1]),
    topShade: shadeOf(levels[2]),
  };
}

/**
 * Whether a light no lower than `lowest` (radians above the horizon) reaches a point of the field past the studs of
 * no more than the cell next to its own, each way: its ray climbs out of the studs' height within a cell's width.
 */
export function shadowsReachTheNextCellAtMost(profile: StudProfile, pitch: number, lowest: number): boolean {
  return profile.top / Math.tan(lowest) < pitch;
}
