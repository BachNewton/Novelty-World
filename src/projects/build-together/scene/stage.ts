import * as THREE from "three/webgpu";
import { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { NOON_LIGHT, lightingAt, type Lighting, type Moment } from "./time-of-day";
import { FAR } from "../world/view";
import { CascadedShadow, SEE_THROUGH_LAYER } from "./cascades";
import { groundMethod } from "./baseplate";
import { Sky, setSrgb } from "./sky";

/**
 * The world's light, in one place every view reads: the time of day's (`time-of-day.ts`), a sky fill whose bounce
 * from below is neutral and one light casting hard shadows, the sun by day and the moon by night.
 */
/** What the sky's fill light takes from below: a neutral bounce, so a brick's shaded sides keep its own hue rather than the grass's. */
const BOUNCE = "#8c877c";
/**
 * The sun's shadow boxes round the player, nearest first, as half their width; each has a shadow map this many
 * texels across. In first person the nearest makes a texel at the feet about two pixels of a 1440-tall screen, and
 * each next is about three times as wide, so wherever a texel falls it is about one to three pixels across: a texel
 * grows with the distance at which a pixel does. The last box's shadows reach 30 units in full, then fade out.
 */
const SHADOW_REACHES = [4, 12.5, 40];
const SHADOW_MAP = 2048;
/** The outer part of each box across which its shadow hands over to the next box's (the last's, to none). */
const SHADOW_BLEND = 0.25;
/** Each box's colour in the debug overlay of the shadow boxes, nearest first. */
const SHADOW_BOX_COLORS = ["#ff4d6d", "#ffd23f", "#3ec1ff"];
/** How far the light stands back from the player along its own direction, within the shadow cameras' depth. */
const SUN_DISTANCE = 80;
/**
 * The layer of what only the sun's shadow sees: drawn into the shadow map, never by the view's camera (the player's
 * own body in first person).
 */
export const SHADOW_ONLY_LAYER = 1;

export type Backend = "WebGPU" | "WebGL 2";

/** What a frame drew, as the renderer counts it: draw calls and triangles. */
export interface Drawn {
  calls: number;
  triangles: number;
}

/** The sky's fill at noon, as the lobby's and the selector's pictures are lit. */
export function skyFill(): THREE.HemisphereLight {
  return new THREE.HemisphereLight(NOON_LIGHT.fill, BOUNCE, NOON_LIGHT.fillStrength);
}

/** The sun at noon, shining on the origin from where it stands, as the lobby's and the selector's pictures are lit. */
export function sunlight(): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(NOON_LIGHT.sun, NOON_LIGHT.sunlight);
  const { x, y, z } = NOON_LIGHT.direction;
  sun.position.set(x, y, z);
  return sun;
}

const snapped = new THREE.Vector3();
const corner = new THREE.Vector3();

/** One texel of a box's shadow map, in world units. */
const texelOf = (box: THREE.DirectionalLight) => (box.shadow.camera.right - box.shadow.camera.left) / SHADOW_MAP;

/**
 * A box of the sun's shadow, `reach` each way: a light of its own whose shadow camera is the box, never in the
 * scene, since only its shadow is wanted.
 */
function shadowBox(reach: number): THREE.DirectionalLight {
  const box = new THREE.DirectionalLight();
  box.castShadow = true;
  box.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(box.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 200 });
  box.shadow.camera.updateProjectionMatrix();
  // Hard shadows show any bias as a speck or a gap. The depth's is the shadow's own, by which way a face is turned
  // (`cascades.ts`); a push of one of the box's own texels along the surface keeps the facets of a round stud, which
  // the light shades smoothly, from speckling where they turn from the sun.
  box.shadow.normalBias = texelOf(box);
  box.shadow.camera.layers.enable(SHADOW_ONLY_LAYER);
  return box;
}

type Outline = THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;

/**
 * The light's own frame (x and y across its shadow maps, z toward it), turned from the world's and back, for a light
 * shining from `toward`.
 */
class LightFrame {
  readonly fromLight = new THREE.Matrix4();
  readonly toLight = new THREE.Matrix4();
  constructor(readonly toward: THREE.Vector3) {}
  turn(): void {
    this.fromLight.lookAt(this.toward, new THREE.Vector3(), THREE.Object3D.DEFAULT_UP);
    this.toLight.copy(this.fromLight).invert();
  }
}

/** A debug overlay's lines drawn over everything, never hidden. */
function overEverything(helper: THREE.Object3D): void {
  helper.traverse((part) => {
    if (!(part instanceof THREE.Line) || !(part.material instanceof THREE.LineBasicMaterial)) return;
    part.renderOrder = Number.MAX_SAFE_INTEGER;
    Object.assign(part.material, { depthTest: false, depthWrite: false, transparent: true });
  });
}

/** Lays a box's outline where the box meets the ground: its square across the light, slid along its rays. */
function outlineOnGround(box: THREE.DirectionalLight, outline: Outline, { fromLight, toLight, toward }: LightFrame): void {
  const reach = box.shadow.camera.right;
  const { x, y, z } = corner.copy(box.target.position).applyMatrix4(toLight);
  const corners = outline.geometry.getAttribute("position");
  // Round its four corners and back to the first: the WebGPU renderer draws no line loops.
  [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].forEach(([across, up], i) => {
    corner.set(x + across * reach, y + up * reach, z).applyMatrix4(fromLight);
    corner.addScaledVector(toward, -corner.y / toward.y);
    corners.setXYZ(i, corner.x, corner.y, corner.z);
  });
  corners.needsUpdate = true;
}

/**
 * The renderer, the scene, the camera, the sky and the light, and the frame loop that draws them. A view puts what it
 * shows into `scene` (the ground among it) and calls `start` once it is all there, so every pipeline is built before
 * the first frame. The light is the moment's (`moment`), and its shadows follow `focus`, the player (`viewFocus`). The
 * shadow-casting light turns only in steps (`LIGHT_STEP_MS`), and what depends on where it shines from is told then
 * (`onLightTurn`).
 */
export class Stage {
  readonly renderer: THREE.WebGPURenderer;
  readonly labels = new CSS2DRenderer();
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, FAR);
  readonly focus = new THREE.Vector3();
  /** Where the shadow-casting light shines from, as the shaders read it: changed only as the light turns. */
  readonly lightDirection = new THREE.Vector3();
  private readonly lightFrame = new LightFrame(this.lightDirection);
  private readonly sun = new THREE.DirectionalLight();
  private readonly fill = new THREE.HemisphereLight(NOON_LIGHT.fill, BOUNCE, NOON_LIGHT.fillStrength);
  private readonly sky = new Sky();
  private readonly shadowBoxes = SHADOW_REACHES.map(shadowBox);
  private readonly shadows: CascadedShadow;
  private readonly lightTurns: (() => void)[] = [];
  private lit: { moment: Moment; lighting: Lighting; turns: number };
  private readonly resize: ResizeObserver;
  private readonly everyFrame: (() => void)[] = [];
  private readonly tintsChanged: ((tinted: boolean) => void)[] = [];
  private tinted = false;
  private frameCount = 0;
  /** The shadow passes' share of what the frame drew: counted as the frame draws, and the last frame's. */
  private shadowDrawing: Drawn = { calls: 0, triangles: 0 };
  private shadowDrawnLast: Drawn = { calls: 0, triangles: 0 };
  private shadowPassFrom: Drawn = { calls: 0, triangles: 0 };
  private disposed = false;
  /** The debug overlays' lines while each is on; out of the scene entirely while it is off. */
  private boxOutlines: Outline[] | null = null;
  private sunDirection: THREE.DirectionalLightHelper | null = null;

  constructor(
    private readonly container: HTMLElement,
    onFailure: (message: string) => void,
    /** Draws on the WebGL 2 backend from the start (`forceWebGL`). */
    webgl: boolean,
    /** The moment the light is of, each frame: the wall clock's, or one held still. */
    private readonly moment: () => Moment,
  ) {
    const first = moment();
    this.lit = { moment: first, lighting: lightingAt(first), turns: 0 };
    this.light(this.lit.lighting);
    this.turnLight(this.lit.lighting);
    this.shadows = new CascadedShadow(this.sun, this.lightDirection, this.shadowBoxes, SHADOW_BLEND);
    // A ground drawn as a depth pass and then its look marks where its depth won in the stencil.
    const stencil = groundMethod(window.location.search) === "split";
    this.renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: webgl, stencil });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    // Hard shadows: one unfiltered depth comparison a pixel, crisp as the bricks are, where a filter blurs the edge.
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    // The neutral operator keeps the palette's colours as chosen, where a filmic one shifts their hues.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.onDeviceLost = (info) => {
      this.renderer.setAnimationLoop(null);
      onFailure(`${info.api} device lost: ${info.message}`);
    };
    container.appendChild(this.renderer.domElement);
    this.labels.domElement.className = "pointer-events-none absolute inset-0";
    container.appendChild(this.labels.domElement);

    this.scene.add(this.sky.mesh, this.fill);
    this.sun.castShadow = true;
    // The sun's shadow is its boxes'. Three reads a light's own shadow node from here, though its type
    // declarations don't name it.
    Object.assign(this.sun.shadow, { shadowNode: this.shadows });
    this.scene.add(this.sun, this.sun.target);

    // A shadow pass is a render of the scene through a shadow's camera, inside the frame's own render.
    const counts = this.renderer.info.render;
    this.scene.onBeforeRender = (_renderer, _scene, camera) => {
      if (camera !== this.camera) this.shadowPassFrom = { calls: counts.drawCalls, triangles: counts.triangles };
    };
    this.scene.onAfterRender = (_renderer, _scene, camera) => {
      if (camera === this.camera) return;
      this.shadowDrawing.calls += counts.drawCalls - this.shadowPassFrom.calls;
      this.shadowDrawing.triangles += counts.triangles - this.shadowPassFrom.triangles;
    };

    this.camera.layers.enable(SEE_THROUGH_LAYER);

    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(container);
    this.fit();
  }

  /** Builds every pipeline the scene needs, then starts drawing. Says which backend the renderer got. */
  async start(): Promise<Backend> {
    await this.renderer.init();
    await this.renderer.compileAsync(this.scene, this.camera);
    if (this.disposed) return this.backend;
    this.renderer.setAnimationLoop(() => this.frame());
    return this.backend;
  }

  get backend(): Backend {
    return "isWebGPUBackend" in this.renderer.backend ? "WebGPU" : "WebGL 2";
  }

  /** Whether sunlight through see-through bricks takes their colour, or passes them as if they weren't there. */
  colouredShadows = true;
  /** Where the see-through bricks are, by their bounds, for the boxes that need a tint map. */
  seeThrough: readonly THREE.Sphere[] = [];

  get frames(): number {
    return this.frameCount;
  }

  /** What the last frame drew, shadows included, and what its shadow passes drew of that. */
  get drawn(): Drawn & { shadows: Drawn } {
    const { drawCalls, triangles } = this.renderer.info.render;
    return { calls: drawCalls, triangles, shadows: { ...this.shadowDrawnLast } };
  }

  /** The moment the last frame was lit for, its light, and how many times the light has turned since the first. */
  get lighting(): { moment: Moment; lighting: Lighting; turns: number } {
    return this.lit;
  }

  /** Runs whenever the shadow-casting light turns, before the frame it turns in is drawn. */
  onLightTurn(turned: () => void): void {
    this.lightTurns.push(turned);
  }

  /**
   * Runs whenever a tint map is first held or the last is let go (`tinted`, whether any is held now), before the frame
   * it changes in is drawn, and once as it is asked for.
   */
  onTints(changed: (tinted: boolean) => void): void {
    this.tintsChanged.push(changed);
    changed(this.tinted);
  }

  /** Runs every frame, before the frame is drawn. */
  onFrame(update: () => void): void {
    this.everyFrame.push(update);
  }

  /**
   * The debug overlay of the sun's shadow boxes: each in its own colour, outlined where it meets the ground (where
   * the shadows it draws fall on it), drawn over everything and casting nothing. Its lines are made when shown and
   * freed when hidden, so it costs nothing while off.
   */
  showShadowBoxes(show: boolean): void {
    if (!show) {
      for (const outline of this.boxOutlines ?? []) {
        outline.removeFromParent();
        outline.geometry.dispose();
        outline.material.dispose();
      }
      this.boxOutlines = null;
      return;
    }
    if (this.boxOutlines !== null) return;
    this.boxOutlines = SHADOW_BOX_COLORS.map((color) => {
      const corners = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(5 * 3), 3));
      const outline = new THREE.Line(corners, new THREE.LineBasicMaterial({ color }));
      // Its corners move every frame: its bounds would be stale.
      outline.frustumCulled = false;
      overEverything(outline);
      this.scene.add(outline);
      return outline;
    });
  }

  /** The debug overlay of the sun's direction, drawn over everything; made when shown and freed when hidden. */
  showSunDirection(show: boolean): void {
    if (!show) {
      this.sunDirection?.removeFromParent();
      this.sunDirection?.dispose();
      this.sunDirection = null;
      return;
    }
    if (this.sunDirection !== null) return;
    this.sunDirection = new THREE.DirectionalLightHelper(this.sun, 2);
    overEverything(this.sunDirection);
    this.scene.add(this.sunDirection);
  }

  private fit(): void {
    const { clientWidth: width, clientHeight: height } = this.container;
    // A hidden container is no surface to draw into.
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height);
    this.labels.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Lights the scene for a moment: the sky, its fill, and the shadow-casting light's colour and strength. */
  private light(lighting: Lighting): void {
    this.sky.update(lighting);
    setSrgb(this.fill.color, lighting.fill.color);
    this.fill.intensity = lighting.fill.strength;
    setSrgb(this.sun.color, lighting.key.color);
    this.sun.intensity = lighting.key.strength;
  }

  /** Turns the shadow-casting light, if it has moved: everything shaded by where it shines from is redone once. */
  private turnLight(lighting: Lighting): boolean {
    const { x, y, z } = lighting.key.direction;
    if (this.lightDirection.x === x && this.lightDirection.y === y && this.lightDirection.z === z) return false;
    this.lightDirection.set(x, y, z);
    this.lightFrame.turn();
    return true;
  }

  private frame(): void {
    const moment = this.moment();
    const lighting = lightingAt(moment);
    this.light(lighting);
    const turned = this.turnLight(lighting);
    this.lit = { moment, lighting, turns: this.lit.turns + (turned ? 1 : 0) };
    if (turned) for (const told of this.lightTurns) told();
    for (const update of this.everyFrame) update();
    this.sun.target.position.copy(this.focus);
    this.sun.position.copy(this.focus).addScaledVector(this.lightDirection, SUN_DISTANCE);
    // Each shadow box moves by whole texels of its own across the light's frame, so a shadow's edge falls on the same
    // texels from frame to frame rather than crawling as the player moves.
    const { fromLight, toLight } = this.lightFrame;
    for (const box of this.shadowBoxes) {
      const texel = texelOf(box);
      snapped.copy(this.focus).applyMatrix4(toLight).divideScalar(texel).round().multiplyScalar(texel).applyMatrix4(fromLight);
      box.target.position.copy(snapped);
      box.position.copy(snapped).addScaledVector(this.lightDirection, SUN_DISTANCE);
      // Out of the scene, so placed by hand.
      box.updateMatrixWorld();
      box.target.updateMatrixWorld();
    }
    this.shadows.keepTints(this.colouredShadows ? this.seeThrough : [], performance.now());
    if (this.shadows.tinted() !== this.tinted) {
      this.tinted = !this.tinted;
      for (const told of this.tintsChanged) told(this.tinted);
    }
    const outlines = this.boxOutlines;
    if (outlines !== null) this.shadowBoxes.forEach((box, i) => outlineOnGround(box, outlines[i], this.lightFrame));
    if (this.sunDirection !== null) {
      this.sun.updateMatrixWorld();
      this.sun.target.updateMatrixWorld();
      this.sunDirection.update();
    }
    this.shadowDrawing = { calls: 0, triangles: 0 };
    this.renderer.render(this.scene, this.camera);
    this.shadowDrawnLast = this.shadowDrawing;
    this.labels.render(this.scene, this.camera);
    this.frameCount += 1;
  }

  dispose(): void {
    this.disposed = true;
    this.showShadowBoxes(false);
    this.showSunDirection(false);
    this.renderer.setAnimationLoop(null);
    this.resize.disconnect();
    this.shadows.dispose();
    this.sky.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }
}
