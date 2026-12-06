import type { CSSProperties } from "react";
import { cn } from "@/shared/lib/utils";
import { MATERIALS, type Material } from "../building/material";
import { PALETTE } from "../building/palette";
import type { BrickPicture } from "../scene/brick-pictures";
import { SHAPES, type ShapeId } from "../building/shapes";

/** A shape's name for people: "Brick 2×4", "Slope corner inside 2×2". */
export function shapeName(shape: ShapeId): string {
  const words = shape.replace(/-(\d+)x(\d+)/, " $1×$2").split("-").join(" ").split(" ");
  const [kind, ...rest] = words;
  const named = kind === "brick" && rest[0] === "slope" ? rest : words;
  const text = named.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A shape's size in studs as its name gives it ("2×4"), or its footprint where the name has none (the corners). */
export function shapeSize(shape: ShapeId): string {
  const named = /(\d+)x(\d+)/.exec(shape);
  if (named !== null) return `${named[1]}×${named[2]}`;
  const { x, z } = SHAPES[shape];
  return `${z}×${x}`;
}

/** A colour's relative luminance, as WCAG measures it, from its hex. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * What a picture is shown on, for the colour and material it is drawn in: the site's dark surfaces, except under the
 * darkest colours (black, navy, the dark reds, greens and browns), which would vanish into them and get a light grey.
 * A see-through brick's is a checkerboard of two of those shades, as a paint program shows what is transparent, so
 * the squares show through the brick. A glowing brick's is the darkest surface, night, with a halo of its own colour
 * round it.
 */
export function pictureBackdrop(color: number, material: Material): { className: string; style?: CSSProperties } {
  const { hex } = PALETTE[color];
  const dark = luminance(hex) < 0.1;
  if (material === MATERIALS.solid) return { className: dark ? "bg-text-secondary" : "bg-surface-tertiary" };
  if (material === MATERIALS.glowing) return { className: "bg-surface-primary", style: { backgroundImage: `radial-gradient(closest-side, ${hex}, transparent)` } };
  return {
    className: cn(
      "bg-size-[12px_12px]",
      dark
        ? "bg-[repeating-conic-gradient(var(--color-text-secondary)_0_25%,var(--color-text-muted)_0_50%)]"
        : "bg-[repeating-conic-gradient(var(--color-surface-tertiary)_0_25%,var(--color-border-hover)_0_50%)]",
    ),
  };
}

const TAG = "rounded-sm bg-surface-primary/80 px-0.5 text-[0.55rem] leading-tight font-bold text-text-primary sm:text-[0.65rem]";

/**
 * A shape's picture with its size tagged. `stud` is the width of a stud in CSS, so pictures shown with one stud size
 * are at one scale; without it the picture is fitted to its box. The tag sits in the top-left corner, which the
 * three-quarter view leaves empty above a shape's near end, or below the picture where a picture fills its box.
 * Until the pictures are drawn, the tag is shown alone.
 */
export function ShapePicture({ shape, picture, stud, tag = "corner", className }: { shape: ShapeId; picture: BrickPicture | null; stud?: string; tag?: "corner" | "below"; className?: string }) {
  const size: CSSProperties | undefined = picture === null || stud === undefined ? undefined : { width: `calc(${picture.width} * ${stud})` };
  return (
    <span className={cn("flex items-center", tag === "below" ? "flex-col" : "relative items-end justify-center", className)}>
      <span className="flex min-h-0 w-full flex-1 items-end justify-center">
        {picture !== null && (
          // eslint-disable-next-line @next/next/no-img-element -- a data URL drawn in the browser, which next/image can't optimise
          <img src={picture.url} alt="" draggable={false} style={size} className={stud === undefined ? "max-h-full max-w-full object-contain" : "max-w-none"} />
        )}
      </span>
      <span className={cn(TAG, tag === "corner" && "absolute top-0 left-0")}>{shapeSize(shape)}</span>
    </span>
  );
}
