import { createRoom, relayUrlFromSearch, type Player, type Room, type RoomEvents, type RoomState } from "@/shared/lib/peer";
import type { PlayerProfile } from "@/shared/lib/profile";
import { changesSince, fetchApi, findWorld, isNoWorld, loadChunks, sendChange, type WorldApi } from "./api";
import { CHUNK_STUDS, chunksAround, type ChunkKey } from "./chunks";
import { DROP_MARGIN } from "./view";
import { strokeChunks, type BrushSize, type GroundCell, type Stroke } from "../building/paint";
import type { Brick } from "../building/types";
import {
  GAME,
  MAX_LOAD_CHUNKS,
  MAX_STAMPS,
  MAX_STROKE_CHUNKS,
  PRESENCE_INTERVAL_MS,
  parseGuestMessage,
  parseBrick,
  parseHostMessage,
  type GhostBrick,
  type GuestMessage,
  type HostMessage,
  type Presence,
  type Request,
  type WorldTally,
} from "../protocol";
import {
  BrickWorld,
  hasStyle,
  type BrickDiff,
  type Pending,
  type PendingChange,
  type SavedChange,
  type Style,
} from "./world";

/**
 * One player's visit to a world: its bricks round the player, kept current;
 * the player's own changes, shown at once and saved through the route; and
 * everyone's presence. The world's relay room is joined first (claim mode,
 * the world's id as its code), then the chunks round the player load, so no
 * change saved after the load can pass unseen.
 *
 * A saved change travels from the client that made it to the room. The host
 * passes a guest's on to the other guests. Every client applies changes in
 * sequence order, and asks the route for what it missed when it sees a gap,
 * when it (re)enters the room, and when a player leaves (who may have saved a
 * change without passing it on).
 *
 * Event-driven throughout: presence is paced by the caller's frame loop.
 */

/** A presence as heard: when its player was so, on their clock, and when it arrived, on this one (ms). */
export interface HeardPresence {
  presence: Presence;
  sentAt: number;
  heardAt: number;
}

/** How many of a player's latest presences are kept for their figure to take: half a second's. */
const HEARD_KEPT = 10;

export interface RemotePlayer {
  player: Player;
  /** Their latest presence; null until the first arrives. */
  presence: Presence | null;
  /** Their latest presences as heard, oldest first: what their figure is drawn from. */
  heard: HeardPresence[];
}

/** Another player saved a change: who (relay peer id), for their figure's place or pick-up animation. */
export interface PlayerAction {
  by: string;
  change: SavedChange;
}

/** One of this player's changes the route refused or couldn't take: it has been undone. */
export type Rejection =
  | {
      kind: "place" | "remove" | "restyle";
      /** The brick placed, removed or restyled. */
      id: string;
      reason: string;
    }
  | { kind: "paint" | "move"; reason: string };

export interface SessionSnapshot {
  room: RoomState;
  /** True once the first chunks have loaded: the world is ready to show. */
  loaded: boolean;
  /** Loading or catching up failed; nothing more loads until `retry`. */
  error: string | null;
  /** The newest tally of the whole world the route has given this player, with their loads and changes; null before the first. */
  tally: WorldTally | null;
  /** The world was deleted, by whom when that is known: the visit is over, and the room left. */
  gone: { by: string | null } | null;
}

/** The world as shown, for drawing, collisions and picking. Read it any time; `onBricks` says what changed. */
export type WorldView = Pick<BrickWorld, "brick" | "bricks" | "inBox" | "at" | "isPending" | "groundColor" | "groundOf" | "heldChunks" | "loadingChunks" | "loaded">;

export interface WorldSession {
  readonly world: WorldView;
  /** Everyone else here, by relay peer id, updated in place: read it from the frame loop. */
  readonly remotes: ReadonlyMap<string, RemotePlayer>;
  start(): void;
  /** Leaves the room. `start` comes back to the same world, catching up on what was missed. */
  stop(): void;
  /** Where the player is, in studs, and how far round them to hold the world. Nothing loads until it is first called. */
  setFocus(point: { x: number; z: number }, radius: number): void;
  /** Places a brick: shown at once, saved in order with this player's other changes. Returns its id, or null when no brick can go there (below the ground) or the world is gone. */
  place(brick: GhostBrick): string | null;
  /** Removes the brick shown under `id`, if there is one. */
  remove(id: string): void;
  /** Gives the brick shown under `id` a colour and material where it stands, if there is one and it isn't in that style already. */
  restyle(id: string, style: Style): void;
  /**
   * Paints the ground: squares of `size` at `stamps`, shown at once. A stroke's stamps arrive frame by frame; those
   * made while an earlier change is on its way to the route gather into the next request, so a stroke is sent as
   * a request a round trip, not one a frame.
   */
  paint(color: number, size: BrushSize, stamps: readonly GroundCell[]): void;
  /** Moves a piece: `bricks` where it lands, each under its own id, shown at once, saved in order with this player's other changes as one change. */
  move(bricks: Brick[]): void;
  /** The player's presence, every frame; `now` is the frame's time in ms. Sent, stamped with `now`, when it changes, at most every `PRESENCE_INTERVAL_MS`. */
  setPresence(presence: Presence, now: number): void;
  /** After an error: carry on loading and catching up. */
  retry(): void;
  /** Someone says they deleted the world: asks the route, and ends the visit if it is so. */
  checkDeleted(by: string): void;
  snapshot(): SessionSnapshot;
  subscribe(listener: () => void): () => void;
  onBricks(listener: (diff: BrickDiff) => void): () => void;
  onRejected(listener: (rejection: Rejection) => void): () => void;
  onAction(listener: (action: PlayerAction) => void): () => void;
  /** A remote player's presence arrived (by relay peer id); `remotes` already holds it. */
  onPresence(listener: (peerId: string) => void): () => void;
}

export interface WorldSessionOptions {
  /** The world's id. */
  world: string;
  profile: PlayerProfile;
  /** The relay's address; by default the page's (`relayUrlFromSearch`). */
  relayUrl?: string;
  api?: WorldApi;
}

type OwnRequest = Extract<Request, { op: "place" | "remove" | "restyle" | "paint" | "move" }>;

const REFUSALS = { duplicate: "That brick was placed before", "piece-changed": "Someone changed the piece first" } as const;

/** One request to the route of this player's own, and the changes it saves, shown while they wait. */
interface Queued {
  request: OwnRequest;
  pendings: Pending[];
}

function listeners<T>() {
  const set = new Set<(value: T) => void>();
  return {
    add(listener: (value: T) => void): () => void {
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
    emit(value: T): void {
      for (const listener of set) listener(value);
    },
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function createWorldSession(options: WorldSessionOptions): WorldSession {
  const { world: worldId, api = fetchApi } = options;
  const world = new BrickWorld();
  const remotes = new Map<string, RemotePlayer>();
  const stateListeners = new Set<() => void>();
  const brickListeners = listeners<BrickDiff>();
  const rejectedListeners = listeners<Rejection>();
  const actionListeners = listeners<PlayerAction>();
  const presenceListeners = listeners<string>();

  let roomState: RoomState = { status: "idle", role: null, code: worldId, selfId: null, players: [] };
  let snapshot: SessionSnapshot = { room: roomState, loaded: false, error: null, tally: null, gone: null };
  let error: string | null = null;
  let tally: WorldTally | null = null;
  let gone: SessionSnapshot["gone"] = null;
  let focus: { x: number; z: number } | null = null;
  let radius = 0;
  /** Loads wait for the room, so every change saved after a load reaches this client. */
  let enteredRoom = false;
  let loading = false;
  /** Chunks to load again, after the route said this client was too far behind to catch up. */
  let reloadQueue: ChunkKey[] = [];
  let catchingUp = false;
  let catchUpAgain = false;
  const queue: Queued[] = [];
  let sending = false;
  /** This player's saved changes not yet passed to the room: it was between hosts. */
  let outbox: SavedChange[] = [];
  let presence: Presence | null = null;
  /** The frame time `presence` was set at, on this player's clock. */
  let presenceAt = 0;
  let sentPresence: string | null = null;
  let sentPresenceAt = -Infinity;

  function notify(): void {
    snapshot = { room: roomState, loaded: world.appliedSeq !== null, error, tally, gone };
    for (const listener of stateListeners) listener();
  }

  /** Keeps the newer of the tallies: replies can arrive out of the order they were read in. */
  function heardTally(next: WorldTally): boolean {
    if (tally !== null && tally.seq >= next.seq) return false;
    tally = next;
    return true;
  }

  function show(diff: BrickDiff): void {
    if (diff.added.length > 0 || diff.removed.length > 0 || diff.settled.length > 0 || diff.painted.length > 0 || diff.loaded.length > 0 || diff.dropped.length > 0) brickListeners.emit(diff);
  }

  function failed(what: string, cause: unknown): void {
    if (isNoWorld(cause)) {
      deleted(null);
      return;
    }
    console.error(`build together: ${what} failed`, cause);
    error = `${what} failed: ${errorText(cause)}`;
    notify();
  }

  /** The world is gone: nothing more is loaded, sent or passed on, and the room is left. */
  function deleted(by: string | null): void {
    if (gone !== null) return;
    gone = { by };
    queue.length = 0;
    outbox = [];
    room?.stop();
    notify();
  }

  // ---- Loading ------------------------------------------------------------

  /** The chunks to hold, nearest first. */
  function wanted(): ChunkKey[] {
    if (focus === null) return [];
    const { x, z } = focus;
    const centre = (key: ChunkKey) => {
      const [cx, cz] = key.split(",").map(Number);
      return Math.hypot((cx + 0.5) * CHUNK_STUDS - x, (cz + 0.5) * CHUNK_STUDS - z);
    };
    return chunksAround(focus, radius).sort((a, b) => centre(a) - centre(b));
  }

  function pumpLoads(): void {
    if (loading || error !== null || gone !== null || !enteredRoom) return;
    const held = new Set(world.heldChunks());
    reloadQueue = reloadQueue.filter((key) => held.has(key));
    const keys =
      reloadQueue.length > 0
        ? reloadQueue.splice(0, MAX_LOAD_CHUNKS)
        : world.requestChunks(wanted().filter((key) => !held.has(key)).slice(0, MAX_LOAD_CHUNKS));
    if (keys.length === 0) return;
    loading = true;
    loadChunks(api, worldId, keys).then(
      (reply) => {
        loading = false;
        const wasLoaded = world.appliedSeq !== null;
        show(world.receiveLoad(keys, reply.tally.seq, reply.bricks, reply.paint));
        if (heardTally(reply.tally) || !wasLoaded) notify();
        pumpLoads();
        if (world.hasGap()) catchUp();
      },
      (cause: unknown) => {
        loading = false;
        failed("loading the world", cause);
      },
    );
  }

  // ---- Saved changes --------------------------------------------------------

  function receive(change: SavedChange): void {
    show(world.receive(change));
    if (world.hasGap()) catchUp();
  }

  /** Asks the route for every change after the last one applied. */
  function catchUp(): void {
    const seq = world.appliedSeq;
    if (seq === null || error !== null || gone !== null) return;
    if (catchingUp) {
      catchUpAgain = true;
      return;
    }
    catchingUp = true;
    changesSince(api, worldId, seq).then(
      (reply) => {
        catchingUp = false;
        if ("reload" in reply) {
          reloadQueue = world.rejoin();
          notify();
          pumpLoads();
        } else {
          for (const change of reply.changes) show(world.receive(change));
        }
        if (catchUpAgain) {
          catchUpAgain = false;
          catchUp();
        } else if (world.hasGap()) {
          // Every change held was saved before this catch-up read the log, so it should have filled the gap.
          failed("catching up", new Error(`a change past ${world.appliedSeq} that the route never saved arrived`));
        }
      },
      (cause: unknown) => {
        catchingUp = false;
        catchUpAgain = false;
        failed("catching up", cause);
      },
    );
  }

  /** Passes one of this player's saved changes to the room, or keeps it until there is a room. */
  function pass(change: SavedChange): void {
    if (roomState.status !== "connected" || roomState.selfId === null) {
      outbox.push(change);
      return;
    }
    if (roomState.role === "host") relay().broadcast({ kind: "change", change, by: roomState.selfId });
    else relay().sendToHost({ kind: "change", change });
  }

  // ---- This player's changes --------------------------------------------------

  function enqueue(request: OwnRequest, change: PendingChange): void {
    const { pending, diff } = world.addPending(change);
    show(diff);
    queue.push({ request, pendings: [pending] });
    pumpChanges();
  }

  /**
   * Adds the first of `stamps` to a stroke while it stays within a request's limits: the stroke waiting to be sent
   * when `join` and it is in the same colour and size, else a new one. Returns the stamps it took.
   */
  function gather(color: number, size: BrushSize, stamps: readonly GroundCell[], join: boolean): GroundCell[] {
    const last = queue.at(-1);
    const waiting = join && last?.request.op === "paint" && last.request.stroke.color === color && last.request.stroke.size === size ? last : null;
    const stroke: Stroke = waiting?.request.op === "paint" ? waiting.request.stroke : { color, size, stamps: [] };
    const taken: GroundCell[] = [];
    for (const stamp of stamps) {
      if (stroke.stamps.length >= MAX_STAMPS) break;
      stroke.stamps.push(stamp);
      if (strokeChunks(stroke).size > MAX_STROKE_CHUNKS) {
        stroke.stamps.pop();
        break;
      }
      taken.push(stamp);
    }
    if (taken.length === 0) return taken;
    const { pending, diff } = world.addPending({ kind: "paint", stroke: { color, size, stamps: taken } });
    show(diff);
    if (waiting === null) queue.push({ request: { op: "paint", world: worldId, stroke }, pendings: [pending] });
    else waiting.pendings.push(pending);
    return taken;
  }

  /** Sends this player's changes one at a time, so the route saves them in the order they were made. */
  function pumpChanges(): void {
    if (sending) return;
    const next = queue.shift();
    if (next === undefined) return;
    sending = true;
    const { request, pendings } = next;
    const reject = (reason: string) => {
      for (const pending of pendings) show(world.settlePending(pending, null));
      if (request.op === "paint" || request.op === "move") rejectedListeners.emit({ kind: request.op, reason });
      else rejectedListeners.emit({ kind: request.op, id: request.op === "place" ? request.brick.id : request.id, reason });
    };
    sendChange(api, request).then(
      (reply) => {
        sending = false;
        if ("refused" in reply) {
          reject(REFUSALS[reply.refused]);
        } else {
          if (reply.change !== null) {
            show(world.receive(reply.change));
            pass(reply.change);
          }
          for (const pending of pendings) show(world.settlePending(pending, reply.tally.seq));
          if (heardTally(reply.tally)) notify();
          if (world.hasGap()) catchUp();
        }
        pumpChanges();
      },
      (cause: unknown) => {
        sending = false;
        if (isNoWorld(cause)) {
          deleted(null);
          return;
        }
        console.error(`build together: ${request.op} failed`, cause);
        reject(errorText(cause));
        pumpChanges();
      },
    );
  }

  // ---- Presence -------------------------------------------------------------------

  function sendPresence(): void {
    if (presence === null || roomState.status !== "connected" || roomState.selfId === null) return;
    if (roomState.role === "host") relay().broadcast({ kind: "presence", presence, at: presenceAt, by: roomState.selfId });
    else relay().sendToHost({ kind: "presence", presence, at: presenceAt });
    sentPresence = JSON.stringify(presence);
  }

  function heard(by: string, value: Presence, sentAt: number): void {
    if (by === roomState.selfId) return;
    const remote = remotes.get(by);
    if (remote === undefined) return;
    remote.presence = value;
    remote.heard.push({ presence: value, sentAt, heardAt: performance.now() });
    if (remote.heard.length > HEARD_KEPT) remote.heard.shift();
    presenceListeners.emit(by);
  }

  // ---- The room -----------------------------------------------------------------

  function onState(state: RoomState): void {
    const before = roomState;
    roomState = state;
    const connected = state.status === "connected";
    const others = new Map(state.players.filter((p) => p.peerId !== state.selfId).map((p) => [p.peerId, p]));
    let left = false;
    for (const peerId of [...remotes.keys()]) {
      if (others.has(peerId)) continue;
      remotes.delete(peerId);
      left = true;
    }
    let joined = false;
    for (const [peerId, player] of others) {
      const remote = remotes.get(peerId);
      if (remote === undefined) {
        remotes.set(peerId, { player, presence: null, heard: [] });
        joined = true;
      } else {
        remote.player = player;
      }
    }
    if (connected && before.status !== "connected") {
      enteredRoom = true;
      const unsent = outbox;
      outbox = [];
      for (const change of unsent) pass(change);
      pumpLoads();
      catchUp();
      sendPresence();
    } else if (connected) {
      if (left) catchUp();
      if (joined) sendPresence();
    }
    notify();
  }

  const events: RoomEvents<HostMessage, GuestMessage> = {
    onState,
    onHostMessage(raw) {
      const message = parseHostMessage(raw);
      if (message === null) {
        console.warn("build together: dropping a malformed message from the host", raw);
        return;
      }
      if (message.kind === "presence") {
        heard(message.by, message.presence, message.at);
        return;
      }
      receive(message.change);
      actionListeners.emit({ by: message.by, change: message.change });
    },
    onGuestMessage(from, raw) {
      const message = parseGuestMessage(raw);
      if (message === null) {
        console.warn("build together: dropping a malformed message from", from.name, raw);
        return;
      }
      relay().broadcast({ ...message, by: from.peerId }, from.peerId);
      if (message.kind === "presence") {
        heard(from.peerId, message.presence, message.at);
        return;
      }
      receive(message.change);
      actionListeners.emit({ by: from.peerId, change: message.change });
    },
  };

  /** Made at the first `start`, in the browser. */
  let room: Room<HostMessage, GuestMessage> | null = null;

  function relay(): Room<HostMessage, GuestMessage> {
    if (room === null) throw new Error("build together: the session has not started");
    return room;
  }

  return {
    world,
    remotes,
    start() {
      room ??= createRoom({
        game: GAME,
        target: { mode: "claim", code: worldId },
        profile: options.profile,
        relayUrl: options.relayUrl ?? relayUrlFromSearch(window.location.search),
        events,
      });
      room.start();
    },
    stop: () => room?.stop(),
    setFocus(point, nextRadius) {
      focus = point;
      radius = nextRadius;
      const keep = new Set(chunksAround(point, radius + DROP_MARGIN));
      const drop = world.heldChunks().filter((key) => !keep.has(key));
      if (drop.length > 0) show(world.dropChunks(drop));
      pumpLoads();
    },
    place(ghost) {
      if (gone !== null) return null;
      const brick = parseBrick({ ...ghost, id: crypto.randomUUID() });
      if (brick === null) return null;
      enqueue({ op: "place", world: worldId, brick }, { kind: "place", brick });
      return brick.id;
    },
    remove(id) {
      if (gone !== null || world.brick(id) === undefined) return;
      enqueue({ op: "remove", world: worldId, id }, { kind: "remove", id });
    },
    move(bricks) {
      if (gone !== null) return;
      enqueue({ op: "move", world: worldId, bricks }, { kind: "move", bricks });
    },
    restyle(id, style) {
      const brick = world.brick(id);
      if (gone !== null || brick === undefined || hasStyle(brick, style)) return;
      enqueue({ op: "restyle", world: worldId, id, style }, { kind: "restyle", id, style });
    },
    paint(color, size, stamps) {
      if (gone !== null) return;
      for (let rest = [...stamps]; rest.length > 0; ) {
        let taken = gather(color, size, rest, true);
        // A new stroke always takes its first stamp: a square of the largest brush reaches nine chunks at most.
        if (taken.length === 0) taken = gather(color, size, rest, false);
        rest = rest.slice(taken.length);
      }
      pumpChanges();
    },
    setPresence(next, now) {
      presence = next;
      presenceAt = now;
      if (now - sentPresenceAt < PRESENCE_INTERVAL_MS || JSON.stringify(next) === sentPresence) return;
      // Sends keep their beat whatever the frame rate; one after a quiet spell starts a new beat.
      sentPresenceAt = now - sentPresenceAt < 2 * PRESENCE_INTERVAL_MS ? sentPresenceAt + PRESENCE_INTERVAL_MS : now;
      sendPresence();
    },
    retry() {
      error = null;
      notify();
      pumpLoads();
      catchUp();
    },
    checkDeleted(by) {
      if (gone !== null) return;
      findWorld(worldId, api).then(
        (found) => {
          if (found === null) deleted(by);
        },
        (cause: unknown) => failed("checking the world", cause),
      );
    },
    snapshot: () => snapshot,
    subscribe(listener) {
      stateListeners.add(listener);
      return () => {
        stateListeners.delete(listener);
      };
    },
    onBricks: brickListeners.add,
    onRejected: rejectedListeners.add,
    onAction: actionListeners.add,
    onPresence: presenceListeners.add,
  };
}
