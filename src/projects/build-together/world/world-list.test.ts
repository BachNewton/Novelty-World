import { describe, expect, it } from "vitest";
import type { ListedRoom } from "@/shared/lib/room-list";
import type { WorldSummary, WorldTally } from "../protocol";
import { lobbyWorlds, readListings, remember, worldListing } from "./world-list";

const CASTLE = "00000000-0000-4000-8000-000000000001";
const HARBOUR = "00000000-0000-4000-8000-000000000002";

function saved(id: string, name: string, seq: number, bricks: number, updatedAt: string): WorldSummary {
  return { id, name, seq, bricks, updatedAt };
}

function listed(id: string, world: string, player: string, tally: WorldTally, listedAt = 0): ListedRoom {
  return { ...worldListing(id, player, { kind: "here", world, character: "character-a", tally }), listedAt };
}

function deletion(id: string, by: string): ListedRoom {
  return { ...worldListing(id, by, { kind: "deleted" }), listedAt: 0 };
}

/** The lobby as it reads after the saved list and then each sync of listings in turn. */
function lobbyAfter(savedList: WorldSummary[], ...syncs: ListedRoom[][]) {
  let heard = new Map<string, WorldSummary>();
  let here = readListings([]).here;
  const deleted = new Set<string>();
  for (const rooms of syncs) {
    const listings = readListings(rooms);
    heard = remember(heard, listings.worlds);
    here = listings.here;
    for (const id of listings.deleted.keys()) deleted.add(id);
  }
  return lobbyWorlds(remember(remember(new Map(), savedList), heard.values()), here, deleted);
}

describe("the lobby's worlds", () => {
  const castle = saved(CASTLE, "Castle", 10, 40, "2026-12-04T10:00:00Z");

  it("takes a world's numbers from whichever tally is newest, never going back to an older one", () => {
    // Ben joined long ago and has saved nothing since; Ada just placed a brick.
    const ben = listed(CASTLE, "Castle", "Ben", { seq: 3, bricks: 12, updatedAt: "2026-12-04T09:00:00Z" });
    const ada = listed(CASTLE, "Castle", "Ada", { seq: 11, bricks: 41, updatedAt: "2026-12-04T10:05:00Z" });
    expect(lobbyAfter([castle], [ben])).toMatchObject([{ seq: 10, bricks: 40 }]);
    expect(lobbyAfter([castle], [ben, ada])).toMatchObject([{ seq: 11, bricks: 41, updatedAt: "2026-12-04T10:05:00Z" }]);
  });

  it("keeps the last numbers heard for a world everyone has left", () => {
    const ada = listed(CASTLE, "Castle", "Ada", { seq: 12, bricks: 39, updatedAt: "2026-12-04T10:06:00Z" });
    const [world] = lobbyAfter([castle], [ada], []);
    expect(world).toMatchObject({ seq: 12, bricks: 39, here: [] });
  });

  it("shows a world the saved list lacks as soon as someone is in it, with who is in each world", () => {
    const fresh = { seq: 0, bricks: 0, updatedAt: "2026-12-04T11:00:00Z" };
    const worlds = lobbyAfter(
      [castle],
      [
        listed(HARBOUR, "Harbour", "Ada", fresh, 1),
        listed(CASTLE, "Castle", "Ben", { seq: 10, bricks: 40, updatedAt: castle.updatedAt }, 2),
        listed(HARBOUR, "Harbour", "Cy", fresh, 3),
      ],
    );
    expect(worlds.map((w) => [w.name, w.here.map((b) => b.name)])).toEqual([
      ["Harbour", ["Ada", "Cy"]],
      ["Castle", ["Ben"]],
    ]);
  });

  it("drops a deleted world for good, while players who haven't heard still list it and after its deleter has gone", () => {
    const ben = listed(CASTLE, "Castle", "Ben", { seq: 10, bricks: 40, updatedAt: castle.updatedAt });
    expect(lobbyAfter([castle], [ben, deletion(CASTLE, "Ada")])).toEqual([]);
    expect(lobbyAfter([castle], [ben, deletion(CASTLE, "Ada")], [ben], [])).toEqual([]);
  });
});
