import type { WaySocket } from "@/shared/lib/physics/sockets";
import { facing } from "@/shared/lib/physics/sockets";
import { fitting, waySocketsOf } from "./sockets";
import type { Placement } from "./town";
import { laidShapeAt, shapeAt, tilePiece, type Cell } from "./ways";

/**
 * A cell asking for a piece no kit makes: the pieces round it as they would be
 * laid, the cell itself left empty, the sockets its neighbours ask of it on
 * its sides, and every placement of every piece of every kit that would join
 * them all, which for a gap in the kits is none.
 */
export interface NoFit {
  title: string;
  placements: Placement[];
  cell: Cell;
  /** The height the cell is asked at: where it is crossed out. */
  y: number;
  asked: WaySocket[];
  fits: Placement[];
}

/**
 * The cases the no-fit view (`?view=nofit`) shows: a 2×2 dirt stretch with a
 * narrow way leaving it flush with one side, which the ground's painter lays
 * as a narrow way and crosses out (`unfitted` in `ground.ts`); and a flight
 * that turns a corner as it climbs, met by a narrow flight on one side and the
 * foot of the next, half a storey higher, on the next side round.
 */
export function noFits(): NoFit[] {
  return [dirtFlush([1, 2]), turningFlight([12, 3])];
}

function dirtFlush([ox, oz]: Cell): NoFit {
  const dirt = new Set(
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
      [1, 2],
      [1, 3],
    ].map(([x, z]) => `${x + ox},${z + oz}`),
  );
  const has = (x: number, z: number): boolean => dirt.has(`${x},${z}`);
  const placements: Placement[] = [];
  let cell: Cell | null = null;
  for (let x = ox - 1; x <= ox + 2; x++) {
    for (let z = oz - 1; z <= oz + 4; z++) {
      if (!has(x, z)) {
        placements.push({ piece: "ground_grass", x, z });
        continue;
      }
      if (shapeAt(x, z, has) === null) {
        cell = [x, z];
        continue;
      }
      const { name, turn } = laidShapeAt(x, z, has);
      placements.push({ piece: tilePiece("path", name), x, z, ...(turn === 0 ? {} : { turn }) });
    }
  }
  if (cell === null) throw new Error("adventure: the flush dirt case has a tile for every cell");
  return withAsked("A 2×2 dirt stretch, a narrow way leaving it flush with its side", placements, cell, -0.01);
}

function turningFlight([ox, oz]: Cell): NoFit {
  const placements: Placement[] = [
    { piece: "stairs-wood", x: ox - 1, z: oz },
    { piece: "stairs-wood", x: ox, z: oz + 1, y: 1.5, turn: 3 },
  ];
  return withAsked("A flight turning a corner as it climbs half a storey", placements, [ox, oz], 1);
}

/** A case's sockets asked of its cell: each neighbour's socket facing it. */
function withAsked(title: string, placements: Placement[], cell: Cell, y: number): NoFit {
  const middle: Cell = [cell[0] + 0.5, cell[1] + 0.5];
  const asked = placements.flatMap(waySocketsOf).filter((s) => facing(s, { cell: middle, out: [-s.out[0], -s.out[1]], stretches: [] }));
  return { title, placements, cell, y, asked, fits: fitting(cell[0], cell[1], asked) };
}
