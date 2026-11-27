import type { Speeds } from "./player";

/**
 * How a family of characters is built: every character of a family stands on
 * the same joints, so whatever is fitted to one body (how fast its clips walk,
 * where a hand closes, how it sits) is fitted once for the family. Every
 * family plays the same clips, with the same swing of the legs.
 */
export interface Family {
  /**
   * Ground speeds that keep a planted foot still: how fast the walk and sprint
   * clips sweep a foot backward as it touches down, measured from the clips'
   * leg swing about the hip, times the leg's length from the hip to the sole.
   */
  speeds: Speeds;
  /** How far above its file's origin a character's feet stand as made, taken off as it loads so it stands on the ground. */
  feet: number;
  /**
   * Where a held weapon's grip sits in its hand, in the frame of the arm's
   * joint at the shoulder: out along the right arm (the left mirrors it). The
   * arms are rigid, so one place fits every character of the family.
   */
  grip: readonly [number, number, number];
  /**
   * Where a sitter's hips, the joint the legs swing from, go on a seat: this far
   * ahead of its middle, and this far above its top. The sitting clip swings the
   * legs forward but leaves the thighs sloping down, and the leg blocks reach
   * below the hips, so no height rests both body and thighs on a seat as made:
   * these were chosen by eye across the family, the body a little above the
   * seat and the thighs a little into it.
   */
  seat: { forward: number; lift: number };
}

export const FAMILIES = {
  /** The Mini Characters' skinned body, on its seven-joint skeleton, which the Mini Forest's archer shares, clips and all: the hips 0.176 above the soles. */
  mini: {
    speeds: { walk: 1.45, sprint: 2.3 },
    feet: 0,
    grip: [-0.25, 0.02, 0.03],
    seat: { forward: 0.045, lift: 0.067 },
  },
  /**
   * The Graveyard Kit's rigid parts, moved by their nodes' own transforms: the
   * same swing as the Mini Characters' over legs 0.201 long from hip to sole,
   * so a longer stride; the ghost, with no feet to plant, keeps its kin's pace,
   * so its bob and arm swing go with the ground as theirs do. Its sitting thighs
   * reach as far below the hips as the Mini Characters' do, so the same fit
   * seats it.
   */
  graveyard: {
    speeds: { walk: 1.66, sprint: 2.63 },
    feet: 0.022,
    grip: [-0.24, 0, 0],
    seat: { forward: 0.045, lift: 0.067 },
  },
} as const satisfies Record<string, Family>;
export type FamilyId = keyof typeof FAMILIES;

/** Each pack of characters: where it is served, its GLBs with the colour map they share in `Textures/` beside them, and the family its characters belong to. */
export const PACKS = {
  "mini-characters": { path: "/adventure/mini-characters", family: "mini" },
  "mini-forest": { path: "/adventure/mini-forest", family: "mini" },
  "graveyard-kit": { path: "/adventure/graveyard-kit", family: "graveyard" },
} as const satisfies Record<string, { path: string; family: FamilyId }>;
export type Pack = keyof typeof PACKS;

/**
 * Every character, by its id, from its pack's `character-<file>.glb`: the
 * file is named as its id unless two packs name theirs alike.
 */
const ROSTER = [
  { id: "female-a", pack: "mini-characters" },
  { id: "female-b", pack: "mini-characters" },
  { id: "female-c", pack: "mini-characters" },
  { id: "female-d", pack: "mini-characters" },
  { id: "female-e", pack: "mini-characters" },
  { id: "female-f", pack: "mini-characters" },
  { id: "male-a", pack: "mini-characters" },
  { id: "male-b", pack: "mini-characters" },
  { id: "male-c", pack: "mini-characters" },
  { id: "male-d", pack: "mini-characters" },
  { id: "male-e", pack: "mini-characters" },
  { id: "male-f", pack: "mini-characters" },
  { id: "male-g", pack: "mini-characters" },
  { id: "alien", pack: "mini-characters" },
  { id: "knight", pack: "mini-characters" },
  { id: "raider", pack: "mini-characters" },
  { id: "robot", pack: "mini-characters" },
  { id: "soldier", pack: "mini-characters" },
  { id: "worker", pack: "mini-characters" },
  { id: "zombie", pack: "mini-characters" },
  { id: "archer", pack: "mini-forest" },
  { id: "keeper", pack: "graveyard-kit" },
  { id: "vampire", pack: "graveyard-kit" },
  { id: "skeleton", pack: "graveyard-kit" },
  { id: "graveyard-zombie", pack: "graveyard-kit", file: "zombie" },
  { id: "ghost", pack: "graveyard-kit" },
] as const satisfies readonly { id: string; pack: Pack; file?: string }[];

export type CharacterId = (typeof ROSTER)[number]["id"];

export interface Character {
  id: CharacterId;
  name: string;
  url: string;
  pack: Pack;
  family: Family;
}

function nameOf(id: string): string {
  return id
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export const CHARACTERS: readonly Character[] = ROSTER.map((entry) => {
  const pack = PACKS[entry.pack];
  const file = "file" in entry ? entry.file : entry.id;
  return { id: entry.id, name: nameOf(entry.id), url: `${pack.path}/character-${file}.glb`, pack: entry.pack, family: FAMILIES[pack.family] };
});

export function characterOrThrow(id: CharacterId): Character {
  const character = CHARACTERS.find((c) => c.id === id);
  if (character === undefined) throw new Error(`adventure: no character ${id}`);
  return character;
}
