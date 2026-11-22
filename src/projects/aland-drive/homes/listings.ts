import type { PlanRect } from "../walk-in/place";

/*
 * What's known of a design without building it: its name, and the ground it clears. A tile's worker reads the
 * clearing as the tile lands (`render/plot-clearing.ts`), so no art is ever in its bundle.
 */

export const DESIGN_IDS = ["waterfront"] as const;
export type DesignId = (typeof DESIGN_IDS)[number];

export interface HomeListing {
  name: string;
  /**
   * The plot from above, in the home's own metres: nothing of the land's grows on it. Forest, plantings and rock's
   * skin keep off it as they keep off a building; a test holds the home's every floor and box inside it.
   */
  plot: readonly PlanRect[];
}

export const LISTINGS: Readonly<Record<DesignId, HomeListing>> = {
  waterfront: {
    name: "The house on the rocks",
    plot: [
      [-18, -30, 19.5, 2],
      [-18, 2, 13, 12],
    ],
  },
};
