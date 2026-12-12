import { waterfrontHouse } from "../art/player-homes/waterfront";
import type { HomeDefinition } from "./home";
import type { DesignId } from "./listings";

/*
 * Every design by its id: a new one is its art, its listing (`homes/listings.ts`) and a line here, and its plots a
 * line each (`homes/sites.ts`). A design is built once, however many plots it stands on.
 */

const DESIGNS: Readonly<Record<DesignId, () => HomeDefinition>> = {
  waterfront: waterfrontHouse,
};

const built = new Map<DesignId, HomeDefinition>();

export function homeOf(design: DesignId): HomeDefinition {
  const home = built.get(design) ?? DESIGNS[design]();
  built.set(design, home);
  return home;
}
