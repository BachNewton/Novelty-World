"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/shared/components/ui/button";
import { useFrameStats } from "@/shared/lib/three/frame-stats";
import { useHydrated } from "@/shared/lib/use-hydrated";
import { findWorld } from "../api";
import { FAMILIES, PALETTE } from "../palette";
import type { WorldSummary } from "../protocol";
import { BRICK_STYLES, type BrickStyle } from "../scene/brick-kit";
import { Game } from "./game";
import { Lobby } from "./lobby";

/*
 * The page: the lobby, or with `?world=<id>` that world, so a link joins it. `?styles` shows the kit's four edge
 * styles side by side with the palette instead, for the owner to choose one; `?style=<name>` plays in another
 * style, and `?webgl` draws on the renderer's WebGL 2 backend, as a browser without WebGPU does.
 */

const WORLD_PARAM = "world";

interface Choice {
  style: BrickStyle;
  webgl: boolean;
}

function choiceFrom(params: URLSearchParams): Choice {
  const style = params.get("style") ?? "bevel";
  const known = BRICK_STYLES.find((s) => s === style);
  if (known === undefined) throw new Error(`build together: no brick style "${style}"`);
  return { style: known, webgl: params.has("webgl") };
}

export function BuildTogether() {
  const hydrated = useHydrated();
  if (!hydrated) return <div className="fixed inset-0 bg-surface-primary" />;
  const params = new URLSearchParams(window.location.search);
  const choice = choiceFrom(params);
  if (params.has("styles")) return <StyleView webgl={choice.webgl} />;
  return <Visit {...choice} />;
}

function worldInUrl(): string | null {
  return new URLSearchParams(window.location.search).get(WORLD_PARAM);
}

/** Moves to a world, or back to the lobby, in the address bar too, keeping the page's other switches. */
function goTo(world: string | null): void {
  const url = new URL(window.location.href);
  if (world === null) url.searchParams.delete(WORLD_PARAM);
  else url.searchParams.set(WORLD_PARAM, world);
  window.history.pushState(null, "", url);
}

function Visit({ style, webgl }: Choice) {
  const [worldId, setWorldId] = useState(worldInUrl);
  const [known, setKnown] = useState<WorldSummary | null>(null);

  useEffect(() => {
    const onPop = () => setWorldId(worldInUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  if (worldId === null) {
    return (
      <Lobby
        onEnter={(world) => {
          goTo(world.id);
          setKnown(world);
          setWorldId(world.id);
        }}
      />
    );
  }
  const leave = () => {
    goTo(null);
    setWorldId(null);
  };
  return <WorldGate key={worldId} id={worldId} known={known?.id === worldId ? known : null} style={style} webgl={webgl} onLeave={leave} />;
}

type Found = { kind: "finding" } | { kind: "found"; world: WorldSummary } | { kind: "missing" } | { kind: "failed"; message: string };

/** A world from a link is looked up first, for its name, and to say so when there is no such world. */
function WorldGate({ id, known, style, webgl, onLeave }: { id: string; known: WorldSummary | null; style: BrickStyle; webgl: boolean; onLeave: () => void }) {
  const [found, setFound] = useState<Found>(known === null ? { kind: "finding" } : { kind: "found", world: known });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (known !== null) return;
    let live = true;
    findWorld(id).then(
      (world) => live && setFound(world === null ? { kind: "missing" } : { kind: "found", world }),
      (error: unknown) => live && setFound({ kind: "failed", message: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      live = false;
    };
  }, [id, known, attempt]);

  if (found.kind === "found") return <Game world={found.world} style={style} webgl={webgl} onLeave={onLeave} />;
  return (
    <div className="fixed inset-0 flex flex-col items-center justify-center gap-3 bg-surface-primary p-4 text-center text-text-primary">
      {found.kind === "finding" && <p className="text-text-secondary">Finding the world…</p>}
      {found.kind === "missing" && <p>There is no such world.</p>}
      {found.kind === "failed" && <p role="alert">{found.message}</p>}
      <div className="flex gap-2">
        {found.kind === "failed" && (
          <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </Button>
        )}
        <Button onClick={onLeave}>To the worlds</Button>
      </div>
    </div>
  );
}

/** The kit's four edge styles side by side over the palette, each with a camera to orbit. */
function StyleView({ webgl }: { webgl: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const [backend, setBackend] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useFrameStats();

  useEffect(() => {
    const element = container.current;
    if (element === null) return;
    // Asked again after the wait: the page may have closed while the bricks loaded.
    const cleanup = new AbortController();
    let stop: (() => void) | null = null;
    void (async () => {
      const { styleView } = await import("../scene/views");
      const view = await styleView(element, setFailure, webgl);
      if (cleanup.signal.aborted) {
        view.dispose();
        return;
      }
      window.__buildTogether = view.probe;
      setBackend(view.probe.backend());
      stop = () => {
        view.dispose();
        delete window.__buildTogether;
      };
    })().catch((error: unknown) => setFailure(error instanceof Error ? error.message : String(error)));
    return () => {
      cleanup.abort();
      stop?.();
    };
  }, [webgl]);

  return (
    <div className="fixed inset-0 bg-surface-primary">
      <div ref={container} className="absolute inset-0" />
      {backend !== null && (
        <div className="pointer-events-none absolute top-2 left-2 rounded-md bg-surface-primary/70 px-2 py-0.5 text-xs text-text-secondary">
          {backend}
        </div>
      )}
      {failure !== null && (
        <div role="alert" className="absolute inset-x-4 top-12 rounded-md bg-surface-elevated p-3 text-sm text-text-primary">
          {failure}
        </div>
      )}
      <Swatches />
    </div>
  );
}

/** The palette, a family to a group, light to dark. */
function Swatches() {
  return (
    <div className="absolute inset-x-2 bottom-2 flex flex-wrap justify-center gap-2 rounded-md bg-surface-primary/70 p-2">
      {FAMILIES.map((family) => (
        <div key={family} className="flex gap-0.5" aria-label={family}>
          {PALETTE.filter((color) => color.family === family).map((color) => (
            <div
              key={color.name}
              title={color.name}
              aria-label={color.name}
              className="size-5 rounded-sm sm:size-7"
              style={{ backgroundColor: color.hex }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
