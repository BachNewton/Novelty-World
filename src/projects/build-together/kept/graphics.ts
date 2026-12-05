"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { keptGraphics, type KeptGraphics } from "./kept";
import { VIEW_DISTANCE } from "../world/view";

/**
 * The graphics settings, kept on this device for every world: the same defaults on every device, changed in the
 * Graphics menu and applied as they change.
 */

interface GraphicsState extends KeptGraphics {
  setViewDistance(viewDistance: number): void;
  setColouredShadows(colouredShadows: boolean): void;
}

export const useGraphics = create<GraphicsState>()(
  persist(
    (set) => ({
      viewDistance: VIEW_DISTANCE.start,
      colouredShadows: true,
      setViewDistance: (viewDistance) => set({ viewDistance }),
      setColouredShadows: (colouredShadows) => set({ colouredShadows }),
    }),
    {
      name: "build-together:graphics",
      storage: createJSONStorage(() => localStorage),
      // Each part kept is checked as it is read back: one that isn't what it should be is the default's, and the rest is kept.
      merge: (kept, current) => ({ ...current, ...keptGraphics(kept, current) }),
      partialize: ({ viewDistance, colouredShadows }): KeptGraphics => ({ viewDistance, colouredShadows }),
    },
  ),
);
