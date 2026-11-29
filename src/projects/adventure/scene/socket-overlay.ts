import type { LineSocket, WaySocket } from "@/shared/lib/physics/sockets";
import { cellOfSocket, lineSocketsOf, linesMeet, waySocketsAmong, waysMeet } from "../sockets";
import type { Placement } from "../town";
import { SocketMarks } from "./socket-marks";

/** How far round the player, in cells, the ways' sockets are drawn. */
const REACH = 4;
/** The land itself: it offers its sockets to the ways beside it, and is no way to mark. */
const LAND = "ground_grass";

/**
 * The debug overlay's sockets: those of every way and line round a player (the
 * map's pieces, and the ground's tiles and cliffs), each green where it joins a
 * neighbour and red, with its height, where it meets nothing at its height.
 * The land's own sockets are joined to but not drawn, and only the topmost
 * surface in a cell offers any (`waySocketsAmong`). Drawn again only when the
 * player moves to another cell or the colliders change, which every edit of the
 * map does.
 */
export class SocketOverlay {
  private readonly marks = new SocketMarks();
  readonly group = this.marks.group;
  private drawn = "";

  constructor() {
    this.group.visible = false;
  }

  /** Draw the sockets round a point, as of the colliders' `version`, from the pieces `around` gives between two corner cells; or nothing, when `shown` is off. */
  update(shown: boolean, x: number, z: number, version: number, around: (x0: number, z0: number, x1: number, z1: number) => Placement[]): void {
    this.group.visible = shown;
    if (!shown) return;
    const [cx, cz] = [Math.floor(x), Math.floor(z)];
    const key = `${cx},${cz},${version}`;
    if (key === this.drawn) return;
    this.drawn = key;
    this.marks.clear();
    const pieces = around(cx - REACH - 1, cz - REACH - 1, cx + REACH + 1, cz + REACH + 1);
    const byCell = new Map<string, WaySocket[]>();
    const ways: { socket: WaySocket; drawn: boolean }[] = [];
    const lines: { socket: LineSocket; drawn: boolean }[] = [];
    const near = ([sx, sz]: readonly [number, number]): boolean => Math.abs(sx - cx) <= REACH && Math.abs(sz - cz) <= REACH;
    for (const { socket, placement } of waySocketsAmong(pieces)) {
      const cell = cellOfSocket(socket);
      const at = `${cell[0]},${cell[1]}`;
      byCell.set(at, [...(byCell.get(at) ?? []), socket]);
      ways.push({ socket, drawn: placement.piece !== LAND && near(cell) });
    }
    for (const p of pieces) for (const socket of lineSocketsOf(p)) lines.push({ socket, drawn: near([Math.floor(socket.at[0]), Math.floor(socket.at[1])]) });
    for (const { socket, drawn } of ways) {
      if (!drawn) continue;
      const [nx, nz] = cellOfSocket(socket);
      const joined = (byCell.get(`${nx + socket.out[0]},${nz + socket.out[1]}`) ?? []).some((other) => waysMeet(socket, other));
      this.marks.way(socket, joined ? "joined" : "unjoined", !joined);
    }
    for (const { socket, drawn } of lines) {
      if (!drawn) continue;
      const joined = lines.some((other) => other.socket !== socket && linesMeet(socket, other.socket));
      this.marks.line(socket, joined ? "joined" : "unjoined", !joined);
    }
  }
}
