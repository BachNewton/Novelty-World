"use client";

import { ArrowLeft, Eraser, Hammer, Pipette, RotateCw, Users } from "lucide-react";
import type { ReactNode } from "react";
import { ControlGlyph, Prompt } from "@/shared/components/prompts";
import type { Player, RoomStatus } from "@/shared/lib/peer";
import type { InputKind } from "@/shared/lib/input";
import { cn } from "@/shared/lib/utils";
import { BINDINGS, MOUSE, type Mode, type Tool } from "../controls";
import { useHand } from "../hand";
import { PALETTE } from "../palette";
import { ShapeIcon, shapeName } from "./shape-icon";

/** The pieces drawn over the world: where you are and who is here, the mode, the hotbar, and the hand's controls. */

const PANEL = "rounded-lg bg-surface-primary/75 text-text-primary backdrop-blur-sm";

const STATUS: Record<RoomStatus, { label: string; dot: string }> = {
  idle: { label: "Connecting", dot: "bg-brand-orange" },
  connecting: { label: "Connecting", dot: "bg-brand-orange" },
  connected: { label: "Connected", dot: "bg-brand-green" },
  reconnecting: { label: "Reconnecting", dot: "bg-brand-orange" },
  offline: { label: "Offline", dot: "bg-brand-pink" },
  "not-found": { label: "Not found", dot: "bg-brand-pink" },
  disconnected: { label: "Disconnected", dot: "bg-brand-pink" },
};

/** The world's name, the connection (a dot, and words while it isn't connected), and who else is here. */
export function StatusBar({ name, status, players, selfId, onLeave }: { name: string; status: RoomStatus; players: readonly Player[]; selfId: string | null; onLeave: () => void }) {
  const { label, dot } = STATUS[status];
  const others = players.filter((p) => p.peerId !== selfId);
  return (
    <div className={cn(PANEL, "pointer-events-auto flex max-w-[calc(100vw-7rem)] items-center gap-2 py-1 pr-3 pl-1 text-sm")}>
      <button type="button" aria-label="Leave the world" title="Leave the world" onClick={onLeave} className="rounded-md p-1 text-text-secondary hover:bg-surface-elevated hover:text-text-primary">
        <ArrowLeft className="size-5" />
      </button>
      <span className="truncate font-semibold">{name}</span>
      <span data-testid="connection" role="status" aria-label={label} title={label} className="flex items-center gap-1 text-xs text-text-secondary">
        <span className={cn("size-2.5 shrink-0 rounded-full", dot)} />
        {status !== "connected" && label}
      </span>
      {others.length > 0 && (
        <span data-testid="players" title={others.map((p) => p.name).join(", ")} aria-label={`${others.length} others here`} className="flex items-center gap-1 text-xs text-text-secondary">
          <Users className="size-4" aria-hidden />
          {others.length}
        </span>
      )}
    </div>
  );
}

/** Play and Design side by side, the one in use lit; its control switches between them. */
export function ModeSwitch({ mode, input, onSwitch }: { mode: Mode; input: InputKind; onSwitch: () => void }) {
  return (
    <button type="button" onClick={onSwitch} aria-label={mode === "play" ? "Switch to Design mode" : "Switch to Play mode"} className={cn(PANEL, "pointer-events-auto flex items-center gap-1 p-1 text-sm font-semibold")}>
      <Prompt binding={BINDINGS.mode} input={input} className="mx-1" />
      {(["play", "design"] as const).map((m) => (
        <span key={m} className={cn("rounded-md px-2 py-0.5", m === mode ? "bg-brand-orange text-surface-primary" : "text-text-secondary")}>
          {m === "play" ? "Play" : "Design"}
        </span>
      ))}
    </button>
  );
}

/**
 * The hotbar: the shapes at hand in the colour held, the held one lit, then the colour (which opens the picker) and
 * the turn, which touch has a button of its own for. A slot is picked by its number key, the wheel or the d-pad, or
 * a click or tap.
 */
export function Hotbar({ input, onPicker, onTurn }: { input: InputKind; onPicker: () => void; onTurn: () => void }) {
  const { slots, slot, color, turn, selectSlot } = useHand();
  const hex = PALETTE[color].hex;
  return (
    <div className={cn(PANEL, "pointer-events-auto flex items-center gap-1 p-1")}>
      {input === "pad" && <ControlGlyph control={{ pad: "DpadUpDown" }} className="mx-0.5 text-sm" />}
      <div role="radiogroup" aria-label="Hotbar" className="flex gap-0.5">
        {slots.map((shape, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={i === slot}
            aria-label={shapeName(shape)}
            title={shapeName(shape)}
            onClick={() => selectSlot(i)}
            className={cn("relative size-8 rounded-md border-2 p-0.5 sm:size-11", i === slot ? "border-brand-orange bg-surface-elevated" : "border-transparent")}
          >
            <ShapeIcon shape={shape} color={hex} className="size-full text-text-primary" />
            {input === "keyboard-mouse" && <span className="absolute top-0 left-0.5 text-[0.6rem] font-bold text-text-secondary">{i + 1}</span>}
          </button>
        ))}
      </div>
      <button type="button" onClick={onPicker} aria-label={`Colour: ${PALETTE[color].name}. Choose a brick and colour`} title="Bricks and colours" className="flex items-center gap-1 rounded-md px-1">
        <span className="size-7 rounded-md border-2 border-text-primary sm:size-9" style={{ backgroundColor: hex }} />
        <Prompt binding={BINDINGS.picker} input={input} className="text-sm" />
      </button>
      {input !== "touch" && (
      <button type="button" onClick={onTurn} aria-label={`Turn the brick (now ${turn * 90}°)`} title="Turn" className="flex items-center gap-1 rounded-md px-1 text-text-secondary hover:text-text-primary">
        <RotateCw className="size-6" style={{ transform: `rotate(${-turn * 90}deg)` }} />
        <Prompt binding={BINDINGS.turn} input={input} className="text-sm" />
      </button>
      )}
    </div>
  );
}

function Hint({ control, active, children }: { control: ReactNode; active: boolean; children: ReactNode }) {
  return <span className={cn("flex items-center gap-1.5", !active && "opacity-40")}>{control}{children}</span>;
}

/** Placing and removing on the input in use, each dimmed while there is nothing for it to do. */
export function HandPrompts({ input, mode, aim }: { input: InputKind; mode: Mode; aim: { brick: boolean; ghost: boolean } }) {
  if (input === "touch") return null;
  const glyph = (action: "place" | "remove") =>
    input === "pad" ? <Prompt binding={BINDINGS[action]} input={input} /> : <ControlGlyph control={{ mouse: MOUSE[action] }} />;
  return (
    <div className={cn(PANEL, "flex items-center gap-4 px-3 py-1 text-sm")}>
      <Hint control={glyph("place")} active={aim.ghost}>
        Place
      </Hint>
      <Hint control={glyph("remove")} active={aim.brick}>
        Remove
      </Hint>
      <Hint control={<Prompt binding={BINDINGS.eyedropper} input={input} />} active={aim.brick}>
        <Pipette className="size-4" aria-label="Take its brick" />
      </Hint>
      {mode === "design" && input === "pad" && (
        <span className="flex items-center gap-1.5">
          <Prompt binding={BINDINGS.sink} input={input} />
          <Prompt binding={BINDINGS.rise} input={input} />
          Down / up
        </span>
      )}
      {mode === "design" && input === "keyboard-mouse" && (
        <span className="flex items-center gap-1.5 text-text-secondary">
          <ControlGlyph control={{ mouse: "right" }} /> drag to look · <Prompt binding={BINDINGS.rise} input={input} />
          <Prompt binding={BINDINGS.sink} input={input} /> up / down
        </span>
      )}
    </div>
  );
}

const TOOLS: { tool: Tool; label: string; icon: ReactNode }[] = [
  { tool: "place", label: "Place", icon: <Hammer className="size-5" /> },
  { tool: "remove", label: "Remove", icon: <Eraser className="size-5" /> },
  { tool: "eyedropper", label: "Take a brick's shape and colour", icon: <Pipette className="size-5" /> },
];

/** Design mode's tools for the left click, for a builder without a right or middle button. */
export function DesignTools() {
  const tool = useHand((s) => s.tool);
  const setTool = useHand((s) => s.setTool);
  return (
    <div role="radiogroup" aria-label="Left click" className={cn(PANEL, "pointer-events-auto flex flex-col gap-1 p-1")}>
      {TOOLS.map((t) => (
        <button
          key={t.tool}
          type="button"
          role="radio"
          aria-checked={t.tool === tool}
          aria-label={t.label}
          title={t.label}
          onClick={() => setTool(t.tool)}
          className={cn("flex items-center gap-1 rounded-md p-1.5", t.tool === tool ? "bg-brand-orange text-surface-primary" : "text-text-secondary hover:text-text-primary")}
        >
          {t.icon}
        </button>
      ))}
    </div>
  );
}
