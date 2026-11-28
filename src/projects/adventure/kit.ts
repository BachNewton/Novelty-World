import { FANTASY_TOWN_PIECES, pieceUrl, type TownPiece } from "./fantasy-town";
import { GRAVEYARD_KIT_PIECES, GRAVEYARD_PREFIX, graveyardPieceUrl, type GraveyardPiece } from "./graveyard-kit";
import { FOREST_PREFIX, forestPieceUrl, MINI_FOREST_PIECES, type ForestPiece } from "./mini-forest";
import { NATURE_KIT_PIECES, naturePieceUrl, type NaturePiece } from "./nature-kit";

/**
 * A piece from any of the kits the world is built from. The town kit's and the
 * Nature Kit's names never clash; the Graveyard Kit and the Mini Forest name
 * some of theirs as the town kit does, so theirs carry their kit before the
 * file's name (`graveyard/fence`). A name says which kit it is.
 */
export type KitPiece = TownPiece | NaturePiece | GraveyardPiece | ForestPiece;

/** Every kit's pieces, for the bench and the palette, the town's first. */
export const KITS = { town: FANTASY_TOWN_PIECES, nature: NATURE_KIT_PIECES, graveyard: GRAVEYARD_KIT_PIECES, forest: MINI_FOREST_PIECES } as const;
export type Kit = keyof typeof KITS;
export const KIT_NAMES = Object.keys(KITS) as Kit[];
/** Each kit's own name, as Kenney names it. */
export const KIT_TITLES: Record<Kit, string> = { town: "Fantasy Town Kit", nature: "Nature Kit", graveyard: "Graveyard Kit", forest: "Mini Forest" };
/** Every piece of every kit, in `KITS`' order. */
export const EVERY_PIECE: readonly KitPiece[] = KIT_NAMES.flatMap((kit): readonly KitPiece[] => KITS[kit]);

const KIT_OF: ReadonlyMap<string, Kit> = new Map(KIT_NAMES.flatMap((kit) => KITS[kit].map((piece): [string, Kit] => [piece, kit])));

/**
 * How far the Nature Kit's pieces are lifted as they are fitted to the world
 * (`scene/kit-fit.ts`): its ground tiles' grass lies at −0.05, and this puts
 * it a hair below y = 0, where the town's pieces and the characters stand, so
 * a town piece's base never fights the grass for depth.
 */
export const NATURE_LIFT = 0.04;

/** Whether a name is a piece of one of the kits: a name read from a file is only text until it is. */
export function isKitPiece(name: string): name is KitPiece {
  return KIT_OF.has(name);
}

/** Which kit a piece is from. */
export function kitOf(piece: KitPiece): Kit {
  const kit = KIT_OF.get(piece);
  if (kit === undefined) throw new Error(`adventure: ${piece} is no kit's piece`);
  return kit;
}

export function isNaturePiece(piece: KitPiece): piece is NaturePiece {
  return kitOf(piece) === "nature";
}

const isGraveyardPiece = (piece: KitPiece): piece is GraveyardPiece => piece.startsWith(GRAVEYARD_PREFIX);
const isForestPiece = (piece: KitPiece): piece is ForestPiece => piece.startsWith(FOREST_PREFIX);

/** A piece's name within its own kit, its file's name: what the rules that read a kind of piece from its name read. */
export function ownName(piece: KitPiece): string {
  return piece.slice(piece.indexOf("/") + 1);
}

export function kitPieceUrl(piece: KitPiece): string {
  if (isNaturePiece(piece)) return naturePieceUrl(piece);
  if (isGraveyardPiece(piece)) return graveyardPieceUrl(piece);
  if (isForestPiece(piece)) return forestPieceUrl(piece);
  return pieceUrl(piece);
}
