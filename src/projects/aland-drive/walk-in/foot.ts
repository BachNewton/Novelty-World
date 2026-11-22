import { float } from "three/tsl";
import { Vector3, type BufferGeometry, type Matrix4, type Node, type PerspectiveCamera, type WebGPURenderer } from "three/webgpu";
import { createCockpit } from "../art/cars/cockpit/view";
import type { createCarView } from "../art/cars/model";
import type { Sun } from "../art/sun";
import type { DriveAudioState } from "../audio/model";
import { boxDistance, settle, type PlanBox } from "./plan";
import { AT_CAR_M, carSpec } from "../dealership/rules";
import type { WalkInput } from "../input/controls";
import { CARS as TUNINGS, type CarId } from "../sim/cars";
import type { CarState } from "../sim/car-state";
import type { Units } from "../units";
import type { Place, Solid, Spot } from "./place";
import { BODY_RADIUS_M, canStand, floorUnder, inTheWay, walk, type Footing, type LandAt } from "./walk";

/*
 * The player on foot in a place (`place.ts`), whatever the place: an eye with no body, walked by the place's floors
 * and solids up its steps and stairs, at a car near enough to rev or sit in, and the world's camera put at the eye.
 * A kind of place (a dealership, a home) says what a car or a door there does; it never walks of its own.
 */

const EYE_M = 1.62;
const WALK_MS = 1.7;
/** Shift or a click of the left stick held: a light jog across the floor, not a run. */
const JOG_MS = 3;
const TURN_PER_S = 2.2;
const TILT_PER_S = 1.4;
const DRAG_PER_PX = 0.0035;
const MOST_TILT = 1.2;
const FIELD_OF_VIEW = 68;
const NEAR_M = 0.1;
const SEATED_NEAR_M = 0.03;
/** How quickly the eye follows the floor up and down a step, a share a second. */
const EYE_RISE_PER_S = 16;
/** From the seat the head turns this far either way, and tilts this far. */
const SEAT_TURN = (140 * Math.PI) / 180;
const SEAT_TILT = 0.5;
/** How fast the revs climb towards what the throttle asks and fall back off it, a share a second. */
const REV_RISE_PER_S = 5;
const REV_FALL_PER_S = 2.5;
/** An electric car has no idle: its motor's whine is revved from this. */
const ELECTRIC_IDLE_RPM = 400;
/** A car is at hand only from the floor it stands on, not from the one over it. */
const SAME_STOREY_M = 1;
const STILL: WalkInput = { forward: 0, right: 0, turn: 0, tilt: 0, rev: 0, jog: false };

/** A car standing where the player walks, as it stands now. */
export interface FootCar {
  id: CarId;
  view: ReturnType<typeof createCarView>;
  spot: Spot;
  solid: PlanBox & { bottom?: number; top?: number };
  /** As it's drawn. */
  state: CarState;
}

/** Where the player walks: the place, where it stands in the scene, its land and what's standing in it. */
export interface Walked {
  place: Place;
  frame: Matrix4;
  yaw: number;
  land?: LandAt;
  cars: () => readonly FootCar[];
}

/** How far the instruments light for a player sat in a standing car: one node, so every seat is one shader. */
export const SEATED_GLOW = float(0.6);

export interface FootHost {
  renderer: WebGPURenderer;
  camera: PerspectiveCamera;
  units: () => Units;
  hour: () => number;
}

/** What the sound hears on foot: the car at hand's engine as it's revved, from beside it or its seat. */
export type HeardOnFoot = Pick<DriveAudioState, "vehicle" | "throttle" | "engine" | "paused" | "perspective">;

export function createFoot({ renderer, camera, units, hour }: FootHost) {
  let walked: Walked | null = null;
  let body: Footing = { x: 0, y: 0, z: 0 };
  let eyeY = 0;
  const look = { yaw: 0, pitch: 0 };
  let seat: { car: FootCar; from: Footing; cockpit: ReturnType<typeof createCockpit>; chaseShell: BufferGeometry; look: { yaw: number; pitch: number } } | null = null;
  let revs = { car: null as CarId | null, rpm: 0, throttle: 0 };
  const drag = { x: 0, y: 0, down: false };
  const eye = new Vector3();

  const onPointerDown = (event: PointerEvent) => {
    if (!walked || event.button !== 0) return;
    drag.down = true;
    renderer.domElement.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag.down) return;
    drag.x += event.movementX;
    drag.y += event.movementY;
  };
  const onPointerUp = () => {
    drag.down = false;
  };
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerup", onPointerUp);

  const solids = (): (Solid | PlanBox)[] => (walked ? [...walked.place.solids, ...walked.cars().map(({ solid }) => solid)] : []);

  const carAtHand = (): FootCar | null => {
    if (!walked) return null;
    if (seat) return seat.car;
    let nearest: FootCar | null = null;
    let best = AT_CAR_M;
    for (const car of walked.cars()) {
      const { bottom } = car.solid;
      if (bottom !== undefined && Math.abs(bottom - body.y) > SAME_STOREY_M) continue;
      const distance = boxDistance(car.solid, body.x, body.z);
      if (distance < best) [nearest, best] = [car, distance];
    }
    return nearest;
  };

  /** The revs a car's engine is at, climbing towards what the throttle asks and falling back to idle. */
  const stepRevs = (id: CarId, throttle: number, seconds: number) => {
    const { idleRpm, redlineRpm } = TUNINGS[id].gearbox;
    const idle = idleRpm > 0 ? idleRpm : ELECTRIC_IDLE_RPM;
    if (revs.car !== id) revs = { car: id, rpm: idle, throttle: 0 };
    const wanted = idle + throttle * (redlineRpm * 0.97 - idle);
    const rate = wanted > revs.rpm ? REV_RISE_PER_S : REV_FALL_PER_S;
    revs.rpm += (wanted - revs.rpm) * (1 - Math.exp(-rate * seconds));
    revs.throttle = throttle;
  };

  const standUp = () => {
    if (!seat || !walked) return;
    const { car, from, cockpit, chaseShell } = seat;
    car.view.pivot.remove(cockpit.interior);
    car.view.shell.geometry = chaseShell;
    cockpit.dispose();
    seat = null;
    // Stood up beside the driver's door, clear of the car, or where they got in from where there's no room.
    const { place, land } = walked;
    const { at, yaw } = car.spot;
    const side = -(carSpec(car.id).shadowHalf[0] + BODY_RADIUS_M + 0.25);
    const all = solids();
    const [x, z] = settle(place.within, inTheWay(all, at[1]), at[0] + side * Math.cos(yaw), at[2] - side * Math.sin(yaw), BODY_RADIUS_M);
    const y = floorUnder(place, x, from.y, z, land);
    body = y !== null && canStand(place, all, { x, y, z }, land) ? { x, y, z } : from;
    look.yaw = yaw - Math.PI / 2;
  };

  return {
    /** Puts the player on foot in a place, looking along `yaw`. */
    begin(next: Walked, at: Footing, yaw: number) {
      walked = next;
      body = { ...at };
      eyeY = at.y;
      look.yaw = yaw;
      look.pitch = 0;
      drag.x = 0;
      drag.y = 0;
    },
    end() {
      standUp();
      walked = null;
      drag.down = false;
      revs = { car: null, rpm: 0, throttle: 0 };
    },
    carAtHand,
    sitIn(car: FootCar, lit: { sun: Sun; hazed: (colour: Node<"vec3">) => Node<"vec3"> }) {
      standUp();
      const cockpit = createCockpit(carSpec(car.id), { ...lit, glowing: SEATED_GLOW, units: units(), glass: car.view.art.glass });
      car.view.pivot.add(cockpit.interior);
      car.view.pivot.children.unshift(car.view.pivot.children.pop() ?? cockpit.interior);
      const chaseShell = car.view.shell.geometry;
      car.view.shell.geometry = cockpit.shell;
      cockpit.fit();
      seat = { car, from: { ...body }, cockpit, chaseShell, look: { yaw: 0, pitch: -0.12 } };
    },
    standUp,
    seated: () => seat?.car ?? null,
    revving: (id: CarId) => revs.car === id && revs.throttle > 0.05,
    /** A frame on foot: walks, looks, revs and puts the world's camera at the eye. `input` is null while a menu holds the game. */
    step(seconds: number, input: WalkInput | null) {
      if (!walked) return;
      const { place, land, frame, yaw } = walked;
      const asked = input ?? STILL;
      const dragX = input ? drag.x : 0;
      const dragY = input ? drag.y : 0;
      drag.x = 0;
      drag.y = 0;
      if (seat) {
        seat.look.yaw = Math.max(-SEAT_TURN, Math.min(SEAT_TURN, seat.look.yaw + asked.turn * TURN_PER_S * seconds - dragX * DRAG_PER_PX));
        seat.look.pitch = Math.max(-SEAT_TILT, Math.min(SEAT_TILT, seat.look.pitch + asked.tilt * TILT_PER_S * seconds - dragY * DRAG_PER_PX));
      } else if (input) {
        look.yaw += asked.turn * TURN_PER_S * seconds - dragX * DRAG_PER_PX;
        look.pitch = Math.max(-MOST_TILT, Math.min(MOST_TILT, look.pitch + asked.tilt * TILT_PER_S * seconds - dragY * DRAG_PER_PX));
        const [cos, sin] = [Math.cos(look.yaw), Math.sin(look.yaw)];
        const stride = (asked.jog ? JOG_MS : WALK_MS) * seconds;
        const ahead = Math.max(-1, Math.min(1, asked.forward));
        const across = Math.max(-1, Math.min(1, asked.right));
        body = walk(place, solids(), body, (-sin * ahead + cos * across) * stride, (-cos * ahead - sin * across) * stride, land);
        eyeY += (body.y - eyeY) * (1 - Math.exp(-EYE_RISE_PER_S * seconds));
      }

      const hand = carAtHand();
      const throttle = hand ? Math.max(asked.rev, seat ? Math.max(asked.forward, 0) : 0) : 0;
      const sounding = hand && (seat || revs.car === hand.id || throttle > 0) ? hand : null;
      if (sounding) stepRevs(sounding.id, throttle, seconds);
      else revs = { car: null, rpm: 0, throttle: 0 };

      if (seat) {
        const { car, cockpit } = seat;
        cockpit.read(car.state, { engine: { gear: 0, rpm: revs.rpm, load: revs.throttle, shiftLeftS: 0, reversing: false }, hour: hour(), outsideC: 18 });
        car.view.pivot.updateWorldMatrix(true, false);
        camera.position.copy(cockpit.eye).applyMatrix4(car.view.pivot.matrixWorld);
        camera.rotation.set(seat.look.pitch, yaw + car.spot.yaw + seat.look.yaw, 0, "YXZ");
      } else {
        eye.set(body.x, eyeY + EYE_M, body.z);
        camera.position.copy(eye).applyMatrix4(frame);
        camera.rotation.set(look.pitch, yaw + look.yaw, 0, "YXZ");
      }
      camera.up.set(0, 1, 0);
      if (camera.fov !== FIELD_OF_VIEW) {
        camera.fov = FIELD_OF_VIEW;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
    },
    /** The camera's near plane on foot: from the seat, the dash is a hand away. */
    nearM: () => (seat ? SEATED_NEAR_M : NEAR_M),
    heard: (otherwise: CarId): HeardOnFoot => ({
      vehicle: revs.car ?? otherwise,
      throttle: revs.throttle,
      engine: { gear: 0, rpm: revs.rpm, load: revs.throttle, shiftLeftS: 0 },
      paused: revs.car === null,
      perspective: seat ? "inside" : "outside",
    }),
    /** Where the body stands and the eye looks, in the place's own metres. */
    at: () => ({ ...body, yaw: look.yaw, pitch: look.pitch }),
    /** For the tools: stands the body and turns the eye. */
    standAt(to: Footing, yaw: number, pitch = 0) {
      body = { ...to };
      eyeY = to.y;
      look.yaw = yaw;
      look.pitch = pitch;
    },
    solids,
    dispose() {
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
    },
  };
}

export type Foot = ReturnType<typeof createFoot>;
