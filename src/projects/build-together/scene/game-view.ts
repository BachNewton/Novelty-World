import * as THREE from "three/webgpu";
import type { InputKind } from "@/shared/lib/input";
import { forceWebGL } from "@/shared/lib/three/backend";
import { DESIGN_REACH, PLAY_REACH, fits, ghostAt, groundHit, nearer, nextTurn, type Aimed } from "../building/building";
import { CHASE_DISTANCE, chaseEye, chaseFollow, chaseLine, chaseRoom, chaseZoomed } from "../body/chase";
import { COLOR_MOVES, actsIn, type Action, type Mode, type View } from "../input/controls";
import { PLATE, STUD, cellAt, type Vec3 } from "../building/grid";
import { brushSquare, stampsBetween, type GroundCell, type Square } from "../building/paint";
import { useDebug } from "../kept/debug";
import { useGraphics } from "../kept/graphics";
import { heldBrick, useHand } from "../kept/hand";
import { createInput, type Input } from "../input/input";
import { forgetPlace, keepPlace, readPlace } from "../kept/kept";
import { bodyFacing, headTurn, levelMove, lookDirection, steer, walkFacing, type Look } from "../body/look";
import { designStart, orbitAt, orbitEye, panned, slid, turned, zoomed, type Orbit } from "../body/orbit";
import { BODY_HEIGHT, BODY_WIDTH, EYE_HEIGHT, RUN_SPEED, WALK_SPEED, fillsOf, freeBody, stepBody, stepped, type Body, type FillOf } from "../body/physics";
import type { CarriedPiece, GhostBrick as Ghost, Point3 } from "../protocol";
import type { WorldSession } from "../world/session";
import { settled } from "../body/step-settle";
import { cutOffWithout, type Shown } from "../building/studs";
import { isStill, landing, landsAt, layoutOf, liftPiece, shifted, type Layout, type Lift } from "../building/piece";
import type { Brick, Cell } from "../building/types";
import { fixedMoment, momentAt, type Moment } from "./time-of-day";
import { FIELD_OF_VIEW, REFOCUS, viewFocus } from "../world/view";
import { hasStyle, isMoveChange, isPaintChange, isRestyleChange } from "../world/world";
import { MATERIALS } from "../building/material";
import { Baseplate, groundMethod } from "./baseplate";
import { BuildField } from "./build-field";
import { BrushOutline } from "./brush-outline";
import { ChunkOutlines } from "./chunk-outlines";
import { GroundPaint } from "./ground-paint";
import { BrickLayer, regionOf } from "./brick-layer";
import { loadBrickKit, type BrickKit } from "./brick-kit";
import { CharacterLibrary, Figure, gait, type Loop } from "./figure";
import { GhostBrick } from "./ghost";
import { BrickFlash, BrickGlow } from "./glow";
import { PieceGhost, PieceGlow } from "./piece-meshes";
import { RemotePlayers, type RemoteView } from "./players";
import { Stage, type Backend, type Drawn } from "./stage";
import { SEE_THROUGH_LAYER } from "./cascades";
import { LampLight } from "./lamp-light";
import { LightBaker } from "../light/light-baker";
import { lightOfWorld, lightRequest } from "../light/light-feed";
import type { ChunkKey } from "../world/chunks";

/**
 * A world as one player sees and builds it. The frame loop reads the input, moves the player (on foot among the
 * bricks in Play mode, a camera orbiting a target in Design mode), aims at what is under the crosshair or the pointer, shows
 * the held brick there as a ghost, draws everyone else from their presence, keeps the world loaded round the
 * player, and tells the others where this player is and what they are about to do. On foot, the player's own figure
 * goes with them for the sun alone: first person never draws it, but it casts their shadow. Play mode's
 * third-person view draws it, from a camera following it, and only walks and looks: nothing is aimed at or built.
 */

/** How fast + and − and the triggers zoom Design mode's camera: its distance changes by this power of e a second, as fast near as far. */
const ZOOM_SPEED = 1.5;
/** How far a pixel of the wheel zooms it, as a power of e: a notch of 100 pixels about a sixth. */
const WHEEL_ZOOM = 0.0015;
/** The longest step simulated in one frame: a slow frame or a tab coming back doesn't throw the player. */
const MAX_DT = 0.05;
/** How far players start from the world's middle, in studs, so two arriving at once don't stand inside each other. */
const SPAWN_SPREAD = 3;
/** A player starts looking a little down, at the ground in reach in front of them. */
const START_LOOK: Look = { yaw: 0, pitch: -0.4 };
/** How often where the player is gets kept while they play, against a crash: every other keeping is on an event. */
const KEEP_EVERY_MS = 5000;

/** What the page tells tools: what is drawn, and where everyone is. Read-only but for `pose`, which tools use to aim. */
export interface GameProbe {
  frames(): number;
  backend(): Backend;
  /** What the last frame drew, as the renderer counts it, shadows included: draw calls and triangles, and the shadow passes' share. */
  drawn(): Drawn & { shadows: Drawn };
  /** The moment the last frame was lit for, where its shadow-casting light shone from and how strongly, and how many times that light has turned. */
  light(): { moment: Moment; from: "sun" | "moon"; direction: { x: number; y: number; z: number }; strength: number; turns: number };
  /** Bricks drawn. */
  bricks(): number;
  /** The world's first chunks have loaded and the player is in it. */
  ready(): boolean;
  mode(): Mode;
  /** Play mode's view: first person or third. */
  view(): View;
  /** Where the camera is, in grid units. */
  camera(): Point3;
  /** The player's feet (Play) or camera (Design), in grid units. */
  position(): Point3;
  look(): Look;
  /** What Design mode's camera orbits, in grid units, or null in Play mode. */
  target(): Point3 | null;
  ghost(): Ghost | null;
  /** The brick aimed at, as shown, or null when the aim is on the ground or nothing. */
  aimed(): Brick | null;
  remotes(): RemoteView[];
  /** Puts the player's feet (Play) or camera (Design) at a world point, looking along `look` (Design's orbiting what that view meets). For tools. */
  pose(at: Vec3, look: Look): void;
  /** The square Design mode's brush would paint, while it is in hand over the ground. */
  brush(): Square | null;
  /** The colour shown on a stud cell of the ground, as a palette index. */
  groundColor(cell: GroundCell): number;
  /** The ids of the bricks flashing red because a removal would have left them holding on to nothing. */
  flashing(): string[];
  /** Where the world was last held round, in studs, how far out, and the chunks held. */
  loading(): { focus: { x: number; z: number } | null; viewDistance: number; chunks: string[] };
  /** The piece Design's lift tool carries: the brick grabbed, the piece's bricks, and where it would land (null where it can't). */
  carry(): { grabbed: string; piece: string[]; at: Omit<CarriedPiece, "grabbed"> | null } | null;
  /** Where a point in grid units is on the page, in CSS pixels from the view's top left, or null behind the camera. For tools to point at. */
  project(point: Point3): { x: number; y: number } | null;
  /**
   * The glowing bricks' light: whether it is worked out, the chunks holding lamp light and the regions' textures
   * held, and the work counted since the visit began (the worker's replies and cells taken back and spread from,
   * textures made and bytes sent to the GPU).
   */
  lamps(): { on: boolean; chunks: number; textures: number; replies: number; work: { removed: number; spread: number }; uploads: number; bytes: number; groundBytes: number };
}

export interface GameViewEvents {
  onFailure(message: string): void;
  onMode(mode: Mode): void;
  onView(view: View): void;
  onKind(kind: InputKind): void;
  /** The pointer lock was taken or let go, in the mode the player is in as it happened. */
  onLockChange(locked: boolean, mode: Mode): void;
  /** A press for the overlay: the picker, the menu or the debug menu. */
  onMenu(action: "picker" | "menu" | "debug"): void;
  /** What is aimed at and what the hand can do there, when any of it changes. */
  onAim(aim: Aim): void;
  /** The colour held was stepped along the palette, by the d-pad or the arrow keys. */
  onColorStep(): void;
  /** Alt, which puts the colour on WASD, is held or let go. */
  onColorHold(held: boolean): void;
}

export interface GameViewOptions {
  session: WorldSession;
  /** The world's id, which where the player was in it is kept by. */
  world: string;
  character: string;
  events: GameViewEvents;
}

export interface GameView {
  readonly probe: GameProbe;
  readonly input: Input;
  /** Acts as a press would: the overlay's buttons and the touch controls come in here. */
  act(action: Action): void;
  dispose(): void;
}

/**
 * What is aimed at: a brick, or the ground; whether the held brick can go there; whether Design's brush is over the
 * ground; whether the brick aimed at would take a new style from the hand; whether the lift tool would lift the brick
 * aimed at; and the piece it carries, if any, and whether it would land there.
 */
export interface Aim {
  brick: boolean;
  ghost: boolean;
  ground: boolean;
  brush: boolean;
  restyle: boolean;
  lift: boolean;
  carry: "none" | "lands" | "nowhere";
}

const NO_AIM: Aim = { brick: false, ghost: false, ground: false, brush: false, restyle: false, lift: false, carry: "none" };

/** A piece Design's lift tool carries: lifted from where it still stands, turned and landing where its ghost shows. */
interface Carrying {
  grabbed: Brick;
  piece: Brick[];
  ids: Set<string>;
  layout: Layout;
  /** Whether it may land at each offset tried, while the world stays as it is. */
  allowed: Map<string, boolean>;
  /** Where it would land; null where it can't. */
  at: Omit<CarriedPiece, "grabbed"> | null;
}

function toGrid(point: Vec3): Point3 {
  return { x: point.x / STUD, y: point.y / PLATE, z: point.z / STUD };
}

/** The stud cell of the ground a point on it lies in. */
function groundCell(point: Vec3): GroundCell {
  const { x, z } = cellAt(point);
  return { x, z };
}

/** What the bricks round a body fill, as the physics asks of each cell, read from the world once a frame. */
function solidAround(session: WorldSession, body: Body): FillOf {
  const reach = 2;
  const x = Math.floor((body.x - reach) / STUD);
  const z = Math.floor((body.z - reach) / STUD);
  const y = Math.floor((body.y - reach) / PLATE);
  const box = { x, y, z, sx: Math.ceil((2 * reach) / STUD) + 1, sz: Math.ceil((2 * reach) / STUD) + 1, sy: Math.ceil((BODY_HEIGHT + 2 * reach) / PLATE) + 1 };
  return fillsOf(session.world.inBox(box));
}

export async function createGameView(
  container: HTMLElement,
  options: GameViewOptions,
): Promise<GameView> {
  const { events } = options;
  // The address can hold the time still, for looking at the light (`?time=`, `?moon=`); otherwise it is the wall clock's.
  const held = fixedMoment(window.location.search);
  const stage = new Stage(container, events.onFailure, await forceWebGL(), () => held ?? momentAt(Date.now()));
  const characters = new CharacterLibrary();
  const lamps = new LampLight();
  let kit: BrickKit | null = null;
  try {
    kit = await loadBrickKit(lamps.bricks);
    const ownCharacter = await characters.load(options.character);
    return await build(container, stage, kit, lamps, characters, ownCharacter, options);
  } catch (error) {
    stage.dispose();
    kit?.dispose();
    lamps.dispose();
    throw error;
  }
}

async function build(
  container: HTMLElement,
  stage: Stage,
  kit: BrickKit,
  lamps: LampLight,
  characters: CharacterLibrary,
  ownCharacter: Awaited<ReturnType<CharacterLibrary["load"]>>,
  options: GameViewOptions,
): Promise<GameView> {
  const { session, world, events } = options;
  const layer = new BrickLayer(kit, (region) => lamps.regionChanged(region));
  const ghost = new GhostBrick(kit);
  const glow = new BrickGlow(kit);
  const flash = new BrickFlash(kit);
  const pieceGhost = new PieceGhost(kit);
  const pieceGlow = new PieceGlow(kit);
  const groundPaint = new GroundPaint();
  for (const key of session.world.heldChunks()) groundPaint.setChunk(key, session.world.groundOf(key));
  const method = groundMethod(window.location.search);
  // With the fog ground, how far the land is from anything built: every brick and every stroke of paint.
  const built = method === "fog" ? new BuildField() : null;
  if (built !== null) {
    for (const key of session.world.heldChunks()) built.paint(key, session.world.groundOf(key));
    for (const brick of session.world.bricks()) built.set(brick);
  }
  const baseplate = new Baseplate(kit, groundPaint, stage.lightDirection, lamps, method, built);
  stage.onLightTurn(() => baseplate.bake(stage.renderer));
  stage.onTints((tinted) => baseplate.tint(tinted));
  const brushOutline = new BrushOutline();
  const chunkOutlines = new ChunkOutlines();
  const players = new RemotePlayers(kit, characters);
  const self = new Figure(ownCharacter, "");
  self.unnamed();
  self.seen(false);
  stage.scene.add(self.object);
  // First person wants a wider view than the orbiting views' 45°.
  stage.camera.fov = FIELD_OF_VIEW;
  stage.camera.updateProjectionMatrix();
  stage.scene.add(
    baseplate.object,
    layer.object,
    ghost.mesh,
    glow.mesh,
    flash.object,
    pieceGhost.object,
    pieceGlow.object,
    brushOutline.object,
    chunkOutlines.object,
    players.object,
  );

  // What grabbing a brick lifts, and a piece laid out turned, worked out once while the bricks stay as they are: for
  // the lift tool's pointer, the piece carried, and the pieces the others carry.
  const lifts = new Map<string, Lift>();
  const layouts = new Map<string, Layout>();
  function liftOf(grabbed: Brick): Lift {
    let lift = lifts.get(grabbed.id);
    if (lift === undefined) {
      lift = liftPiece(grabbed, shown);
      lifts.set(grabbed.id, lift);
    }
    return lift;
  }
  function layoutFor(carry: Pick<CarriedPiece, "grabbed" | "turn">): Layout | null {
    const key = `${carry.grabbed},${carry.turn}`;
    let layout = layouts.get(key);
    if (layout === undefined) {
      const grabbed = session.world.brick(carry.grabbed);
      const lift = grabbed === undefined ? null : liftOf(grabbed);
      if (grabbed === undefined || lift === null || !("piece" in lift)) return null;
      layout = layoutOf(lift.piece, grabbed, carry.turn);
      layouts.set(key, layout);
    }
    return layout;
  }

  // The glowing bricks' light, worked out by the light worker while its setting is on: off, there is no worker.
  const lightSent = new Set<ChunkKey>();
  let baker: LightBaker | null = null;
  const lightOn = (on: boolean) => {
    if (on === (baker !== null)) return;
    if (on) {
      baker = new LightBaker((reply) => lamps.receive(reply));
      baker.send(lightOfWorld(session.world, lightSent));
    } else {
      baker?.dispose();
      baker = null;
      lightSent.clear();
      lamps.clear();
    }
  };

  for (const brick of session.world.bricks()) layer.set(brick);
  lightOn(useGraphics.getState().glowLight);
  const unsubscribeBricks = session.onBricks((diff) => {
    for (const key of diff.painted) groundPaint.setChunk(key, session.world.groundOf(key));
    if (built !== null) {
      for (const key of [...diff.painted, ...diff.dropped]) built.paint(key, session.world.groundOf(key));
      for (const brick of diff.removed) built.remove(brick.id);
      for (const brick of diff.added) built.set(brick);
    }
    // A brick both removed and added changed where it stands: it is redrawn there, never gone for a moment.
    const redrawn = new Set(diff.added.map((brick) => brick.id));
    for (const brick of diff.removed) if (!redrawn.has(brick.id)) layer.remove(brick.id);
    for (const brick of diff.added) layer.set(brick);
    const request = baker === null ? null : lightRequest(session.world, diff, lightSent);
    if (request !== null) baker?.send(request);
    if (diff.added.length === 0 && diff.removed.length === 0) return;
    lifts.clear();
    layouts.clear();
    if (carrying !== null) recarry(carrying);
  });
  const unsubscribeActions = session.onAction(({ by, change }) => {
    if (!isPaintChange(change)) players.acted(by, isRestyleChange(change) || isMoveChange(change) || change.placed !== null);
  });

  // ---- The player --------------------------------------------------------------

  let mode: Mode = "play";
  let view: View = "first-person";
  // A player comes back where they were in this world; the bricks they are in, if any were built there since, lift them out once loaded.
  const place = readPlace(localStorage, world);
  const angle = Math.random() * Math.PI * 2;
  let body: Body =
    place.at === null
      ? { x: (0.5 + Math.round(Math.cos(angle) * SPAWN_SPREAD)) * STUD, y: 0, z: (0.5 + Math.round(Math.sin(angle) * SPAWN_SPREAD)) * STUD, vy: 0, onGround: true }
      : { ...place.at, vy: 0, onGround: false };
  let look: Look = place.look ?? START_LOOK;
  let facing = look.yaw;
  /** Design mode's camera, orbiting its target; set as Design mode begins. */
  let orbit: Orbit = designStart(body, look, null);
  /** Whether Play mode's hand was open when Design mode began, so it opens again on the way back. */
  let handOpenInPlay = false;
  /** The third-person camera: how far from the head it wants to be, and how far out along its line it stands. */
  let chaseDistance = CHASE_DISTANCE.start;
  let chaseOut = chaseDistance;
  /** How far the camera and the player's own figure trail below the body's height after a step up, easing to nothing. */
  let stepLag = 0;
  /** How the player's own figure moves: the gait their presence tells the others. */
  let pace: Loop = "idle";
  const eye = new THREE.Vector3();
  let aimed: Aimed | null = null;
  let placing: Ghost | null = null;
  /** The ghost shown, to this player and the others: none while Design mode's eraser or brush is in hand. */
  let shownGhost: Ghost | null = null;
  let aimState: Aim = NO_AIM;
  /** The piece Design's lift tool carries, while it does. */
  let carrying: Carrying | null = null;
  /** The square Design mode's brush is over, and where on the ground its ray lands; null while it is out of hand or over nothing. */
  let brushAt: { square: Square; point: Vec3 } | null = null;
  /** The middle of the stroke's last square, while its button is held. */
  let strokeFrom: GroundCell | null = null;
  /** Where the world was last held round, in studs, and how far out. */
  let focusedAt: { x: number; z: number } | null = null;
  let heldOut = 0;

  const shown: Shown = { bricksIn: (box) => session.world.inBox(box), loaded: (box) => session.world.loaded(box) };
  const raycaster = new THREE.Raycaster();
  // See-through bricks are built on and taken as any brick is.
  raycaster.layers.enable(SEE_THROUGH_LAYER);
  const pointerAt = new THREE.Vector2();
  const lookingAt = new THREE.Vector3();
  const chaseFrom = new THREE.Vector3();
  const chaseAlong = new THREE.Vector3();

  /** Play mode's view: the third person draws the player's own figure and builds nothing. */
  function setView(next: View): void {
    if (next === view) return;
    view = next;
    self.seen(next === "third-person");
    // The camera comes out from the head, rather than jumping from where it last stood.
    chaseOut = 0;
    input.setView(next);
    events.onView(next);
  }

  function setMode(next: Mode): void {
    if (next === mode) return;
    // Design mode is seen one way; Play mode comes back to first person.
    setView("first-person");
    // Design mode's tools leave nothing to an open hand: it takes up the brick it last held, and opens again back in Play.
    const hand = useHand.getState();
    if (next === "design") {
      handOpenInPlay = hand.open;
      if (hand.open) hand.selectSlot(hand.slot);
    } else if (handOpenInPlay) {
      hand.openHand();
    }
    stepLag = 0;
    if (next === "design") {
      // The camera starts well back, orbiting what they aimed at or where they stand.
      orbit = designStart(body, look, aimed?.point ?? null);
      look = orbit.look;
      eye.copy(orbitEye(orbit));
    } else {
      // The figure lands where the Design camera was looking, or beneath the camera when it looked at nothing.
      const at = aimed;
      if (at === null) {
        body = { x: eye.x, y: Math.max(0, eye.y - EYE_HEIGHT), z: eye.z, vy: 0, onGround: false };
      } else {
        const out = BODY_WIDTH / 2 + 0.05;
        body = { x: at.point.x + at.normal.x * out, y: at.point.y, z: at.point.z + at.normal.z * out, vy: 0, onGround: false };
      }
      facing = look.yaw;
    }
    // Set before the input lets the pointer go, so the lock's loss is heard as Design mode's.
    mode = next;
    // A designer is a free camera, with no body to cast a shadow.
    self.object.visible = next === "play";
    input.setMode(next);
    events.onMode(next);
  }

  /** Keeps where the player is in this world, for their next visit; a deleted world's goes with it. */
  function keep(): void {
    if (session.snapshot().gone !== null) forgetPlace(localStorage, world);
    else keepPlace(localStorage, world, { mode, view, at: { x: body.x, y: body.y, z: body.z }, look, orbit });
  }

  /**
   * What the player aims at and where the held brick would go: along the view in Play mode (and from a pad),
   * through the pointer in Design mode.
   */
  function aim(pointer: { x: number; y: number } | null, loaded: boolean): void {
    const reach = mode === "play" ? PLAY_REACH : DESIGN_REACH;
    // Design mode's eraser, brush and lift tool show what they would act on, and no ghost.
    const tool = mode === "design" ? useHand.getState().tool : "place";
    // A piece being carried is in the world but in hand: the pointer passes through it.
    if (carrying !== null && tool !== "lift") endCarry();
    // The third-person view builds nothing, so it aims at nothing.
    aimed = loaded && view === "first-person" ? pointedAt(pointer, reach, carrying?.ids ?? null) : null;
    const ray = raycaster.ray;
    const held = heldBrick();
    placing = aimed === null || held === null || tool === "lift" ? null : ghostAt(aimed, held, mode === "play" ? body : null, shown, placing);
    const lifting = tool === "lift" && aimLift();
    if (tool !== "lift") {
      pieceGhost.hide();
      pieceGlow.hide();
    }
    // The brush paints the ground, under any brick in the way.
    const floor = tool === "paint" && loaded ? groundHit(ray.origin, ray.direction, reach) : null;
    brushAt = floor === null ? null : { square: brushSquare(groundCell(floor.point), useHand.getState().brush), point: floor.point };
    if (brushAt === null) brushOutline.hide();
    else brushOutline.show(brushAt.square);
    shownGhost = tool === "place" ? placing : null;
    if (shownGhost === null) ghost.hide();
    else ghost.show(shownGhost);
    const target = tool !== "remove" || aimed === null || aimed.brick === null ? undefined : session.world.brick(aimed.brick);
    if (target === undefined) glow.hide();
    else glow.show(target);
    const nextAim: Aim = {
      brick: aimed !== null && aimed.brick !== null,
      ghost: placing !== null,
      ground: aimed !== null && aimed.brick === null,
      brush: brushAt !== null,
      restyle: restyleTarget() !== null,
      lift: lifting,
      carry: carrying === null ? "none" : carrying.at === null ? "nowhere" : "lands",
    };
    if ((Object.keys(nextAim) as (keyof Aim)[]).some((key) => nextAim[key] !== aimState[key])) {
      aimState = nextAim;
      events.onAim(nextAim);
    }
  }

  /** The brick aimed at, when the hand holds a brick whose colour or material it lacks: what a restyle would change. */
  function restyleTarget(): Brick | null {
    if (aimed === null || aimed.brick === null) return null;
    const { open, color, material } = useHand.getState();
    const brick = session.world.brick(aimed.brick);
    return open || brick === undefined || hasStyle(brick, { color, material }) ? null : brick;
  }

  /**
   * The lift tool's pointer: carrying, where the piece would land, its ghost there and its bricks lit where they
   * stand; else the piece the brick aimed at would lift, lit. Returns whether a click would lift it.
   */
  function aimLift(): boolean {
    if (carrying !== null) {
      const held = carrying;
      held.at = aimed === null ? null : landing(aimed, held.layout, shown, (offset) => allowed(held, offset), held.at);
      if (held.at === null) pieceGhost.hide();
      else pieceGhost.show(held.layout.bricks, held.at.offset);
      pieceGlow.show(held.piece);
      return false;
    }
    pieceGhost.hide();
    const target = aimed?.brick == null ? undefined : session.world.brick(aimed.brick);
    const lift = target === undefined ? null : liftOf(target);
    if (lift === null || !("piece" in lift)) {
      pieceGlow.hide();
      return false;
    }
    pieceGlow.show(lift.piece);
    return true;
  }

  /** Whether the carried piece may land moved by `offset` as it is turned, remembered while the world stays as it is. */
  function allowed(held: Carrying, offset: Cell): boolean {
    const key = `${offset.x},${offset.y},${offset.z}`;
    let fits = held.allowed.get(key);
    if (fits === undefined) {
      fits = landsAt(shifted(held.layout.bricks, offset), held.ids, shown);
      held.allowed.set(key, fits);
    }
    return fits;
  }

  /** Takes up the piece grabbing `grabbed` lifts, turned as it stands; a refused lift flashes what it names instead. */
  function lift(grabbed: Brick): void {
    const lifted = liftOf(grabbed);
    if (!("piece" in lifted)) {
      flash.show(lifted.flash);
      return;
    }
    carrying = { grabbed, piece: lifted.piece, ids: new Set(lifted.piece.map((brick) => brick.id)), layout: layoutOf(lifted.piece, grabbed, 0), allowed: new Map(), at: null };
  }

  /** The world changed under a carried piece: it is worked out again from the brick grabbed, and set down nowhere if that brick went or it can no longer be lifted. */
  function recarry(held: Carrying): void {
    held.allowed.clear();
    const grabbed = session.world.brick(held.grabbed.id);
    const lifted = grabbed === undefined ? null : liftOf(grabbed);
    if (grabbed === undefined || lifted === null || !("piece" in lifted)) {
      endCarry();
      return;
    }
    if (grabbed === held.grabbed && lifted.piece.length === held.piece.length && lifted.piece.every((brick) => held.ids.has(brick.id) && session.world.brick(brick.id) === brick)) return;
    held.grabbed = grabbed;
    held.piece = lifted.piece;
    held.ids = new Set(lifted.piece.map((brick) => brick.id));
    held.layout = layoutOf(lifted.piece, grabbed, held.layout.turn);
  }

  /** The piece carried is let go where it stands, nothing moved. */
  function endCarry(): void {
    carrying = null;
    pieceGhost.hide();
    pieceGlow.hide();
  }

  /** Sets the carried piece down where its ghost is, as one change, when the world still lets it land there. */
  function drop(held: Carrying): void {
    const at = held.at;
    if (at === null) return;
    const moved = shifted(held.layout.bricks, at.offset);
    if (!isStill(at) && !landsAt(moved, held.ids, shown)) return;
    endCarry();
    if (!isStill(at)) session.move(moved);
  }

  /** What the camera's ray through `pointer` (the middle of the view when null) meets first within `reach`: a brick or the ground. It passes through the bricks `passes` names. */
  function pointedAt(pointer: { x: number; y: number } | null, reach: number, passes: ReadonlySet<string> | null = null): Aimed | null {
    raycaster.setFromCamera(pointer === null ? pointerAt.set(0, 0) : pointerAt.set(pointer.x, pointer.y), stage.camera);
    raycaster.far = reach;
    const ray = raycaster.ray;
    const hit = layer.pick(raycaster, passes);
    return nearer(hit === null ? null : { brick: hit.id, point: hit.point, normal: hit.normal, distance: hit.distance }, groundHit(ray.origin, ray.direction, reach));
  }

  /** Paints from the end of the stroke so far to the square the brush is over now, or starts a stroke there. */
  function paintTo(): void {
    if (brushAt === null) {
      // Off the ground the stroke stops; back on it, a new one starts where it lands.
      strokeFrom = null;
      return;
    }
    const { color, brush } = useHand.getState();
    const at = groundCell(brushAt.point);
    const stamps = strokeFrom === null ? [at] : stampsBetween(strokeFrom, at, brush);
    strokeFrom = at;
    if (stamps.length > 0) session.paint(color, brush, stamps);
  }

  function act(action: Action): void {
    if (!actsIn(action, view)) return;
    const hand = useHand.getState();
    // A click acts where the pointer is as it lands, not where it was when the last frame was drawn.
    if (
      mode === "design" &&
      (action === "place" || action === "remove" || action === "eyedropper" || action === "restyle" || action === "paint" || action === "lift")
    ) {
      aim(input.pointer(), session.snapshot().loaded);
    }
    // While a piece is carried, the eraser's button and the menu's key set it down nowhere.
    if (carrying !== null && (action === "remove" || action === "menu")) {
      endCarry();
      return;
    }
    switch (action) {
      case "place":
        // The world may have changed since the ghost was shown: a brick placed into it would remove what it overlaps.
        if (placing === null || !fits(placing, mode === "play" ? body : null, shown)) return;
        session.place(placing);
        if (mode === "play") self.once("interact-right");
        return;
      case "remove": {
        if (aimed === null || aimed.brick === null) return;
        const brick = session.world.brick(aimed.brick);
        if (brick === undefined) return;
        // A brick that would cut others off from the ground stays, and they flash: they have to go first.
        const cut = cutOffWithout(brick, shown);
        if (cut.length > 0) {
          flash.show(cut);
          return;
        }
        session.remove(brick.id);
        if (mode === "play") self.once("pick-up");
        return;
      }
      case "eyedropper": {
        if (aimed === null) return;
        // On the ground it takes the cell's colour.
        if (aimed.brick === null) {
          hand.setColor(session.world.groundColor(groundCell(aimed.point)));
          return;
        }
        const brick = session.world.brick(aimed.brick);
        if (brick === undefined) return;
        hand.holdShape(brick.shape);
        hand.setColor(brick.color);
        hand.setMaterial(brick.material);
        return;
      }
      case "restyle": {
        const brick = restyleTarget();
        if (brick === null) return;
        session.restyle(brick.id, { color: hand.color, material: hand.material });
        if (mode === "play") self.once("interact-right");
        return;
      }
      case "paint":
        if (mode !== "design" || hand.tool !== "paint") return;
        strokeFrom = null;
        paintTo();
        return;
      case "brush":
        if (mode === "design") hand.toggleBrush();
        return;
      case "lift-tool":
        if (mode === "design") hand.toggleLift();
        return;
      case "next-tool":
        if (mode === "design") hand.stepTool();
        return;
      case "lift": {
        if (mode !== "design" || hand.tool !== "lift") return;
        if (carrying !== null) {
          drop(carrying);
          return;
        }
        const grabbed = aimed?.brick == null ? undefined : session.world.brick(aimed.brick);
        if (grabbed !== undefined) lift(grabbed);
        return;
      }
      case "smaller-brush":
      case "larger-brush":
        if (mode === "design") hand.stepBrush(action === "larger-brush" ? 1 : -1);
        return;
      case "turn":
        // A carried piece turns about its own middle: the landing centres it again where the pointer is.
        if (carrying !== null) {
          carrying.layout = layoutOf(carrying.piece, carrying.grabbed, nextTurn(carrying.layout.turn));
          carrying.allowed.clear();
        } else {
          hand.turnHeld();
        }
        return;
      case "material":
        hand.stepMaterial();
        return;
      case "next-shape":
      case "previous-shape":
        hand.stepSlot(action === "next-shape" ? 1 : -1, mode === "play");
        return;
      case "next-color":
      case "previous-color":
      case "next-color-row":
      case "previous-color-row":
        hand.moveColor(COLOR_MOVES[action]);
        events.onColorStep();
        return;
      case "mode":
        setMode(mode === "play" ? "design" : "play");
        keep();
        return;
      case "open-hand":
        if (mode === "play") hand.openHand();
        return;
      case "view":
        if (mode !== "play") return;
        setView(view === "first-person" ? "third-person" : "first-person");
        keep();
        return;
      case "picker":
      case "menu":
      case "debug":
        events.onMenu(action);
        return;
    }
  }

  const input = createInput(container, {
    onAction: act,
    onSlot: (slot) => {
      if (actsIn("slot", view)) useHand.getState().selectSlot(slot);
    },
    onKind: events.onKind,
    onLockChange: (locked) => events.onLockChange(locked, mode),
    onColorHold: events.onColorHold,
    tool: () => useHand.getState().tool,
  });

  // Back in the mode and view they left, Design's camera where it was.
  if (place.mode === "design") {
    setMode("design");
    if (place.orbit !== null) {
      orbit = place.orbit;
      look = orbit.look;
      eye.copy(orbitEye(orbit));
    }
  } else if (place.view === "third-person") {
    setView("third-person");
  }

  // ---- Each frame ------------------------------------------------------------------

  let last = performance.now();
  stage.onFrame(() => {
    const now = performance.now();
    const dt = Math.min(MAX_DT, (now - last) / 1000);
    last = now;
    const frame = input.read(dt);
    const loaded = session.snapshot().loaded;

    if (mode === "play") {
      look = steer(look, frame.look.turn, frame.look.tilt);
      const from = { x: body.x, z: body.z };
      const move = levelMove(look.yaw, frame.move);
      // The body waits for the world under it before it moves.
      if (loaded) {
        const solid = solidAround(session, body);
        body = freeBody(body, solid);
        const speed = frame.run ? RUN_SPEED : WALK_SPEED;
        const before = body;
        body = stepBody(body, { vx: move.x * speed, vz: move.z * speed, jump: frame.jump }, dt, solid);
        stepLag = settled(stepLag, stepped(before, body), dt);
      } else {
        stepLag = 0;
      }
      // Where the eyes are drawn from: the body's, but for a step the camera hasn't caught up with yet.
      const eyeHeight = body.y + EYE_HEIGHT + stepLag;
      const walking = Math.hypot(frame.move.x, frame.move.y) > 0.1;
      if (view === "first-person") {
        facing = bodyFacing(facing, look, walking);
        eye.set(body.x, eyeHeight, body.z);
      } else {
        // The camera looks at the figure, which faces the way it walks.
        facing = walkFacing(facing, walking ? move : null, dt);
        if (frame.wheel !== 0) chaseDistance = chaseZoomed(chaseDistance, Math.exp(frame.wheel * WHEEL_ZOOM));
        chaseDistance = chaseZoomed(chaseDistance, Math.exp(-frame.zoom * ZOOM_SPEED * dt));
        const head = { x: body.x, y: eyeHeight, z: body.z };
        const line = chaseLine(look, chaseDistance);
        raycaster.set(chaseFrom.set(head.x, head.y, head.z), chaseAlong.set(line.direction.x, line.direction.y, line.direction.z));
        raycaster.far = line.length;
        chaseOut = chaseFollow(chaseOut, chaseRoom(head, line.direction, line.length, layer.pick(raycaster)?.distance ?? null), dt);
        const at = chaseEye(head, line.direction, chaseOut);
        eye.set(at.x, at.y, at.z);
      }
      // The own figure moves as others see it: the clip by the pace it really went, the head turned to the look.
      const level = dt > 0 ? Math.hypot(body.x - from.x, body.z - from.z) / dt : 0;
      pace = gait(level, body.onGround ? 0 : body.vy);
      self.loop(pace);
      self.object.position.set(body.x, body.y + stepLag, body.z);
      // The model faces +z; a facing of 0 looks toward −z.
      self.object.rotation.y = facing + Math.PI;
      self.update(dt, headTurn(facing, look));
    } else {
      // The wheel zooms toward what is under the pointer, found through the camera the pointer was last seen through.
      if (frame.wheel !== 0) orbit = zoomed(orbit, Math.exp(frame.wheel * WHEEL_ZOOM), pointedAt(frame.pointer, DESIGN_REACH)?.point ?? null);
      orbit = zoomed(orbit, Math.exp(-frame.zoom * ZOOM_SPEED * dt), null);
      orbit = turned(orbit, frame.look.turn, frame.look.tilt);
      orbit = slid(orbit, frame.move, frame.run, dt);
      orbit = panned(orbit, frame.pan, THREE.MathUtils.degToRad(stage.camera.fov));
      look = orbit.look;
      eye.copy(orbitEye(orbit));
      facing = look.yaw;
    }

    const camera = stage.camera;
    const direction = lookDirection(look);
    camera.position.copy(eye);
    camera.lookAt(lookingAt.set(eye.x + direction.x, eye.y + direction.y, eye.z + direction.z));
    camera.updateMatrixWorld();

    aim(frame.pointer, loaded);
    if (!frame.stroke) strokeFrom = null;
    else if (strokeFrom !== null && useHand.getState().tool === "paint") paintTo();

    flash.update(dt);

    const standing = mode === "play" ? { x: body.x, y: body.y, z: body.z } : { x: eye.x, y: eye.y, z: eye.z };
    // The world is held, and the shadow sharpest, round one point; a new view distance holds it afresh at once.
    const focus = viewFocus(mode, standing, orbit.target);
    stage.focus.set(focus.x, focus.y, focus.z);
    const studs = { x: focus.x / STUD, z: focus.z / STUD };
    const { viewDistance } = useGraphics.getState();
    if (focusedAt === null || viewDistance !== heldOut || Math.hypot(studs.x - focusedAt.x, studs.z - focusedAt.z) > REFOCUS) {
      focusedAt = studs;
      heldOut = viewDistance;
      session.setFocus(studs, viewDistance);
      baseplate.hold(studs);
    }
    built?.update(studs, dt);
    baseplate.surround(focus, stage.lighting.lighting.horizon);
    baseplate.follow(camera);
    if (chunkOutlines.shown) {
      chunkOutlines.update({ held: session.world.heldChunks(), loading: new Set(session.world.loadingChunks()), focus: focusedAt, viewDistance: heldOut });
    }
    layer.sortSeeThrough(camera.position);
    stage.colouredShadows = useGraphics.getState().colouredShadows;
    stage.seeThrough = layer.seeThroughBounds();
    players.update(session.remotes, dt, layoutFor);
    groundPaint.upload();
    lightOn(useGraphics.getState().glowLight);
    lamps.upload({ drawn: (region) => layer.hasRegion(region), region: (region, lit) => layer.light(region, lit), ground: (lit) => baseplate.light(lit) });

    session.setPresence(
      {
        mode,
        character: options.character,
        position: toGrid(standing),
        facing,
        gait: mode === "play" ? pace : "idle",
        grounded: mode === "play" && body.onGround,
        look,
        aim: mode !== "design" ? null : brushAt !== null ? toGrid(brushAt.point) : aimed !== null ? toGrid(aimed.point) : null,
        ghost: shownGhost,
        carry: carrying?.at == null ? null : { grabbed: carrying.grabbed.id, ...carrying.at },
      },
      now,
    );
  });

  // ---- Before the first frame ---------------------------------------------------------

  // Every kind of thing a frame can hold is in the scene while the pipelines are built: a brick of each material, a
  // figure, another player's ghost and their aim line. The stand-ins go once they are built.
  const standIn: Brick = { id: "stand-in", shape: "brick-1x1", turn: 0, x: 0, y: 0, z: -4, color: 0, material: MATERIALS.solid };
  const seeThroughStandIn: Brick = { ...standIn, id: "see-through-stand-in", x: -2, material: MATERIALS.seeThrough };
  const glowingStandIn: Brick = { ...standIn, id: "glowing-stand-in", x: -4, material: MATERIALS.glowing };
  layer.set(standIn);
  layer.set(seeThroughStandIn);
  layer.set(glowingStandIn);
  ghost.show(standIn);
  glow.show(standIn);
  flash.show([standIn]);
  const standInPiece = [{ ...standIn, x: 4 }, { ...seeThroughStandIn, x: 6 }, { ...glowingStandIn, x: 8 }];
  pieceGhost.show(standInPiece);
  pieceGlow.show(standInPiece);
  brushOutline.show({ x: 0, z: -4, size: 1 });
  const figure = new Figure(ownCharacter, "");
  figure.object.position.set(0, 0, -6);
  stage.scene.add(figure.object);
  const otherGhost = new GhostBrick(kit);
  otherGhost.show({ ...seeThroughStandIn, x: 2 });
  stage.scene.add(otherGhost.mesh);
  const glowingGhost = new GhostBrick(kit);
  glowingGhost.show({ ...glowingStandIn, x: 4 });
  stage.scene.add(glowingGhost.mesh);
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1, -6), new THREE.Vector3(0, 0, -4)]), new THREE.LineBasicMaterial());
  stage.scene.add(line);
  eye.set(0, EYE_HEIGHT, 0);
  stage.camera.position.copy(eye);
  stage.camera.lookAt(0, 0.5, -5);
  stage.camera.updateMatrixWorld();
  baseplate.surround({ x: 0, z: 0 }, stage.lighting.lighting.horizon);
  baseplate.follow(stage.camera);
  baseplate.standIn();
  await stage.renderer.init();
  baseplate.bake(stage.renderer);
  // The lamp-lit materials are built too, as lamp light may reach the ground or any region's bricks at any moment.
  const standInRegions = [...new Set([standIn, seeThroughStandIn].map(regionOf))];
  for (const region of standInRegions) {
    lamps.standIn(region);
    layer.light(region, true);
  }
  // So are the ground's tinted and untinted ones, since a shadow box may take up or let go of a tint map at any
  // moment; it starts untinted, as the stage does.
  for (const lamplit of [true, false]) {
    baseplate.light(lamplit);
    for (const tinted of [true, false]) {
      baseplate.tint(tinted);
      await stage.renderer.compileAsync(stage.scene, stage.camera);
    }
  }
  for (const region of standInRegions) layer.light(region, lamps.lights(region));
  lamps.standIn(null);
  await stage.start();
  layer.remove(standIn.id);
  layer.remove(seeThroughStandIn.id);
  layer.remove(glowingStandIn.id);
  ghost.hide();
  glow.hide();
  flash.hide();
  pieceGhost.hide();
  pieceGlow.hide();
  brushOutline.hide();
  figure.dispose();
  otherGhost.dispose();
  glowingGhost.dispose();
  line.removeFromParent();
  line.geometry.dispose();
  line.material.dispose();

  // The debug menu's overlays, drawn as they are switched; each is made when shown and freed when hidden.
  const showDebug = ({ shadowBoxes, sunDirection, groundBands, chunks }: ReturnType<typeof useDebug.getState>) => {
    stage.showShadowBoxes(shadowBoxes);
    stage.showSunDirection(sunDirection);
    baseplate.showHandOvers(groundBands);
    chunkOutlines.show(chunks);
  };
  showDebug(useDebug.getState());
  const unsubscribeDebug = useDebug.subscribe(showDebug);

  // Where the player is changes every frame, so it is kept as the visit ends or the page goes, and on a modest beat against a crash.
  const keepEvery = setInterval(keep, KEEP_EVERY_MS);
  const keepIfHidden = () => {
    if (document.visibilityState === "hidden") keep();
  };
  document.addEventListener("visibilitychange", keepIfHidden);
  window.addEventListener("pagehide", keep);

  const probe: GameProbe = {
    frames: () => stage.frames,
    backend: () => stage.backend,
    drawn: () => stage.drawn,
    light: () => {
      const { moment, lighting, turns } = stage.lighting;
      return { moment, from: lighting.key.from, direction: lighting.key.direction, strength: lighting.key.strength, turns };
    },
    bricks: () => layer.size,
    ready: () => session.snapshot().loaded && stage.frames > 0,
    mode: () => mode,
    view: () => view,
    camera: () => toGrid(eye),
    position: () => toGrid(mode === "play" ? body : eye),
    look: () => look,
    target: () => (mode === "design" ? toGrid(orbit.target) : null),
    ghost: () => placing,
    aimed: () => (aimed === null || aimed.brick === null ? null : (session.world.brick(aimed.brick) ?? null)),
    remotes: () => players.views(session.remotes),
    pose(at, next) {
      look = next;
      facing = next.yaw;
      stepLag = 0;
      if (mode === "play") body = { x: at.x, y: at.y, z: at.z, vy: 0, onGround: false };
      else orbit = orbitAt(at, next, null);
    },
    brush: () => brushAt?.square ?? null,
    groundColor: (cell) => session.world.groundColor(cell),
    flashing: () => flash.flashing(),
    loading: () => ({ focus: focusedAt, viewDistance: heldOut, chunks: session.world.heldChunks() }),
    carry: () => (carrying === null ? null : { grabbed: carrying.grabbed.id, piece: [...carrying.ids], at: carrying.at }),
    project(point) {
      const at = new THREE.Vector3(point.x * STUD, point.y * PLATE, point.z * STUD).project(stage.camera);
      if (at.z > 1) return null;
      const rect = container.getBoundingClientRect();
      return { x: ((at.x + 1) / 2) * rect.width, y: ((1 - at.y) / 2) * rect.height };
    },
    lamps: () => ({ on: baker !== null, ...lamps.state }),
  };

  return {
    probe,
    input,
    act,
    dispose() {
      keep();
      clearInterval(keepEvery);
      document.removeEventListener("visibilitychange", keepIfHidden);
      window.removeEventListener("pagehide", keep);
      unsubscribeBricks();
      unsubscribeActions();
      unsubscribeDebug();
      baker?.dispose();
      lamps.dispose();
      input.dispose();
      players.dispose();
      self.dispose();
      ghost.dispose();
      glow.dispose();
      flash.dispose();
      pieceGhost.dispose();
      pieceGlow.dispose();
      brushOutline.dispose();
      chunkOutlines.dispose();
      baseplate.dispose();
      groundPaint.dispose();
      built?.dispose();
      stage.dispose();
      kit.dispose();
    },
  };
}
