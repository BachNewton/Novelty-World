"use client";

import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils";

/**
 * A setting that is on or off, as a row of a settings screen: its icon and name, and a switch at the end. The whole
 * row is the switch, so a click, a tap or a pad's A anywhere on it flips it.
 */
export function ToggleRow({
  icon: Icon,
  label,
  on,
  onToggle,
  padStart = false,
}: {
  icon: LucideIcon;
  label: string;
  on: boolean;
  onToggle: () => void;
  /** The row a screen's focus starts on with a pad. */
  padStart?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-pad-start={padStart ? "" : undefined}
      onClick={onToggle}
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-2 text-left text-sm font-semibold text-text-primary hover:bg-surface-elevated"
    >
      <span className="flex items-center gap-1.5">
        <Icon aria-hidden className="size-4" />
        {label}
      </span>
      <span aria-hidden className={cn("flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors", on ? "bg-brand-orange" : "bg-surface-elevated")}>
        <span className={cn("size-5 rounded-full transition-transform", on ? "translate-x-5 bg-surface-primary" : "bg-text-secondary")} />
      </span>
    </button>
  );
}
