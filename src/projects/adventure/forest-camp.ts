import type { Cell } from "./ways";
import type { ForestFile } from "./mini-forest";
import type { Placement } from "./town";

const at = (file: ForestFile, x: number, z: number, more: Partial<Placement> = {}): Placement => ({ piece: `forest/${file}`, x, z, ...more });

/**
 * The forest camp in the wildwood north of the town wall, where the track
 * along the river ends, built from every piece of the Mini Forest as its own
 * sample builds them: a lookout on a stack of rock, its platform flying a
 * flag, joined by a rope bridge to a watchtower on stilts under its roof, a
 * ladder against its side; targets on patches of grass to shoot at from the
 * tent, a rope fence along the wood, and the pack's own trees round it.
 */
export const FOREST_CAMP: readonly Placement[] = [
  // The lookout: a block of rock, half its height under its middle, raised to stand on the ground, a platform on it and a flag,
  // and a ramp of rock up onto the lower rock beside it.
  at("rocks-high", -25, -22, { y: 0.5 }),
  at("rocks-low", -26, -22),
  at("rocks-ramp", -26, -21, { turn: 3 }),
  at("building-platform", -25, -22, { y: 1 }),
  at("flag", -25.3, -22.3, { y: 1.1 }),
  // The rope bridge across to the watchtower, its ends on the two platforms.
  at("bridge", -24, -22, { y: 0.9 }),
  at("bridge", -23, -22, { y: 0.9 }),
  // The watchtower: its stilts, its platform and its roof, and the ladder up its side.
  at("building-structure", -22, -22),
  at("building-platform", -22, -22, { y: 1 }),
  at("building-roof", -22, -22, { y: 1.5 }),
  at("ladder", -22, -21.45),
  // The butts: a target on a grassy mound and one on a patch of grass, facing the tent across the camp.
  at("platform", -25, -17),
  at("target", -25, -17, { y: 0.4, turn: 3 }),
  at("patch-grass", -25, -19),
  at("target", -25, -19, { y: 0.1, turn: 3 }),
  // The tent, a patch of trodden dirt before it.
  at("tent", -21, -16, { turn: 1 }),
  at("patch-dirt", -22, -16),
  // A rope fence along the wood's edge, stones at its end, and the pack's plants and trees.
  at("fence", -23, -24),
  at("fence", -22, -24),
  at("fence", -21, -24),
  at("stones", -20, -24),
  at("plant", -25, -20),
  at("plant", -23, -19, { turn: 2 }),
  at("plant", -20, -21, { turn: 1 }),
  at("tree", -20, -23),
  at("tree-high", -26, -16),
  at("tree", -24, -25, { turn: 1 }),
  at("tree-high", -20, -19),
];

/** Every cell the camp takes, kept clear of the wood scattered round it. */
export const FOREST_CAMP_CELLS: readonly Cell[] = [-26, -25, -24, -23, -22, -21, -20].flatMap((x) =>
  [-25, -24, -23, -22, -21, -20, -19, -18, -17, -16, -15].map((z): Cell => [x, z]),
);
