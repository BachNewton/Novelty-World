"use client";

import { useRef } from "react";
import { Bug, Gauge, Grid3x3, Layers, SquareDashed, Sun, X, type LucideIcon } from "lucide-react";
import { PadHints } from "@/shared/components/pad-hints";
import { Button } from "@/shared/components/ui/button";
import { usePadNavigation } from "@/shared/lib/gamepad";
import type { InputKind } from "@/shared/lib/input";
import { useDebug, type DebugOverlay } from "../kept/debug";
import { ToggleRow } from "./toggle-row";

const ROWS: readonly { overlay: DebugOverlay; icon: LucideIcon; label: string }[] = [
  { overlay: "shadowBoxes", icon: SquareDashed, label: "Shadow boxes" },
  { overlay: "sunDirection", icon: Sun, label: "Sun direction" },
  { overlay: "groundBands", icon: Layers, label: "Ground hand-overs" },
  { overlay: "chunks", icon: Grid3x3, label: "Chunks" },
  { overlay: "frameMeter", icon: Gauge, label: "Frame meter" },
];

/** The debugging overlays, a switch each, kept on this device and drawn as they are switched. */
export function DebugMenu({ input, onClose }: { input: InputKind; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  usePadNavigation(root, { reveal: input === "pad" });
  const shown = useDebug();
  return (
    <div ref={root} className="absolute inset-0 z-20 flex items-center justify-center bg-surface-primary/60 p-4">
      <div role="dialog" aria-label="Debug" className="flex w-80 max-w-full flex-col gap-2 rounded-lg border border-border-default bg-surface-secondary p-4">
        <h2 className="flex items-center gap-2 text-lg font-bold text-text-primary">
          <Bug aria-hidden className="size-5" />
          Debug
        </h2>
        <div className="flex flex-col">
          {ROWS.map(({ overlay, icon, label }, i) => (
            <ToggleRow key={overlay} icon={icon} label={label} on={shown[overlay]} onToggle={() => shown.toggle(overlay)} padStart={i === 0} />
          ))}
        </div>
        <Button variant="secondary" data-pad-back="" onClick={onClose}>
          <X aria-hidden className="mr-2 size-4" />
          Close
        </Button>
        <PadHints hints={[["A", "Switch"], ["B", "Back"]]} />
      </div>
    </div>
  );
}
