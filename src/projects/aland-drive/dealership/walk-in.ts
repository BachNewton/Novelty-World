import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Group, Matrix4, Mesh, MeshBasicNodeMaterial, RingGeometry, Vector3, type Node, type Object3D, type PerspectiveCamera, type Scene, type WebGPURenderer } from "three/webgpu";
import { cameraPosition, float, mix, normalWorld, positionWorld, reflect, smoothstep, vec3 } from "three/tsl";
import { themeColor } from "@/shared/lib/three/theme-color";
import { sharedUniform } from "../art/shared-uniform";
import { dealerMaterial, geometryOf, restingCar, type ExteriorId } from "../art/dealers";
import { Shell } from "../art/dealers/shell";
import { createCarView } from "../art/cars/model";
import { createCockpit } from "../art/cars/cockpit/view";
import { paintsOf } from "../art/cars/paints";
import { fitRoomVolume } from "../art/car-volume";
import type { LiveSun } from "../art/sun";
import type { DriveAudioState } from "../audio/model";
import type { WalkInput } from "../input/controls";
import { START_RING_M } from "../challenge/board";
import type { StartMark } from "../render/challenge-marks";
import { orderScene } from "../render/draw-order";
import { CARS as TUNINGS, type CarId } from "../sim/cars";
import { speedOf, type CarState } from "../sim/car-state";
import type { Units } from "../units";
import type { DealerInterior, Solid, Spot } from "./interior";
import { AT_CAR_M, BODY_RADIUS_M, carBox, carSpec, carsOnSpots } from "./rules";
import { boxDistance, outlineClearance, settle, solidDistance, type PlanBox } from "./plan";
import { DEALERSHIPS, type Dealership } from "./registry";
import type { GameAction } from "../input/controls";
import { dealerDoors, type DealerDoor } from "./doors";
import { createRoomLighting, type Daylight } from "./room-light";

/*
 * Walking round a dealership. At a dealership's door on the island its ring stands as a challenge's does, and F or the
 * d-pad's up there stops the drive and opens its room, in the world, where its building stands: the game goes on
 * drawing the island every frame from the walk-in's eye, so its windows look out on the island as it is, the hour, the
 * weather and the traffic going by. The player is an eye on foot, with no body, kept off the walls, the furniture and
 * the cars (`plan.ts`). At a car its figures show, and it can be revved, sat in and taken, which makes it the player's
 * car outside. Leaving puts the player back in their car where they left it, which stood there all along.
 *
 * The game holds this, and hands it a few of its own pieces (`WalkInHost`); every rule about a dealership is here.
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
/** The car must be slower than this to go in. */
const DOOR_SPEED_MS = 4;
/** From the seat the head turns this far either way, and tilts this far. */
const SEAT_TURN = (140 * Math.PI) / 180;
const SEAT_TILT = 0.5;
/** How fast the revs climb towards what the throttle asks and fall back off it, a share a second. */
const REV_RISE_PER_S = 5;
const REV_FALL_PER_S = 2.5;
/** An electric car has no idle: its motor's whine is revved from this. */
const ELECTRIC_IDLE_RPM = 400;
/** The ring on the floor round the way out: its band's width, a hand's height off the floor so no face shares its plane. */
const DOOR_RING_M = 0.1;
const DOOR_RING_LIFT_M = 0.015;
/** How bright the ring glows, and brighter once the player is in it. */
const DOOR_GLOW = 0.75;
const DOOR_GLOW_IN_REACH = 1.5;
/** How far past the room's own art the world keeps out: the building's walls round it, which its own walls stand in. */
const VOLUME_MARGIN_M = 0.4;
/** A pane's glass: how much of the view behind it it takes on as its own tint, and how much it mirrors head on and at a glancing angle. */
const GLASS_TINT = 0.1;
const GLASS_MIRROR = 0.04;
const GLASS_MIRROR_GLANCING = 0.7;
/** A car takes a little more of a room's ambient than the room does, its gloss catching what's round it. */
const CAR_AMBIENT_LIFT = 1.15;

/** What the page shows for the dealerships: a door's offer, the cover while entering, and inside, what's at hand. */
export type DealershipReading =
  | { kind: "door"; name: string; place: string }
  | { kind: "entering"; name: string }
  | {
      kind: "inside";
      name: string;
      /** At the door: F or the d-pad's up leaves. */
      door: boolean;
      /** The car at hand, if any: whether it's the player's already, and whether they're in its seat. */
      car: { id: CarId; yours: boolean; seated: boolean; revving: boolean } | null;
    };

/** What the walk-in tells the sound inside: the car at hand's engine as it's revved, from beside it or its seat. */
export type WalkInHeard = Pick<DriveAudioState, "vehicle" | "throttle" | "engine" | "paused" | "perspective">;

export interface WalkInHost {
  renderer: WebGPURenderer;
  /** The world's scene and camera: the room stands in the one and is seen through the other. */
  scene: Scene;
  camera: PerspectiveCamera;
  /** Where the scene's origin is, ETRS-TM35FIN metres: the sites are written in those. */
  worldOrigin: { east: number; north: number };
  /** Where a dealership's model stands in the scene, as its placement stands it (`render/dealers.ts`): its own metres to the scene's. */
  frameOf: (site: ExteriorId) => Matrix4;
  /** The day outside, which comes in through the windows. */
  daylight: Daylight;
  /** The player's car now, and which car it is. */
  car: () => CarState;
  carId: () => CarId;
  /** Makes a car the player's, as the Cars page does: drives it outside and keeps it. */
  takeCar: (id: CarId, door: DealerDoor) => void;
  walk: () => WalkInput;
  units: () => Units;
  hour: () => number;
  /** Whether the drive is free to go in: no challenge, map, menu or free camera. */
  canEnter: () => boolean;
  /** Whether a menu holds the game: nothing in the room moves. */
  held: () => boolean;
  /** The drive goes on: the game puts its cameras back where the car is. */
  resumed: () => void;
  onReading: (reading: DealershipReading | null) => void;
  /** The page covers the view while a room is built, then calls `covered`. */
  cover: (covered: () => void) => void;
}

interface StandingCar {
  id: CarId;
  spot: Spot;
  view: ReturnType<typeof createCarView>;
  /** Its footprint as it stands now, for walking and reaching: a turntable's car turns it. */
  solid: PlanBox;
}

interface Room {
  door: DealerDoor;
  interior: DealerInterior;
  /** The room's own metres to the scene's, and its turn on the island. */
  frame: Matrix4;
  yaw: number;
  /** The room's art, its panes and its way out, placed by its frame. */
  built: Group;
  /** Its cars, in the scene's own metres. */
  showing: Group;
  cars: StandingCar[];
  turntables: Mesh[];
  roomMesh: Mesh;
  windowMesh: Mesh | null;
  doorMesh: Mesh;
  /** The room's space, which the world keeps out of, in its own metres. */
  volume: Box3;
}

/** All of a room's panes as one mesh. */
function windowsOf(interior: DealerInterior, material: Mesh["material"]): Mesh | null {
  if (interior.windows.length === 0) return null;
  const positions = interior.windows.flatMap(({ corners: [a, b, c, d] }) => [...a, ...b, ...c, ...a, ...c, ...d]);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(Float32Array.from(positions), 3));
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, material);
  mesh.updateMatrix();
  return mesh;
}

/** The way out marked on the floor: a ring as wide as the door's reach. */
function doorRingOf({ door }: DealerInterior, material: Mesh["material"]): Mesh {
  const geometry = new RingGeometry(door.reachM - DOOR_RING_M, door.reachM, 64).rotateX(-Math.PI / 2);
  const mesh = new Mesh(geometry, material);
  mesh.position.set(door.at[0], DOOR_RING_LIFT_M, door.at[1]);
  mesh.updateMatrix();
  return mesh;
}

/** Compiles what's under `holding` for the world's scene, every part of it whether or not the camera sees it now. */
async function compileWhole(renderer: WebGPURenderer, holding: Object3D, camera: PerspectiveCamera, scene: Scene) {
  const culled: Object3D[] = [];
  holding.traverse((part) => {
    if (part.frustumCulled) culled.push(part);
    part.frustumCulled = false;
  });
  await renderer.compileAsync(holding, camera, scene);
  for (const part of culled) part.frustumCulled = true;
}

export function createWalkIn(host: WalkInHost) {
  const { renderer, camera } = host;
  const lighting = createRoomLighting(host.daylight);
  const roomMaterial = dealerMaterial({ kind: "lamps", light: lighting });
  roomMaterial.name = "dealer-room";
  const sun: LiveSun = { toSun: lighting.overhead };
  /** A car's colour, lit by its sun overhead, then by the room's ambient, its lamps and the day reaching where it is. */
  const carHazed = (colour: Node<"vec3">) => lighting.onCar(colour, CAR_AMBIENT_LIFT);
  const doorGlow = sharedUniform(DOOR_GLOW);
  const doorMaterial = new MeshBasicNodeMaterial();
  doorMaterial.name = "dealer-door";
  const mark = themeColor("--color-aland-drive-dealer-mark");
  doorMaterial.colorNode = vec3(mark.r, mark.g, mark.b).mul(doorGlow);

  // A pane is the view behind it with a touch of glass: a little of the glass's own colour, and the room mirrored in it,
  // most at a glancing angle, which is what makes a lit room's windows mirrors by night.
  const glass = new MeshBasicNodeMaterial();
  glass.name = "dealer-window";
  const toEye = cameraPosition.sub(positionWorld).normalize();
  const glancing = float(1).sub(normalWorld.normalize().dot(toEye).abs()).pow(5);
  const mirroring = mix(float(GLASS_MIRROR), float(GLASS_MIRROR_GLANCING), glancing);
  const mirrored = reflect(toEye.negate(), normalWorld.normalize());
  const roomSeen = mix(lighting.mirrors[0], lighting.mirrors[1], smoothstep(float(0.05), float(0.5), mirrored.y)).mul(lighting.ambient.add(0.3));
  const tint = themeColor("--color-aland-drive-dealer-glass");
  const glassCover = mirroring.add(GLASS_TINT);
  glass.colorNode = vec3(tint.r, tint.g, tint.b).mul(GLASS_TINT).add(roomSeen.mul(mirroring)).div(glassCover);
  glass.opacityNode = glassCover;
  glass.transparent = true;
  glass.depthWrite = false;
  glass.side = DoubleSide;

  const doors = dealerDoors(host.worldOrigin);
  // Every room's definition, built once after the drive starts: going in then waits only for its cars.
  const interiors = new Map<Dealership, DealerInterior>();
  const ready = Promise.all(DEALERSHIPS.map(async (dealership) => interiors.set(dealership, await dealership.load())));

  let phase: "outside" | "entering" | "inside" = "outside";
  /** The door being gone in at, until the page's cover shows. */
  let covering: DealerDoor | null = null;
  let room: Room | null = null;
  const at = { x: 0, z: 0, yaw: 0, pitch: 0 };
  let seat: { car: StandingCar; cockpit: ReturnType<typeof createCockpit>; chaseShell: BufferGeometry; look: { yaw: number; pitch: number } } | null = null;
  let revs = { car: null as CarId | null, rpm: 0, throttle: 0 };
  let turnedS = 0;
  const drag = { x: 0, y: 0, down: false };
  let shown = "";
  const placed = new Vector3();

  const onPointerDown = (event: PointerEvent) => {
    if (phase !== "inside" || event.button !== 0) return;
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

  const doorInReach = (): DealerDoor | null => {
    if (!host.canEnter()) return null;
    const car = host.car();
    if (speedOf(car) > DOOR_SPEED_MS) return null;
    for (const door of doors) {
      const [dx, dz] = [car.position[0] - door.x, car.position[2] - door.z];
      if (dx * dx + dz * dz < START_RING_M * START_RING_M) return door;
    }
    return null;
  };

  const solids = (): (Solid | PlanBox)[] => (room ? [...room.interior.solids, ...room.cars.map(({ solid }) => solid)] : []);

  const carAtHand = (): StandingCar | null => {
    if (!room) return null;
    if (seat) return seat.car;
    let nearest: StandingCar | null = null;
    let best = AT_CAR_M;
    for (const car of room.cars) {
      const distance = boxDistance(car.solid, at.x, at.z);
      if (distance < best) [nearest, best] = [car, distance];
    }
    return nearest;
  };
  const atDoor = () => !seat && room !== null && Math.hypot(at.x - room.interior.door.at[0], at.z - room.interior.door.at[1]) < room.interior.door.reachM;

  const turnAngle = (spot: Spot) => {
    if (spot.turntable === undefined || !room) return 0;
    return (turnedS / room.interior.turntables[spot.turntable].turnSeconds) * Math.PI * 2;
  };

  /** A car on its spot as it stands now, in the scene: the room turns it on to the island. */
  const standing = (car: StandingCar, frame: Matrix4, yaw: number) => {
    placed.set(...car.spot.at).applyMatrix4(frame);
    return restingCar(carSpec(car.id), [placed.x, placed.y, placed.z], yaw + car.spot.yaw + turnAngle(car.spot));
  };

  const buildRoom = (door: DealerDoor, interior: DealerInterior): Room => {
    const origin = interior.origin ?? [0, 0, 0];
    const frame = host.frameOf(door.site.id).clone().multiply(new Matrix4().makeTranslation(...origin));
    const built = new Group();
    built.matrixAutoUpdate = false;
    built.matrix.copy(frame);
    const roomMesh = new Mesh(geometryOf(interior.room), roomMaterial);
    roomMesh.updateMatrix();
    built.add(roomMesh);
    const turntables = interior.turntables.map(({ soup, centre }) => {
      const mesh = new Mesh(geometryOf(soup), roomMaterial);
      mesh.position.set(...centre);
      mesh.matrixAutoUpdate = true;
      built.add(mesh);
      return mesh;
    });
    const windowMesh = windowsOf(interior, glass);
    if (windowMesh) built.add(windowMesh);
    const doorMesh = doorRingOf(interior, doorMaterial);
    built.add(doorMesh);
    built.updateMatrixWorld(true);

    const showing = new Group();
    const cars = carsOnSpots(interior).map(({ id, spot }, index): StandingCar => {
      const spec = carSpec(id);
      const paints = paintsOf(spec);
      const view = createCarView(showing, sun, spec, "hero", { hazed: carHazed, paint: paints[(index * 3) % paints.length] });
      return { id, spot, view, solid: carBox(spec, spot) };
    });
    const yaw = door.site.yaw;
    for (const car of cars) car.view.draw(standing(car, frame, yaw));

    roomMesh.geometry.computeBoundingBox();
    const volume = (roomMesh.geometry.boundingBox ?? new Box3()).clone().expandByScalar(VOLUME_MARGIN_M);
    return { door, interior, frame, yaw, built, showing, cars, turntables, roomMesh, windowMesh, doorMesh, volume };
  };

  const disposeRoom = (gone: Room) => {
    host.scene.remove(gone.built, gone.showing);
    for (const { view: car } of gone.cars) car.dispose();
    gone.roomMesh.geometry.dispose();
    for (const mesh of gone.turntables) mesh.geometry.dispose();
    gone.windowMesh?.geometry.dispose();
    gone.doorMesh.geometry.dispose();
  };

  const standUp = () => {
    if (!seat) return;
    const { car, cockpit, chaseShell } = seat;
    car.view.pivot.remove(cockpit.interior);
    car.view.shell.geometry = chaseShell;
    cockpit.dispose();
    seat = null;
    // Stood up beside the driver's door, clear of the car.
    const spec = carSpec(car.id);
    const yaw = car.spot.yaw + turnAngle(car.spot);
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const side = -(spec.shadowHalf[0] + BODY_RADIUS_M + 0.25);
    [at.x, at.z] = settle(room?.interior.floor ?? [], solids(), car.spot.at[0] + side * c, car.spot.at[2] - side * s, BODY_RADIUS_M);
    at.yaw = yaw - Math.PI / 2;
  };

  const sitIn = (car: StandingCar) => {
    const spec = carSpec(car.id);
    const cockpit = createCockpit(spec, { sun, hazed: carHazed, glowing: float(0.6), units: host.units(), glass: car.view.art.glass });
    car.view.pivot.add(cockpit.interior);
    car.view.pivot.children.unshift(car.view.pivot.children.pop() ?? cockpit.interior);
    const chaseShell = car.view.shell.geometry;
    car.view.shell.geometry = cockpit.shell;
    cockpit.fit();
    seat = { car, cockpit, chaseShell, look: { yaw: 0, pitch: -0.12 } };
  };

  /** Goes in: the drive stops and the page covers the view at once, and the room is built once the cover shows. */
  const enter = (door: DealerDoor) => {
    const interior = interiors.get(door.dealership);
    if (!interior || phase !== "outside") return;
    phase = "entering";
    covering = door;
    tell();
    host.cover(() => {
      if (covering === door) open(door, interior);
    });
  };

  const open = (door: DealerDoor, interior: DealerInterior) => {
    covering = null;
    const building = buildRoom(door, interior);
    room = building;
    lighting.set(interior.light, interior.windows, building.frame);
    [at.x, at.z] = interior.door.at;
    at.yaw = interior.door.yaw;
    at.pitch = 0;
    turnedS = 0;
    // The cars' pipelines are each car's own (a car's material bakes its own numbers): built under the cover, before
    // the room joins the world, so it opens whole.
    const holding = new Group();
    holding.add(building.built, building.showing);
    void compileWhole(renderer, holding, camera, host.scene).then(() => {
      if (room !== building) return;
      host.scene.add(building.built, building.showing);
      orderScene(host.scene);
      phase = "inside";
    });
  };

  const leave = () => {
    standUp();
    if (room) disposeRoom(room);
    room = null;
    phase = "outside";
    revs = { car: null, rpm: 0, throttle: 0 };
    host.resumed();
  };

  const take = (car: StandingCar) => {
    if (room && car.id !== host.carId()) host.takeCar(car.id, room.door);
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

  const read = (): DealershipReading | null => {
    if (phase === "outside") {
      const door = doorInReach();
      const interior = door && interiors.get(door.dealership);
      return door && interior ? { kind: "door", name: interior.name, place: door.site.place } : null;
    }
    if (phase === "entering") {
      const going = room?.door ?? covering;
      return going && { kind: "entering", name: interiors.get(going.dealership)?.name ?? "" };
    }
    if (!room) return null;
    const car = carAtHand();
    return { kind: "inside", name: room.interior.name, door: atDoor(), car: car && { id: car.id, yours: car.id === host.carId(), seated: seat?.car === car, revving: revs.car === car.id && revs.throttle > 0.05 } };
  };

  const tell = () => {
    const reading = read();
    const key = JSON.stringify(reading);
    if (key === shown) return;
    shown = key;
    host.onReading(reading);
  };

  return {
    /** Starts building every room's definition: after the drive has started, out of the first load's way. */
    ready,
    /** Each door as a ring on the island, painted as a dealership's. */
    marks: (): StartMark[] => doors.map(({ x, z }) => ({ x, z, tone: "dealer" })),
    /** Whether the drive is held for a dealership: from the moment the player goes in to the moment they leave. */
    holds: () => phase !== "outside",
    inside: () => phase === "inside",
    /** The pipelines a room needs, built before the drive in the world's scene: its material's, its panes' and its way out's. */
    async compile() {
      const holding = new Group();
      const shell = new Shell();
      shell.box([-1, 0, -1], [1, 1, 1], "dealer-concrete");
      const mesh = new Mesh(geometryOf(shell.build()), roomMaterial);
      const pane = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(9), 3)).setAttribute("normal", new BufferAttribute(new Float32Array(9), 3));
      const panes = new Mesh(pane, glass);
      const ring = new Mesh(new RingGeometry(0.9, 1, 8), doorMaterial);
      holding.add(mesh, panes, ring);
      await compileWhole(renderer, holding, camera, host.scene);
      mesh.geometry.dispose();
      pane.dispose();
      ring.geometry.dispose();
    },
    /** F or the d-pad's up, or another game action: what it does here, if anything. True when it was this system's. */
    onAction(action: GameAction): boolean {
      if (phase === "outside") {
        if (action !== "challenge") return false;
        const door = doorInReach();
        if (!door) return false;
        enter(door);
        return true;
      }
      if (phase !== "inside" || host.held()) return action !== "mute";
      const car = carAtHand();
      if (action === "challenge") {
        if (atDoor()) leave();
        else if (car) take(car);
      }
      if (action === "cockpit") {
        if (seat) standUp();
        else if (car) sitIn(car);
      }
      return action !== "mute";
    },
    /** Outside and on the way in, what the page shows: a door in reach, or the cover. */
    tellOutside() {
      if (phase !== "inside") tell();
    },
    /** A frame inside: walks, turns the tables, revs, keeps the world out of the room and puts the world's camera at the eye. */
    frame(seconds: number) {
      tell();
      if (phase !== "inside" || !room) return;
      const held = host.held();
      const input = held ? { forward: 0, right: 0, turn: 0, tilt: 0, rev: 0, jog: false } : host.walk();
      const dragX = held ? 0 : drag.x;
      const dragY = held ? 0 : drag.y;
      drag.x = 0;
      drag.y = 0;
      if (!held) turnedS += seconds;

      if (seat) {
        seat.look.yaw = Math.max(-SEAT_TURN, Math.min(SEAT_TURN, seat.look.yaw + input.turn * TURN_PER_S * seconds - dragX * DRAG_PER_PX));
        seat.look.pitch = Math.max(-SEAT_TILT, Math.min(SEAT_TILT, seat.look.pitch + input.tilt * TILT_PER_S * seconds - dragY * DRAG_PER_PX));
      } else {
        at.yaw += input.turn * TURN_PER_S * seconds - dragX * DRAG_PER_PX;
        at.pitch = Math.max(-MOST_TILT, Math.min(MOST_TILT, at.pitch + input.tilt * TILT_PER_S * seconds - dragY * DRAG_PER_PX));
        const [c, s] = [Math.cos(at.yaw), Math.sin(at.yaw)];
        const step = (input.jog ? JOG_MS : WALK_MS) * seconds;
        const ahead = Math.max(-1, Math.min(1, input.forward));
        const across = Math.max(-1, Math.min(1, input.right));
        const x = at.x + (-s * ahead + c * across) * step;
        const z = at.z + (-c * ahead - s * across) * step;
        [at.x, at.z] = settle(room.interior.floor, solids(), x, z, BODY_RADIUS_M);
      }

      for (const car of room.cars) {
        if (car.spot.turntable === undefined) continue;
        car.view.draw(standing(car, room.frame, room.yaw));
        // Solid where it stands now, so the player can walk up between its corners; one it sweeps into is pushed aside.
        car.solid = carBox(carSpec(car.id), { at: car.spot.at, yaw: car.spot.yaw + turnAngle(car.spot) });
      }
      const { turntables } = room.interior;
      room.turntables.forEach((mesh, index) => {
        mesh.rotation.y = (turnedS / turntables[index].turnSeconds) * Math.PI * 2;
      });

      doorGlow.value = atDoor() ? DOOR_GLOW_IN_REACH : DOOR_GLOW;
      const hand = carAtHand();
      const throttle = hand ? Math.max(input.rev, seat ? Math.max(input.forward, 0) : 0) : 0;
      const sounding = hand && (seat || revs.car === hand.id || throttle > 0) ? hand : null;
      if (sounding) stepRevs(sounding.id, throttle, seconds);
      else revs = { car: null, rpm: 0, throttle: 0 };

      fitRoomVolume(room.frame, room.volume);
      if (seat) {
        const state = standing(seat.car, room.frame, room.yaw);
        seat.cockpit.read(state, { engine: { gear: 0, rpm: revs.rpm, load: revs.throttle, shiftLeftS: 0, reversing: false }, hour: host.hour(), outsideC: 18 });
        seat.car.view.pivot.updateWorldMatrix(true, false);
        camera.position.copy(seat.cockpit.eye).applyMatrix4(seat.car.view.pivot.matrixWorld);
        camera.rotation.set(seat.look.pitch, room.yaw + seat.car.spot.yaw + turnAngle(seat.car.spot) + seat.look.yaw, 0, "YXZ");
      } else {
        camera.position.set(at.x, EYE_M, at.z).applyMatrix4(room.frame);
        camera.rotation.set(at.pitch, room.yaw + at.yaw, 0, "YXZ");
      }
      if (camera.fov !== FIELD_OF_VIEW) {
        camera.fov = FIELD_OF_VIEW;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
    },
    /** The camera's near plane inside: from the seat, the dash is a hand away. */
    nearM: () => (seat ? SEATED_NEAR_M : NEAR_M),
    /** What the sound hears inside: the car at hand's engine, revved, or none. */
    heard: (): WalkInHeard => ({
      vehicle: revs.car ?? host.carId(),
      throttle: revs.throttle,
      engine: { gear: 0, rpm: revs.rpm, load: revs.throttle, shiftLeftS: 0 },
      paused: revs.car === null,
      perspective: seat ? "inside" : "outside",
    }),
    /** For the tools: goes in at a dealership by its site, from wherever the car is. */
    enterAt(site: string) {
      const door = doors.find(({ dealership }) => dealership.site === site);
      if (!door) throw new Error(`no dealership at ${site}`);
      enter(door);
    },
    /** For the tools: where the eye stands and looks, in the room's metres. */
    standAt(x: number, z: number, yaw: number, pitch = 0) {
      Object.assign(at, { x, z, yaw, pitch });
    },
    /** For the tools: how far a point of the floor is from the nearest wall, solid or car, in the room's metres; negative off the floor or inside one. */
    clearance(x: number, z: number) {
      if (!room) throw new Error("not inside a dealership");
      return Math.min(outlineClearance(room.interior.floor, x, z), ...solids().map((solid) => solidDistance(solid, x, z)));
    },
    /** For the tools: sits in the car on a spot, or stands up with null. */
    sitAt(spot: number | null) {
      if (spot === null) standUp();
      else if (room) {
        standUp();
        sitIn(room.cars[spot]);
      }
    },
    leave: () => {
      if (phase === "inside") leave();
    },
    /** For the tools: every door on the island, in the scene's metres. */
    doors: () => doors.map(({ dealership, x, z }) => ({ site: dealership.site, x, z })),
    state: () => ({
      phase,
      site: room?.door.site.id ?? null,
      at: { ...at },
      cars: room?.cars.map(({ id }) => id) ?? [],
      reading: read(),
      room: room && {
        door: room.interior.door,
        spots: room.cars.map(({ spot }) => spot),
        floor: room.interior.floor,
        /** Each pane's middle and the way across it on the floor plan, in the room's metres, and its area. */
        windows: room.interior.windows.map(({ corners: [a, b, c] }) => ({
          at: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2],
          across: [(b[1] - a[1]) * (c[2] - b[2]) - (b[2] - a[2]) * (c[1] - b[1]), (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])],
          areaM2: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]),
        })),
      },
    }),
    dispose() {
      if (room) disposeRoom(room);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      roomMaterial.dispose();
      doorMaterial.dispose();
      glass.dispose();
    },
  };
}

export type WalkIn = ReturnType<typeof createWalkIn>;
