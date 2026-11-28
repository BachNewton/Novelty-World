import { PACKS } from "./characters";

/** Every piece of Kenney's Graveyard Kit but its characters, by its file's name, so a misspelt piece fails the typecheck rather than the page. */
const FILES = [
  "altar-stone", "altar-wood", "bench", "bench-damaged", "border-pillar", "brick-wall", "brick-wall-curve",
  "brick-wall-curve-small", "brick-wall-end", "candle", "candle-multiple", "coffin", "coffin-old",
  "column-large", "cross", "cross-column", "cross-wood", "crypt", "crypt-a", "crypt-b", "crypt-door",
  "crypt-large", "crypt-large-door", "crypt-large-roof", "crypt-small", "crypt-small-roof", "debris",
  "debris-wood", "detail-bowl", "detail-chalice", "detail-plate", "fence", "fence-damaged", "fence-gate",
  "fire-basket", "grave", "grave-border", "gravestone-bevel", "gravestone-broken", "gravestone-cross",
  "gravestone-cross-large", "gravestone-debris", "gravestone-decorative", "gravestone-roof",
  "gravestone-round", "gravestone-wide", "hay-bale", "hay-bale-bundled", "iron-fence", "iron-fence-bar",
  "iron-fence-border", "iron-fence-border-column", "iron-fence-border-curve", "iron-fence-border-gate",
  "iron-fence-curve", "iron-fence-damaged", "lantern-candle", "lantern-glass", "lightpost-all",
  "lightpost-double", "lightpost-single", "pillar-large", "pillar-obelisk", "pillar-small", "pillar-square",
  "pine", "pine-crooked", "pine-fall", "pine-fall-crooked", "pumpkin", "pumpkin-carved", "pumpkin-tall",
  "pumpkin-tall-carved", "road", "rocks", "rocks-tall", "shovel", "shovel-dirt", "stone-wall",
  "stone-wall-column", "stone-wall-curve", "stone-wall-damaged", "trunk", "trunk-long", "urn-round",
  "urn-square",
] as const;

/** What names a Graveyard Kit piece before its file's name: the kit names some of its pieces as the town kit does (`fence`, `road`). */
export const GRAVEYARD_PREFIX = "graveyard/";

export type GraveyardFile = (typeof FILES)[number];
export type GraveyardPiece = `${typeof GRAVEYARD_PREFIX}${GraveyardFile}`;

/** Every piece in the kit, by name. */
export const GRAVEYARD_KIT_PIECES: readonly GraveyardPiece[] = FILES.map((file) => `${GRAVEYARD_PREFIX}${file}` as const);

/** Each piece's GLB, served beside the kit's characters with the colour map they share in `Textures/`. */
export function graveyardPieceUrl(piece: GraveyardPiece): string {
  return `${PACKS["graveyard-kit"].path}/${piece.slice(GRAVEYARD_PREFIX.length)}.glb`;
}
