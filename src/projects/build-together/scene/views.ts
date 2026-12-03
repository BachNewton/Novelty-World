import * as THREE from "three/webgpu";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { PLATE, STUD, type Vec3 } from "../grid";
import { STYLE_ROW_SPACING, STYLE_SPACING, styleSample, withIds } from "../showcase";
import { BRICK_STYLES, loadBrickKit, type BrickKit } from "./brick-kit";
import { BrickLayer } from "./brick-layer";
import { Stage, type Backend } from "./stage";

/** What a view tells tools on the page: whether it is drawn, how often, on which backend, and a way to aim it. */
export interface ViewProbe {
  frames(): number;
  backend(): Backend;
  bricks(): number;
  lookFrom(eye: Vec3, at: Vec3): void;
}

export interface View {
  probe: ViewProbe;
  dispose(): void;
}

/** The camera looking at a box from the front and above, as near as it can be with all of the box in view. */
function frame(stage: Stage, controls: OrbitControls, box: THREE.Box3): void {
  const centre = box.getCenter(new THREE.Vector3());
  const camera = stage.camera;
  const from = new THREE.Vector3(0, 0.8, 1).normalize();
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(
    (i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z),
  );
  const fits = (distance: number) => {
    camera.position.copy(centre).addScaledVector(from, distance);
    camera.lookAt(centre);
    camera.updateMatrixWorld();
    return corners.every((corner) => {
      const p = corner.clone().project(camera);
      return Math.abs(p.x) <= 0.92 && Math.abs(p.y) <= 0.85 && p.z < 1;
    });
  };
  // How far back it must stand, found by halving: whether it fits only grows with the distance.
  let near = 0;
  let far = box.getSize(new THREE.Vector3()).length() * 4;
  for (let i = 0; i < 30; i++) {
    const middle = (near + far) / 2;
    if (fits(middle)) far = middle;
    else near = middle;
  }
  fits(far);
  controls.target.copy(centre);
  controls.update();
  stage.focus.copy(centre);
}

function orbit(stage: Stage): OrbitControls {
  const controls = new OrbitControls(stage.camera, stage.renderer.domElement);
  controls.enableDamping = true;
  // The camera stays above the ground.
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
  stage.onFrame(() => {
    controls.update();
    stage.focus.copy(controls.target);
  });
  return controls;
}

function probeOf(stage: Stage, controls: OrbitControls, bricks: () => number): ViewProbe {
  return {
    frames: () => stage.frames,
    backend: () => stage.backend,
    bricks,
    lookFrom(eye, at) {
      stage.camera.position.set(eye.x, eye.y, eye.z);
      controls.target.set(at.x, at.y, at.z);
      controls.update();
    },
  };
}

/** The four edge styles side by side, each with the same shapes and the whole palette, named over each. */
export async function styleView(container: HTMLElement, onFailure: (message: string) => void, forceWebGL: boolean): Promise<View> {
  const stage = new Stage(container, onFailure, forceWebGL);
  const kits: BrickKit[] = [];
  try {
    kits.push(...(await Promise.all(BRICK_STYLES.map((style) => loadBrickKit(style)))));
    // Two by two, so each is big enough to judge; in one row only on a screen wide enough for it.
    const perRow = container.clientWidth >= container.clientHeight * 2.2 ? 4 : 2;
    const sample = styleSample();
    const layers = kits.map((kit, i) => {
      const layer = new BrickLayer(kit);
      const across = (i % perRow) * STYLE_SPACING;
      const back = Math.floor(i / perRow) * STYLE_ROW_SPACING;
      for (const brick of withIds(sample, kit.style)) layer.set({ ...brick, x: brick.x + across, z: brick.z + back });
      stage.scene.add(layer.object);
      const name = document.createElement("div");
      name.className = "rounded-md bg-surface-primary/80 px-2 py-0.5 text-sm font-semibold text-text-primary";
      name.textContent = kit.style;
      const label = new CSS2DObject(name);
      label.position.set((across + 7) * STUD, 17 * PLATE, (back - 3) * STUD);
      stage.scene.add(label);
      return layer;
    });
    const controls = orbit(stage);
    const box = new THREE.Box3();
    for (const layer of layers) box.expandByObject(layer.object);
    frame(stage, controls, box);
    await stage.start();
    return {
      probe: probeOf(stage, controls, () => layers.reduce((sum, layer) => sum + layer.size, 0)),
      dispose() {
        controls.dispose();
        stage.dispose();
        for (const kit of kits) kit.dispose();
      },
    };
  } catch (error) {
    stage.dispose();
    for (const kit of kits) kit.dispose();
    throw error;
  }
}
