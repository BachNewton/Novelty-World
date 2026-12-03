import * as THREE from "three/webgpu";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { characterUrl } from "../characters";
import type { Look } from "../look";
import { BODY_HEIGHT } from "../physics";

/**
 * A player's figure: one of the Blocky Characters, as the pack makes it, rigid parts on nodes. It stands as tall
 * as the body that collides, so what others see fits where the player fits. It plays the pack's own clips: idle,
 * walk and sprint by how it moves, interact-right when its player places a brick and pick-up when they remove
 * one; the head turns on the neck to show where the player looks. Its name floats over it.
 */

/** The figure's height in the world: the body's, so a figure fits through any doorway its player walks through. */
export const FIGURE_HEIGHT = BODY_HEIGHT;

export type Loop = "idle" | "walk" | "sprint";
export type OneShot = "interact-right" | "pick-up";
const CLIPS: readonly (Loop | OneShot)[] = ["idle", "walk", "sprint", "interact-right", "pick-up"];
const FADE = 0.2;

/**
 * The pack draws its characters unlit, their textures as painted, but for one file (`character-i`) exported with a
 * lit material: every character is drawn the pack's usual way, so they all look alike and share one pipeline.
 */
function unlit(root: THREE.Object3D): void {
  const made = new Map<THREE.Material, THREE.MeshBasicMaterial>();
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || child.material instanceof THREE.MeshBasicMaterial) return;
    const lit: unknown = child.material;
    if (!(lit instanceof THREE.MeshStandardMaterial)) throw new Error("build together: a character's material is neither unlit nor standard");
    let basic = made.get(lit);
    if (basic === undefined) {
      basic = new THREE.MeshBasicMaterial({ map: lit.map, name: lit.name });
      made.set(lit, basic);
    }
    child.material = basic;
  });
  for (const lit of made.keys()) lit.dispose();
}

/** Each character's file, loaded once and shared by every figure wearing it. */
export class CharacterLibrary {
  private readonly loader = new GLTFLoader();
  private readonly loading = new Map<string, Promise<GLTF>>();
  private readonly loaded = new Map<string, GLTF>();

  load(character: string): Promise<GLTF> {
    let promise = this.loading.get(character);
    if (promise === undefined) {
      promise = this.loader.loadAsync(characterUrl(character)).then((gltf) => {
        unlit(gltf.scene);
        this.loaded.set(character, gltf);
        return gltf;
      });
      this.loading.set(character, promise);
    }
    return promise;
  }

  /** The character if it has loaded; otherwise starts loading it and answers null. */
  get(character: string): GLTF | null {
    const gltf = this.loaded.get(character);
    if (gltf === undefined) {
      this.load(character).catch((error: unknown) => {
        console.error(`build together: loading ${character} failed`, error);
      });
      return null;
    }
    return gltf;
  }
}

const yawTurn = new THREE.Quaternion();
const pitchTurn = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const ACROSS = new THREE.Vector3(1, 0, 0);

export class Figure {
  /** Stands at the feet; `facing` turns it. */
  readonly object = new THREE.Group();
  readonly label: CSS2DObject;
  private readonly model: THREE.Object3D;
  private readonly head: THREE.Object3D;
  private readonly headRest: THREE.Quaternion;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private looping: Loop = "idle";
  private oneShot: THREE.AnimationAction | null = null;

  constructor(gltf: GLTF, name: string) {
    this.model = gltf.scene.clone(true);
    this.model.traverse((child) => {
      if (child instanceof THREE.Mesh) child.castShadow = true;
    });
    const box = new THREE.Box3().setFromObject(this.model);
    this.model.scale.setScalar(FIGURE_HEIGHT / (box.max.y - box.min.y));
    this.model.position.y = -box.min.y * this.model.scale.y;
    this.object.add(this.model);

    const head = this.model.getObjectByName("head");
    if (head === undefined) throw new Error("build together: a character has no head");
    this.head = head;
    this.headRest = head.quaternion.clone();

    this.mixer = new THREE.AnimationMixer(this.model);
    for (const name of CLIPS) {
      const clip = gltf.animations.find((c) => c.name === name);
      if (clip === undefined) throw new Error(`build together: a character has no ${name} clip`);
      const action = this.mixer.clipAction(clip);
      if (name === "interact-right" || name === "pick-up") action.setLoop(THREE.LoopOnce, 1);
      this.actions.set(name, action);
    }
    this.mixer.addEventListener("finished", () => {
      if (this.oneShot === null) return;
      this.oneShot.fadeOut(FADE);
      this.oneShot = null;
      this.action(this.looping).reset().fadeIn(FADE).play();
    });
    this.action("idle").play();
    // Each figure starts somewhere else in its loop, so a crowd doesn't breathe in step.
    this.mixer.setTime(Math.random() * 2);

    const tag = document.createElement("div");
    tag.className = "rounded-full bg-surface-primary/75 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-text-primary";
    tag.textContent = name;
    this.label = new CSS2DObject(tag);
    this.label.position.y = FIGURE_HEIGHT + 0.25;
    this.object.add(this.label);
  }

  private action(name: Loop | OneShot): THREE.AnimationAction {
    const action = this.actions.get(name);
    if (action === undefined) throw new Error(`build together: no ${name} clip`);
    return action;
  }

  /** The world point the head looks out from, for a line to what the player aims at. */
  eyes(target: THREE.Vector3): THREE.Vector3 {
    return this.head.getWorldPosition(target);
  }

  setName(name: string): void {
    if (this.label.element.textContent !== name) this.label.element.textContent = name;
  }

  /** Switches the loop underneath, crossfading unless a one-shot plays over it. */
  loop(pose: Loop): void {
    if (pose === this.looping) return;
    const from = this.action(this.looping);
    this.looping = pose;
    if (this.oneShot !== null) return;
    this.action(pose).reset().fadeIn(FADE).play();
    from.fadeOut(FADE);
  }

  once(pose: OneShot): void {
    const action = this.action(pose);
    (this.oneShot ?? this.action(this.looping)).fadeOut(FADE / 2);
    this.oneShot = action;
    action.reset().fadeIn(FADE / 2).play();
  }

  /** Animates, then turns the head on the neck by `head` (relative to the body). */
  update(dt: number, head: Look): void {
    // Every clip moves the head; resting it first keeps the turn from adding up should one ever not.
    this.head.quaternion.copy(this.headRest);
    this.mixer.update(dt);
    // The model faces +z, so looking up is a turn about −x.
    yawTurn.setFromAxisAngle(UP, head.yaw);
    pitchTurn.setFromAxisAngle(ACROSS, -head.pitch);
    this.head.quaternion.premultiply(yawTurn.multiply(pitchTurn));
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.label.element.remove();
    this.object.removeFromParent();
  }
}
