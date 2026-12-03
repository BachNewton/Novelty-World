/**
 * The bricks' colours, in seven families, each from light to dark. A brick's `color` is its index in `PALETTE`,
 * so the order is kept for good once worlds hold bricks: a colour is only ever added at the end. This is the one
 * place a brick's colour comes from.
 */
export const FAMILIES = ["neutrals", "earth", "reds", "yellows", "greens", "blues", "purples"] as const;
export type Family = (typeof FAMILIES)[number];

export interface PaletteColor {
  name: string;
  hex: string;
  family: Family;
}

export const PALETTE: readonly PaletteColor[] = [
  { name: "White", hex: "#f2f2ee", family: "neutrals" },
  { name: "Light grey", hex: "#a3a8ad", family: "neutrals" },
  { name: "Dark grey", hex: "#5a6067", family: "neutrals" },
  { name: "Black", hex: "#2a2c30", family: "neutrals" },
  { name: "Sand", hex: "#ebddb6", family: "earth" },
  { name: "Tan", hex: "#d8b97a", family: "earth" },
  { name: "Brown", hex: "#7b4e2e", family: "earth" },
  { name: "Pink", hex: "#ee82b4", family: "reds" },
  { name: "Red", hex: "#d23a30", family: "reds" },
  { name: "Dark red", hex: "#8c2626", family: "reds" },
  { name: "Yellow", hex: "#f7c93a", family: "yellows" },
  { name: "Orange", hex: "#f2832a", family: "yellows" },
  { name: "Gold", hex: "#c99a2e", family: "yellows" },
  { name: "Lime", hex: "#a3cc3f", family: "greens" },
  { name: "Olive", hex: "#7d8a3c", family: "greens" },
  { name: "Green", hex: "#2e9b4a", family: "greens" },
  { name: "Dark green", hex: "#1e5e36", family: "greens" },
  { name: "Light blue", hex: "#b3ddf3", family: "blues" },
  { name: "Sky", hex: "#5bb8ea", family: "blues" },
  { name: "Teal", hex: "#22a59b", family: "blues" },
  { name: "Blue", hex: "#2060c4", family: "blues" },
  { name: "Navy", hex: "#1c2f66", family: "blues" },
  { name: "Lavender", hex: "#bba6e4", family: "purples" },
  { name: "Purple", hex: "#7c52b8", family: "purples" },
];

/** A colour's index in the palette by its name, for laying out bricks in code. */
export function colorIndex(name: string): number {
  const index = PALETTE.findIndex((color) => color.name === name);
  if (index === -1) throw new Error(`build together: no palette colour named ${name}`);
  return index;
}

export function isPaletteIndex(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < PALETTE.length;
}

export function paletteColor(index: number): PaletteColor {
  if (!isPaletteIndex(index)) throw new Error(`build together: no palette colour ${index}`);
  return PALETTE[index];
}
