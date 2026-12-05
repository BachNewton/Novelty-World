import type { Vec3 } from "../building/grid";

/**
 * The time of day, pure: every player in every world sees the same moment, worked out from the wall clock, so nothing
 * is sent between players. From a moment, where the sun and the moon stand, the moon's phase, and the light: the one
 * light that casts shadows (the sun by day, the moon by night), the sky's fill, and the sky's colours.
 *
 * A moment's time runs from 0 at midnight through 0.5 at noon to 1, midnight again.
 */

// ---- The night's look, for tuning by eye -----------------------------------------------------------------------------

/** A night's light at one end of the moon's phases: the moon's strength, the sky fill's, and the sky's colours. */
export interface Night {
  moonlight: number;
  fill: number;
  zenith: string;
  horizon: string;
}
/** The brightest night, under a full moon. */
export const FULL_MOON_NIGHT: Night = { moonlight: 0.5, fill: 0.34, zenith: "#15224a", horizon: "#2a3c6c" };
/** The darkest night, under a new moon. */
export const NEW_MOON_NIGHT: Night = { moonlight: 0.08, fill: 0.14, zenith: "#050913", horizon: "#0c1428" };
/** The moon's light and the night sky's fill: cool, so night reads as night whatever its strength. */
export const MOONLIGHT_COLOR = "#b4c6ff";
export const NIGHT_FILL_COLOR = "#7088c8";

// ---- The cycle --------------------------------------------------------------------------------------------------------

/** One day and night, in milliseconds of the wall clock. */
export const CYCLE_MS = 20 * 60 * 1000;
/** Where in the cycle the sun rises and sets: fourteen minutes of day, six of night, dawn and dusk across each. */
export const SUNRISE = 0.15;
export const SUNSET = 0.85;
/** How many nights the moon takes through its phases, from new through full to new again. */
export const MOON_CYCLE_NIGHTS = 8;
/**
 * How often the shadow-casting light turns, in milliseconds: it holds still between, so shadow edges, hard and cut
 * at the shadow maps' texels, hold still too, where a light turning every frame re-cuts them every frame.
 */
export const LIGHT_STEP_MS = 1000;

const DEGREE = Math.PI / 180;
/**
 * The lowest the shadow-casting light ever stands, in radians above the horizon. Below it the sun's light is gone
 * (dawn and dusk are the sky's), and the ground's drawn studs need it: a stud's shadow from a light this high reaches
 * no further than the next cell (`scene/baseplate.ts` checks it as it loads).
 */
export const LOWEST_LIGHT = 15 * DEGREE;
/** Where the moon's light is whole, as it rises. */
const MOON_FULL_FROM = 25 * DEGREE;

/**
 * The sun's direction at noon, from the point it lights: high, and from the front left, so a brick's three faces
 * differ. The sun and the moon both cross the sky on the great circle through it, from horizon to horizon.
 */
export const NOON_SUN: Vec3 = normalized({ x: -0.45, y: 1, z: 0.6 });
/** Where the sun and the moon rise: on the horizon, square to noon's direction across it. */
const RISE: Vec3 = normalized({ x: NOON_SUN.z, y: 0, z: -NOON_SUN.x });

/**
 * The day's light by the sun's height, in degrees above the horizon (below it, at night, the moon's height below
 * zero), from the highest down: the sun's colour and strength, the sky fill's, and the sky's top and horizon. Noon's
 * is the light the game has always had: one sun, a plain pale blue sky. From the deepest key down, night's own light
 * takes over (`FULL_MOON_NIGHT` to `NEW_MOON_NIGHT`).
 */
interface DayKey {
  height: number;
  sun: string;
  sunlight: number;
  fill: string;
  fillStrength: number;
  zenith: string;
  horizon: string;
}
const NOON: DayKey = { height: 40, sun: "#fff3e0", sunlight: 2.2, fill: "#aed8f2", fillStrength: 1.8, zenith: "#aed8f2", horizon: "#aed8f2" };
const DAY_KEYS: DayKey[] = [
  NOON,
  { height: 26, sun: "#ffe9cc", sunlight: 2.0, fill: "#aad2ee", fillStrength: 1.7, zenith: "#a2cdef", horizon: "#bcdcee" },
  { height: 20, sun: "#ffcf96", sunlight: 1.4, fill: "#acc6e4", fillStrength: 1.4, zenith: "#8cb5e0", horizon: "#f0d0aa" },
  { height: LOWEST_LIGHT / DEGREE, sun: "#ffb070", sunlight: 0, fill: "#aab4d6", fillStrength: 1.1, zenith: "#7898cc", horizon: "#f6b88a" },
  { height: 5, sun: "#ff9850", sunlight: 0, fill: "#9a9ac0", fillStrength: 0.8, zenith: "#5a72aa", horizon: "#f09a72" },
  { height: 0, sun: "#ff8040", sunlight: 0, fill: "#8888b4", fillStrength: 0.6, zenith: "#3e5290", horizon: "#c8786c" },
  { height: -10, sun: "#ff8040", sunlight: 0, fill: NIGHT_FILL_COLOR, fillStrength: 0.4, zenith: "#22305e", horizon: "#4a4a78" },
];
/** The sun's disc in the sky: warm white high up, and gold as it sets, bright against the sky round it. */
const HIGH_SUN_DISC = "#fff8e8";
const LOW_SUN_DISC = "#ffd070";
/** Where twilight has given way to night wholly, in the moon's height. */
const NIGHT_FROM = -20;

// ---- Moments ----------------------------------------------------------------------------------------------------------

/** A moment of the cycle: the time of day, the time the shadow-casting light is turned to (a step behind), and the moon's phase. */
export interface Moment {
  time: number;
  lightTime: number;
  /** 0 new, 0.25 the first quarter, 0.5 full, 0.75 the last quarter. */
  phase: number;
}

const wrap = (value: number) => value - Math.floor(value);

/**
 * The moment at a time on the wall clock (`Date.now()`), the same for everyone. Each night has one phase, from the
 * noon before it to the noon after, so the moon never changes while it is up.
 */
export function momentAt(ms: number): Moment {
  const cycles = ms / CYCLE_MS;
  const night = Math.round(cycles);
  return {
    time: wrap(cycles),
    lightTime: wrap((Math.floor(ms / LIGHT_STEP_MS) * LIGHT_STEP_MS) / CYCLE_MS),
    phase: wrap(night / MOON_CYCLE_NIGHTS),
  };
}

/** A moment held still, for looking at the light: `?time=` (0 midnight, 0.5 noon) and `?moon=` (0 new, 0.5 full) in the address. */
export function fixedMoment(search: string): Moment | null {
  const query = new URLSearchParams(search);
  const time = Number(query.get("time"));
  if (!query.has("time") || !Number.isFinite(time)) return null;
  const moon = Number(query.get("moon") ?? 0.5);
  return { time: wrap(time), lightTime: wrap(time), phase: Number.isFinite(moon) ? wrap(moon) : 0.5 };
}

// ---- Where the sun and moon are -------------------------------------------------------------------------------------

/** How far each has come along its arc, in radians: 0 rising, π setting, outside that under the horizon. */
const sunArc = (time: number) => (Math.PI * (time - SUNRISE)) / (SUNSET - SUNRISE);
const moonArc = (time: number) => (Math.PI * wrap(time - SUNSET)) / (1 - SUNSET + SUNRISE);
const onArc = (arc: number): Vec3 => ({
  x: Math.cos(arc) * RISE.x + Math.sin(arc) * NOON_SUN.x,
  y: Math.sin(arc) * NOON_SUN.y,
  z: Math.cos(arc) * RISE.z + Math.sin(arc) * NOON_SUN.z,
});
/** The arc where a body stands at the lowest the light goes, on its rising side and its setting side. */
const LOWEST_ARC = Math.asin(Math.sin(LOWEST_LIGHT) / NOON_SUN.y);

/** Whether a time is the sun's (between sunrise and sunset) or the moon's. */
const isDay = (time: number) => time >= SUNRISE && time < SUNSET;

/** Where the sun stands, from the point it lights, at a time of day; under the horizon at night. */
export const sunAt = (time: number) => onArc(sunArc(time));
/** Where the moon stands, from the point it lights; under the horizon by day. */
export const moonAt = (time: number) => onArc(moonArc(time));

/** How much of the moon's face is lit, from 0 at new to 1 at full. */
export const moonLit = (phase: number) => (1 - Math.cos(2 * Math.PI * phase)) / 2;

// ---- The light -------------------------------------------------------------------------------------------------------

/** A colour as sRGB, each part from 0 to 1. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** A light: where it shines from, its colour and strength. */
export interface Light {
  direction: Vec3;
  color: Rgb;
  strength: number;
}

/** The light of a moment. */
export interface Lighting {
  /** The one light that casts shadows: the sun by day, the moon by night, never under `LOWEST_LIGHT`. */
  key: Light & { from: "sun" | "moon" };
  /** The sky's fill, as it lights everything from above (its bounce from below is a neutral grey). */
  fill: { color: Rgb; strength: number };
  /** The sky's colour straight up and at the horizon. */
  zenith: Rgb;
  horizon: Rgb;
  /** Where the sun and the moon are seen, moving smoothly; the sun's disc's colour. */
  sun: Vec3;
  sunColor: Rgb;
  moon: Vec3;
  phase: number;
  /** How much the stars show, from 0 by day to 1 at night. */
  stars: number;
}

/** The light the lobby's pictures and the brick selector's are drawn under: noon's, always. */
export const NOON_LIGHT = { sun: NOON.sun, sunlight: NOON.sunlight, fill: NOON.fill, fillStrength: NOON.fillStrength, direction: NOON_SUN };

export function lightingAt(moment: Moment): Lighting {
  const { time, lightTime, phase } = moment;
  const sun = sunAt(time);
  const moon = moonAt(time);
  const lit = moonLit(phase);
  const moonlight = mixNumber(NEW_MOON_NIGHT.moonlight, FULL_MOON_NIGHT.moonlight, lit);
  const nightFill = mixNumber(NEW_MOON_NIGHT.fill, FULL_MOON_NIGHT.fill, lit);
  const nightZenith = mixRgb(hex(NEW_MOON_NIGHT.zenith), hex(FULL_MOON_NIGHT.zenith), lit);
  const nightHorizon = mixRgb(hex(NEW_MOON_NIGHT.horizon), hex(FULL_MOON_NIGHT.horizon), lit);

  // The day's light by how high the sun is, or at night how low (the moon's height, below zero), giving way to the
  // night's own below the deepest key.
  const height = (isDay(time) ? Math.asin(sun.y) : -Math.asin(Math.max(0, moon.y))) / DEGREE;
  const day = dayLight(height);
  const deepest = DAY_KEYS[DAY_KEYS.length - 1].height;
  const toNight = clamp((deepest - height) / (deepest - NIGHT_FROM), 0, 1);
  const fill = { color: mixRgb(day.fill, hex(NIGHT_FILL_COLOR), toNight), strength: mixNumber(day.fillStrength, nightFill, toNight) };

  return {
    key: keyLight(lightTime, moonlight),
    fill,
    zenith: mixRgb(day.zenith, nightZenith, toNight),
    horizon: mixRgb(day.horizon, nightHorizon, toNight),
    sun,
    sunColor: mixRgb(hex(LOW_SUN_DISC), hex(HIGH_SUN_DISC), clamp(Math.asin(Math.max(0, sun.y)) / (30 * DEGREE), 0, 1)),
    moon,
    phase,
    stars: clamp((-height - 2) / 10, 0, 1),
  };
}

/** The shadow-casting light at the time it is turned to: the sun by day, the moon by night, held at the lowest it goes. */
function keyLight(time: number, moonlight: number): Lighting["key"] {
  if (isDay(time)) {
    const arc = clamp(sunArc(time), LOWEST_ARC, Math.PI - LOWEST_ARC);
    const direction = onArc(arc);
    const key = dayLight(Math.asin(sunAt(time).y) / DEGREE);
    return { from: "sun", direction, color: key.sun, strength: key.sunlight };
  }
  const arc = clamp(moonArc(time), LOWEST_ARC, Math.PI - LOWEST_ARC);
  const rise = smoothstep(LOWEST_LIGHT, MOON_FULL_FROM, Math.asin(Math.max(0, moonAt(time).y)));
  return { from: "moon", direction: onArc(arc), color: hex(MOONLIGHT_COLOR), strength: moonlight * rise };
}

/** The day's light at a height of the sun, between the keys round it. */
function dayLight(height: number) {
  let upper = DAY_KEYS[0];
  let lower = DAY_KEYS[0];
  for (const key of DAY_KEYS) {
    lower = key;
    if (key.height <= height) break;
    upper = key;
  }
  const f = upper === lower ? 0 : clamp((upper.height - height) / (upper.height - lower.height), 0, 1);
  return {
    sun: mixRgb(hex(upper.sun), hex(lower.sun), f),
    sunlight: mixNumber(upper.sunlight, lower.sunlight, f),
    fill: mixRgb(hex(upper.fill), hex(lower.fill), f),
    fillStrength: mixNumber(upper.fillStrength, lower.fillStrength, f),
    zenith: mixRgb(hex(upper.zenith), hex(lower.zenith), f),
    horizon: mixRgb(hex(upper.horizon), hex(lower.horizon), f),
  };
}

// ---- Small helpers ---------------------------------------------------------------------------------------------------

function normalized(v: Vec3): Vec3 {
  const length = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const mixNumber = (a: number, b: number, f: number) => a + (b - a) * f;
const mixRgb = (a: Rgb, b: Rgb, f: number): Rgb => ({ r: mixNumber(a.r, b.r, f), g: mixNumber(a.g, b.g, f), b: mixNumber(a.b, b.b, f) });
function smoothstep(from: number, to: number, value: number): number {
  const f = clamp((value - from) / (to - from), 0, 1);
  return f * f * (3 - 2 * f);
}
/** A colour written `#rrggbb`, as sRGB from 0 to 1. */
export function hex(color: string): Rgb {
  const value = Number.parseInt(color.slice(1), 16);
  return { r: ((value >> 16) & 255) / 255, g: ((value >> 8) & 255) / 255, b: (value & 255) / 255 };
}
