import { LIT_TONES, PAINTS, PATTERNS, SURFACE_STRIDE, Shell, type Finish, type Paint, type Side, type Soup, type V3 } from "../art/dealers/shell";
import type { PlanRect, Space } from "../walk-in/place";

/*
 * A building's faces from what it's built of, each once. Boxes make one surface between them: where one covers
 * another's face the face is left out, and where two share a plane the later one has it, so no two faces fight and
 * none is drawn inside a wall. Each face then goes to whoever looks at it: cut along the rooms' spaces, what looks
 * into a room is that room's, lit by its light, and the rest is out in the world. So the house seen from the road,
 * through its glass and from inside is one building, with one wall between.
 */

export interface Coat {
  paint: Paint;
  finish?: Finish;
}

/** A room as its faces are sorted: its space, and what its walls, floor and ceiling wear. */
export interface FacedRoom {
  spaces: readonly Space[];
  walls: Coat;
  floor: Coat;
  ceiling: Coat;
}

export interface Block extends Space {
  coat: Coat;
  /** What its faces wear inside a room, or the room's own walls, floor and ceiling where it's `lined`. */
  inside?: Coat;
  lined: boolean;
  /** Only the near version has it. */
  detail: boolean;
  /** The heights its sides' shade runs between, darker at the foot; none for an even shade. */
  shaded?: readonly [foot: number, head: number];
}

/** A model's faces, out in the world and looking into rooms. */
export interface Sorted {
  outside: Shell;
  inside: Shell;
}

const NEAR_M = 0.0005;
/** A piece's triangle is sorted by this far in front of it, so one lying on a room's edge looks the way it faces. */
const IN_FRONT_M = 0.004;
/** How much darker a wall is at its foot. */
const FOOT_SHADE = 0.88;
const SIDES: readonly (readonly [axis: 0 | 1 | 2, sign: 1 | -1, side: Side])[] = [
  [0, 1, "east"],
  [0, -1, "west"],
  [1, 1, "top"],
  [1, -1, "bottom"],
  [2, 1, "south"],
  [2, -1, "north"],
];
/** Each axis's own two across it. */
const ACROSS = [[2, 1], [0, 2], [0, 1]] as const;

function without(rects: readonly PlanRect[], [c0, d0, c1, d1]: PlanRect): PlanRect[] {
  return rects.flatMap((rect): PlanRect[] => {
    const [a0, b0, a1, b1] = rect;
    if (c0 >= a1 - NEAR_M || c1 <= a0 + NEAR_M || d0 >= b1 - NEAR_M || d1 <= b0 + NEAR_M) return [rect];
    const left: PlanRect[] = [];
    const [low, high] = [Math.max(b0, d0), Math.min(b1, d1)];
    if (low > b0 + NEAR_M) left.push([a0, b0, a1, low]);
    if (high < b1 - NEAR_M) left.push([a0, high, a1, b1]);
    if (c0 > a0 + NEAR_M) left.push([a0, low, c0, high]);
    if (c1 < a1 - NEAR_M) left.push([c1, low, a1, high]);
    return left;
  });
}

function within(rects: readonly PlanRect[], [c0, d0, c1, d1]: PlanRect): PlanRect[] {
  return rects.flatMap(([a0, b0, a1, b1]): PlanRect[] => {
    const [x0, y0, x1, y1] = [Math.max(a0, c0), Math.max(b0, d0), Math.min(a1, c1), Math.min(b1, d1)];
    return x1 - x0 > NEAR_M && y1 - y0 > NEAR_M ? [[x0, y0, x1, y1]] : [];
  });
}

/** A face's four corners, in order round it as seen from the side it faces. */
function cornersOf(axis: 0 | 1 | 2, sign: 1 | -1, at: number, [u0, v0, u1, v1]: PlanRect): [V3, V3, V3, V3] {
  if (axis === 0) return sign > 0 ? [[at, v0, u1], [at, v0, u0], [at, v1, u0], [at, v1, u1]] : [[at, v0, u0], [at, v0, u1], [at, v1, u1], [at, v1, u0]];
  if (axis === 1) return sign > 0 ? [[u0, at, v1], [u1, at, v1], [u1, at, v0], [u0, at, v0]] : [[u0, at, v0], [u1, at, v0], [u1, at, v1], [u0, at, v1]];
  return sign > 0 ? [[u0, v0, at], [u1, v0, at], [u1, v1, at], [u0, v1, at]] : [[u1, v0, at], [u0, v0, at], [u0, v1, at], [u1, v1, at]];
}

export function sortBlocks(blocks: readonly Block[], rooms: readonly FacedRoom[], into: Sorted) {
  blocks.forEach((block, index) => {
    for (const [axis, sign, side] of SIDES) {
      const plane = sign > 0 ? block.high[axis] : block.low[axis];
      const [u, v] = ACROSS[axis];
      const crossing = ({ low, high }: Space): PlanRect => [low[u], low[v], high[u], high[v]];
      const before = plane + sign * NEAR_M;
      let left: PlanRect[] = [crossing(block)];
      for (let other = 0; other < blocks.length && left.length > 0; other++) {
        if (other === index) continue;
        const { low, high } = blocks[other];
        const covers = low[axis] < before && high[axis] > before;
        const shares = other > index && Math.abs((sign > 0 ? high[axis] : low[axis]) - plane) < NEAR_M;
        if (covers || shares) left = without(left, crossing(blocks[other]));
      }
      if (left.length === 0) continue;

      const draw = (shell: Shell, rects: readonly PlanRect[], coat: Coat) => {
        // Boards run up a wall; on a floor, a soffit or a ceiling they are laid, or they'd cross it at 45 degrees.
        const given = coat.finish ?? {};
        const finish: Finish = axis === 1 && given.pattern === "boards" ? { ...given, pattern: "planks" } : given;
        for (const rect of rects) {
          const corners = cornersOf(axis, sign, plane, rect);
          let { shade } = finish;
          if (shade === undefined && block.shaded && axis !== 1) {
            const [foot, head] = block.shaded;
            shade = corners.map(([, y]) => FOOT_SHADE + (1 - FOOT_SHADE) * Math.min(1, Math.max(0, (y - foot) / (head - foot))));
          }
          shell.quad(...corners, coat.paint, { ...finish, shade });
        }
      };
      for (const room of rooms) {
        for (const space of room.spaces) {
          if (space.low[axis] > before || space.high[axis] < before) continue;
          const seen = within(left, crossing(space));
          if (seen.length === 0) continue;
          left = without(left, crossing(space));
          const lining = side === "top" ? room.floor : side === "bottom" ? room.ceiling : room.walls;
          draw(into.inside, seen, block.inside ?? (block.lined ? lining : block.coat));
        }
      }
      draw(into.outside, left, block.coat);
    }
  });
}

type Corner = readonly [x: number, y: number, z: number, shade: number];

/** Sorts a soup of pieces, furniture and whatever else isn't boxes, triangle by triangle, cut where one crosses a room's edge. */
export function sortPieces({ positions, normals, surface, triangles }: Soup, rooms: readonly Pick<FacedRoom, "spaces">[], into: Sorted) {
  const spaces = rooms.flatMap((room) => room.spaces);
  for (let triangle = 0; triangle < triangles; triangle++) {
    const at = triangle * 9;
    const normal = [normals[at], normals[at + 1], normals[at + 2]];
    const look = triangle * 3 * SURFACE_STRIDE;
    const paint = PAINTS[surface[look]];
    const toned = surface[look + 5];
    const tone = Math.max(0, Math.round(toned / 2 - 0.25));
    const finish: Finish = { glow: surface[look + 2], gloss: surface[look + 3], pattern: PATTERNS[surface[look + 4]], lit: toned - tone * 2, litTone: LIT_TONES[tone] };
    const whole = [0, 1, 2].map((corner): Corner => [positions[at + corner * 3], positions[at + corner * 3 + 1], positions[at + corner * 3 + 2], surface[look + corner * SURFACE_STRIDE + 1]]);

    const sorted = (shape: readonly Corner[]): void => {
      const low = [0, 1, 2].map((axis) => Math.min(...shape.map((corner) => corner[axis] + normal[axis] * IN_FRONT_M)));
      const high = [0, 1, 2].map((axis) => Math.max(...shape.map((corner) => corner[axis] + normal[axis] * IN_FRONT_M)));
      for (const space of spaces) {
        if ([0, 1, 2].some((axis) => low[axis] >= space.high[axis] || high[axis] <= space.low[axis])) continue;
        for (let axis = 0; axis < 3; axis++) {
          for (const edge of [space.low[axis], space.high[axis]]) {
            if (low[axis] >= edge - NEAR_M || high[axis] <= edge + NEAR_M) continue;
            const plane = edge - normal[axis] * IN_FRONT_M;
            const halves: [Corner[], Corner[]] = [[], []];
            shape.forEach((here, index) => {
              const next = shape[(index + 1) % shape.length];
              const [from, to] = [here[axis] - plane, next[axis] - plane];
              if (from <= 0) halves[0].push(here);
              if (from >= 0) halves[1].push(here);
              if ((from < 0 && to > 0) || (from > 0 && to < 0)) {
                const share = from / (from - to);
                const between = (k: number) => here[k] + share * (next[k] - here[k]);
                const crossed: Corner = [between(0), between(1), between(2), between(3)];
                halves[0].push(crossed);
                halves[1].push(crossed);
              }
            });
            for (const half of halves) if (half.length >= 3) sorted(half);
            return;
          }
        }
      }
      const middle = [0, 1, 2].map((axis) => (low[axis] + high[axis]) / 2);
      const indoors = spaces.some((space) => middle.every((value, axis) => value >= space.low[axis] && value <= space.high[axis]));
      const shell = indoors ? into.inside : into.outside;
      for (let index = 1; index < shape.length - 1; index++) {
        const [a, b, c] = [shape[0], shape[index], shape[index + 1]];
        shell.tri([a[0], a[1], a[2]], [b[0], b[1], b[2]], [c[0], c[1], c[2]], paint, finish, [a[3], b[3], c[3]]);
      }
    };
    sorted(whole);
  }
}
