"use client";

import { useRef } from "react";
import { ArrowLeft, Eye, Gauge, SunDim } from "lucide-react";
import { PadHints } from "@/shared/components/pad-hints";
import { Button } from "@/shared/components/ui/button";
import { usePadNavigation } from "@/shared/lib/gamepad";
import { cn } from "@/shared/lib/utils";
import type { InputKind } from "@/shared/lib/input";
import { useGraphics } from "../graphics";
import { VIEW_DISTANCE } from "../view";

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
        <Button variant="secondary" data-pad-back="" onClick={onBack}>
          <ArrowLeft aria-hidden className="size-4" />
          Back
        </Button>
        <PadHints hints={[["B", "Back"]]} />
      </div>
    </div>
  );
}

/** How far the world is loaded and drawn, and under it what that costs, which grows with its square. */
function ViewDistance() {
  const viewDistance = useGraphics((s) => s.viewDistance);
  const setViewDistance = useGraphics((s) => s.setViewDistance);
  const cost = Math.round((viewDistance / VIEW_DISTANCE.max) ** 2 * 100);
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
      <div title="Farther costs more: the bricks drawn grow with its square" className="flex items-center gap-1.5 text-text-secondary">
        <Gauge aria-hidden className="size-4 shrink-0" />
        <div role="meter" aria-label="What it costs" aria-valuemin={0} aria-valuemax={100} aria-valuenow={cost} className="h-1.5 grow overflow-hidden rounded-full bg-surface-tertiary">
          <div className="h-full rounded-full bg-brand-orange" style={{ width: `${cost}%` }} />
        </div>
      </div>
    </div>
  );
}

/** Whether sunlight through see-through bricks takes their colour; off, it passes them and they cast no shadow. */
function ColouredShadows() {
  const on = useGraphics((s) => s.colouredShadows);
  const setColouredShadows = useGraphics((s) => s.setColouredShadows);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title="Sunlight through see-through bricks takes their colour, red glass casting red light. Off, it passes them, and they cast no shadow."
      onClick={() => setColouredShadows(!on)}
      className="flex items-center justify-between gap-2 rounded-md text-sm"
    >
      <span className="flex items-center gap-1.5 font-semibold text-text-primary">
        <SunDim aria-hidden className="size-4" />
        Coloured glass shadows
      </span>
      <span className={cn("flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors", on ? "bg-brand-orange" : "bg-surface-tertiary")}>
        <span className={cn("size-5 rounded-full bg-text-primary transition-transform", on && "translate-x-5")} />
      </span>
    </button>
  );
}
