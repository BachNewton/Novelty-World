import * as THREE from "three/webgpu";
import { Break, Fn, If, Loop, atan, ceil, clamp, dot, float, floor, fract, int, length, max, select, texture, uv, vec3, vec4 } from "three/tsl";
import { STUD } from "../building/grid";
import type { StudProfile } from "./stud-field";
import { ABOVE_TOPS, counted, studFace, uncounted, sunlitNode, type Field, type FloatNode, type Tracer, type Vec3Node } from "./baseplate";

/**
 * Two cheaper stand-ins for the ground's traced studs, for comparing cost and look (`?ground=parallax` and
 * `?ground=normals`): both read the stud's height over its cell from a texture rather than tracing its planes.
 *
 * - Parallax occlusion: each pixel's ray steps down through the studs' height a quarter of a stud at a time, reading
 *   the height at each step, and refines the step it first passes under; the stud's own shadow is a few steps toward
 *   the sun. It writes the depth of what it meets, as the traced studs do.
 * - A normal map: no ray at all. The plate is flat, and each pixel takes the normal and shade of the stud's top or
 *   bevel under it, and the studs' shadows from the traced test toward the sun. It writes the plane's depth.
 */

/** Texels across one stud's cell in the height map. */
const CELL_TEXELS = 128;
/** Steps a stud's width the parallax search takes, and toward the sun. */
const STEPS_A_STUD = 4;
const SUN_STEPS_A_STUD = 8;
/** Halvings of the step the parallax search first passes under the field in. */
const REFINE = 4;
const MOST_SUN_STEPS = 6;

/** The stud's height over its cell, the cell's middle at the texture's: the plate 0, the side straight up, the bevel and the top. */
export function heightMap(profile: StudProfile): THREE.DataTexture {
  const { sides, corner, radius, shoulder, top, topRadius } = profile;
  const half = Math.PI / sides;
  const apothem = radius * Math.cos(half);
  const lean = ((topRadius - radius) * Math.cos(half)) / (top - shoulder);
  const data = new Uint16Array(CELL_TEXELS * CELL_TEXELS);
  for (let j = 0; j < CELL_TEXELS; j++) {
    for (let i = 0; i < CELL_TEXELS; i++) {
      const x = ((i + 0.5) / CELL_TEXELS - 0.5) * STUD;
      const z = ((j + 0.5) / CELL_TEXELS - 0.5) * STUD;
      let out = -Infinity;
      for (let k = 0; k < sides; k++) {
        const facing = corner + half * (2 * k + 1);
        out = Math.max(out, x * Math.cos(facing) + z * Math.sin(facing));
      }
      const height = out > apothem ? 0 : Math.min(top, shoulder + (out - apothem) / lean);
      data[j * CELL_TEXELS + i] = THREE.DataUtils.toHalfFloat(height);
    }
  }
  const map = new THREE.DataTexture(data, CELL_TEXELS, CELL_TEXELS, THREE.RedFormat, THREE.HalfFloatType);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  map.needsUpdate = true;
  return map;
}

/** Texels across one stud's cell in the map of where the sun reaches the field seen from above. */
const SUN_TEXELS = 512;

/**
 * Where the sun reaches the field's surface as seen from above (the plate, and the studs' tops and bevels), over one
 * stud's cell, worked out by the traced test toward the sun each time the light turns, so a pixel of a stand-in that
 * sees the field from above reads it with one texture read. Read nearest, so its edges are as hard as the traced
 * test's, cut at its texels.
 */
export class SunOverCell {
  private readonly target = new THREE.RenderTarget(SUN_TEXELS, SUN_TEXELS, { depthBuffer: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  private readonly material = new THREE.MeshBasicNodeMaterial();
  private readonly quad: THREE.QuadMesh;

  constructor(field: Field, heights: THREE.DataTexture) {
    this.material.fragmentNode = Fn(() => {
      uncounted();
      const at = uv().mul(STUD).toVar();
      // A hair above the surface the height map gives, which its filtering can put a hair inside a stud.
      const point = vec3(at.x, heightAt(heights, at).add(4e-3), at.y);
      return vec4(vec3(sunlitNode(field, point)), 1);
    })();
    this.quad = new THREE.QuadMesh(this.material);
  }

  bake(renderer: THREE.WebGPURenderer): void {
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
  }

  /** Whether the sun reaches the field's surface over a point of the ground's own space, seen from above. */
  at(xz: THREE.Node<"vec2">): FloatNode {
    return texture(this.target.texture, xz.div(STUD)).level(float(0)).r;
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
  }
}

/** The height of the field at a point of the ground's own space. */
function heightAt(heights: THREE.DataTexture, xz: THREE.Node<"vec2">): FloatNode {
  return texture(heights, xz.div(STUD)).level(float(0)).r;
}

/**
 * What a point `p` (in the ground's own space) of the field shows, from where the height map says it lies: the
 * plate, the stud's top, its bevel or its side; its normal, shade and whether it is a stud's.
 */
function surfaceAt(field: Field, p: Vec3Node) {
  const { profile, groundShade } = field;
  const { sides, corner, shoulder, top } = profile;
  const normal = vec3(0, 1, 0).toVar();
  const shade = float(groundShade).toVar();
  const onStud = p.y.greaterThan(1e-3);
  If(onStud, () => {
    shade.assign(profile.topShade);
    If(p.y.lessThan(top - 1e-3), () => {
      const local = p.xz.sub(floor(p.xz.div(STUD)).add(0.5).mul(STUD)).toVar();
      const round = fract(atan(local.y, local.x).sub(corner).div(2 * Math.PI)).mul(sides);
      const k = floor(round);
      const face = select(p.y.lessThan(shoulder), k, k.add(sides));
      studFace(profile, vec3(local.x, p.y, local.y), face, normal, shade);
    });
  });
  return { normal, shade, entered: select(onStud, float(1), float(0)) };
}

/** Whether the sun reaches a point of the field, by a few steps toward it through the height map, each in the middle of its stretch. */
function sunlitByHeights(field: Field, heights: THREE.DataTexture, point: Vec3Node, normal: Vec3Node): FloatNode {
  const light = field.light;
  const from = point.add(normal.mul(1e-2)).toVar();
  const rise = max(float(field.profile.top).sub(from.y), 0).mul(light.perUp).toVar();
  const steps = clamp(ceil(rise.mul(light.level).mul(SUN_STEPS_A_STUD / STUD)), 2, MOST_SUN_STEPS).toVar();
  const lit = float(1).toVar();
  const last = int(steps).add(int(1)).toVar();
  Loop({ start: int(1), end: last, type: "int", condition: "<" }, ({ i }: { i: THREE.Node<"int"> }) => {
    counted("sun");
    const at = from.add(light.direction.mul(rise.mul(float(i).sub(0.5)).div(steps)));
    If(at.y.lessThan(heightAt(heights, at.xz)), () => {
      lit.assign(0);
      Break();
    });
  });
  return lit;
}

/** Where a ray `d` (pointing down) that would meet the bare ground at `ground` first passes under the height map, crossing up to `cells` cells. */
function search(field: Field, heights: THREE.DataTexture, ground: Vec3Node, d: Vec3Node, cells: number) {
  const span = float(field.profile.top + ABOVE_TOPS).div(d.y.negate()).toVar();
  const from = ground.sub(d.mul(span)).toVar();
  const run = span.mul(length(d.xz));
  const steps = clamp(ceil(run.mul(STEPS_A_STUD / STUD)), 4, cells * STEPS_A_STUD).toVar();
  const step = span.div(steps).toVar();
  const t = span.toVar();
  const above = float(ABOVE_TOPS).toVar();
  const last = int(steps).add(int(1)).toVar();
  Loop({ start: int(1), end: last, type: "int", condition: "<" }, ({ i }: { i: THREE.Node<"int"> }) => {
    counted("steps");
    const at = float(i).mul(step);
    const p = from.add(d.mul(at));
    const below = p.y.sub(heightAt(heights, p.xz)).toVar();
    If(below.lessThanEqual(0), () => {
      // Between the step above the field and this one below it: halved a few times, then where the two heights' line
      // crosses the ray's.
      const high = at.sub(step).toVar();
      const low = at.toVar();
      const highBelow = above.toVar();
      const lowBelow = below.toVar();
      for (let k = 0; k < REFINE; k++) {
        const middle = high.add(low).mul(0.5);
        const q = from.add(d.mul(middle));
        const there = q.y.sub(heightAt(heights, q.xz)).toVar();
        If(there.lessThanEqual(0), () => {
          low.assign(middle);
          lowBelow.assign(there);
        }).Else(() => {
          high.assign(middle);
          highBelow.assign(there);
        });
      }
      t.assign(low.sub(low.sub(high).mul(lowBelow.negate()).div(highBelow.sub(lowBelow))));
      Break();
    });
    above.assign(below);
  });
  const point = from.add(d.mul(t)).toVar();
  point.y.assign(max(point.y, 0));
  return point;
}

/** The parallax-occlusion stand-in: a coarse search of the height map, writing the depth of what it meets. */
export function parallaxTracer(field: Field, heights: THREE.DataTexture): Tracer {
  return {
    standsUp: true,
    first: (ground, d) => {
      const point = search(field, heights, ground, d, 12);
      return { point, entered: select(point.y.greaterThan(1e-3), float(1), float(0)) };
    },
    trace: (ground, d, cells) => {
      const point = search(field, heights, ground, d, cells);
      const { normal, shade, entered } = surfaceAt(field, point);
      const facing = dot(normal, field.light.direction).toVar();
      const lit = float(0).toVar();
      If(facing.greaterThan(0), () => {
        lit.assign(sunlitByHeights(field, heights, point, normal).mul(facing));
      });
      return { seen: vec3(normal.y.mul(0.5).add(0.5), lit, shade), point, entered };
    },
  };
}

/** The normal-map stand-in: no ray, the plate's own point with the stud's normal over it, and the studs' shadows as the traced test baked them. */
export function normalsTracer(field: Field, heights: THREE.DataTexture, sun: SunOverCell): Tracer {
  return {
    standsUp: false,
    first: null,
    trace: (ground) => {
      const point = vec3(ground.x, heightAt(heights, ground.xz), ground.z).toVar();
      const { normal, shade, entered } = surfaceAt(field, point);
      const facing = dot(normal, field.light.direction).toVar();
      const lit = float(0).toVar();
      If(facing.greaterThan(0), () => {
        lit.assign(sun.at(ground.xz).mul(facing));
      });
      return { seen: vec3(normal.y.mul(0.5).add(0.5), lit, shade), point, entered };
    },
  };
}

