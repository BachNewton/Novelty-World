"use client";

import { isPadKey, readPad, subscribeGamepads, type PadSnapshot } from "@/shared/lib/gamepad";
import { lockPointer, type InputKind } from "@/shared/lib/input";
import { clickRelease, keyAction, keyMove, mouseButton, mouseDown, padAction, slotKey, wheelAction, type Action, type Mode, type Tool, type View } from "./controls";
import { SLOTS } from "../kept/hand";

/**
 * The game's controls from the keyboard and mouse, a controller and touch. Movement and looking are read once a
 * frame; presses arrive as actions.
 *
 * In Play mode the mouse plays under pointer lock: a click on the world locks it, and while locked it looks round
 * and its buttons place and remove. In Design mode the pointer stays free and points at where a click builds; the
 * right button held and dragged swings the camera round its target, the middle slides it, and the wheel zooms.
 * Play mode's third-person view looks round as first person does, and its wheel and the pad's triggers zoom its
 * camera. Touch drives Play mode through the on-screen controls, which feed `touch`.
 */

export interface InputFrame {
  /** Where the player pushes, −1 to 1: x to the right, y ahead. In Design mode it slides the camera's target. */
  move: { x: number; y: number };
  /** The look moved right and down this frame, in radians. In Design mode the camera swings round its target. */
  look: { turn: number; tilt: number };
  /** Design mode's camera slid by a drag this frame: right and down, in heights of the view. */
  pan: { x: number; y: number };
  /** Design mode's or the third-person view's camera zoomed in (positive) or out, −1 to 1, for as long as it is held. */
  zoom: number;
  /** The wheel turned this frame in Design mode or the third-person view, in pixels: down (positive) zooms out (in Design, toward what the pointer is over). */
  wheel: number;
  run: boolean;
  /** Jump is held: a player on the ground jumps. */
  jump: boolean;
  /** Where the pointer is, in normalised device coordinates, or null to aim at the middle of the view. */
  pointer: { x: number; y: number } | null;
  /** Design mode's painting button is held: the left mouse button or RT. A stroke goes on while it is. */
  stroke: boolean;
}

/** The on-screen controls' way in. */
export interface TouchFeed {
  /** The move stick, −1 to 1: x right, y ahead. */
  stick(x: number, y: number): void;
  /** A look drag, in CSS pixels. */
  drag(dx: number, dy: number): void;
  jump(held: boolean): void;
}

export interface Input {
  read(dt: number): InputFrame;
  readonly touch: TouchFeed;
  setMode(mode: Mode): void;
  /** Play mode's view, whose wheel and triggers zoom in the third person. */
  setView(view: View): void;
  /** Off while a menu or the picker is open over the world. */
  setEnabled(enabled: boolean): void;
  readonly locked: boolean;
  /** Where Design mode's pointer is now, in normalised device coordinates, or null to aim at the middle of the view. */
  pointer(): { x: number; y: number } | null;
  /** Lock the pointer to the world. Only a click or key press may; a lock asked for otherwise is refused. */
  lock(): void;
  unlock(): void;
  dispose(): void;
}

export interface InputEvents {
  onAction(action: Action): void;
  onSlot(slot: number): void;
  onKind(kind: InputKind): void;
  onLockChange(locked: boolean): void;
  /** Alt, which puts the colour on WASD, went down or was let go (or the keys were let go with the window's focus). */
  onColorHold(held: boolean): void;
  /** Design mode's left-click tool, read as the click lands. */
  tool(): Tool;
}

const LOOK_PER_PIXEL = 0.0025;
const TOUCH_LOOK_PER_PIXEL = 0.006;
const STICK_TURN_SPEED = 2.8;
const STICK_TILT_SPEED = 1.9;
/** A move stick pushed this far runs. */
const RUN_PUSH = 0.92;
/** A wheel's turn in lines or pages, as pixels. */
const WHEEL_LINE = 16;
const WHEEL_PAGE = 100;

function isAlt(code: string): boolean {
  return code === "AltLeft" || code === "AltRight";
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

export function createInput(surface: HTMLElement, events: InputEvents): Input {
  const keys = new Set<string>();
  const altHeld = () => keys.has("AltLeft") || keys.has("AltRight");
  let mode: Mode = "play";
  let view: View = "first-person";
  /** The camera zooms: Design mode's, or the third-person view's. */
  const zooming = () => mode === "design" || view === "third-person";
  let enabled = true;
  let look = { turn: 0, tilt: 0 };
  let pad: PadSnapshot | null = null;
  /** The pad's run, toggled by its left stick's click and let go when the stick comes back to rest. */
  let padRun = false;
  let pointer: { x: number; y: number } | null = null;
  /** Design mode's right and middle buttons: where each went down, while it is held. */
  let rightFrom: { x: number; y: number } | null = null;
  let middleFrom: { x: number; y: number } | null = null;
  let pan = { x: 0, y: 0 };
  let wheel = 0;
  /** Design mode's left button is held. */
  let leftHeld = false;
  const touch = { x: 0, y: 0, jump: false };
  const isLocked = () => document.pointerLockElement === surface;

  const lock = () => {
    if (isLocked()) return;
    // Refused outside a click or key press, and for a moment after Esc let go: play goes on until the next click.
    lockPointer(surface).catch(() => undefined);
  };

  const act = (action: Action) => {
    if (enabled) events.onAction(action);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!enabled || isTyping(e.target) || isPadKey(e)) return;
    events.onKind("keyboard-mouse");
    const slot = slotKey(e.code, SLOTS);
    if (slot !== null) {
      events.onSlot(slot);
      return;
    }
    const action = keyAction(e.code, e.altKey);
    if (action !== null) {
      e.preventDefault();
      if (!e.repeat) act(action);
      return;
    }
    // Alt alone, let go, moves the keyboard's focus to the browser's menu on Windows, away from the game.
    if (e.code === "Space" || isAlt(e.code)) e.preventDefault();
    const wasHeld = altHeld();
    keys.add(e.code);
    if (!wasHeld && altHeld()) events.onColorHold(true);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    const wasHeld = altHeld();
    keys.delete(e.code);
    if (enabled && isAlt(e.code) && !isTyping(e.target)) e.preventDefault();
    if (wasHeld && !altHeld()) events.onColorHold(false);
  };
  /** Lets go of the mouse's buttons and what they gathered: the mode changed, or with the keys, the window lost focus or an overlay opened. */
  const releaseMouse = () => {
    look = { turn: 0, tilt: 0 };
    pan = { x: 0, y: 0 };
    wheel = 0;
    rightFrom = null;
    middleFrom = null;
    leftHeld = false;
  };
  const release = () => {
    const wasHeld = altHeld();
    keys.clear();
    releaseMouse();
    if (wasHeld) events.onColorHold(false);
  };

  const ndc = (e: PointerEvent | MouseEvent) => {
    const rect = surface.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: -(((e.clientY - rect.top) / rect.height) * 2 - 1) };
  };

  const onPointerDown = (e: PointerEvent) => {
    if (!enabled) return;
    if (e.pointerType === "touch") {
      events.onKind("touch");
      return;
    }
    events.onKind("keyboard-mouse");
    const button = mouseButton(e.button);
    if (button === null) return;
    if (button === "middle") e.preventDefault();
    if (mode === "play" && !isLocked()) {
      lock();
      return;
    }
    if (mode === "design") {
      pointer = ndc(e);
      const at = { x: e.clientX, y: e.clientY };
      if (button === "right") rightFrom = at;
      else if (button === "middle") middleFrom = at;
      else leftHeld = true;
      surface.setPointerCapture(e.pointerId);
    }
    const action = mouseDown(mode, button, events.tool());
    if (action !== null) act(action);
  };
  const onPointerUp = (e: PointerEvent) => {
    const button = mouseButton(e.button);
    if (button === "left") leftHeld = false;
    if (mode !== "design" || (button !== "right" && button !== "middle")) return;
    const from = button === "right" ? rightFrom : middleFrom;
    if (button === "right") rightFrom = null;
    else middleFrom = null;
    if (from === null) return;
    const action = clickRelease(button, from, { x: e.clientX, y: e.clientY });
    if (action !== null) act(action);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!enabled || e.pointerType === "touch") return;
    if (mode === "design") pointer = ndc(e);
    if ((mode === "play" && isLocked()) || (mode === "design" && rightFrom !== null)) {
      look.turn += e.movementX * LOOK_PER_PIXEL;
      look.tilt += e.movementY * LOOK_PER_PIXEL;
    }
    if (mode === "design" && middleFrom !== null) {
      pan.x += e.movementX / surface.clientHeight;
      pan.y += e.movementY / surface.clientHeight;
    }
  };
  const onPointerLeave = () => {
    if (rightFrom === null && middleFrom === null) pointer = null;
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!enabled) return;
    if (zooming()) {
      if (mode === "design") pointer = ndc(e);
      wheel += e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? WHEEL_PAGE : 1);
      return;
    }
    const action = wheelAction(e.deltaY, mode, view);
    if (action !== null) act(action);
  };
  const onContextMenu = (e: Event) => e.preventDefault();
  const onPointerLockChange = () => {
    if (isLocked()) events.onKind("keyboard-mouse");
    events.onLockChange(isLocked());
  };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", release);
  surface.addEventListener("pointerdown", onPointerDown);
  surface.addEventListener("pointerup", onPointerUp);
  surface.addEventListener("pointermove", onPointerMove);
  surface.addEventListener("pointerleave", onPointerLeave);
  surface.addEventListener("wheel", onWheel, { passive: false });
  surface.addEventListener("contextmenu", onContextMenu);
  document.addEventListener("pointerlockchange", onPointerLockChange);
  const unsubscribePads = subscribeGamepads({
    onFrame(pads, changed) {
      pad = pads.find((p) => p.standard) ?? null;
      if (changed && enabled && pad !== null) events.onKind("pad");
    },
    onButton(edge) {
      if (!enabled || !edge.pressed || edge.name === null) return;
      events.onKind("pad");
      if (edge.name === "LS") padRun = !padRun;
      const action = padAction(edge.name, mode, events.tool());
      if (action !== null) act(action);
    },
  });

  const held = (...codes: string[]) => (codes.some((code) => keys.has(code)) ? 1 : 0);

  return {
    read(dt) {
      const frame: InputFrame = {
        move: { x: 0, y: 0 },
        look: { turn: 0, tilt: 0 },
        pan: { x: 0, y: 0 },
        zoom: 0,
        wheel: 0,
        run: false,
        jump: false,
        pointer: null,
        stroke: false,
      };
      if (!enabled) return frame;
      const design = mode === "design";
      const keyed = keyMove(keys);
      frame.move.x = keyed.x + touch.x;
      frame.move.y = keyed.y + touch.y;
      frame.run = held("ShiftLeft", "ShiftRight") === 1 || Math.hypot(touch.x, touch.y) > RUN_PUSH;
      frame.jump = held("Space") === 1 || touch.jump;
      frame.look = look;
      look = { turn: 0, tilt: 0 };
      if (design) frame.pan = pan;
      if (zooming()) frame.wheel = wheel;
      pan = { x: 0, y: 0 };
      wheel = 0;
      frame.stroke = design && leftHeld;
      const controls = pad === null ? null : readPad(pad).controls;
      if (controls !== null) {
        frame.move.x += controls.leftStick.x;
        frame.move.y -= controls.leftStick.y;
        if (Math.hypot(controls.leftStick.x, controls.leftStick.y) === 0) padRun = false;
        frame.run ||= padRun;
        frame.look.turn += controls.rightStick.x * STICK_TURN_SPEED * dt;
        frame.look.tilt += controls.rightStick.y * STICK_TILT_SPEED * dt;
        const { A, RB } = controls.buttons;
        frame.jump ||= A.pressed;
        if (zooming()) frame.zoom += controls.rightTrigger - controls.leftTrigger;
        if (design) {
          frame.stroke ||= RB.pressed;
          // A pad aims at the middle of the view, its camera's target, once it moves the camera.
          const moving = [controls.leftStick.x, controls.leftStick.y, controls.rightStick.x, controls.rightStick.y, controls.leftTrigger, controls.rightTrigger];
          if (moving.some((value) => value !== 0)) pointer = null;
        }
      }
      frame.pointer = design ? pointer : null;
      const length = Math.hypot(frame.move.x, frame.move.y);
      if (length > 1) {
        frame.move.x /= length;
        frame.move.y /= length;
      }
      frame.zoom = Math.max(-1, Math.min(1, frame.zoom));
      return frame;
    },
    touch: {
      stick(x, y) {
        touch.x = x;
        touch.y = y;
        if (x !== 0 || y !== 0) events.onKind("touch");
      },
      drag(dx, dy) {
        if (!enabled) return;
        events.onKind("touch");
        look.turn += dx * TOUCH_LOOK_PER_PIXEL;
        look.tilt += dy * TOUCH_LOOK_PER_PIXEL;
      },
      jump(next) {
        touch.jump = next;
      },
    },
    setMode(next) {
      mode = next;
      releaseMouse();
      pointer = null;
      if (next === "design" && isLocked()) document.exitPointerLock();
    },
    setView(next) {
      view = next;
      wheel = 0;
    },
    setEnabled(next) {
      enabled = next;
      if (!next) {
        release();
        touch.x = 0;
        touch.y = 0;
        touch.jump = false;
      }
    },
    get locked() {
      return isLocked();
    },
    pointer: () => (mode === "design" ? pointer : null),
    lock,
    unlock() {
      if (isLocked()) document.exitPointerLock();
    },
    dispose() {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
      surface.removeEventListener("pointerdown", onPointerDown);
      surface.removeEventListener("pointerup", onPointerUp);
      surface.removeEventListener("pointermove", onPointerMove);
      surface.removeEventListener("pointerleave", onPointerLeave);
      surface.removeEventListener("wheel", onWheel);
      surface.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("pointerlockchange", onPointerLockChange);
      if (isLocked()) document.exitPointerLock();
      unsubscribePads();
    },
  };
}
