"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Menu as MenuIcon, MonitorCog, PersonStanding, Trash2 } from "lucide-react";
import { PadHints } from "@/shared/components/pad-hints";
import { Button } from "@/shared/components/ui/button";
import { usePadNavigation } from "@/shared/lib/gamepad";
import type { InputKind } from "@/shared/lib/input";
import type { Player } from "@/shared/lib/peer";
import { useProfile } from "@/shared/lib/profile";
import { useRoomList } from "@/shared/lib/room-list";
import { useFrameStats } from "@/shared/lib/three/frame-stats";
import { cn } from "@/shared/lib/utils";
import type { Action, Mode, View } from "../input/controls";
import { useDebug } from "../kept/debug";
import { useHand } from "../kept/hand";
import { GAME, type WorldSummary } from "../protocol";
import type { BrickPictures } from "../scene/brick-pictures";
import type { Aim, GameProbe, GameView } from "../scene/game-view";
import type { Rejection } from "../world/session";
import { useWorldSession } from "../world/use-world-session";
import { readListings, worldListing } from "../world/world-list";
import { DebugMenu } from "./debug-menu";
import { GraphicsMenu } from "./graphics-menu";
import { ColorGrid, ConnectionStatus, DesignTools, HandPrompts, Hotbar, ModeSwitch, PlayersHere } from "./hud";
import { Picker } from "./picker";
import { TouchControls } from "./touch-controls";

declare global {
  interface Window {
    __buildTogether?: unknown;
  }
}

type Overlay = "none" | "picker" | "menu" | "graphics" | "debug" | "gone";

/** How long a refused change is shown. */
const REFUSAL_MS = 3500;
/** What each kind of change refused was, for its message. */
const REFUSED: Record<Rejection["kind"], string> = {
  place: "Placing a brick",
  remove: "Removing a brick",
  restyle: "Restyling a brick",
  paint: "Painting the ground",
  move: "Moving a piece",
};
/** How long the palette's grid stays after the colour's last step. */
const COLOR_GRID_MS = 1000;

function firstInputKind(): InputKind {
  return window.matchMedia("(pointer: coarse)").matches ? "touch" : "keyboard-mouse";
}

/** One world, played: the scene, and everything drawn over it. */
export function Game({ world, onLeave }: { world: WorldSummary; onLeave: () => void }) {
  const profile = useProfile();
  const character = useHand((s) => s.character);
  const { session, snapshot } = useWorldSession(world.id, profile.id, profile.name);
  // The lobby's live list: everyone here lists the world, with the newest tally the server gave them, and hears
  // from it when someone deletes the world.
  const list = useRoomList({
    game: GAME,
    listing:
      snapshot.tally === null || snapshot.gone !== null
        ? null
        : worldListing(world.id, profile.name, { kind: "here", world: world.name, character, tally: snapshot.tally }),
  });
  const deletedBy = useMemo(() => readListings(list.rooms).deleted.get(world.id) ?? null, [list.rooms, world.id]);
  useEffect(() => {
    if (deletedBy !== null) session.checkDeleted(deletedBy);
  }, [session, deletedBy]);
  const surface = useRef<HTMLDivElement>(null);
  const viewRef = useRef<GameView | null>(null);
  const [view, setView] = useState<GameView | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("play");
  const [playView, setPlayView] = useState<View>("first-person");
  const [inputKind, setInputKind] = useState<InputKind>(firstInputKind);
  const [locked, setLocked] = useState(false);
  const [chosenOverlay, setOverlay] = useState<Overlay>("none");
  // A deleted world takes over the screen, whatever was open.
  const overlay: Overlay = snapshot.gone === null ? chosenOverlay : "gone";
  const [aim, setAim] = useState<Aim>({ brick: false, ghost: false, ground: false, brush: false, restyle: false, lift: false, carry: "none" });
  const [refusal, setRefusal] = useState<string | null>(null);
  const [colorStepping, setColorStepping] = useState(false);
  const [colorHeld, setColorHeld] = useState(false);
  const colorTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pictures = useBrickPictures(setFailure);
  useFrameStats(useDebug((s) => s.frameMeter));

  // The scene reads whether the world has the controls through refs: it is built once.
  const overlayRef = useRef(overlay);
  const kindRef = useRef(inputKind);
  useEffect(() => {
    overlayRef.current = overlay;
    kindRef.current = inputKind;
  }, [overlay, inputKind]);

  useEffect(() => {
    const element = surface.current;
    if (element === null) return;
    const cleanup = new AbortController();
    let made: GameView | null = null;
    // The grid's own lifetime: it shows while the colour steps or Alt is held, and goes a moment after the last of them.
    const lingerColorGrid = () => {
      setColorStepping(true);
      clearTimeout(colorTimer.current);
      colorTimer.current = setTimeout(() => setColorStepping(false), COLOR_GRID_MS);
    };
    void (async () => {
      const { createGameView } = await import("../scene/game-view");
      const created = await createGameView(element, {
        session,
        world: world.id,
        character,
        events: {
          onFailure: setFailure,
          onMode: setMode,
          onView: setPlayView,
          onKind: setInputKind,
          // Losing the lock mid-play (Esc, another window) opens the menu; the menu letting it go doesn't.
          onLockChange(nowLocked, inMode) {
            setLocked(nowLocked);
            if (!nowLocked && overlayRef.current === "none" && inMode === "play") setOverlay("menu");
          },
          onMenu: (which) => setOverlay((open) => (open === which ? "none" : which)),
          onAim: setAim,
          onColorStep: lingerColorGrid,
          onColorHold(held) {
            setColorHeld(held);
            if (!held) lingerColorGrid();
          },
        },
      });
      if (cleanup.signal.aborted) {
        created.dispose();
        return;
      }
      made = created;
      viewRef.current = created;
      window.__buildTogether = created.probe satisfies GameProbe;
      setView(created);
    })().catch((error: unknown) => setFailure(error instanceof Error ? error.message : String(error)));
    return () => {
      cleanup.abort();
      clearTimeout(colorTimer.current);
      made?.dispose();
      viewRef.current = null;
      delete window.__buildTogether;
    };
  }, [session, world.id, character]);

  // An overlay takes the controls and frees the mouse; closing it locks the mouse again in Play mode, in the click
  // or key press that closed it (React runs this within that event). Closed from a pad, the lock is refused, and
  // play goes on until a click on the world.
  useEffect(() => {
    if (view === null) return;
    view.input.setEnabled(overlay === "none");
    if (overlay !== "none") view.input.unlock();
    else if (mode === "play" && kindRef.current === "keyboard-mouse") view.input.lock();
  }, [view, overlay, mode]);

  useEffect(() => {
    if (overlay === "none") return;
    const onKey = (e: KeyboardEvent) => {
      // The picker shows the material's switch, so its key works there as it does in play.
      if (overlay === "picker" && e.code === "KeyT" && !e.repeat) {
        e.preventDefault();
        useHand.getState().stepMaterial();
        return;
      }
      if (e.code === "Escape" || (overlay === "picker" && e.code === "KeyE") || (overlay === "debug" && e.code === "Backquote")) {
        e.preventDefault();
        // The Graphics menu is the menu's own: it goes back there.
        setOverlay(overlay === "graphics" ? "menu" : "none");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay]);

  useEffect(() => {
    let clear: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = session.onRejected((rejection) => {
      setRefusal(`${REFUSED[rejection.kind]} was refused: ${rejection.reason}`);
      clearTimeout(clear);
      // Shown for a few seconds: the timer is the toast's own lifetime.
      clear = setTimeout(() => setRefusal(null), REFUSAL_MS);
    });
    return () => {
      unsubscribe();
      clearTimeout(clear);
    };
  }, [session]);

  const act = useCallback((action: Action) => viewRef.current?.act(action), []);
  const loading = view === null || !snapshot.loaded;
  const touch = inputKind === "touch" && mode === "play";
  // The immersive view clears the screen of everything but the frame meter and a connection in trouble.
  const immersive = mode === "play" && playView === "third-person";

  return (
    <div className="fixed inset-0 overflow-hidden bg-surface-primary select-none" data-mode={mode}>
      <div ref={surface} className="absolute inset-0" />

      {!loading && overlay === "none" && touch && <TouchControls feed={view.input.touch} act={act} aim={aim} building={!immersive} />}

      {!loading && (
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute top-2 left-2 flex flex-col items-start gap-2">
            {(inputKind !== "touch" || mode === "design") && !immersive && <ModeSwitch mode={mode} input={inputKind} onSwitch={() => act("mode")} />}
            {/* Last in the column: it comes and goes by itself, so it goes where it pushes nothing down. */}
            {snapshot.gone === null && <ConnectionStatus status={snapshot.room.status} />}
          </div>
          {touch && overlay === "none" && (
            // Below the frame meter, which holds the top-right corner, and the same in either view.
            <div className="absolute top-14 right-2 flex flex-col gap-2">
              <button type="button" aria-label="Menu" onClick={() => setOverlay("menu")} className="pointer-events-auto rounded-lg bg-surface-primary/75 p-2 text-text-primary backdrop-blur-sm">
                <MenuIcon className="size-5" />
              </button>
              <button
                type="button"
                aria-label="Third-person view"
                aria-pressed={immersive}
                onClick={() => act("view")}
                className={cn("pointer-events-auto rounded-lg p-2 backdrop-blur-sm", immersive ? "bg-brand-orange text-surface-primary" : "bg-surface-primary/75 text-text-primary")}
              >
                <PersonStanding className="size-5" />
              </button>
            </div>
          )}
          {mode === "design" && inputKind === "keyboard-mouse" && (
            <div className="absolute top-1/2 left-2 -translate-y-1/2">
              <DesignTools input={inputKind} />
            </div>
          )}
          {((mode === "play" && !immersive) || (mode === "design" && inputKind === "pad")) && <Crosshair />}
          {mode === "play" && inputKind === "keyboard-mouse" && !locked && overlay === "none" && (
            <div className="absolute inset-x-0 top-1/3 flex justify-center">
              <span className="rounded-full bg-surface-primary/75 px-4 py-1.5 text-sm font-semibold text-text-primary">Click to play</span>
            </div>
          )}
          {!immersive && (
            <div className="absolute inset-x-0 bottom-2 flex flex-col items-center gap-2 px-2">
              <HandPrompts input={inputKind} mode={mode} aim={aim} onTurn={() => act("turn")} />
              <Hotbar input={inputKind} mode={mode} pictures={pictures} onPicker={() => setOverlay("picker")} />
            </div>
          )}
          {!immersive && <ColorGrid shown={(colorStepping || colorHeld) && overlay === "none"} />}
          {refusal !== null && (
            <div role="alert" className="absolute inset-x-0 top-24 flex justify-center px-4">
              <span className="rounded-md bg-surface-elevated px-3 py-1.5 text-sm text-text-primary shadow">{refusal}</span>
            </div>
          )}
        </div>
      )}

      {snapshot.error !== null && (
        <div role="alert" className="absolute inset-x-4 top-16 z-30 mx-auto flex max-w-lg items-center justify-between gap-3 rounded-md bg-surface-elevated p-3 text-sm text-text-primary">
          <span>{snapshot.error}</span>
          <Button variant="secondary" onClick={() => session.retry()}>
            Retry
          </Button>
        </div>
      )}
      {failure !== null && (
        <div role="alert" className="absolute inset-x-4 top-16 z-30 mx-auto max-w-lg rounded-md bg-surface-elevated p-3 text-sm text-text-primary">
          {failure}
        </div>
      )}

      {loading && failure === null && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-text-primary">
          <h1 className="text-2xl font-bold">{world.name}</h1>
          <p className="text-sm text-text-secondary">{snapshot.room.status === "connected" ? "Loading the bricks…" : "Connecting…"}</p>
        </div>
      )}

      {overlay === "picker" && <Picker input={inputKind} pictures={pictures} onClose={() => setOverlay("none")} />}
      {overlay === "menu" && (
        <Menu
          name={world.name}
          players={snapshot.room.players}
          selfId={snapshot.room.selfId}
          selfName={profile.name}
          input={inputKind}
          onResume={() => setOverlay("none")}
          onGraphics={() => setOverlay("graphics")}
          onLeave={onLeave}
        />
      )}
      {overlay === "graphics" && <GraphicsMenu input={inputKind} onBack={() => setOverlay("menu")} />}
      {overlay === "debug" && <DebugMenu input={inputKind} onClose={() => setOverlay("none")} />}
      {snapshot.gone !== null && <Gone name={world.name} by={snapshot.gone.by} input={inputKind} onLeave={onLeave} />}
    </div>
  );
}

/** The pictures of the shapes, drawn by a renderer of their own for as long as the world is played. */
function useBrickPictures(onFailure: (message: string) => void): BrickPictures | null {
  const [pictures, setPictures] = useState<BrickPictures | null>(null);
  useEffect(() => {
    let live = true;
    let made: BrickPictures | null = null;
    void import("../scene/brick-pictures")
      .then(({ BrickPictures }) => BrickPictures.create())
      .then((created) => {
        if (live) {
          made = created;
          setPictures(created);
        } else created.dispose();
      })
      .catch((error: unknown) => {
        console.error("build together: drawing the bricks' pictures failed", error);
        if (live) onFailure(`Drawing the bricks' pictures failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    return () => {
      live = false;
      made?.dispose();
      setPictures(null);
    };
  }, [onFailure]);
  return pictures;
}

function Crosshair() {
  return (
    <div aria-hidden className="absolute top-1/2 left-1/2 size-5 -translate-x-1/2 -translate-y-1/2">
      <div className="absolute top-1/2 left-0 h-0.5 w-full -translate-y-1/2 bg-text-primary/80 shadow" />
      <div className="absolute top-0 left-1/2 h-full w-0.5 -translate-x-1/2 bg-text-primary/80 shadow" />
    </div>
  );
}

/** The world was deleted while this player was in it: the way back to the lobby is all that is left. */
function Gone({ name, by, input, onLeave }: { name: string; by: string | null; input: InputKind; onLeave: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  usePadNavigation(root, { reveal: input === "pad" });
  return (
    <div ref={root} className="absolute inset-0 z-40 flex items-center justify-center bg-surface-primary/80 p-4">
      <div role="alertdialog" aria-label="This world was deleted" className="flex w-72 flex-col items-center gap-3 rounded-lg border border-border-default bg-surface-secondary p-5 text-center">
        <Trash2 aria-hidden className="size-8 text-brand-pink" />
        <h2 className="text-lg font-bold text-text-primary">{name}</h2>
        <p className="text-sm text-text-secondary">{by === null ? "This world was deleted." : `${by} deleted this world.`}</p>
        <Button data-pad-start="" data-pad-back="" onClick={onLeave}>
          To the worlds
        </Button>
        <PadHints hints={[["A", "Choose"]]} />
      </div>
    </div>
  );
}

/** The world's name and who is in it, the ways back to building and out to the lobby, and the settings. */
function Menu({
  name,
  players,
  selfId,
  selfName,
  input,
  onResume,
  onGraphics,
  onLeave,
}: {
  name: string;
  players: readonly Player[];
  selfId: string | null;
  selfName: string;
  input: InputKind;
  onResume: () => void;
  onGraphics: () => void;
  onLeave: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  usePadNavigation(root, { reveal: input === "pad" });
  return (
    <div ref={root} className="absolute inset-0 z-20 flex items-center justify-center bg-surface-primary/60 p-4">
      <div role="dialog" aria-label="Menu" className={cn("flex w-72 max-w-full flex-col gap-2 rounded-lg border border-border-default bg-surface-secondary p-4")}>
        <h2 className="truncate text-lg font-bold text-text-primary">{name}</h2>
        <PlayersHere players={players} selfId={selfId} selfName={selfName} />
        <Button data-pad-start="" data-pad-back="" onClick={onResume}>
          Back to building
        </Button>
        <Button variant="secondary" onClick={onGraphics}>
          <MonitorCog aria-hidden className="mr-2 size-4" />
          Graphics
        </Button>
        <Button variant="secondary" onClick={onLeave}>
          Leave the world
        </Button>
        <PadHints hints={[["A", "Choose"], ["B", "Back"]]} />
      </div>
    </div>
  );
}
