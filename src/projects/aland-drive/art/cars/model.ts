import { BufferGeometry, Group, Mesh, type Node, type Object3D } from "three/webgpu";
import type { CarState } from "../../sim/car-state";
import { axleY, buildCarParts, groundY, lampCentres, type CarDetail, type CarSpec, type LampCentres } from "./build";
import { carMaterial, geometryOf, glassMaterial, type CarLights } from "./material";
import { paintAt, paintsOf, type CarPaint } from "./paints";
import { type Sun } from "../sun";

/*
 * A car to draw, from a `CarState` and nothing else, in the same frame as the
 * simulation: the car's origin, nose to -z, wheels hanging from their mounts by
 * `suspension`. The tree is root (the state's position and rotation), then the
 * body pivot at the centre of mass, which leans on top of whatever the
 * simulation is doing, and the wheels beside it, steering then rolling.
 */

/** The parts' geometries, which any number of cars of one spec can share. */
export interface CarArt {
  spec: CarSpec;
  body: BufferGeometry;
  wheel: BufferGeometry;
  /** A hero's see-through glass. */
  glass: BufferGeometry | null;
  /** A hero's brake calipers, right then left. */
  calipers: readonly [BufferGeometry, BufferGeometry] | null;
  /** Where its lamps are, in the car's own frame. */
  lamps: LampCentres;
  triangles: { body: number; glass: number; wheel: number; total: number };
  dispose: () => void;
}

export function buildCarArt(spec: CarSpec, detail: CarDetail = "hero"): CarArt {
  const parts = buildCarParts(spec, detail);
  const body = geometryOf(parts.body);
  const wheel = geometryOf(parts.wheel);
  const glass = parts.glass && geometryOf(parts.glass);
  const calipers = parts.calipers && ([geometryOf(parts.calipers[0]), geometryOf(parts.calipers[1])] as const);
  const glassTriangles = parts.glass?.triangles ?? 0;
  const caliperTriangles = parts.calipers ? parts.calipers[0].triangles * 4 : 0;
  return {
    spec,
    body,
    wheel,
    glass,
    calipers,
    lamps: lampCentres(parts.body),
    triangles: { body: parts.body.triangles, glass: glassTriangles, wheel: parts.wheel.triangles, total: parts.body.triangles + glassTriangles + parts.wheel.triangles * 4 + caliperTriangles },
    dispose() {
      body.dispose();
      wheel.dispose();
      glass?.dispose();
      calipers?.forEach((caliper) => caliper.dispose());
    },
  };
}

/**
 * Car art, built once for all who draw a kind of car at the same time: a car got out of stands in the art it was
 * driven in. Each hold is let go with its `dispose`, and the last takes the art with it.
 */
export function createCarArts() {
  const built = new Map<CarSpec, { art: CarArt; holds: number }>();
  return {
    hold(spec: CarSpec): CarArt {
      let found = built.get(spec);
      if (!found) built.set(spec, (found = { art: buildCarArt(spec), holds: 0 }));
      const held = found;
      held.holds++;
      return {
        ...held.art,
        dispose() {
          held.holds--;
          if (held.holds > 0) return;
          built.delete(spec);
          held.art.dispose();
        },
      };
    },
  };
}

export type CarArts = ReturnType<typeof createCarArts>;

export interface CarViewOptions {
  /** A paint of the car's own choosing, for a car shown rather than driven: a driven car's is its state's. */
  paint?: CarPaint;
  hazed?: (color: Node<"vec3">) => Node<"vec3">;
}

export function createCarModel(art: CarArt, sun: Sun, options: CarViewOptions = {}) {
  const { spec } = art;
  const road = groundY(spec);
  const { ride } = spec;
  const paints = paintsOf(spec);
  const { material, setLights, setPaint } = carMaterial({ sun, paint: options.paint ?? paints[0], groundY: road, hazed: options.hazed, hero: art.glass !== null });
  /** The paint drawn, by its index in the car's list: a state's paint, or none for one set by hand. */
  let painted: number | undefined = options.paint ? undefined : 0;
  const glassLook = art.glass && glassMaterial({ sun, hazed: options.hazed });

  // In the game an object stands still unless it says so (`render/game.ts`): the car and its hinge move every frame, its
  // wheels steer, droop and roll, and the rest of its parts are placed once.
  const root = new Group();
  root.matrixAutoUpdate = true;
  const pivot = new Group();
  pivot.matrixAutoUpdate = true;
  pivot.position.y = ride.massUpM;
  const shell = new Mesh(art.body, material);
  shell.position.y = -ride.massUpM;
  shell.updateMatrix();
  pivot.add(shell);
  if (art.glass && glassLook) {
    const glass = new Mesh(art.glass, glassLook);
    glass.position.y = -ride.massUpM;
    glass.updateMatrix();
    pivot.add(glass);
  }
  root.add(pivot);

  const [frontZ, rearZ] = spec.body.axleZ;
  const wheels = (
    [
      [-1, frontZ, true],
      [1, frontZ, true],
      [-1, rearZ, false],
      [1, rearZ, false],
    ] as const
  ).map(([side, z, isFront]) => {
    const steering = new Group();
    steering.matrixAutoUpdate = true;
    steering.position.set((side * spec.body.trackM) / 2, axleY(spec), z);
    const rolling = new Group();
    rolling.matrixAutoUpdate = true;
    const mesh = new Mesh(art.wheel, material);
    mesh.rotation.y = side < 0 ? Math.PI : 0;
    mesh.updateMatrix();
    rolling.add(mesh);
    steering.add(rolling);
    if (art.calipers) {
      const caliper = new Mesh(art.calipers[side < 0 ? 1 : 0], material);
      caliper.updateMatrix();
      steering.add(caliper);
    }
    root.add(steering);
    return { steering, rolling, isFront };
  });

  setLights({ brake: false, reversing: false, headlights: false });

  return {
    /** Everything: add this to the scene. */
    root,
    /** A hinge at the centre of mass. Its rotation.x pitches and rotation.z rolls the shell alone, above the simulation's own lean. */
    pivot,
    /** The body, whose geometry a cockpit swaps for one with nothing inside. */
    shell,
    wheels,
    setLights,
    /** Paints the car by hand, until a state names a paint. */
    setPaint(paint: CarPaint) {
      setPaint(paint);
      painted = undefined;
    },
    draw(state: CarState) {
      // The paint a state names, or the car's default for one it doesn't have: another version's, or none at all.
      const paint = paintAt(paints, state.paint);
      const index = paints.indexOf(paint);
      if (index !== painted && (state.paint !== undefined || painted !== undefined)) {
        setPaint(paint);
        painted = index;
      }
      root.position.set(...state.position);
      root.quaternion.set(...state.rotation);
      wheels.forEach(({ steering, rolling, isFront }, index) => {
        steering.position.y = -ride.droopM + state.suspension[index];
        steering.rotation.y = isFront ? -state.steer : 0;
        rolling.rotation.x = -state.roll[index];
      });
    },
    dispose() {
      material.dispose();
      glassLook?.dispose();
    },
  };
}

export type CarModel = ReturnType<typeof createCarModel>;

/** A car in the scene, with `setLights` for what a `CarState` doesn't carry. */
export function createCarView(scene: Object3D, sun: Sun, spec: CarSpec, detail: CarDetail = "hero", options: CarViewOptions = {}) {
  return carViewOf(scene, sun, buildCarArt(spec, detail), options);
}

/** A car in the scene and the art it's drawn in, which goes with it: its own, or a hold on what others share. */
export function carViewOf(scene: Object3D, sun: Sun, art: CarArt, options: CarViewOptions = {}) {
  const view = carOnRoad(scene, sun, art, options);
  return {
    ...view,
    art,
    dispose() {
      view.dispose();
      art.dispose();
    },
  };
}

/** A car in the scene from art other cars share, which outlives it. */
export function carOnRoad(scene: Object3D, sun: Sun, art: CarArt, options: CarViewOptions = {}) {
  const model = createCarModel(art, sun, options);
  scene.add(model.root);
  return {
    draw: model.draw,
    setLights: model.setLights,
    pivot: model.pivot,
    shell: model.shell,
    objects: [model.root] as Object3D[],
    dispose() {
      scene.remove(model.root);
      model.dispose();
    },
  };
}

export type { CarLights };
