import * as THREE from "three/webgpu";
import { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { STUD } from "../grid";

/**
 * The world's light and air, in one place every view reads: a pale sky that the distance fades into, a plain green
 * ground, a soft sky-and-ground fill and a warm sun. The ground is the plainest stand-in until the owner chooses one.
 */
const SKY = "#aed8f2";
const GROUND = "#6aa84f";
const SUN = "#fff3e0";
/** What the sky's fill light takes from below: a neutral bounce, so a brick's shaded sides keep its own hue rather than the grass's. */
const BOUNCE = "#8c877c";
const SKY_LIGHT = 1.8;
const SUN_LIGHT = 2.2;
/** The sun's direction, from the point it lights: high, and from the front left, so a brick's three faces differ. */
const SUN_FROM = new THREE.Vector3(-0.45, 1, 0.6).normalize();
/** How far round the focus the sun's shadows are drawn. */
const SHADOW_REACH = 30;
/** How far the ground reaches from the camera, and where the haze has hidden everything. */
const GROUND_REACH = 400;
const HAZE_FROM = 90;
const HAZE_TO = 300;

export type Backend = "WebGPU" | "WebGL 2";

/**
 * The renderer, the scene, the camera, the light and the ground, and the frame loop that draws them. A view puts
 * what it shows into `scene` and calls `start` once it is all there, so every pipeline is built before the first
 * frame. The ground follows the camera, since a world has no edge; the sun's shadows follow `focus`.
 */
export class Stage {
  readonly renderer: THREE.WebGPURenderer;
  readonly labels = new CSS2DRenderer();
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, HAZE_TO + 50);
  readonly focus = new THREE.Vector3();
  private readonly sun = new THREE.DirectionalLight(SUN, SUN_LIGHT);
  private readonly ground: THREE.Mesh;
  private readonly resize: ResizeObserver;
  private readonly everyFrame: (() => void)[] = [];
  private frameCount = 0;
  private disposed = false;

  /** `forceWebGL` draws on the WebGL 2 backend even where WebGPU is offered, to see what phones without WebGPU see. */
  constructor(
    private readonly container: HTMLElement,
    onFailure: (message: string) => void,
    forceWebGL = false,
  ) {
    this.renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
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
    this.scene.add(new THREE.HemisphereLight(sky, BOUNCE, SKY_LIGHT));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -SHADOW_REACH, right: SHADOW_REACH, top: SHADOW_REACH, bottom: -SHADOW_REACH, near: 1, far: 200 });
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(GROUND_REACH * 2, GROUND_REACH * 2).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: GROUND, roughness: 1, metalness: 0 }),
    );
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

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
    // The ground moves with the camera by whole studs, so anything ever drawn on it stays put on the grid.
    this.ground.position.set(Math.round(this.camera.position.x / STUD) * STUD, 0, Math.round(this.camera.position.z / STUD) * STUD);
    this.sun.target.position.copy(this.focus);
    this.sun.position.copy(this.focus).addScaledVector(SUN_FROM, 80);
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    this.frameCount += 1;
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resize.disconnect();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }
}
