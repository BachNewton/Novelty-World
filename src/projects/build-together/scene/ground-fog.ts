import * as THREE from "three/webgpu";
import { abs, float, length, max, min, select, smoothstep, texture, uniform } from "three/tsl";
import { STUD } from "../building/grid";
import { RING } from "./ground-paint";
import { FAR_AWAY, TEXEL, type BuildField } from "./build-field";
import type { Rgb } from "./time-of-day";

/**
 * The fog ground's reach (`?ground=fog`): real studs where the land is built on and round the player's feet, a plain
 * flat plate everywhere else, and a haze over the land by how far it lies from anything built, so land nobody has
 * built on reads as quiet and unexplored and meets the sky at the horizon in the sky's own colour.
 *
 * Every distance is in studs, from the nearest built cell (`build-field.ts`) or from the focus (the feet in Play, what
 * the camera orbits in Design), and each can be set in the address (`?studReach=`, `?footRadius=`, `?hazeStart=`,
 * `?hazeEnd=`), with `?fog=` choosing one of the presets below as the starting point. The focus counts as built for
 * the haze, so the land round the player is never lost in it, wherever they stand.
 */
export interface FogSettings {
  /** Real studs stand within this many studs of anything built, sinking over the last third. */
  studReach: number;
  /** And within this many studs of the focus, sinking over the last third. */
  footRadius: number;
  /** The haze begins this far from anything built (or the focus), and has taken the land wholly at `hazeEnd`. */
  hazeStart: number;
  hazeEnd: number;
}

export const FOG_PRESETS = {
  close: { studReach: 8, footRadius: 6, hazeStart: 16, hazeEnd: 72 },
  settled: { studReach: 14, footRadius: 8, hazeStart: 28, hazeEnd: 128 },
  open: { studReach: 24, footRadius: 12, hazeStart: 56, hazeEnd: 240 },
} as const satisfies Record<string, FogSettings>;
export type FogPreset = keyof typeof FOG_PRESETS;

export function fogSettings(search: string): FogSettings {
  const params = new URLSearchParams(search);
  const preset = params.get("fog");
  const base: FogSettings = { ...(preset !== null && preset in FOG_PRESETS ? FOG_PRESETS[preset as FogPreset] : FOG_PRESETS.settled) };
  for (const key of Object.keys(base) as (keyof FogSettings)[]) {
    const value = Number(params.get(key) ?? Number.NaN);
    if (Number.isFinite(value) && value >= 0) base[key] = value;
  }
  // The haze never begins before it ends.
  base.hazeEnd = Math.max(base.hazeEnd, base.hazeStart + 1);
  return base;
}

type Vec2Node = THREE.Node<"vec2">;
type FloatNode = THREE.Node<"float">;

/** The fog's reach as the ground's shaders read it, and what it is brought up to date with each frame. */
export class GroundFog {
  /** The field's square's centre, and the focus, in the ground's own space (cells and units). */
  private readonly centre = uniform(new THREE.Vector2());
  private readonly focus = uniform(new THREE.Vector2());
  /** The haze's colour: the sky's at the horizon, which the tone mapping takes the same way as the sky's own. */
  readonly hazeColor = uniform(new THREE.Color());
  private readonly focusCell = new THREE.Vector2();

  constructor(
    readonly settings: FogSettings,
    private readonly field: BuildField,
    private readonly ring: Vec2Node,
  ) {}

  /** How far a point of the ground's own space (`xz`, in units) lies from anything built, in studs. */
  built(xz: Vec2Node) {
    const cell = xz.div(STUD);
    const inSquare = max(abs(cell.x.sub(this.centre.x)), abs(cell.y.sub(this.centre.y))).lessThan(RING / 2 - TEXEL);
    return select(inSquare, texture(this.field.texture, this.ring.add(cell).div(RING)).level(float(0)).r, float(FAR_AWAY));
  }

  /** How far a point lies from the focus, in studs. */
  fromFocus(xz: Vec2Node) {
    return length(xz.sub(this.focus)).div(STUD);
  }

  /**
   * At a point of the ground's own space (`xz`, in units): how far a stud there stands up (1 wholly, 0 sunk), and how
   * far the haze has taken it (0 clear, 1 the sky's colour).
   */
  at(xz: Vec2Node) {
    const { studReach, footRadius, hazeStart, hazeEnd } = this.settings;
    const built = this.built(xz).toVar();
    const fromFocus = this.fromFocus(xz).toVar();
    // Each edge a hair past the one before, so a reach of nothing is a step rather than an edge undefined in WGSL.
    const rising = (edge: number, value: FloatNode) => smoothstep((edge * 2) / 3, Math.max(edge, 1e-3), value);
    return {
      standing: max(float(1).sub(rising(studReach, built)), float(1).sub(rising(footRadius, fromFocus))),
      haze: smoothstep(hazeStart, hazeEnd, min(built, fromFocus)),
    };
  }

  /** Brings it up to date: the ground standing at world cell (`cellX`, `cellZ`), the focus, and the sky's horizon. */
  update(cellX: number, cellZ: number, focus: { x: number; z: number }, horizon: Rgb): void {
    this.centre.value.set(this.field.centre.x - cellX, this.field.centre.z - cellZ);
    this.focus.value.set(focus.x - cellX * STUD, focus.z - cellZ * STUD);
    this.focusCell.set(focus.x / STUD, focus.z / STUD);
    this.hazeColor.value.setRGB(horizon.r, horizon.g, horizon.b, THREE.SRGBColorSpace);
  }

  /** Whether any stud from world cell (`x0`, `z0`) to (`x1`, `z1`) may stand. */
  wanted = (x0: number, z0: number, x1: number, z1: number): boolean => {
    const dx = Math.max(x0 - this.focusCell.x, 0, this.focusCell.x - (x1 + 1));
    const dz = Math.max(z0 - this.focusCell.y, 0, this.focusCell.y - (z1 + 1));
    if (Math.hypot(dx, dz) < this.settings.footRadius) return true;
    return this.field.nearest(x0, z0, x1 + 1, z1 + 1) < this.settings.studReach;
  };
}

