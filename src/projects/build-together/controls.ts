import type { Binding } from "@/shared/components/prompts";
import { isDrag } from "@/shared/lib/input";

/**
 * The game's controls, pure: what each key, mouse button and pad button does in each mode, for the input to act
 * on and the prompts to show. Play mode follows block games (WASD, the mouse to look, its buttons to place and
 * remove, the middle button to take a brick's shape and colour), and its pad the same meanings on its triggers.
 * Its third-person view only walks and looks, its wheel and triggers zooming the camera.
 * Design mode follows editors: the left button uses the tool, the right dragged orbits the camera and the middle
 * dragged slides it, a click of either acting as Play's; its pad's triggers zoom, so the bumpers place and remove.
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
  | "turn"
  | "mode"
  | "picker"
  | "menu"
  | "next-shape"
  | "previous-shape"
  | "next-color"
  | "previous-color"
  | "debug"
  /** Play mode's view: first person or the immersive third person. */
  | "view"
  /** A stroke of the brush begins: it carries on while the button is held. */
  | "paint"
  /** Design mode's brush is taken up, or put down for the place tool. */
  | "brush"
  /** Play mode's hand is emptied, holding no brick, so no ghost follows the look. */
  | "open-hand"
  | "smaller-brush"
  | "larger-brush";

/** What Design mode's left click does: a builder on a trackpad picks it, without a right or middle button. */
export type Tool = "place" | "remove" | "eyedropper" | "paint";

/** Each action's control on the keyboard and the pad, for its prompt. */
export const BINDINGS = {
  place: { pad: "RT", key: null, fills: false },
  remove: { pad: "LT", key: null, fills: false },
  eyedropper: { pad: "X", key: "F", fills: false },
  turn: { pad: "B", key: "Q", fills: false },
  mode: { pad: "View", key: "Tab", fills: false },
  picker: { pad: "Y", key: "E", fills: false },
  menu: { pad: "Menu", key: "Esc", fills: false },
  jump: { pad: "A", key: "Space", fills: false },
  shape: { pad: "DpadUpDown", key: null, fills: false },
  color: { pad: "DpadLeftRight", key: null, fills: false },
  run: { pad: "L3", key: "Shift", fills: false },
  zoomIn: { pad: "RT", key: "+", fills: false },
  zoomOut: { pad: "LT", key: "−", fills: false },
  brush: { pad: "R3", key: "B", fills: false },
  paint: { pad: "RT", key: null, fills: false },
  smallerBrush: { pad: null, key: "[", fills: false },
  largerBrush: { pad: null, key: "]", fills: false },
  brushSize: { pad: "DpadUpDown", key: null, fills: false },
  view: { pad: "R3", key: "V", fills: false },
  openHand: { pad: null, key: "X", fills: false },
} as const satisfies Record<string, Binding>;

/** The mouse button each of the hand's actions is on, for its prompt. */
export const MOUSE = { place: "left", remove: "right", paint: "left" } as const;

/** Design mode's pad, whose triggers zoom: its bumpers place (or paint) and remove. */
const DESIGN_HAND = {
  place: { pad: "RB", key: null, fills: false },
  remove: { pad: "LB", key: null, fills: false },
  paint: { pad: "RB", key: null, fills: false },
} as const satisfies Record<string, Binding>;

/** The binding of one of the hand's actions in a mode, for its prompt. */
export function handBinding(action: keyof typeof DESIGN_HAND, mode: Mode): Binding {
  return mode === "design" ? DESIGN_HAND[action] : BINDINGS[action];
}

/** The keys that act, the same in both modes. The number keys pick a hotbar slot, read apart. */
const KEY_ACTIONS: Partial<Record<string, Action>> = {
  KeyQ: "turn",
  Tab: "mode",
  Escape: "menu",
  KeyF: "eyedropper",
  KeyE: "picker",
  KeyB: "brush",
  KeyV: "view",
  KeyX: "open-hand",
  BracketLeft: "smaller-brush",
  BracketRight: "larger-brush",
  // By its place on the keyboard, so it is the key left of 1 with or without Shift, whatever the layout.
  Backquote: "debug",
};

export function keyAction(code: string): Action | null {
  return KEY_ACTIONS[code] ?? null;
}

/** The hotbar slot a number key picks, 0 for 1 and so on, or null. */
export function slotKey(code: string, slots: number): number | null {
  const match = /^Digit([1-9])$/.exec(code);
  if (match === null) return null;
  const slot = Number(match[1]) - 1;
  return slot < slots ? slot : null;
}

const PAD_ACTIONS: Partial<Record<string, Action>> = {
  RT: "place",
  LT: "remove",
  X: "eyedropper",
  B: "turn",
  View: "mode",
  Y: "picker",
  Menu: "menu",
  DpadUp: "previous-shape",
  DpadDown: "next-shape",
  DpadLeft: "previous-color",
  DpadRight: "next-color",
  RS: "view",
};

/**
 * What a pad button does as it goes down. In Play mode the right stick's click switches the view. In Design mode
 * the triggers zoom, read as they are held, so RB places and LB removes; the right stick's click takes up the
 * brush and puts it down; while it is in hand RB paints, and the d-pad's up and down size it, the shape held
 * meaning nothing to it.
 */
export function padAction(button: string, mode: Mode, tool: Tool): Action | null {
  if (mode === "design") {
    if (button === "RT" || button === "LT") return null;
    if (button === "RS") return "brush";
    if (button === "LB") return "remove";
    if (button === "RB") return tool === "paint" ? "paint" : "place";
    if (tool === "paint") {
      if (button === "DpadUp") return "larger-brush";
      if (button === "DpadDown") return "smaller-brush";
    }
  }
  return PAD_ACTIONS[button] ?? null;
}

/** What the wheel does in Play mode's first person: steps the shape held. In Design mode and the third-person view it zooms, read as it turns. */
export function wheelAction(deltaY: number, mode: Mode, view: View): Action | null {
  if (deltaY === 0 || mode === "design" || view === "third-person") return null;
  return deltaY > 0 ? "next-shape" : "previous-shape";
}

/** What still acts in the third-person view, which only walks and looks: switching the view or the mode, the menu, and the debug view. Nothing builds or changes the hand. */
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
