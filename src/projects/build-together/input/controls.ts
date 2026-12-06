import type { Binding } from "@/shared/components/prompts";
import { isDrag } from "@/shared/lib/input";
import type { ColorMove } from "../building/color-grid";

/**
 * The game's controls, pure: what each key, mouse button and pad button does in each mode, for the input to act
 * on and the prompts to show. Play mode follows block games (WASD, the mouse to look, its buttons to place and
 * remove, the middle button to take a brick's shape and colour). Its third-person view only walks and looks, its
 * wheel and triggers zooming the camera.
 * Design mode follows editors: the left button uses the tool, the right dragged orbits the camera and the middle
 * dragged slides it, a click of either acting as Play's; its pad's triggers zoom.
 * R gives the brick aimed at the colour and material in hand, in both modes: on a pad RT in Play, whose first person
 * has no zoom for it, and A in Design, which has no jump.
 * On a pad, in both modes, the bumpers place and remove, the d-pad's left and right step the hotbar and its up and
 * down the colour, a step at a time along the palette's grid in reading order. On the keyboard the arrows move round
 * that grid, a press a step: left and right along it in reading order, as the d-pad's up and down do, and up and down
 * a row. WASD with Alt held do the same as the arrows, so the left hand picks a colour without leaving them; while Alt
 * is held WASD don't move.
 */

export type Mode = "play" | "design";

/**
 * How Play mode is seen: first person, building where the player looks, or the immersive third-person view, a
 * camera following their own figure from behind, which only walks and looks round.
 */
export type View = "first-person" | "third-person";

/** What a press does, in either mode. */
export type Action =
  | "place"
  | "remove"
  | "eyedropper"
  /** The brick aimed at takes the colour and material in hand, where it stands. */
  | "restyle"
  | "turn"
  /** The material held steps to the next: solid, see-through, glowing. */
  | "material"
  | "mode"
  | "picker"
  | "menu"
  | "next-shape"
  | "previous-shape"
  | "next-color"
  | "previous-color"
  /** The colour a row down the palette's grid, in the same column. */
  | "next-color-row"
  | "previous-color-row"
  | "debug"
  /** Play mode's view: first person or the immersive third person. */
  | "view"
  /** A stroke of the brush begins: it carries on while the button is held. */
  | "paint"
  /** Design mode's brush is taken up, or put down for the place tool. */
  | "brush"
  /** Play mode's hand is emptied, holding no brick, so no ghost follows the look. */
  | "open-hand"
  /** Design mode's lift tool picks up the piece clicked, or sets down the piece it carries. */
  | "lift"
  /** Design mode's lift tool is taken up, or put down for the place tool. */
  | "lift-tool"
  /** Design mode's next tool of those a pad builds with: place, the brush, the lift tool, and round again. */
  | "next-tool"
  | "smaller-brush"
  | "larger-brush";

/** The move round the palette's grid each colour action makes. */
export const COLOR_MOVES = {
  "previous-color": "previous",
  "next-color": "next",
  "previous-color-row": "up",
  "next-color-row": "down",
} as const satisfies Partial<Record<Action, ColorMove>>;

/** What Design mode's left click does: a builder on a trackpad picks it, without a right or middle button. */
export type Tool = "place" | "remove" | "paint" | "lift";

/** Each action's control on the keyboard and the pad, for its prompt. */
export const BINDINGS = {
  place: { pad: "RB", key: null, fills: false },
  remove: { pad: "LB", key: null, fills: false },
  eyedropper: { pad: "X", key: "F", fills: false },
  restyle: { pad: "RT", key: "R", fills: false },
  restyleDesign: { pad: "A", key: "R", fills: false },
  turn: { pad: "B", key: "Q", fills: false },
  material: { pad: null, key: "T", fills: false },
  mode: { pad: "View", key: "Tab", fills: false },
  picker: { pad: "Y", key: "E", fills: false },
  menu: { pad: "Menu", key: "Esc", fills: false },
  jump: { pad: "A", key: "Space", fills: false },
  shape: { pad: "DpadLeftRight", key: null, fills: false },
  color: { pad: "DpadUpDown", key: "←↑↓→", fills: false },
  run: { pad: "L3", key: "Shift", fills: false },
  brush: { pad: null, key: "B", fills: false },
  paint: { pad: "RB", key: null, fills: false },
  smallerBrush: { pad: null, key: "[", fills: false },
  largerBrush: { pad: null, key: "]", fills: false },
  brushSize: { pad: "DpadLeftRight", key: null, fills: false },
  view: { pad: "R3", key: "V", fills: false },
  lift: { pad: "RB", key: null, fills: false },
  liftTool: { pad: null, key: "G", fills: false },
  nextTool: { pad: "R3", key: null, fills: false },
  /** Setting a carried piece back down nowhere: the eraser's button, or the menu's key. */
  cancelLift: { pad: "LB", key: "Esc", fills: false },
  openHand: { pad: null, key: "X", fills: false },
} as const satisfies Record<string, Binding>;

/** The mouse button each of the hand's actions is on, for its prompt. */
export const MOUSE = { place: "left", remove: "right", paint: "left", lift: "left", cancelLift: "right" } as const;

/** The keys that act, the same in both modes. The number keys pick a hotbar slot, read apart. */
const KEY_ACTIONS: Partial<Record<string, Action>> = {
  KeyQ: "turn",
  KeyT: "material",
  Tab: "mode",
  Escape: "menu",
  KeyF: "eyedropper",
  KeyR: "restyle",
  KeyE: "picker",
  KeyB: "brush",
  KeyG: "lift-tool",
  KeyV: "view",
  KeyX: "open-hand",
  BracketLeft: "smaller-brush",
  BracketRight: "larger-brush",
  ArrowLeft: "previous-color",
  ArrowRight: "next-color",
  ArrowUp: "previous-color-row",
  ArrowDown: "next-color-row",
  // By its place on the keyboard, so it is the key left of 1 with or without Shift, whatever the layout.
  Backquote: "debug",
};

/** WASD with Alt held: the arrows' colour moves. */
const ALT_KEY_ACTIONS: Partial<Record<string, Action>> = {
  KeyA: "previous-color",
  KeyD: "next-color",
  KeyW: "previous-color-row",
  KeyS: "next-color-row",
};

/** What a key does as it goes down, by its place on the keyboard, with Alt held or not. */
export function keyAction(code: string, alt: boolean): Action | null {
  return (alt ? ALT_KEY_ACTIONS[code] : undefined) ?? KEY_ACTIONS[code] ?? null;
}

/**
 * Where the held keys push, −1 to 1: x to the right, y ahead. While Alt is held WASD pick the colour and push
 * nowhere; a key still held when Alt is let go pushes again.
 */
export function keyMove(keys: ReadonlySet<string>): { x: number; y: number } {
  if (keys.has("AltLeft") || keys.has("AltRight")) return { x: 0, y: 0 };
  const held = (code: string) => (keys.has(code) ? 1 : 0);
  return { x: held("KeyD") - held("KeyA"), y: held("KeyW") - held("KeyS") };
}

/** The keys that pick the hotbar's slots, in order along the top row of the keyboard, by their place on it whatever the layout. */
const SLOT_KEYS = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal"];

/** Each slot's key as its label reads, in the same order. */
export const SLOT_LABELS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="] as const;

/** The hotbar slot a key picks, 0 for 1 and so on, or null. */
export function slotKey(code: string, slots: number): number | null {
  const slot = SLOT_KEYS.indexOf(code);
  return slot !== -1 && slot < slots ? slot : null;
}

const PAD_ACTIONS: Partial<Record<string, Action>> = {
  RB: "place",
  LB: "remove",
  X: "eyedropper",
  B: "turn",
  View: "mode",
  Y: "picker",
  Menu: "menu",
  DpadLeft: "previous-shape",
  DpadRight: "next-shape",
  DpadUp: "previous-color",
  DpadDown: "next-color",
  RS: "view",
};

/**
 * What a pad button does as it goes down. In Play mode the right stick's click switches the view, and RT restyles
 * (its third-person view zooms on it and builds nothing). In Design mode the triggers zoom and A restyles; the right
 * stick's click steps through the tools a pad builds with (place, the brush, the lift tool); while the brush is in
 * hand RB paints, and the d-pad's left and right size it, the shape held meaning nothing to it; while the lift tool
 * is, RB lifts and sets down.
 */
export function padAction(button: string, mode: Mode, tool: Tool): Action | null {
  if (mode === "play" && button === "RT") return "restyle";
  if (mode === "design") {
    if (button === "A") return "restyle";
    if (button === "RS") return "next-tool";
    if (tool === "lift" && button === "RB") return "lift";
    if (tool === "paint") {
      if (button === "RB") return "paint";
      if (button === "DpadRight") return "larger-brush";
      if (button === "DpadLeft") return "smaller-brush";
    }
  }
  return PAD_ACTIONS[button] ?? null;
}

/** What the wheel does in Play mode's first person: steps the shape held. In Design mode and the third-person view it zooms, read as it turns. */
export function wheelAction(deltaY: number, mode: Mode, view: View): Action | null {
  if (deltaY === 0 || mode === "design" || view === "third-person") return null;
  return deltaY > 0 ? "next-shape" : "previous-shape";
}

/** What still acts in the third-person view, which only walks and looks: switching the view or the mode, the menu, and the debug menu. Nothing builds or changes the hand. */
const THIRD_PERSON_ACTIONS: ReadonlySet<Action> = new Set<Action>(["view", "mode", "menu", "debug"]);

/** Whether a press acts in the view the player is in (a hotbar slot counts as changing the hand). */
export function actsIn(action: Action | "slot", view: View): boolean {
  return view === "first-person" || (action !== "slot" && THIRD_PERSON_ACTIONS.has(action));
}

/** A mouse button by the DOM's number. */
export type MouseButton = "left" | "middle" | "right";

export function mouseButton(button: number): MouseButton | null {
  return button === 0 ? "left" : button === 1 ? "middle" : button === 2 ? "right" : null;
}

/**
 * What a mouse button pressed over the world does as it goes down, or null when it waits for its release. In Play
 * mode, under pointer lock, the left places, the right removes and the middle takes a brick's shape and colour, or
 * the ground's colour. In Design mode the left uses the tool, and the right and the middle wait: held and dragged
 * they move the camera, so only a click that barely moved acts as Play's. The brush paints for as long as its
 * button is held.
 */
export function mouseDown(mode: Mode, button: MouseButton, tool: Tool): Action | null {
  if (mode === "play") return button === "left" ? "place" : button === "right" ? "remove" : "eyedropper";
  return button === "left" ? tool : null;
}

/** What Design mode's right or middle button does as it comes up from `start` at `end` (screen pixels): a click acts, a drag moved the camera. */
export function clickRelease(button: "right" | "middle", start: { x: number; y: number }, end: { x: number; y: number }): Action | null {
  if (isDrag(start, end)) return null;
  return button === "right" ? "remove" : "eyedropper";
}
