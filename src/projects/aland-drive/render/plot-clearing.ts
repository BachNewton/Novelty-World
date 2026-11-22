import { LISTINGS } from "../homes/listings";
import { HOME_SITES, onHomeSite } from "../homes/sites";

/*
 * The homes' plots cleared into a tile's images as it lands, with no tile rebuilt: the canopy taken off them, and
 * their edges written into the clearing round buildings, which every tree and planting already keeps off. It's done
 * in the tile's worker, from the sites and the designs' listings alone.
 */

/** Cleared this far past a plot: what stands just off one, rock's skin above all, spreads over its edge by this. */
const MARGIN_M = 4;
/** The drive is cleared this far past its own edges, which bend a little off the straight line to the road. */
const DRIVE_MARGIN_M = 2;

interface Tile {
  /** Its west edge and its north one, in the world's metres east and north of its origin. */
  west: number;
  north: number;
}

export function clearPlots(
  canopy: Uint8Array,
  clearing: Uint8Array,
  { pixels, unitM, zero }: { pixels: number; unitM: number; zero: number },
  tile: Tile,
  tileM: number,
  origin: { east: number; north: number },
): void {
  const pixelM = tileM / pixels;
  // The farthest from a plot a byte still tells apart.
  const reachM = (255 - zero) * unitM + MARGIN_M;
  for (const site of HOME_SITES) {
    const { plot, drive } = LISTINGS[site.design];
    const [cos, sin] = [Math.cos(site.yaw), Math.sin(site.yaw)];
    const [east, north] = [site.east - origin.east, site.north - origin.north];
    const [roadEast, roadNorth] = [site.road[0] - site.east, site.road[1] - site.north];
    const [endX, endZ] = [roadEast * cos + roadNorth * sin, roadEast * sin - roadNorth * cos];
    const [fromX, , fromZ] = drive.at;
    const corners = [...plot.flatMap(([x0, z0, x1, z1]) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]), [fromX, fromZ], [endX, endZ]].map(([x, z]) => onHomeSite(site, x, z));
    const [easts, norths] = [corners.map(([e]) => e - origin.east), corners.map(([, n]) => n - origin.north)];
    const span = (low: number, high: number): [number, number] => [Math.max(0, Math.floor(low / pixelM)), Math.min(pixels - 1, Math.ceil(high / pixelM))];
    const [firstColumn, lastColumn] = span(Math.min(...easts) - reachM - tile.west, Math.max(...easts) + reachM - tile.west);
    const [firstRow, lastRow] = span(tile.north - Math.max(...norths) - reachM, tile.north - Math.min(...norths) + reachM);
    const [runX, runZ] = [endX - fromX, endZ - fromZ];
    for (let row = firstRow; row <= lastRow; row++) {
      const atNorth = tile.north - (row + 0.5) * pixelM - north;
      for (let column = firstColumn; column <= lastColumn; column++) {
        const atEast = tile.west + (column + 0.5) * pixelM - east;
        const [x, z] = [atEast * cos + atNorth * sin, atEast * sin - atNorth * cos];
        const share = Math.min(1, Math.max(0, ((x - fromX) * runX + (z - fromZ) * runZ) / (runX * runX + runZ * runZ)));
        let away = Math.hypot(x - fromX - share * runX, z - fromZ - share * runZ) - drive.halfWideM - DRIVE_MARGIN_M;
        for (const [x0, z0, x1, z1] of plot) {
          const [outX, outZ] = [Math.max(x0 - x, x - x1), Math.max(z0 - z, z - z1)];
          away = Math.min(away, Math.hypot(Math.max(outX, 0), Math.max(outZ, 0)) + Math.min(Math.max(outX, outZ), 0) - MARGIN_M);
        }
        const at = row * pixels + column;
        if (away < 0) canopy[at] = 0;
        clearing[at] = Math.min(clearing[at], Math.max(0, Math.min(255, Math.round(zero + away / unitM))));
      }
    }
  }
}
