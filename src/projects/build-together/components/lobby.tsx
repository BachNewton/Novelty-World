"use client";

import { useEffect, useRef, useState } from "react";
import { Blocks, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { PadHints } from "@/shared/components/pad-hints";
import { usePadNavigation } from "@/shared/lib/gamepad";
import { useProfile } from "@/shared/lib/profile";
import { cn } from "@/shared/lib/utils";
import { createWorld, listWorlds } from "../api";
import { CHARACTERS } from "../characters";
import { useHand } from "../hand";
import { MAX_WORLD_NAME, normalizeWorldName, type WorldSummary } from "../protocol";

/**
 * Where a visit starts: who you are (a name and one of the 18 characters, both kept in this browser), the worlds
 * to join, most recently built first, and a world of your own by naming it.
 */

const sinceFormat = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** How long ago a world last changed, in the largest unit that fits. */
function since(iso: string, now: number): string {
  const seconds = (new Date(iso).getTime() - now) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, length] of units) if (Math.abs(seconds) >= length) return sinceFormat.format(Math.round(seconds / length), unit);
  return sinceFormat.format(0, "minute");
}

type Worlds = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; worlds: WorldSummary[]; at: number };

export function Lobby({ onEnter }: { onEnter: (world: WorldSummary) => void }) {
  const root = useRef<HTMLDivElement>(null);
  usePadNavigation(root);
  const [worlds, setWorlds] = useState<Worlds>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    listWorlds().then(
      (list) => live && setWorlds({ kind: "ready", worlds: list, at: Date.now() }),
      (error: unknown) => live && setWorlds({ kind: "failed", message: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  return (
    <div ref={root} className="fixed inset-0 overflow-y-auto bg-surface-primary text-text-primary">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 sm:p-8">
        <header className="flex items-center gap-3">
          <Blocks className="size-9 text-brand-orange" aria-hidden />
          <h1 className="text-3xl font-bold">Build Together</h1>
        </header>

        <You />

        <section aria-labelledby="worlds" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 id="worlds" className="text-lg font-semibold">
              Worlds
            </h2>
            <Button variant="ghost" aria-label="Refresh the worlds" title="Refresh" onClick={() => setAttempt((n) => n + 1)}>
              <RefreshCw className="size-4" />
            </Button>
          </div>
          <NewWorld onCreated={onEnter} />
          {worlds.kind === "loading" && <p className="text-sm text-text-muted">Loading the worlds…</p>}
          {worlds.kind === "failed" && (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-md bg-surface-elevated p-3 text-sm">
              <span>{worlds.message}</span>
              <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                Retry
              </Button>
            </div>
          )}
          {worlds.kind === "ready" && (
            <ul className="flex flex-col gap-2" aria-label="Worlds to join">
              {worlds.worlds.map((world, i) => (
                <li key={world.id}>
                  <button
                    type="button"
                    data-pad-start={i === 0 ? "" : undefined}
                    onClick={() => onEnter(world)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-secondary px-4 py-3 text-left transition-colors hover:border-border-hover"
                  >
                    <span className="truncate font-semibold">{world.name}</span>
                    <span className="flex shrink-0 items-center gap-3 text-sm text-text-secondary">
                      <span aria-label={`${world.bricks} bricks`} className="flex items-center gap-1">
                        <Blocks className="size-4" aria-hidden />
                        {world.bricks.toLocaleString()}
                      </span>
                      <span title={new Date(world.updatedAt).toLocaleString()}>{since(world.updatedAt, worlds.at)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <PadHints hints={[["A", "Choose"]]} />
      </div>
    </div>
  );
}

/** A name and a character, kept in this browser. */
function You() {
  const profile = useProfile();
  const character = useHand((s) => s.character);
  const setCharacter = useHand((s) => s.setCharacter);
  const [portraits, setPortraits] = useState<Map<string, string> | null>(null);
  const [portraitError, setPortraitError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void import("../scene/portraits")
      .then(({ drawPortraits }) => drawPortraits())
      .then((drawn) => live && setPortraits(drawn))
      .catch((error: unknown) => {
        console.error("build together: drawing the characters failed", error);
        if (live) setPortraitError(`Drawing the characters failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    return () => {
      live = false;
    };
  }, []);

  return (
    <section aria-labelledby="you" className="flex flex-col gap-3">
      <h2 id="you" className="sr-only">
        You
      </h2>
      <label className="flex flex-col gap-1 text-sm text-text-secondary">
        Your name
        <input
          value={profile.name}
          maxLength={20}
          onChange={(e) => profile.setName(e.target.value)}
          className="rounded-md border border-border-default bg-surface-secondary px-3 py-2 text-base text-text-primary"
        />
      </label>
      <div role="radiogroup" aria-label="Your character" className="grid grid-cols-6 gap-1.5 sm:grid-cols-9">
        {CHARACTERS.map((id) => {
          const picture = portraits?.get(id);
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === character}
              aria-label={`Character ${id.slice(-1).toUpperCase()}`}
              onClick={() => setCharacter(id)}
              className={cn(
                "flex aspect-[4/5] items-center justify-center overflow-hidden rounded-md border-2 bg-surface-secondary transition-colors",
                id === character ? "border-brand-orange bg-surface-elevated" : "border-transparent hover:border-border-hover",
              )}
            >
              {picture === undefined ? (
                <span className="text-lg font-bold text-text-muted">{id.slice(-1).toUpperCase()}</span>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- a picture drawn in this browser as a data URL, which next/image can't optimise
                <img src={picture} alt="" className="size-full object-contain" />
              )}
            </button>
          );
        })}
      </div>
      {portraitError !== null && (
        <p role="alert" className="text-sm text-brand-pink">
          {portraitError}
        </p>
      )}
    </section>
  );
}

function NewWorld({ onCreated }: { onCreated: (world: WorldSummary) => void }) {
  const [name, setName] = useState("");
  const [state, setState] = useState<{ kind: "idle" } | { kind: "creating" } | { kind: "taken"; name: string } | { kind: "failed"; message: string }>({ kind: "idle" });
  const clean = normalizeWorldName(name);

  async function create() {
    if (clean === null) return;
    setState({ kind: "creating" });
    try {
      const made = await createWorld(clean);
      if (made === "taken") setState({ kind: "taken", name: clean });
      else onCreated(made);
    } catch (error) {
      setState({ kind: "failed", message: error instanceof Error ? error.message : String(error) });
    }
  }

  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <div className="flex gap-2">
        <input
          value={name}
          maxLength={MAX_WORLD_NAME}
          onChange={(e) => {
            setName(e.target.value);
            setState({ kind: "idle" });
          }}
          placeholder="Name a new world"
          aria-label="New world's name"
          className="min-w-0 flex-1 rounded-md border border-border-default bg-surface-secondary px-3 py-2 text-base text-text-primary placeholder:text-text-muted"
        />
        <Button type="submit" disabled={clean === null || state.kind === "creating"} className="gap-1.5">
          <Plus className="size-4" aria-hidden />
          Create
        </Button>
      </div>
      {state.kind === "taken" && (
        <p role="alert" className="text-sm text-brand-pink">
          There is already a world called {state.name}.
        </p>
      )}
      {state.kind === "failed" && (
        <p role="alert" className="text-sm text-brand-pink">
          {state.message}
        </p>
      )}
    </form>
  );
}
