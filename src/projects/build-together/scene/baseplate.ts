import * as THREE from "three/webgpu";
import {
  Break,
  Discard,
  Fn,
  If,
  Loop,
  abs,
  atan,
  attribute,
  cameraFar,
  cameraNear,
  cameraPosition,
  cameraViewMatrix,
  ceil,
  clamp,
  cos,
  diffuseColor,
  depth,
  dFdx,
  dFdy,
  dot,
  fwidth,
  float,
  floor,
  fract,
  int,
  length,
  log2,
  max,
  min,
  mix,
  modelPosition,
  modelWorldMatrix,
  normalGeometry,
  normalize,
  output,
  positionLocal,
  positionWorld,
  property,
  select,
  sin,
  smoothstep,
  sqrt,
  texture,
  transformNormalToView,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
  viewZToPerspectiveDepth,
} from "three/tsl";
import { PLATE, STUD } from "../building/grid";
import { measureStud, shadowsReachTheNextCellAtMost, type RingNormal, type StudProfile } from "./stud-field";
import { LOWEST_LIGHT } from "./time-of-day";
import { takesNoTint } from "./cascades";
import { GROUND_REACH } from "../world/view";
import type { BrickKit } from "./brick-kit";
import { RING, type GroundPaint } from "./ground-paint";
import type { LampLight } from "./lamp-light";
import { BOX_AT, BOX_FROM, FogTiles, PRISM_AT, PRISM_FROM, StudTiles, fogStudLevels } from "./ground-tiles";
import { GroundFog, fogSettings } from "./ground-fog";
import type { BuildField } from "./build-field";
import type { Rgb } from "./time-of-day";
import { SunOverCell, heightMap, normalsTracer, parallaxTracer } from "./ground-relief";

/**
 * The ground: one endless baseplate, its studs on the grid's cells, the top of the plate at y = 0, so a brick on
 * the ground sits over its studs as on a real plate. It is one surface drawn three ways, by how near and how big a
 * stud is on screen, each made from the kit's own stud:
 *
 * - Near the camera, the studs cut from the kit's 1×1 plate, drawn as instances in the bricks' material and light,
 *   taking the shadows of everything else. Over the last few studs of their reach they sink smoothly into the
 *   ground, by their distance from the camera, so nothing stops at a line.
 * - Under and beyond them, the ground draws the same studs itself: each pixel follows its view's ray down through
 *   the studs' height, cell by cell, to the first stud it enters (the kit's own, measured from its model: its sides,
 *   bevel and top, with the model's own normals and shades), and the sun's ray from there, so it shows what a real
 *   stud would, sides and shadow and all, from any angle. The two are one shape, so where a real stud stands the
 *   drawn one is the same picture under it; a sinking stud is drawn only at the edges, where it smooths the drawn
 *   one's as real geometry does, and those go down with it. The studs' shadows are always the drawn ones, near and
 *   far alike; the real studs cast none.
 * - Far off, where a stud shrinks to a few pixels, the drawn studs fade into their own average from that direction
 *   (worked out at load from the same studs), before they are small enough to shimmer: the field from a low, grazing
 *   view is mostly the studs' sides, from above mostly their tops, and the fade changes nothing but the detail.
 *
 * Both follow the camera by whole studs, so the studs stay on the grid and nothing moves under the player, and the
 * ground reaches so far that it meets the sky at the horizon.
 *
 * Where the real studs have sunk, the ground gives each pixel the depth of the stud it draws (and in the average, of
 * where its view meets the field on the whole), so a brick, a figure or a ghost standing among them meets them as it
 * would real studs. A pixel that writes its own depth is shaded even where something drawn before it hides it, so the
 * ground nearer the camera, where every stud it draws has a real one standing over it, is a disc of its own that keeps
 * the plane's depth.
 *
 * Every stud takes its cell's paint, one way in all three: a real stud its own cell's colour; a drawn stud the
 * colour of the cell each of its pixel's rays meets (the stud's, or the plate's between them); the average the
 * colours of the cells under the pixel's footprint, averaged as the rays would see them, along the view as the
 * drawn rays are spread and at the height they meet on the whole, so a colour's edge lies where it lies on the
 * drawn studs.
 */

/** Where the real studs begin to sink, and where they are gone, in world units from the camera. */
const SINK_FROM = 12 * STUD;
const SINK_TO = 20 * STUD;
/**
 * How much further along the view than a real stud's point the drawn stud there may be and still hide it: the two
 * are one shape, so a real stud's surface is the drawn one's, which rounding puts a hair either side.
 */
const SEAM = 1e-2;
/** How far a stud goes down as it sinks: past its own height, so it is wholly under the ground. */
const SINK_DEPTH = 0.2;
/**
 * How far short of where the real studs begin to sink the near disc of ground ends: its middle follows the camera by
 * whole studs, so it is up to half a stud's diagonal off the camera's, and a stud a pixel draws has its middle no
 * further from the camera than half a cell's diagonal past the pixel's point on the plane; with room over.
 */
const NEAR_MARGIN = 1.5 * STUD;
/** How far the rest of the ground reaches into the near disc, so no pixel along their edge is left out. */
const OVERLAP = STUD / 4;
/** A stud this many pixels across on screen (by its area) is drawn; this few, only its average. */
const DRAWN_PIXELS = 8;
const AVERAGE_PIXELS = 2;
/**
 * With the fog, a stud this many pixels across on screen (by its area) is drawn; this few, only its average. Real
 * studs a few pixels across shade four lanes for every pixel they cover, so the fog's give way sooner than drawn ones.
 */
const FOG_PIXELS = [16, 6] as const;
/** The most cells a pixel's ray crosses through the studs' height: enough for any view still drawn rather than averaged. */
const MOST_CELLS = 12;
/** Rays a pixel takes for each stud its footprint stretches over along the view, and the most it takes. */
const TAPS_A_STUD = 3;
const MOST_TAPS = 4;
/**
 * The average look's table: directions round and from shallow to straight down, each the average of a square of
 * rays over a stud's cell, taken as that square's level of the table's mipmaps. The shallowest looks along the
 * sine `LOWEST_SINE`, and its rays cross up to `TABLE_CELLS` cells.
 */
const TABLE_ACROSS = 64;
const TABLE_DOWN = 24;
const TABLE_LEVEL = 4;
const LOWEST_SINE = 0.01;
const TABLE_CELLS = 48;
/** The plastic constant's powers: points spread over a square by them never line up with the grid of studs. */
const SPREAD = new THREE.Vector2(0.7548776662466927, 0.5698402909980532);
const NONE = 1e9;
/** How far above the studs' tops a ray's walk through them starts. */
export const ABOVE_TOPS = 1e-3;
/** The debug overlay's colours for the hand-overs, apart from the shadow boxes': the real studs' sinking, and the drawn studs' fade into their average. */
const SINKING_COLOR = "#3ddc84";
const FADING_COLOR = "#c084fc";

/** The studs of the kit's 1×1 plate, their base moved down to y = 0, as triangles; and where the plate's top samples the colour map. */
function studOfPlate(plate: THREE.BufferGeometry): { stud: THREE.BufferGeometry; column: number; groundShade: number } {
  const position = plate.getAttribute("position");
  const normal = plate.getAttribute("normal");
  const texcoord = plate.getAttribute("uv");
  const index = plate.getIndex();
  if (index === null) throw new Error("build together: the plate's model is not indexed");
  const isStud = (vertex: number) => position.getY(vertex) > PLATE - 1e-4 && Math.hypot(position.getX(vertex), position.getZ(vertex)) < STUD * 0.35;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (!corners.every(isStud)) continue;
    for (const vertex of corners) {
      positions.push(position.getX(vertex), position.getY(vertex) - PLATE, position.getZ(vertex));
      normals.push(normal.getX(vertex), normal.getY(vertex), normal.getZ(vertex));
      uvs.push(texcoord.getX(vertex), texcoord.getY(vertex));
    }
  }
  if (positions.length === 0) throw new Error("build together: the plate's model has no stud");

  // Every face of the kit samples one column of its colour map; the plate's flat top is where the ground's shade is.
  const column = texcoord.getX(0);
  let groundShade: number | null = null;
  for (let vertex = 0; vertex < position.count; vertex++) {
    if (Math.abs(texcoord.getX(vertex) - column) > 1e-6) throw new Error("build together: the plate samples more than one column of the colour map");
    if (!isStud(vertex) && normal.getY(vertex) > 0.999 && position.getY(vertex) > PLATE - 1e-4) groundShade = texcoord.getY(vertex);
  }
  if (groundShade === null) throw new Error("build together: the plate's model has no flat top");

  const stud = new THREE.BufferGeometry();
  stud.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  stud.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  stud.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  stud.computeBoundingBox();
  stud.computeBoundingSphere();
  return { stud, column, groundShade };
}

/** Every stud cell within `reach` studs of a corner of the grid, nearest first, as offsets from that corner. */
function cellsWithin(reach: number): { x: number; z: number; distance: number }[] {
  const cells: { x: number; z: number; distance: number }[] = [];
  const span = Math.ceil(reach);
  for (let i = -span; i < span; i++) {
    for (let j = -span; j < span; j++) {
      const x = (i + 0.5) * STUD;
      const z = (j + 0.5) * STUD;
      const distance = Math.hypot(x, z);
      if (distance <= reach * STUD) cells.push({ x, z, distance });
    }
  }
  return cells.sort((a, b) => a.distance - b.distance);
}

/** How a pixel's footprint lies on the ground's plane, from the derivatives of where it meets it (`at`): its longer side, its shorter, and how many studs it covers, by area. */
function footprint(at: THREE.Node<"vec2"> = positionLocal.xz) {
  const acrossX = dFdx(at).toVar();
  const acrossY = dFdy(at).toVar();
  const longer = length(acrossX).greaterThan(length(acrossY));
  return {
    stretch: select(longer, acrossX, acrossY).toVar(),
    short: select(longer, acrossY, acrossX),
    perPixel: sqrt(abs(acrossX.x.mul(acrossY.y).sub(acrossX.y.mul(acrossY.x)))).div(STUD).toVar(),
  };
}

export type Vec3Node = THREE.Node<"vec3">;
export type FloatNode = THREE.Node<"float">;

/** A plane bounding the stud: its outward normal, its offset along it, and the face it is (`enterStud`'s `face`). */
interface StudPlane {
  n: THREE.Vector3;
  c: number;
  id: number;
}

/** The planes that bound the stud: its top, its base, and each side and each face of the bevel. */
function studPlanes(profile: StudProfile): StudPlane[] {
  const { sides, corner, radius, shoulder, top, topRadius } = profile;
  const half = Math.PI / sides;
  // How far each side's middle stands from the axis, and how far in the bevel's faces come for each unit up.
  const apothem = radius * Math.cos(half);
  const lean = ((topRadius - radius) * Math.cos(half)) / (top - shoulder);
  const planes: StudPlane[] = [
    { n: new THREE.Vector3(0, 1, 0), c: top, id: -1 },
    { n: new THREE.Vector3(0, -1, 0), c: 0, id: -3 },
  ];
  for (let k = 0; k < sides; k++) {
    const facing = corner + half * (2 * k + 1);
    const out = new THREE.Vector3(Math.cos(facing), 0, Math.sin(facing));
    planes.push({ n: out, c: apothem, id: k });
    planes.push({ n: new THREE.Vector3(out.x, -lean, out.z), c: apothem - lean * shoulder, id: sides + k });
  }
  return planes;
}

/**
 * A ray as `enterStud` reads it: its direction, how fast it closes on each of the stud's planes (`toward`) and how far
 * it goes to close a given distance on one (`at`), and the reciprocals of its rise and of its squared run.
 */
interface Ray {
  d: Vec3Node;
  toward(plane: StudPlane, k: number): FloatNode;
  at(room: FloatNode, toward: FloatNode, k: number): FloatNode;
  overRise(x: FloatNode): FloatNode;
  overRun(x: FloatNode): FloatNode;
}

/** A ray worked out by every pixel: the view's, which differs from pixel to pixel. */
function rayAlong(d: Vec3Node): Ray {
  return {
    d,
    toward: (plane) => dot(vec3(plane.n.x, plane.n.y, plane.n.z), d).toVar(),
    at: (room, toward) => room.div(select(abs(toward).lessThan(1e-9), float(1e-9), toward)),
    overRise: (x) => x.div(select(abs(d.y).lessThan(1e-9), float(1e-9), d.y)),
    overRun: (x) => x.div(max(dot(d.xz, d.xz), 1e-12)),
  };
}

/**
 * The light's ray, the same for every pixel: everything `enterStud` works out from its direction alone is worked out
 * once each time the light turns (`update`), not by every pixel for every stud it tests.
 */
export class LightRay {
  readonly direction = uniform(new THREE.Vector3(0, 1, 0));
  /** Its rise's reciprocal, how far across it goes for each unit up, and which way across. */
  readonly perUp = uniform(1);
  readonly level = uniform(0);
  readonly across = uniform(new THREE.Vector2(1, 0));
  private readonly towards: THREE.UniformNode<"float", number>[];
  private readonly perToward: THREE.UniformNode<"float", number>[];
  private readonly perRiseNode = uniform(1);
  private readonly perRunNode = uniform(1);
  readonly ray: Ray;

  constructor(private readonly planes: StudPlane[]) {
    this.towards = planes.map(() => uniform(0));
    this.perToward = planes.map(() => uniform(0));
    this.ray = {
      d: this.direction,
      toward: (_plane, k) => this.towards[k],
      at: (room, _toward, k) => room.mul(this.perToward[k]),
      overRise: (x) => x.mul(this.perRiseNode),
      overRun: (x) => x.mul(this.perRunNode),
    };
  }

  update(toLight: THREE.Vector3): void {
    const f = Math.fround;
    const d = new THREE.Vector3(f(toLight.x), f(toLight.y), f(toLight.z));
    this.direction.value.copy(d);
    this.planes.forEach((plane, k) => {
      const toward = f(f(plane.n.x * d.x) + f(plane.n.y * d.y) + f(plane.n.z * d.z));
      this.towards[k].value = toward;
      this.perToward[k].value = 1 / (Math.abs(toward) < 1e-9 ? 1e-9 : toward);
    });
    this.perRiseNode.value = 1 / (Math.abs(d.y) < 1e-9 ? 1e-9 : d.y);
    this.perRunNode.value = 1 / Math.max(d.x * d.x + d.z * d.z, 1e-12);
    this.perUp.value = 1 / d.y;
    const level = Math.hypot(d.x, d.z);
    this.level.value = level;
    this.across.value.set(d.x / level, d.z / level);
  }
}

/**
 * The shader's half of the field, as `stud-field.ts` measures it: a ray entering one stud standing at the origin.
 * The stud is the kit's own, a many-sided prism with a bevelled shoulder and a flat top, so it is the planes that
 * bound it: each side, each face of the bevel, the top and the plate. A ray enters it where it has crossed into
 * every plane it comes in through, and only if that is before it leaves by any other. Returns where it first enters
 * (`NONE` where it doesn't), past `after`, with the normal there smoothed across each face from its corners as the
 * model's are, and the shade.
 */
function enterStud(profile: StudProfile, planes: StudPlane[], o: Vec3Node, ray: Ray, after: number) {
  const { radius, top } = profile;
  const { d } = ray;
  const enter = float(-NONE).toVar();
  const leave = float(NONE).toVar();
  // Which plane the ray enters by: the top (-1), a side (0 to sides - 1) or a face of the bevel (sides on).
  const face = float(-2).toVar();
  const bound = (plane: StudPlane, k: number) => {
    const toward = ray.toward(plane, k);
    const room = float(plane.c).sub(dot(vec3(plane.n.x, plane.n.y, plane.n.z), o)).toVar();
    const at = ray.at(room, toward, k);
    If(toward.lessThan(-1e-9).and(at.greaterThan(enter)), () => {
      enter.assign(at);
      face.assign(plane.id);
    });
    If(toward.greaterThan(1e-9), () => {
      leave.assign(min(leave, at));
    });
    If(abs(toward).lessThanEqual(1e-9).and(room.lessThan(0)), () => {
      leave.assign(-NONE);
    });
  };
  // The stud lies wholly inside the upright cylinder round its corners, from the plate to its top: a ray that passes
  // that by enters by none of its planes, so they are tried only for a ray that comes near enough. The cylinder is a
  // hair wider, so rounding never turns a ray that enters into one that passes by.
  const atPlate = ray.overRise(o.y.negate());
  const atTop = ray.overRise(float(top).sub(o.y));
  const from = max(min(atPlate, atTop), after).toVar();
  const to = max(atPlate, atTop).toVar();
  const closest = clamp(ray.overRun(dot(o.xz, d.xz).negate()), from, to);
  const nearest = o.xz.add(d.xz.mul(closest));
  const reach = radius * 1.01 + 1e-4;
  If(from.lessThanEqual(to).and(dot(nearest, nearest).lessThanEqual(reach * reach)), () => {
    planes.forEach(bound);
  });

  const best = float(NONE).toVar();
  const normal = vec3(0, 1, 0).toVar();
  const shade = float(profile.topShade).toVar();
  If(enter.lessThanEqual(leave).and(enter.greaterThanEqual(after)).and(face.greaterThan(-2)), () => {
    best.assign(enter);
    If(face.greaterThanEqual(0), () => {
      studFace(profile, o.add(d.mul(enter)).toVar(), face, normal, shade);
    });
  });
  return { t: best, normal, shade };
}

/**
 * The normal and shade (into `normal` and `shade`) at a point `p` of a stud's side or bevel, face `face` as
 * `enterStud` numbers them: smoothed across the face from its corners, as the model's are.
 */
export function studFace(profile: StudProfile, p: Vec3Node, face: FloatNode, normal: Vec3Node, shade: FloatNode): void {
  const { sides, corner, radius, shoulder, top, topRadius } = profile;
  const half = Math.PI / sides;
  const bevel = face.greaterThanEqual(sides);
  // Up the side from its base to the shoulder, or up the bevel from the shoulder to the top.
  const f = clamp(select(bevel, p.y.sub(shoulder).div(top - shoulder), p.y.div(shoulder)), 0, 1).toVar();
  const facing = select(bevel, face.sub(sides), face).mul(2).add(1).mul(half).add(corner).toVar();
  // Across the face from one corner to the next, on this height's ring.
  const ring = select(bevel, mix(float(radius), float(topRadius), f), float(radius));
  const across = dot(p.xz, vec2(sin(facing).negate(), cos(facing))).div(ring.mul(2 * Math.sin(half))).add(0.5);
  const from = facing.sub(half).toVar();
  const flat = mix(vec2(cos(from), sin(from)), vec2(cos(from.add(2 * half)), sin(from.add(2 * half))), clamp(across, 0, 1));
  const blend = (low: RingNormal, high: RingNormal) => vec2(mix(float(low.out), float(high.out), f), mix(float(low.up), float(high.up), f));
  const ringNormal = select(bevel, blend(profile.shoulderNormal, profile.edgeNormal), blend(profile.baseNormal, profile.shoulderNormal));
  normal.assign(normalize(vec3(flat.x.mul(ringNormal.x), ringNormal.y, flat.y.mul(ringNormal.x))));
  shade.assign(select(bevel, mix(float(profile.shoulderShade), float(profile.topShade), f), mix(float(profile.baseShade), float(profile.shoulderShade), f)));
}

/**
 * The paint as the ground's own space reads it: the ground and the real studs sit at a cell of the grid `ring`
 * (that cell's place in the paint's square), so a cell `cell` of their own (a whole number of studs from them) is
 * at `ring + cell` in the square. Only the cells within half the square of `held`, the cell the world is held round
 * (in their own cells), have places of their own; every cell further out is bare.
 */
function paintReader(paint: GroundPaint, ring: THREE.Node<"vec2">, held: THREE.Node<"vec2">) {
  const inSquare = (cell: THREE.Node<"vec2">) => max(abs(cell.x.sub(held.x)), abs(cell.y.sub(held.y))).lessThan(RING / 2);
  const bare = vec3(paint.bare.r, paint.bare.g, paint.bare.b);
  return {
    /** The colour of one cell. */
    cell: (cell: THREE.Node<"vec2">) => select(inSquare(cell), texture(paint.texture, ring.add(cell).add(0.5).div(RING)).level(float(0)).rgb, bare),
    /** The colours under a footprint: centred on `at` (in world units), reaching `along` and `across` it. */
    area: (at: THREE.Node<"vec2">, along: THREE.Node<"vec2">, across: THREE.Node<"vec2">) => {
      const scale = 1 / (STUD * RING);
      const sampled = texture(paint.texture, ring.div(RING).add(at.mul(scale))).grad(along.mul(scale), across.mul(scale)).rgb;
      return select(inSquare(floor(at.div(STUD))), sampled, bare);
    },
  };
}

/** The stud, its planes, the light's ray across them, and where the plate between studs samples the colour map. */
export interface Field {
  profile: StudProfile;
  planes: StudPlane[];
  light: LightRay;
  groundShade: number;
}

/**
 * With `?groundcount` in the address, each ground pixel outputs the work it did instead of its colour, for a tool to
 * read back: the steps of its rays' walks through the studs and its tests toward the sun, each plus 1,000, and its
 * rays. The tally is the one for the material being built: a material's walks and tests are built while its own
 * colour is, after the tally is set, and a material that counts nothing sets none.
 */
const COUNTING = typeof location !== "undefined" && new URLSearchParams(location.search).has("groundcount");
let tally: { steps: FloatNode; sun: FloatNode } | null = null;
export function counted(kind: "steps" | "sun"): void {
  tally?.[kind].addAssign(1);
}
/** Counts nothing while a material that isn't the ground's look is built. */
export function uncounted(): void {
  tally = null;
}

/** A stud's middle on cell `cell`, its base on the ground. */
const studAt = (cell: THREE.Node<"vec2">) => vec3(cell.x.add(0.5).mul(STUD), 0, cell.y.add(0.5).mul(STUD));

/**
 * Whether the sun reaches a point of the field, past the studs of every cell its way across the ground crosses: its
 * own, and where its ray climbs out of the studs' height in another, that one and the two beside both (the sun is
 * never so low that the ray crosses more, `shadowsReachTheNextCellAtMost`).
 */
export function sunlitNode(field: Field, point: Vec3Node) {
  const { profile, planes, light } = field;
  const lit = float(1).toVar();
  const from = floor(point.xz.div(STUD)).toVar();
  const reach = max(float(0), float(profile.top).sub(point.y)).mul(light.perUp);
  const to = vec2(floor(point.xz.add(light.direction.xz.mul(reach)).div(STUD))).toVar();
  const hides = (cell: THREE.Node<"vec2">) => {
    counted("sun");
    If(enterStud(profile, planes, point.sub(studAt(cell)), light.ray, 1e-4).t.lessThan(NONE), () => {
      lit.assign(0);
    });
  };
  hides(from);
  If(to.x.notEqual(from.x).or(to.y.notEqual(from.y)), () => {
    for (const cell of [to, vec2(from.x, to.y), vec2(to.x, from.y)]) hides(cell);
  });
  return lit;
}

/**
 * The most cells a ray's walk crosses, as a uniform. A limit the compiler can see lets it unroll the walk whole, and
 * with each cell's planes tried only for a ray that comes near its stud, it does: a dozen copies of the stud's planes
 * made the ground's shader three times its size in AMD's compiler.
 */
const cellLimits = new Map<number, THREE.Node<"int">>();
function cellLimit(cells: number): THREE.Node<"int"> {
  let limit = cellLimits.get(cells);
  if (limit === undefined) {
    limit = uniform(cells, "int");
    cellLimits.set(cells, limit);
  }
  return limit;
}

/**
 * The first drawn stud a ray `d` (pointing down) that would meet the bare ground at `ground` enters, as
 * `stud-field.ts` measures it: whether it enters one, the normal and shade there, and the point it sees (the stud's,
 * or the plate's between them).
 */
function firstStud(field: Field, ground: Vec3Node, d: Vec3Node, cells: number) {
  const { profile, planes, groundShade } = field;
  // From a hair above the studs: a ray meeting a stud's top meets it where it enters their height, and from exactly
  // there, rounding puts the top a hair behind the ray's start as often as ahead, and the ray passes through it.
  const span = float(profile.top + ABOVE_TOPS).div(d.y.negate()).toVar();
  const from = ground.sub(d.mul(span)).toVar();
  const step = vec2(select(d.x.greaterThanEqual(0), 1, -1), select(d.z.greaterThanEqual(0), 1, -1)).toVar();
  // A ray straight along a row never crosses into the next row: a tiny step toward it stands in for none.
  const safe = vec2(select(abs(d.x).lessThan(1e-6), step.x.mul(1e-6), d.x), select(abs(d.z).lessThan(1e-6), step.y.mul(1e-6), d.z)).toVar();
  const at = vec2(floor(from.xz.div(STUD))).toVar();
  const next = at.add(step.mul(0.5).add(0.5)).mul(STUD).sub(from.xz).div(safe).toVar();
  const delta = vec2(STUD, STUD).div(abs(safe)).toVar();
  const entered = float(0).toVar();
  const seen = vec3(0, 1, 0).toVar();
  const seenShade = float(groundShade).toVar();
  const point = ground.toVar();
  Loop({ start: int(0), end: cellLimit(cells), type: "int", condition: "<" }, () => {
    counted("steps");
    const hit = enterStud(profile, planes, from.sub(studAt(at)), rayAlong(d), 0);
    If(hit.t.lessThanEqual(span), () => {
      entered.assign(1);
      seen.assign(hit.normal);
      seenShade.assign(hit.shade);
      point.assign(from.add(d.mul(hit.t)));
      Break();
    });
    If(min(next.x, next.y).greaterThan(span), () => {
      Break();
    });
    If(next.x.lessThan(next.y), () => {
      at.x.addAssign(step.x);
      next.x.addAssign(delta.x);
    }).Else(() => {
      at.y.addAssign(step.y);
      next.y.addAssign(delta.y);
    });
  });
  return { entered, seen, seenShade, point };
}

/**
 * What a ray `d` (pointing down) that would meet the bare ground at `ground` sees, as `stud-field.ts` measures it: sky,
 * sun, shade; the point it sees, where a shadow falling on it is looked up; and whether that is a stud's.
 */
function traceNode(field: Field, ground: Vec3Node, d: Vec3Node, cells: number): { seen: Vec3Node; point: Vec3Node; entered: FloatNode } {
  const { entered, seen, seenShade, point } = firstStud(field, ground, d, cells);
  const facing = dot(seen, field.light.direction).toVar();
  const lit = float(0).toVar();
  If(facing.greaterThan(0), () => {
    lit.assign(sunlitNode(field, point).mul(facing));
  });
  return { seen: vec3(seen.y.mul(0.5).add(0.5), lit, seenShade), point, entered };
}

/**
 * The ground's flat pieces, round the camera: a disc out to `radius`, and the ring from there to `GROUND_REACH`, each
 * a polygon of `RIM` sides, facing up. `setRadius` moves the edge they meet at. The ring is cut into bands, each
 * `BAND` times as wide as the one inside it, so a pixel's place on the ground is worked out from corners about as
 * far off as it is: across one triangle reaching the horizon, the pixels near the camera would take their places
 * from corners tens of thousands of units away, rounded to about a hundredth of a unit, and the studs drawn there
 * would wobble.
 */
const RIM = 64;
const BAND = 8;
/** The ring's fixed rims, outermost last: from the ground's reach in, each a band narrower, while it lies outside the near disc. */
const RIMS: number[] = [];
for (let radius = GROUND_REACH; radius > SINK_FROM; radius /= BAND) RIMS.unshift(radius);
function rimPoint(k: number, radius: number): [number, number] {
  const angle = (k / RIM) * 2 * Math.PI;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
}
function flatPiece(points: number, triangles: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(points * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(Array.from({ length: points }, () => [0, 1, 0]).flat(), 3));
  geometry.setIndex(triangles);
  return geometry;
}
/** The disc: its middle, then its rim. */
function discGeometry(): THREE.BufferGeometry {
  return flatPiece(
    RIM + 1,
    Array.from({ length: RIM }, (_, k) => [0, 1 + ((k + 1) % RIM), 1 + k]).flat(),
  );
}
/**
 * The ring: its inner rim, at the middle until `setRadius` moves it, then each fixed rim outward, the last reaching
 * the ground's whole reach on every side.
 */
function ringGeometry(): THREE.BufferGeometry {
  const geometry = flatPiece(
    RIM * (RIMS.length + 1),
    RIMS.flatMap((_, band) =>
      Array.from({ length: RIM }, (_, k) => {
        const inner = band * RIM;
        const outer = inner + RIM;
        const next = (k + 1) % RIM;
        return [inner + k, inner + next, outer + k, inner + next, outer + next, outer + k];
      }).flat(),
    ),
  );
  const position = geometry.getAttribute("position");
  // The polygon's sides, not only its corners, reach each rim's radius.
  const corner = 1 / Math.cos(Math.PI / RIM);
  RIMS.forEach((radius, band) => {
    for (let k = 0; k < RIM; k++) {
      const [x, z] = rimPoint(k, radius * corner);
      position.setXYZ((band + 1) * RIM + k, x, 0, z);
    }
  });
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), GROUND_REACH * corner);
  return geometry;
}
/** Puts the rim of the disc, or the ring's inner rim, at `radius`. */
function setRadius(geometry: THREE.BufferGeometry, radius: number, from: number): void {
  const position = geometry.getAttribute("position");
  for (let k = 0; k < RIM; k++) {
    const [x, z] = rimPoint(k, radius);
    position.setXYZ(from + k, x, 0, z);
  }
  position.needsUpdate = true;
}

/**
 * Depths as the camera's depth buffer holds them, for points in the ground's own space: `of` any point, the pixel's
 * own (`pixel`, starting at `at`'s), and the plane's at the pixel's middle (`ground`'s) with how far it changes from
 * there to the pixel's edge. Worked out where every pixel works them out alike, as derivatives need.
 */
function depthsOf(ground: Vec3Node, at: Vec3Node) {
  const eye = cameraPosition.sub(modelPosition).toVar();
  const of = (point: Vec3Node) => viewZToPerspectiveDepth(cameraViewMatrix.mul(vec4(point.sub(eye), 0)).z, cameraNear, cameraFar);
  const plane = of(ground).toVar();
  return { eye, of, pixel: of(at).toVar(), plane, planeSpan: abs(dFdx(plane)).add(abs(dFdy(plane))).mul(0.5).toVar() };
}

/**
 * How the ground's studs past the real ones are drawn, chosen by `?ground=` in the address, for comparing cost and
 * look: traced through their planes (the game's own), the same with the ring's depth worked out in a pass before its
 * look (`split`), real geometry out to where they are averaged (`geometry`), a coarse parallax search of their height
 * (`parallax`), a normal map on the flat plate (`normals`), real studs only near what is built and round the player
 * and a flat plate hazing into the sky elsewhere (`fog`, `ground-fog.ts`), or no ground at all (`none`).
 */
export type GroundMethod = "traced" | "split" | "geometry" | "parallax" | "normals" | "fog" | "none";
const METHODS: readonly GroundMethod[] = ["traced", "split", "geometry", "parallax", "normals", "fog", "none"];
export function groundMethod(search: string): GroundMethod {
  const asked = new URLSearchParams(search).get("ground");
  return METHODS.find((method) => method === asked) ?? "traced";
}

/**
 * How the studs past the real ones are drawn, ray by ray: what a ray (pointing down) that would meet the bare
 * ground at `ground` sees, crossing up to `cells` cells (sky, sun, shade; the point it sees; whether it is a stud's);
 * the first stud it enters, for a sinking real stud to know what stands before it, where anything stands up; and
 * whether what it draws stands up from the plane, so the ground past the near disc writes the depth of it.
 */
export interface Tracer {
  trace(ground: Vec3Node, d: Vec3Node, cells: number): { seen: Vec3Node; point: Vec3Node; entered: FloatNode };
  first: ((ground: Vec3Node, d: Vec3Node) => { entered: FloatNode; point: Vec3Node }) | null;
  standsUp: boolean;
}

/** The ground's own tracer: the stud's planes, cell by cell. */
function tracedTracer(field: Field): Tracer {
  return {
    standsUp: true,
    first: (ground, d) => firstStud(field, ground, d, MOST_CELLS),
    trace: (ground, d, cells) => traceNode(field, ground, d, cells),
  };
}

/** The bare plate between real studs: what a ray sees is the plate where it meets it, in the studs' shadows as the traced test baked them. */
function plateTracer(field: Field, sun: SunOverCell): Tracer {
  return {
    standsUp: false,
    first: null,
    trace: (ground) => {
      const lit = float(0).toVar();
      If(field.light.direction.y.greaterThan(0), () => {
        lit.assign(sun.at(ground.xz).mul(field.light.direction.y));
      });
      return { seen: vec3(1, lit, field.groundShade), point: ground, entered: float(0) };
    },
  };
}

/**
 * A real stud's own surface where the pixel is, lit as the field is, with no shadow of its neighbours, as the near
 * real studs have none. Its normal is the model's (`normal`, the geometry's own unless given).
 */
function surfaceTracer(field: Field, normal: Vec3Node = normalGeometry): Tracer {
  return {
    standsUp: false,
    first: null,
    trace: () => {
      const point = positionWorld.sub(modelPosition).toVar();
      // The tiles only move their studs, never turn them: the model's own normal is the world's.
      const n = normalize(normal).toVar();
      const lit = max(dot(n, field.light.direction), 0);
      return { seen: vec3(n.y.mul(0.5).add(0.5), lit, uv().y), point, entered: float(1) };
    },
  };
}

/** The stencil's mark on the samples where the ring's depth pass won, for its look to be worked out on (`split`). */
const DRAWN_HERE = 1;

/**
 * With `split`, the ring's depth, and only that: the studs it draws stand where the real ones have sunk, so it gives
 * each pixel the depth of what it draws. A pixel that writes its depth is worked out even where something drawn
 * before it hides it, so this pass works out no more than the depth (the rays' way through the studs, never their
 * light), and marks the samples it wins in the stencil for the look to be worked out on.
 */
function ringDepth(tracer: Tracer, table: () => THREE.Texture): THREE.MeshBasicNodeMaterial {
  const first = tracer.first;
  if (first === null) throw new Error("build together: a split ground needs studs that stand up");
  const material = new THREE.MeshBasicNodeMaterial({ colorWrite: false });
  Object.assign(material, {
    stencilWrite: true,
    stencilRef: DRAWN_HERE,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  material.colorNode = Fn(() => {
    tally = null;
    const ground = vec3(positionLocal.x, 0, positionLocal.z).toVar();
    const toGround = normalize(ground.sub(cameraPosition.sub(modelPosition))).toVar();
    const { stretch, perPixel } = footprint();
    const averaged = smoothstep(1 / DRAWN_PIXELS, 1 / AVERAGE_PIXELS, perPixel).toVar();
    const sine = clamp(toGround.y.negate(), LOWEST_SINE, 1);
    const across = fract(atan(toGround.z, toGround.x).div(2 * Math.PI)).add(0.5 / TABLE_ACROSS);
    const down = sqrt(sine.sub(LOWEST_SINE).div(1 - LOWEST_SINE)).mul(TABLE_DOWN - 1).add(0.5).div(TABLE_DOWN);
    const average = texture(table(), vec2(across, down)).level(float(TABLE_LEVEL));
    const rise = average.a.div(toGround.y.negate().max(LOWEST_SINE));
    const depths = depthsOf(ground, ground.sub(toGround.mul(rise)));
    const taps = clamp(ceil(length(stretch).div(STUD).mul(TAPS_A_STUD)), 1, MOST_TAPS).toVar();
    If(averaged.lessThan(1), () => {
      const drawnDepth = float(0).toVar();
      Loop({ start: int(0), end: int(taps), type: "int", condition: "<" }, ({ i }: { i: THREE.Node<"int"> }) => {
        const met = first(ground.add(vec3(stretch.x, 0, stretch.y).mul(float(i).add(0.5).div(taps).sub(0.5))), toGround);
        const cell = floor(met.point.xz.div(STUD)).toVar();
        const standing = studAt(cell).sub(depths.eye).length().lessThanEqual(SINK_FROM);
        const plane = select(standing, depths.plane.add(depths.planeSpan), depths.plane);
        drawnDepth.addAssign(select(met.entered.greaterThan(0.5).and(standing.not()), depths.of(met.point), plane));
      });
      depths.pixel.assign(mix(drawnDepth.div(taps), depths.pixel, averaged));
    });
    depth.assign(depths.pixel).toStack();
    return vec3(0);
  })();
  return material;
}

const drawingSize = new THREE.Vector2();

function need<T>(value: T | null): T {
  if (value === null) throw new Error("build together: the ground's method is missing a part it needs");
  return value;
}

/** A material made in each of its variants: plain or lamp-lit, and taking light through see-through bricks or not. */
function variants<M>(made: (lamplit: boolean, tinted: boolean) => M): Record<"plain" | "lamplit", Record<"tinted" | "untinted", M>> {
  const both = (lamplit: boolean) => ({ tinted: made(lamplit, true), untinted: made(lamplit, false) });
  return { plain: both(false), lamplit: both(true) };
}

export class Baseplate {
  readonly object = new THREE.Group();
  private readonly studs: THREE.InstancedMesh;
  /** The ground round the camera where every stud it draws stands real over it, and the rest of the ground. */
  private readonly near: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
  private readonly ground: THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
  /** With `split`, the ring's depth pass, drawn before its look. */
  private readonly groundDepth: THREE.MeshBasicNodeMaterial | null = null;
  /** With `geometry`, the studs as real geometry, their materials, and the height of what is drawn into, in pixels. */
  private readonly tiles: StudTiles | null = null;
  private readonly tileMaterials: Record<"plain" | "lamplit", Record<"tinted" | "untinted", THREE.MeshStandardNodeMaterial>> | null = null;
  /** With `fog`, how far the land is from what is built and the focus, its studs, and what it is fogged round. */
  private readonly fog: GroundFog | null = null;
  private readonly fogTiles: FogTiles | null = null;
  private readonly focusAt = { x: 0, z: 0 };
  private horizon: Rgb = { r: 1, g: 1, b: 1 };
  private drawnHeight = 1440;
  /** With `geometry` and `normals`, where the sun reaches the field seen from above, baked each time the light turns. */
  private readonly sunOverCell: SunOverCell | null = null;
  /**
   * Each piece's material, plain and lamp-lit, and taking light through see-through bricks or not: the ground is drawn
   * in the lamp-lit ones only while lamp light reaches any of it (`light`), and in the tinted ones only while a shadow
   * box holds a tint map (`tint`), so neither costs it anything while no lamp, or no glass, is near.
   */
  private readonly materials: Record<"near" | "ground" | "studs", Record<"plain" | "lamplit", Record<"tinted" | "untinted", THREE.MeshStandardNodeMaterial>>>;
  private lamplit = false;
  private tinted = true;
  /** Where the near ground ends, as `follow` last put it, and its bounds. */
  private nearRadius = -1;
  private readonly nearBounds = new THREE.Sphere();
  private readonly table: THREE.RenderTarget;
  private readonly baking: THREE.QuadMesh;
  private readonly bakingMaterial = new THREE.MeshBasicNodeMaterial();
  /** The distance of each instance from the studs' corner, nearest first, to draw only those the camera can still see up. */
  private readonly distances: number[];

  /** The debug overlay of the hand-overs drawn over the ground, while it is on. */
  private handOvers: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial> | null = null;

  /** Where the sun (or the moon) shines from, and what the ground works out from it once each time it turns. */
  private readonly toSun: THREE.Vector3;
  private readonly lightRay: LightRay;

  /** The paint's square's cell where the ground and its real studs are. */
  private readonly ring = uniform(new THREE.Vector2());
  /** The cell the world is held round, in the world's cells, as `hold` last put it; and in the ground's own, as `follow` works it out. */
  private readonly heldCell = new THREE.Vector2();
  private readonly held = uniform(new THREE.Vector2());

  /**
   * `toSun`, where the sun (or the moon) shines from, read as it changes; the table of averages is worked out again
   * by `bake` whenever it does.
   */
  constructor(
    kit: BrickKit,
    paint: GroundPaint,
    toSun: THREE.Vector3,
    lamps: LampLight,
    private readonly method: GroundMethod = "traced",
    built: BuildField | null = null,
  ) {
    const { stud, column, groundShade } = studOfPlate(kit.geometry("plate-1x1"));
    const colormap = kit.material.map;
    if (colormap === null) throw new Error("build together: the bricks have no colour map");
    const texcoord = stud.getAttribute("uv");
    const profile = measureStud(
      stud.getAttribute("position").array,
      stud.getAttribute("normal").array,
      Array.from({ length: texcoord.count }, (_, vertex) => texcoord.getY(vertex)),
    );
    if (!shadowsReachTheNextCellAtMost(profile, STUD, LOWEST_LIGHT)) throw new Error("build together: the lowest light casts the ground's studs' shadows past the next cell");
    const planes = studPlanes(profile);
    this.toSun = toSun;
    this.lightRay = new LightRay(planes);
    const field: Field = { profile, planes, light: this.lightRay, groundShade };
    const sun = this.lightRay.direction;
    const traced = tracedTracer(field);
    const heights = method === "parallax" || method === "normals" || method === "geometry" || method === "fog" ? heightMap(profile) : null;
    this.sunOverCell = heights !== null && method !== "parallax" ? new SunOverCell(field, heights) : null;
    const sunOver = this.sunOverCell;
    // What draws the studs past the real ones, and what works out their average (always the studs as they are drawn).
    const tracer = heights === null || method === "geometry" || method === "fog" ? traced : method === "parallax" ? parallaxTracer(field, heights) : normalsTracer(field, heights, need(sunOver));
    const plane = method === "geometry" || method === "fog" ? plateTracer(field, need(sunOver)) : tracer;
    this.fog = method === "fog" ? new GroundFog(fogSettings(location.search), need(built), this.ring) : null;
    const fog = this.fog;

    // ---- The real studs ----------------------------------------------------------------

    // A stud's middle in the world, the same for each of its vertices, so it sinks whole and keeps its shape.
    const cell = floor(positionLocal.xz.div(STUD)).add(0.5).mul(STUD);
    const middle = modelWorldMatrix.mul(vec4(cell.x, 0, cell.y, 1)).xyz;
    const sunk = smoothstep(SINK_FROM, SINK_TO, middle.sub(cameraPosition).length()).mul(SINK_DEPTH);
    const painted = paintReader(paint, this.ring, this.held);
    const studMaterial = (lamplit: boolean, tinted: boolean) => {
      const material = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, side: THREE.FrontSide });
      if (!tinted) takesNoTint(material);
      material.positionNode = positionLocal.sub(vec3(0, sunk, 0));
      material.colorNode = studColor;
      // The lamps' light adds as the other lights do: the stud's own colour times it.
      if (lamplit) material.emissiveNode = diffuseColor.rgb.mul(lamps.groundNode(positionWorld.sub(modelPosition).xz, this.ring, this.held));
      return material;
    };
    const studColor = Fn(() => {
      tally = null;
      // In the ground's own space, the point drawn (sunk with its stud) and the camera.
      const at = positionWorld.sub(modelPosition).toVar();
      const eye = cameraPosition.sub(modelPosition).toVar();
      const d = normalize(at.sub(eye)).toVar();
      // A stud stands wholly inside its cell, so any point of it names the cell.
      const cell = floor(at.xz.div(STUD)).toVar();
      const sinking = vec3(cell.x.add(0.5).mul(STUD), 0, cell.y.add(0.5).mul(STUD)).sub(eye).length().greaterThan(SINK_FROM);
      // A sinking stud is the drawn one lowered, and narrower at each height, so all of it above the ground lies
      // within the drawn one, its sides on the drawn one's own: there the two are at one depth, and either could be
      // seen, pixel by pixel as rounding fell. So only where the view meets no drawn stud first (an edge pixel's
      // middle, outside it) is the real one drawn, smoothing the edges as the real studs do, going down as it sinks.
      const first = plane.first;
      if (first !== null) {
        If(sinking.and(d.y.lessThan(-1e-4)), () => {
          const met = first(eye.add(d.mul(eye.y.div(d.y.negate()))), d);
          Discard(met.entered.greaterThan(0.5).and(met.point.sub(eye).length().lessThan(at.sub(eye).length().add(SEAM))));
        });
      }
      return texture(colormap, uv()).rgb.mul(painted.cell(cell));
    })();
    const studs = variants(studMaterial);

    const cells = cellsWithin(SINK_TO / STUD + 1);
    this.distances = cells.map((c) => c.distance);
    this.studs = new THREE.InstancedMesh(stud, studs.plain.tinted, cells.length);
    const matrix = new THREE.Matrix4();
    cells.forEach((c, i) => this.studs.setMatrixAt(i, matrix.makeTranslation(c.x, 0, c.z)));
    this.studs.instanceMatrix.needsUpdate = true;
    // Its instances never move about it, and how many are drawn changes, so its bounds are all of them.
    this.studs.boundingSphere = new THREE.Sphere(new THREE.Vector3(), (SINK_TO / STUD + 2) * STUD);
    // The ground draws every stud's shadow itself, the same near and far; the real studs only take others' shadows.
    this.studs.receiveShadow = true;

    // ---- The ground's own studs, and their average ------------------------------------------

    // Rendered once, by `bake`, before the first frame.
    const side = 2 ** TABLE_LEVEL;
    this.table = new THREE.RenderTarget(TABLE_ACROSS * side, TABLE_DOWN * side, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    });
    this.bakingMaterial.fragmentNode = Fn(() => {
      tally = null;
      const at = uv().mul(vec2(TABLE_ACROSS, TABLE_DOWN)).toVar();
      const entry = floor(at);
      const square = floor(fract(at).mul(side));
      const ray = square.y.mul(side).add(square.x);
      const ground = fract(vec2(0.5, 0.5).add(vec2(SPREAD.x, SPREAD.y).mul(ray))).mul(STUD);
      // Entry (a, b) looks round at a / across, and down from the shallowest at b = 0 to straight down at the last,
      // spaced by the square so the shallow views, which change fastest, get the most rows.
      const turn = entry.x.div(TABLE_ACROSS).mul(2 * Math.PI);
      const v = entry.y.div(TABLE_DOWN - 1);
      const sine = v.mul(v).mul(1 - LOWEST_SINE).add(LOWEST_SINE);
      const level = sqrt(float(1).sub(sine.mul(sine)));
      const d = vec3(level.mul(cos(turn)), sine.negate(), level.mul(sin(turn)));
      // Its alpha is the height the ray meets the field at, which, averaged, says where along the view the averaged
      // field's colours are read.
      const seen = tracer.trace(vec3(ground.x, 0, ground.y), d, TABLE_CELLS);
      return vec4(seen.seen, seen.point.y);
    })();
    this.baking = new THREE.QuadMesh(this.bakingMaterial);

    const sunLevel = this.lightRay.level;
    const sunAcross = this.lightRay.across;
    /**
     * The ground's material, in the near disc or beyond it. Beyond it the studs it draws stand where the real ones
     * have sunk, so it gives each pixel the depth of what it draws, and a brick, a figure or a ghost standing among
     * them meets them as it would real studs; a pixel that writes its depth is shaded even where something drawn
     * before it hides it, so the near disc, where every stud it draws has a real one standing over it, keeps the
     * plane's own depth.
     */
    const groundMaterial = (drawing: Tracer, writesDepth: boolean, onStuds = false, gated = false, fogged: GroundFog | null = null) => (lamplit: boolean, tinted: boolean) => {
      // What each pixel shows, as light adds it up: how far its normal faces the sky (as a normal's height), how much
      // of the sun it takes against what that normal would take, and its shade.
      const look = property("vec3", "studLook");
      // Where the pixel's surface is, in the ground's own space: the studs' surface the rays meet where they are drawn,
      // the ground's plane where they are averaged. A shadow falling on the studs is looked up there, as it is on a
      // real stud, so its edge lies on a drawn stud where it lies on the real one.
      const seenAt = property("vec3", "studSeenAt");
      const material = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
      if (!tinted) takesNoTint(material);
      if (gated) {
        // Worked out only on the samples where the ring's depth pass won (`DRAWN_HERE` in the stencil).
        Object.assign(material, {
          depthTest: false,
          depthWrite: false,
          stencilWrite: true,
          stencilRef: DRAWN_HERE,
          stencilFunc: THREE.EqualStencilFunc,
          stencilFail: THREE.KeepStencilOp,
          stencilZFail: THREE.KeepStencilOp,
          stencilZPass: THREE.KeepStencilOp,
        });
      }
      const work = property("vec4", "groundWork");
      // With the fog, how far the haze has taken the pixel.
      const hazed = property("float", "groundHaze");
      material.colorNode = Fn(() => {
        if (COUNTING) tally = { steps: float(0).toVar(), sun: float(0).toVar() };
        // Everything in the ground's own space, which follows the camera: small numbers, exact anywhere in a world.
        // On a real stud, the plane is where the pixel's view meets it beyond the stud: its fade and its average are
        // read there, as the plane's own pixels read them, so a stud fades into what the plane shows.
        const eye = cameraPosition.sub(modelPosition);
        const surface = positionWorld.sub(modelPosition);
        const ground = (
          onStuds ? eye.add(normalize(surface.sub(eye)).mul(eye.y.div(max(normalize(surface.sub(eye)).y.negate(), 1e-6)))).mul(vec3(1, 0, 1)) : vec3(positionLocal.x, 0, positionLocal.z)
        ).toVar();
        const toGround = normalize(ground.sub(cameraPosition.sub(modelPosition))).toVar();
        const { stretch, short, perPixel } = footprint(ground.xz);
        const [drawnPixels, averagePixels] = fogged === null ? [DRAWN_PIXELS, AVERAGE_PIXELS] : FOG_PIXELS;
        const averaged = smoothstep(1 / drawnPixels, 1 / averagePixels, perPixel).toVar();
        if (fogged !== null) {
          // Where no stud stands, or one sinks, the land is the field's average, as it is where studs are too small to draw.
          const here = fogged.at(ground.xz);
          averaged.assign(max(averaged, float(1).sub(here.standing)));
          hazed.assign(here.haze);
        }

        const sine = clamp(toGround.y.negate(), LOWEST_SINE, 1);
        const across = fract(atan(toGround.z, toGround.x).div(2 * Math.PI)).add(0.5 / TABLE_ACROSS);
        const down = sqrt(sine.sub(LOWEST_SINE).div(1 - LOWEST_SINE)).mul(TABLE_DOWN - 1).add(0.5).div(TABLE_DOWN);
        const average = texture(this.table.texture, vec2(across, down)).level(float(TABLE_LEVEL));
        const sky = average.r.toVar();
        const sunTaken = average.g.toVar();
        const shade = average.b.toVar();
        seenAt.assign(ground);
        // Where the field is met on the whole from this direction, which a grazing view puts well short of the plate.
        const rise = average.a.div(toGround.y.negate().max(LOWEST_SINE));
        // Where it writes its own depth: where it is averaged, that of where the field is met.
        const depths = writesDepth ? depthsOf(ground, ground.sub(toGround.mul(rise))) : null;

        // Seen at a slant, a pixel stretches over several studs along the view: it takes several rays spread along
        // that stretch, as many as keep each a fraction of a stud from the next, so the rows don't shimmer.
        // On a real stud, and on the plate between the fog's real studs, which casts no row of studs to shimmer, one.
        const taps = (onStuds || fogged !== null ? float(1) : clamp(ceil(length(stretch).div(STUD).mul(TAPS_A_STUD)), 1, MOST_TAPS)).toVar();
        const spread = (i: THREE.Node<"int">) => ground.add(vec3(stretch.x, 0, stretch.y).mul(float(i).add(0.5).div(taps).sub(0.5)));
        const color = vec3(0, 0, 0).toVar();
        If(averaged.greaterThan(0), () => {
          // The average's colours: the cells under each ray's share of the footprint, read where the rays meet the
          // field on the whole.
          Loop({ start: int(0), end: int(taps), type: "int", condition: "<" }, ({ i }: { i: THREE.Node<"int"> }) => {
            const met = spread(i).sub(toGround.mul(rise));
            color.addAssign(painted.area(met.xz, stretch.div(taps), short));
          });
          color.divAssign(taps);
        });

        If(averaged.lessThan(1), () => {
          const drawn = vec3(0, 0, 0).toVar();
          const drawnAt = vec3(0, 0, 0).toVar();
          const drawnColor = vec3(0, 0, 0).toVar();
          const drawnDepth = float(0).toVar();
          Loop({ start: int(0), end: int(taps), type: "int", condition: "<" }, ({ i }: { i: THREE.Node<"int"> }) => {
            const traced = drawing.trace(spread(i), toGround, MOST_CELLS);
            drawn.addAssign(traced.seen);
            drawnAt.addAssign(traced.point);
            // The cell of what the ray met: a stud's own, or the plate's between them.
            const cell = floor(traced.point.xz.div(STUD)).toVar();
            drawnColor.addAssign(painted.cell(cell));
            if (depths !== null) {
              // A stud whose real one stands over it takes the plane's depth, behind the real one, which is the same
              // stud: at its own, the two would meet at one depth and either could be seen. A depth written is one for
              // all the pixel's samples, where the plane's own changes across it, so among the standing studs, which
              // stand wholly on the plane, it is the plane's farthest in the pixel: they win every sample they won
              // against the plane. Among the sinking ones, which reach under it, it is the plane's at the middle.
              const standing = studAt(cell).sub(depths.eye).length().lessThanEqual(SINK_FROM);
              const plane = select(standing, depths.plane.add(depths.planeSpan), depths.plane);
              drawnDepth.addAssign(select(traced.entered.greaterThan(0.5).and(standing.not()), depths.of(traced.point), plane));
            }
          });
          drawn.divAssign(taps);
          seenAt.assign(mix(drawnAt.div(taps), ground, averaged));
          if (depths !== null) depths.pixel.assign(mix(drawnDepth.div(taps), depths.pixel, averaged));
          sky.assign(mix(drawn.x, sky, averaged));
          sunTaken.assign(mix(drawn.y, sunTaken, averaged));
          shade.assign(mix(drawn.z, shade, averaged));
          color.assign(mix(drawnColor.div(taps), color, averaged));
        });

        if (depths !== null) depth.assign(depths.pixel).toStack();

        // A normal facing the sky as much as the field does, turned toward the sun, so the sky fill lights it as the
        // field; the sun's light is then scaled to what the field takes.
        const height = sky.mul(2).sub(1);
        const facingMost = height.mul(sun.y).add(sqrt(max(float(0), float(1).sub(height.mul(height)))).mul(sunLevel));
        look.assign(vec3(height, sunTaken.div(max(facingMost, 1e-3)), shade));
        if (tally !== null) work.assign(vec4(tally.steps.add(1000), tally.sun.add(1000), select(averaged.lessThan(1), taps, float(0)), 1));
        return texture(colormap, vec2(column, shade)).rgb.mul(color);
      })();
      if (COUNTING) material.outputNode = work;
      // The haze over everything the ground's light makes of it, before the tone mapping, as the sky's colour is.
      else if (fogged !== null) material.outputNode = vec4(mix(output.rgb, fogged.hazeColor, hazed), output.a);
      material.normalNode = Fn(() => {
        const height = look.x;
        const level = sqrt(max(float(0), float(1).sub(height.mul(height))));
        return transformNormalToView(vec3(level.mul(sunAcross.x), height, level.mul(sunAcross.y)));
      })();
      // The studs' own shadows are in the light the field takes; the real shadows of everything else fall on it too.
      // Three calls this with the shadow, though its type declarations give it no parameter.
      Object.assign(material, { receivedShadowNode: Fn(([shadow]: [THREE.Node<"float">]) => shadow.mul(look.y)) });
      material.receivedShadowPositionNode = seenAt.add(modelPosition);
      // A stud tile's local position is its tile's; the ground's own space is the group's.
      if (lamplit) material.emissiveNode = diffuseColor.rgb.mul(lamps.groundNode(onStuds ? positionWorld.sub(modelPosition).xz : positionLocal.xz, this.ring, this.held));
      return material;
    };
    this.materials = {
      near: variants(groundMaterial(plane, false, false, false, fog)),
      ground: variants(groundMaterial(plane, plane.standsUp && method !== "split", false, method === "split", fog)),
      studs,
    };

    this.near = new THREE.Mesh(discGeometry(), this.materials.near.plain.tinted);
    this.near.geometry.boundingSphere = this.nearBounds;
    if (method === "split") {
      // The ring is drawn twice, its depth and then its look, as two groups over the same triangles, in that order.
      const ring = ringGeometry();
      ring.addGroup(0, Infinity, 0);
      ring.addGroup(0, Infinity, 1);
      this.groundDepth = ringDepth(tracer, () => this.table.texture);
      this.ground = new THREE.Mesh(ring, [this.groundDepth, this.materials.ground.plain.tinted]);
    } else {
      this.ground = new THREE.Mesh(ringGeometry(), this.materials.ground.plain.tinted);
    }
    for (const piece of [this.near, this.ground]) {
      piece.receiveShadow = true;
      // Drawn after everything solid, so its studs are worked out only where nothing stands in front of it (in the
      // near disc; beyond it, a pixel that writes its depth is worked out wherever the ground is).
      piece.renderOrder = 1;
    }

    if (method === "geometry") {
      this.tileMaterials = variants(groundMaterial(surfaceTracer(field), false, true));
      this.tiles = new StudTiles(stud, profile, column, this.tileMaterials.plain.tinted);
      this.object.add(this.near, this.ground, this.tiles.object);
    } else if (fog !== null) {
      const tiles = new FogTiles(fogStudLevels(stud, profile, column), profile);
      // Each stud reshapes from the kit's toward the box by its own width on screen, and sinks where it no longer stands.
      const middleOf = (p: Vec3Node) => floor(p.xz.div(STUD)).add(0.5).mul(STUD);
      const wideAt = (middle: THREE.Node<"vec2">) => tiles.focal.div(length(vec3(middle.x, 0, middle.y).sub(cameraPosition.sub(modelPosition))));
      const toBox = (wide: FloatNode) => float(1).sub(smoothstep(BOX_AT, BOX_FROM, wide));
      // A stud sinks where the land no longer stands studs, and where it is too small to draw, as the plane fades to
      // the field's average: by a pixel's footprint on the ground at its middle, as the plane measures it there.
      const smallness = (middle: THREE.Node<"vec2">) => {
        const eye = cameraPosition.sub(modelPosition);
        const toward = vec3(middle.x, 0, middle.y).sub(eye).toVar();
        const distance = length(toward).toVar();
        const along = max(dot(toward, tiles.forward).div(distance), 0.01);
        const area = along.mul(along).mul(along).mul(distance.mul(distance).mul(distance)).div(tiles.pixels.mul(tiles.pixels).mul(max(eye.y, 0.05)));
        return smoothstep(1 / FOG_PIXELS[0], 1 / FOG_PIXELS[1], sqrt(area).div(STUD));
      };
      const shape = Fn(() => {
        const middle = middleOf(positionLocal).toVar();
        const wide = wideAt(middle).toVar();
        const toPrism = float(1).sub(smoothstep(PRISM_AT, PRISM_FROM, wide));
        const sink = max(float(1).sub(fog.at(middle).standing), smallness(middle)).mul(SINK_DEPTH);
        return positionLocal.add(attribute("studPrism", "vec3").mul(toPrism)).add(attribute("studBox", "vec3").mul(toBox(wide))).sub(vec3(0, sink, 0));
      })();
      const at = positionWorld.sub(modelPosition);
      const normal = mix(normalGeometry, attribute("studBoxNormal", "vec3"), toBox(wideAt(middleOf(at))));
      // Drawn as the kit's stud is, in the bricks' light, as the traced ground's near real studs are: its colour
      // map times its cell's paint, under the haze of where it stands.
      this.tileMaterials = variants((lamplit, tinted) => {
        const material = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, side: THREE.FrontSide });
        if (!tinted) takesNoTint(material);
        material.positionNode = shape;
        material.normalNode = transformNormalToView(normalize(normal));
        material.colorNode = Fn(() => {
          uncounted();
          return texture(colormap, uv()).rgb.mul(painted.cell(floor(at.xz.div(STUD))));
        })();
        if (lamplit) material.emissiveNode = diffuseColor.rgb.mul(lamps.groundNode(at.xz, this.ring, this.held));
        if (!COUNTING) material.outputNode = vec4(mix(output.rgb, fog.hazeColor, fog.at(middleOf(at)).haze), output.a);
        return material;
      });
      tiles.material = this.tileMaterials.plain.tinted;
      this.fogTiles = tiles;
      this.object.add(this.near, this.ground, tiles.object);
    } else if (method !== "none") {
      this.object.add(this.near, this.ground, this.studs);
    }
  }

  /** Draws the ground lit by the lamps, while their light reaches any of it, or plain. */
  light(lamplit: boolean): void {
    this.lamplit = lamplit;
    this.dress();
  }

  /** Draws the ground taking light through see-through bricks, while a shadow box holds a tint map, or not. */
  tint(tinted: boolean): void {
    this.tinted = tinted;
    this.dress();
  }

  private dress(): void {
    const lit = this.lamplit ? "lamplit" : "plain";
    const tint = this.tinted ? "tinted" : "untinted";
    this.near.material = this.materials.near[lit][tint];
    this.ground.material = this.groundDepth === null ? this.materials.ground[lit][tint] : [this.groundDepth, this.materials.ground[lit][tint]];
    this.studs.material = this.materials.studs[lit][tint];
    if (this.tiles !== null && this.tileMaterials !== null) this.tiles.material = this.tileMaterials[lit][tint];
    if (this.fogTiles !== null && this.tileMaterials !== null) this.fogTiles.material = this.tileMaterials[lit][tint];
  }

  /** Works out the field's average look from every direction: before the ground is first drawn, and whenever the sun turns. */
  bake(renderer: THREE.WebGPURenderer): void {
    this.drawnHeight = renderer.getDrawingBufferSize(drawingSize).y;
    this.lightRay.update(this.toSun);
    this.sunOverCell?.bake(renderer);
    renderer.setRenderTarget(this.table);
    this.baking.render(renderer);
    renderer.setRenderTarget(null);
  }

  /**
   * The debug overlay of where the ground changes how it is drawn: the band where the real studs sink (green), and the
   * band where the drawn studs fade into their average (violet), each a faint fill between lines at its beginning
   * and end, worked out by the ground's own rules, pixel by pixel, so they lie exactly where the ground hands over.
   * Drawn over everything, as the shadow boxes' outlines are; made when shown and freed when hidden.
   */
  showHandOvers(show: boolean): void {
    if (!show) {
      if (this.handOvers === null) return;
      this.handOvers.removeFromParent();
      this.handOvers.geometry.dispose();
      this.handOvers.material.dispose();
      this.handOvers = null;
      return;
    }
    if (this.handOvers !== null) return;
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false });
    const sinking = new THREE.Color(SINKING_COLOR);
    const fading = new THREE.Color(FADING_COLOR);
    // A line two pixels wide where `value` crosses `at`, by how fast it changes across the screen.
    const line = (value: FloatNode, at: number) => float(1).sub(smoothstep(1, 2, abs(value.sub(at)).div(fwidth(value))));
    const band = (value: FloatNode, from: number, to: number) =>
      max(max(line(value, from), line(value, to)), select(value.greaterThan(from).and(value.lessThan(to)), float(0.15), float(0)));
    // The sinking by each point's distance from the camera; the fade by the log of a stud's size on screen, so its
    // lines are as even as the distance's.
    const sunk = band(positionWorld.sub(cameraPosition).length(), SINK_FROM, SINK_TO).toVar();
    const faded = band(log2(footprint().perPixel), Math.log2(1 / DRAWN_PIXELS), Math.log2(1 / AVERAGE_PIXELS)).toVar();
    material.colorNode = mix(vec3(sinking.r, sinking.g, sinking.b), vec3(fading.r, fading.g, fading.b), faded.div(max(sunk.add(faded), 1e-4)));
    material.opacityNode = max(sunk, faded);
    // The ground's own plane, cut as its ring is, so a pixel's footprint is the ground's.
    this.handOvers = new THREE.Mesh(ringGeometry(), material);
    this.handOvers.renderOrder = Number.MAX_SAFE_INTEGER;
    this.ground.add(this.handOvers);
  }

  /** Where the world is held round, in studs (`viewFocus`): the paint is read only as far from it as its square reaches. */
  hold(focus: { x: number; z: number }): void {
    this.heldCell.set(Math.floor(focus.x), Math.floor(focus.z));
  }

  /** With the fog, where its focus is (the feet in Play, what the camera orbits in Design) and the sky's colour at the horizon, for the next `follow`. */
  surround(focus: { x: number; z: number }, horizon: Rgb): void {
    this.focusAt.x = focus.x;
    this.focusAt.z = focus.z;
    this.horizon = horizon;
  }

  /** With the fog, draws a tile of every level of studs, so each is compiled before the first frame; the next `follow` chooses them afresh. */
  standIn(): void {
    this.fogTiles?.standIn();
  }

  /** Follows the camera by whole studs, drawing only the studs near enough to stand. */
  follow(camera: THREE.Camera): void {
    const at = camera.position;
    const cellX = Math.round(at.x / STUD);
    const cellZ = Math.round(at.z / STUD);
    const x = cellX * STUD;
    const z = cellZ * STUD;
    this.held.value.set(this.heldCell.x - cellX, this.heldCell.y - cellZ);
    this.near.position.set(x, 0, z);
    this.ground.position.set(x, 0, z);
    this.studs.position.set(x, 0, z);
    // The near disc reaches as far as every stud it could draw stands real: none from higher than they begin to sink.
    const level = SINK_FROM * SINK_FROM - at.y * at.y;
    const radius = level > 0 ? Math.max(0, Math.sqrt(level) - NEAR_MARGIN) : 0;
    if (radius !== this.nearRadius) {
      this.nearRadius = radius;
      setRadius(this.near.geometry, radius, 1);
      this.nearBounds.radius = radius;
      this.near.visible = radius > 0;
      setRadius(this.ground.geometry, Math.max(0, radius - OVERLAP), 0);
    }
    const wrap = (cell: number) => ((cell % RING) + RING) % RING;
    this.ring.value.set(wrap(cellX), wrap(cellZ));
    // Only studs the camera is near enough to see standing are drawn: none from high above.
    const across = at.y < SINK_TO ? Math.sqrt(SINK_TO * SINK_TO - at.y * at.y) + STUD : 0;
    let count = 0;
    while (count < this.distances.length && this.distances[count] <= across) count += 1;
    this.studs.count = count;
    this.studs.visible = count > 0;
    this.tiles?.place(x, z);
    if (this.tiles !== null && camera instanceof THREE.PerspectiveCamera) this.tiles.update(camera, cellX, cellZ, this.drawnHeight, 1 / AVERAGE_PIXELS);
    if (this.fog !== null && this.fogTiles !== null) {
      this.fog.update(cellX, cellZ, this.focusAt, this.horizon);
      this.fogTiles.place(x, z);
      if (camera instanceof THREE.PerspectiveCamera) this.fogTiles.update(camera, cellX, cellZ, this.drawnHeight, 1 / FOG_PIXELS[1], this.fog.wanted);
    }
  }

  dispose(): void {
    this.showHandOvers(false);
    this.object.removeFromParent();
    this.studs.geometry.dispose();
    this.studs.dispose();
    for (const piece of [this.near, this.ground]) piece.geometry.dispose();
    for (const piece of Object.values(this.materials)) for (const lit of Object.values(piece)) for (const material of Object.values(lit)) material.dispose();
    if (this.tileMaterials !== null) for (const lit of Object.values(this.tileMaterials)) for (const material of Object.values(lit)) material.dispose();
    this.tiles?.dispose();
    this.fogTiles?.dispose();
    this.groundDepth?.dispose();
    this.sunOverCell?.dispose();
    this.table.dispose();
    this.bakingMaterial.dispose();
  }
}
