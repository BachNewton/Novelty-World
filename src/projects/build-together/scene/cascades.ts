import * as THREE from "three/webgpu";
import { Fn, abs, cameraPosition, clamp, cross, dFdx, dFdy, dot, float, lightShadowMatrix, max, min, mix, normalize, positionWorld, select, shadow, shadowPositionWorld, sqrt, uniform, vec4 } from "three/tsl";

/**
 * How far, in texels of the map looked up, a point's depth is pushed before it is compared. The map holds only the
 * faces turned from the sun (the models are closed), so a face turned to it never meets itself there, only what
 * stands behind it: pushed away from the sun by `TOWARD` texels, every shadow reaches the foot of whatever casts it,
 * where a texel's depth, taken at its middle, can lie up to that far past the foot. A face turned away, or so nearly
 * edge-on that the face behind it is a hair away, compares with itself and is pulled toward the sun by `AWAY` texels
 * and `AWAY_SLOPE` for each unit its depth falls across a texel, so it never speckles with its own shadow.
 */
const TOWARD = 1.5;
const AWAY = 1;
const AWAY_SLOPE = 2;
/** How squarely a face meets the sun (the cosine) to count as turned to it; the steepest slope a face is allowed. */
const SQUARELY = 0.25;
const STEEPEST = 20;

// Three's declarations leave the kind of a shadow's value, and of the point it is looked up at, unknown.
const shadowValue = (node: THREE.Node) => node as unknown as THREE.Node<"float">;
const lookedUpAt = shadowPositionWorld as unknown as THREE.Node<"vec3">;

/**
 * The sun's shadow in levels of detail: boxes nested round one point, each with a shadow map of its own, so its
 * texels are smallest in the nearest box and grow, box by box, with the distance at which the screen shows less.
 * A point takes the smallest box it is in; across the outer part of each box it blends into the next, and the
 * last fades to no shadow, so no box's edge is ever seen as a line.
 *
 * Each box's camera is a light of its own, never in the scene (only its shadow is wanted); the stage places them.
 * Every map is sampled for every pixel, blended by weights, never chosen in a branch: a depth comparison is
 * sampled only in uniform control flow, and an unchosen map costs one comparison.
 */
export class CascadedShadow extends THREE.ShadowBaseNode {
  private readonly maps: THREE.ShadowNode[];

  /**
   * `toSun`, the sun's direction, read as it changes; `boxes`, smallest first, each a light whose shadow camera is its
   * box; `blend`, the part of each box's half-width, at its edge, over which it hands over to the next.
   */
  constructor(
    sun: THREE.DirectionalLight,
    toSun: THREE.Vector3,
    private readonly boxes: readonly THREE.DirectionalLight[],
    private readonly blend: number,
  ) {
    super(sun);
    // The stage places the boxes before the frame is drawn: nothing is left to do as it draws.
    this.updateBeforeType = THREE.NodeUpdateType.NONE;
    // The face itself, as the map holds it, not the smooth normal the light shades it by: turned toward the camera,
    // since only faces seen are drawn, and against the sun.
    const face = normalize(cross(dFdx(positionWorld), dFdy(positionWorld)));
    const seen = select(dot(face, cameraPosition.sub(positionWorld)).lessThan(0), float(-1), float(1));
    const facing = dot(face, uniform(toSun)).mul(seen).toVar();
    const slope = min(sqrt(max(float(1).sub(facing.mul(facing)), 0)).div(max(abs(facing), 1e-3)), STEEPEST);
    const texels = select(facing.greaterThan(SQUARELY), float(TOWARD), slope.mul(AWAY_SLOPE).add(AWAY).negate());
    for (const box of boxes) {
      const camera = box.shadow.camera;
      const texel = (camera.right - camera.left) / box.shadow.mapSize.x;
      // In the map's depth, which runs from its near plane to its far one. Three's declarations don't name it.
      Object.assign(box.shadow, { biasNode: texels.mul(texel / (camera.far - camera.near)) });
    }
    this.maps = boxes.map((box) => shadow(box, box.shadow));
  }

  setup(builder: THREE.NodeBuilder): THREE.Node {
    // A material that reworks the shadow it receives (the ground) has each map hand it its shadow reworked; where no
    // box reaches, it is handed full light reworked the same way. Not every material drawn is a node material, and
    // three calls the hook with the shadow, though its type declarations give it no parameter.
    const received: ((shadow: THREE.Node<"float">) => THREE.Node) | null = (builder.material as Partial<THREE.NodeMaterial>).receivedShadowNode ?? null;
    const beyond = received === null ? float(1) : shadowValue(received(float(1)));
    return Fn(() => {
      this.setupShadowPosition(builder);
      let shadowed: THREE.Node<"float"> = beyond;
      for (let i = this.boxes.length - 1; i >= 0; i--) {
        // Where the point lies across the box: 0 at its middle, 1 at its edge, the larger of its two directions.
        const across = lightShadowMatrix(this.boxes[i]).mul(vec4(lookedUpAt, 1)).xy;
        const out = max(abs(across.x.sub(0.5)), abs(across.y.sub(0.5))).mul(2);
        const handOver = clamp(out.sub(1 - this.blend).div(this.blend), 0, 1);
        shadowed = mix(shadowValue(this.maps[i]), shadowed, handOver);
      }
      return shadowed;
    })();
  }

  dispose(): void {
    for (const map of this.maps) map.dispose();
    super.dispose();
  }
}
