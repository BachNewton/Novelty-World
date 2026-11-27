import { putWaySocket, type LineSocket, type WaySocket } from "@/shared/lib/physics/sockets";
import { holdUp, type SolidOf } from "./support";
import { NATURE_KIT_PIECES } from "./nature-kit";
import type { KitPiece } from "./kit";
import { SUPPORTS } from "./socket-catalogue";
import { cellOfSocket, familyOf, JOINING, joinsOf, lineJoinsOf, lineSocketsOf, waySocketsOf, type Family, type Join } from "./sockets";
import type { Placement } from "./town";

/**
 * One join laid on the bench: a copy of the chosen piece, the piece joined to
 * it, the sockets that meet, and what holds them up, all where they are put,
 * the pair raised together so the lower stands on the floor.
 */
export interface LaidJoin {
  base: Placement;
  /** The chosen piece's socket the join is made at. */
  socket: WaySocket | LineSocket;
  join: Join;
  /** What holds the two up: supports and the cliffs round raised ground (`support.ts`). */
  built: Placement[];
  /** Why the two can't both be held up, where they can't: a join the sockets allow and the held-up rule refuses. */
  failure: string | null;
  /** What about holding them up is more than the plain case. */
  unusual: string[];
  /** How far the pair is raised to stand on the floor. */
  lift: number;
}

/** A row of joins, titled with what it shows. */
export interface JoinRow {
  title: string;
  at: readonly [x: number, z: number];
}

export interface JoinsLayout {
  rows: JoinRow[];
  joins: LaidJoin[];
  /** How far the layout reaches from the origin, in cells, along either axis. */
  reach: number;
  /** How many joins the sockets allow, and how many of them are held up. */
  met: number;
  held: number;
}

/** Where the first join is laid: beside the player, who starts at the origin. */
const START: readonly [number, number] = [1, 2];
/** How wide a row of joins runs before the next line, in cells, and the cells left between joins and between lines. */
const ROW_WIDTH = 40;
const GAP = 2;

const SIDE_NAMES: Record<string, string> = { "1,0": "+x", "-1,0": "−x", "0,1": "+z", "0,-1": "−z" };

/**
 * Every piece a joins view may lay: the joining pieces, the supports, and the
 * Nature Kit's grey cliffs, which stand round raised ground: loaded before the
 * view is laid, since what holds a join up is read from the pieces' geometry.
 */
export const LAID: readonly KitPiece[] = [...new Set([...JOINING, ...SUPPORTS.map((s) => s.piece), ...NATURE_KIT_PIECES.filter((p) => /^cliff_.*_stone$/.test(p))])];

/** A join of a piece at its socket, raised to stand on the floor and held up. */
function laid(base: Placement, socket: WaySocket | LineSocket, join: Join, solid: SolidOf): LaidJoin {
  const lift = Math.max(0, -(join.placement.y ?? 0));
  const raise = (p: Placement): Placement => (lift === 0 ? p : { ...p, y: (p.y ?? 0) + lift });
  const raised = { base: raise(base), placement: raise(join.placement) };
  const held = holdUp([raised.base, raised.placement], solid);
  return { base: raised.base, socket, join: { placement: raised.placement, joined: join.joined }, built: held.built, failure: held.failure, unusual: held.unusual, lift };
}

/** A piece's joins at each of its sockets, the sockets whose joins are alike but for a turn or a mirror (a landing's four sides) as one. */
function groupsOf(piece: KitPiece, solid: SolidOf): { sockets: (WaySocket | LineSocket)[]; joins: LaidJoin[] }[] {
  const origin: Placement = { piece, x: 0, z: 0 };
  const groups = new Map<string, { sockets: (WaySocket | LineSocket)[]; joins: LaidJoin[] }>();
  for (const socket of waySocketsOf(origin)) {
    const key = profileOf(socket);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { sockets: [socket], joins: joinsOf(socket).map((j) => laid(origin, socket, j, solid)) });
    else group.sockets.push(socket);
  }
  lineSocketsOf(origin).forEach((socket, i) => groups.set(`line ${i}`, { sockets: [socket], joins: lineJoinsOf(socket).map((j) => laid(origin, socket, j, solid)) }));
  return [...groups.values()];
}

/**
 * The joins view of a piece (`?view=joins&piece=…`): the piece unturned,
 * joined to every piece its sockets say fits it and that can be held up with
 * it, each join a copy of the piece and the one joined to it with what holds
 * them up, laid as a builder lays them, so a step, a gap or an overlap where
 * they meet is seen. A row for each of its sockets; each row runs on in lines.
 */
export function joinsLayout(piece: KitPiece, solid: SolidOf): JoinsLayout {
  const groups = groupsOf(piece, solid);
  const all = groups.flatMap((g) => g.joins);
  const rows = groups.map(({ sockets, joins }) => {
    const held = joins.filter((j) => j.failure === null);
    return { title: `${titleOf(sockets)}: ${held.length} joins`, joins: held };
  });
  return { ...laidOut(rows), met: all.length, held: all.filter((j) => j.failure === null).length };
}

/** The piece each family is shown by in the summary. */
const REPRESENTATIVES: Record<Family, KitPiece> = { flat: "road", climb: "stairs-wood", landing: "cliff_block_stone", ground: "ground_pathStraight", line: "fence" };

/**
 * The review's summary of every join (`?view=joins&summary`), small enough to
 * look at whole: for each family, its representative's first socket joined to
 * one piece of each family at each height that fits it; then one join of each
 * way a join the sockets allow fails to be held up, built as far as it goes;
 * and one of each way a join is held up that is more than the plain case (a
 * stack, a support from the other kit, a piece standing in for a cliff).
 */
export function summaryLayout(solid: SolidOf): JoinsLayout {
  const rows: { title: string; joins: LaidJoin[] }[] = [];
  for (const [family, piece] of Object.entries(REPRESENTATIVES)) {
    const [first] = groupsOf(piece, solid);
    const seen = new Set<string>();
    const sample = first.joins.filter((j) => {
      const key = `${familyOf(j.join.placement.piece)} ${j.join.placement.y ?? 0}`;
      if (j.failure !== null || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    rows.push({ title: `${family}: ${piece} at ${titleOf(first.sockets)}, one of each family and height that joins it`, joins: sample });
  }
  const failures = new Map<string, LaidJoin>();
  const unusual = new Map<string, LaidJoin>();
  let met = 0;
  let held = 0;
  for (const piece of JOINING) {
    for (const { joins } of groupsOf(piece, solid)) {
      for (const j of joins) {
        met++;
        if (j.failure !== null) {
          if (!failures.has(j.failure)) failures.set(j.failure, j);
          continue;
        }
        held++;
        for (const u of j.unusual) if (!unusual.has(u)) unusual.set(u, j);
      }
    }
  }
  rows.push({ title: `${met - held} of ${met} joins the sockets allow can't be held up: one of each way`, joins: [...failures.values()] });
  rows.push({ title: "Held up by more than the plain case: one of each way", joins: [...unusual.values()] });
  return { ...laidOut(rows), met, held };
}

/** Rows of joins laid in lines, each join clear of the next. */
function laidOut(rows: readonly { title: string; joins: readonly LaidJoin[] }[]): { rows: JoinRow[]; joins: LaidJoin[]; reach: number } {
  const titled: JoinRow[] = [];
  const joins: LaidJoin[] = [];
  let z = START[1];
  let reach = 0;
  for (const row of rows) {
    titled.push({ title: row.title, at: [START[0], z] });
    z += 1;
    let x = START[0];
    let deepest = 0;
    for (const join of row.joins) {
      const cells = [...cellsOf(join.base), ...cellsOf(join.join.placement), ...join.built.map((p): readonly [number, number] => [p.x, p.z])];
      const [minX, maxX, minZ, maxZ] = [Math.min(...cells.map((c) => c[0])), Math.max(...cells.map((c) => c[0])), Math.min(...cells.map((c) => c[1])), Math.max(...cells.map((c) => c[1]))];
      if (x > START[0] && x + maxX - minX >= START[0] + ROW_WIDTH) {
        x = START[0];
        z += deepest + GAP;
        deepest = 0;
      }
      joins.push(moved(join, x - minX, z - minZ));
      deepest = Math.max(deepest, maxZ - minZ + 1);
      reach = Math.max(reach, x + maxX - minX + 1, z + maxZ - minZ + 1);
      x += maxX - minX + 1 + GAP;
    }
    z += deepest + GAP + 1;
  }
  return { rows: titled, joins, reach };
}

/** A laid join moved across the grid, everything in it. */
function moved(j: LaidJoin, dx: number, dz: number): LaidJoin {
  const place = (p: Placement): Placement => ({ ...p, x: p.x + dx, z: p.z + dz });
  return { ...j, base: place(j.base), socket: movedSocket(j.socket, dx, dz), join: { placement: place(j.join.placement), joined: movedSocket(j.join.joined, dx, dz) }, built: j.built.map(place) };
}

/** The cells a placement fills, by their −x, −z corners: those its sockets are on, or its own. */
function cellsOf(p: Placement): (readonly [number, number])[] {
  const cells = waySocketsOf(p).map(cellOfSocket);
  return cells.length > 0 ? cells : [[p.x, p.z]];
}

/** A socket moved across the grid. */
function movedSocket<S extends WaySocket | LineSocket>(socket: S, dx: number, dz: number): S {
  if ("cell" in socket) return { ...socket, cell: [socket.cell[0] + dx, socket.cell[1] + dz] };
  return { ...socket, at: [socket.at[0] + dx, socket.at[1] + dz] };
}

/** A way socket's stretches seen looking out across its side, the same whichever side it is on and either way round. */
function profileOf(socket: WaySocket): string {
  const outward = [0, 1, 2, 3].map((turn) => putWaySocket(socket, { turn, mirror: false, x: 0, y: 0, z: 0 })).find((s) => s.out[0] === 1 && s.out[1] === 0);
  if (outward === undefined) throw new Error("adventure: a socket that no turn faces +x");
  const say = (stretches: readonly { from: number; to: number; y: number }[]): string => JSON.stringify(stretches.map((s) => [s.from, s.to, s.y].map((v) => Math.round(v * 100))));
  const mirrored = [...outward.stretches].map((s) => ({ from: -s.to, to: -s.from, y: s.y })).sort((a, b) => a.from - b.from);
  return [say(outward.stretches), say(mirrored)].sort()[0];
}

function titleOf(sockets: readonly (WaySocket | LineSocket)[]): string {
  return sockets
    .map((s) => ("cell" in s ? `${SIDE_NAMES[s.out.join(",")]}${s.cell[0] !== 0.5 || s.cell[1] !== 0.5 ? ` of ${Math.floor(s.cell[0])},${Math.floor(s.cell[1])}` : ""}` : `end ${s.at.map((v) => v.toFixed(2)).join(", ")}`))
    .join("  ");
}
