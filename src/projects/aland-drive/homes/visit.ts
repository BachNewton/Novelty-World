import { Group, type Node, type Object3D, type PerspectiveCamera, type Scene, type WebGPURenderer } from "three/webgpu";
import { createCarView } from "../art/cars/model";
import { paintsOf } from "../art/cars/paints";
import { emptyVolume } from "../art/car-volume";
import type { Sun } from "../art/sun";
import { carSpec } from "../dealership/rules";
import type { GameAction, WalkInput } from "../input/controls";
import { orderScene } from "../render/draw-order";
import type { AtHome, HomeViews } from "../render/homes";
import type { Built } from "../sim/built";
import { CARS as TUNINGS, type CarId } from "../sim/cars";
import { headingOf, speedOf, type CarState } from "../sim/car-state";
import { compileWhole } from "../walk-in/compile";
import type { Foot, FootCar } from "../walk-in/foot";
import { boxCorners } from "../walk-in/plan";
import type { Spot } from "../walk-in/place";
import { clearanceAt, floorUnder, reachable, straightened, type Footing } from "../walk-in/walk";
import { carClear, carLeft, carOnSpot, firstCars, fitCar, footprintOf, isParked, spotOf, stepOut, type Footprint, type StandingCar } from "./garage";
import type { LaidPlot } from "./plot";
import { homeOf } from "./registry";
import { HOME_SITES } from "./sites";

/*
 * Coming home and going out. A player who has driven into their garage gets out there, with no menu and no cover:
 * the simulated car gives way to a standing one at the same pose, as a dealership's stock stands, and the player is
 * on foot in the home, its rooms, its terrace and balcony and the rock round it, all one place in the live world.
 * Getting into any car standing there is the same the other way: it's the player's, where it stands, and drives out.
 *
 * So while the player is out, a garage holds one car fewer than its bays and there is always one to come home to;
 * and on foot it holds the player's too.
 */

/** A car this still can be got out of. */
const STILL_MS = 0.6;
/** A stopped car's way out is found again once it has moved this far. */
const FOUND_AGAIN_M = 0.05;
/** A player's car this near a home has its standing twin ready, so getting out is at once. */
const READY_M = 150;
/** The tools' ways on foot are found on a grid this fine, to this near where they go. */
const WAY_CELL_M = 0.2;
const WAY_NEAR_M = 0.3;
/** Standing cars are drawn to here from the eye: past it the glass is closed over a garage (`walk-in/glass.ts`). */
const CARS_SEEN_M = 125;

/** What the page shows at a home: the car stopped in a garage, or on foot, what's at hand. */
export type HomeReading =
  | { kind: "parked"; name: string }
  | { kind: "on-foot"; name: string; car: { id: CarId; yours: boolean; seated: boolean; revving: boolean } | null };

export interface HomeVisitsHost {
  renderer: WebGPURenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  foot: Foot;
  views: HomeViews;
  /** A car's light where homes are, the player's own car's too, so a standing one needs no pipeline of its own. */
  carLight: { sun: Sun; hazed: (colour: Node<"vec3">) => Node<"vec3"> };
  car: () => CarState;
  carId: () => CarId;
  carPaint: () => number;
  /** Makes a standing car the player's and puts it under them exactly as it stands. */
  driveCar: (car: StandingCar) => void;
  /** Puts the player's car somewhere at rest. */
  putCar: (state: CarState) => void;
  /** Whether a home's land is loaded, its colliders standing on it. */
  groundReady: (site: string) => boolean;
  setBuilt: (name: string, built: Built | null) => void;
  canEnter: () => boolean;
  held: () => boolean;
  walk: () => WalkInput;
  resumed: () => void;
  onReading: (reading: HomeReading | null) => void;
}

interface CarShown {
  id: CarId;
  holder: Group;
  view: ReturnType<typeof createCarView>;
  /** Its pipelines are built: it may join the world. */
  ready: Promise<void>;
  isReady: boolean;
}

interface Kept extends FootCar {
  shown: CarShown;
  standing: StandingCar;
  solid: Footprint;
}

interface Garage {
  site: string;
  cars: Kept[];
}

export function createHomeVisits(host: HomeVisitsHost) {
  const { renderer, scene, camera, foot, views, carLight } = host;
  const garages = new Map<string, Garage>();
  /** The home the player is on foot at. */
  let at: { garage: Garage; plot: LaidPlot; yours: Kept } | null = null;
  /** A twin of the car being driven, hidden, for the moment it's got out of. */
  let spare: CarShown | null = null;
  let parked: { key: CarState["position"]; car: CarId; way: { plot: LaidPlot; out: Footing & { yaw: number } } | null } | null = null;
  let shown = "";
  let disposed = false;
  /** While a car is being got into: its change of car is this system's own, and it stands where it's put. */
  let gettingIn = false;

  const showCar = (id: CarId): CarShown => {
    const holder = new Group();
    holder.updateMatrix();
    const view = createCarView(holder, carLight.sun, carSpec(id), "hero", carLight);
    view.setLights({ brake: false, reversing: false, headlights: false });
    const made: CarShown = { id, holder, view, isReady: false, ready: Promise.resolve() };
    made.ready = compileWhole(renderer, holder, camera, scene).then(() => {
      made.isReady = true;
    });
    return made;
  };
  const hideCar = ({ holder }: CarShown) => {
    scene.remove(holder);
  };
  const dropCar = (car: CarShown) => {
    hideCar(car);
    // A view mid-compile is let finish before its materials go.
    void car.ready.then(() => car.view.dispose());
  };
  const keep = (plot: LaidPlot, standing: StandingCar, car: CarShown): Kept => {
    const spot = spotOf(plot, standing.state);
    car.view.draw(standing.state);
    void car.ready.then(() => {
      const held = [...garages.values()].some(({ cars }) => cars.some((kept) => kept.shown === car));
      if (disposed || !held) return;
      scene.add(car.holder as Object3D);
      orderScene(scene);
    });
    return { id: standing.id, shown: car, standing, view: car.view, spot, state: standing.state, solid: footprintOf(standing.id, spot) };
  };

  /** What the car meets of a garage's standing cars: their own boxes, which no wheel climbs. */
  const standColliders = ({ site, cars }: Garage) => {
    host.setBuilt(`${site}:cars`, {
      meshes: [],
      boxes: cars.map(({ id, state }) => {
        const { halfSize, boxUpM } = TUNINGS[id].car;
        const [x, y, z] = state.position;
        return { centre: [x, y + boxUpM, z], half: [halfSize[0], halfSize[1], halfSize[2]], yaw: headingOf(state.rotation), surface: "asphalt", bodyOnly: true };
      }),
    });
  };

  const garageOf = (plot: LaidPlot): Garage => {
    const kept = garages.get(plot.site.id);
    if (kept) return kept;
    const garage: Garage = { site: plot.site.id, cars: [] };
    garages.set(garage.site, garage);
    // The first bay is left free to come home to.
    const bays = plot.home.bays;
    firstCars(bays.length, host.carId()).forEach((id, index) => {
      const paint = (index * 3) % paintsOf(carSpec(id)).length;
      garage.cars.push(keep(plot, carOnSpot(plot, id, paint, bays[index + 1]), showCar(id)));
    });
    standColliders(garage);
    return garage;
  };

  /** The home whose ground the player's car is on, laid and solid. */
  const plotUnder = ([x, y, z]: CarState["position"]): LaidPlot | null => {
    for (const { id } of HOME_SITES) {
      const plot = views.plot(id);
      if (!plot || !host.groundReady(id)) continue;
      const [localX, , localZ] = plot.toPlot([x, y, z]);
      if (plot.home.plot.some(([x0, z0, x1, z1]) => localX > x0 && localX < x1 && localZ > z0 && localZ < z1)) return plot;
    }
    return null;
  };

  /** The way out of the player's car where it stands, worked out once where it stopped. */
  const wayOut = (): { plot: LaidPlot; out: Footing & { yaw: number } } | null => {
    if (at || !host.canEnter()) return null;
    const car = host.car();
    if (speedOf(car) > STILL_MS) return null;
    const [x, , z] = car.position;
    if (parked?.car === car.car && Math.abs(parked.key[0] - x) < FOUND_AGAIN_M && Math.abs(parked.key[2] - z) < FOUND_AGAIN_M) return parked.way;
    parked = { key: car.position, car: car.car, way: null };
    const plot = plotUnder(car.position);
    if (!plot) return null;
    const spot = spotOf(plot, car);
    if (!isParked(plot.home, car.car, spot)) return null;
    const cars = [...garageOf(plot).cars.map(({ solid }) => solid), footprintOf(car.car, spot)];
    const out = stepOut(plot, car.car, spot, cars);
    if (out) parked.way = { plot, out };
    return parked.way;
  };

  const getOut = () => {
    const way = wayOut();
    if (!way) return;
    const id = host.carId();
    if (spare?.id !== id) {
      if (spare) dropCar(spare);
      spare = showCar(id);
    }
    const twin = spare;
    if (!twin.isReady) {
      // Out as it's ready, if they still stand there to get out.
      void twin.ready.then(() => {
        if (!disposed && spare === twin && !at && host.carId() === id && !host.held()) getOut();
      });
      return;
    }
    const { plot, out } = way;
    const garage = garageOf(plot);
    spare = null;
    const standing = carLeft(host.car(), host.carPaint());
    const spot = spotOf(plot, standing.state);
    const yours: Kept = { id, shown: twin, standing, view: twin.view, spot, state: standing.state, solid: footprintOf(id, spot) };
    twin.view.draw(standing.state);
    // Already compiled: it stands in the same frame the simulated car goes.
    scene.add(twin.holder as Object3D);
    orderScene(scene);
    garage.cars.push(yours);
    at = { garage, plot, yours };
    parked = null;
    standColliders(garage);
    foot.begin({ place: plot.home.place, frame: views.frameOf(plot.site.id), yaw: plot.yaw, land: plot.land, cars: () => garage.cars }, out, out.yaw);
  };

  const getIn = (car: Kept) => {
    if (!at) return;
    const { garage } = at;
    foot.end();
    garage.cars.splice(garage.cars.indexOf(car), 1);
    hideCar(car.shown);
    if (spare) dropCar(spare);
    // Its view stays as the twin of the car now driven, its pipelines with it.
    spare = car.shown;
    at = null;
    parked = null;
    standColliders(garage);
    gettingIn = true;
    host.driveCar(car.standing);
    gettingIn = false;
    host.resumed();
  };

  const atHand = (): Kept | null => {
    if (!at) return null;
    const hand = foot.carAtHand();
    return at.garage.cars.find((car) => car === hand) ?? null;
  };

  const read = (): HomeReading | null => {
    if (!at) {
      const way = wayOut();
      return way && { kind: "parked", name: way.plot.home.name };
    }
    const car = atHand();
    return { kind: "on-foot", name: at.plot.home.name, car: car && { id: car.id, yours: car === at.yours, seated: foot.seated() === car, revving: foot.revving(car.id) } };
  };

  return {
    holds: () => at !== null,
    /** A frame, driving or on foot: the garages near, and the twin of the car being driven. */
    update(eye: { x: number; z: number }) {
      const [carX, , carZ] = host.car().position;
      let nearHome = false;
      for (const { id } of HOME_SITES) {
        const plot = views.plot(id);
        if (!plot) continue;
        const [x, , z] = plot.at;
        const fromCar = (x - carX) * (x - carX) + (z - carZ) * (z - carZ);
        if (fromCar < READY_M * READY_M && host.groundReady(id)) {
          nearHome = true;
          garageOf(plot);
        }
        const garage = garages.get(id);
        if (!garage) continue;
        const seen = host.groundReady(id) && (x - eye.x) * (x - eye.x) + (z - eye.z) * (z - eye.z) < CARS_SEEN_M * CARS_SEEN_M;
        for (const car of garage.cars) car.shown.holder.visible = seen;
      }
      if (at) return;
      const id = host.carId();
      if (nearHome && spare?.id !== id) {
        if (spare) dropCar(spare);
        spare = showCar(id);
      } else if (!nearHome && spare) {
        dropCar(spare);
        spare = null;
      }
    },
    tell() {
      const reading = read();
      const key = JSON.stringify(reading);
      if (key === shown) return;
      shown = key;
      host.onReading(reading);
    },
    /** A frame on foot: walks, with the world let stand round the player, since there's no second building to cut away. */
    frame(seconds: number) {
      if (!at) return;
      emptyVolume();
      foot.step(seconds, host.held() ? null : host.walk());
    },
    /** True when the action was a home's. */
    onAction(action: GameAction): boolean {
      if (!at) {
        if (action !== "challenge" || !wayOut()) return false;
        getOut();
        return true;
      }
      if (host.held()) return action !== "mute";
      const car = atHand();
      if (action === "challenge" && car) getIn(car);
      if (action === "cockpit") {
        if (foot.seated()) foot.standUp();
        else if (car) foot.sitIn(car, carLight);
      }
      return action !== "mute";
    },
    /**
     * The player's car has been changed for another, by a menu: it is never left through a wall for it. Driven, it's
     * moved no more than clears it; on foot, the standing one is the new car, fitted where the old stood.
     */
    carChanged() {
      if (gettingIn) return;
      const id = host.carId();
      parked = null;
      if (at) {
        const { garage, plot, yours } = at;
        if (yours.id === id) return;
        if (foot.seated() === yours) foot.standUp();
        garage.cars.splice(garage.cars.indexOf(yours), 1);
        const others = garage.cars.map(({ solid }) => solid);
        const spot = fitCar(plot.home, id, yours.spot, others);
        const next = keep(plot, carOnSpot(plot, id, host.carPaint(), spot), showCar(id));
        garage.cars.push(next);
        at.yours = next;
        dropCar(yours.shown);
        standColliders(garage);
        return;
      }
      const state = host.car();
      const plot = plotUnder(state.position);
      if (!plot) return;
      const spot = spotOf(plot, { ...state, car: id });
      const others = garages.get(plot.site.id)?.cars.map(({ solid }) => solid) ?? [];
      if (carClear(plot.home, id, spot, others, 0)) return;
      const fitted: Spot = fitCar(plot.home, id, spot, others);
      host.putCar(carOnSpot(plot, id, host.carPaint(), fitted).state);
    },
    /** The player on foot, for the doors. */
    walker(): AtHome | null {
      if (!at) return null;
      const body = foot.at();
      const hand = atHand();
      return { site: at.plot.site.id, body, hand: hand && { x: hand.spot.at[0], z: hand.spot.at[2] } };
    },
    /** Where a home's standing cars reach, for its doors: their corners in its own metres. */
    standingAt: (site: string): { x: number; z: number }[] => garages.get(site)?.cars.flatMap(({ solid }) => boxCorners(solid).map(([x, z]) => ({ x, z }))) ?? [],
    /** Whether the player is under a roof: in one of the home's rooms. */
    indoors(): boolean {
      if (!at) return false;
      const { x, y, z } = foot.at();
      const head = y + 1.5;
      return at.plot.home.rooms.some(({ spaces }) => spaces.some(({ low, high }) => x > low[0] && x < high[0] && head > low[1] && head < high[1] && z > low[2] && z < high[2]));
    },
    /** For the tools. */
    probe: {
      sites: () =>
        HOME_SITES.map(({ id, east, north, road, design }) => {
          const { bays, views: looks, drive, doors, boxes } = homeOf(design);
          return { id, east, north, road, bays, views: looks, drive, doors, boxes };
        }),
      plot: (site: string) => {
        const plot = views.plot(site);
        return plot && { at: plot.at, yaw: plot.yaw, ready: host.groundReady(site), doors: views.doorsOpen(site) };
      },
      toScene: (site: string, point: readonly [number, number, number]) => views.plot(site)?.toScene(point) ?? null,
      toPlot: (site: string, point: [number, number, number]) => views.plot(site)?.toPlot(point) ?? null,
      /** Puts the player's car at rest on a spot, as if it were driven there. */
      park(site: string, spot: Spot) {
        const plot = views.plot(site);
        if (!plot) throw new Error(`no home laid at ${site}`);
        host.putCar(carOnSpot(plot, host.carId(), host.carPaint(), spot).state);
        parked = null;
      },
      /** Gets out of the car where it stands, as the press does: it may wait on the standing car's pipelines. */
      getOut,
      standAt(x: number, y: number, z: number, yaw: number, pitch = 0) {
        if (!at) throw new Error("not on foot at a home");
        foot.standAt({ x, y, z }, yaw, pitch);
      },
      /** The way on foot to a point of the home, as the player's floors go, or null for none. */
      way(x: number, y: number, z: number) {
        if (!at) throw new Error("not on foot at a home");
        const { x: fromX, y: fromY, z: fromZ } = foot.at();
        const near = (to: Footing) => Math.abs(to.y - y) < WAY_NEAR_M && Math.hypot(to.x - x, to.z - z) < WAY_NEAR_M;
        const { found, way } = reachable(at.plot.home.place, foot.solids(), { x: fromX, y: fromY, z: fromZ }, at.plot.land, WAY_CELL_M, near);
        return found && straightened(at.plot.home.place, foot.solids(), way(), at.plot.land);
      },
      state: () => ({
        site: at?.plot.site.id ?? null,
        at: at ? foot.at() : null,
        indoors: at ? at.plot.home.rooms.find(({ spaces }) => {
          const { x, y, z } = foot.at();
          return spaces.some(({ low, high }) => x > low[0] && x < high[0] && y + 1.5 > low[1] && y + 1.5 < high[1] && z > low[2] && z < high[2]);
        })?.id ?? null : null,
        clearance: at ? (({ x, y, z }) => clearanceAt(at.plot.home.place, foot.solids(), x, y, z))(foot.at()) : null,
        floor: at ? (({ x, y, z }) => floorUnder(at.plot.home.place, x, y, z, at.plot.land))(foot.at()) : null,
        cars: [...garages.values()].flatMap(({ site, cars }) => cars.map(({ id, spot, shown: car, state }) => ({ site, id, at: spot.at, yaw: spot.yaw, position: state.position, drawn: car.holder.parent !== null && car.holder.visible }))),
        reading: read(),
      }),
    },
    dispose() {
      disposed = true;
      for (const { cars } of garages.values()) for (const car of cars) dropCar(car.shown);
      if (spare) dropCar(spare);
    },
  };
}

export type HomeVisits = ReturnType<typeof createHomeVisits>;
