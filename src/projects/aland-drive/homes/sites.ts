import type { DesignId } from "./listings";

/*
 * Where each home stands: a line each. A home is laid on the real land as it's met (`homes/plot.ts`), so a site is
 * moved by changing its line, with no tile rebuilt: the land's own things must already be off it, which
 * `tools/home-check.ts` says of any line against the built tiles.
 */

export interface HomeSite {
  id: string;
  design: DesignId;
  /** The model's origin, ETRS-TM35FIN metres. */
  east: number;
  north: number;
  /** Turns the model's +z, its road side, towards (sin yaw, cos yaw) in the scene: east and south. */
  yaw: number;
  /** Where its drive meets the road, ETRS-TM35FIN metres: a point on the road as it's mapped. */
  road: readonly [east: number, north: number];
  place: string;
}

// The waterfront house's plot is provisional.
export const HOME_SITES: readonly HomeSite[] = [
  { id: "lemland-skerry", design: "waterfront", east: 119659.5, north: 6668940, yaw: Math.PI / 2, road: [119675.9, 6668932.9], place: "Lemland, the bare rock at a lane's end" },
];

/** A point of a site's model, (x, z) in its own metres, as ETRS-TM35FIN east and north. */
export function onHomeSite({ east, north, yaw }: Pick<HomeSite, "east" | "north" | "yaw">, x: number, z: number): [number, number] {
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  return [east + x * cos + z * sin, north + x * sin - z * cos];
}

/** An ETRS-TM35FIN place in a site's own metres. */
export function inHomeSite(site: Pick<HomeSite, "east" | "north" | "yaw">, east: number, north: number): [x: number, z: number] {
  const [cos, sin] = [Math.cos(site.yaw), Math.sin(site.yaw)];
  const [de, dn] = [east - site.east, north - site.north];
  return [de * cos + dn * sin, de * sin - dn * cos];
}
