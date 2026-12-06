"use client";

import { useMemo, useRef } from "react";
import { X } from "lucide-react";
import { PadHints } from "@/shared/components/pad-hints";
import { Prompt } from "@/shared/components/prompts";
import { usePadNavigation } from "@/shared/lib/gamepad";
import type { InputKind } from "@/shared/lib/input";
import { cn } from "@/shared/lib/utils";
import { BINDINGS } from "../input/controls";
import { SHAPE_IDS, useHand } from "../kept/hand";
import { MATERIAL_NAMES, MATERIAL_ORDER } from "../building/material";
import { FAMILIES, PALETTE } from "../building/palette";
import type { BrickPictures } from "../scene/brick-pictures";
import { brickColumns, SHAPES, type ShapeId } from "../building/shapes";
import { pictureBackdrop, ShapePicture, shapeName } from "./shape-picture";

/** The shape each material is shown by in the picker's switch. */
const MATERIAL_SHAPE: ShapeId = "brick-2x2";

/** How many stud columns a shape stands on: a corner stands on three of its four. */
const area = (shape: ShapeId) => brickColumns({ shape, turn: 0, x: 0, y: 0, z: 0 }).length;
const length = (shape: ShapeId) => Math.max(SHAPES[shape].x, SHAPES[shape].z);

/** The shapes by kind, each kind from small to large: by the studs it stands on, then by its length. */
const GROUPS = (
  [
    ["Bricks", (shape: ShapeId) => shape.startsWith("brick-") && !shape.includes("slope")],
    ["Plates", (shape: ShapeId) => shape.startsWith("plate-")],
    ["Slopes", (shape: ShapeId) => shape.includes("slope")],
  ] as const
).map(([name, holds]) => ({ name, shapes: SHAPE_IDS.filter(holds).sort((a, b) => area(a) - area(b) || length(a) - length(b)) }));

/**
 * Every shape, every colour and every material at once: a shape goes into the held hotbar slot, a colour and a
 * material are the ones held. Every shape's picture is shown at one stud size, so they compare as the bricks do, in
 * the colour and material held; each material is shown by a brick of it in the colour held.
 */
export function Picker({ input, pictures, onClose }: { input: InputKind; pictures: BrickPictures | null; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  usePadNavigation(root, { reveal: input === "pad" });
  const { slots, slot, color, material, holdShape, setColor, setMaterial } = useHand();
  const held = slots[slot];
  const backdrop = pictureBackdrop(color, material);
  const drawn = useMemo(() => new Map(SHAPE_IDS.map((shape) => [shape, pictures?.picture(shape, color, material) ?? null])), [pictures, color, material]);
  const materials = useMemo(() => MATERIAL_ORDER.map((kind) => ({ kind, picture: pictures?.picture(MATERIAL_SHAPE, color, kind) ?? null })), [pictures, color]);

  return (
    // On a phone the dialog starts below the frame meter, which holds the top-right corner over every overlay.
    <div ref={root} className="absolute inset-0 z-20 flex items-center justify-center bg-surface-primary/60 p-2 max-sm:pt-14" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Bricks and colours"
        className="flex max-h-full w-full max-w-3xl flex-col gap-3 overflow-y-auto [--stud:12px] sm:[--stud:min(20px,1.9dvh)] lg:max-w-6xl rounded-lg border border-border-default bg-surface-secondary p-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-text-primary">Shapes</h2>
          <button type="button" data-pad-back="" aria-label="Close" onClick={onClose} className="flex items-center gap-1 rounded-md p-1 text-text-secondary hover:text-text-primary">
            <Prompt binding={BINDINGS.picker} input={input} />
            <X className="size-5" />
          </button>
        </div>
        {GROUPS.map((group) => (
          <section key={group.name} className="flex flex-col gap-1">
            <h3 className="text-sm text-text-secondary">{group.name}</h3>
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={group.name}>
              {group.shapes.map((shape) => (
                <button
                  key={shape}
                  type="button"
                  role="radio"
                  aria-checked={shape === held}
                  aria-label={shapeName(shape)}
                  title={shapeName(shape)}
                  data-pad-start={shape === held ? "" : undefined}
                  onClick={() => holdShape(shape)}
                  style={backdrop.style}
                  className={cn(
                    "relative flex min-h-10 min-w-10 rounded-md border-2 p-1 pt-3.5 sm:min-h-12 sm:pt-4",
                    backdrop.className,
                    shape === held ? "border-brand-orange" : "border-transparent hover:border-border-hover",
                  )}
                >
                  <ShapePicture shape={shape} picture={drawn.get(shape) ?? null} stud="var(--stud)" className="static size-full" />
                </button>
              ))}
            </div>
          </section>
        ))}
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-text-primary">Colours</h2>
          <div className="flex items-center gap-1">
            <Prompt binding={BINDINGS.material} input={input} />
            <div className="flex gap-1" role="radiogroup" aria-label="Material">
              {materials.map(({ kind, picture }) => (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={kind === material}
                  aria-label={MATERIAL_NAMES[kind]}
                  title={MATERIAL_NAMES[kind]}
                  onClick={() => setMaterial(kind)}
                  style={pictureBackdrop(color, kind).style}
                  className={cn("flex h-11 w-12 items-center justify-center rounded-md border-2 p-1", pictureBackdrop(color, kind).className, kind === material ? "border-brand-orange" : "border-transparent hover:border-border-hover")}
                >
                  {picture !== null && (
                    // eslint-disable-next-line @next/next/no-img-element -- a data URL drawn in the browser, which next/image can't optimise
                    <img src={picture.url} alt="" draggable={false} className="max-h-full max-w-full object-contain" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colours">
          {FAMILIES.map((family) => (
            <div key={family} className="flex gap-0.5" aria-label={family}>
              {PALETTE.map((c, index) =>
                c.family !== family ? null : (
                  <button
                    key={c.name}
                    type="button"
                    role="radio"
                    aria-checked={index === color}
                    aria-label={c.name}
                    title={c.name}
                    onClick={() => setColor(index)}
                    className={cn("size-8 rounded-sm border-2", index === color ? "border-text-primary" : "border-transparent")}
                    style={{ backgroundColor: c.hex }}
                  />
                ),
              )}
            </div>
          ))}
        </div>
        <PadHints hints={[["A", "Choose"], ["B", "Close"]]} />
      </div>
    </div>
  );
}
