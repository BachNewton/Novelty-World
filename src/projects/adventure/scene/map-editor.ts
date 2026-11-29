import * as THREE from "three/webgpu";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { themeColor } from "@/shared/lib/three/theme-color";
import { isTextEntryTarget } from "@/shared/lib/utils";
import type { Cliff, Face } from "../cliffs";
import { groundDropped, pieceDropped, type Eyedropped } from "../editor/eyedropper";
import { added, drawnOf, piecesOf, placeOf, replaced, withGround, withWays, type MapDocument } from "../editor/map";
import { editActionOf, FINE_RAISE_STEP, RAISE_STEP, type EditAction } from "../editor/keys";
import type { PaletteEntry } from "../editor/palette";
import type { TownTexture } from "../fantasy-town";
import { cycled, faced, heightAt, levelled, onGround, painted, unfitted, withTile, type Cell, type GroundKind, type GroundLayer } from "../ground";
import type { ControlState } from "../input/controls";
import type { KitPiece } from "../kit";
import type { Placement } from "../town";
import { CHOICES, DIRS, drawnWays, hasChoice, laid, LEVEL, onLand, pieceOf, riseOf, stepFrom, TYPE_NAMES, type WayCell, type WayEnd, type WayTypeName } from "../way-layer";
import type { GroundTiles } from "./ground-tiles";
import { placementMatrix } from "../colliders";
import type { TownLayer } from "./town-layer";

/** How many changes back undo reaches. */
const UNDO_DEPTH = 200;
/** How far a press may move, in pixels, and still be a click rather than a drag. */
const CLICK_SLOP = 4;
/** How fast WASD slides the camera over the map, in its distance from what it looks at each second; Shift trebles it. */
const PAN_SPEED = 1.2;
const SPRINT_PAN = 3;
/** The camera's reach while editing: further out than play's, to look over the whole map. */
const EDIT_DISTANCE = { min: 1, max: 30 };
/** Where the camera goes on entering the editor: above and behind what it looks at, looking down over the map. */
const EDIT_EYE = new THREE.Vector3(0, 9, 7);
/** How see-through a piece about to be placed or moved is drawn. */
const GHOST_OPACITY = 0.55;
/** How far above its level the cell under the pointer is outlined, so the ground never hides it. */
const MARK_LIFT = 0.02;
/** How far a piece's up handle moves it a step: as the raise key does, and with Shift, as Shift with it does. */
const HEIGHT_SNAP = { coarse: RAISE_STEP, fine: FINE_RAISE_STEP } as const;
/** How strongly what a click would select is lightened under the pointer: well short of the selection's outline. */
const HOVER_LIGHT = 0.08;

/** What the left button does: place and select pieces, paint the ground, or build ways. */
export type EditMode = "pieces" | "ground" | "ways";

/** What the way builder shows: the type it builds, the choice of the next cell (an index into `CHOICES`) and which choices the type has a piece for, whether a way is open to go on from, and whether it goes on from a slope, which can't turn. */
export interface WayView {
  type: WayTypeName;
  choice: number;
  has: boolean[];
  open: boolean;
  onSlope: boolean;
}

/** What the ground's brush does: paint a kind (empty takes the ground away) or give a face to each cell a stroke crosses, or shape the land a square at a time. */
export type Brush = GroundKind | "land" | "face";

/** The faces the face brush gives, in the order its key goes round them; null takes a cell's face away. */
export const BRUSH_FACES: readonly (Face | null)[] = ["steps", "ramp", "cave", "cut", null];

/** How far the pointer is dragged, up or down the screen in pixels, to raise or lower the land a half storey. */
const LAND_STEP_PIXELS = 12;
/** The land tool's largest square, in cells a side. */
export const MAX_LAND_SIZE = 9;

/**
 * What the editor's panel shows: the piece selected and where it stands, the
 * piece about to be placed and its texture, whether undo and redo reach
 * anything, what the left button does, and the brush: the tile a kind's brush
 * chooses where it fits, the cliff the raise brush gives (null: the stone of
 * the rise beside), and the face the face brush gives (null: none); and the
 * eyedropper: whether the next click picks up, and how many pieces it has
 * picked up (`revealed`), each to be shown in the palette.
 */
export interface EditorView {
  selected: { placement: Placement; place: string } | null;
  armed: KitPiece | null;
  armedTexture: TownTexture | undefined;
  canUndo: boolean;
  canRedo: boolean;
  mode: EditMode;
  brush: Brush;
  tile: string | null;
  cliff: Cliff | null;
  face: Face | null;
  revealed: number;
  eyedropping: boolean;
  way: WayView | null;
  landSize: number;
}

export interface EditorListeners {
  /** The map changed: an edit, an undo or redo, or a map loaded in its place. */
  changed: (map: MapDocument) => void;
  /** A changed map is drawn, so where each of its pieces stands is known. */
  shown: (map: MapDocument) => void;
  view: (view: EditorView) => void;
  /** The editor's key was pressed, to go into the editor or out of it. */
  toggle: () => void;
  failed: (message: string) => void;
}

/** The piece about to be placed, in the colour map it was picked in, and how it will stand. */
interface Armed {
  piece: KitPiece;
  turn: number;
  mirror: boolean;
  y: number;
  texture?: TownTexture;
}

interface Saved {
  eye: THREE.Vector3;
  target: THREE.Vector3;
  buttons: OrbitControls["mouseButtons"];
  pan: boolean;
  distance: { min: number; max: number };
}

/**
 * The map editor, in the scene: click a piece to select it, and move it by its
 * handles (three.js's transform gizmo: an arrow along each way, snapped to
 * whole cells across the map and to a twentieth of a storey up, or a ring that
 * turns it a quarter at a time), or turn, mirror, raise, lower or delete it
 * from the keys or the panel; pick a piece from the palette and click a cell
 * to place it. In ground mode the left button paints cells instead, a stroke
 * at a time, each stroke one change. What a click would select is lightened
 * under the pointer, picked at most once a frame. The left button
 * is the editor's while it is open: the right drags the camera round, the
 * middle slides it, the wheel zooms, and WASD slides it over the map. Every
 * change is a new map, never one changed in place, so undo is the map before,
 * and the map's drawing rebuilds only the chunks the change touched.
 */
export class MapEditor {
  private readonly group = new THREE.Group();
  private readonly ray = new THREE.Raycaster();
  private readonly cellMark: THREE.LineSegments;
  /** Each dirt or water cell the kit has no tile for, crossed out: the join there is the nearest the kit has. */
  private readonly unfittedMarks = new THREE.LineSegments(new THREE.BufferGeometry(), overlayLine("--color-brand-orange"));
  private readonly selectionBox: THREE.Box3Helper;
  /** Each piece's ghost in each texture, by `ghostName`. */
  private readonly ghosts = new Map<string, Promise<THREE.Object3D>>();
  private ghost: THREE.Object3D | null = null;
  /** The ghost asked for last: one that loads after another was asked for is never shown. */
  private ghostWanted: string | null = null;
  private readonly undone: MapDocument[] = [];
  private readonly redone: MapDocument[] = [];
  private selected: Placement | null = null;
  private armed: Armed | null = null;
  /** The cell under the pointer, at the height of what is being placed or moved. */
  private hover: readonly [number, number] | null = null;
  private press: { x: number; y: number } | null = null;
  /** Where the middle button went down: let go there and it is a click, which picks up; moved, it slid the camera. */
  private middlePress: { x: number; y: number } | null = null;
  /** The selected piece's handles, on a stand-in at its origin which they move; the piece is redrawn where they leave it. */
  private readonly handles: TransformControls;
  private readonly handle = new THREE.Object3D();
  /** What the panel was last told, so it is told again only when that changes: a pointer's every move redraws nothing there. */
  private told: EditorView | null = null;
  /** Where the handles have the selected piece while they are dragged, or null while they aren't. */
  private moving: Placement | null = null;
  /** Whether Shift was held at the pointer's last move, for the up handle's finer step. */
  private fine = false;
  private saved: Saved | null = null;
  private mode: EditMode = "pieces";
  private brush: Brush = "dirt";
  /** The tile the kind's brush chooses for each cell it crosses whose shape has it, or none. */
  private tile: string | null = null;
  /** The cliff the raise brush gives the cells it raises, or null for the stone of the rise beside. */
  private cliff: Cliff | null = null;
  private face: Face | null = "steps";
  /** How many pieces the eyedropper has picked up, so the panel shows each in the palette. */
  private revealed = 0;
  /** Whether the next click picks up what it is on, as the eyedropper's button asks; its key picks up at once. */
  private eyedropping = false;
  /**
   * The ground a stroke has painted so far, the cell it reached last, the
   * cells it has crossed (each raised or lowered once a stroke), how far it
   * raises, and the height it started at, where it goes on finding cells so
   * the ground it raises never stands in its way: drawn as it goes, and one
   * change when the button comes up.
   */
  private stroke: { ground: GroundLayer; last: Cell; crossed: Set<string>; level: number } | null = null;
  /** The land tool's square, in cells a side. */
  private landSize = 1;
  /** A drag of the land tool: the square it shapes, the ground before it, where the pointer went down, and the ground as dragged so far; one change when the button comes up. */
  private landDrag: { cells: Cell[]; from: GroundLayer; startY: number; ground: GroundLayer } | null = null;
  /** The map's pieces, found once for each map. */
  private pieces: readonly Placement[];
  /** Where the pointer is over the canvas, in the camera's terms, and the buttons it holds: what it hovers over is picked from these once a frame. */
  private pointer: THREE.Vector2 | null = null;
  private buttons = 0;
  /** Whether what the pointer hovers over is to be picked again: the pointer, the map or what a click does changed. A moved camera is seen by its matrix. */
  private hoverStale = true;
  private readonly hoverRay = new THREE.Raycaster();
  private readonly hoverView = new THREE.Matrix4();
  /** What a click would select under the pointer, and its copy drawn lightened over it. */
  private hovered: Placement | null = null;
  private hoverMark: THREE.Object3D | null = null;
  private readonly hoverMaterial: THREE.MeshBasicMaterial;
  /** The way's open end, which the next cell goes on from. */
  private wayEnd: WayEnd | null = null;
  /** The type the next cell is built of, and its choice, an index into `CHOICES`. */
  private wayType: WayTypeName = "track";
  private wayChoice = LEVEL;
  /** A drag laying flat cells: the cell it reached last, the ways it has laid so far, and where it ends; one change when the button comes up. */
  private wayDrag: { last: Cell; ways: WayCell[]; end: WayEnd } | null = null;
  /** The way's cells drawn as pieces of their own, by the piece. */
  private wayCells: ReadonlyMap<Placement, WayCell>;
  /** The ground as drawn: the map's, the land's grass become track under the ways that lie on it. */
  private drawnGround: GroundLayer;
  /** The cell a way leads into where no piece fits, crossed out. */
  private readonly noFit = new THREE.LineSegments(new THREE.BufferGeometry(), overlayLine("--color-brand-orange"));
  active = false;

  constructor(
    private map: MapDocument,
    private readonly layer: TownLayer,
    private readonly ground: GroundTiles,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly orbit: OrbitControls,
    private readonly canvas: HTMLElement,
    private readonly listeners: EditorListeners,
  ) {
    const square = new THREE.BufferGeometry().setFromPoints(
      [[0, 0], [1, 0], [1, 0], [1, 1], [1, 1], [0, 1], [0, 1], [0, 0]].map(([x, z]) => new THREE.Vector3(x, 0, z)),
    );
    this.cellMark = new THREE.LineSegments(square, overlayLine("--color-brand-blue"));
    this.selectionBox = new THREE.Box3Helper(new THREE.Box3(), themeColor("--color-brand-pink"));
    Object.assign(this.selectionBox.material, { depthTest: false, transparent: true });
    this.cellMark.renderOrder = this.selectionBox.renderOrder = 2;
    this.cellMark.visible = this.selectionBox.visible = false;
    this.unfittedMarks.renderOrder = 2;
    this.noFit.renderOrder = 2;
    this.group.add(this.cellMark, this.selectionBox, this.handle, this.unfittedMarks, this.noFit);
    this.markUnfitted(map.ground);
    this.handles = new TransformControls(camera, canvas);
    this.handles.setSpace("world");
    this.handles.setRotationSnap(Math.PI / 2);
    this.handles.enabled = false;
    // Snapped as they go, by the piece's own cell rather than the world's units, since a piece's origin is its cell's middle.
    this.handles.addEventListener("objectChange", () => {
      if (this.selected === null) return;
      this.moving = this.fromHandle(this.selected);
      this.handle.position.copy(origin(this.moving));
      this.refresh();
    });
    this.handles.addEventListener("dragging-changed", ({ value }) => {
      this.orbit.enabled = !value;
      if (value === true) return;
      const moving = this.moving;
      const selected = this.selected;
      this.moving = null;
      if (moving === null || selected === null || same(moving, selected)) {
        this.refresh();
        return;
      }
      this.selected = moving;
      this.commit(replaced(this.map, selected, moving));
    });
    this.group.add(this.handles.getHelper());
    const drawn = drawnOf(map);
    this.pieces = drawn.pieces;
    this.wayCells = drawn.ways;
    this.drawnGround = drawn.ground;
    // Added over the piece's own faces, at their very depth, so it only lightens what is seen of it.
    this.hoverMaterial = new THREE.MeshBasicMaterial({
      color: themeColor("--color-text-primary"),
      transparent: true,
      opacity: HOVER_LIGHT,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.DoubleSide,
    });
    window.addEventListener("keydown", this.key);
  }

  /** Go into the editor, looking down over the map round `focus`, or back out to the view as it was. */
  setActive(on: boolean, focus: THREE.Vector3): void {
    if (on === this.active) return;
    this.active = on;
    if (on) {
      this.saved = {
        eye: this.camera.position.clone(),
        target: this.orbit.target.clone(),
        buttons: { ...this.orbit.mouseButtons },
        pan: this.orbit.enablePan,
        distance: { min: this.orbit.minDistance, max: this.orbit.maxDistance },
      };
      this.orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
      this.orbit.enablePan = true;
      this.orbit.screenSpacePanning = false;
      this.orbit.minDistance = EDIT_DISTANCE.min;
      this.orbit.maxDistance = EDIT_DISTANCE.max;
      this.orbit.target.set(focus.x, 0, focus.z);
      this.camera.position.copy(this.orbit.target).add(EDIT_EYE);
      this.canvas.addEventListener("pointerdown", this.down);
      this.canvas.addEventListener("pointermove", this.moveOver);
      this.canvas.addEventListener("pointerleave", this.leave);
      window.addEventListener("pointerup", this.up);
      this.scene.add(this.group);
    } else {
      const saved = this.saved;
      if (saved === null) throw new Error("adventure: the editor closed without having opened");
      this.camera.position.copy(saved.eye);
      this.orbit.target.copy(saved.target);
      this.orbit.mouseButtons = saved.buttons;
      this.orbit.enablePan = saved.pan;
      this.orbit.minDistance = saved.distance.min;
      this.orbit.maxDistance = saved.distance.max;
      this.canvas.removeEventListener("pointerdown", this.down);
      this.canvas.removeEventListener("pointermove", this.moveOver);
      this.canvas.removeEventListener("pointerleave", this.leave);
      window.removeEventListener("pointerup", this.up);
      this.group.removeFromParent();
      this.armed = null;
      this.selected = null;
      this.moving = null;
      this.press = null;
      this.hover = null;
      this.stroke = null;
      this.pointer = null;
      this.setHovered(null);
      this.setEyedropping(false);
    }
    this.hoverStale = true;
    this.orbit.update();
    this.refresh();
  }

  /** A frame of the editor: the camera slid as WASD ask, and what the pointer hovers over picked again if anything moved. */
  frame(controls: ControlState, dt: number): void {
    this.slide(controls, dt);
    this.pickHover();
  }

  /** Slide the camera over the map as WASD ask, relative to the way it looks; Shift slides faster. */
  private slide({ ahead, right, sprint }: ControlState, dt: number): void {
    if (ahead === 0 && right === 0) return;
    const look = this.camera.getWorldDirection(new THREE.Vector3());
    const forward = new THREE.Vector2(look.x, look.z).normalize();
    const speed = this.camera.position.distanceTo(this.orbit.target) * PAN_SPEED * (sprint ? SPRINT_PAN : 1) * dt;
    const shift = new THREE.Vector3(forward.x * ahead - forward.y * right, 0, forward.y * ahead + forward.x * right).multiplyScalar(speed);
    this.camera.position.add(shift);
    this.orbit.target.add(shift);
  }

  /** Pick a piece to place, in the colour map it was picked in, or none. */
  arm(entry: PaletteEntry | null): void {
    this.armed = entry === null ? null : { piece: entry.piece, texture: entry.texture, turn: this.armed?.turn ?? 0, mirror: false, y: this.armed?.y ?? 0 };
    if (entry !== null) {
      this.selected = null;
      this.setMode("pieces");
    }
    this.hoverStale = true;
    this.refresh();
  }

  /** Have the left button place and select pieces, or paint the ground. */
  setMode(mode: EditMode): void {
    if (mode === this.mode) return;
    this.setHovered(null);
    this.mode = mode;
    if (mode !== "pieces") {
      this.armed = null;
      this.selected = null;
    }
    if (mode !== "ways") this.wayEnd = null;
    this.wayDrag = null;
    this.stroke = null;
    this.hoverStale = true;
    this.refresh();
  }

  /** Paint with a kind of ground (grass, which also rubs out, dirt, water, or empty, which takes the ground away), its plain tiles; raise or lower it; or give cells a face. */
  setBrush(brush: Brush): void {
    this.brush = brush;
    this.tile = null;
    this.setMode("ground");
    this.refresh();
  }

  /** Shape the land with its faces made as `cliff`, or in the stone of the rise beside where it is null. */
  setCliff(cliff: Cliff | null): void {
    this.cliff = cliff;
    this.setBrush("land");
  }

  /** Make the land tool's square bigger or smaller, by `by` cells a side. */
  sizeLand(by: number): void {
    this.landSize = Math.min(MAX_LAND_SIZE, Math.max(1, this.landSize + by));
    this.setBrush("land");
  }

  /** The land tool's square round a cell, on the grid. */
  private landArea([x, z]: Cell): Cell[] {
    const from = -Math.floor((this.landSize - 1) / 2);
    const cells: Cell[] = [];
    for (let dx = from; dx < from + this.landSize; dx++) {
      for (let dz = from; dz < from + this.landSize; dz++) if (onGround(x + dx, z + dz)) cells.push([x + dx, z + dz]);
    }
    return cells;
  }

  /**
   * The land a drag of the land tool makes, as RollerCoaster Tycoon 2's land
   * tool does: each half storey up first brings the square level with its
   * highest cell, then raises it, and each down first with its lowest, then
   * lowers it.
   */
  private dragLand(clientY: number): void {
    const drag = this.landDrag;
    if (drag === null) return;
    const steps = Math.round((drag.startY - clientY) / LAND_STEP_PIXELS);
    const heights = drag.cells.map(([x, z]) => heightAt(drag.from, x, z));
    const [low, high] = [Math.min(...heights), Math.max(...heights)];
    const uneven = high > low ? 1 : 0;
    const ground =
      steps === 0 ? drag.from : levelled(drag.from, drag.cells, steps > 0 ? high + steps - uneven : low + steps + uneven, this.cliff ?? undefined);
    if (ground === drag.ground) return;
    drag.ground = ground;
    this.markUnfitted(ground);
    this.hoverStale = true;
    this.ground.show(drawnWays(this.map.ways, ground).ground, this.pieces).then(
      () => {
        this.hoverStale = true;
      },
      (error: unknown) => this.listeners.failed(String(error)),
    );
    this.refresh();
  }

  /** Give cells a face, or take theirs away where it is null. */
  setFace(face: Face | null): void {
    this.face = face;
    this.setBrush("face");
  }

  /** Have the next click pick up what it is on, or not. */
  setEyedropping(on: boolean): void {
    this.eyedropping = on;
    this.canvas.style.cursor = on ? "crosshair" : "";
    this.refresh();
  }

  /** Pick up whatever is under the pointer, ready to make more of it: a piece to place as it stands, or the brush that makes a tile or a cliff. */
  eyedrop(): void {
    if (this.pointer === null || this.stroke !== null || this.handles.dragging) return;
    this.hoverRay.setFromCamera(this.pointer, this.camera);
    const piece = hitOf(this.layer, this.hoverRay);
    const ground = hitOf(this.ground, this.hoverRay);
    const picked =
      piece !== null && (ground === null || piece.distance <= ground.distance)
        ? pieceDropped(piece.placement)
        : ground === null
          ? null
          : groundDropped(this.map.ground, ground.placement);
    if (picked !== null) this.take(picked);
  }

  private take(picked: Eyedropped): void {
    switch (picked.pick) {
      case "piece": {
        const { entry, turn, mirror, y } = picked;
        this.arm(entry);
        this.armed = { piece: entry.piece, texture: entry.texture, turn, mirror, y };
        this.revealed++;
        this.refresh();
        return;
      }
      case "paint":
        this.setBrush(picked.kind);
        this.tile = picked.tile;
        this.refresh();
        return;
      case "raise":
        this.setCliff(picked.cliff);
        return;
      case "face":
        this.setFace(picked.face);
        return;
    }
  }

  /** Give the cell under the pointer the next of the tiles the kit makes for its shape. */
  cycleVariant(): void {
    if (this.mode !== "ground" || this.hover === null || this.stroke !== null) return;
    const ground = cycled(this.map.ground, this.hover[0], this.hover[1], this.ground.ramps());
    if (ground !== this.map.ground) this.commit(withGround(this.map, ground));
  }

  /** Put another map in this one's place, as one change that undo takes back. */
  replace(map: MapDocument): void {
    this.selected = null;
    this.commit(map);
  }

  undo(): void {
    this.step(this.undone, this.redone);
  }

  redo(): void {
    this.step(this.redone, this.undone);
  }

  /** Turn the selected piece, or the one about to be placed, a quarter anticlockwise seen from above (or back with `back`). */
  turn(back = false): void {
    const by = back ? 3 : 1;
    this.alter((p) => turnedInCell(p, by), (a) => ({ ...a, turn: (a.turn + by) % 4 }));
  }

  mirror(): void {
    this.alter(
      ({ mirror, ...p }) => (mirror === true ? p : { ...p, mirror: true }),
      (a) => ({ ...a, mirror: !a.mirror }),
    );
  }

  /** Raise the selected piece, or the one about to be placed, by `by` storeys; lower it by a negative step. */
  raise(by: number): void {
    const up = (y: number | undefined): number => Math.round(((y ?? 0) + by) * 100) / 100;
    this.alter((p) => ({ ...p, y: up(p.y) }), (a) => ({ ...a, y: up(a.y) }));
  }

  remove(): void {
    const selected = this.selected;
    if (selected === null) return;
    this.selected = null;
    this.commit(replaced(this.map, selected, null));
  }

  /** Have the handles move the selected piece, or turn it. */
  switchHandles(): void {
    this.handles.setMode(this.handles.mode === "translate" ? "rotate" : "translate");
    this.refresh();
  }

  /** Let go of the piece about to be placed, or else of the selection; painting, of the tile the brush chooses. */
  drop(): void {
    if (this.eyedropping) {
      this.setEyedropping(false);
      return;
    }
    if (this.armed !== null) this.armed = null;
    else if (this.mode === "ways") this.wayEnd = null;
    else if (this.mode === "ground") this.tile = null;
    else this.selected = null;
    this.refresh();
  }

  dispose(): void {
    if (this.active) this.setActive(false, this.orbit.target);
    window.removeEventListener("keydown", this.key);
    this.handles.dispose();
    this.hoverMaterial.dispose();
    this.unfittedMarks.geometry.dispose();
    this.noFit.geometry.dispose();
  }

  private alter(placed: (p: Placement) => Placement, armed: (a: Armed) => Armed): void {
    if (this.selected !== null) {
      const next = placed(this.selected);
      const map = replaced(this.map, this.selected, next);
      this.selected = next;
      this.commit(map);
    } else if (this.armed !== null) {
      this.armed = armed(this.armed);
      this.refresh();
    }
  }

  private commit(map: MapDocument): void {
    this.undone.push(this.map);
    if (this.undone.length > UNDO_DEPTH) this.undone.shift();
    this.redone.length = 0;
    this.show(map);
  }

  private step(from: MapDocument[], to: MapDocument[]): void {
    const map = from.pop();
    if (map === undefined) return;
    to.push(this.map);
    this.show(map);
  }

  /** Make a map the editor's, tell the page, and draw it. */
  private show(map: MapDocument): void {
    const drawn = drawnOf(map);
    this.pieces = drawn.pieces;
    this.wayCells = drawn.ways;
    this.drawnGround = drawn.ground;
    this.map = map;
    if (this.selected !== null && placeOf(map, this.selected) === null) this.selected = null;
    const end = this.wayEnd;
    if (end !== null && !map.ways.some((c) => c.x === end.x && c.z === end.z)) this.wayEnd = null;
    this.hoverStale = true;
    this.listeners.changed(map);
    this.markUnfitted(drawn.ground);
    this.refresh();
    Promise.all([this.layer.show(this.pieces), this.ground.show(drawn.ground, this.pieces)]).then(
      () => {
        // A later change may have been asked for while this one was drawn: only the editor's map now is told of.
        if (this.map !== map) return;
        this.listeners.shown(map);
        this.hoverStale = true;
        this.refresh();
      },
      (error: unknown) => this.listeners.failed(String(error)),
    );
  }

  private readonly key = (event: KeyboardEvent): void => {
    if (isTextEntryTarget(event.target)) return;
    const action = editActionOf(event);
    if (action === null || (!this.active && action !== "toggle")) return;
    event.preventDefault();
    if (event.repeat && (action === "toggle" || action === "undo" || action === "redo" || action === "remove" || action === "variant" || action === "face" || action === "eyedropper")) {
      return;
    }
    this.act(action, event.shiftKey);
  };

  private act(action: EditAction, shift: boolean): void {
    switch (action) {
      case "toggle":
        this.listeners.toggle();
        return;
      case "turn":
        if (this.mode === "ways") this.turnWay(false);
        else this.turn();
        return;
      case "turnBack":
        if (this.mode === "ways") this.turnWay(true);
        else this.turn(true);
        return;
      case "handles":
        this.switchHandles();
        return;
      case "mirror":
        this.mirror();
        return;
      case "raise":
        if (this.mode === "ways") this.stepChoice(1);
        else this.raise(shift ? FINE_RAISE_STEP : RAISE_STEP);
        return;
      case "lower":
        if (this.mode === "ways") this.stepChoice(-1);
        else this.raise(-(shift ? FINE_RAISE_STEP : RAISE_STEP));
        return;
      case "remove":
        if (this.mode === "ways") this.removeWay();
        else this.remove();
        return;
      case "undo":
        this.undo();
        return;
      case "redo":
        this.redo();
        return;
      case "drop":
        this.drop();
        return;
      case "ground":
        this.setMode(this.mode === "ground" ? "pieces" : "ground");
        return;
      case "ways":
        this.setMode(this.mode === "ways" ? "pieces" : "ways");
        return;
      case "grass":
      case "dirt":
      case "water":
      case "empty":
      case "land":
        this.setBrush(action);
        return;
      case "smaller":
        this.sizeLand(-1);
        return;
      case "larger":
        this.sizeLand(1);
        return;
      case "face":
        this.setFace(this.brush === "face" ? BRUSH_FACES[(BRUSH_FACES.indexOf(this.face) + 1) % BRUSH_FACES.length] : this.face);
        return;
      case "variant":
        if (this.mode === "ways") this.cycleWayType();
        else this.cycleVariant();
        return;
      case "eyedropper":
        this.eyedrop();
        return;
    }
  }

  /** Aim the ray from the camera through the pointer, and keep where the pointer is for the hover. */
  private aim(event: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(this.pointer, this.camera);
  }

  /** The cell the ray meets at a height, or null when it looks away from that height. */
  private cellAt(height: number): [number, number] | null {
    return cellOn(this.ray, height);
  }

  /** The nearest drawn piece the ray meets. */
  private pick(): Placement | null {
    return this.layer.pick(this.ray);
  }

  /** Pick what a click would select under the pointer: at most once a frame, and only when the pointer, the camera or the map moved since the last pick. */
  private pickHover(): void {
    if (!this.active || (!this.hoverStale && this.camera.matrixWorld.equals(this.hoverView))) return;
    this.hoverStale = false;
    this.hoverView.copy(this.camera.matrixWorld);
    this.setHovered(this.hoverTarget());
  }

  /** What a click would select: in ground mode the cell a stroke would paint, else the nearest piece. Nothing over a handle, while a drag moves the camera or a handle, or while a piece is picked to place, whose ghost shows where it goes. */
  private hoverTarget(): Placement | null {
    // Any button but the left is the camera's.
    if (this.pointer === null || this.armed !== null || this.handles.dragging || this.handles.axis !== null || (this.buttons & ~1) !== 0) return null;
    this.hoverRay.setFromCamera(this.pointer, this.camera);
    if (this.mode === "ground") {
      const cell = this.stroke === null ? cellOnGround(this.hoverRay, this.shownGround()) : cellOn(this.hoverRay, this.stroke.level);
      return cell === null ? null : (this.ground.tileAt(cell[0], cell[1]) ?? null);
    }
    const picked = this.layer.pick(this.hoverRay);
    if (this.mode === "ways") return picked !== null && this.wayCells.has(picked) ? picked : null;
    return picked === this.selected || (picked !== null && this.wayCells.has(picked)) ? null : picked;
  }

  /** Lighten what a click would select, or nothing. */
  private setHovered(target: Placement | null): void {
    if (target === this.hovered) return;
    this.hovered = target;
    this.hoverMark?.removeFromParent();
    this.hoverMark =
      target === null ? null : this.mode === "ground" ? this.ground.highlightOf(target, this.hoverMaterial) : this.layer.highlightOf(target, this.hoverMaterial);
    if (this.hoverMark !== null) this.group.add(this.hoverMark);
  }

  /** The ground as it is drawn: the stroke's under way, or the map's. */
  private shownGround(): GroundLayer {
    return this.stroke?.ground ?? this.map.ground;
  }

  /**
   * Paint cells with the brush as part of the stroke under way, drawing the
   * ground as it goes; a cell is raised or lowered only the first time the
   * stroke crosses it. A kind's brush with a tile chooses it for every cell
   * the stroke has crossed whose shape has it once the stroke reaches it, since
   * a cell's shape changes as its neighbours are painted.
   */
  private paint(cells: readonly Cell[]): void {
    const stroke = this.stroke;
    if (stroke === null) return;
    const brush = this.brush;
    for (const [x, z] of cells) stroke.crossed.add(`${x},${z}`);
    let ground: GroundLayer;
    if (brush === "land") return;
    if (brush === "face") ground = faced(stroke.ground, cells, this.face);
    else {
      ground = painted(stroke.ground, cells, brush);
      if (this.tile !== null) ground = withTile(ground, [...stroke.crossed].map(cellOfKey), this.tile);
    }
    if (ground === stroke.ground) return;
    stroke.ground = ground;
    this.markUnfitted(ground);
    this.hoverStale = true;
    this.ground.show(drawnWays(this.map.ways, ground).ground, this.pieces).then(
      () => {
        this.hoverStale = true;
      },
      (error: unknown) => this.listeners.failed(String(error)),
    );
  }

  /** Cross out each cell of a ground whose shape the kit has no tile for. */
  private markUnfitted(ground: GroundLayer): void {
    const points = unfitted(ground).flatMap(([x, z]) => {
      const y = heightAt(ground, x, z) / 2 + MARK_LIFT;
      const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([dx, dz]) => new THREE.Vector3(x + dx, y, z + dz));
      const [a, b, c, d] = corners;
      return [a, b, b, c, c, d, d, a, a, c, b, d];
    });
    this.unfittedMarks.geometry.dispose();
    this.unfittedMarks.geometry = new THREE.BufferGeometry().setFromPoints(points);
  }

  /** The height the pointer's cell is outlined at: what is about to be placed's, the ground's in that cell while it is painted, or else the grid's. */
  private level(): number {
    if (this.mode !== "pieces") return this.hover === null ? 0 : heightAt(this.shownGround(), this.hover[0], this.hover[1]) / 2;
    return this.armed?.y ?? 0;
  }

  /** The cell under the pointer: where a stroke under way goes on at its height; the ground's own, at its height, while it is painted; else where the pointer meets the height of what is placed. */
  private pointedCell(): [number, number] | null {
    if (this.stroke !== null) return this.cellAt(this.stroke.level);
    return this.mode === "pieces" ? this.cellAt(this.armed?.y ?? 0) : cellOnGround(this.ray, this.shownGround());
  }

  /** Where the handles have put a piece: its cell from their stand-in's place, its height to the finest step, and its turn to a quarter. */
  private fromHandle(from: Placement): Placement {
    const { position, rotation } = this.handle;
    const quarter = ((Math.round(rotation.y / (Math.PI / 2)) % 4) + 4) % 4;
    const step = this.fine ? HEIGHT_SNAP.fine : HEIGHT_SNAP.coarse;
    // Stepped from where the piece stood, so a piece hung between steps keeps its height until it is moved.
    const start = from.y ?? 0;
    const y = Math.round((start + Math.round((position.y - start) / step) * step) * 100) / 100;
    const turned = turnedInCell(from, quarter - (from.turn ?? 0));
    const { y: _y, turn: _turn, ...rest } = turned;
    // Moved by whole cells from where it stood, so a piece set off its cell's middle (a wall drawn in to its footprint's edge) keeps its offset.
    const x = turned.x + Math.round(position.x - origin(from).x);
    const z = turned.z + Math.round(position.z - origin(from).z);
    return { ...rest, x, z, ...(y === 0 ? {} : { y }), ...(quarter === 0 ? {} : { turn: quarter }) };
  }

  private readonly down = (event: PointerEvent): void => {
    this.buttons = event.buttons;
    this.hoverStale = true;
    // The middle button slides the camera when dragged, and picks up as the eyedropper when clicked.
    if (event.button === 1) this.middlePress = { x: event.clientX, y: event.clientY };
    // A press on a handle is the handles'.
    if (event.button !== 0 || this.handles.dragging || this.handles.axis !== null) return;
    this.aim(event);
    if (this.eyedropping) {
      this.setEyedropping(false);
      this.eyedrop();
      return;
    }
    if (this.mode === "ways") {
      this.wayDown(event);
      return;
    }
    if (this.mode === "ground") {
      const cell = this.pointedCell();
      if (cell === null) return;
      if (this.brush === "land") {
        this.landDrag = { cells: this.landArea(cell), from: this.map.ground, startY: event.clientY, ground: this.map.ground };
        this.refresh();
        return;
      }
      this.stroke = { ground: this.map.ground, last: cell, crossed: new Set(), level: heightAt(this.map.ground, cell[0], cell[1]) / 2 };
      this.paint([cell]);
      return;
    }
    this.press = { x: event.clientX, y: event.clientY };
  };

  private readonly moveOver = (event: PointerEvent): void => {
    this.fine = event.shiftKey;
    this.buttons = event.buttons;
    this.hoverStale = true;
    this.aim(event);
    if (this.landDrag !== null) {
      this.dragLand(event.clientY);
      return;
    }
    this.hover = this.pointedCell();
    if (this.wayDrag !== null && this.hover !== null) this.wayDragTo(this.hover);
    const stroke = this.stroke;
    if (stroke !== null && this.hover !== null) {
      const cells = between(stroke.last, this.hover);
      stroke.last = this.hover;
      this.paint(cells);
    }
    this.refresh();
  };

  private readonly leave = (): void => {
    this.pointer = null;
    this.hoverStale = true;
    if (this.press !== null || this.stroke !== null) return;
    this.hover = null;
    this.refresh();
  };

  private readonly up = (event: PointerEvent): void => {
    this.buttons = event.buttons;
    this.hoverStale = true;
    const stroke = this.stroke;
    if (event.button === 0 && stroke !== null) {
      this.stroke = null;
      if (stroke.ground !== this.map.ground) this.commit(withGround(this.map, stroke.ground));
      return;
    }
    const land = this.landDrag;
    if (event.button === 0 && land !== null) {
      this.landDrag = null;
      if (land.ground !== this.map.ground) this.commit(withGround(this.map, land.ground));
      else this.refresh();
      return;
    }
    const drag = this.wayDrag;
    if (event.button === 0 && drag !== null) {
      this.wayDrag = null;
      this.wayEnd = drag.end;
      this.commit(withWays(this.map, drag.ways));
      return;
    }
    if (event.button === 1 && this.middlePress !== null) {
      const click = Math.hypot(event.clientX - this.middlePress.x, event.clientY - this.middlePress.y) <= CLICK_SLOP;
      this.middlePress = null;
      if (click) {
        this.aim(event);
        this.eyedrop();
      }
      return;
    }
    if (event.button !== 0 || this.press === null) return;
    const click = Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y) <= CLICK_SLOP;
    this.press = null;
    if (!click) return;
    if (this.mode === "ways") {
      this.buildWay();
      return;
    }
    if (this.armed === null) {
      const picked = this.pick();
      this.selected = picked !== null && this.wayCells.has(picked) ? null : picked;
      this.refresh();
      return;
    }
    if (this.hover !== null) {
      const { piece, turn, mirror, y, texture } = this.armed;
      const placement: Placement = { piece, x: this.hover[0], z: this.hover[1] };
      if (y !== 0) placement.y = y;
      if (turn !== 0) placement.turn = turn;
      if (mirror) placement.mirror = true;
      if (texture !== undefined) placement.texture = texture;
      this.commit(added(this.map, placement));
      return;
    }
    this.refresh();
  };

  /** Draw the selection, the cell under the pointer and the ghost of what is being placed or moved, and tell the panel. */
  private refresh(): void {
    const box = this.selected === null ? undefined : this.layer.shownBoundsOf(this.selected);
    this.selectionBox.visible = this.active && box !== undefined;
    if (box !== undefined) this.selectionBox.box.copy(box);

    const level = this.level();
    this.unfittedMarks.visible = this.active;
    this.cellMark.visible = this.active && this.hover !== null && (this.armed !== null || this.selected === null);
    if (this.hover !== null) this.cellMark.position.set(this.hover[0], level + MARK_LIFT, this.hover[1]);

    // The handles hold the selected piece while nothing is about to be placed; their stand-in waits at its origin, turned as it is.
    const held = this.active && this.armed === null ? this.selected : null;
    if (held === null) this.handles.detach();
    else {
      if (this.moving === null) {
        this.handle.position.copy(origin(held));
        this.handle.rotation.set(0, ((held.turn ?? 0) * Math.PI) / 2, 0);
      }
      this.handles.attach(this.handle);
      // A piece turns only about the up way.
      this.handles.showX = this.handles.showZ = this.handles.mode === "translate";
    }
    this.handles.enabled = held !== null;

    // The land tool's square, outlined at its highest cell: the one its drag shapes, or else the one round the cell under the pointer.
    const square = this.mode === "ground" && this.brush === "land" ? (this.landDrag?.cells ?? (this.hover === null ? null : this.landArea(this.hover))) : null;
    this.cellMark.scale.set(1, 1, 1);
    if (this.active && square !== null && square.length > 0) {
      const shown = this.landDrag?.ground ?? this.map.ground;
      const [x0, z0] = [Math.min(...square.map(([x]) => x)), Math.min(...square.map(([, z]) => z))];
      const [x1, z1] = [Math.max(...square.map(([x]) => x)), Math.max(...square.map(([, z]) => z))];
      this.cellMark.visible = true;
      this.cellMark.scale.set(x1 - x0 + 1, 1, z1 - z0 + 1);
      this.cellMark.position.set(x0, Math.max(...square.map(([x, z]) => heightAt(shown, x, z))) / 2 + MARK_LIFT, z0);
    }
    const next = this.active && this.mode === "ways" && this.wayDrag === null ? this.nextStep() : null;
    if (next !== null) {
      this.cellMark.visible = true;
      this.cellMark.position.set(next.cell.x, next.cell.y / 2 + MARK_LIFT, next.cell.z);
    }
    const ghost: Placement | null =
      this.moving ??
      (this.mode === "ways"
        ? next === null
          ? null
          : pieceOf([...this.map.ways, next.cell], next.cell)
        : this.armed !== null && this.hover !== null
          ? { ...this.armed, x: this.hover[0], z: this.hover[1] }
          : null);
    const end = this.wayEnd;
    this.markNoFit(this.active && this.mode === "ways" && end !== null && next === null && this.wayDrag === null ? [end.x + DIRS[end.dir][0], end.z + DIRS[end.dir][1]] : null);
    this.showGhost(this.active ? ghost : null);

    const selected = this.selected;
    const place = selected === null ? null : placeOf(this.map, selected);
    const view: EditorView = {
      selected: selected === null || place === null ? null : { placement: selected, place },
      armed: this.armed?.piece ?? null,
      armedTexture: this.armed?.texture,
      canUndo: this.undone.length > 0,
      canRedo: this.redone.length > 0,
      mode: this.mode,
      brush: this.brush,
      tile: this.tile,
      cliff: this.cliff,
      face: this.face,
      revealed: this.revealed,
      eyedropping: this.eyedropping,
      way: this.mode === "ways" ? this.wayView() : null,
      landSize: this.landSize,
    };
    const told = this.told;
    if (
      told !== null &&
      told.selected?.placement === view.selected?.placement &&
      told.selected?.place === view.selected?.place &&
      told.armed === view.armed &&
      told.armedTexture === view.armedTexture &&
      told.canUndo === view.canUndo &&
      told.canRedo === view.canRedo &&
      told.mode === view.mode &&
      told.brush === view.brush &&
      told.tile === view.tile &&
      told.cliff === view.cliff &&
      told.face === view.face &&
      told.revealed === view.revealed &&
      told.eyedropping === view.eyedropping &&
      JSON.stringify(told.way) === JSON.stringify(view.way) &&
      told.landSize === view.landSize
    ) {
      return;
    }
    this.told = view;
    this.listeners.view(view);
  }

  /** The cell the way would go on into, and where it goes on from there, or null where there is no way open or it can't go that way. */
  private nextStep(): { cell: WayCell; end: WayEnd } | null {
    return this.wayEnd === null ? null : stepFrom(this.wayEnd, this.wayType, CHOICES[this.wayChoice]);
  }

  private wayView(): WayView {
    return { type: this.wayType, choice: this.wayChoice, has: CHOICES.map((c) => hasChoice(this.wayType, c)), open: this.wayEnd !== null, onSlope: this.wayEnd?.onSlope === true };
  }

  /** Have the next cell be flat or a slope up or down: `by` steps through the choices, from the steepest down to the steepest up. */
  stepChoice(by: number): void {
    this.setChoice(Math.min(CHOICES.length - 1, Math.max(0, this.wayChoice + by)));
  }

  setChoice(choice: number): void {
    this.wayChoice = choice;
    this.refresh();
  }

  /** Build the next cells of another type. */
  setWayType(type: WayTypeName): void {
    this.wayType = type;
    this.refresh();
  }

  /** Build the next cells of the next type round. */
  cycleWayType(): void {
    this.setWayType(TYPE_NAMES[(TYPE_NAMES.indexOf(this.wayType) + 1) % TYPE_NAMES.length]);
  }

  /** Turn the way a quarter, anticlockwise seen from above or back, where it goes on from a flat cell: a slope can't turn. */
  turnWay(back: boolean): void {
    const end = this.wayEnd;
    if (end === null || end.onSlope) return;
    this.wayEnd = { ...end, dir: (end.dir + (back ? 3 : 1)) % 4 };
    this.refresh();
  }

  /** Lay the next cell of the way, and go on from it. */
  buildWay(): void {
    const next = this.nextStep();
    if (next === null) return;
    this.wayEnd = next.end;
    this.commit(withWays(this.map, laid(this.map.ways, next.cell)));
  }

  /**
   * The way's cell under the pointer, and where the pointer meets it: a cell
   * drawn as a piece of its own, or one that lies on the land, drawn as the
   * land's own track. Null over anything else.
   */
  private wayUnder(ray: THREE.Raycaster): { cell: WayCell; point: THREE.Vector3 } | null {
    const piece = hitOf(this.layer, ray);
    const ground = hitOf(this.ground, ray);
    const own = piece === null ? undefined : this.wayCells.get(piece.placement);
    if (piece !== null && own !== undefined && (ground === null || piece.distance <= ground.distance)) return { cell: own, point: ray.ray.at(piece.distance, new THREE.Vector3()) };
    if (ground === null) return null;
    const { x, z } = ground.placement;
    const cell = this.map.ways.find((c) => c.x === x && c.z === z && onLand(c, this.map.ground));
    return cell === undefined ? null : { cell, point: ray.ray.at(ground.distance, new THREE.Vector3()) };
  }

  /** Go on from a way's cell: a flat one from its side nearest the pointer, a slope from its head or its foot, whichever is nearer. */
  private continueFrom({ cell, point }: { cell: WayCell; point: THREE.Vector3 }): void {
    const [dx, dz] = [point.x - (cell.x + 0.5), point.z - (cell.z + 0.5)];
    if (cell.slope === undefined) {
      const dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : dz > 0 ? 0 : 2;
      this.wayEnd = { x: cell.x, z: cell.z, y: cell.y, dir, onSlope: false };
    } else {
      const up = cell.up ?? 0;
      const [ux, uz] = DIRS[up];
      const toHead = dx * ux + dz * uz > 0;
      this.wayEnd = { x: cell.x, z: cell.z, y: toHead ? cell.y + riseOf(cell) : cell.y, dir: toHead ? up : (up + 2) % 4, onSlope: true };
    }
    this.refresh();
  }

  /** Take away the way's cell under the pointer. */
  private removeWay(): void {
    if (this.pointer === null) return;
    this.hoverRay.setFromCamera(this.pointer, this.camera);
    const under = this.wayUnder(this.hoverRay);
    if (under === null) return;
    if (this.wayEnd !== null && this.wayEnd.x === under.cell.x && this.wayEnd.z === under.cell.z) this.wayEnd = null;
    this.commit(withWays(this.map, this.map.ways.filter((c) => c !== under.cell)));
  }

  /**
   * A press building ways: on the cell the way goes on into, build it once the
   * button comes up as a click; on a way's cell, go on from it; on the land,
   * start a way there, at the land's height, heading away from the camera, and
   * lay level track at that height across every cell a drag crosses.
   */
  private wayDown(event: PointerEvent): void {
    const next = this.nextStep();
    const cell = cellOnGround(this.ray, this.drawnGround);
    // The next cell is pointed at where it is drawn: at its foot's height or its head's, or on the land under it.
    const onNext = (c: readonly [number, number] | null): boolean => next !== null && c !== null && c[0] === next.cell.x && c[1] === next.cell.z;
    if (next !== null && (onNext(cell) || onNext(cellOn(this.ray, next.cell.y / 2)) || onNext(cellOn(this.ray, next.end.y / 2)))) {
      this.press = { x: event.clientX, y: event.clientY };
      return;
    }
    const under = this.wayUnder(this.ray);
    if (under !== null) {
      this.continueFrom(under);
      return;
    }
    if (cell === null || this.ground.tileAt(cell[0], cell[1]) === undefined) return;
    const y = heightAt(this.map.ground, cell[0], cell[1]);
    const look = this.camera.getWorldDirection(new THREE.Vector3());
    const dir = Math.abs(look.x) > Math.abs(look.z) ? (look.x > 0 ? 1 : 3) : look.z > 0 ? 0 : 2;
    const end: WayEnd = { x: cell[0], z: cell[1], y, dir, onSlope: false };
    this.wayDrag = { last: cell, ways: laid(this.map.ways, { x: cell[0], z: cell[1], y, type: "track" }), end };
    this.drawWays(this.wayDrag.ways);
  }

  /** A drag laying flat cells goes on to the cell under the pointer, by every cell between, each heading the way it went. */
  private wayDragTo(to: Cell): void {
    const drag = this.wayDrag;
    if (drag === null || (to[0] === drag.last[0] && to[1] === drag.last[1])) return;
    let [px, pz] = drag.last;
    for (const [x, z] of between(drag.last, to)) {
      const dir = DIRS.findIndex(([dx, dz]) => dx === x - px && dz === z - pz);
      drag.ways = laid(drag.ways, { x, z, y: drag.end.y, type: "track" });
      drag.end = { x, z, y: drag.end.y, dir: dir < 0 ? drag.end.dir : dir, onSlope: false };
      [px, pz] = [x, z];
    }
    drag.last = to;
    this.drawWays(drag.ways);
  }

  /** Draw ways being laid, before they are one change. */
  private drawWays(ways: readonly WayCell[]): void {
    const drawn = drawnWays(ways, this.map.ground);
    const pieces = [...piecesOf(this.map), ...drawn.pieces];
    Promise.all([this.layer.show(pieces), this.ground.show(drawn.ground, pieces)]).then(
      () => {
        this.hoverStale = true;
      },
      (error: unknown) => this.listeners.failed(String(error)),
    );
  }

  /** Cross out the cell a way leads into where no piece fits, or nothing. */
  private markNoFit(cell: readonly [number, number] | null): void {
    this.noFit.visible = cell !== null;
    if (cell === null) return;
    const [x, z] = cell;
    const y = heightAt(this.map.ground, x, z) / 2 + MARK_LIFT;
    const [a, b, c, d] = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([dx, dz]) => new THREE.Vector3(x + dx, y, z + dz));
    this.noFit.geometry.dispose();
    this.noFit.geometry = new THREE.BufferGeometry().setFromPoints([a, b, b, c, c, d, d, a, a, c, b, d]);
  }

  /** Show a see-through copy of a piece where it would stand, or none. Each piece's ghost loads once. */
  private showGhost(at: Placement | null): void {
    if (at === null) {
      this.ghostWanted = null;
      this.ghost?.removeFromParent();
      this.ghost = null;
      return;
    }
    const name = ghostName(at);
    this.ghostWanted = name;
    let loading = this.ghosts.get(name);
    if (loading === undefined) {
      loading = this.layer.pieceOf(at.piece, at.texture).then(seeThrough);
      this.ghosts.set(name, loading);
    }
    loading.then(
      (ghost) => {
        if (this.ghostWanted !== name || !this.active) return;
        if (this.ghost !== ghost) {
          this.ghost?.removeFromParent();
          this.ghost = ghost;
          this.group.add(ghost);
        }
        ghost.matrix.copy(placementMatrix(at));
      },
      (error: unknown) => this.listeners.failed(String(error)),
    );
  }
}

/**
 * The first cell of the ground a ray meets, on its top or its side, each at
 * its height (an empty cell at the grid's): the cells under the ray walked
 * from the camera out until one stands up to it. Off the grid, the grid's
 * level. Null when it looks up.
 */
function cellOnGround(ray: THREE.Raycaster, ground: GroundLayer): [number, number] | null {
  const { origin: o, direction: d } = ray.ray;
  if (d.y >= 0) return null;
  const end = -o.y / d.y;
  let [x, z] = [Math.floor(o.x), Math.floor(o.z)];
  const [sx, sz] = [Math.sign(d.x), Math.sign(d.z)];
  // How far along the ray the next line across x, and across z, is crossed.
  let tx = sx === 0 ? Infinity : (x + (sx > 0 ? 1 : 0) - o.x) / d.x;
  let tz = sz === 0 ? Infinity : (z + (sz > 0 ? 1 : 0) - o.z) / d.z;
  for (;;) {
    const out = Math.min(tx, tz, end);
    if (o.y + d.y * out <= heightAt(ground, x, z) / 2 || out === end) return [x, z];
    if (tx < tz) {
      x += sx;
      tx += sx / d.x;
    } else {
      z += sz;
      tz += sz / d.z;
    }
  }
}

/** The cell a ray meets at a height, or null when it looks away from that height. */
function cellOn(ray: THREE.Raycaster, height: number): [number, number] | null {
  const point = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -height), new THREE.Vector3());
  return point === null ? null : [Math.floor(point.x), Math.floor(point.z)];
}

/**
 * The cells from one to the next, the first left out, each a side's step from
 * the one before: a pointer moving fast skips cells, and a stroke painted
 * corner to corner would leave a way broken.
 */
function between(from: Cell, to: Cell): Cell[] {
  const [ax, az] = from;
  const [bx, bz] = to;
  const steps = Math.max(Math.abs(bx - ax), Math.abs(bz - az));
  const cells: Cell[] = [];
  let [x, z] = from;
  for (let i = 1; i <= steps; i++) {
    const nx = Math.round(ax + ((bx - ax) * i) / steps);
    const nz = Math.round(az + ((bz - az) * i) / steps);
    if (nx !== x && nz !== z) cells.push([nx, z]);
    cells.push([nx, nz]);
    [x, z] = [nx, nz];
  }
  return cells;
}

/** The nearest placement a layer draws that a ray meets, and how far along the ray. */
function hitOf(
  layer: { pick(ray: THREE.Raycaster): Placement | null; solidOf(p: Placement): THREE.Object3D },
  ray: THREE.Raycaster,
): { placement: Placement; distance: number } | null {
  const placement = layer.pick(ray);
  if (placement === null) return null;
  const hit = ray.intersectObject(layer.solidOf(placement), true)[0] as THREE.Intersection | undefined;
  return hit === undefined ? null : { placement, distance: hit.distance };
}

const cellOfKey = (cell: string): Cell => {
  const [x, z] = cell.split(",").map(Number);
  return [x, z];
};

/** A piece's origin in the world: its cell's middle, at its height. */
/**
 * A placement turned by quarters about its cell's middle, not its own origin,
 * so a piece set off the middle (a ladder against its cell's side, a wall
 * drawn in to its footprint's edge) swings round with its offset to the side
 * it now faces, as a piece of the kit centred in its cell turns.
 */
function turnedInCell(p: Placement, by: number): Placement {
  const quarters = ((by % 4) + 4) % 4;
  const [cx, cz] = [Math.round(p.x), Math.round(p.z)];
  let [dx, dz] = [p.x - cx, p.z - cz];
  // A piece centred on its cells' edge or corner (a fountain two cells across) turns where it stands.
  if (Math.abs(Math.abs(dx) - 0.5) < 1e-6 || Math.abs(Math.abs(dz) - 0.5) < 1e-6) return { ...p, turn: ((p.turn ?? 0) + quarters) % 4 };
  // A quarter anticlockwise seen from above, as a turn rotates a piece: +x goes to −z.
  for (let i = 0; i < quarters; i++) [dx, dz] = [dz, -dx];
  const exact = (v: number): number => Math.round(v * 1000) / 1000;
  return { ...p, x: exact(cx + dx), z: exact(cz + dz), turn: ((p.turn ?? 0) + quarters) % 4 };
}

function origin(p: Placement): THREE.Vector3 {
  return new THREE.Vector3(p.x + 0.5, p.y ?? 0, p.z + 0.5);
}

/** Whether two placements stand the same. */
function same(a: Placement, b: Placement): boolean {
  return a.x === b.x && a.z === b.z && (a.y ?? 0) === (b.y ?? 0) && (a.turn ?? 0) === (b.turn ?? 0);
}

/** A line drawn over everything, in a token's colour, so what it marks is never hidden by the pieces round it. */
function overlayLine(token: string): THREE.LineBasicMaterial {
  return new THREE.LineBasicMaterial({ color: themeColor(token), depthTest: false, transparent: true });
}

/** A ghost's name: its piece, in its texture. */
const ghostName = (p: Placement): string => `${p.piece} ${p.texture ?? ""}`;

/** A piece drawn see-through, in its own copies of its materials so the map's stay as they are. */
function seeThrough(piece: THREE.Object3D): THREE.Object3D {
  piece.matrixAutoUpdate = false;
  piece.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    if (Array.isArray(child.material)) throw new Error("adventure: a kit piece has a mesh of several materials");
    const material = child.material.clone();
    Object.assign(material, { transparent: true, opacity: GHOST_OPACITY, depthWrite: false });
    child.material = material;
  });
  return piece;
}
