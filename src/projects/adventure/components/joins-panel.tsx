"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Grid3x3, ListChecks } from "lucide-react";
import { ControlGlyph } from "@/shared/components/prompts";
import { isTextEntryTarget } from "@/shared/lib/utils";
import type { KitPiece } from "../kit";
import { familyOf, JOINING, type Family } from "../sockets";
import { BUTTON, letGo, PRESSED, SidePanel } from "./side-panel";

/** What the view shows: a piece's joins, or the review's summary of every join. */
type Shown = KitPiece | "summary";
/** How many joins the sockets allow, and how many of them are held up. */
interface Counts {
  met: number;
  held: number;
}

/** The piece a step away in the list, the summary stepping onto its ends. */
function stepped(now: Shown, by: number): KitPiece {
  const at = now === "summary" ? (by > 0 ? -1 : 0) : JOINING.indexOf(now);
  return JOINING[(at + by + JOINING.length) % JOINING.length];
}

/** The keys that step to the piece before and after in the list. */
const PREVIOUS = { code: "BracketLeft", label: "[" };
const NEXT = { code: "BracketRight", label: "]" };

const FAMILY_NAMES: Record<Family, string> = { flat: "Flat ways", climb: "Climbs", landing: "Landings", ground: "The ground", line: "Lines" };
const FAMILY_ORDER: readonly Family[] = ["flat", "climb", "landing", "ground", "line"];

/**
 * The joins view's panel: the piece shown and how many joins it has, the keys
 * and buttons that step to the piece before or after it, and every joining
 * piece of every kit by family, any of them shown at a click. The page's
 * address follows the piece, so a reload shows it again.
 */
export function JoinsPanel({ first, show, onFailure }: { first: Shown; show: (piece: Shown) => Promise<Counts>; onFailure: (message: string) => void }) {
  const [piece, setPiece] = useState(first);
  /** How many joins a piece shows, once they are laid. */
  const [counted, setCounted] = useState<{ piece: Shown; counts: Counts } | null>(null);

  useEffect(() => {
    let current = true;
    const url = new URL(window.location.href);
    if (piece === "summary") {
      url.searchParams.delete("piece");
      url.searchParams.set("summary", "");
    } else {
      url.searchParams.delete("summary");
      url.searchParams.set("piece", piece);
    }
    window.history.replaceState(null, "", url);
    show(piece).then(
      (n) => {
        if (current) setCounted({ piece, counts: n });
      },
      (error: unknown) => onFailure(String(error)),
    );
    return () => {
      current = false;
    };
  }, [piece, show, onFailure]);

  useEffect(() => {
    const step = (by: number): void => setPiece((now) => stepped(now, by));
    const onKey = (event: KeyboardEvent): void => {
      if (isTextEntryTarget(event.target)) return;
      if (event.code === PREVIOUS.code) step(-1);
      else if (event.code === NEXT.code) step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const step = (by: number): void => setPiece(stepped(piece, by));
  return (
    <SidePanel
      label="Joins"
      top={
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <button type="button" className={BUTTON} title="The piece before" onClick={(e) => {
                letGo(e);
                step(-1);
              }}>
              <ChevronLeft aria-label="Previous piece" className="size-4" />
              <ControlGlyph control={{ key: PREVIOUS.label }} />
            </button>
            <div className="min-w-0 flex-1 truncate text-center font-mono text-sm text-text-primary" title={piece}>
              {piece}
            </div>
            <button type="button" className={BUTTON} title="The piece after" onClick={(e) => {
                letGo(e);
                step(1);
              }}>
              <ControlGlyph control={{ key: NEXT.label }} />
              <ChevronRight aria-label="Next piece" className="size-4" />
            </button>
          </div>
          <div className="flex items-center justify-between text-xs text-text-muted">
            <span title="The joins the sockets allow, and how many of them can be held up and are laid">{counted?.piece === piece ? `${counted.counts.held} of ${counted.counts.met} joins held up` : "…"}</span>
            <button type="button" aria-pressed={piece === "summary"} className={`${BUTTON} ${PRESSED}`} title="The summary for review: a row for each family, every way a join fails, every unusual support" onClick={(e) => {
                letGo(e);
                setPiece("summary");
              }}>
              <ListChecks aria-hidden className="size-4" />
              Summary
            </button>
            <a className={BUTTON} href="?view=pieces" title="The town kit's bench">
              <Grid3x3 aria-hidden className="size-4" />
              Bench
            </a>
          </div>
        </div>
      }
    >
      {FAMILY_ORDER.map((family) => (
        <section key={family} className="flex flex-col gap-1">
          <h3 className="text-xs text-text-secondary">{FAMILY_NAMES[family]}</h3>
          <div className="flex flex-wrap gap-1">
            {JOINING.filter((p) => familyOf(p) === family).map((p) => (
              <button key={p} type="button" aria-pressed={p === piece} className={`${BUTTON} ${PRESSED} px-1.5 py-0.5 font-mono text-xs`} onClick={(e) => {
                  letGo(e);
                  setPiece(p);
                }}>
                {p}
              </button>
            ))}
          </div>
        </section>
      ))}
    </SidePanel>
  );
}
