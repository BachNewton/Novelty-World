"use client";

import { Eraser, Hammer, Paintbrush, Pipette, RotateCw, Users } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { ControlGlyph, Prompt } from "@/shared/components/prompts";
import type { Player, RoomStatus } from "@/shared/lib/peer";
import type { InputKind } from "@/shared/lib/input";
import { cn } from "@/shared/lib/utils";
import { BINDINGS, MOUSE, handBinding, type Mode, type Tool } from "../controls";
import { useHand } from "../hand";
import { BRUSH_SIZES, type BrushSize } from "../paint";
import { PALETTE } from "../palette";
import type { Aim } from "../scene/game-view";
import type { BrickPictures } from "../scene/brick-pictures";
import { pictureBackdrop, ShapePicture, shapeName } from "./shape-picture";

/** The pieces drawn over the world: the connection while it isn't connected, the mode, the hotbar, the hand's controls, and who else is here for the menu. */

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

/** The connection, only while it isn't connected: a dot and what is wrong. Connected, it shows nothing. */
export function ConnectionStatus({ status }: { status: RoomStatus }) {
  if (status === "connected") return null;
  const { label, dot } = STATUS[status];
  return (
    <span data-testid="connection" role="status" className={cn(PANEL, "flex items-center gap-1.5 px-2 py-1 text-xs font-semibold")}>
      <span className={cn("size-2.5 shrink-0 rounded-full", dot)} />
      {label}
    </span>
  );
}

/** Who else is in the world: how many, and their names. */
export function OthersHere({ players, selfId }: { players: readonly Player[]; selfId: string | null }) {
  const others = players.filter((p) => p.peerId !== selfId);
  return (
    <div data-testid="players" title={others.map((p) => p.name).join(", ")} aria-label={`${others.length} others here`} className="flex flex-wrap items-center gap-1.5 text-sm text-text-secondary">
      <span className="flex items-center gap-1 font-semibold">
        <Users className="size-4" aria-hidden />
        {others.length}
      </span>
      {others.map((p) => (
        <span key={p.peerId} className="rounded-full bg-surface-tertiary px-2 py-0.5 text-text-primary">
          {p.name}
        </span>
      ))}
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
 * the turn, which touch has a button of its own for. A slot is picked by its number key, the wheel in Play mode,
 * the d-pad, or a click or tap.
 */
export function Hotbar({ input, pictures, onPicker, onTurn }: { input: InputKind; pictures: BrickPictures | null; onPicker: () => void; onTurn: () => void }) {
  const { slots, slot, color, turn, selectSlot } = useHand();
  const hex = PALETTE[color].hex;
  const drawn = useMemo(() => slots.map((shape) => pictures?.picture(shape, color) ?? null), [pictures, slots, color]);
  const backdrop = pictureBackdrop(color);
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
            className={cn("relative h-10 w-8 rounded-md border-2 p-0.5 sm:h-13 sm:w-11", backdrop, i === slot ? "border-brand-orange" : "border-transparent")}
          >
            <ShapePicture shape={shape} picture={drawn[i]} tag="below" className="size-full" />
            {input === "keyboard-mouse" && <span className="absolute top-0 left-0 rounded-sm bg-surface-primary/80 px-0.5 text-[0.6rem] leading-tight font-bold text-text-secondary">{i + 1}</span>}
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

/**
 * Placing (or, with Design's brush in hand, painting) and removing on the input in use, each dimmed while there is
 * nothing for it to do, and in Design mode how its camera turns, slides and zooms.
 */
export function HandPrompts({ input, mode, aim }: { input: InputKind; mode: Mode; aim: Aim }) {
  const tool = useHand((s) => s.tool);
  const brush = useHand((s) => s.brush);
  if (input === "touch") return null;
  const glyph = (action: "place" | "remove" | "paint") =>
    input === "pad" ? <Prompt binding={handBinding(action, mode)} input={input} /> : <ControlGlyph control={{ mouse: MOUSE[action] }} />;
  const painting = mode === "design" && tool === "paint";
  return (
    <div className={cn(PANEL, "flex items-center gap-4 px-3 py-1 text-sm")}>
      {painting ? (
        <>
          <Hint control={glyph("paint")} active={aim.brush}>
            <Paintbrush className="size-4" aria-label="Paint" />
          </Hint>
          <span className="flex items-center gap-1.5">
            {input === "pad" ? (
              <Prompt binding={BINDINGS.brushSize} input={input} />
            ) : (
              <>
                <Prompt binding={BINDINGS.smallerBrush} input={input} />
                <Prompt binding={BINDINGS.largerBrush} input={input} />
              </>
            )}
            <span aria-label={`Brush ${brush} by ${brush}`}>
              {brush}×{brush}
            </span>
          </span>
        </>
      ) : (
        <Hint control={glyph("place")} active={aim.ghost}>
          Place
        </Hint>
      )}
      <Hint control={glyph("remove")} active={aim.brick}>
        Remove
      </Hint>
      <Hint control={<Prompt binding={BINDINGS.eyedropper} input={input} />} active={aim.brick || aim.ground}>
        <Pipette className="size-4" aria-label="Take its brick" />
      </Hint>
      {mode === "design" && input === "pad" && (
        <Hint control={<Prompt binding={BINDINGS.brush} input={input} />} active>
          <Paintbrush className="size-4" aria-label={painting ? "Put the brush down" : "Take up the brush"} />
        </Hint>
      )}
      {mode === "design" && input === "pad" && (
        <span className="flex items-center gap-1.5">
          <Prompt binding={BINDINGS.zoomOut} input={input} />
          <Prompt binding={BINDINGS.zoomIn} input={input} />
          Zoom
        </span>
      )}
      {mode === "design" && input === "keyboard-mouse" && (
        <span className="flex items-center gap-1.5 text-text-secondary">
          <ControlGlyph control={{ mouse: "right" }} /> drag to orbit · middle drag to slide · wheel or <Prompt binding={BINDINGS.zoomIn} input={input} />
          <Prompt binding={BINDINGS.zoomOut} input={input} /> to zoom
        </span>
      )}
    </div>
  );
}

const TOOLS: { tool: Tool; label: string; icon: ReactNode }[] = [
  { tool: "place", label: "Place", icon: <Hammer className="size-5" /> },
  { tool: "remove", label: "Remove", icon: <Eraser className="size-5" /> },
  { tool: "eyedropper", label: "Take a brick's shape and colour, or the ground's colour", icon: <Pipette className="size-5" /> },
  { tool: "paint", label: "Paint the ground", icon: <Paintbrush className="size-5" /> },
];

/** How big each brush size's square is drawn in its button, in px: growing with the size, as far as a button allows. */
const SIZE_SWATCH: Record<BrushSize, number> = { 1: 4, 2: 6, 4: 8, 8: 11, 16: 14, 32: 17, 64: 20 };

/**
 * Design mode's tools for the left click, for a builder without a right or middle button, and, with the brush in
 * hand, its seven sizes beside them, each a square as big as its size, in the colour it paints.
 */
export function DesignTools({ input }: { input: InputKind }) {
  const tool = useHand((s) => s.tool);
  const setTool = useHand((s) => s.setTool);
  const brush = useHand((s) => s.brush);
  const setBrush = useHand((s) => s.setBrush);
  const hex = PALETTE[useHand((s) => s.color)].hex;
  return (
    <div className="flex items-center gap-2">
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
            className={cn("relative flex items-center gap-1 rounded-md p-1.5", t.tool === tool ? "bg-brand-orange text-surface-primary" : "text-text-secondary hover:text-text-primary")}
          >
            {t.icon}
            {t.tool === "paint" && <Prompt binding={BINDINGS.brush} input={input} className="absolute -right-1 -bottom-1 text-[0.5rem]" />}
          </button>
        ))}
      </div>
      {tool === "paint" && (
        <div role="radiogroup" aria-label="Brush size" className={cn(PANEL, "pointer-events-auto flex flex-col items-center gap-1 p-1")}>
          <Prompt binding={BINDINGS.largerBrush} input={input} className="text-xs" />
          {[...BRUSH_SIZES].reverse().map((size) => (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={size === brush}
              aria-label={`Brush ${size} by ${size}`}
              title={`${size}×${size}`}
              onClick={() => setBrush(size)}
              className={cn("flex size-8 items-center justify-center rounded-md border-2", size === brush ? "border-brand-orange" : "border-transparent hover:border-border-default")}
            >
              <span className="block border border-text-primary" style={{ width: SIZE_SWATCH[size], height: SIZE_SWATCH[size], backgroundColor: hex }} />
            </button>
          ))}
          <Prompt binding={BINDINGS.smallerBrush} input={input} className="text-xs" />
        </div>
      )}
    </div>
  );
}
