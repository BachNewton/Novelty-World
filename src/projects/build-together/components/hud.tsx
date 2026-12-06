"use client";

import { Eraser, Hammer, Hand, HandGrab, LayoutGrid, PaintBucket, Paintbrush, PersonStanding, Pipette, RotateCw, Users, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { ControlGlyph, Prompt } from "@/shared/components/prompts";
import type { Player, RoomStatus } from "@/shared/lib/peer";
import type { InputKind } from "@/shared/lib/input";
import { cn } from "@/shared/lib/utils";
import { BINDINGS, MOUSE, SLOT_LABELS, type Mode, type Tool } from "../input/controls";
import { useHand } from "../kept/hand";
import { BRUSH_SIZES, type BrushSize } from "../building/paint";
import { COLOR_GRID, COLOR_GRID_COLUMNS } from "../building/color-grid";
import { PALETTE } from "../building/palette";
import type { Aim } from "../scene/game-view";
import type { BrickPictures } from "../scene/brick-pictures";
import { pictureBackdrop, ShapePicture, shapeName } from "./shape-picture";

/** The pieces drawn over the world: the connection while it isn't connected, the mode, the hotbar, the hand's controls, the palette's grid while the colour steps, and who else is here for the menu. */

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

/** Everyone in the world, the player first: how many, and their names. */
export function PlayersHere({ players, selfId, selfName }: { players: readonly Player[]; selfId: string | null; selfName: string }) {
  const others = players.filter((p) => p.peerId !== selfId);
  const names = [selfName, ...others.map((p) => p.name)];
  return (
    <div data-testid="players" title={names.join(", ")} aria-label={`${names.length} here`} className="flex flex-wrap items-center gap-1.5 text-sm text-text-secondary">
      <span className="flex items-center gap-1 font-semibold">
        <Users className="size-4" aria-hidden />
        {names.length}
      </span>
      <span className="rounded-full border border-brand-orange bg-surface-tertiary px-2 py-0.5 text-text-primary">{selfName}</span>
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

/** A hotbar slot's width and the gap between slots, in CSS pixels: a comfortable touch target. */
const SLOT_PX = 44;
const SLOT_GAP_PX = 2;

/**
 * The slots shown when only `room` fit: the first ones in order, the held one standing in for the last of them when
 * it lies beyond, so the brick in hand is always seen.
 */
function shownSlots(room: number, total: number, held: number | null): number[] {
  const shown = Array.from({ length: Math.min(room, total) }, (_, i) => i);
  if (held !== null && held >= shown.length && shown.length > 0) shown[shown.length - 1] = held;
  return shown;
}

/**
 * How many slots fit beside the rest of the hotbar in the width it has, measured as it lays out and again whenever
 * that width changes. The first measurement is applied before the first paint, so the hotbar never shows a count it
 * then takes back.
 */
function useSlotRoom(total: number): { space: RefObject<HTMLDivElement | null>; panel: RefObject<HTMLDivElement | null>; row: RefObject<HTMLDivElement | null>; room: number } {
  const space = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(total);
  useLayoutEffect(() => {
    const [spaceEl, panelEl, rowEl] = [space.current, panel.current, row.current];
    if (spaceEl === null || panelEl === null || rowEl === null) return;
    const observer = new ResizeObserver(() => {
      // Everything but the slots: the open hand, the picker's button, the prompts and the panel's padding.
      const rest = panelEl.offsetWidth - rowEl.offsetWidth;
      const fit = Math.floor((spaceEl.clientWidth - rest + SLOT_GAP_PX) / (SLOT_PX + SLOT_GAP_PX));
      // Observers report after layout and before paint: flushing here draws the count in that same frame.
      flushSync(() => setRoom(Math.max(1, Math.min(total, fit))));
    });
    observer.observe(spaceEl);
    observer.observe(panelEl);
    return () => observer.disconnect();
  }, [total]);
  return { space, panel, row, room };
}

/**
 * The hotbar: in Play mode the open hand, holding nothing, then the shapes at hand in the colour and material held, the held one
 * lit, then the button that opens the picker. A slot is picked by its key along the keyboard's top row, 1 to 9, 0, -
 * and = (the open hand by X), the wheel in Play mode, the d-pad, or a click or tap. Every slot is a full touch target,
 * and as many show as fit the width there is, the first in order; the picker reaches every shape.
 */
export function Hotbar({ input, mode, pictures, onPicker }: { input: InputKind; mode: Mode; pictures: BrickPictures | null; onPicker: () => void }) {
  const { slots, slot, open, color, material, selectSlot, openHand } = useHand();
  const drawn = useMemo(() => slots.map((shape) => pictures?.picture(shape, color, material) ?? null), [pictures, slots, color, material]);
  const backdrop = pictureBackdrop(color, material);
  const { space, panel, row, room } = useSlotRoom(slots.length);
  return (
    <div ref={space} className="flex w-full justify-center">
      <div ref={panel} className={cn(PANEL, "pointer-events-auto flex items-center gap-1 p-1")}>
        {input === "pad" && <ControlGlyph control={{ pad: BINDINGS.shape.pad }} className="mx-0.5 text-sm" />}
        <div role="radiogroup" aria-label="Hotbar" className="flex items-center gap-0.5">
          {mode === "play" && (
            <button
              type="button"
              role="radio"
              aria-checked={open}
              aria-label="Open hand"
              title="Open hand"
              onClick={openHand}
              className={cn("relative flex h-13 w-11 items-center justify-center rounded-md border-2 text-text-secondary", open ? "border-brand-orange text-text-primary" : "border-transparent")}
            >
              <Hand className="size-6" aria-hidden />
              {input === "keyboard-mouse" && <span className="absolute top-0 left-0 rounded-sm bg-surface-primary/80 px-0.5 text-[0.6rem] leading-tight font-bold text-text-secondary">{BINDINGS.openHand.key}</span>}
            </button>
          )}
          <div ref={row} className="flex gap-0.5">
            {shownSlots(room, slots.length, open ? null : slot).map((i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={!open && i === slot}
                aria-label={shapeName(slots[i])}
                title={shapeName(slots[i])}
                onClick={() => selectSlot(i)}
                className={cn("relative h-13 w-11 rounded-md border-2 p-0.5", backdrop.className, !open && i === slot ? "border-brand-orange" : "border-transparent")}
                style={backdrop.style}
              >
                <ShapePicture shape={slots[i]} picture={drawn[i]} tag="below" className="size-full" />
                {input === "keyboard-mouse" && <span className="absolute top-0 left-0 rounded-sm bg-surface-primary/80 px-0.5 text-[0.6rem] leading-tight font-bold text-text-secondary">{SLOT_LABELS[i]}</span>}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={onPicker}
          aria-label="Bricks and colours"
          title="Bricks and colours"
          className="flex h-13 items-center gap-1 rounded-md border-2 border-border-hover bg-surface-elevated px-2 text-text-primary hover:border-text-secondary"
        >
          <LayoutGrid className="size-6" aria-hidden />
          <Prompt binding={BINDINGS.picker} input={input} className="text-sm" />
        </button>
      </div>
    </div>
  );
}

function Hint({ control, active, children }: { control: ReactNode; active: boolean; children: ReactNode }) {
  return <span className={cn("flex items-center gap-1.5", !active && "opacity-40")}>{control}{children}</span>;
}

/**
 * Placing (or, with Design's brush in hand, painting) on the input in use, in Play mode removing, turning the brick
 * held, its arrow turned as the brick is (a click turns it too), taking a brick's shape and colour, and giving the
 * brick aimed at the hand's colour and material, each dimmed while there is nothing for it to do, and the way into
 * Play's third-person view. Design mode shows neither its remove nor its camera: its tools show the one, and an
 * editor's camera is known by hand. With Design's lift tool in hand they show lifting a piece, or, carrying one,
 * setting it down, turning it and letting it go. Touch has buttons of its own for all of them.
 */
export function HandPrompts({ input, mode, aim, onTurn }: { input: InputKind; mode: Mode; aim: Aim; onTurn: () => void }) {
  const tool = useHand((s) => s.tool);
  const brush = useHand((s) => s.brush);
  const turn = useHand((s) => s.turn);
  const open = useHand((s) => s.open);
  if (input === "touch") return null;
  const glyph = (action: "place" | "remove" | "paint" | "lift" | "cancelLift") =>
    input === "pad" ? <Prompt binding={BINDINGS[action]} input={input} /> : <ControlGlyph control={{ mouse: MOUSE[action] }} />;
  const painting = mode === "design" && tool === "paint";
  const lifting = mode === "design" && tool === "lift";
  const carrying = lifting && aim.carry !== "none";
  return (
    <div className={cn(PANEL, "flex items-center gap-4 px-3 py-1 text-sm")}>
      {lifting ? (
        <>
          <Hint control={glyph("lift")} active={carrying ? aim.carry === "lands" : aim.lift}>
            <HandGrab className="size-4" aria-hidden />
            {carrying ? "Set down" : "Lift"}
          </Hint>
          {carrying && (
            <>
              <button type="button" onClick={onTurn} aria-label="Turn the piece" title="Turn" className="pointer-events-auto flex items-center gap-1.5">
                <Prompt binding={BINDINGS.turn} input={input} />
                <RotateCw className="size-4" aria-hidden />
              </button>
              <Hint control={glyph("cancelLift")} active>
                <X className="size-4" aria-label="Let it go where it was" />
              </Hint>
            </>
          )}
        </>
      ) : painting ? (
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
      {mode === "play" && (
        <Hint control={glyph("remove")} active={aim.brick}>
          Remove
        </Hint>
      )}
      {!painting && !lifting && (
        <button type="button" onClick={onTurn} aria-label={`Turn the brick (now ${turn * 90}°)`} title="Turn" className={cn("pointer-events-auto flex items-center gap-1.5", open && "opacity-40")}>
          <Prompt binding={BINDINGS.turn} input={input} />
          <RotateCw className="size-4" style={{ transform: `rotate(${-turn * 90}deg)` }} aria-hidden />
        </button>
      )}
      <Hint control={<Prompt binding={BINDINGS.eyedropper} input={input} />} active={aim.brick || aim.ground}>
        <Pipette className="size-4" aria-label="Take its brick" />
      </Hint>
      <Hint control={<Prompt binding={mode === "play" ? BINDINGS.restyle : BINDINGS.restyleDesign} input={input} />} active={aim.restyle}>
        <PaintBucket className="size-4" aria-label="Give it the colour and material in hand" />
      </Hint>
      {mode === "play" && (
        <Hint control={<Prompt binding={BINDINGS.view} input={input} />} active>
          <PersonStanding className="size-4" aria-label="Third-person view" />
        </Hint>
      )}
      {mode === "design" && input === "pad" && (
        <Hint control={<Prompt binding={BINDINGS.nextTool} input={input} />} active>
          {painting ? (
            <HandGrab className="size-4" aria-label="Take up the lift tool" />
          ) : lifting ? (
            <Hammer className="size-4" aria-label="Put the lift tool down" />
          ) : (
            <Paintbrush className="size-4" aria-label="Take up the brush" />
          )}
        </Hint>
      )}
      {mode === "design" && input !== "pad" && (
        <>
          <Hint control={<Prompt binding={BINDINGS.brush} input={input} />} active>
            <Paintbrush className="size-4" aria-label={painting ? "Put the brush down" : "Take up the brush"} />
          </Hint>
          <Hint control={<Prompt binding={BINDINGS.liftTool} input={input} />} active>
            <HandGrab className="size-4" aria-label={lifting ? "Put the lift tool down" : "Take up the lift tool"} />
          </Hint>
        </>
      )}
    </div>
  );
}

const TOOLS: { tool: Tool; label: string; icon: ReactNode }[] = [
  { tool: "place", label: "Place", icon: <Hammer className="size-5" /> },
  { tool: "remove", label: "Remove", icon: <Eraser className="size-5" /> },
  { tool: "paint", label: "Paint the ground", icon: <Paintbrush className="size-5" /> },
  { tool: "lift", label: "Lift and move a piece", icon: <HandGrab className="size-5" /> },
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
            className={cn("flex items-center gap-1 rounded-md p-1.5", t.tool === tool ? "bg-brand-orange text-surface-primary" : "text-text-secondary hover:text-text-primary")}
          >
            {t.icon}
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

/**
 * The palette as its grid of three columns, a row to each group of like colours, the colour held picked out, while the
 * d-pad or the arrows move through it. It floats over the right edge's middle and fades in and out, so nothing else
 * moves for it.
 */
export function ColorGrid({ shown }: { shown: boolean }) {
  const color = useHand((s) => s.color);
  return (
    <div aria-hidden={!shown} className={cn("pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 transition-opacity duration-150", shown ? "opacity-100" : "opacity-0")}>
      <ol aria-label="Colour" className={cn(PANEL, "grid gap-x-1 gap-y-1.5 p-2")} style={{ gridTemplateColumns: `repeat(${COLOR_GRID_COLUMNS}, auto)` }}>
        {COLOR_GRID.map((i) => {
          const c = PALETTE[i];
          const held = i === color;
          return (
            <li
              key={c.name}
              aria-label={c.name}
              aria-current={held}
              className={cn(
                "size-5 rounded-sm sm:size-6",
                held ? "relative z-10 scale-125 border-2 border-surface-primary ring-2 ring-brand-orange" : "border border-text-secondary/50",
              )}
              style={{ backgroundColor: c.hex }}
            />
          );
        })}
      </ol>
    </div>
  );
}
