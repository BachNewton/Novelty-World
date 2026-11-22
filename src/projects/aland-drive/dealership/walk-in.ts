import { Box3, BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshBasicNodeMaterial, RingGeometry, Vector3, type Node, type PerspectiveCamera, type Scene, type WebGPURenderer } from "three/webgpu";
import { vec3 } from "three/tsl";
import { themeColor } from "@/shared/lib/three/theme-color";
import { sharedUniform } from "../art/shared-uniform";
import { geometryOf, restingCar, type ExteriorId } from "../art/dealers";
import { Shell } from "../art/dealers/shell";
import { createCarView } from "../art/cars/model";
import { paintsOf } from "../art/cars/paints";
import { fitRoomVolume } from "../art/car-volume";
import type { LiveSun } from "../art/sun";
import type { GameAction, WalkInput } from "../input/controls";
import { START_RING_M } from "../challenge/board";
import type { StartMark } from "../render/challenge-marks";
import { orderScene } from "../render/draw-order";
import type { CarId } from "../sim/cars";
import { speedOf, type CarState } from "../sim/car-state";
import { compileWhole } from "../walk-in/compile";
import type { Foot, FootCar } from "../walk-in/foot";
import { glassMaterial } from "../walk-in/glass";
import { outlineClearance, solidDistance } from "../walk-in/plan";
import type { Place } from "../walk-in/place";
import type { RoomMaterials } from "../walk-in/room-materials";
import type { DealerInterior, Spot } from "./interior";
import { carBox, carSpec, carsOnSpots } from "./rules";
import { DEALERSHIPS, type Dealership } from "./registry";
import { dealerDoors, type DealerDoor } from "./doors";

/*
 * Walking round a dealership. At a dealership's door on the island its ring stands as a challenge's does, and F or the
 * d-pad's up there stops the drive and opens its room, in the world, where its building stands: the game goes on
 * drawing the island every frame from the walk-in's eye, so its windows look out on the island as it is, the hour, the
 * weather and the traffic going by. The player walks it as any place is walked (`walk-in/foot.ts`), kept off the
 * walls, the furniture and the cars. At a car its figures show, and it can be revved, sat in and taken, which makes it the player's
 * car outside. Leaving puts the player back in their car where they left it, which stood there all along.
 *
 * The walk-in holds this (`walk-in/walk-in.ts`) and hands it a few of the game's pieces (`DealershipHost`); every rule
 * about a dealership is here.
 */

/** The car must be slower than this to go in. */
const DOOR_SPEED_MS = 4;
/** The ring on the floor round the way out: its band's width, a hand's height off the floor so no face shares its plane. */
const DOOR_RING_M = 0.1;
const DOOR_RING_LIFT_M = 0.015;
/** How bright the ring glows, and brighter once the player is in it. */
const DOOR_GLOW = 0.75;
const DOOR_GLOW_IN_REACH = 1.5;
/** How far past the room's own art the world keeps out: the building's walls round it, which its own walls stand in. */
const VOLUME_MARGIN_M = 0.4;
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

export interface DealershipHost {
  renderer: WebGPURenderer;
  /** The world's scene and camera: the room stands in the one and is seen through the other. */
  scene: Scene;
  camera: PerspectiveCamera;
  /** Where the scene's origin is, ETRS-TM35FIN metres: the sites are written in those. */
  worldOrigin: { east: number; north: number };
  /** Where a dealership's model stands in the scene, as its placement stands it (`render/dealers.ts`): its own metres to the scene's. */
  frameOf: (site: ExteriorId) => Matrix4;
  /** What every place's rooms share: the light, its material and the rooms' depth. */
  rooms: RoomMaterials;
  /** The player on foot. */
  foot: Foot;
  /** The player's car now, and which car it is. */
  car: () => CarState;
  carId: () => CarId;
  /** Makes a car the player's, as the Cars page does: drives it outside and keeps it. */
  takeCar: (id: CarId, door: DealerDoor) => void;
  walk: () => WalkInput;
  /** Whether the drive is free to go in: no challenge, map, menu or free camera, nor on foot anywhere else. */
  canEnter: () => boolean;
  /** Whether a menu holds the game: nothing in the room moves. */
  held: () => boolean;
  /** The drive goes on: the game puts its cameras back where the car is. */
  resumed: () => void;
  onReading: (reading: DealershipReading | null) => void;
  /** The page covers the view while a room is built, then calls `covered`. */
  cover: (covered: () => void) => void;
}

interface StandingCar extends FootCar {
  /** Where it was put: a turntable's car's `spot` turns on from it. */
  put: Spot;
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
  /** The room's depth, in the scene on its own so it's drawn ahead of the cars and the room. */
  depthMesh: Mesh;
  place: Place;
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

export function createDealershipWalkIn(host: DealershipHost) {
  const { renderer, camera, foot } = host;
  const { lighting, room: roomMaterial, depth: depthMaterial } = host.rooms;
  const sun: LiveSun = { toSun: lighting.overhead };
  /** A car's colour, lit by its sun overhead, then by the room's ambient, its lamps and the day reaching where it is. */
  const carHazed = (colour: Node<"vec3">) => lighting.onCar(colour);
  const carLight = { sun, hazed: carHazed };
  const doorGlow = sharedUniform(DOOR_GLOW);
  const doorMaterial = new MeshBasicNodeMaterial();
  doorMaterial.name = "dealer-door";
  const mark = themeColor("--color-aland-drive-dealer-mark");
  doorMaterial.colorNode = vec3(mark.r, mark.g, mark.b).mul(doorGlow);

  const { material: glass } = glassMaterial(lighting);

  const doors = dealerDoors(host.worldOrigin);
  // Every room's definition, built once after the drive starts: going in then waits only for its cars.
  const interiors = new Map<Dealership, DealerInterior>();
  const ready = Promise.all(DEALERSHIPS.map(async (dealership) => interiors.set(dealership, await dealership.load())));

  let phase: "outside" | "entering" | "inside" = "outside";
  /** The door being gone in at, until the page's cover shows. */
  let covering: DealerDoor | null = null;
  let room: Room | null = null;
  let turnedS = 0;
  let shown = "";
  const placed = new Vector3();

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

  const atDoor = () => {
    if (!room || foot.seated()) return false;
    const { x, z } = foot.at();
    return Math.hypot(x - room.interior.door.at[0], z - room.interior.door.at[1]) < room.interior.door.reachM;
  };

  const turnAngle = (spot: Spot) => {
    if (spot.turntable === undefined || !room) return 0;
    return (turnedS / room.interior.turntables[spot.turntable].turnSeconds) * Math.PI * 2;
  };

  /** A car on its spot as it stands now, in the scene: the room turns it on to the island. */
  const standing = (id: CarId, spot: Spot, frame: Matrix4, yaw: number) => {
    placed.set(...spot.at).applyMatrix4(frame);
    return restingCar(carSpec(id), [placed.x, placed.y, placed.z], yaw + spot.yaw);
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
    const depthMesh = new Mesh(roomMesh.geometry, depthMaterial);
    depthMesh.matrix.copy(frame);
    depthMesh.updateMatrixWorld(true);

    const yaw = door.site.yaw;
    const showing = new Group();
    const cars = carsOnSpots(interior).map(({ id, spot }, index): StandingCar => {
      const spec = carSpec(id);
      const paints = paintsOf(spec);
      const view = createCarView(showing, sun, spec, "hero", { hazed: carHazed, paint: paints[(index * 3) % paints.length] });
      const state = standing(id, spot, frame, yaw);
      view.draw(state);
      return { id, put: spot, spot, view, state, solid: carBox(spec, spot) };
    });

    roomMesh.geometry.computeBoundingBox();
    const volume = (roomMesh.geometry.boundingBox ?? new Box3()).clone().expandByScalar(VOLUME_MARGIN_M);
    const place: Place = { within: interior.floor, floors: [{ outline: interior.floor, height: 0 }], solids: interior.solids };
    return { door, interior, frame, yaw, built, showing, cars, turntables, roomMesh, depthMesh, place, windowMesh, doorMesh, volume };
  };

  const disposeRoom = (gone: Room) => {
    host.scene.remove(gone.built, gone.showing, gone.depthMesh);
    for (const { view: car } of gone.cars) car.dispose();
    gone.roomMesh.geometry.dispose();
    for (const mesh of gone.turntables) mesh.geometry.dispose();
    gone.windowMesh?.geometry.dispose();
    gone.doorMesh.geometry.dispose();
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
    const { at, yaw } = interior.door;
    foot.begin({ place: building.place, frame: building.frame, yaw: building.yaw, cars: () => building.cars }, { x: at[0], y: 0, z: at[1] }, yaw);
    turnedS = 0;
    // Its cars' shaders and pipelines are every car's, built before the drive (`render/car-shaders.ts`): under the
    // cover each mesh gets its bindings and buffers before the room joins the world, so it opens whole.
    const holding = new Group();
    holding.add(building.built, building.showing, building.depthMesh);
    void compileWhole(renderer, holding, camera, host.scene).then(() => {
      if (room !== building) return;
      host.scene.add(building.built, building.showing, building.depthMesh);
      orderScene(host.scene);
      phase = "inside";
    });
  };

  const leave = () => {
    foot.end();
    if (room) disposeRoom(room);
    room = null;
    phase = "outside";
    host.resumed();
  };

  const take = (car: FootCar) => {
    if (room && car.id !== host.carId()) host.takeCar(car.id, room.door);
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
    const car = foot.carAtHand();
    return { kind: "inside", name: room.interior.name, door: atDoor(), car: car && { id: car.id, yours: car.id === host.carId(), seated: foot.seated() === car, revving: foot.revving(car.id) } };
  };

  const tell = () => {
    const reading = read();
    const key = JSON.stringify(reading);
    if (key === shown) return;
    shown = key;
    host.onReading(reading);
  };

  return {
    /** The light a room's cars are seen in, for their shaders. */
    carLight,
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
      holding.add(mesh, new Mesh(mesh.geometry, depthMaterial), panes, ring);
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
      const car = foot.carAtHand();
      if (action === "challenge") {
        if (atDoor()) leave();
        else if (car) take(car);
      }
      if (action === "cockpit") {
        if (foot.seated()) foot.standUp();
        else if (car) foot.sitIn(car, carLight);
      }
      return action !== "mute";
    },
    /** Outside and on the way in, what the page shows: a door in reach, or the cover. */
    tellOutside() {
      if (phase !== "inside") tell();
    },
    /** A frame inside: turns the tables, keeps the world out of the room and walks the player. */
    frame(seconds: number) {
      tell();
      if (phase !== "inside" || !room) return;
      const held = host.held();
      if (!held) turnedS += seconds;
      for (const car of room.cars) {
        if (car.put.turntable === undefined) continue;
        const spot = { ...car.put, yaw: car.put.yaw + turnAngle(car.put) };
        car.spot = spot;
        car.state = standing(car.id, spot, room.frame, room.yaw);
        car.view.draw(car.state);
        // Solid where it stands now, so the player can walk up between its corners; one it sweeps into is pushed aside.
        car.solid = carBox(carSpec(car.id), spot);
      }
      const { turntables } = room.interior;
      room.turntables.forEach((mesh, index) => {
        mesh.rotation.y = (turnedS / turntables[index].turnSeconds) * Math.PI * 2;
      });
      doorGlow.value = atDoor() ? DOOR_GLOW_IN_REACH : DOOR_GLOW;
      fitRoomVolume(room.frame, room.volume);
      foot.step(seconds, held ? null : host.walk());
    },
    /** For the tools: goes in at a dealership by its site, from wherever the car is. */
    enterAt(site: string) {
      const door = doors.find(({ dealership }) => dealership.site === site);
      if (!door) throw new Error(`no dealership at ${site}`);
      enter(door);
    },
    /** For the tools: where the eye stands and looks, in the room's metres. */
    standAt(x: number, z: number, yaw: number, pitch = 0) {
      foot.standAt({ x, y: 0, z }, yaw, pitch);
    },
    /** For the tools: how far a point of the floor is from the nearest wall, solid or car, in the room's metres; negative off the floor or inside one. */
    clearance(x: number, z: number) {
      if (!room) throw new Error("not inside a dealership");
      return Math.min(outlineClearance(room.interior.floor, x, z), ...foot.solids().map((solid) => solidDistance(solid, x, z)));
    },
    /** For the tools: sits in the car on a spot, or stands up with null. */
    sitAt(spot: number | null) {
      if (spot === null) foot.standUp();
      else if (room) foot.sitIn(room.cars[spot], carLight);
    },
    leave: () => {
      if (phase === "inside") leave();
    },
    /** For the tools: every door on the island, in the scene's metres. */
    doors: () => doors.map(({ dealership, x, z }) => ({ site: dealership.site, x, z })),
    state: () => ({
      phase,
      site: room?.door.site.id ?? null,
      at: foot.at(),
      cars: room?.cars.map(({ id }) => id) ?? [],
      reading: read(),
      room: room && {
        door: room.interior.door,
        spots: room.cars.map(({ put }) => put),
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
      doorMaterial.dispose();
      glass.dispose();
    },
  };
}

export type DealershipWalkIn = ReturnType<typeof createDealershipWalkIn>;
