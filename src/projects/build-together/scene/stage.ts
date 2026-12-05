import * as THREE from "three/webgpu";
import { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { FAR } from "../view";
import { CascadedShadow, SEE_THROUGH_LAYER } from "./cascades";

/**
 * The world's light, in one place every view reads: a pale sky, a soft sky-and-ground fill and a warm sun with hard
 * shadows.
 */
const SKY = "#aed8f2";
const SUN = "#fff3e0";
/** What the sky's fill light takes from below: a neutral bounce, so a brick's shaded sides keep its own hue rather than the grass's. */
const BOUNCE = "#8c877c";
const SKY_LIGHT = 1.8;
const SUN_LIGHT = 2.2;
/** The sun's direction, from the point it lights: high, and from the front left, so a brick's three faces differ. */
export const SUN_FROM = new THREE.Vector3(-0.45, 1, 0.6).normalize();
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
/** How far the sun stands back from the player along its own direction, within the shadow cameras' depth. */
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

/** The sky's fill, as every view of the game lights what it shows. */
export function skyFill(): THREE.HemisphereLight {
  return new THREE.HemisphereLight(SKY, BOUNCE, SKY_LIGHT);
}

/** The sun, shining on the origin from where it stands in the world. */
export function sunlight(): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(SUN, SUN_LIGHT);
  sun.position.copy(SUN_FROM);
  return sun;
}

/** Turns the world into the sun's own frame (x and y across its shadow map, z toward it), and back. */
const fromSun = new THREE.Matrix4().lookAt(SUN_FROM, new THREE.Vector3(), THREE.Object3D.DEFAULT_UP);
const toSun = fromSun.clone().invert();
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

/** A debug overlay's lines drawn over everything, never hidden. */
function overEverything(helper: THREE.Object3D): void {
  helper.traverse((part) => {
    if (!(part instanceof THREE.Line) || !(part.material instanceof THREE.LineBasicMaterial)) return;
    part.renderOrder = Number.MAX_SAFE_INTEGER;
    Object.assign(part.material, { depthTest: false, depthWrite: false, transparent: true });
  });
}

/** Lays a box's outline where the box meets the ground: its square across the sun, slid along the sun's rays. */
function outlineOnGround(box: THREE.DirectionalLight, outline: Outline): void {
  const reach = box.shadow.camera.right;
  const { x, y, z } = corner.copy(box.target.position).applyMatrix4(toSun);
  const corners = outline.geometry.getAttribute("position");
  // Round its four corners and back to the first: the WebGPU renderer draws no line loops.
  [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].forEach(([across, up], i) => {
    corner.set(x + across * reach, y + up * reach, z).applyMatrix4(fromSun);
    corner.addScaledVector(SUN_FROM, -corner.y / SUN_FROM.y);
    corners.setXYZ(i, corner.x, corner.y, corner.z);
  });
  corners.needsUpdate = true;
}

/**
 * The renderer, the scene, the camera and the light, and the frame loop that draws them. A view puts what it shows
 * into `scene` (the ground among it) and calls `start` once it is all there, so every pipeline is built before the
 * first frame. The sun's shadows follow `focus`, the player (`viewFocus`).
 */
export class Stage {
  readonly renderer: THREE.WebGPURenderer;
  readonly labels = new CSS2DRenderer();
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, FAR);
  readonly focus = new THREE.Vector3();
  private readonly sun = sunlight();
  private readonly shadowBoxes = SHADOW_REACHES.map(shadowBox);
  private readonly shadows = new CascadedShadow(this.sun, SUN_FROM, this.shadowBoxes, SHADOW_BLEND);
  private readonly resize: ResizeObserver;
  private readonly everyFrame: (() => void)[] = [];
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
  ) {
    this.renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: webgl });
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

    this.scene.background = new THREE.Color(SKY);
    this.scene.add(skyFill());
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

  private frame(): void {
    for (const update of this.everyFrame) update();
    this.sun.target.position.copy(this.focus);
    this.sun.position.copy(this.focus).addScaledVector(SUN_FROM, SUN_DISTANCE);
    // Each shadow box moves by whole texels of its own across the sun's frame, so a shadow's edge falls on the same
    // texels from frame to frame rather than crawling as the player moves.
    for (const box of this.shadowBoxes) {
      const texel = texelOf(box);
      snapped.copy(this.focus).applyMatrix4(toSun).divideScalar(texel).round().multiplyScalar(texel).applyMatrix4(fromSun);
      box.target.position.copy(snapped);
      box.position.copy(snapped).addScaledVector(SUN_FROM, SUN_DISTANCE);
      // Out of the scene, so placed by hand.
      box.updateMatrixWorld();
      box.target.updateMatrixWorld();
    }
    this.shadows.keepTints(this.colouredShadows ? this.seeThrough : [], performance.now());
    const outlines = this.boxOutlines;
    if (outlines !== null) this.shadowBoxes.forEach((box, i) => outlineOnGround(box, outlines[i]));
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
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }
}
