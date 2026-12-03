import type { Binding } from "@/shared/components/prompts";
import { isDrag } from "@/shared/lib/input";

/**
 * The game's controls, pure: what each key, mouse button and pad button does in each mode, for the input to act
 * on and the prompts to show. The keyboard and mouse follow block games and editors (WASD, the mouse to look, its
 * buttons to place and remove, the middle button to take a brick's shape and colour); the pad follows the same
 * meanings on its triggers.
 */

export type Mode = "play" | "design";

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
  | "debug";

/** What Design mode's left click does: a builder on a trackpad picks it, without a right or middle button. */
export type Tool = "place" | "remove" | "eyedropper";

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
  rise: { pad: "RB", key: "Space", fills: false },
  sink: { pad: "LB", key: "C", fills: false },
} as const satisfies Record<string, Binding>;

/** The mouse button each of the hand's actions is on, for its prompt. */
export const MOUSE = { place: "left", remove: "right" } as const;

/** The keys that act, the same in both modes. The number keys pick a hotbar slot, read apart. */
const KEY_ACTIONS: Partial<Record<string, Action>> = {
  KeyQ: "turn",
  Tab: "mode",
  Escape: "menu",
  KeyF: "eyedropper",
  KeyE: "picker",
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
};

export function padAction(button: string): Action | null {
  return PAD_ACTIONS[button] ?? null;
}

/** A mouse button by the DOM's number. */
export type MouseButton = "left" | "middle" | "right";

export function mouseButton(button: number): MouseButton | null {
  return button === 0 ? "left" : button === 1 ? "middle" : button === 2 ? "right" : null;
}

/**
 * What a mouse button pressed over the world does as it goes down, or null when it waits for its release. In Play
 * mode, under pointer lock, the left places and the right removes. In Design mode the left uses the tool and the
 * right waits: held and dragged it looks round, so only a release that barely moved removes. The middle takes a
 * brick's shape and colour in both.
 */
export function mouseDown(mode: Mode, button: MouseButton, tool: Tool): Action | null {
  if (button === "middle") return "eyedropper";
  if (mode === "play") return button === "left" ? "place" : "remove";
  return button === "left" ? tool : null;
}

/** What Design mode's right button does as it comes up from `start` at `end` (screen pixels): a click removes, a drag looked round. */
export function rightRelease(start: { x: number; y: number }, end: { x: number; y: number }): Action | null {
  return isDrag(start, end) ? null : "remove";
}
