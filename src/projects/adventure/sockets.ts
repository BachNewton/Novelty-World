import { facing, linesJoin, putLineSocket, putWaySocket, waysJoin, type Direction, type LineSocket, type Put, type WaySocket } from "@/shared/lib/physics/sockets";
import { fittingOf, WALKER } from "./colliders";
import { EVERY_PIECE, ownName, type KitPiece } from "./kit";
import { LIP } from "./physics";
import { LANDINGS, LINE_SOCKETS, WAY_SOCKETS } from "./socket-catalogue";
import type { Placement } from "./town";

/**
 * The kits' pieces that join one another, by family, and how they join: each
 * piece's sockets are measured from its geometry (`src/shared/lib/physics/sockets.ts`)
 * by `tools/socket-catalogue.ts`, which writes them into `socket-catalogue.ts`.
 * A family only says which kind of socket a piece has; where its sockets are
 * is always measured. Climbs and landings are found from geometry; the rest
 * by the kits' names for them.
 *
 * - **Flat ways**: the Nature Kit's plank and stone paths, the town's paving
 *   and its floor of planks, and the Mini Forest's decks: its bridge and its
 *   building's platform.
 * - **Climbs**: every piece colliders climb (stairs, cliff steps, ramps, sloped
 *   paving, bridges).
 * - **Landings**: every support (`SUPPORTS`, measured by `supportOf`) a
 *   body walks across on top (`LANDINGS`): a block, a plinth, a rock.
 * - **The ground**: the Nature Kit's tiles of grass, path and river, which the
 *   ground lays, the land's own sockets.
 * - **Lines**: fences and hedges, along the cells' edges, and the Graveyard
 *   Kit's iron fences and its brick and stone walls.
 *
 * Each kit names its own: the Graveyard Kit's `road` is loose flagstones, not
 * the town's paving, so a family's names are read whole, kit and all.
 */
export type Family = "flat" | "climb" | "landing" | "ground" | "line";

const FAMILIES: readonly [Family, RegExp][] = [
  ["ground", /^ground_(grass|path|river)/],
  ["line", /^(fence|hedge|graveyard\/(fence|iron-fence(?!-bar)|brick-wall|stone-wall)|forest\/fence)/],
  ["flat", /^(path_|road(-bend|-corner|-corner-inner|-curb|-curb-end|-edge)?$|planks|forest\/(bridge|building-platform)$)/],
];

const SUPPORTING: ReadonlySet<KitPiece> = new Set(LANDINGS);

/**
 * Whether a piece is a bridge, by its name in its own kit as the climbs are
 * (the Nature Kit's sides, centres and round spans, the Mini Forest's rope
 * bridge): a bridge is held up by what it joins, never by anything under it.
 */
export const isBridge = (piece: KitPiece): boolean => /^bridge(_|$)/.test(ownName(piece));

/** A piece's family, or null for one that joins nothing; `supporting` says which pieces are landings, the catalogue's unless a tool measuring them says. */
export function familyOf(piece: KitPiece, supporting: ReadonlySet<KitPiece> = SUPPORTING): Family | null {
  if (fittingOf(piece).climbed) return "climb";
  return FAMILIES.find(([, pieces]) => pieces.test(piece))?.[0] ?? (supporting.has(piece) ? "landing" : null);
}

/** How near two sockets' heights must be to join: the lip a walk carries a body over in play (`LIP`), a step it never notices. */
export const MEET = LIP;

/** Whether two way sockets, where they are put, join. */
export const waysMeet = (a: WaySocket, b: WaySocket): boolean => waysJoin(a, b, MEET);

/** Whether two line sockets, where they are put, join. */
export const linesMeet = (a: LineSocket, b: LineSocket): boolean => linesJoin(a, b, MEET);

/** Every piece of every kit that joins others, town first. */
export const JOINING: readonly KitPiece[] = EVERY_PIECE.filter((p) => familyOf(p) !== null);

/** A placement as a put: its cell's middle, its height, its turns and its mirror. */
export function putOf(p: Placement): Put {
  return { turn: p.turn ?? 0, mirror: p.mirror === true, x: p.x + 0.5, y: p.y ?? 0, z: p.z + 0.5 };
}

/** A placement's way sockets where it puts them. */
export function waySocketsOf(p: Placement): WaySocket[] {
  return (WAY_SOCKETS[p.piece] ?? []).map((s) => putWaySocket(s, putOf(p)));
}

/**
 * The way sockets of placements laid together, each with its placement, where
 * only the topmost surface in a cell offers any: a piece under another laid
 * level across the cell on it, higher, with no room for a body between, is
 * covered by it, as a support is by the paving laid on it; what is walked on
 * is what joins. The ground under a loft a body walks under still offers its
 * own, and so does the ground beside a flight's slope.
 */
export function waySocketsAmong(placements: readonly Placement[]): { socket: WaySocket; placement: Placement }[] {
  const all = placements.flatMap((placement) => waySocketsOf(placement).map((socket) => ({ socket, placement })));
  const byCell = new Map<string, Map<Placement, { low: number; high: number }>>();
  for (const { socket, placement } of all) {
    const key = cellOfSocket(socket).join(",");
    const cell = byCell.get(key) ?? new Map<Placement, { low: number; high: number }>();
    byCell.set(key, cell);
    const range = cell.get(placement) ?? { low: Infinity, high: -Infinity };
    for (const t of socket.stretches) [range.low, range.high] = [Math.min(range.low, t.y), Math.max(range.high, t.y)];
    cell.set(placement, range);
  }
  return all.filter(({ socket, placement }) => {
    const cell = byCell.get(cellOfSocket(socket).join(",")) ?? new Map<Placement, { low: number; high: number }>();
    const own = cell.get(placement);
    // Covered by another lying on it, level across the cell, higher, and with no room for a body between.
    const covers = ([other, range]: [Placement, { low: number; high: number }]): boolean =>
      other !== placement && own !== undefined && range.high - range.low <= MEET && range.high > own.high + 1e-6 && range.low >= own.high - MEET && range.low - own.high < WALKER.height;
    return own === undefined || ![...cell].some(covers);
  });
}

/** A placement's line sockets where it puts them. */
export function lineSocketsOf(p: Placement): LineSocket[] {
  return (LINE_SOCKETS[p.piece] ?? []).map((s) => putLineSocket(s, putOf(p)));
}

/** The cell a way socket's cell middle is in, by its −x, −z corner. */
export const cellOfSocket = (s: WaySocket): Direction => [Math.floor(s.cell[0]), Math.floor(s.cell[1])];

/** The ground's own step: a tile of the ground lies at a whole number of half storeys, as a cell's height is counted. */
const GROUND_STEP = 0.5;

/** The height a piece is laid at to bring a socket of its to a height `dy` above it: as it is, but a tile of the ground on the ground's own steps. */
const laidAt = (piece: KitPiece, dy: number): number => round(familyOf(piece) === "ground" ? Math.round(dy / GROUND_STEP) * GROUND_STEP : dy);

/** How far up or down a joining piece is looked for: a storey and a half, past the tallest climb. */
const REACH = 1.5;

/** A piece joined to another's socket: the placement that joins it, and which of its sockets does. */
export interface Join {
  placement: Placement;
  /** Its socket that joins, where the placement puts it. */
  joined: WaySocket | LineSocket;
}

/**
 * Every way a piece joins a way socket, from every kit: each piece, turned
 * each way, mirrored or not, put in the cell the socket leads to at the height
 * that brings one of its sockets level with it, wherever that socket then
 * joins it: heights are whatever the kits' pieces reach, never a grid, but
 * for the ground's own tiles, on its half-storey steps. Placements of one piece that
 * meet the socket alike are one: they differ only away from the join.
 */
export function joinsOf(socket: WaySocket): Join[] {
  const joins: Join[] = [];
  const seen = new Set<string>();
  const into: Direction = [socket.cell[0] + socket.out[0], socket.cell[1] + socket.out[1]];
  for (const piece of JOINING) {
    const own = WAY_SOCKETS[piece] ?? [];
    for (const mirror of [false, true]) {
      for (let turn = 0; turn < 4; turn++) {
        for (const candidate of own) {
          const level = putWaySocket(candidate, { turn, mirror, x: 0, y: 0, z: 0 });
          if (level.out[0] !== -socket.out[0] || level.out[1] !== -socket.out[1]) continue;
          // Its cell on the cell the socket leads to; its height by its stretch nearest the socket's.
          const [x, z] = [into[0] - level.cell[0] - 0.5, into[1] - level.cell[1] - 0.5];
          const heights = new Set(level.stretches.flatMap((s) => socket.stretches.map((t) => laidAt(piece, t.y - s.y))));
          for (const dy of heights) {
            if (Math.abs(dy) > REACH) continue;
            const placement: Placement = { piece, x: Math.round(x), z: Math.round(z), ...(dy === 0 ? {} : { y: round(dy) }), ...(turn === 0 ? {} : { turn }), ...(mirror ? { mirror } : {}) };
            const put = waySocketsOf(placement);
            const joined = put.find((s) => facing(socket, s) && waysMeet(socket, s));
            if (joined === undefined) continue;
            const key = `${piece}|${JSON.stringify(put.map(roundSocket).sort())}`;
            if (seen.has(key)) continue;
            seen.add(key);
            joins.push({ placement, joined });
          }
        }
      }
    }
  }
  return joins;
}

/** Every way a piece joins a line socket, from every kit: each line piece turned and mirrored, in the cell that brings one of its ends onto the socket's, at the height that brings it level with it. */
export function lineJoinsOf(socket: LineSocket): Join[] {
  const joins: Join[] = [];
  const seen = new Set<string>();
  for (const piece of JOINING) {
    for (const end of LINE_SOCKETS[piece] ?? []) {
      for (const mirror of [false, true]) {
        for (let turn = 0; turn < 4; turn++) {
          const level = putLineSocket(end, { turn, mirror, x: 0, y: 0, z: 0 });
          const [x, z] = [Math.round(socket.at[0] - level.at[0] - 0.5), Math.round(socket.at[1] - level.at[1] - 0.5)];
          const dy = laidAt(piece, socket.y - level.y);
          if (Math.abs(dy) > REACH) continue;
          const placement: Placement = { piece, x, z, ...(dy === 0 ? {} : { y: dy }), ...(turn === 0 ? {} : { turn }), ...(mirror ? { mirror } : {}) };
          const put = lineSocketsOf(placement);
          const joined = put.find((s) => linesMeet(socket, s));
          if (joined === undefined) continue;
          const key = `${piece}|${JSON.stringify(put.map((s) => [s.at.map(round), round(s.y), s.out]).sort())}`;
          if (seen.has(key)) continue;
          seen.add(key);
          joins.push({ placement, joined });
        }
      }
    }
  }
  return joins;
}

/** What a cell asks of a piece on each side: the socket it must join there, from its neighbour; a side asking nothing takes anything. */
export type Asked = readonly WaySocket[];

/**
 * The placements in a cell, by its −x, −z corner, that join every socket asked
 * of it: each single-cell way of every kit turned each way and mirrored or
 * not, at each height that brings one of its sockets level with one asked.
 * None is a gap in the kits.
 */
export function fitting(x: number, z: number, asked: Asked): Placement[] {
  const found: Placement[] = [];
  const wanted = asked.flatMap((a) => a.stretches.map((t) => t.y));
  for (const piece of JOINING) {
    const own = WAY_SOCKETS[piece];
    if (own === undefined || own.some((s) => s.cell[0] !== 0 || s.cell[1] !== 0)) continue;
    const heights = new Set(own.flatMap((s) => s.stretches.flatMap((t) => wanted.map((w) => laidAt(piece, w - t.y)))));
    for (const y of heights) {
      for (const mirror of [false, true]) {
        for (let turn = 0; turn < 4; turn++) {
          const placement: Placement = { piece, x, z, ...(y === 0 ? {} : { y }), ...(turn === 0 ? {} : { turn }), ...(mirror ? { mirror } : {}) };
          const put = waySocketsOf(placement);
          if (asked.every((a) => put.some((s) => waysMeet(a, s)))) found.push(placement);
        }
      }
    }
  }
  return found;
}

const round = (v: number): number => Math.round(v * 1000) / 1000 + 0;
const roundSocket = (s: WaySocket): string => JSON.stringify([s.cell.map(round), s.out, s.stretches.map((t) => [round(t.from), round(t.to), round(t.y)])]);
