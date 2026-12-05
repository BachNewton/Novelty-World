import * as THREE from "three/webgpu";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { characterUrl } from "../kept/characters";
import type { Look } from "../body/look";
import { BODY_HEIGHT } from "../body/physics";
import type { Gait } from "../protocol";
import { SHADOW_ONLY_LAYER } from "./stage";

/**
 * A player's figure: one of the Blocky Characters, as the pack makes it, rigid parts on nodes. It stands as tall
 * as the body that collides, so what others see fits where the player fits. It plays the pack's own clips: idle,
 * walk and sprint by how it moves, interact-right when its player places a brick and pick-up when they remove
 * one; the head turns on the neck to show where the player looks. It is lit, casts a shadow and takes others'. Its
 * name floats over it. A player in Design mode is the character's head alone, floating where their camera is
 * (`FloatingHead`).
 *
 * Its loops all play all the time, and a change of gait only moves their weights: so a loop is never started over,
 * and a walk that becomes a sprint and a walk again, or that a one-shot interrupts, carries on in its stride.
 */

/** The figure's height in the world: the body's, so a figure fits through any doorway its player walks through. */
export const FIGURE_HEIGHT = BODY_HEIGHT;
/** A designer's floating head against the figure's own. */
const FLOATING_HEAD_SIZE = 2;

export type Loop = Gait;
export type OneShot = "interact-right" | "pick-up";
const LOOPS: readonly Loop[] = ["idle", "walk", "sprint"];
const ONE_SHOTS: readonly OneShot[] = ["interact-right", "pick-up"];
/** How far a name floats over the top of its player. */
const NAME_GAP = 0.25;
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

/** The scale that stands a character's model, of these bounds, as tall as the figure. */
function figureScale(bounds: THREE.Box3): number {
  return FIGURE_HEIGHT / (bounds.max.y - bounds.min.y);
}

/** The character's head, as the pack makes it: a part on its own, its pivot at the neck. */
function headOf(model: THREE.Object3D): THREE.Object3D {
  const head = model.getObjectByName("head");
  if (head === undefined) throw new Error("build together: a character has no head");
  return head;
}

function castsAndTakesShadows(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = true;
    child.receiveShadow = true;
  });
}

/** The name floating over a player, `above` their origin. */
function nameTag(name: string, above: number): CSS2DObject {
  const tag = document.createElement("div");
  tag.className = "rounded-full bg-surface-primary/75 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-text-primary";
  tag.textContent = name;
  const label = new CSS2DObject(tag);
  label.position.y = above;
  return label;
}

function rename(label: CSS2DObject, name: string): void {
  if (label.element.textContent !== name) label.element.textContent = name;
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
    castsAndTakesShadows(this.model);
    const box = new THREE.Box3().setFromObject(this.model);
    this.model.scale.setScalar(figureScale(box));
    this.model.position.y = -box.min.y * this.model.scale.y;
    this.object.add(this.model);

    this.head = headOf(this.model);
    this.headRest = this.head.quaternion.clone();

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

    this.label = nameTag(name, FIGURE_HEIGHT + NAME_GAP);
    this.object.add(this.label);
  }

  /** Takes the name away: the player's own figure has none over it. */
  unnamed(): void {
    this.label.removeFromParent();
    this.label.element.remove();
  }

  /**
   * Whether the view draws the figure, or leaves it to the sun alone: every part on the layer only the shadow sees,
   * so it casts its shadow while no view draws it (the player's own body in first person).
   */
  seen(inView: boolean): void {
    this.object.traverse((child) => child.layers.set(inView ? 0 : SHADOW_ONLY_LAYER));
  }

  private action(name: Loop | OneShot): THREE.AnimationAction {
    const action = this.actions.get(name);
    if (action === undefined) throw new Error(`build together: no ${name} clip`);
    return action;
  }

  setName(name: string): void {
    rename(this.label, name);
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

/**
 * A player in Design mode: their character's head alone, twice the figure's, floating with its middle at their
 * camera and turned to look where the camera looks, so the others see where they are and what they are looking at.
 * It is the pack's own head, lit, casting a shadow and taking others'. Its name floats over it.
 */
export class FloatingHead {
  /** At the camera, unturned, so the name stays over the head whichever way it looks. */
  readonly object = new THREE.Group();
  readonly label: CSS2DObject;
  /** Turns the head about its middle. */
  private readonly turn = new THREE.Group();

  constructor(gltf: GLTF, name: string) {
    const head = headOf(gltf.scene).clone(false);
    head.position.set(0, 0, 0);
    head.quaternion.identity();
    castsAndTakesShadows(head);
    const bounds = new THREE.Box3().setFromObject(head);
    head.position.sub(bounds.getCenter(new THREE.Vector3()));
    this.turn.scale.setScalar(FLOATING_HEAD_SIZE * figureScale(new THREE.Box3().setFromObject(gltf.scene)));
    this.turn.add(head);
    this.object.add(this.turn);

    this.label = nameTag(name, ((bounds.max.y - bounds.min.y) / 2) * this.turn.scale.y + NAME_GAP);
    this.object.add(this.label);
  }

  setName(name: string): void {
    rename(this.label, name);
  }

  /** Turns the head to `look`. */
  update(look: Look): void {
    // The model faces +z, so a yaw of 0 (toward −z) is half a turn, and looking up is a turn about −x.
    this.turn.rotation.set(-look.pitch, look.yaw + Math.PI, 0, "YXZ");
  }

  dispose(): void {
    this.label.element.remove();
    this.object.removeFromParent();
  }
}
