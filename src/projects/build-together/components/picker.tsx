"use client";

import { useRef } from "react";
import { X } from "lucide-react";
import { PadHints } from "@/shared/components/pad-hints";
import { Prompt } from "@/shared/components/prompts";
import { usePadNavigation } from "@/shared/lib/gamepad";
import type { InputKind } from "@/shared/lib/input";
import { cn } from "@/shared/lib/utils";
import { BINDINGS } from "../controls";
import { SHAPE_IDS, useHand } from "../hand";
import { FAMILIES, PALETTE } from "../palette";
import { ShapeIcon, shapeName } from "./shape-icon";

/** Every shape and every colour at once: a shape goes into the held hotbar slot, a colour is the one held. */
export function Picker({ input, onClose }: { input: InputKind; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  usePadNavigation(root, { reveal: input === "pad" });
  const { slots, slot, color, holdShape, setColor } = useHand();
  const held = slots[slot];
  const hex = PALETTE[color].hex;

  return (
    <div ref={root} className="absolute inset-0 z-20 flex items-center justify-center bg-surface-primary/60 p-2" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Bricks and colours"
        className="flex max-h-full w-full max-w-xl flex-col gap-3 overflow-y-auto rounded-lg border border-border-default bg-surface-secondary p-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-text-primary">Bricks</h2>
          <button type="button" data-pad-back="" aria-label="Close" onClick={onClose} className="flex items-center gap-1 rounded-md p-1 text-text-secondary hover:text-text-primary">
            <Prompt binding={BINDINGS.picker} input={input} />
            <X className="size-5" />
          </button>
        </div>
        <div className="grid grid-cols-6 gap-1 sm:grid-cols-8" role="radiogroup" aria-label="Shapes">
          {SHAPE_IDS.map((shape) => (
            <button
              key={shape}
              type="button"
              role="radio"
              aria-checked={shape === held}
              aria-label={shapeName(shape)}
              title={shapeName(shape)}
              data-pad-start={shape === held ? "" : undefined}
              onClick={() => holdShape(shape)}
              className={cn(
                "flex aspect-square items-center justify-center rounded-md border-2 bg-surface-tertiary p-1 text-text-primary",
                shape === held ? "border-brand-orange" : "border-transparent hover:border-border-hover",
              )}
            >
              <ShapeIcon shape={shape} color={hex} className="size-full" />
            </button>
          ))}
        </div>
        <h2 className="font-semibold text-text-primary">Colours</h2>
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
