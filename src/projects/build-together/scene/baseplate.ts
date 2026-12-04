import * as THREE from "three/webgpu";
import {
  Break,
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
  float,
  floor,
  fract,
  int,
  length,
  max,
  min,
  mix,
  modelPosition,
  modelWorldMatrix,
  normalize,
  positionLocal,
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
 *   the studs' height, cell by cell, to the first stud it enters (measured from the kit's model: its side, bevel and
 *   top, with the model's own normals and shades, a hair inside it), and the sun's ray from there, so it shows what
 *   a real stud would, sides and shadow and all, from any angle. A real stud standing hides the drawn one inside it,
 *   and sinking uncovers it, so the change is never seen. The studs' shadows are always the drawn ones, near and
 *   far alike, crisp and round; the real studs cast none.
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

type Vec3Node = THREE.Node<"vec3">;
type FloatNode = THREE.Node<"float">;

/**
 * The shader's half of the field, as `stud-field.ts` traces it: a ray entering one stud standing at the origin.
 * Returns where it first enters (`NONE` where it doesn't), past `after`, with the normal and shade there.
 */
function enterStud(profile: StudProfile, o: Vec3Node, d: Vec3Node, after: number) {
  const { radius, shoulder, top, topRadius } = profile;
  const best = float(NONE).toVar();
  const normal = vec3(0, 1, 0).toVar();
  const shade = float(0).toVar();
  const offer = (t: FloatNode, n: Vec3Node, s: FloatNode, valid: THREE.Node<"bool">) => {
    If(valid.and(t.greaterThanEqual(after)).and(dot(n, d).lessThan(0)).and(t.lessThan(best)), () => {
      best.assign(t);
      normal.assign(n);
      shade.assign(s);
    });
  };
  const round = (p: Vec3Node, from: RingNormal, to: RingNormal, f: FloatNode) => {
    const out = mix(float(from.out), float(to.out), f);
    const up = mix(float(from.up), float(to.up), f);
    return normalize(vec3(p.xz.div(length(p.xz)).mul(out).x, up, p.xz.div(length(p.xz)).mul(out).y));
  };

  const tTop = float(top).sub(o.y).div(d.y).toVar();
  const atTop = o.add(d.mul(tTop)).toVar();
  offer(tTop, vec3(0, 1, 0), float(profile.topShade), dot(atTop.xz, atTop.xz).lessThanEqual(topRadius * topRadius));

  const a = dot(d.xz, d.xz).toVar();
  const b = dot(o.xz, d.xz).toVar();
  const disc = b.mul(b).sub(a.mul(dot(o.xz, o.xz).sub(radius * radius))).toVar();
  If(disc.greaterThanEqual(0).and(a.greaterThan(1e-12)), () => {
    for (const sign of [-1, 1]) {
      const t = b.negate().add(sqrt(disc).mul(sign)).div(a).toVar();
      const p = o.add(d.mul(t)).toVar();
      const f = p.y.div(shoulder);
      offer(t, round(p, profile.baseNormal, profile.shoulderNormal, f), mix(float(profile.baseShade), float(profile.shoulderShade), f), p.y.greaterThanEqual(0).and(p.y.lessThanEqual(shoulder)));
    }
  });

  // The bevel: a cone whose radius runs from the side's at the shoulder to the top's.
  const slope = (topRadius - radius) / (top - shoulder);
  const r0 = o.y.sub(shoulder).mul(slope).add(radius).toVar();
  const rd = d.y.mul(slope).toVar();
  const ca = a.sub(rd.mul(rd)).toVar();
  const cb = b.sub(r0.mul(rd)).toVar();
  const cc = dot(o.xz, o.xz).sub(r0.mul(r0)).toVar();
  const coneDisc = cb.mul(cb).sub(ca.mul(cc)).toVar();
  If(coneDisc.greaterThanEqual(0), () => {
    // The roots in the form that stays exact when the cone's square term all but vanishes.
    const q = cb.add(select(cb.greaterThanEqual(0), sqrt(coneDisc), sqrt(coneDisc).negate())).negate().toVar();
    const safeQ = select(abs(q).lessThan(1e-12), float(1e-12), q);
    const safeA = select(abs(ca).lessThan(1e-12), float(1e-12), ca);
    for (const t of [q.div(safeA), cc.div(safeQ)]) {
      const at = t.toVar();
      const p = o.add(d.mul(at)).toVar();
      const f = p.y.sub(shoulder).div(top - shoulder);
      const valid = p.y.greaterThanEqual(shoulder).and(p.y.lessThanEqual(top)).and(r0.add(at.mul(rd)).greaterThanEqual(0));
      offer(at, round(p, profile.shoulderNormal, profile.edgeNormal, f), mix(float(profile.shoulderShade), float(profile.topShade), f), valid);
    }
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
 * What a ray `d` (pointing down) that would meet the bare ground at `ground` sees, as `stud-field.ts` traces it: sky,
 * sun, shade; and the point it sees, where a shadow falling on it is looked up.
 */
function traceNode(profile: StudProfile, ground: Vec3Node, d: Vec3Node, sun: THREE.Vector3, groundShade: number, cells: number): { seen: Vec3Node; point: Vec3Node } {
  const span = float(profile.top).div(d.y.negate()).toVar();
  const from = ground.sub(d.mul(span)).toVar();
  const step = vec2(select(d.x.greaterThanEqual(0), 1, -1), select(d.z.greaterThanEqual(0), 1, -1)).toVar();
  // A ray straight along a row never crosses into the next row: a tiny step toward it stands in for none.
  const safe = vec2(select(abs(d.x).lessThan(1e-6), step.x.mul(1e-6), d.x), select(abs(d.z).lessThan(1e-6), step.y.mul(1e-6), d.z)).toVar();
  const at = vec2(floor(from.xz.div(STUD))).toVar();
  const next = at.add(step.mul(0.5).add(0.5)).mul(STUD).sub(from.xz).div(safe).toVar();
  const delta = vec2(STUD, STUD).div(abs(safe)).toVar();
  const seen = vec3(0, 1, 0).toVar();
  const seenShade = float(groundShade).toVar();
  const point = ground.toVar();
  Loop(cells, () => {
    const hit = enterStud(profile, from.sub(studAt(at)), d, 0);
    If(hit.t.lessThanEqual(span), () => {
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
    // A stud stands wholly inside its cell, so any point of it names the cell.
    this.studMaterial.colorNode = texture(colormap, uv()).rgb.mul(painted.cell(floor(positionLocal.xz.div(STUD))));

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
      // How the pixel's footprint lies on the ground: its longer side, and how many studs it covers, by area.
      const acrossX = dFdx(positionLocal.xz).toVar();
      const acrossY = dFdy(positionLocal.xz).toVar();
      const stretch = select(length(acrossX).greaterThan(length(acrossY)), acrossX, acrossY).toVar();
      const perPixel = sqrt(abs(acrossX.x.mul(acrossY.y).sub(acrossX.y.mul(acrossY.x)))).div(STUD);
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
        const short = select(length(acrossX).greaterThan(length(acrossY)), acrossY, acrossX);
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
