import { PACKS } from "./characters";

/** Every piece of Kenney's Mini Forest but its archer and weapons, by its file's name, so a misspelt piece fails the typecheck rather than the page. */
const FILES = [
  "bridge", "building-platform", "building-roof", "building-structure", "fence", "flag", "ladder",
  "patch-dirt", "patch-grass", "plant", "platform", "rocks-high", "rocks-low", "rocks-ramp", "stones",
  "target", "tent", "tree", "tree-high",
] as const;

/** What names a Mini Forest piece before its file's name: the pack names some of its pieces as the town kit does (`fence`, `tree`). */
export const FOREST_PREFIX = "forest/";

export type ForestFile = (typeof FILES)[number];
export type ForestPiece = `${typeof FOREST_PREFIX}${ForestFile}`;

/** Every piece in the pack, by name. */
export const MINI_FOREST_PIECES: readonly ForestPiece[] = FILES.map((file) => `${FOREST_PREFIX}${file}` as const);

/** Each piece's GLB, served beside the pack's archer with the colour map they share in `Textures/`. */
export function forestPieceUrl(piece: ForestPiece): string {
  return `${PACKS["mini-forest"].path}/${piece.slice(FOREST_PREFIX.length)}.glb`;
}
