import * as THREE from "three/webgpu";
import {
  Break,
  Discard,
  Fn,
  If,
  Loop,
  abs,
  atan,
  cameraPosition,
  ceil,
  clamp,
  cos,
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
  normalize,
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
} from "three/tsl";
import { PLATE, STUD } from "../grid";
import { measureStud, shadowsKeepToTheirCells, type RingNormal, type StudProfile } from "../stud-field";
import type { BrickKit } from "./brick-kit";
import { PAINT_REACH, RING, type GroundPaint } from "./ground-paint";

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
 * Both follow the camera by whole studs, so the studs stay on the grid and nothing moves under the player.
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
/** How far the ground reaches from the camera, past where the haze has hidden everything. */
const GROUND_REACH = 400;
/** A stud this many pixels across on screen (by its area) is drawn; this few, only its average. */
const DRAWN_PIXELS = 8;
const AVERAGE_PIXELS = 2;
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
const ABOVE_TOPS = 1e-3;
/** The debug view's colours for the hand-overs, apart from the shadow boxes': the real studs' sinking, and the drawn studs' fade into their average. */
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

/** How a pixel's footprint lies on the ground's plane, from its own derivatives: its longer side, its shorter, and how many studs it covers, by area. */
function footprint() {
  const acrossX = dFdx(positionLocal.xz).toVar();
  const acrossY = dFdy(positionLocal.xz).toVar();
  const longer = length(acrossX).greaterThan(length(acrossY));
  return {
    stretch: select(longer, acrossX, acrossY).toVar(),
    short: select(longer, acrossY, acrossX),
    perPixel: sqrt(abs(acrossX.x.mul(acrossY.y).sub(acrossX.y.mul(acrossY.x)))).div(STUD).toVar(),
  };
}

type Vec3Node = THREE.Node<"vec3">;
type FloatNode = THREE.Node<"float">;

/**
 * The shader's half of the field, as `stud-field.ts` measures it: a ray entering one stud standing at the origin.
 * The stud is the kit's own, a many-sided prism with a bevelled shoulder and a flat top, so it is the planes that
 * bound it: each side, each face of the bevel, the top and the plate. A ray enters it where it has crossed into
 * every plane it comes in through, and only if that is before it leaves by any other. Returns where it first enters
 * (`NONE` where it doesn't), past `after`, with the normal there smoothed across each face from its corners as the
 * model's are, and the shade.
 */
function enterStud(profile: StudProfile, o: Vec3Node, d: Vec3Node, after: number) {
  const { sides, corner, radius, shoulder, top, topRadius } = profile;
  const half = Math.PI / sides;
  // How far each side's middle stands from the axis, and how far in the bevel's faces come for each unit up.
  const apothem = radius * Math.cos(half);
  const lean = ((topRadius - radius) * Math.cos(half)) / (top - shoulder);
  const enter = float(-NONE).toVar();
  const leave = float(NONE).toVar();
  // Which plane the ray enters by: the top (-1), a side (0 to sides - 1) or a face of the bevel (sides on).
  const face = float(-2).toVar();
  const bound = (n: THREE.Vector3, c: number, id: number) => {
    const toward = dot(vec3(n.x, n.y, n.z), d).toVar();
    const room = float(c).sub(dot(vec3(n.x, n.y, n.z), o)).toVar();
    const at = room.div(select(abs(toward).lessThan(1e-9), float(1e-9), toward));
    If(toward.lessThan(-1e-9).and(at.greaterThan(enter)), () => {
      enter.assign(at);
      face.assign(id);
    });
    If(toward.greaterThan(1e-9), () => {
      leave.assign(min(leave, at));
    });
    If(abs(toward).lessThanEqual(1e-9).and(room.lessThan(0)), () => {
      leave.assign(-NONE);
    });
  };
  bound(new THREE.Vector3(0, 1, 0), top, -1);
  bound(new THREE.Vector3(0, -1, 0), 0, -3);
  for (let k = 0; k < sides; k++) {
    const facing = corner + half * (2 * k + 1);
    const out = new THREE.Vector3(Math.cos(facing), 0, Math.sin(facing));
    bound(out, apothem, k);
    bound(new THREE.Vector3(out.x, -lean, out.z), apothem - lean * shoulder, sides + k);
  }

  const best = float(NONE).toVar();
  const normal = vec3(0, 1, 0).toVar();
  const shade = float(profile.topShade).toVar();
  If(enter.lessThanEqual(leave).and(enter.greaterThanEqual(after)).and(face.greaterThan(-2)), () => {
    best.assign(enter);
    If(face.greaterThanEqual(0), () => {
      const p = o.add(d.mul(enter)).toVar();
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
    });
  });
  return { t: best, normal, shade };
}

/**
 * The paint as the ground's own space reads it: the ground and the real studs sit at a cell of the grid `ring`
 * (that cell's place in the paint's square), so a cell `cell` of their own (a whole number of studs from them) is
 * at `ring + cell` in the square. Beyond the paint's reach, bare.
 */
function paintReader(paint: GroundPaint, ring: THREE.Node<"vec2">) {
  const inReach = (cell: THREE.Node<"vec2">) => max(abs(cell.x), abs(cell.y)).lessThan(PAINT_REACH);
  const bare = vec3(paint.bare.r, paint.bare.g, paint.bare.b);
  return {
    /** The colour of one cell. */
    cell: (cell: THREE.Node<"vec2">) => select(inReach(cell), texture(paint.texture, ring.add(cell).add(0.5).div(RING)).level(float(0)).rgb, bare),
    /** The colours under a footprint: centred on `at` (in world units), reaching `along` and `across` it. */
    area: (at: THREE.Node<"vec2">, along: THREE.Node<"vec2">, across: THREE.Node<"vec2">) => {
      const scale = 1 / (STUD * RING);
      const sampled = texture(paint.texture, ring.div(RING).add(at.mul(scale))).grad(along.mul(scale), across.mul(scale)).rgb;
      return select(inReach(floor(at.div(STUD))), sampled, bare);
    },
  };
}

/** A stud's middle on cell `cell`, its base on the ground. */
const studAt = (cell: THREE.Node<"vec2">) => vec3(cell.x.add(0.5).mul(STUD), 0, cell.y.add(0.5).mul(STUD));

/** Whether the sun reaches a point of the field, past the studs of every cell its way across the ground crosses. */
function sunlitNode(profile: StudProfile, point: Vec3Node, sun: THREE.Vector3) {
  const lit = float(1).toVar();
  const from = floor(point.xz.div(STUD)).toVar();
  // Where every stud's shadow falls within its own cell, a point can be hidden only by the stud of its own.
  const reach = max(float(0), float(profile.top).sub(point.y)).div(sun.y);
  const to = vec2(floor(point.xz.add(vec2(sun.x, sun.z).mul(reach)).div(STUD)));
  const cells = shadowsKeepToTheirCells(profile, STUD, sun) ? [from] : [from, to, vec2(from.x, to.y), vec2(to.x, from.y)];
  for (const cell of cells) {
    const hit = enterStud(profile, point.sub(studAt(cell)), vec3(sun.x, sun.y, sun.z), 1e-4);
    If(hit.t.lessThan(NONE), () => {
      lit.assign(0);
    });
  }
  return lit;
}

/**
 * The first drawn stud a ray `d` (pointing down) that would meet the bare ground at `ground` enters, as
 * `stud-field.ts` measures it: whether it enters one, the normal and shade there, and the point it sees (the stud's,
 * or the plate's between them).
 */
function firstStud(profile: StudProfile, ground: Vec3Node, d: Vec3Node, groundShade: number, cells: number) {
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
  Loop(cells, () => {
    const hit = enterStud(profile, from.sub(studAt(at)), d, 0);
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
 * sun, shade; and the point it sees, where a shadow falling on it is looked up.
 */
function traceNode(profile: StudProfile, ground: Vec3Node, d: Vec3Node, sun: THREE.Vector3, groundShade: number, cells: number): { seen: Vec3Node; point: Vec3Node } {
  const { seen, seenShade, point } = firstStud(profile, ground, d, groundShade, cells);
  const facing = dot(seen, vec3(sun.x, sun.y, sun.z)).toVar();
  const lit = float(0).toVar();
  If(facing.greaterThan(0), () => {
    lit.assign(sunlitNode(profile, point, sun).mul(facing));
  });
  return { seen: vec3(seen.y.mul(0.5).add(0.5), lit, seenShade), point };
}

export class Baseplate {
  readonly object = new THREE.Group();
  private readonly studs: THREE.InstancedMesh;
  private readonly ground: THREE.Mesh;
  private readonly studMaterial: THREE.MeshStandardNodeMaterial;
  private readonly groundMaterial: THREE.MeshStandardNodeMaterial;
  private readonly table: THREE.RenderTarget;
  private readonly baking: THREE.QuadMesh;
  private readonly bakingMaterial = new THREE.MeshBasicNodeMaterial();
  /** The distance of each instance from the studs' corner, nearest first, to draw only those the camera can still see up. */
  private readonly distances: number[];

  /** The debug view's hand-overs drawn over the ground, while it is on. */
  private handOvers: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial> | null = null;

  /** The paint's square's cell where the ground and its real studs are. */
  private readonly ring = uniform(new THREE.Vector2());

  constructor(kit: BrickKit, paint: GroundPaint, sunFrom: THREE.Vector3) {
    const sun = sunFrom.clone().normalize();
    const { stud, column, groundShade } = studOfPlate(kit.geometry("plate-1x1"));
    const colormap = kit.material.map;
    if (colormap === null) throw new Error("build together: the bricks have no colour map");
    const texcoord = stud.getAttribute("uv");
    const profile = measureStud(
      stud.getAttribute("position").array,
      stud.getAttribute("normal").array,
      Array.from({ length: texcoord.count }, (_, vertex) => texcoord.getY(vertex)),
    );

    // ---- The real studs ----------------------------------------------------------------

    // A stud's middle in the world, the same for each of its vertices, so it sinks whole and keeps its shape.
    const cell = floor(positionLocal.xz.div(STUD)).add(0.5).mul(STUD);
    const middle = modelWorldMatrix.mul(vec4(cell.x, 0, cell.y, 1)).xyz;
    const sunk = smoothstep(SINK_FROM, SINK_TO, middle.sub(cameraPosition).length()).mul(SINK_DEPTH);
    const painted = paintReader(paint, this.ring);
    this.studMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, side: THREE.FrontSide });
    this.studMaterial.positionNode = positionLocal.sub(vec3(0, sunk, 0));
    this.studMaterial.colorNode = Fn(() => {
      // In the ground's own space, the point drawn (sunk with its stud) and the camera.
      const at = positionWorld.sub(modelPosition).toVar();
      const eye = cameraPosition.sub(modelPosition).toVar();
      const d = normalize(at.sub(eye)).toVar();
      // A stud stands wholly inside its cell, so any point of it names the cell.
      const cell = floor(at.xz.div(STUD)).toVar();
      const sinking = vec3(cell.x.add(0.5).mul(STUD), 0, cell.y.add(0.5).mul(STUD)).sub(eye).length().greaterThan(SINK_FROM);
      // The ground draws its studs at its own plane's depth, so a sinking stud would be drawn over the drawn stud
      // round it, as a second, lower rim. A sinking stud is the drawn one lowered, and narrower at each height, so
      // all of it above the ground lies within the drawn one: only where the view meets no drawn stud first (an edge
      // pixel's middle, outside it) is the real one drawn, smoothing the edges as the real studs do, going down as it sinks.
      If(sinking.and(d.y.lessThan(-1e-4)), () => {
        const met = firstStud(profile, eye.add(d.mul(eye.y.div(d.y.negate()))), d, groundShade, MOST_CELLS);
        Discard(met.entered.greaterThan(0.5).and(met.point.sub(eye).length().lessThan(at.sub(eye).length().add(SEAM))));
      });
      return texture(colormap, uv()).rgb.mul(painted.cell(cell));
    })();

    const cells = cellsWithin(SINK_TO / STUD + 1);
    this.distances = cells.map((c) => c.distance);
    this.studs = new THREE.InstancedMesh(stud, this.studMaterial, cells.length);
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
      const traced = traceNode(profile, vec3(ground.x, 0, ground.y), d, sun, groundShade, TABLE_CELLS);
      return vec4(traced.seen, traced.point.y);
    })();
    this.baking = new THREE.QuadMesh(this.bakingMaterial);

    const sunAcross = new THREE.Vector2(sun.x, sun.z);
    const sunLevel = sunAcross.length();
    sunAcross.normalize();
    // What each pixel shows, as light adds it up: how far its normal faces the sky (as a normal's height), how much
    // of the sun it takes against what that normal would take, and its shade.
    const look = property("vec3", "studLook");
    // Where the pixel's surface is, in the ground's own space: the studs' surface the rays meet where they are drawn,
    // the ground's plane where they are averaged. A shadow falling on the studs is looked up there, as it is on a
    // real stud, so its edge lies on a drawn stud where it lies on the real one.
    const seenAt = property("vec3", "studSeenAt");
    this.groundMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
    this.groundMaterial.colorNode = Fn(() => {
      // Everything in the ground's own space, which follows the camera: small numbers, exact anywhere in a world.
      const ground = vec3(positionLocal.x, 0, positionLocal.z).toVar();
      const toGround = normalize(ground.sub(cameraPosition.sub(modelPosition))).toVar();
      const { stretch, short, perPixel } = footprint();
      const averaged = smoothstep(1 / DRAWN_PIXELS, 1 / AVERAGE_PIXELS, perPixel).toVar();

      const sine = clamp(toGround.y.negate(), LOWEST_SINE, 1);
      const across = fract(atan(toGround.z, toGround.x).div(2 * Math.PI)).add(0.5 / TABLE_ACROSS);
      const down = sqrt(sine.sub(LOWEST_SINE).div(1 - LOWEST_SINE)).mul(TABLE_DOWN - 1).add(0.5).div(TABLE_DOWN);
      const average = texture(this.table.texture, vec2(across, down)).level(float(TABLE_LEVEL));
      const sky = average.r.toVar();
      const sunTaken = average.g.toVar();
      const shade = average.b.toVar();
      seenAt.assign(ground);

      // Seen at a slant, a pixel stretches over several studs along the view: it takes several rays spread along
      // that stretch, as many as keep each a fraction of a stud from the next, so the rows don't shimmer.
      const taps = clamp(ceil(length(stretch).div(STUD).mul(TAPS_A_STUD)), 1, MOST_TAPS).toVar();
      const spread = (i: THREE.Node<"int">) => ground.add(vec3(stretch.x, 0, stretch.y).mul(float(i).add(0.5).div(taps).sub(0.5)));
      const color = vec3(0, 0, 0).toVar();
      If(averaged.greaterThan(0), () => {
        // The average's colours: the cells under each ray's share of the footprint, read where the rays meet the
        // field on the whole, which a grazing view puts well short of the plate.
        const rise = average.a.div(toGround.y.negate().max(LOWEST_SINE));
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
        Loop({ start: int(0), end: int(taps), type: "int", condition: "<" }, ({ i }: { i: THREE.Node<"int"> }) => {
          const traced = traceNode(profile, spread(i), toGround, sun, groundShade, MOST_CELLS);
          drawn.addAssign(traced.seen);
          drawnAt.addAssign(traced.point);
          // The cell of what the ray met: a stud's own, or the plate's between them.
          drawnColor.addAssign(painted.cell(floor(traced.point.xz.div(STUD))));
        });
        drawn.divAssign(taps);
        seenAt.assign(mix(drawnAt.div(taps), ground, averaged));
        sky.assign(mix(drawn.x, sky, averaged));
        sunTaken.assign(mix(drawn.y, sunTaken, averaged));
        shade.assign(mix(drawn.z, shade, averaged));
        color.assign(mix(drawnColor.div(taps), color, averaged));
      });

      // A normal facing the sky as much as the field does, turned toward the sun, so the sky fill lights it as the
      // field; the sun's light is then scaled to what the field takes.
      const height = sky.mul(2).sub(1);
      const facingMost = height.mul(sun.y).add(sqrt(max(float(0), float(1).sub(height.mul(height)))).mul(sunLevel));
      look.assign(vec3(height, sunTaken.div(max(facingMost, 1e-3)), shade));
      return texture(colormap, vec2(column, shade)).rgb.mul(color);
    })();
    this.groundMaterial.normalNode = Fn(() => {
      const height = look.x;
      const level = sqrt(max(float(0), float(1).sub(height.mul(height))));
      return transformNormalToView(vec3(level.mul(sunAcross.x), height, level.mul(sunAcross.y)));
    })();
    // The studs' own shadows are in the light the field takes; the real shadows of everything else fall on it too.
    // Three calls this with the shadow, though its type declarations give it no parameter.
    Object.assign(this.groundMaterial, { receivedShadowNode: Fn(([shadow]: [THREE.Node<"float">]) => shadow.mul(look.y)) });
    this.groundMaterial.receivedShadowPositionNode = seenAt.add(modelPosition);

    const plane = new THREE.PlaneGeometry(GROUND_REACH * 2, GROUND_REACH * 2).rotateX(-Math.PI / 2);
    this.ground = new THREE.Mesh(plane, this.groundMaterial);
    this.ground.receiveShadow = true;
    // Drawn after everything solid, so its studs are worked out only where nothing stands in front of it.
    this.ground.renderOrder = 1;

    this.object.add(this.ground, this.studs);
  }

  /** Works out the field's average look from every direction, once, before the ground is first drawn. */
  bake(renderer: THREE.WebGPURenderer): void {
    renderer.setRenderTarget(this.table);
    this.baking.render(renderer);
    renderer.setRenderTarget(null);
  }

  /**
   * The debug view of where the ground changes how it is drawn: the band where the real studs sink (green), and the
   * band where the drawn studs fade into their average (violet), each a faint fill between lines at its beginning
   * and end, worked out by the ground's own rules, pixel by pixel, so they lie exactly where the ground hands over.
   * Drawn over everything, as the shadow boxes' outlines are; made when shown and freed when hidden.
   */
  showHandOvers(show: boolean): void {
    if (!show) {
      if (this.handOvers === null) return;
      this.handOvers.removeFromParent();
      this.handOvers.material.dispose();
      this.handOvers = null;
      return;
    }
    if (this.handOvers !== null) return;
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false });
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
    // The ground's own plane, so a pixel's footprint is the ground's.
    this.handOvers = new THREE.Mesh(this.ground.geometry, material);
    this.handOvers.renderOrder = Number.MAX_SAFE_INTEGER;
    this.ground.add(this.handOvers);
  }

  /** Follows the camera by whole studs, drawing only the studs near enough to stand. */
  follow(camera: THREE.Camera): void {
    const at = camera.position;
    const x = Math.round(at.x / STUD) * STUD;
    const z = Math.round(at.z / STUD) * STUD;
    this.ground.position.set(x, 0, z);
    this.studs.position.set(x, 0, z);
    const wrap = (cell: number) => ((cell % RING) + RING) % RING;
    this.ring.value.set(wrap(Math.round(at.x / STUD)), wrap(Math.round(at.z / STUD)));
    // Only studs the camera is near enough to see standing are drawn: none from high above.
    const across = at.y < SINK_TO ? Math.sqrt(SINK_TO * SINK_TO - at.y * at.y) + STUD : 0;
    let count = 0;
    while (count < this.distances.length && this.distances[count] <= across) count += 1;
    this.studs.count = count;
    this.studs.visible = count > 0;
  }

  dispose(): void {
    this.showHandOvers(false);
    this.object.removeFromParent();
    this.studs.geometry.dispose();
    this.studs.dispose();
    this.ground.geometry.dispose();
    this.studMaterial.dispose();
    this.groundMaterial.dispose();
    this.table.dispose();
    this.bakingMaterial.dispose();
  }
}
