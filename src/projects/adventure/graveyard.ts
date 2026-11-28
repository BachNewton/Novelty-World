import type { Cell } from "./ways";
import type { GraveyardFile } from "./graveyard-kit";
import type { Place, Placement } from "./town";

/**
 * The graveyard behind the chapel, built from every piece of the Graveyard
 * Kit: the churchyard in its iron fence, the keeper's yard in its brick walls
 * by the lane, and a potter's field across the stream. Its walls and fences
 * run along their cells' edges, as the kit makes them, a curve at each corner.
 */

const at = (file: GraveyardFile, x: number, z: number, more: Partial<Placement> = {}): Placement => ({ piece: `graveyard/${file}`, x, z, ...more });

/** A run of one piece along x, from `x0` to `x1` in the row `z`, each placed alike. */
const run = (file: GraveyardFile, x0: number, x1: number, z: number, more: Partial<Placement> = {}): Placement[] =>
  Array.from({ length: x1 - x0 + 1 }, (_, i) => at(file, x0 + i, z, more));
/** A run of one piece along z, from `z0` to `z1` in the column `x`. */
const column = (file: GraveyardFile, x: number, z0: number, z1: number, more: Partial<Placement> = {}): Placement[] =>
  Array.from({ length: z1 - z0 + 1 }, (_, i) => at(file, x, z0 + i, more));

/**
 * The churchyard: an iron fence on its stone border round it, curving at its
 * corners, its gate in the south side between two columns, opening onto the
 * way from the manor's door. Inside, the old stone wall it was built against
 * still stands along its north, and the big crypt faces the gate down a walk
 * of flagstones between lamps, the small crypt beside it, and the graves in
 * rows either side.
 */
export const CHURCHYARD: readonly Placement[] = [
  // The fence: the north side along the stream, the sides, and the south side with its gate.
  at("iron-fence-border-curve", 17, -23),
  ...run("iron-fence-border", 18, 24, -23),
  at("iron-fence-border-curve", 25, -23, { turn: 3 }),
  ...column("iron-fence-border", 17, -22, -16, { turn: 1 }),
  ...column("iron-fence-border", 25, -22, -16, { turn: 3 }),
  at("iron-fence-border-curve", 17, -15, { turn: 1 }),
  ...run("iron-fence-border", 18, 19, -15, { turn: 2 }),
  at("iron-fence-border-column", 20, -15, { mirror: true }),
  at("iron-fence-border-gate", 21, -15, { turn: 2 }),
  at("iron-fence-border-column", 22, -15, { turn: 2 }),
  ...run("iron-fence-border", 23, 24, -15, { turn: 2 }),
  at("iron-fence-border-curve", 25, -15, { turn: 2 }),
  // The old wall, broken at its west end, turning south at its east.
  at("stone-wall-damaged", 18, -22),
  at("stone-wall", 19, -22),
  at("stone-wall-column", 20, -22),
  ...run("stone-wall", 21, 22, -22),
  at("stone-wall-column", 23, -22),
  at("stone-wall-curve", 24, -22),
  // The big crypt facing the gate, its door shut in its doorway, its roof on; the small one beside it.
  at("crypt-large", 21, -20),
  at("crypt-large-roof", 21, -20, { y: 1 }),
  at("crypt-large-door", 21, -18.87),
  at("crypt-small", 23, -21),
  at("crypt-small-roof", 23, -21, { y: 1 }),
  at("crypt-door", 23, -20.36),
  // The walk from the gate to the crypt, lit either side.
  ...column("road", 21, -18, -16),
  at("lantern-candle", 20, -18),
  at("lantern-glass", 22, -18, { turn: 2 }),
  at("candle-multiple", 20.1, -17),
  at("candle", 22, -17),
  at("lightpost-single", 20, -16, { turn: 2 }),
  at("lightpost-single", 22, -16, { mirror: true, turn: 2 }),
  // The graves west of the walk.
  at("pine-fall-crooked", 18, -21),
  at("gravestone-cross-large", 19, -21, { turn: 2 }),
  at("urn-round", 18, -20),
  at("grave-border", 19, -20),
  at("gravestone-round", 18, -19, { turn: 2 }),
  at("grave", 19, -19),
  at("pillar-large", 18, -18),
  at("gravestone-roof", 19, -18, { turn: 2 }),
  at("cross-column", 18, -17),
  at("grave", 19, -17),
  at("lightpost-double", 18, -16, { turn: 1 }),
  at("gravestone-wide", 19, -16, { turn: 2 }),
  // And east of it.
  at("gravestone-cross", 23, -19, { turn: 2 }),
  at("gravestone-bevel", 24, -19, { turn: 2 }),
  at("crypt", 23, -18),
  at("crypt-a", 24, -18),
  at("gravestone-decorative", 23, -17, { turn: 2 }),
  at("crypt-b", 24, -17),
  at("gravestone-broken", 23, -16, { turn: 2 }),
  at("gravestone-debris", 24, -16, { turn: 2 }),
  at("pine-fall", 24, -21),
  // Outside, where the stream turns east past the fence's corner.
  at("rocks", 17, -24),
];

/**
 * The keeper's yard, between the churchyard's gate and the corn: brick walls
 * round it, a pillar either side of its way in from the lane, and inside, the
 * keeper's hay, pumpkins, tools and fire under the crooked tree.
 */
export const KEEPERS_YARD: readonly Placement[] = [
  at("brick-wall-curve-small", 18, -13, { turn: 1 }),
  at("brick-wall", 19, -13),
  at("brick-wall-end", 20, -13, { mirror: true, turn: 2 }),
  at("brick-wall-end", 22, -13),
  at("brick-wall", 23, -13),
  at("brick-wall-curve", 24, -13),
  ...column("brick-wall", 18, -12, -11, { turn: 1 }),
  ...column("brick-wall", 24, -12, -11, { turn: 3 }),
  at("brick-wall-curve-small", 18, -10, { turn: 2 }),
  ...run("brick-wall", 19, 23, -10, { turn: 2 }),
  at("brick-wall-curve", 24, -10, { turn: 3 }),
  at("hay-bale", 19, -12),
  at("hay-bale-bundled", 19, -11, { turn: 1 }),
  at("pumpkin-carved", 20, -12, { turn: 1 }),
  at("pumpkin", 19.8, -10.8),
  at("pumpkin-tall", 20.2, -11.2),
  at("fire-basket", 21, -11),
  at("shovel-dirt", 22, -11),
  at("trunk", 23, -12),
  at("altar-wood", 23, -11, { turn: 1 }),
  at("candle", 23, -11.2, { y: 0.538 }),
];

/**
 * By the chapel's east wall, on the way to the churchyard: a wayside altar
 * with its cup, bowl and plate, and a bench either side of it.
 */
export const CHAPEL_SHRINE: readonly Placement[] = [
  at("altar-stone", 16, -12, { turn: 1 }),
  at("detail-chalice", 16, -12.15, { y: 0.488 }),
  at("detail-bowl", 16.05, -11.75, { y: 0.488 }),
  at("detail-plate", 15.9, -11.85, { y: 0.488 }),
  at("bench", 16, -13),
  at("bench-damaged", 16, -11, { turn: 2 }),
  at("lightpost-all", 16, -10),
  at("border-pillar", 15, -13),
  at("pillar-square", 15, -10),
  at("column-large", 15, -12),
];

/**
 * The potter's field, in the bend of the stream across from the churchyard:
 * the poor's graves under crosses behind a wooden fence along the lane, an
 * open coffin by a fresh grave, one grave fenced in iron round its obelisk,
 * and the pines.
 */
export const POTTERS_FIELD: readonly Placement[] = [
  at("fence", 25, -28, { turn: 1 }),
  at("fence-gate", 25, -27, { turn: 1 }),
  at("fence-damaged", 25, -26, { turn: 1 }),
  at("cross-wood", 20, -28),
  at("grave", 20, -27),
  at("cross", 20, -26),
  at("grave", 20, -25),
  at("coffin", 22, -26, { turn: 1 }),
  at("shovel", 23, -25),
  at("debris", 23, -26),
  at("coffin-old", 24, -25, { turn: 3 }),
  at("pumpkin-tall-carved", 24, -28),
  at("debris-wood", 21, -25),
  at("pillar-small", 24, -26),
  at("trunk-long", 24, -29),
  // The fenced grave: its obelisk inside an iron fence open to the south, a bar at each open end.
  at("iron-fence-curve", 21, -29),
  at("iron-fence", 22, -29),
  at("iron-fence-curve", 23, -29, { turn: 3 }),
  at("iron-fence-damaged", 21, -28, { turn: 1 }),
  at("iron-fence", 23, -28, { turn: 3 }),
  at("iron-fence-bar", 20.675, -27.5),
  at("iron-fence-bar", 23.325, -27.5),
  at("pillar-obelisk", 22, -28),
  at("urn-square", 22, -27),
  at("pine", 20, -29),
  at("pine-crooked", 25, -29),
  at("rocks-tall", 25, -25),
];

/** Every cell the graveyard's parts take, kept clear of the woods scattered round them. */
export const GRAVEYARD_CELLS: readonly Cell[] = [
  ...[17, 18, 19, 20, 21, 22, 23, 24, 25].flatMap((x) => [-23, -22, -21, -20, -19, -18, -17, -16, -15, -14, -13, -12, -11, -10].map((z): Cell => [x, z])),
  [17, -24],
  [18, -24],
  ...[15, 16].flatMap((x) => [-14, -13, -12, -11, -10].map((z): Cell => [x, z])),
  ...[20, 21, 22, 23, 24, 25].flatMap((x) => [-29, -28, -27, -26, -25].map((z): Cell => [x, z])),
];

/** The graveyard's parts, by the names the code gives them. */
export const GRAVEYARD: readonly Place[] = [
  { name: "CHURCHYARD", placements: CHURCHYARD },
  { name: "KEEPERS_YARD", placements: KEEPERS_YARD },
  { name: "CHAPEL_SHRINE", placements: CHAPEL_SHRINE },
  { name: "POTTERS_FIELD", placements: POTTERS_FIELD },
];
