"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { nextTurn, type Held } from "./building";
import { CHARACTERS } from "./characters";
import type { Tool } from "./controls";
import { BRUSH_SIZES, type BrushSize } from "./paint";
import { PALETTE, colorIndex } from "./palette";
import { SHAPES, type ShapeId } from "./shapes";

/**
 * What this player has chosen, kept in this browser: their character, and the brick in hand: the hotbar's shapes,
 * which slot is held, the colour and the turn, and Design mode's tool and brush size. The brush paints in the colour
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
];
export const SLOTS = FIRST_SLOTS.length;

interface HandState {
  character: string;
  slots: ShapeId[];
  slot: number;
  color: number;
  turn: Held["turn"];
  tool: Tool;
  brush: BrushSize;
  setCharacter(character: string): void;
  selectSlot(slot: number): void;
  /** Steps the held slot along the hotbar, wrapping. */
  stepSlot(by: 1 | -1): void;
  /** Puts a shape in the held slot: where the picker and the eyedropper put it. */
  holdShape(shape: ShapeId): void;
  setColor(color: number): void;
  stepColor(by: 1 | -1): void;
  turnHeld(): void;
  setTool(tool: Tool): void;
  /** Takes up the brush, or puts it down for the place tool. */
  toggleBrush(): void;
  setBrush(size: BrushSize): void;
  /** Steps the brush a size larger or smaller, stopping at the ends. */
  stepBrush(by: 1 | -1): void;
}

const wrap = (value: number, length: number) => ((value % length) + length) % length;

export const useHand = create<HandState>()(
  persist(
    (set) => ({
      character: CHARACTERS[0],
      slots: FIRST_SLOTS,
      slot: 0,
      color: colorIndex("Red"),
      turn: 0,
      tool: "place",
      brush: 4,
      setCharacter: (character) => set({ character }),
      selectSlot: (slot) => set({ slot }),
      stepSlot: (by) => set((s) => ({ slot: wrap(s.slot + by, s.slots.length) })),
      holdShape: (shape) =>
        set((s) => {
          // A shape already on the hotbar is selected where it is, rather than held twice.
          const at = s.slots.indexOf(shape);
          if (at !== -1) return { slot: at };
          return { slots: s.slots.map((held, i) => (i === s.slot ? shape : held)) };
        }),
      setColor: (color) => set({ color }),
      stepColor: (by) => set((s) => ({ color: wrap(s.color + by, PALETTE.length) })),
      turnHeld: () => set((s) => ({ turn: nextTurn(s.turn) })),
      setTool: (tool) => set({ tool }),
      toggleBrush: () => set((s) => ({ tool: s.tool === "paint" ? "place" : "paint" })),
      setBrush: (brush) => set({ brush }),
      stepBrush: (by) =>
        set((s) => ({ brush: BRUSH_SIZES[Math.max(0, Math.min(BRUSH_SIZES.length - 1, BRUSH_SIZES.indexOf(s.brush) + by))] })),
    }),
    {
      name: "build-together:hand",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ character, slots, slot, color, turn, tool, brush }) => ({ character, slots, slot, color, turn, tool, brush }),
    },
  ),
);

/** The brick in hand now. */
export function heldBrick(): Held {
  const { slots, slot, color, turn } = useHand.getState();
  return { shape: slots[slot], color, turn };
}
