import * as THREE from "three/webgpu";
import { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";

/**
 * The world's light and air, in one place every view reads: a pale sky that the distance fades into, a soft
 * sky-and-ground fill and a warm sun with hard shadows.
 */
const SKY = "#aed8f2";
const SUN = "#fff3e0";
/** What the sky's fill light takes from below: a neutral bounce, so a brick's shaded sides keep its own hue rather than the grass's. */
const BOUNCE = "#8c877c";
const SKY_LIGHT = 1.8;
const SUN_LIGHT = 2.2;
/** The sun's direction, from the point it lights: high, and from the front left, so a brick's three faces differ. */
export const SUN_FROM = new THREE.Vector3(-0.45, 1, 0.6).normalize();
/** How far round the player the sun's shadows are drawn, and the shadow map's size across it. */
const SHADOW_REACH = 30;
const SHADOW_MAP = 2048;
/** One texel of the shadow map, in world units: the shadow's box moves by whole texels, so its edges hold still. */
const SHADOW_TEXEL = (2 * SHADOW_REACH) / SHADOW_MAP;
/** How far the sun stands back from the player along its own direction, within the shadow camera's depth. */
const SUN_DISTANCE = 80;
/**
 * The layer of what only the sun's shadow sees: drawn into the shadow map, never by the view's camera (the player's
 * own body in first person).
 */
export const SHADOW_ONLY_LAYER = 1;
/** Where the haze begins, and where it has hidden everything. */
const HAZE_FROM = 90;
const HAZE_TO = 300;

export type Backend = "WebGPU" | "WebGL 2";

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
const toTexel = (value: number) => Math.round(value / SHADOW_TEXEL) * SHADOW_TEXEL;

/**
 * The renderer, the scene, the camera and the light, and the frame loop that draws them. A view puts what it shows
 * into `scene` (the ground among it) and calls `start` once it is all there, so every pipeline is built before the
 * first frame. The sun's shadows follow `focus`, the player.
 */
export class Stage {
  readonly renderer: THREE.WebGPURenderer;
  readonly labels = new CSS2DRenderer();
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, HAZE_TO + 50);
  readonly focus = new THREE.Vector3();
  private readonly sun = sunlight();
  private readonly resize: ResizeObserver;
  private readonly everyFrame: (() => void)[] = [];
  private frameCount = 0;
  private disposed = false;
  /** The debug view's helpers while it is on; out of the scene entirely while it is off. */
  private debug: { shadow: THREE.CameraHelper; sun: THREE.DirectionalLightHelper } | null = null;

  /** `forceWebGL` draws on the WebGL 2 backend even where WebGPU is offered, to see what phones without WebGPU see. */
  constructor(
    private readonly container: HTMLElement,
    onFailure: (message: string) => void,
    forceWebGL = false,
  ) {
    this.renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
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

    const sky = new THREE.Color(SKY);
    this.scene.background = sky;
    this.scene.fog = new THREE.Fog(sky, HAZE_FROM, HAZE_TO);
    this.scene.add(skyFill());
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    Object.assign(this.sun.shadow.camera, { left: -SHADOW_REACH, right: SHADOW_REACH, top: SHADOW_REACH, bottom: -SHADOW_REACH, near: 1, far: 200 });
    // Hard shadows show any bias as a speck or a gap: a hundredth of a unit of depth and a texel along the surface
    // keep studs, slopes and figures from shadowing themselves without lifting a shadow off where a brick stands.
    this.sun.shadow.bias = -0.00005;
    this.sun.shadow.normalBias = SHADOW_TEXEL;
    this.sun.shadow.camera.layers.enable(SHADOW_ONLY_LAYER);
    this.scene.add(this.sun, this.sun.target);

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

  get frames(): number {
    return this.frameCount;
  }

  /** Runs every frame, before the frame is drawn. */
  onFrame(update: () => void): void {
    this.everyFrame.push(update);
  }

  get debugging(): boolean {
    return this.debug !== null;
  }

  /**
   * The debug view: the sun's shadow box and the sun, drawn over everything, never hidden and casting nothing. Its
   * lines are made when it opens and freed when it closes, so it costs nothing while off.
   */
  toggleDebug(): void {
    if (this.debug !== null) {
      for (const helper of [this.debug.shadow, this.debug.sun]) {
        helper.removeFromParent();
        helper.dispose();
      }
      this.debug = null;
      return;
    }
    this.debug = { shadow: new THREE.CameraHelper(this.sun.shadow.camera), sun: new THREE.DirectionalLightHelper(this.sun, 2) };
    for (const helper of [this.debug.shadow, this.debug.sun]) {
      helper.traverse((part) => {
        if (!(part instanceof THREE.Line) || !(part.material instanceof THREE.LineBasicMaterial)) return;
        part.renderOrder = Number.MAX_SAFE_INTEGER;
        Object.assign(part.material, { depthTest: false, depthWrite: false, transparent: true, fog: false });
      });
      this.scene.add(helper);
    }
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
    // The shadow's box moves by whole texels across the sun's frame, so a shadow's edge falls on the same texels from
    // frame to frame rather than crawling as the player moves.
    snapped.copy(this.focus).applyMatrix4(toSun);
    snapped.set(toTexel(snapped.x), toTexel(snapped.y), toTexel(snapped.z)).applyMatrix4(fromSun);
    this.sun.target.position.copy(snapped);
    this.sun.position.copy(snapped).addScaledVector(SUN_FROM, SUN_DISTANCE);
    if (this.debug !== null) {
      // The shadow's camera is placed as the shadow is drawn; placed now, the box drawn is this frame's.
      this.sun.updateMatrixWorld();
      this.sun.target.updateMatrixWorld();
      this.sun.shadow.updateMatrices(this.sun);
      this.debug.shadow.update();
      this.debug.sun.update();
    }
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    this.frameCount += 1;
  }

  dispose(): void {
    this.disposed = true;
    if (this.debug !== null) this.toggleDebug();
    this.renderer.setAnimationLoop(null);
    this.resize.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }
}
