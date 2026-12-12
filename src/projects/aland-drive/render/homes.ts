import { BufferAttribute, BufferGeometry, Matrix4, Mesh, Quaternion, Vector3, type Node, type Scene } from "three/webgpu";
import { Fn, If, mix } from "three/tsl";
import { dealerMaterial, geometryOf, type Outdoors } from "../art/dealers";
import { Shell, type Soup, type V3 } from "../art/dealers/shell";
import { measuredSwapM } from "../art/lod-swaps";
import type { LiveSun, Sun } from "../art/sun";
import type { GarageDoor, HomeDefinition } from "../homes/home";
import { layPlot, type LaidPlot, type Land } from "../homes/plot";
import { homeOf } from "../homes/registry";
import { HOME_SITES, type HomeSite } from "../homes/sites";
import { joinSoups } from "../homes/structure";
import type { Built } from "../sim/built";
import { glassMaterial, GLASS_CLOSES_M } from "../walk-in/glass";
import type { PlanRect } from "../walk-in/place";
import type { RoomLighting } from "../walk-in/room-light";
import type { RoomMaterials } from "../walk-in/room-materials";

/*
 * The homes on their plots (`homes/`), one building each: its outside lit as the world is, every face that looks
 * into a room lit by that room's light, and the glass between. Nothing is cut out of it for a player inside, since
 * there is no second building to make room for. Each is laid on the land as the land lands (`homes/plot.ts`), and its
 * colliders stand only where the land's detail does. Near, the home nearest the eye shows its rooms through its
 * glass, under the one light every place shares; from the swap on it is its far version.
 */

/** A home stands to here, where its long side is a few pixels on the floor's screen. */
const REACH_M = 6000;
/** Where the LOD check hasn't measured a design's swap yet. */
const UNMEASURED_SWAP_M = 300;
/** Its forecourt and drive are gone into the land's own colour by here. */
const WORKS_REACH_M = 1500;
/** The earthworks' shade by their normal's lean: none on a top this level, all of it on a battered side. */
const LEVEL = 0.998;
const BATTERED = 0.966;
const BATTER_SHADE = 0.93;
/** A car this near a garage door's middle opens it, and one this near and quick has it open already. */
const OPENS_FROM_M = 16;
const OPEN_BY_M = 7;
const QUICK_MS = 2.5;
/** A body this near a door's opening opens it, and this near has it open. */
const WALKER_OPENS_M = 3;
const WALKER_OPEN_BY_M = 1;
/** A door opens or shuts over this long. */
const DOOR_S = 1.1;
/** A car standing this near a door's line holds it open. */
const HOLDS_DOOR_M = 0.9;
/** The chase camera keeps this far under a raised door, and comes down to it this steeply, so it dips and never jumps. */
const UNDER_DOOR_M = 0.25;
const DIP_SLOPE = 0.35;
const DIP_FROM_M = 2;

/** What a door opens for, in the scene's metres. */
export interface Mover {
  x: number;
  z: number;
  speedMS: number;
}

/** A player on foot at a home, for its doors. */
export interface AtHome {
  site: string;
  /** Where the body is, in the home's own metres. */
  body: { x: number; y: number; z: number };
  /** The middle of the car at hand, whose door opens for it. */
  hand: { x: number; z: number } | null;
}

export interface HomeViewInputs extends Outdoors {
  sun: LiveSun;
  hazed: (colour: Node<"vec3">) => Node<"vec3">;
  rooms: RoomMaterials;
  land: Land & { revisionAt(x: number, z: number): number; hasFar(x: number, z: number): boolean; hasDetail(x: number, z: number): boolean };
  /** Stands or takes away what the car meets of a home. */
  setBuilt: (name: string, built: Built | null) => void;
  origin: { east: number; north: number };
}

/** A car's colour and direct light where homes are: the world's, or a room's where it's under a roof. */
export function shelteredLight({ sun, hazed, lighting }: { sun: LiveSun; hazed: (colour: Node<"vec3">) => Node<"vec3">; lighting: RoomLighting }) {
  const sheltered = lighting.carIndoors;
  const direct = mix(sun.toSun, lighting.overhead, sheltered);
  return {
    sun: { toSun: direct } satisfies Sun,
    hazed: (colour: Node<"vec3">): Node<"vec3"> =>
      Fn(() => {
        const bare = colour.toVar();
        const seen = hazed(bare).toVar();
        If(sheltered.greaterThan(0), () => {
          seen.assign(mix(seen, lighting.onCar(bare), sheltered));
        });
        return seen;
      })(),
    sheltered,
  };
}

function glassGeometry({ glass }: HomeDefinition): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  for (const { corners, out } of glass) {
    const [a, b, , d] = corners;
    const [u, v] = [new Vector3(...b).sub(new Vector3(...a)), new Vector3(...d).sub(new Vector3(...a))];
    const round = u.cross(v).dot(new Vector3(...out)) >= 0 ? corners : ([corners[1], corners[0], corners[3], corners[2]] as const);
    const [p, q, r, s] = round;
    for (const corner of [p, q, r, p, r, s]) {
      positions.push(...corner);
      normals.push(...out);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(Float32Array.from(positions), 3));
  geometry.setAttribute("normal", new BufferAttribute(Float32Array.from(normals), 3));
  return geometry;
}

/** A door's panel, its face to the road and its face into the garage. */
function panelSides({ positions, normals, surface, triangles }: Soup): [out: Soup, into: Soup] {
  const side = (into: boolean): Soup => {
    const [p, n, s] = [[] as number[], [] as number[], [] as number[]];
    for (let triangle = 0; triangle < triangles; triangle++) {
      const at = triangle * 9;
      if ((normals[at + 2] < -0.5) !== into) continue;
      p.push(...positions.subarray(at, at + 9));
      n.push(...normals.subarray(at, at + 9));
      s.push(...surface.subarray(triangle * 18, triangle * 18 + 18));
    }
    return { positions: Float32Array.from(p), normals: Float32Array.from(n), surface: Float32Array.from(s), triangles: p.length / 9 };
  };
  return [side(false), side(true)];
}

/** The earthworks as they're drawn: the car's own triangles, shaded smoothly from a level top into the battered sides. */
function worksSoup({ works: { positions, indices } }: LaidPlot): Soup {
  const normalAt = new Float32Array(positions.length);
  const corner = (index: number): V3 => [positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]];
  const edge = new Vector3();
  const other = new Vector3();
  for (let first = 0; first < indices.length; first += 3) {
    const [a, b, c] = [corner(indices[first]), corner(indices[first + 1]), corner(indices[first + 2])];
    edge.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(other.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    for (let side = 0; side < 3; side++) {
      const at = indices[first + side] * 3;
      normalAt[at] += edge.x;
      normalAt[at + 1] += edge.y;
      normalAt[at + 2] += edge.z;
    }
  }
  for (let at = 0; at < normalAt.length; at += 3) {
    edge.set(normalAt[at], normalAt[at + 1], normalAt[at + 2]).normalize();
    normalAt.set([edge.x, edge.y, edge.z], at);
  }
  const shadeOf = (index: number) => {
    const battered = Math.min(1, Math.max(0, (LEVEL - normalAt[index * 3 + 1]) / (LEVEL - BATTERED)));
    return 1 - battered * (1 - BATTER_SHADE);
  };
  const shell = new Shell();
  for (let first = 0; first < indices.length; first += 3) {
    const [a, b, c] = [indices[first], indices[first + 1], indices[first + 2]];
    shell.tri(corner(a), corner(b), corner(c), "dealer-gravel", { pattern: "speckle" }, [shadeOf(a), shadeOf(b), shadeOf(c)]);
  }
  const soup = shell.build();
  // The shell's faces are flat; made ground is smooth, or a batter round a bend is a row of teeth.
  for (let vertex = 0; vertex < indices.length; vertex++) soup.normals.set(normalAt.subarray(indices[vertex] * 3, indices[vertex] * 3 + 3), vertex * 3);
  return soup;
}

interface Design {
  home: HomeDefinition;
  outside: BufferGeometry;
  far: BufferGeometry;
  inside: BufferGeometry;
  glass: BufferGeometry;
  panels: { out: BufferGeometry; into: BufferGeometry }[];
  /** The ground under each raised door and the height an eye keeps to there. */
  raised: { rect: PlanRect; eyeY: number }[];
  swapM: number;
}

/** Where an up-and-over door lies raised, and how high an eye may go under it. */
function raisedDoor({ at: [x, y, z], yaw, wideM, tallM }: GarageDoor): { rect: PlanRect; eyeY: number } {
  const [acrossX, acrossZ] = [(Math.cos(yaw) * wideM) / 2, (Math.sin(yaw) * wideM) / 2];
  const [backX, backZ] = [-Math.sin(yaw) * tallM, -Math.cos(yaw) * tallM];
  const [xs, zs] = [[x - acrossX, x + acrossX, x + backX - acrossX, x + backX + acrossX], [z - acrossZ, z + acrossZ, z + backZ - acrossZ, z + backZ + acrossZ]];
  return { rect: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], eyeY: y + tallM - UNDER_DOOR_M };
}

function designGeometry(home: HomeDefinition): Design {
  const { art } = home;
  const [outside, far] = [geometryOf(art.outside), geometryOf(art.far)];
  // Measured as it's seen from the swap: the outside with its glass and doors shut (`art/player-homes/catalogue.ts`).
  const fromSwap = geometryOf(joinSoups([art.outside, art.shut]));
  const swapM = Math.max(GLASS_CLOSES_M[1], measuredSwapM(fromSwap, far, UNMEASURED_SWAP_M));
  fromSwap.dispose();
  const panels = art.doorPanels.map((panel) => {
    const [out, into] = panelSides(panel);
    return { out: geometryOf(out), into: geometryOf(into) };
  });
  return { home, outside, far, inside: geometryOf(art.inside), glass: glassGeometry(home), panels, raised: home.doors.map(raisedDoor), swapM };
}

interface Door {
  door: GarageDoor;
  /** Which of the rooms' openings it is, in their order. */
  opening: number;
  open: number;
  shown: number;
  out: Mesh;
  into: Mesh;
}

interface Standing {
  site: HomeSite;
  design: Design;
  /** Its place in the scene, for reach before it's laid. */
  x: number;
  z: number;
  plot: LaidPlot | null;
  frame: Matrix4;
  laidFrom: number;
  built: boolean;
  outside: Mesh;
  far: Mesh;
  depth: Mesh;
  inside: Mesh;
  glass: Mesh;
  works: Mesh;
  doors: Door[];
}

export function createHomeViews(scene: Scene, inputs: HomeViewInputs) {
  const { sun, hazed, rooms, land, origin, lampsOn, inLand, season } = inputs;
  const { lighting, room: insideMaterial, depth: depthMaterial } = rooms;
  const outdoors = { sun, lampsOn, inLand, season };
  const outsideMaterial = dealerMaterial({ kind: "sun", cutByRoom: false, ...outdoors }, hazed);
  outsideMaterial.name = "home";
  const glass = glassMaterial(lighting, { hazed, ...outdoors });

  const designs = new Map<string, Design>();
  const still = (geometry: BufferGeometry, material: Mesh["material"]) => {
    const mesh = new Mesh(geometry, material);
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  };
  const standing = HOME_SITES.map((site): Standing => {
    let design = designs.get(site.design);
    if (!design) {
      design = designGeometry(homeOf(site.design));
      designs.set(site.design, design);
    }
    const { home, panels } = design;
    const openingsBefore = (room: string) => {
      let count = 0;
      for (const each of home.rooms) {
        if (each.id === room) return count;
        count += each.openings?.length ?? 0;
      }
      throw new Error(`no room ${room} behind a door`);
    };
    const doors = home.doors.map((door, index): Door => ({
      door,
      opening: openingsBefore(door.room) + home.doors.slice(0, index).filter(({ room }) => room === door.room).length,
      open: 0,
      shown: -1,
      out: still(panels[index].out, outsideMaterial),
      into: still(panels[index].into, insideMaterial),
    }));
    return {
      site,
      design,
      x: site.east - origin.east,
      z: origin.north - site.north,
      plot: null,
      frame: new Matrix4(),
      laidFrom: -1,
      built: false,
      outside: still(design.outside, outsideMaterial),
      far: still(design.far, outsideMaterial),
      depth: still(design.inside, depthMaterial),
      inside: still(design.inside, insideMaterial),
      glass: still(design.glass, glass.material),
      // Until it's laid, a speck in its place, so the one pipeline every home's shares is built with the rest.
      works: still(geometryOf(new Shell().tri([0, 0, 0], [0, 0, 0.01], [0.01, 0, 0], "dealer-gravel").build()), outsideMaterial),
      doors,
    };
  });
  const meshesOf = ({ outside, far, depth, inside, glass: panes, works, doors }: Standing) => [outside, far, depth, inside, panes, works, ...doors.flatMap((door) => [door.out, door.into])];

  const turn = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const one = new Vector3(1, 1, 1);
  const posed = new Matrix4();
  const tipped = new Matrix4();

  /** An up-and-over door as far open as it is: its foot up the opening, its head back along the ceiling. */
  const poseDoor = (each: Standing, door: Door) => {
    const { at, yaw, tallM } = door.door;
    const angle = (door.open * Math.PI) / 2;
    posed.compose(new Vector3(...at), turn.setFromAxisAngle(up, yaw), one);
    tipped.makeRotationX(-angle).setPosition(0, tallM, -tallM * Math.sin(angle));
    for (const mesh of [door.out, door.into]) {
      mesh.matrix.copy(each.frame).multiply(posed).multiply(tipped);
      mesh.matrixWorld.copy(mesh.matrix);
    }
    door.shown = door.open;
  };

  const lay = (each: Standing) => {
    const plot = layPlot(each.site, each.design.home, origin, land);
    each.plot = plot;
    each.frame.compose(new Vector3(...plot.at), turn.setFromAxisAngle(up, plot.yaw), one);
    for (const mesh of [each.outside, each.far, each.depth, each.inside, each.glass, each.works]) {
      mesh.matrix.copy(each.frame);
      mesh.matrixWorld.copy(each.frame);
    }
    each.works.geometry.dispose();
    each.works.geometry = geometryOf(worksSoup(plot));
    for (const door of each.doors) poseDoor(each, door);
    return plot;
  };

  let litHome: Standing | null = null;
  /** Whether a dealership has written the light since a home or none had it. */
  let lightTaken = false;
  let litFrame = new Matrix4();
  let showingAll = false;
  let onGround = true;

  /** Lights the rooms of a home, or of none: the one light every place shares. */
  const light = (each: Standing | null) => {
    if (!lightTaken && each === litHome && (each === null || litFrame.equals(each.frame))) return;
    lightTaken = false;
    litHome = each;
    if (!each) {
      lighting.clear();
      return;
    }
    litFrame = each.frame.clone();
    const { rooms, doors } = each.design.home;
    // A car in none of the rooms, a nose out of the door, takes the garage's.
    lighting.setRooms(rooms, each.frame, Math.max(0, rooms.findIndex(({ id }) => id === doors[0]?.room)));
    for (const door of each.doors) lighting.setOpen(door.opening, door.open);
  };

  const moveDoors = (each: Standing, plot: LaidPlot, seconds: number, movers: readonly Mover[], standingAt: readonly { x: number; z: number }[], walker: AtHome | null) => {
    for (const door of each.doors) {
      const { at, yaw, wideM } = door.door;
      const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
      const inDoor = (x: number, z: number): [along: number, out: number] => [(x - at[0]) * cos - (z - at[2]) * sin, (x - at[0]) * sin + (z - at[2]) * cos];
      let wanted = 0;
      let already = false;
      for (const { x, z, speedMS } of movers) {
        const [localX, , localZ] = plot.toPlot([x, 0, z]);
        const away = Math.hypot(localX - at[0], localZ - at[2]);
        if (away < OPENS_FROM_M) wanted = 1;
        if (away < OPEN_BY_M && speedMS > QUICK_MS) already = true;
      }
      for (const { x, z } of standingAt) {
        const [along, out] = inDoor(x, z);
        if (Math.abs(along) < wideM / 2 && Math.abs(out) < HOLDS_DOOR_M) wanted = 1;
      }
      if (walker?.site === each.site.id) {
        const [along, out] = inDoor(walker.body.x, walker.body.z);
        const away = Math.hypot(Math.max(0, Math.abs(along) - wideM / 2), out);
        if (walker.body.y < at[1] + 1 && away < WALKER_OPENS_M) wanted = 1;
        if (walker.body.y < at[1] + 1 && away < WALKER_OPEN_BY_M) already = true;
        // The door of the car at hand: open by the time they're in it.
        if (walker.hand && Math.abs(inDoor(walker.hand.x, walker.hand.z)[0]) < wideM / 2) wanted = 1;
      }
      const most = seconds / DOOR_S;
      door.open = already ? 1 : door.open + Math.max(-most, Math.min(most, wanted - door.open));
      if (door.open === door.shown) continue;
      poseDoor(each, door);
      if (litHome === each) lighting.setOpen(door.opening, door.open);
    }
  };

  return {
    /**
     * A frame: lays what the land has changed under, picks each home's version from the eye, lights the rooms of the
     * nearest and moves its doors. `roomTaken` is a dealership's room having the light.
     */
    update(eye: Vector3, seconds: number, movers: readonly Mover[], standingAt: (site: string) => readonly { x: number; z: number }[], walker: AtHome | null, roomTaken: boolean) {
      let nearest: Standing | null = null;
      let nearestM: number = GLASS_CLOSES_M[1] + 30;
      for (const each of standing) {
        const { x, z, design } = each;
        const dx = x - eye.x;
        const dz = z - eye.z;
        const away = Math.sqrt(dx * dx + dz * dz);
        if (away < REACH_M && land.hasFar(x, z)) {
          const revision = land.revisionAt(x, z);
          if (revision !== each.laidFrom) {
            each.laidFrom = revision;
            const plot = lay(each);
            const detailed = land.hasDetail(x, z);
            if (detailed || each.built) inputs.setBuilt(each.site.id, detailed ? plot.built : null);
            each.built = detailed;
          }
        } else if (each.built && !land.hasDetail(x, z)) {
          inputs.setBuilt(each.site.id, null);
          each.built = false;
          each.laidFrom = -1;
        }
        if (showingAll) continue;
        const shown = onGround && each.plot !== null && away < REACH_M;
        const near = shown && away < design.swapM;
        each.outside.visible = near;
        each.glass.visible = near;
        for (const door of each.doors) door.out.visible = near;
        each.far.visible = shown && !near;
        each.works.visible = shown && away < WORKS_REACH_M;
        if (near && away < nearestM) [nearest, nearestM] = [each, away];
      }
      if (showingAll) return;
      if (roomTaken) {
        nearest = null;
        // The room has written the light for itself: whoever has it next writes it again.
        litHome = null;
        lightTaken = true;
      } else {
        light(nearest);
      }
      glass.setClosed(roomTaken);
      for (const each of standing) {
        const lit = each === nearest;
        each.depth.visible = lit;
        each.inside.visible = lit;
        for (const door of each.doors) door.into.visible = lit;
        if (lit && each.plot) moveDoors(each, each.plot, seconds, movers, standingAt(each.site.id), walker);
      }
    },
    /** Where each home stands now, laid on the land, or null before it has been. */
    plot: (site: string): LaidPlot | null => standing.find((each) => each.site.id === site)?.plot ?? null,
    frameOf(site: string): Matrix4 {
      const each = standing.find((candidate) => candidate.site.id === site);
      if (!each) throw new Error(`no home ${site}`);
      return each.frame;
    },
    /** The home whose rooms are lit, the nearest. */
    lit: (): string | null => litHome?.site.id ?? null,
    /** How far open a home's doors are. */
    doorsOpen: (site: string) => standing.find((each) => each.site.id === site)?.doors.map(({ open }) => open) ?? [],
    /** Whether the line between two points of the scene is clear of a lit home: as far along it as it is, from 0 to 1. */
    clearTo(from: readonly [number, number, number], to: readonly [number, number, number]): number {
      if (!litHome?.plot) return 1;
      const { plot, design } = litHome;
      const [a, b] = [plot.toPlot([...from]), plot.toPlot([...to])];
      let first = 1;
      for (const { low, high } of design.home.boxes) {
        let [enters, leaves] = [0, first];
        for (let axis = 0; axis < 3 && enters < leaves; axis++) {
          const way = b[axis] - a[axis];
          if (Math.abs(way) < 1e-6) {
            if (a[axis] < low[axis] || a[axis] > high[axis]) leaves = -1;
            continue;
          }
          const [t0, t1] = [(low[axis] - a[axis]) / way, (high[axis] - a[axis]) / way];
          enters = Math.max(enters, Math.min(t0, t1));
          leaves = Math.min(leaves, Math.max(t0, t1));
        }
        // A box the line starts in is none of its way: the car's own floor.
        if (enters > 0 && enters < leaves) first = enters;
      }
      return first;
    },
    /**
     * How high the chase camera may be at a place of the scene, for a car this high: under a lit home's raised door,
     * and down to it from a little way off.
     */
    headroom(x: number, carY: number, z: number): number {
      if (!litHome?.plot) return Infinity;
      const { plot, design } = litHome;
      const [localX, localY, localZ] = plot.toPlot([x, carY, z]);
      let most = Infinity;
      for (const { rect: [x0, z0, x1, z1], eyeY } of design.raised) {
        if (localY > eyeY) continue;
        const away = Math.hypot(Math.max(x0 - localX, 0, localX - x1), Math.max(z0 - localZ, 0, localZ - z1));
        if (away < DIP_FROM_M) most = Math.min(most, plot.at[1] + eyeY + away * DIP_SLOPE);
      }
      return most;
    },
    /** Every version at once, so their pipelines are built before the drive. */
    showAll(every: boolean) {
      showingAll = every;
      for (const each of standing) {
        for (const mesh of meshesOf(each)) {
          mesh.visible = every && onGround;
          // Compiled wherever it stands and whichever way the camera faces at the start.
          mesh.frustumCulled = !every;
        }
      }
    },
    show(shown: boolean) {
      onGround = shown;
      if (!shown) for (const each of standing) for (const mesh of meshesOf(each)) mesh.visible = false;
    },
    dispose() {
      for (const each of standing) {
        scene.remove(...meshesOf(each));
        each.works.geometry.dispose();
      }
      for (const { outside, far, inside, glass: panes, panels } of designs.values()) {
        for (const geometry of [outside, far, inside, panes, ...panels.flatMap(({ out, into }) => [out, into])]) geometry.dispose();
      }
      for (const material of [outsideMaterial, glass.material]) material.dispose();
    },
  };
}

export type HomeViews = ReturnType<typeof createHomeViews>;
