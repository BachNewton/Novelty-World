"use client";

import { useEffect, useState } from "react";
import { Button } from "@/shared/components/ui/button";
import { useHydrated } from "@/shared/lib/use-hydrated";
import { findWorld } from "../api";
import type { WorldSummary } from "../protocol";
import { Game } from "./game";
import { Lobby } from "./lobby";

/*
 * The page: the lobby, or with `?world=<id>` that world, so a link joins it. `?webgl` draws on the renderer's
 * WebGL 2 backend, as a browser without WebGPU does.
 */

const WORLD_PARAM = "world";

export function BuildTogether() {
  const hydrated = useHydrated();
  if (!hydrated) return <div className="fixed inset-0 bg-surface-primary" />;
  return <Visit webgl={new URLSearchParams(window.location.search).has("webgl")} />;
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

function Visit({ webgl }: { webgl: boolean }) {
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
  return <WorldGate key={worldId} id={worldId} known={known?.id === worldId ? known : null} webgl={webgl} onLeave={leave} />;
}

type Found = { kind: "finding" } | { kind: "found"; world: WorldSummary } | { kind: "missing" } | { kind: "failed"; message: string };

/** A world from a link is looked up first, for its name, and to say so when there is no such world. */
function WorldGate({ id, known, webgl, onLeave }: { id: string; known: WorldSummary | null; webgl: boolean; onLeave: () => void }) {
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

  if (found.kind === "found") return <Game world={found.world} webgl={webgl} onLeave={onLeave} />;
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
