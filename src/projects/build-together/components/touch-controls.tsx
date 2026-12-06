"use client";

import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ArrowUp, Eraser, Hammer, PaintBucket, RotateCw } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import type { Action } from "../input/controls";
import type { TouchFeed } from "../input/input";

/**
 * Play mode on a phone, held upright: a thumb anywhere low on the left is a move stick from where it lands, a drag
 * anywhere else looks round, and the right thumb's buttons jump, place, remove and turn the brick at the
 * crosshair, and give the brick there the colour and material in hand, above placing. Pushed to its rim, the stick runs. The third-person view builds nothing, so it keeps the stick, the
 * look and the jump, which stays where it was.
 */

/** How far the thumb moves the stick to its rim, in CSS pixels. */
const STICK_RADIUS = 48;

function Stick({ feed }: { feed: TouchFeed }) {
  const [origin, setOrigin] = useState<{ x: number; y: number; id: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const move = (e: ReactPointerEvent, from: { x: number; y: number }) => {
    let dx = e.clientX - from.x;
    let dy = e.clientY - from.y;
    const length = Math.hypot(dx, dy);
    if (length > STICK_RADIUS) {
      dx *= STICK_RADIUS / length;
      dy *= STICK_RADIUS / length;
    }
    setKnob({ x: dx, y: dy });
    feed.stick(dx / STICK_RADIUS, -dy / STICK_RADIUS);
  };
  const end = () => {
    setOrigin(null);
    setKnob({ x: 0, y: 0 });
    feed.stick(0, 0);
  };

  return (
    <div
      aria-label="Move"
      className="pointer-events-auto absolute bottom-16 left-0 h-56 w-1/2 touch-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const rect = e.currentTarget.getBoundingClientRect();
        setOrigin({ x: e.clientX - rect.left, y: e.clientY - rect.top, id: e.pointerId });
      }}
      onPointerMove={(e) => {
        if (origin === null || e.pointerId !== origin.id) return;
        const rect = e.currentTarget.getBoundingClientRect();
        move(e, { x: origin.x + rect.left, y: origin.y + rect.top });
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {origin !== null && (
        <div className="absolute size-28 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-text-primary/40 bg-surface-primary/25" style={{ left: origin.x, top: origin.y }}>
          <div
            className="absolute top-1/2 left-1/2 size-12 rounded-full bg-text-primary/60"
            style={{ transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))` }}
          />
        </div>
      )}
    </div>
  );
}

function TouchButton({ label, onDown, onUp, className, children }: { label: string; onDown: () => void; onUp?: () => void; className?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        onDown();
      }}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      className={cn("pointer-events-auto flex touch-none items-center justify-center rounded-full border-2 border-text-primary/40 bg-surface-primary/50 text-text-primary active:bg-brand-orange/70", className)}
    >
      {children}
    </button>
  );
}

export function TouchControls({ feed, act, aim, building }: { feed: TouchFeed; act: (action: Action) => void; aim: { brick: boolean; ghost: boolean; restyle: boolean }; building: boolean }) {
  const last = useRef<{ id: number; x: number; y: number } | null>(null);
  return (
    <>
      {/* Looking: a drag anywhere the stick and buttons aren't. */}
      <div
        aria-label="Look"
        className="pointer-events-auto absolute inset-0 touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const from = last.current;
          if (from === null || from.id !== e.pointerId) return;
          feed.drag(e.clientX - from.x, e.clientY - from.y);
          last.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => (last.current = null)}
        onPointerCancel={() => (last.current = null)}
      />
      <Stick feed={feed} />
      <div className="absolute right-3 bottom-20 grid grid-cols-2 gap-3">
        {building && (
          <>
            <TouchButton label="Restyle" onDown={() => act("restyle")} className={cn("col-start-2 size-14", !aim.restyle && "opacity-50")}>
              <PaintBucket className="size-6" />
            </TouchButton>
            <TouchButton label="Remove" onDown={() => act("remove")} className={cn("size-14", !aim.brick && "opacity-50")}>
              <Eraser className="size-6" />
            </TouchButton>
            <TouchButton label="Place" onDown={() => act("place")} className={cn("size-14", !aim.ghost && "opacity-50")}>
              <Hammer className="size-6" />
            </TouchButton>
            <TouchButton label="Turn" onDown={() => act("turn")} className="size-14">
              <RotateCw className="size-6" />
            </TouchButton>
          </>
        )}
        {/* Its own cell, the corner, so it stays put when the building buttons go. */}
        <TouchButton label="Jump" onDown={() => feed.jump(true)} onUp={() => feed.jump(false)} className="col-start-2 row-start-3 size-16">
          <ArrowUp className="size-8" />
        </TouchButton>
      </div>
    </>
  );
}
