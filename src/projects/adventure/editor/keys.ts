/**
 * The map editor's keys, by their place on the keyboard as the game's own are,
 * with the label each key's glyph shows. Ctrl and Shift change some: Ctrl with
 * Z undoes and with Y redoes, and Shift raises and lowers by a finer step. Q
 * and E turn a piece either way, beside WASD, which slide the camera. G
 * switches between placing pieces and painting the ground, and B to building
 * ways. 1 to 4 pick the kind the brush paints, 5 the land tool, which raises
 * or lowers a square of the ground as the pointer drags up or down ([ and ]
 * its size), 7 a brush that gives cells a face (again, the next face), and V
 * gives a cell the next tile the kit makes for its shape. Building ways, V is
 * the next type, R and F a steeper slope up or down, and Q and E turn the
 * way. I, as in an image editor's eyedropper, picks up whatever is under the
 * pointer to make more of it.
 */
export const EDIT_KEYS = {
  toggle: { code: "KeyM", label: "M" },
  turn: { code: "KeyQ", label: "Q" },
  turnBack: { code: "KeyE", label: "E" },
  handles: { code: "KeyT", label: "T" },
  mirror: { code: "KeyX", label: "X" },
  raise: { code: "KeyR", label: "R" },
  lower: { code: "KeyF", label: "F" },
  remove: { code: "Delete", label: "Del" },
  undo: { code: "KeyZ", label: "Z" },
  redo: { code: "KeyY", label: "Y" },
  drop: { code: "Escape", label: "Esc" },
  ground: { code: "KeyG", label: "G" },
  ways: { code: "KeyB", label: "B" },
  grass: { code: "Digit1", label: "1" },
  dirt: { code: "Digit2", label: "2" },
  water: { code: "Digit3", label: "3" },
  empty: { code: "Digit4", label: "4" },
  land: { code: "Digit5", label: "5" },
  smaller: { code: "BracketLeft", label: "[" },
  larger: { code: "BracketRight", label: "]" },
  face: { code: "Digit7", label: "7" },
  variant: { code: "KeyV", label: "V" },
  eyedropper: { code: "KeyI", label: "I" },
} as const satisfies Record<string, { code: string; label: string }>;

export type EditAction = keyof typeof EDIT_KEYS;

/** How far a raise or lower moves a piece: a quarter storey, or with Shift a twentieth, for a piece that hangs between. */
export const RAISE_STEP = 0.25;
export const FINE_RAISE_STEP = 0.05;

/** The action a key press asks for, if any: undo and redo only with Ctrl (or ⌘), every other key only without it. */
export function editActionOf(event: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey">): EditAction | null {
  const command = event.ctrlKey || event.metaKey;
  if (event.code === "Backspace") return command ? null : "remove";
  const found = (Object.keys(EDIT_KEYS) as EditAction[]).find((action) => EDIT_KEYS[action].code === event.code);
  if (found === undefined) return null;
  return command === (found === "undo" || found === "redo") ? found : null;
}
