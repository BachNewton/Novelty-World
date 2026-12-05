"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { keptDebug, type KeptDebug } from "./kept";

/**
 * The debug menu's overlays, kept on this device for every world and drawn as they change. Every overlay starts
 * off, the same on every device; the frame meter starts shown, as every 3D game's does.
 */

export type DebugOverlay = keyof KeptDebug;

export const DEBUG_DEFAULTS: KeptDebug = { shadowBoxes: false, sunDirection: false, groundBands: false, chunks: false, frameMeter: true };

interface DebugState extends KeptDebug {
  toggle(overlay: DebugOverlay): void;
}

export const useDebug = create<DebugState>()(
  persist(
    (set) => ({
      ...DEBUG_DEFAULTS,
      toggle: (overlay) => set((shown) => ({ [overlay]: !shown[overlay] })),
    }),
    {
      name: "build-together:debug",
      storage: createJSONStorage(() => localStorage),
      // Each part kept is checked as it is read back: one that isn't what it should be is the default's, and the rest is kept.
      merge: (kept, current) => ({ ...current, ...keptDebug(kept, current) }),
      partialize: ({ shadowBoxes, sunDirection, groundBands, chunks, frameMeter }): KeptDebug => ({ shadowBoxes, sunDirection, groundBands, chunks, frameMeter }),
    },
  ),
);
