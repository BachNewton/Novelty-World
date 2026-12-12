import type { Player, Room, RoomEvents, RoomState } from "@/shared/lib/peer";
import type { CarState } from "../sim/car-state";
import { parseGuestMessage, parseHostMessage, parseTraffic, wireState, wireTime, wireTraffic, type CarMessage, type ChallengeMessage, type ComputerCarMessage, type RaceProgress, type GuestMessage, type HostMessage, type MapPoint, type SharedDestination, type TrafficMessage, type WireTraffic } from "./protocol";

/*
 * The online world: one room on the relay that every player claims, so the
 * first to arrive hosts and the rest join, and when the host goes the rest
 * claim it again among themselves (`src/shared/lib/peer/`). Each player is the
 * authority over their own car and sends its state 20 times a second, with
 * when it stepped it, so others can show it by when it happened; the
 * host is only the hub that hands each one on. Nothing else is shared: every
 * state is the whole car, so a new host, or a player who just arrived, has the
 * world back within a send.
 *
 * Paused, the car stands still for everyone else: no steps, so nothing to send
 * but one state with no motion, sent again whenever someone new arrives or
 * the car is put somewhere.
 *
 * Away, its player in a home's garage or on foot there or in a dealership, the
 * car is off the road for everyone. Every state says so while it is, and going
 * and coming back go out at once.
 *
 * The world's time (`time/`) is the host's: each guest asks for it once it's
 * in and takes it, so everyone present shares one month and hour, and a guest
 * who claims the world when the host goes already has it to hand on.
 *
 * A co-op challenge's messages go the same way, to one player or to everyone:
 * a guest sends each up, and the host hands it on to the one it's for, or to
 * every other guest, naming who it's from. The host only relays: what a
 * message means is `challenge/coop.ts`'s.
 *
 * So does each computer-driven car's state, from the player running it, to
 * everyone: who runs which is `computer-cars.ts`'s. And so does the lane
 * traffic each player runs, a batch at a time: `shared-traffic.ts`'s.
 *
 * The room has one GPS destination, which anyone may set or clear. A guest
 * sends its pick up, and the host, which puts picks in order, stamps it with
 * who made it and sends it down to every guest, the picker too: two picks at
 * once then end on the same one everywhere, the one the host heard last.
 * Every client keeps the last one, so a new host has it to hand to whoever
 * arrives next.
 */

/** 20 a second at the simulation's 120 Hz. */
export const SEND_EVERY_STEPS = 6;

export interface OnlineEvents {
  /** Another player's car, as their client last had it, and when their client stepped it, on its own clock, if it said. */
  onCar: (peerId: string, state: CarState, at?: number, race?: RaceProgress, away?: boolean) => void;
  /** A player has left, or we have. */
  onGone: (peerId: string) => void;
  /** Everyone else in the world, whenever that changes. */
  onPlayers: (others: readonly Player[]) => void;
  /** A co-op challenge's message from another player, for this one or for everyone. */
  onChallenge: (peerId: string, message: ChallengeMessage) => void;
  /** The world's time as the host has it, in game days, heard once on joining. */
  onTime: (gameDays: number) => void;
  /** This page's time, in game days, which a host hands to each guest that asks. */
  timeNow: () => number;
  /** A computer-driven car, from the player who ran it when they sent it. */
  onComputerCar: (peerId: string, car: ComputerCarMessage) => void;
  /** Lane traffic, from the player who ran it when they sent it. */
  onTraffic: (peerId: string, traffic: TrafficMessage) => void;
  /** The room's destination, as the host has settled it: on arriving, and whenever anyone sets or clears it. */
  onDestination: (destination: SharedDestination) => void;
}

export type OnlineRoom = Pick<Room<HostMessage, GuestMessage>, "start" | "stop" | "sendToHost" | "sendTo" | "broadcast">;

export interface OnlineWorld {
  start: () => void;
  stop: () => void;
  /**
   * Each frame, with the steps the simulation took in it, the car as it stands, whether it was put somewhere since the
   * last frame, the time its last step stood for, in ms on this client's clock, the race this player is in, and whether
   * the car is away.
   */
  send: (steps: number, state: CarState, placed: boolean, at: number, race?: RaceProgress, away?: boolean) => void;
  /** A co-op challenge's message, to one player, or to everyone with `to` null. */
  sendChallenge: (to: string | null, message: ChallengeMessage) => void;
  /** A computer-driven car this player runs, to everyone, stepped when the last frame's car was; false when there's no one to send it to. */
  sendComputerCar: (car: ComputerCarMessage) => boolean;
  /** Lane traffic this player runs, to everyone; false when there's no one to send it to. */
  sendTraffic: (traffic: TrafficMessage) => boolean;
  /** This player's pick of the room's destination, or null to clear it; sent once connected. */
  sendDestination: (point: MapPoint | null) => void;
  state: () => RoomState;
}

const raceKey = (race: RaceProgress | undefined) => (race ? `${race.race}/${race.attempt}` : "");
const still = (state: CarState): CarState => ({ ...state, velocity: [0, 0, 0], spin: [0, 0, 0] });

export function createOnlineWorld(createRoom: (events: RoomEvents<HostMessage, GuestMessage>) => OnlineRoom, events: OnlineEvents): OnlineWorld {
  let state: RoomState = { status: "idle", role: null, code: "", selfId: null, players: [] };
  const known = new Set<string>();
  let owedSteps = 0;
  /** Send on the next frame whatever the count: someone new hasn't seen this car yet. */
  let owed = true;
  let sentStill = false;
  /** The paint last sent: a new one goes out at once, even from a paused player choosing it in the menu. */
  let sentPaint: number | undefined;
  /** The race and attempt last sent: joining or leaving one goes out at once, even from a paused player. */
  let sentRace = "";
  /** Whether the car was away when last sent: going and coming back go out at once. */
  let sentAway = false;
  /** The time the last frame's step stood for. */
  let steppedAt = 0;
  /** Challenge messages wait out a reconnect, rather than being lost and leaving two clients on different attempts. */
  const owedChallenges: { to: string | null; message: ChallengeMessage }[] = [];
  /** Asked once: a guest who stays one when a new host claims the world already shares its time. */
  let askedTime = false;
  /** The room's destination as last settled, and a pick of this player's still to go up: only the latest counts. */
  let destination: SharedDestination | null = null;
  let owedPick: { point: MapPoint | null } | null = null;

  function forget(keep: ReadonlySet<string>): void {
    for (const peerId of known) {
      if (keep.has(peerId)) continue;
      known.delete(peerId);
      events.onGone(peerId);
    }
  }

  // A message can outlive its sender by a moment on the wire.
  const present = (peerId: string) => peerId !== state.selfId && state.players.some((player) => player.peerId === peerId);

  function hear(peerId: string, { state: carState, at, race, away }: CarMessage): void {
    if (!present(peerId)) return;
    known.add(peerId);
    events.onCar(peerId, carState, at, race, away === true);
  }

  function hearChallenge(peerId: string, message: ChallengeMessage): void {
    if (present(peerId)) events.onChallenge(peerId, message);
  }

  function hearComputerCar(peerId: string, car: ComputerCarMessage): void {
    if (present(peerId)) events.onComputerCar(peerId, car);
  }

  function hearTraffic(peerId: string, wire: WireTraffic): void {
    if (!present(peerId)) return;
    const traffic = parseTraffic(wire);
    if (!traffic) throw new Error("traffic that passed as a message doesn't parse");
    events.onTraffic(peerId, traffic);
  }

  /** As the host: the pick settles here, and goes to everyone else. */
  function settle(selfId: string, next: SharedDestination): void {
    destination = next;
    events.onDestination(next);
    room.broadcast({ kind: "destination", from: selfId, destination: next });
  }

  const room = createRoom({
    onState(next) {
      const before = state.players.map((player) => player.peerId).join();
      const was = new Set(state.players.map((player) => player.peerId));
      state = next;
      // Reconnecting keeps everyone: a host that went is claimed again on the same sockets, and the new list says who's left.
      if (next.status === "reconnecting") return;
      const others = next.status === "connected" ? next.players.filter((player) => player.peerId !== next.selfId) : [];
      forget(new Set(others.map((player) => player.peerId)));
      if (next.players.map((player) => player.peerId).join() !== before) owed = true;
      events.onPlayers(others);
      if (next.status === "connected" && next.role === "guest" && !askedTime) {
        askedTime = true;
        room.sendToHost({ kind: "ask-time" });
      }
      if (next.role === "host" && destination?.point && next.selfId !== null) {
        for (const { peerId } of others) if (!was.has(peerId)) room.sendTo(peerId, { kind: "destination", from: next.selfId, destination });
      }
      flushChallenges();
      flushPick();
    },
    onGuestMessage(from, data) {
      const message = parseGuestMessage(data);
      if (message === null) {
        console.warn("aland-drive online: dropping a malformed guest message", from.peerId, data);
        return;
      }
      if (message.kind === "ask-time") {
        room.sendTo(from.peerId, { kind: "time", gameDays: events.timeNow() });
        return;
      }
      if (message.kind === "car") {
        hear(from.peerId, message);
        room.broadcast({ kind: "car", from: from.peerId, state: message.state, at: message.at, ...(message.race ? { race: message.race } : {}), ...(message.away ? { away: message.away } : {}) }, from.peerId);
        return;
      }
      if (message.kind === "destination") {
        if (state.selfId !== null) settle(state.selfId, { point: message.point, setter: from.peerId, name: from.name });
        return;
      }
      if (message.kind === "computer") {
        hearComputerCar(from.peerId, message.car);
        room.broadcast({ kind: "computer", from: from.peerId, car: message.car }, from.peerId);
        return;
      }
      if (message.kind === "traffic") {
        hearTraffic(from.peerId, message.traffic);
        room.broadcast({ kind: "traffic", from: from.peerId, traffic: message.traffic }, from.peerId);
        return;
      }
      const relayed: HostMessage = { kind: "challenge", from: from.peerId, message: message.message };
      if (message.to === undefined) {
        hearChallenge(from.peerId, message.message);
        room.broadcast(relayed, from.peerId);
      } else if (message.to === state.selfId) hearChallenge(from.peerId, message.message);
      // One for a player who has just gone has no one to reach.
      else if (state.players.some((player) => player.peerId === message.to)) room.sendTo(message.to, relayed);
    },
    onHostMessage(data) {
      const message = parseHostMessage(data);
      if (message === null) {
        console.warn("aland-drive online: dropping a malformed host message", data);
        return;
      }
      if (message.kind === "time") events.onTime(message.gameDays);
      else if (message.kind === "car") hear(message.from, message);
      else if (message.kind === "computer") hearComputerCar(message.from, message.car);
      else if (message.kind === "traffic") hearTraffic(message.from, message.traffic);
      else if (message.kind === "destination") {
        destination = message.destination;
        events.onDestination(message.destination);
      } else hearChallenge(message.from, message.message);
    },
  });

  function flushChallenges(): void {
    const { selfId } = state;
    if (state.status !== "connected" || selfId === null) return;
    for (const { to, message } of owedChallenges.splice(0)) {
      if (state.role === "guest") room.sendToHost(to === null ? { kind: "challenge", message } : { kind: "challenge", to, message });
      else if (to === null) room.broadcast({ kind: "challenge", from: selfId, message });
      else room.sendTo(to, { kind: "challenge", from: selfId, message });
    }
  }

  function flushPick(): void {
    const { selfId } = state;
    if (state.status !== "connected" || selfId === null || owedPick === null) return;
    const { point } = owedPick;
    owedPick = null;
    if (state.role === "guest") room.sendToHost({ kind: "destination", point });
    else {
      const self = state.players.find((player) => player.peerId === selfId);
      if (!self) throw new Error(`the host ${selfId} isn't among its own players`);
      settle(selfId, { point, setter: selfId, name: self.name });
    }
  }

  function transmit(carState: CarState, race: RaceProgress | undefined, away: boolean): void {
    sentPaint = carState.paint;
    sentRace = raceKey(race);
    sentAway = away;
    const wire: CarMessage = { state: wireState(carState), at: wireTime(steppedAt), ...(race ? { race } : {}), ...(away ? { away } : {}) };
    if (state.role === "host" && state.selfId !== null) room.broadcast({ kind: "car", from: state.selfId, ...wire });
    else if (state.role === "guest") room.sendToHost({ kind: "car", ...wire });
  }

  return {
    start: () => room.start(),
    stop: () => room.stop(),
    send(steps, carState, placed, at, race, away = false) {
      steppedAt = at;
      if (state.status !== "connected") return;
      // A car put somewhere while paused (a retry's load, a test's hold) is somewhere else now for everyone.
      if (placed) owed = true;
      if (carState.paint !== sentPaint) owed = true;
      if (raceKey(race) !== sentRace) owed = true;
      if (away !== sentAway) owed = true;
      if (steps === 0) {
        if (sentStill && !owed) return;
        transmit(still(carState), race, away);
        sentStill = true;
        owed = false;
        return;
      }
      sentStill = false;
      owedSteps += steps;
      if (owedSteps < SEND_EVERY_STEPS && !owed) return;
      owedSteps = 0;
      owed = false;
      transmit(carState, race, away);
    },
    sendComputerCar(car) {
      if (state.status !== "connected" || state.selfId === null) return false;
      const wire = { ...car, state: wireState(car.state), at: wireTime(steppedAt) };
      if (state.role === "host") room.broadcast({ kind: "computer", from: state.selfId, car: wire });
      else room.sendToHost({ kind: "computer", car: wire });
      return true;
    },
    sendTraffic(traffic) {
      if (state.status !== "connected" || state.selfId === null) return false;
      const wire = wireTraffic(traffic);
      if (state.role === "host") room.broadcast({ kind: "traffic", from: state.selfId, traffic: wire });
      else room.sendToHost({ kind: "traffic", traffic: wire });
      return true;
    },
    sendChallenge(to, message) {
      owedChallenges.push({ to, message });
      flushChallenges();
    },
    sendDestination(point) {
      owedPick = { point };
      flushPick();
    },
    state: () => state,
  };
}
