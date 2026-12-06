import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../memory-store";
import { parseRequest, parseSavedChange } from "../protocol";
import { handle } from "../server";
import { BARE, decodeCells, encodeCells, type BrushSize, type GroundCell, type Stroke } from "../building/paint";
import { colorIndex } from "../building/palette";
import { brickCells, brickColumns, SHAPES, type ShapeId } from "../building/shapes";
import type { Brick, Turn } from "../building/types";
import { chunkOf, CHUNK_STUDS } from "./chunks";
import { brickBox, bricksOverlap, BrickWorld, chunksReaching, SpatialIndex, type MoveChange, type PaintChange, type SavedChange } from "./world";

let next = 0;
function brick(x: number, y: number, z: number, shape: ShapeId = "brick-2x4", turn: Turn = 0): Brick {
  next += 1;
  return { id: `00000000-0000-0000-0000-${String(next).padStart(12, "0")}`, shape, x, y, z, turn, color: 0, material: 0 };
}

const place = (seq: number, b: Brick, removed: string[] = []): SavedChange => ({ seq, placed: b, removed });
const remove = (seq: number, id: string): SavedChange => ({ seq, placed: null, removed: [id] });
const ids = (bricks: Iterable<Brick>) => [...bricks].map((b) => b.id).sort();
const HOME = chunkOf({ x: 0, z: 0 });

/** A world holding the home chunk, loaded at `at` with `bricks`. */
function loaded(at = 0, bricks: Brick[] = []): BrickWorld {
  const world = new BrickWorld();
  world.requestChunks([HOME]);
  world.receiveLoad([HOME], at, bricks);
  return world;
}

const cellSet = (b: Brick) => new Set(brickCells(b).map((c) => `${c.x},${c.y},${c.z}`));

describe("overlap", () => {
  // The database stores a brick as its stud columns and height, and its chunk by its box; the grid is brickCells.
  it("every shape, at every turn, fills its whole height in each column it stands on, inside its box", () => {
    for (const shape of Object.keys(SHAPES) as ShapeId[]) {
      for (const turn of [0, 1, 2, 3] as const) {
        const b = brick(5, 2, -7, shape, turn);
        const box = brickBox(b);
        const fromColumns = brickColumns(b).flatMap((c) => Array.from({ length: box.sy }, (_, dy) => `${c.x},${b.y + dy},${c.z}`));
        expect(new Set(fromColumns)).toEqual(cellSet(b));
        for (const c of brickCells(b)) {
          expect(c.x >= box.x && c.x < box.x + box.sx && c.y >= box.y && c.y < box.y + box.sy && c.z >= box.z && c.z < box.z + box.sz).toBe(true);
        }
      }
    }
  });

  it("is sharing a cell, so a plate in an L-shaped corner's notch overlaps nothing", () => {
    for (const shape of ["brick-corner", "plate-corner"] as const) {
      for (const turn of [0, 1, 2, 3] as const) {
        const corner = brick(-1, 0, 4, shape, turn);
        const cells = cellSet(corner);
        let notches = 0;
        for (let x = -2; x <= 1; x++) {
          for (let y = -1; y <= 3; y++) {
            for (let z = 3; z <= 6; z++) {
              const plate = brick(x, y, z, "plate-1x1");
              const shares = cells.has(`${x},${y},${z}`);
              expect(bricksOverlap(corner, plate)).toBe(shares);
              expect(bricksOverlap(plate, corner)).toBe(shares);
              if (!shares && y === 0 && x >= -1 && x <= 0 && z >= 4 && z <= 5) notches += 1;
            }
          }
        }
        expect(notches).toBe(1);
      }
    }
  });

  it("a brick overlapping a box always has its chunk among the box's reaching chunks", () => {
    // Across chunk edges and the origin, where floor division turns negative.
    for (const x of [-CHUNK_STUDS - 1, -8, -1, 0, CHUNK_STUDS - 1, CHUNK_STUDS]) {
      for (const z of [-CHUNK_STUDS, -3, 0, CHUNK_STUDS - 2]) {
        const target = brickBox(brick(x, 0, z, "plate-1x1"));
        const reach = chunksReaching(target);
        for (const shape of ["plate-4x8", "brick-1x8", "brick-2x2"] as const) {
          for (const turn of [0, 1] as const) {
            const size = brickBox(brick(0, 0, 0, shape, turn));
            for (let dx = -size.sx + 1; dx <= 0; dx++) {
              for (let dz = -size.sz + 1; dz <= 0; dz++) expect(reach).toContain(chunkOf({ x: x + dx, z: z + dz }));
            }
          }
        }
      }
    }
  });
});

describe("the last change wins", () => {
  it("a placed brick removes exactly the bricks it shares a cell with, and the world's count follows", async () => {
    const store = createMemoryStore();
    const world = await store.create("Overlap");
    if (world === "taken") throw new Error("unreachable");
    const existing = [
      brick(0, 0, 0, "brick-2x4"), // under the new brick
      brick(4, 0, 0, "brick-1x1"), // touching its side
      brick(1, 4, 0, "plate-1x1"), // resting on top of it
      brick(-2, 3, 1, "brick-1x4"), // reaching into it from the side
      brick(7, 0, -2, "plate-2x2"), // clear of it
    ];
    for (const b of existing) await store.place(world.id, b);
    const placed = brick(1, 1, 0, "brick-1x2", 1);
    const saved = await store.place(world.id, placed);
    const cells = new Set(brickCells(placed).map((c) => `${c.x},${c.y},${c.z}`));
    const sharing = existing.filter((b) => brickCells(b).some((c) => cells.has(`${c.x},${c.y},${c.z}`)));
    expect(saved).toMatchObject({
      change: { seq: existing.length + 1, removed: ids(sharing) },
      tally: { seq: existing.length + 1, bricks: existing.length - sharing.length + 1 },
    });
    expect(sharing.map((b) => b.id)).toEqual([existing[0].id, existing[3].id]);
  });

  it("numbers every change with none skipped, and refuses an id placed before", async () => {
    const store = createMemoryStore();
    const world = await store.create("Numbers");
    if (world === "taken") throw new Error("unreachable");
    const a = brick(0, 0, 0);
    await store.place(world.id, a);
    expect(await store.remove(world.id, a.id)).toMatchObject({ change: { seq: 2 }, tally: { seq: 2, bricks: 0 } });
    expect(await store.remove(world.id, a.id)).toMatchObject({ change: null, tally: { seq: 2, bricks: 0 } });
    expect(await store.place(world.id, a)).toBe("duplicate");
    expect(await store.since(world.id, 0, 10)).toMatchObject({ head: 2, changes: [{ seq: 1 }, { seq: 2 }] });
  });
});

describe("applying saved changes in order", () => {
  it("holds a change that arrives early until the gap before it is filled", () => {
    const world = loaded(0);
    const a = brick(0, 0, 0);
    const b = brick(10, 0, 0);
    world.receive(place(2, b));
    expect(world.hasGap()).toBe(true);
    expect(world.brick(b.id)).toBeUndefined();

    const diff = world.receive(place(1, a));
    expect(ids(diff.added)).toEqual(ids([a, b]));
    expect(world.hasGap()).toBe(false);
    expect(world.appliedSeq).toBe(2);
  });

  it("ignores a change it already applied", () => {
    const world = loaded(0);
    const a = brick(0, 0, 0);
    world.receive(place(1, a));
    world.receive(remove(2, a.id));
    expect(world.receive(place(1, a))).toEqual({ added: [], removed: [], settled: [], painted: [], loaded: [], dropped: [] });
    expect(world.brick(a.id)).toBeUndefined();
  });

  it("applies the server's removals, not its own guess at the overlap", () => {
    const a = brick(0, 0, 0);
    const world = loaded(0, [a]);
    const b = brick(0, 0, 0);
    const diff = world.receive(place(1, b, [a.id]));
    expect(ids(diff.removed)).toEqual([a.id]);
    expect(ids(world.bricks())).toEqual([b.id]);
  });
});

describe("joining", () => {
  it("applies only the changes newer than the first load, received before it", () => {
    const world = new BrickWorld();
    world.requestChunks([HOME]);
    const old = brick(0, 0, 0);
    const newer = brick(8, 0, 0);
    // Received from the room while the load was on its way: 5 is already in the load, 6 is not.
    world.receive(place(5, old));
    world.receive(remove(6, old.id));
    world.receive(place(7, newer));
    expect(world.appliedSeq).toBeNull();

    world.receiveLoad([HOME], 5, [old]);
    expect(world.appliedSeq).toBe(7);
    expect(ids(world.bricks())).toEqual([newer.id]);
  });

  it("a gap past the first load is seen", () => {
    const world = new BrickWorld();
    world.requestChunks([HOME]);
    world.receive(place(9, brick(0, 0, 0)));
    world.receiveLoad([HOME], 7, []);
    expect(world.hasGap()).toBe(true);
  });
});

describe("loading more chunks", () => {
  const EAST = chunkOf({ x: CHUNK_STUDS, z: 0 });

  it("brings a chunk read before changes applied meanwhile up to them", () => {
    const world = loaded(0);
    world.requestChunks([EAST]);
    const before = brick(CHUNK_STUDS, 0, 0);
    const during = brick(CHUNK_STUDS + 8, 0, 0);
    // While the load is out, 1 removes a brick the load will bring and 2 places one.
    world.receive(remove(1, before.id));
    world.receive(place(2, during));
    world.receiveLoad([EAST], 0, [before]);
    expect(ids(world.bricks())).toEqual([during.id]);
  });

  it("doesn't apply again what a chunk read after a change already holds", () => {
    const world = loaded(0);
    world.requestChunks([EAST]);
    const a = brick(CHUNK_STUDS, 0, 0);
    const b = brick(CHUNK_STUDS, 0, 0);
    // The load was read at 2, after a was placed (1) and replaced by b (2); those changes arrive after it.
    world.receiveLoad([EAST], 2, [b]);
    world.receive(place(1, a));
    world.receive(place(2, b, [a.id]));
    expect(ids(world.bricks())).toEqual([b.id]);
  });

  it("ignores a load for a chunk dropped while it was on its way", () => {
    const world = loaded(0);
    world.requestChunks([EAST]);
    world.dropChunks([EAST]);
    world.receiveLoad([EAST], 0, [brick(CHUNK_STUDS, 0, 0)]);
    expect([...world.bricks()]).toEqual([]);
  });

  it("starting over keeps the old bricks shown until the fresh load replaces them", () => {
    const a = brick(0, 0, 0);
    const world = loaded(3, [a]);
    expect(world.rejoin()).toEqual([HOME]);
    expect(ids(world.bricks())).toEqual([a.id]);
    const b = brick(4, 0, 0);
    const diff = world.receiveLoad([HOME], 900, [a, b]);
    expect(diff).toEqual({ added: [b], removed: [], settled: [], painted: [], loaded: [HOME], dropped: [] });
    expect(world.appliedSeq).toBe(900);
  });
});

describe("this player's own changes", () => {
  it("shows a placed brick at once over what it overlaps, and the saved one changes nothing", () => {
    const a = brick(0, 0, 0);
    const world = loaded(0, [a]);
    const b = brick(1, 0, 0, "brick-1x1");
    const { pending, diff } = world.addPending({ kind: "place", brick: b });
    expect(diff).toEqual({ added: [b], removed: [a], settled: [], painted: [], loaded: [], dropped: [] });
    expect(world.isPending(b.id)).toBe(true);

    expect(world.receive(place(1, b, [a.id]))).toEqual({ added: [], removed: [], settled: [], painted: [], loaded: [], dropped: [] });
    expect(world.settlePending(pending, 1)).toEqual({ added: [], removed: [], settled: [b.id], painted: [], loaded: [], dropped: [] });
    expect(world.isPending(b.id)).toBe(false);
    expect(ids(world.bricks())).toEqual([b.id]);
  });

  it("undoes a refused change, bringing back what it hid", () => {
    const a = brick(0, 0, 0);
    const world = loaded(0, [a]);
    const b = brick(1, 0, 0, "brick-1x1");
    const { pending } = world.addPending({ kind: "place", brick: b });
    expect(world.settlePending(pending, null)).toEqual({ added: [a], removed: [b], settled: [b.id], painted: [], loaded: [], dropped: [] });
  });

  it("keeps a saved change pending until the world has applied up to it", () => {
    const a = brick(0, 0, 0);
    const world = loaded(0, [a]);
    const { pending } = world.addPending({ kind: "remove", id: a.id });
    // Saved as 3 while 1 and 2 are still on their way: a stays hidden, not flickering back.
    world.receive(remove(3, a.id));
    world.settlePending(pending, 3);
    expect(world.brick(a.id)).toBeUndefined();
    expect(world.isPending(a.id)).toBe(true);
    world.receive(place(1, brick(20, 0, 0)));
    world.receive(place(2, brick(20, 3, 0)));
    expect(world.isPending(a.id)).toBe(false);
    expect(world.brick(a.id)).toBeUndefined();
  });

  it("a newer pending brick hides an older one it overlaps", () => {
    const world = loaded(0);
    const first = brick(0, 0, 0);
    const second = brick(2, 0, 0);
    world.addPending({ kind: "place", brick: first });
    world.addPending({ kind: "place", brick: second });
    expect(ids(world.bricks())).toEqual([second.id]);
  });
});

describe("moving a piece", () => {
  const EAST = chunkOf({ x: CHUNK_STUDS, z: 0 });
  const moveTo = (b: Brick, x: number, y: number, z: number): Brick => ({ ...b, x, y, z });

  it("is one change the store numbers and applies whole, removing what it lands on outside the piece", async () => {
    const store = createMemoryStore();
    const world = await store.create("Moves");
    if (world === "taken") throw new Error("unreachable");
    const base = brick(0, 0, 0);
    const top = brick(0, 3, 0);
    const there = brick(10, 0, 0, "brick-1x1");
    for (const b of [base, top, there]) await store.place(world.id, b);
    // Set beside itself, the piece lands over `there` and through its own old place.
    const piece = [moveTo(base, 9, 0, 0), moveTo(top, 9, 3, 0)];
    const saved = await store.move(world.id, piece);
    expect(saved).toMatchObject({ change: { seq: 4, moved: piece, removed: [there.id] }, tally: { seq: 4, bricks: 2 } });
    expect(ids((await store.load(world.id, [HOME]))?.bricks ?? [])).toEqual(ids(piece));
    expect(await store.since(world.id, 3, 10)).toMatchObject({ head: 4, changes: [{ seq: 4, moved: piece }] });
    // A piece one of whose bricks has gone, or is no longer as sent, is refused whole.
    await store.remove(world.id, top.id);
    expect(await store.move(world.id, [moveTo(base, 0, 0, 0), moveTo(top, 0, 3, 0)])).toBe("piece-changed");
    expect(await store.move(world.id, [{ ...base, color: 5 }])).toBe("piece-changed");
  });

  it("brings bricks across chunks, to a client holding either end or both", () => {
    const a = brick(30, 0, 0);
    const b = brick(30, 3, 0);
    const move: MoveChange = { seq: 1, moved: [moveTo(a, CHUNK_STUDS + 2, 0, 0), moveTo(b, CHUNK_STUDS + 2, 3, 0)], removed: [] };
    const both = new BrickWorld();
    both.requestChunks([HOME, EAST]);
    both.receiveLoad([HOME, EAST], 0, [a, b]);
    const diff = both.receive(move);
    expect(ids(diff.removed)).toEqual(ids([a, b]));
    expect(diff.added).toEqual(move.moved);
    expect([...both.bricks()]).toEqual(move.moved);
    // Holding only where it came from, it leaves; holding only where it lands, it arrives.
    const from = loaded(0, [a, b]);
    from.receive(move);
    expect([...from.bricks()]).toEqual([]);
    const to = new BrickWorld();
    to.requestChunks([EAST]);
    to.receiveLoad([EAST], 0, []);
    to.receive(move);
    expect([...to.bricks()]).toEqual(move.moved);
  });

  it("keeps the place a brick was known at later, whichever of a load and the move arrives first", () => {
    const a = brick(30, 0, 0);
    const moved = moveTo(a, CHUNK_STUDS + 2, 0, 0);
    const move: MoveChange = { seq: 2, moved: [moved], removed: [] };
    // EAST was read at 3, after the move, while HOME, read at 0, still holds the brick where it was.
    const ahead = loaded(0, [a]);
    ahead.requestChunks([EAST]);
    ahead.receiveLoad([EAST], 3, [moved]);
    expect([...ahead.bricks()]).toEqual([moved]);
    ahead.receive(place(1, brick(0, 6, 0)));
    ahead.receive(move);
    expect(ahead.brick(a.id)).toEqual(moved);
    // The move applied first, and then a load of HOME read before it still holding the brick where it was.
    const behind = new BrickWorld();
    behind.requestChunks([EAST]);
    behind.receiveLoad([EAST], 0, []);
    behind.receive(place(1, brick(CHUNK_STUDS + 10, 0, 0)));
    behind.requestChunks([HOME]);
    behind.receive(move);
    behind.receiveLoad([HOME], 1, [a]);
    expect(behind.brick(a.id)).toEqual(moved);
    expect([...behind.bricks()].filter((b) => b.id === a.id)).toHaveLength(1);
  });

  it("shows this player's move at once, over what it lands on, and undoes a refused one", () => {
    const a = brick(0, 0, 0);
    const there = brick(10, 0, 0, "brick-1x1");
    const world = loaded(0, [a, there]);
    const moved = moveTo(a, 9, 0, 0);
    const { pending, diff } = world.addPending({ kind: "move", bricks: [moved] });
    expect(ids(diff.removed)).toEqual(ids([a, there]));
    expect(diff.added).toEqual([moved]);
    expect(world.isPending(a.id)).toBe(true);
    expect(ids(world.bricks())).toEqual([a.id]);
    expect(world.settlePending(pending, null).added).toEqual(expect.arrayContaining([a, there]));
    expect(ids(world.bricks())).toEqual(ids([a, there]));
  });
});

describe("restyling a brick", () => {
  const GLASS = { color: 5, material: 1 } as const;

  it("travels from a request through the route and the store to every client, the brick changing where it stands", async () => {
    const store = createMemoryStore();
    const saved = await store.create("Restyle");
    if (saved === "taken") throw new Error("unreachable");
    const base = brick(0, 0, 0);
    const top = brick(0, 3, 0);
    for (const b of [base, top]) await store.place(saved.id, b);
    const world = loaded(2, [base, top]);
    const request = parseRequest(JSON.parse(JSON.stringify({ op: "restyle", world: saved.id, id: base.id, style: GLASS })));
    if (request === null) throw new Error("the restyle didn't parse");

    const reply = await handle(store, request);
    expect(reply.body).toMatchObject({ change: { seq: 3, restyle: { id: base.id, ...GLASS } }, tally: { seq: 3, bricks: 2 } });
    // Already in that style, or gone, it changes nothing and takes no number.
    expect((await handle(store, request)).body).toMatchObject({ change: null, tally: { seq: 3 } });
    expect((await store.restyle(saved.id, brick(9, 0, 9).id, GLASS))?.change).toBeNull();

    const sent = (await store.since(saved.id, 2, 10))?.changes[0];
    const change = parseSavedChange(JSON.parse(JSON.stringify(sent)));
    if (change === null) throw new Error("the saved restyle didn't parse");
    const restyled = { ...base, ...GLASS };
    expect(world.receive(change)).toEqual({ added: [restyled], removed: [base], settled: [], painted: [], loaded: [], dropped: [] });
    expect(world.inBox({ x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1 })).toEqual([restyled]);
    expect(ids(world.bricks())).toEqual(ids([base, top]));
    expect((await store.load(saved.id, [HOME]))?.bricks).toEqual(expect.arrayContaining([restyled, top]));
  });

  it("shows this player's restyle at once, and the saved one changes nothing", () => {
    const a = brick(0, 0, 0);
    const world = loaded(0, [a]);
    const restyled = { ...a, ...GLASS };
    const { pending, diff } = world.addPending({ kind: "restyle", id: a.id, style: GLASS });
    expect(diff).toEqual({ added: [restyled], removed: [a], settled: [], painted: [], loaded: [], dropped: [] });
    expect([...world.bricks()]).toEqual([restyled]);
    expect(world.receive({ seq: 1, restyle: { id: a.id, ...GLASS } })).toEqual({ added: [], removed: [], settled: [], painted: [], loaded: [], dropped: [] });
    expect(world.settlePending(pending, 1)).toEqual({ added: [], removed: [], settled: [a.id], painted: [], loaded: [], dropped: [] });
    expect(world.brick(a.id)).toEqual(restyled);
  });
});

describe("the spatial index", () => {
  it("finds overlaps reaching back across bucket edges and below zero", () => {
    const index = new SpatialIndex();
    const long = brick(-9, -4, -1, "brick-1x8");
    index.add(long);
    expect(index.overlapping(brick(-2, -2, -1, "plate-1x1"))).toEqual([long]);
    expect(index.overlapping(brick(-1, -2, -1, "plate-1x1"))).toEqual([]);
  });
});

describe("painting the ground", () => {
  const RED = colorIndex("Red");
  const BLUE = colorIndex("Blue");
  const GREEN = colorIndex("Green");
  const stroke = (color: number, size: BrushSize, ...stamps: GroundCell[]): Stroke => ({ color, size, stamps });
  const paint = (seq: number, s: Stroke): PaintChange => ({ seq, paint: s });
  // The four chunks round the origin, so strokes cross chunk edges and negative coordinates.
  const AROUND = [chunkOf({ x: 0, z: 0 }), chunkOf({ x: -1, z: 0 }), chunkOf({ x: 0, z: -1 }), chunkOf({ x: -1, z: -1 })];

  function holding(keys: string[], at = 0): BrickWorld {
    const world = new BrickWorld();
    world.requestChunks(keys);
    world.receiveLoad(keys, at, []);
    return world;
  }

  it("the last stroke the server took wins each cell, in whatever order they arrive, as the store keeps it", async () => {
    const strokes = [stroke(RED, 8, { x: 1, z: 1 }, { x: 3, z: 1 }), stroke(BLUE, 4, { x: 0, z: 0 }), stroke(GREEN, 1, { x: -1, z: 0 }, { x: 0, z: -1 })];
    const store = createMemoryStore();
    const saved = await store.create("Paint");
    if (saved === "taken") throw new Error("unreachable");
    const changes: PaintChange[] = [];
    for (const s of strokes) {
      const done = await store.paint(saved.id, s);
      if (done === null) throw new Error("unreachable");
      changes.push(done.change);
    }
    const world = holding(AROUND);
    for (const change of [...changes].reverse()) world.receive(change);

    expect(world.groundColor({ x: -1, z: 0 })).toBe(GREEN);
    expect(world.groundColor({ x: 0, z: 0 })).toBe(BLUE);
    expect(world.groundColor({ x: -2, z: -2 })).toBe(BLUE);
    expect(world.groundColor({ x: 2, z: 2 })).toBe(RED);
    expect(world.groundColor({ x: -3, z: -3 })).toBe(RED);
    expect(world.groundColor({ x: 7, z: 4 })).toBe(BARE);
    const loaded = await store.load(saved.id, AROUND);
    for (const key of AROUND) {
      const kept = loaded?.paint.find((p) => p.chunk === key);
      expect(world.groundOf(key)).toEqual(kept === undefined ? null : decodeCells(kept.cells));
    }
  });

  it("keeps a chunk painted back to bare as nothing", async () => {
    const store = createMemoryStore();
    const saved = await store.create("Bare");
    if (saved === "taken") throw new Error("unreachable");
    await store.paint(saved.id, stroke(RED, 2, { x: 0, z: 0 }));
    await store.paint(saved.id, stroke(BARE, 4, { x: 0, z: 0 }));
    expect((await store.load(saved.id, AROUND))?.paint).toEqual([]);
  });

  it("shows this player's stroke at once, then whatever the server took after it", () => {
    const world = holding([HOME]);
    const mine = stroke(RED, 2, { x: 5, z: 5 });
    const { pending, diff } = world.addPending({ kind: "paint", stroke: mine });
    expect(diff.painted).toEqual([HOME]);
    expect(world.groundColor({ x: 4, z: 4 })).toBe(RED);
    // Saved as 1, and someone's stroke over it saved as 2, arriving first.
    world.receive(paint(2, stroke(BLUE, 1, { x: 4, z: 4 })));
    world.settlePending(pending, 1);
    expect(world.groundColor({ x: 4, z: 4 })).toBe(RED);
    world.receive(paint(1, mine));
    expect(world.groundColor({ x: 4, z: 4 })).toBe(BLUE);
    expect(world.groundColor({ x: 5, z: 5 })).toBe(RED);
  });

  it("reports the chunks a load brings paint to, so they are drawn", () => {
    const world = new BrickWorld();
    world.requestChunks([HOME]);
    const cells = new Uint8Array(32 * 32).fill(RED);
    expect(world.receiveLoad([HOME], 0, [], [{ chunk: HOME, cells: encodeCells(cells) }]).painted).toEqual([HOME]);
  });

  it("brings a chunk loaded later up to the strokes applied meanwhile, and never applies an older one over a newer", () => {
    const EAST = chunkOf({ x: CHUNK_STUDS, z: 0 });
    const world = holding([HOME]);
    world.requestChunks([EAST]);
    // While the load is out: 1 paints across both chunks; the load, read at 1, holds it.
    world.receive(paint(1, stroke(RED, 4, { x: CHUNK_STUDS, z: 0 })));
    world.receive(paint(2, stroke(BLUE, 1, { x: CHUNK_STUDS, z: 0 })));
    const cells = new Uint8Array(32 * 32).fill(BARE);
    cells[0] = RED;
    cells[1] = RED;
    world.receiveLoad([EAST], 1, [], [{ chunk: EAST, cells: encodeCells(cells) }]);
    expect(world.groundColor({ x: CHUNK_STUDS, z: 0 })).toBe(BLUE);
    expect(world.groundColor({ x: CHUNK_STUDS + 1, z: 0 })).toBe(RED);
    expect(world.groundColor({ x: CHUNK_STUDS - 1, z: 0 })).toBe(RED);
    // A stroke the load already holds, arriving late, changes nothing.
    world.receive(paint(1, stroke(RED, 4, { x: CHUNK_STUDS, z: 0 })));
    expect(world.groundColor({ x: CHUNK_STUDS, z: 0 })).toBe(BLUE);
  });
});
