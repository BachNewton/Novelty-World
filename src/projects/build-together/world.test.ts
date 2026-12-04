import { describe, expect, it } from "vitest";
import { createMemoryStore } from "./memory-store";
import { brickCells, brickColumns, SHAPES, type ShapeId } from "./shapes";
import type { Brick, Turn } from "./types";
import { brickBox, bricksOverlap, BrickWorld, chunkOf, chunksReaching, CHUNK_STUDS, SpatialIndex, type SavedChange } from "./world";

let next = 0;
function brick(x: number, y: number, z: number, shape: ShapeId = "brick-2x4", turn: Turn = 0): Brick {
  next += 1;
  return { id: `00000000-0000-0000-0000-${String(next).padStart(12, "0")}`, shape, x, y, z, turn, color: 0 };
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
    expect(world.receive(place(1, a))).toEqual({ added: [], removed: [], settled: [] });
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
    expect(diff).toEqual({ added: [b], removed: [], settled: [] });
    expect(world.appliedSeq).toBe(900);
  });
});

describe("this player's own changes", () => {
  it("shows a placed brick at once over what it overlaps, and the saved one changes nothing", () => {
    const a = brick(0, 0, 0);
    const world = loaded(0, [a]);
    const b = brick(1, 0, 0, "brick-1x1");
    const { pending, diff } = world.addPending({ kind: "place", brick: b });
    expect(diff).toEqual({ added: [b], removed: [a], settled: [] });
    expect(world.isPending(b.id)).toBe(true);

    expect(world.receive(place(1, b, [a.id]))).toEqual({ added: [], removed: [], settled: [] });
    expect(world.settlePending(pending, 1)).toEqual({ added: [], removed: [], settled: [b.id] });
    expect(world.isPending(b.id)).toBe(false);
    expect(ids(world.bricks())).toEqual([b.id]);
  });

  it("undoes a refused change, bringing back what it hid", () => {
    const a = brick(0, 0, 0);
    const world = loaded(0, [a]);
    const b = brick(1, 0, 0, "brick-1x1");
    const { pending } = world.addPending({ kind: "place", brick: b });
    expect(world.settlePending(pending, null)).toEqual({ added: [a], removed: [b], settled: [b.id] });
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

describe("the spatial index", () => {
  it("finds overlaps reaching back across bucket edges and below zero", () => {
    const index = new SpatialIndex();
    const long = brick(-9, -4, -1, "brick-1x8");
    index.add(long);
    expect(index.overlapping(brick(-2, -2, -1, "plate-1x1"))).toEqual([long]);
    expect(index.overlapping(brick(-1, -2, -1, "plate-1x1"))).toEqual([]);
  });
});
