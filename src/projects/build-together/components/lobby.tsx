"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Blocks, Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { PadHints } from "@/shared/components/pad-hints";
import { ProfileEditor } from "@/shared/components/profile-editor";
import { usePadNavigation, type ButtonEdge } from "@/shared/lib/gamepad";
import { useProfile } from "@/shared/lib/profile";
import { useRoomList, type ListedRoom, type Listing } from "@/shared/lib/room-list";
import { useHoldToActivate } from "@/shared/lib/use-hold-to-activate";
import { sendGpuReport } from "@/shared/lib/three/gpu-log";
import { cn } from "@/shared/lib/utils";
import { createWorld, deleteWorld, listWorlds } from "../api";
import { CHARACTERS } from "../characters";
import { useHand } from "../hand";
import { GAME, MAX_WORLD_NAME, normalizeWorldName, type WorldSummary } from "../protocol";
import { lobbyWorlds, readListings, remember, worldListing, type Builder, type LobbyWorld } from "../world-list";

/**
 * Where a visit starts: who you are (the site's name and one of the 18 characters, kept in this browser), the
 * worlds to join, most recently built first, and a world of your own by naming it. The saved worlds are read once
 * as the lobby opens; the players in the worlds keep the list live from there (`world-list.ts`). Holding a world
 * (or Delete, or a pad's X, on it) deletes it for everyone, once confirmed.
 */

const sinceFormat = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** How long ago a world last changed, in the largest unit that fits; never in the future, which clocks a little apart would make. */
function since(iso: string, now: number): string {
  const seconds = Math.min(0, (Date.parse(iso) - now) / 1000);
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

/** The most players' pictures a world's row shows; the rest are counted. */
const FACES = 4;

type Saved = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; worlds: WorldSummary[]; at: number };

/** The characters' pictures, drawn once as the lobby opens. */
type Portraits = { pictures: Map<string, string> | null; error: string | null };

function usePortraits(): Portraits {
  const [portraits, setPortraits] = useState<Portraits>({ pictures: null, error: null });
  useEffect(() => {
    let live = true;
    void import("../scene/portraits")
      .then(({ drawPortraits }) => drawPortraits())
      .then((pictures) => live && setPortraits({ pictures, error: null }))
      .catch((error: unknown) => {
        console.error("build together: drawing the characters failed", error);
        const message = `Drawing the characters failed: ${error instanceof Error ? error.message : String(error)}`;
        sendGpuReport(`Build Together: ${message}`).catch((sendError: unknown) => console.error(sendError));
        if (live) setPortraits({ pictures: null, error: message });
      });
    return () => {
      live = false;
    };
  }, []);
  return portraits;
}

interface Heard {
  rooms: readonly ListedRoom[];
  known: ReadonlyMap<string, WorldSummary>;
  deleted: ReadonlySet<string>;
}

/**
 * The saved worlds and the live listings, merged: a world everyone has left keeps the last numbers heard, and a
 * deleted one is gone for good. `listing` is this lobby's own: the world it deleted, while it stays open.
 */
function useWorlds(listing: Listing | null): { saved: Saved; retry: () => void; worlds: LobbyWorld[]; now: number; dropped: (id: string) => void } {
  const [saved, setSaved] = useState<Saved>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const live = useRoomList({ game: GAME, listing });
  const listings = useMemo(() => readListings(live.rooms), [live.rooms]);
  const [heard, setHeard] = useState<Heard>(() => ({ rooms: live.rooms, known: new Map(), deleted: new Set() }));
  if (heard.rooms !== live.rooms) {
    setHeard({
      rooms: live.rooms,
      known: remember(heard.known, listings.worlds),
      deleted: new Set([...heard.deleted, ...listings.deleted.keys()]),
    });
  }

  useEffect(() => {
    let alive = true;
    listWorlds().then(
      (worlds) => alive && setSaved({ kind: "ready", worlds, at: Date.now() }),
      (error: unknown) => alive && setSaved({ kind: "failed", message: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  const worlds = useMemo(() => {
    const known = remember(remember(new Map(), saved.kind === "ready" ? saved.worlds : []), heard.known.values());
    return lobbyWorlds(known, listings.here, heard.deleted);
  }, [saved, heard.known, heard.deleted, listings.here]);
  // Ages are told from the newest moment the lobby knows of, the list's reading or the latest change heard since,
  // so they move on with the events that change the list.
  const now = Math.max(saved.kind === "ready" ? saved.at : 0, ...worlds.map((w) => Date.parse(w.updatedAt)));
  const dropped = (id: string) => setHeard((was) => ({ ...was, deleted: new Set([...was.deleted, id]) }));
  return { saved, retry: () => setAttempt((n) => n + 1), worlds, now, dropped };
}

export function Lobby({ onEnter }: { onEnter: (world: WorldSummary) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const playerName = useProfile((profile) => profile.name);
  const [deleting, setDeleting] = useState<LobbyWorld | null>(null);
  // The world this lobby deleted, listed as deleted while it stays open, so every lobby drops it and everyone in it
  // learns it is gone.
  const [announced, setAnnounced] = useState<string | null>(null);
  const portraits = usePortraits();
  const { saved, retry, worlds, now, dropped } = useWorlds(
    announced === null ? null : worldListing(announced, playerName, { kind: "deleted" }),
  );
  usePadNavigation(root, {
    // X on a world asks to delete it, as holding it does.
    intercept: (edge: ButtonEdge) => {
      const focused = document.activeElement;
      if (edge.name !== "X" || !(focused instanceof HTMLElement)) return false;
      const world = worlds.find((w) => w.id === focused.dataset.world);
      if (world === undefined) return false;
      setDeleting(world);
      return true;
    },
  });

  if (deleting !== null) {
    const remove = async () => {
      await deleteWorld(deleting.id);
      dropped(deleting.id);
      setAnnounced(deleting.id);
      setDeleting(null);
    };
    return <DeleteWorld world={deleting} pictures={portraits.pictures} onDelete={remove} onCancel={() => setDeleting(null)} />;
  }

  return (
    <div ref={root} className="fixed inset-0 overflow-y-auto bg-surface-primary text-text-primary">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 sm:p-8">
        <header className="flex items-center gap-3">
          <Blocks className="size-9 text-brand-orange" aria-hidden />
          <h1 className="text-3xl font-bold">Build Together</h1>
        </header>

        <You portraits={portraits} />

        <section aria-labelledby="worlds" className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="worlds" className="text-lg font-semibold">
              Worlds
            </h2>
            {worlds.length > 0 && <span className="text-xs text-text-muted">Tap to open · hold to delete</span>}
          </div>
          <NewWorld onCreated={onEnter} />
          {saved.kind === "loading" && <p className="text-sm text-text-muted">Loading the worlds…</p>}
          {saved.kind === "failed" && (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-md bg-surface-elevated p-3 text-sm">
              <span>{saved.message}</span>
              <Button variant="secondary" onClick={retry}>
                Retry
              </Button>
            </div>
          )}
          <ul className="flex flex-col gap-2" aria-label="Worlds to join">
            {worlds.map((world, i) => (
              <li key={world.id}>
                <WorldRow
                  world={world}
                  now={now}
                  pictures={portraits.pictures}
                  first={i === 0}
                  onEnter={() => onEnter(world)}
                  onDelete={() => setDeleting(world)}
                />
              </li>
            ))}
          </ul>
        </section>
        <PadHints
          hints={[
            ["A", "Choose"],
            ["X", "Delete"],
          ]}
        />
      </div>
    </div>
  );
}

function WorldRow({
  world,
  now,
  pictures,
  first,
  onEnter,
  onDelete,
}: {
  world: LobbyWorld;
  now: number;
  pictures: Map<string, string> | null;
  first: boolean;
  onEnter: () => void;
  onDelete: () => void;
}) {
  const busy = world.here.length > 0;
  const { holding, fillDurationMs, handlers } = useHoldToActivate({ onActivate: onEnter, onHold: onDelete });
  return (
    <button
      type="button"
      {...handlers}
      onKeyDown={(event) => {
        if (event.key === "Delete") onDelete();
      }}
      data-pad-start={first ? "" : undefined}
      data-world={world.id}
      className={cn(
        "relative flex w-full select-none flex-col gap-1.5 overflow-hidden rounded-lg border bg-surface-secondary px-4 py-3 text-left transition-colors",
        busy ? "border-brand-green" : "border-border-default hover:border-border-hover",
      )}
      style={{ WebkitTouchCallout: "none", touchAction: "manipulation" }}
    >
      {/* The hold's wash sweeps across while the press is held, and snaps away on release. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 origin-left bg-brand-pink/35"
        style={{ transform: holding ? "scaleX(1)" : "scaleX(0)", transition: holding ? `transform ${fillDurationMs.toString()}ms linear` : "none" }}
      />
      <span className="relative flex w-full items-center justify-between gap-3">
        <span className="truncate font-semibold">{world.name}</span>
        <span aria-label={`${world.bricks} bricks`} className="flex shrink-0 items-center gap-1 text-sm text-text-secondary">
          <Blocks className="size-4" aria-hidden />
          {world.bricks.toLocaleString()}
        </span>
      </span>
      <span className="relative flex w-full items-center justify-between gap-3">
        {busy ? <Here builders={world.here} pictures={pictures} /> : <span />}
        <span className="shrink-0 text-sm text-text-secondary" title={new Date(world.updatedAt).toLocaleString()}>
          {since(world.updatedAt, now)}
        </span>
      </span>
    </button>
  );
}

/** Who is in a world now: their characters' pictures, with their names to hover, and how many more. */
function Here({ builders, pictures }: { builders: Builder[]; pictures: Map<string, string> | null }) {
  const names = builders.map((b) => b.name).join(", ");
  const more = builders.length - FACES;
  return (
    <span role="img" aria-label={`${builders.length} here: ${names}`} title={names} data-testid="here" className="flex items-center">
      {builders.slice(0, FACES).map((builder, i) => {
        const picture = pictures?.get(builder.character);
        return (
          <span
            key={i}
            className="-ml-1.5 flex size-7 items-center justify-center overflow-hidden rounded-full border-2 border-surface-secondary bg-surface-elevated first:ml-0"
          >
            {picture === undefined ? (
              <span className="text-xs font-bold text-text-muted">{builder.name.slice(0, 1).toUpperCase()}</span>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- a picture drawn in this browser as a data URL, which next/image can't optimise
              <img src={picture} alt="" className="size-full object-cover object-top" />
            )}
          </span>
        );
      })}
      {more > 0 && <span className="ml-1 text-sm font-semibold text-text-secondary">+{more}</span>}
    </span>
  );
}

/** The site's name and a character, kept in this browser. */
function You({ portraits }: { portraits: Portraits }) {
  const character = useHand((s) => s.character);
  const setCharacter = useHand((s) => s.setCharacter);

  return (
    <section aria-labelledby="you" className="flex flex-col gap-3">
      <h2 id="you" className="sr-only">
        You
      </h2>
      <ProfileEditor />
      <div role="radiogroup" aria-label="Your character" className="grid grid-cols-6 gap-1.5 sm:grid-cols-9">
        {CHARACTERS.map((id) => {
          const picture = portraits.pictures?.get(id);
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
      {portraits.error !== null && (
        <p role="alert" className="text-sm text-brand-pink">
          {portraits.error}
        </p>
      )}
    </section>
  );
}

/** The confirm step before a world is deleted for everyone: its own screen, so a controller's focus can't wander to
 *  the list behind it. */
function DeleteWorld({
  world,
  pictures,
  onDelete,
  onCancel,
}: {
  world: LobbyWorld;
  pictures: Map<string, string> | null;
  onDelete: () => Promise<void>;
  onCancel: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  usePadNavigation(root);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  function confirm() {
    setBusy(true);
    onDelete().catch((error: unknown) => {
      console.error("build together: deleting a world failed", error);
      setProblem(error instanceof Error ? error.message : String(error));
      setBusy(false);
    });
  }

  return (
    <div
      ref={root}
      role="alertdialog"
      aria-label="Delete this world?"
      className="fixed inset-0 flex flex-col items-center justify-center gap-5 overflow-y-auto bg-surface-primary px-4 py-12 text-center text-text-primary"
    >
      <Trash2 aria-hidden className="size-8 text-brand-pink" />
      <h1 className="text-2xl font-bold">Delete this world?</h1>
      <p className="flex max-w-full items-center gap-3">
        <span className="truncate text-lg font-semibold">{world.name}</span>
        <span aria-label={`${world.bricks} bricks`} className="flex shrink-0 items-center gap-1 text-text-secondary">
          <Blocks className="size-4" aria-hidden />
          {world.bricks.toLocaleString()}
        </span>
        {world.here.length > 0 && <Here builders={world.here} pictures={pictures} />}
      </p>
      <p className="max-w-sm text-sm text-text-secondary">It goes for everyone, and can&apos;t be undone.</p>
      {problem !== null && (
        <p role="alert" className="text-sm text-brand-pink">
          {problem}
        </p>
      )}
      <div className="flex gap-3">
        <Button variant="ghost" onClick={onCancel} disabled={busy} data-pad-back data-pad-start>
          Cancel
        </Button>
        <Button onClick={confirm} disabled={busy} className="bg-brand-pink hover:bg-brand-pink/90">
          {busy ? <Loader2 aria-hidden className="mr-2 size-4 animate-spin" /> : <Trash2 aria-hidden className="mr-2 size-4" />}
          Delete
        </Button>
      </div>
      <PadHints
        hints={[
          ["A", "Choose"],
          ["B", "Cancel"],
        ]}
      />
    </div>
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
