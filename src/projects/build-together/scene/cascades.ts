import * as THREE from "three/webgpu";
import { Fn, abs, cameraPosition, clamp, cross, depth, dFdx, dFdy, diffuseColor, dot, float, frontFacing, lightShadowMatrix, max, min, mix, normalWorld, normalize, positionWorld, select, shadow, shadowPositionWorld, sqrt, texture, uniform, vec2, vec3, vec4 } from "three/tsl";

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
// Nor the kind of the light a tint map passes, which its own setup gives.
const tintValue = (node: THREE.Node) => node as unknown as THREE.Node<"vec3">;
const middle = new THREE.Vector3();

/** The layer of what is see-through: drawn by the view's camera, and into the sun's tint maps but never its depth maps. */
export const SEE_THROUGH_LAYER = 2;

/**
 * How long a box keeps its tint map once no see-through brick is in it, in ms: walking along a box's edge with glass
 * just past it doesn't allocate and free the map over and over.
 */
const TINT_KEPT_MS = 5000;

/** Materials that take no tint from the tint maps: see-through ones, which would tint themselves (below). */
const untinted = new WeakSet<THREE.Material>();

/** A see-through material takes the sun's shadows from what is solid, and no tint, not even from other see-through bricks. */
export function takesNoTint(material: THREE.Material): void {
  untinted.add(material);
}

/**
 * The light that passes through see-through bricks to a point, for one box of the sun's shadow: a map of its own,
 * drawn from the box's own camera so its texels lie on the depth map's, of only what is on the see-through layer.
 * Each texel holds the product of the colours of every see-through brick its ray passes through (each brick once,
 * on the face where the ray leaves it), so light through red glass and then blue is red times blue, and the depth
 * where the ray first enters one, nearest the sun. Both are order-independent, multiplying and taking the least, so
 * no brick is ever sorted. A point deeper than that, behind see-through bricks from the sun, takes their colour; a
 * point in front of them takes full light. The map holds no solid brick: a point behind both is in the depth map's
 * shadow, which the tint multiplies, so nothing solid lets tinted light through.
 *
 * The depth is the entry's, not the exit's, so what stands inside a see-through brick's box (the studs of the brick
 * under it) is behind it. A see-through brick's own faces meet their own entry, so its material takes no tint.
 */
class TintShadow extends THREE.ShadowNode {
  declare shadow: THREE.DirectionalLightShadow;
  declare shadowMap: THREE.RenderTarget;
  private readonly pass = new THREE.NodeMaterial();
  private tint: THREE.Node<"vec3"> | null = null;
  /** Off, the map isn't drawn and holds a single texel, and every point takes full light from it. */
  private readonly on = uniform(false);
  /** When a see-through brick was last in the box, in ms. */
  private seenAt = -Infinity;

  constructor(
    box: THREE.DirectionalLight,
    /** The push of a point's depth, as the box's depth map takes it. */
    private readonly bias: THREE.Node<"float">,
  ) {
    const tints = box.shadow.clone();
    tints.camera.layers.set(SEE_THROUGH_LAYER);
    super(box, tints);
    // Half floats: a depth needs more than a byte, and a product of colours blends in them on every GPU this reaches.
    // A texel until it is first drawn, when three sizes it to the map's (`renderShadow`).
    this.shadowMap = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.shadowMap.texture.name = "TintMap";
    this.shadowMap.texture.minFilter = THREE.NearestFilter;
    this.shadowMap.texture.magFilter = THREE.NearestFilter;
    this.shadowMap.texture.generateMipmaps = false;
    this.shadow.map = this.shadowMap;
    // Three reads these to give the pass the caster's own colour node (`castShadowNode`) and its shadow side.
    Object.assign(this.pass, { isShadowPassMaterial: true, name: "Tint", fog: false });
    // Colours multiply and depths take the least, whatever order the bricks come in, so none is depth-tested.
    Object.assign(this.pass, {
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      blendEquationAlpha: THREE.MinEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
      // Both sides in one draw: the entry is a face turned to the sun, the colour is the face turned away's.
      forceSinglePass: true,
    });
    this.pass.outputNode = vec4(select(frontFacing, vec3(1), diffuseColor.rgb), depth);
  }

  /** Whether the map is held and drawn this frame. */
  get held(): boolean {
    return this.on.value;
  }

  getShadowMaterial(): THREE.NodeMaterial {
    return this.pass;
  }

  setup(builder: THREE.NodeBuilder): THREE.Node<"vec3"> {
    this.tint ??= this.setupTint(builder);
    return this.tint;
  }

  private setupTint(builder: THREE.NodeBuilder): THREE.Node<"vec3"> {
    const { camera } = this.shadow;
    if (builder.camera === null) throw new Error("build together: a tint map built with no camera");
    camera.coordinateSystem = builder.camera.coordinateSystem;
    camera.updateProjectionMatrix();
    // Looked up where the depth map is, by the box's own matrix, its camera and this one's being one.
    const at = lightShadowMatrix(this.light).mul(vec4(lookedUpAt.add(normalWorld.mul(float(this.shadow.normalBias))), 1)).xyz;
    const passed = texture(this.shadowMap.texture, vec2(at.x, at.y.oneMinus())).level(float(0));
    return select(this.on.and(at.z.add(this.bias).greaterThan(passed.a)), passed.rgb, vec3(1));
  }

  /**
   * Keeps the map while see-through bricks (`seeThrough`, their bounds) are in the box, and for a while after;
   * otherwise frees it to a single texel. `now` in ms. Whether the map is taken up or freed this frame, either of
   * which makes it a new texture.
   */
  keep(seeThrough: readonly THREE.Sphere[], now: number): boolean {
    const { camera } = this.shadow;
    this.shadow.updateMatrices(this.light);
    const inBox = seeThrough.some((bounds) => {
      const across = middle.copy(bounds.center).applyMatrix4(camera.matrixWorldInverse);
      return Math.abs(across.x) <= camera.right + bounds.radius && Math.abs(across.y) <= camera.top + bounds.radius;
    });
    if (inBox) this.seenAt = now;
    const kept = now - this.seenAt < TINT_KEPT_MS;
    // Taken up, it is sized to the map's as it is first drawn (`renderShadow`).
    if (!kept && this.on.value) this.shadowMap.setSize(1, 1);
    const changed = kept !== this.on.value;
    this.on.value = kept;
    return changed;
  }

  updateBefore(frame: THREE.NodeFrame): boolean | undefined {
    return this.on.value ? super.updateBefore(frame) : undefined;
  }

  /** The map starts each frame as full light, at the far end of the box: white, and the greatest depth. */
  renderShadow(frame: THREE.NodeFrame): void {
    const { renderer } = frame;
    if (renderer === null) throw new Error("build together: a tint map drawn with no renderer");
    renderer.setClearColor(0xffffff, 1);
    // This pass is the one light passes through (three's "transmitted" shadow, which it asks for wherever a caster
    // gives its colour); the depth maps, built with it off, never sample a colour.
    const transmitted = renderer.shadowMap.transmitted;
    renderer.shadowMap.transmitted = true;
    // Three's declarations leave out the shadow node's own pass, which this one only starts white.
    (THREE.ShadowNode.prototype as unknown as { renderShadow(this: THREE.ShadowNode, frame: THREE.NodeFrame): void }).renderShadow.call(this, frame);
    renderer.shadowMap.transmitted = transmitted;
  }

  dispose(): void {
    this.pass.dispose();
    this.shadowMap.dispose();
    super.dispose();
  }
}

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
  private readonly tints: TintShadow[];

  /**
   * `toSun`, the sun's direction, read as it changes; `boxes`, smallest first, each a light whose shadow camera is its
   * box; `blend`, the part of each box's half-width, at its edge, over which it hands over to the next.
   */
  constructor(
    private readonly sun: THREE.DirectionalLight,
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
    this.tints = boxes.map((box) => {
      const camera = box.shadow.camera;
      const texel = (camera.right - camera.left) / box.shadow.mapSize.x;
      // In the map's depth, which runs from its near plane to its far one. Three's declarations don't name it.
      const bias = texels.mul(texel / (camera.far - camera.near));
      Object.assign(box.shadow, { biasNode: bias });
      return new TintShadow(box, bias);
    });
    this.maps = boxes.map((box) => shadow(box, box.shadow));
  }

  /**
   * Keeps each box's tint map while see-through bricks (`seeThrough`, their bounds) are in it, and for a while after;
   * with none anywhere, or coloured shadows off (pass none), no map is drawn or held, and light passes see-through
   * bricks as if they weren't there. `now` in ms.
   */
  keepTints(seeThrough: readonly THREE.Sphere[], now: number): void {
    const resized = this.tints.map((tint) => tint.keep(seeThrough, now)).includes(true);
    // A resized map is a new texture, and three binds the new one only for what it refreshes in full. A material without
    // nodes of its own (a solid brick's) is refreshed in full only when something it is drawn with changes, such as
    // the size of a shadow map of a light it takes, read from the light's `shadow.mapSize` (three's
    // NodeMaterialObserver); otherwise it keeps drawing with the destroyed texture. The sun's own map size is never
    // read for anything else, as its shadow is this node, so it counts the tint maps' resizes, before the frame that
    // first draws one.
    if (resized) this.sun.shadow.mapSize.x += 1;
  }

  /** Whether any box holds a tint map: until one does, no material needs to read one. */
  tinted(): boolean {
    return this.tints.some((tint) => tint.held);
  }

  setup(builder: THREE.NodeBuilder): THREE.Node {
    // A material that reworks the shadow it receives (the ground) has each map hand it its shadow reworked; where no
    // box reaches, it is handed full light reworked the same way. Not every material drawn is a node material, and
    // three calls the hook with the shadow, though its type declarations give it no parameter.
    const received: ((shadow: THREE.Node<"float">) => THREE.Node) | null = (builder.material as Partial<THREE.NodeMaterial>).receivedShadowNode ?? null;
    const beyond = received === null ? float(1) : shadowValue(received(float(1)));
    // The light a point takes in each box: the depth map's, coloured by what see-through bricks it passed.
    const tinted = !untinted.has(builder.material);
    const light = (i: number): THREE.Node<"vec3"> => vec3(shadowValue(this.maps[i])).mul(tinted ? tintValue(this.tints[i]) : vec3(1));
    return Fn(() => {
      this.setupShadowPosition(builder);
      let shadowed: THREE.Node<"vec3"> = vec3(beyond);
      for (let i = this.boxes.length - 1; i >= 0; i--) {
        // Where the point lies across the box: 0 at its middle, 1 at its edge, the larger of its two directions.
        const across = lightShadowMatrix(this.boxes[i]).mul(vec4(lookedUpAt, 1)).xy;
        const out = max(abs(across.x.sub(0.5)), abs(across.y.sub(0.5))).mul(2);
        const handOver = clamp(out.sub(1 - this.blend).div(this.blend), 0, 1);
        shadowed = mix(light(i), shadowed, handOver);
      }
      return shadowed;
    })();
  }

  dispose(): void {
    for (const map of [...this.maps, ...this.tints]) map.dispose();
    super.dispose();
  }
}
