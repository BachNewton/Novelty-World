import * as THREE from "three/webgpu";
import { Fn, cameraProjectionMatrix, cross, dot, float, floor, fract, fwidth, length, max, mix, modelViewMatrix, normalize, positionLocal, select, smoothstep, sqrt, uniform, vec3, vec4 } from "three/tsl";
import type { Lighting, Rgb } from "./time-of-day";

/**
 * The sky, behind everything, on the far plane: its colour from the horizon up, the sun's disc by day, and by night the moon in its
 * phase among the stars. Plain shapes, as the game's look is: a crisp disc each, and stars as points.
 */

/** How wide each disc is, as its radius in radians: bigger than the real ones, so they read as shapes. */
const SUN_RADIUS = 2.6 * (Math.PI / 180);
const MOON_RADIUS = 2.2 * (Math.PI / 180);
/** How far up the sky its colour turns from the horizon's to the top's, as the height of a direction. */
const GRADIENT_HEIGHT = 0.5;
/** The stars: how finely the sky is cut into cells, each holding a star or none, how few hold one, and a star's size in pixels. */
const STAR_CELLS = 260;
const STAR_SHARE = 0.006;
const STAR_PIXELS = 1.2;
/** The moon's face, lit and in the earth's shadow, over the sky behind it. */
const MOON_LIT = "#f4f1e4";
const MOON_DARK = 0.12;

/** Sets a colour from sRGB parts. */
export const setSrgb = (into: THREE.Color, color: Rgb) => into.setRGB(color.r, color.g, color.b, THREE.SRGBColorSpace);

/** A cell's star, from its corner: a number from 0 to 1 and a place within it, both fixed by the cell. */
const hash = (p: THREE.Node<"vec3">) => {
  const q = fract(p.mul(vec3(0.1031, 0.103, 0.0973))).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(vec3(q.x.add(q.y).mul(q.z), q.x.add(q.z).mul(q.y), q.y.add(q.z).mul(q.x)));
};

export class Sky {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicNodeMaterial>;
  private readonly zenith = uniform(new THREE.Color());
  private readonly horizon = uniform(new THREE.Color());
  private readonly sun = uniform(new THREE.Vector3());
  private readonly sunColor = uniform(new THREE.Color());
  private readonly moon = uniform(new THREE.Vector3());
  /** Where the moon's light comes from, across its face (x) and toward the viewer (z), from its phase. */
  private readonly moonLight = uniform(new THREE.Vector3());
  private readonly stars = uniform(0);

  constructor() {
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    // Its colours are the sky's as chosen: no tone mapping, as the plain colour it clears to has none.
    material.toneMapped = false;
    // Round the camera, whatever its place, on the far plane: turned with the view but never moved by it.
    material.vertexNode = Fn(() => {
      const clip = cameraProjectionMatrix.mul(vec4(modelViewMatrix.mul(vec4(positionLocal, 0)).xyz, 1)).toVar();
      clip.z.assign(clip.w);
      return clip;
    })();
    const lit = new THREE.Color(MOON_LIT);
    const moonLit = vec3(lit.r, lit.g, lit.b);
    material.colorNode = Fn(() => {
      const d = normalize(positionLocal).toVar();
      const up = smoothstep(0, GRADIENT_HEIGHT, max(d.y, 0));
      const sky = mix(this.horizon.rgb, this.zenith.rgb, up).toVar();
      const color = vec3(sky).toVar();
      const pixel = length(fwidth(d)).toVar();

      // The stars: a point in some of the cells the sky is cut into, fading in with the night.
      const at = d.mul(STAR_CELLS);
      const cell = floor(at);
      const star = hash(cell).toVar();
      const place = cell.add(star.yzx.mul(0.6).add(0.2));
      const off = length(at.sub(place)).div(STAR_CELLS);
      const shines = select(star.x.lessThan(STAR_SHARE), float(1), float(0));
      const point = float(1).sub(smoothstep(pixel.mul(STAR_PIXELS * 0.5), pixel.mul(STAR_PIXELS), off));
      color.assign(mix(color, vec3(1, 1, 1), point.mul(shines).mul(this.stars).mul(star.z.mul(0.6).add(0.4))));

      // The sun's disc, crisp at its edge.
      const fromSun = length(d.sub(this.sun));
      color.assign(mix(color, this.sunColor.rgb, float(1).sub(smoothstep(pixel.negate().add(SUN_RADIUS), SUN_RADIUS, fromSun)).mul(smoothstep(-0.02, 0, this.sun.y))));

      // The moon: its face as a ball lit from where its phase puts the sun, hiding the stars behind it, its dark side too.
      const m = vec3(this.moon).toVar();
      const across = normalize(cross(m, vec3(0, 1, 0))).toVar();
      const upFace = cross(across, m);
      const face = vec3(dot(d, across), dot(d, upFace), 0).div(Math.sin(MOON_RADIUS)).toVar();
      const onFace = dot(face.xy, face.xy);
      const normal = vec3(face.x, face.y, sqrt(max(float(1).sub(onFace), 0)));
      const lit = smoothstep(-0.04, 0.04, dot(normal, this.moonLight));
      const disc = float(1).sub(smoothstep(float(1).sub(pixel.mul(2).div(MOON_RADIUS)), 1, onFace)).mul(select(dot(d, m).greaterThan(0), float(1), float(0)));
      const moonFace = mix(sky.mul(1 - MOON_DARK).add(MOON_DARK * 0.35), moonLit, lit);
      color.assign(mix(color, moonFace, disc.mul(smoothstep(-0.02, 0, m.y))));
      return color;
    })();
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material);
    this.mesh.frustumCulled = false;
    // On the far plane, drawn after everything solid (the ground among it), so only the pixels nothing covers are shaded.
    this.mesh.renderOrder = 2;
    this.mesh.raycast = () => undefined;
  }

  /** Turns the sky to a moment's light. */
  update(lighting: Lighting): void {
    setSrgb(this.zenith.value, lighting.zenith);
    setSrgb(this.horizon.value, lighting.horizon);
    setSrgb(this.sunColor.value, lighting.sunColor);
    this.sun.value.set(lighting.sun.x, lighting.sun.y, lighting.sun.z);
    this.moon.value.set(lighting.moon.x, lighting.moon.y, lighting.moon.z);
    const angle = 2 * Math.PI * lighting.phase;
    this.moonLight.value.set(Math.sin(angle), 0, -Math.cos(angle));
    this.stars.value = lighting.stars;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
