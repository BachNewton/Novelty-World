import type { Matrix4, PerspectiveCamera, Scene, WebGPURenderer } from "three/webgpu";
import type { CarArts } from "../art/cars/model";
import type { ExteriorId } from "../art/dealers";
import type { DealerDoor } from "../dealership/doors";
import { createDealershipWalkIn, type DealershipReading } from "../dealership/walk-in";
import type { StandingCar } from "../homes/garage";
import { createHomeVisits, type HomeReading, type HomeVisitsHost } from "../homes/visit";
import type { GameAction, WalkInput } from "../input/controls";
import type { HomeViews } from "../render/homes";
import type { Built } from "../sim/built";
import type { CarId } from "../sim/cars";
import type { CarState } from "../sim/car-state";
import type { Units } from "../units";
import { createFoot, type HeardOnFoot } from "./foot";
import type { RoomMaterials } from "./room-materials";

/*
 * The walk-in: the player out of the car and on foot, in a dealership or at home, as one state the game reads. While
 * it's on foot the drive is held and every simulated car is away, theirs with them, terrace, balcony and yard
 * included, as they are from driving into a garage (`homes/in-garage.ts`); each kind of place says only how it's gone
 * into, what a car there does and how it's left.
 */

/** How much of the world's sound comes through a room's walls to the player walking in it. */
const HEARD_INDOORS = 0.35;
/** How quickly the sound follows a step out of doors, a share a second. */
const HEARD_PER_S = 5;

export interface WalkInHost {
  renderer: WebGPURenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  worldOrigin: { east: number; north: number };
  frameOf: (site: ExteriorId) => Matrix4;
  rooms: RoomMaterials;
  homes: HomeViews;
  /** Car art, shared with the car being driven. */
  arts: CarArts;
  /** A car's light where homes are. */
  carLight: HomeVisitsHost["carLight"];
  car: () => CarState;
  carId: () => CarId;
  carPaint: () => number;
  takeCar: (id: CarId, door: DealerDoor) => void;
  driveCar: (car: StandingCar) => void;
  putCar: (state: CarState) => void;
  groundReady: (site: string) => boolean;
  setBuilt: (name: string, built: Built | null) => void;
  walk: () => WalkInput;
  units: () => Units;
  hour: () => number;
  /** Whether the drive is free to go in: no challenge, map, menu or free camera. */
  canEnter: () => boolean;
  held: () => boolean;
  resumed: () => void;
  onReading: (reading: DealershipReading | null) => void;
  onHome: (reading: HomeReading | null) => void;
  cover: (covered: () => void) => void;
}

export function createWalkIn(host: WalkInHost) {
  const { renderer, camera, units, hour } = host;
  const foot = createFoot({ renderer, camera, units, hour });
  let homeHolds = () => false;
  const dealership = createDealershipWalkIn({ ...host, foot, canEnter: () => host.canEnter() && !homeHolds() });
  const home = createHomeVisits({ ...host, foot, views: host.homes, canEnter: () => host.canEnter() && !dealership.holds(), onReading: host.onHome });
  homeHolds = home.holds;
  let share = 1;

  return {
    dealership,
    home,
    ready: dealership.ready,
    compile: () => dealership.compile(),
    marks: () => dealership.marks(),
    /** Whether the drive is held: from the moment the player goes in or gets out to the moment they're back in a car. */
    holds: () => dealership.holds() || home.holds(),
    /** On foot: the world is drawn from the eye, and the simulated cars are away. */
    inside: () => dealership.inside() || home.holds(),
    /** The actions first: true when it was the walk-in's. */
    onAction: (action: GameAction): boolean => (dealership.holds() ? dealership.onAction(action) : home.onAction(action) || dealership.onAction(action)),
    tellOutside() {
      dealership.tellOutside();
      home.tell();
    },
    /** A frame on foot, wherever it is. */
    frame(seconds: number) {
      let wanted = HEARD_INDOORS;
      if (home.holds()) {
        home.frame(seconds);
        if (!home.indoors()) wanted = 1;
        share += (wanted - share) * Math.min(1, HEARD_PER_S * seconds);
      } else {
        dealership.frame(seconds);
        share = wanted;
      }
    },
    nearM: foot.nearM,
    heard: (): HeardOnFoot => foot.heard(host.carId()),
    /** How much of the world is heard where the player stands: all of it out of doors. */
    heardShare: () => share,
    dispose() {
      dealership.dispose();
      home.dispose();
      foot.dispose();
    },
  };
}

export type WalkIn = ReturnType<typeof createWalkIn>;
