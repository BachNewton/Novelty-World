"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { nextTurn, type Held } from "../building/building";
import { CHARACTERS } from "./characters";
import type { Tool } from "../input/controls";
import { keptHand, type KeptHand } from "./kept";
import { BRUSH_SIZES, type BrushSize } from "../building/paint";
import { moveColor, type ColorMove } from "../building/color-grid";
import { MATERIALS, nextMaterial, type Material } from "../building/material";
import { colorIndex } from "../building/palette";
import { SHAPES, type ShapeId } from "../building/shapes";

/**
 * What this player has chosen, kept in this browser: their character, and the brick in hand: the hotbar's shapes,
 * which slot is held (or none, Play mode's open hand), the colour, the material and the turn, and Design mode's tool and brush size. The brush paints in the colour
 * held.
 */

export const SHAPE_IDS = Object.keys(SHAPES) as ShapeId[];

const FIRST_SLOTS: ShapeId[] = [
  "brick-1x1",
  "brick-1x2",
  "brick-1x4",
  "brick-2x2",
  "brick-2x4",
  "plate-1x2",
  "plate-2x4",
  "brick-slope-2x2",
  "brick-corner",
  "plate-1x1",
  "plate-4x4",
  "brick-1x6",
];
export const SLOTS = FIRST_SLOTS.length;

interface HandState {
  character: string;
  slots: ShapeId[];
  slot: number;
  /** Play mode's open hand, left of the hotbar's first slot: no brick held, `slot` the one taken up again. */
  open: boolean;
  color: number;
  material: Material;
  turn: Held["turn"];
  tool: Tool;
  brush: BrushSize;
  setCharacter(character: string): void;
  selectSlot(slot: number): void;
  /** Empties the hand. */
  openHand(): void;
  /** Steps the held slot along the hotbar, wrapping, through the open hand where it is offered (Play mode). */
  stepSlot(by: 1 | -1, withOpen: boolean): void;
  /** Puts a shape in the held slot: where the picker and the eyedropper put it. */
  holdShape(shape: ShapeId): void;
  setColor(color: number): void;
  /** Moves the colour held round the palette's grid. */
  moveColor(move: ColorMove): void;
  setMaterial(material: Material): void;
  /** Steps the material held to the next, wrapping. */
  stepMaterial(): void;
  turnHeld(): void;
  setTool(tool: Tool): void;
  /** Takes up the brush, or puts it down for the place tool. */
  toggleBrush(): void;
  /** Takes up the lift tool, or puts it down for the place tool. */
  toggleLift(): void;
  /** Steps through the tools a pad builds with: place, the brush, the lift tool, and round again. */
  stepTool(): void;
  setBrush(size: BrushSize): void;
  /** Steps the brush a size larger or smaller, stopping at the ends. */
  stepBrush(by: 1 | -1): void;
}

/** A kept hotbar with every slot filled: its own shapes first, then first shapes it doesn't hold. */
function fullHotbar(kept: readonly ShapeId[]): ShapeId[] {
  return [...kept, ...FIRST_SLOTS.filter((shape) => !kept.includes(shape))].slice(0, SLOTS);
}

/** The tools a pad steps through, in order: it removes on LB whatever the tool, so the eraser isn't among them (from it, a step takes up the place tool's next). */
const PAD_TOOLS: readonly Tool[] = ["place", "paint", "lift"];

const wrap = (value: number, length: number) => ((value % length) + length) % length;

export const useHand = create<HandState>()(
  persist(
    (set) => ({
      character: CHARACTERS[0],
      slots: FIRST_SLOTS,
      slot: 0,
      open: false,
      color: colorIndex("Red"),
      material: MATERIALS.solid,
      turn: 0,
      tool: "place",
      brush: 4,
      setCharacter: (character) => set({ character }),
      selectSlot: (slot) => set({ slot, open: false }),
      openHand: () => set({ open: true }),
      stepSlot: (by, withOpen) =>
        set((s) => {
          // The open hand stands before the first slot: -1 along the hotbar.
          const at = s.open && withOpen ? -1 : s.slot;
          const length = s.slots.length + (withOpen ? 1 : 0);
          const offset = withOpen ? 1 : 0;
          const next = wrap(at + offset + by, length) - offset;
          return next === -1 ? { open: true } : { slot: next, open: false };
        }),
      holdShape: (shape) =>
        set((s) => {
          // A shape already on the hotbar is selected where it is, rather than held twice.
          const at = s.slots.indexOf(shape);
          if (at !== -1) return { slot: at, open: false };
          return { slots: s.slots.map((held, i) => (i === s.slot ? shape : held)), open: false };
        }),
      setColor: (color) => set({ color }),
      moveColor: (move) => set((s) => ({ color: moveColor(s.color, move) })),
      setMaterial: (material) => set({ material }),
      stepMaterial: () => set((s) => ({ material: nextMaterial(s.material) })),
      turnHeld: () => set((s) => ({ turn: nextTurn(s.turn) })),
      setTool: (tool) => set({ tool }),
      toggleBrush: () => set((s) => ({ tool: s.tool === "paint" ? "place" : "paint" })),
      toggleLift: () => set((s) => ({ tool: s.tool === "lift" ? "place" : "lift" })),
      stepTool: () => set((s) => ({ tool: PAD_TOOLS[(PAD_TOOLS.indexOf(s.tool) + 1) % PAD_TOOLS.length] })),
      setBrush: (brush) => set({ brush }),
      stepBrush: (by) =>
        set((s) => ({ brush: BRUSH_SIZES[Math.max(0, Math.min(BRUSH_SIZES.length - 1, BRUSH_SIZES.indexOf(s.brush) + by))] })),
    }),
    {
      name: "build-together:hand",
      storage: createJSONStorage(() => localStorage),
      // Version 1 has no eyedropper among the tools: F takes a brick's shape and colour wherever the pointer is.
      // Version 2 has the hotbar's twelve slots: a shorter hotbar kept is filled up with first shapes it lacks.
      version: 2,
      migrate: (persisted, version) => {
        let state = persisted as Partial<HandState>;
        if (version < 1 && (state.tool as string | undefined) === "eyedropper") state = { ...state, tool: "place" };
        if (version < 2 && Array.isArray(state.slots)) state = { ...state, slots: fullHotbar(state.slots) };
        return state;
      },
      // Each part kept is checked as it is read back: one that isn't what it should be is the default's, and the rest is kept.
      merge: (kept, current) => ({ ...current, ...keptHand(kept, current) }),
      partialize: ({ character, slots, slot, open, color, material, turn, tool, brush }): KeptHand => ({ character, slots, slot, open, color, material, turn, tool, brush }),
    },
  ),
);

/** The brick in hand now, or null for an open hand. */
export function heldBrick(): Held | null {
  const { slots, slot, open, color, material, turn } = useHand.getState();
  return open ? null : { shape: slots[slot], color, material, turn };
}
