import * as THREE from "three/webgpu";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { characterUrl } from "../characters";
import type { Look } from "../look";
import { BODY_HEIGHT } from "../physics";
import type { Gait } from "../protocol";
import { SHADOW_ONLY_LAYER } from "./stage";

/**
 * A player's figure: one of the Blocky Characters, as the pack makes it, rigid parts on nodes. It stands as tall
 * as the body that collides, so what others see fits where the player fits. It plays the pack's own clips: idle,
 * walk and sprint by how it moves, interact-right when its player places a brick and pick-up when they remove
 * one; the head turns on the neck to show where the player looks. It is lit, casts a shadow and takes others'. Its
 * name floats over it.
 *
 * Its loops all play all the time, and a change of gait only moves their weights: so a loop is never started over,
 * and a walk that becomes a sprint and a walk again, or that a one-shot interrupts, carries on in its stride.
 */

/** The figure's height in the world: the body's, so a figure fits through any doorway its player walks through. */
export const FIGURE_HEIGHT = BODY_HEIGHT;

export type Loop = Gait;
export type OneShot = "interact-right" | "pick-up";
const LOOPS: readonly Loop[] = ["idle", "walk", "sprint"];
const ONE_SHOTS: readonly OneShot[] = ["interact-right", "pick-up"];
/** Seconds a clip takes to blend fully in or out. */
const FADE = 0.2;
/** Level speeds, world units a second, at which a figure walks and then sprints. */
const WALKING = 0.6;
const SPRINTING = 5.2;
/** Rising or falling faster than this, a figure is in the air: it holds its idle pose, the pack having no jump. */
const AIRBORNE = 1.2;

/** The loop a figure plays going `level` units a second across and `rising` up. */
export function gait(level: number, rising: number): Loop {
  if (Math.abs(rising) > AIRBORNE || level < WALKING) return "idle";
  return level < SPRINTING ? "walk" : "sprint";
}

/**
 * Every character is lit as the bricks are, by the kit's matte plastic look with its own texture, so the sun shades
 * it and shadows fall on it. The pack exports seventeen of the eighteen unlit and one (`character-i`) lit: each is
 * given the same material, so they all look alike and share one pipeline.
 */
function lit(root: THREE.Object3D): void {
  const made = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const packed: unknown = child.material;
    if (!(packed instanceof THREE.MeshBasicMaterial || packed instanceof THREE.MeshStandardMaterial)) {
      throw new Error("build together: a character's material is neither unlit nor standard");
    }
    let standard = made.get(packed);
    if (standard === undefined) {
      standard = new THREE.MeshStandardMaterial({ map: packed.map, roughness: 1, metalness: 0, name: packed.name });
      made.set(packed, standard);
    }
    child.material = standard;
  });
  for (const packed of made.keys()) packed.dispose();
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
        lit(gltf.scene);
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
  private oneShot: OneShot | null = null;

  constructor(gltf: GLTF, name: string) {
    this.model = gltf.scene.clone(true);
    this.model.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;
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
    for (const name of [...LOOPS, ...ONE_SHOTS]) {
      const clip = gltf.animations.find((c) => c.name === name);
      if (clip === undefined) throw new Error(`build together: a character has no ${name} clip`);
      this.actions.set(name, this.mixer.clipAction(clip));
    }
    for (const name of LOOPS) this.action(name).setEffectiveWeight(name === this.looping ? 1 : 0).play();
    for (const name of ONE_SHOTS) {
      // A one-shot holds its last pose while it blends back out.
      this.action(name).setLoop(THREE.LoopOnce, 1).clampWhenFinished = true;
      this.action(name).setEffectiveWeight(0);
    }
    this.mixer.addEventListener("finished", (event) => {
      if (this.oneShot !== null && event.action === this.action(this.oneShot)) this.oneShot = null;
    });
    // Each figure starts somewhere else in its loop, so a crowd doesn't breathe in step.
    this.mixer.setTime(Math.random() * 2);

    const tag = document.createElement("div");
    tag.className = "rounded-full bg-surface-primary/75 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-text-primary";
    tag.textContent = name;
    this.label = new CSS2DObject(tag);
    this.label.position.y = FIGURE_HEIGHT + 0.25;
    this.object.add(this.label);
  }

  /**
   * Leaves the figure to the sun alone: no name, and every part on the layer only the shadow sees, so it casts its
   * shadow while no view draws it (the player's own body in first person).
   */
  shadowOnly(): void {
    this.label.removeFromParent();
    this.label.element.remove();
    this.object.traverse((child) => child.layers.set(SHADOW_ONLY_LAYER));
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

  /** Switches the loop underneath, blending to it unless a one-shot plays over it. */
  loop(pose: Loop): void {
    this.looping = pose;
  }

  once(pose: OneShot): void {
    this.oneShot = pose;
    this.action(pose).reset().play();
  }

  /** Animates, then turns the head on the neck by `head` (relative to the body). */
  update(dt: number, head: Look): void {
    const showing = this.oneShot ?? this.looping;
    // A reach or a bend comes in quicker than a change of gait, to land with the brick.
    const step = dt / (this.oneShot === null ? FADE : FADE / 2);
    for (const [name, action] of this.actions) {
      const weight = action.getEffectiveWeight();
      const wanted = name === showing ? 1 : 0;
      if (weight !== wanted) action.setEffectiveWeight(weight + Math.max(-step, Math.min(step, wanted - weight)));
    }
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
