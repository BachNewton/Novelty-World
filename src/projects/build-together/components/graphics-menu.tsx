"use client";

import { useRef } from "react";
import { ArrowLeft, Eye, Lightbulb, SunDim } from "lucide-react";
import { PadHints } from "@/shared/components/pad-hints";
import { Button } from "@/shared/components/ui/button";
import { usePadNavigation } from "@/shared/lib/gamepad";
import type { InputKind } from "@/shared/lib/input";
import { useGraphics } from "../kept/graphics";
import { ToggleRow } from "./toggle-row";
import { VIEW_DISTANCE } from "../world/view";

/** The graphics settings, a row each, kept on this device and applied as they change; back leads to the menu. */
export function GraphicsMenu({ input, onBack }: { input: InputKind; onBack: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  usePadNavigation(root, { reveal: input === "pad" });
  return (
    <div ref={root} className="absolute inset-0 z-20 flex items-center justify-center bg-surface-primary/60 p-4">
      <div role="dialog" aria-label="Graphics" className="flex w-80 max-w-full flex-col gap-4 rounded-lg border border-border-default bg-surface-secondary p-4">
        <h2 className="text-lg font-bold text-text-primary">Graphics</h2>
        <ViewDistance />
        <ColouredShadows />
        <GlowLight />
        <Button variant="secondary" data-pad-back="" onClick={onBack}>
          <ArrowLeft aria-hidden className="mr-2 size-4" />
          Back
        </Button>
        <PadHints hints={[["B", "Back"]]} />
      </div>
    </div>
  );
}

/** How far the world is loaded and drawn. */
function ViewDistance() {
  const viewDistance = useGraphics((s) => s.viewDistance);
  const setViewDistance = useGraphics((s) => s.setViewDistance);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="view-distance" className="flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-1.5 font-semibold text-text-primary">
          <Eye aria-hidden className="size-4" />
          View distance
        </span>
        <span className="text-text-primary tabular-nums">
          {viewDistance} <span className="text-text-secondary">studs</span>
        </span>
      </label>
      <input
        id="view-distance"
        type="range"
        data-pad-start=""
        min={VIEW_DISTANCE.min}
        max={VIEW_DISTANCE.max}
        step={VIEW_DISTANCE.step}
        value={viewDistance}
        aria-valuetext={`${viewDistance} studs`}
        onChange={(event) => setViewDistance(Number(event.target.value))}
        className="h-6 w-full cursor-pointer accent-brand-orange"
      />
    </div>
  );
}

/** Whether sunlight through see-through bricks takes their colour; off, it passes them and they cast no shadow. */
function ColouredShadows() {
  const on = useGraphics((s) => s.colouredShadows);
  const setColouredShadows = useGraphics((s) => s.setColouredShadows);
  return <ToggleRow icon={SunDim} label="Coloured glass shadows" on={on} onToggle={() => setColouredShadows(!on)} />;
}

/** Whether glowing bricks light what is round them; off, they still look lit, and the light is worked out not at all. */
function GlowLight() {
  const on = useGraphics((s) => s.glowLight);
  const setGlowLight = useGraphics((s) => s.setGlowLight);
  return <ToggleRow icon={Lightbulb} label="Light from glowing bricks" on={on} onToggle={() => setGlowLight(!on)} />;
}
