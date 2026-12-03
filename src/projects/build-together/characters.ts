/** The 18 Blocky Characters a player picks from, by their file names in the pack (`character-a` to `character-r`). */
export const CHARACTERS = Array.from({ length: 18 }, (_, i) => `character-${String.fromCharCode(97 + i)}`);

export function characterUrl(character: string): string {
  if (!CHARACTERS.includes(character)) throw new Error(`build together: no character ${character}`);
  return `/build-together/characters/${character}.glb`;
}

/** A character another player sends that this game doesn't know is drawn as the first. */
export function knownCharacter(character: string): string {
  return CHARACTERS.includes(character) ? character : CHARACTERS[0];
}
