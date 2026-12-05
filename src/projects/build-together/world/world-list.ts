import type { ListedRoom, Listing } from "@/shared/lib/room-list";
import { isId, parseWorldListing, type WorldListing, type WorldSummary } from "../protocol";

/**
 * The lobby's list of worlds, pure: the saved list, read once as the lobby
 * opens, with the live listings of the players in the worlds merged over it.
 * Every player in a world lists it on the shared room list with the newest
 * tally the server gave them, so of a world's tallies, saved or listed, the
 * one with the highest sequence number is its numbers now, and a world
 * everyone has left keeps the last numbers the lobby saw. A world someone
 * deleted is listed as deleted by them, and the lobby drops it for good, even
 * while players who haven't heard yet still list it.
 */

/** Someone in a world, as the lobby shows them. */
export interface Builder {
  name: string;
  character: string;
}

export interface LobbyWorld extends WorldSummary {
  /** Who is in it now, in the order they came. */
  here: Builder[];
}

/** This player's listing of a world: the world's id as the code, their name as the host's. */
export function worldListing(id: string, playerName: string, listing: WorldListing): Listing {
  return { code: id, hostName: playerName, players: 1, capacity: 1, detail: JSON.stringify(listing) };
}

/** What the listings say: each world listed with its newest tally among them, who is in each, and who deleted which. */
export interface Listings {
  worlds: WorldSummary[];
  here: Map<string, Builder[]>;
  /** Deleted worlds' ids, with the name of who deleted each. */
  deleted: Map<string, string>;
}

/** `known` with each of `worlds` taken in where it is newer, by sequence number. */
export function remember(known: ReadonlyMap<string, WorldSummary>, worlds: Iterable<WorldSummary>): Map<string, WorldSummary> {
  const next = new Map(known);
  for (const world of worlds) {
    const held = next.get(world.id);
    if (held === undefined || world.seq > held.seq) next.set(world.id, world);
  }
  return next;
}

export function readListings(rooms: readonly ListedRoom[]): Listings {
  const worlds: WorldSummary[] = [];
  const here = new Map<string, Builder[]>();
  const deleted = new Map<string, string>();
  for (const room of rooms) {
    const listing = room.detail === undefined ? null : parseWorldListing(room.detail);
    if (listing === null || !isId(room.code)) {
      console.warn("build together: dropping a malformed world listing", room);
      continue;
    }
    if (listing.kind === "deleted") {
      deleted.set(room.code, room.hostName);
      continue;
    }
    worlds.push({ id: room.code, name: listing.world, ...listing.tally });
    const builders = here.get(room.code) ?? [];
    builders.push({ name: room.hostName, character: listing.character });
    here.set(room.code, builders);
  }
  return { worlds: [...remember(new Map(), worlds).values()], here, deleted };
}

/** Every world known and not deleted, most recently changed first, with who is in each now. */
export function lobbyWorlds(
  known: ReadonlyMap<string, WorldSummary>,
  here: ReadonlyMap<string, Builder[]>,
  deleted: ReadonlySet<string>,
): LobbyWorld[] {
  return [...known.values()]
    .filter((world) => !deleted.has(world.id))
    .map((world) => ({ ...world, here: here.get(world.id) ?? [] }))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.name.localeCompare(b.name));
}
