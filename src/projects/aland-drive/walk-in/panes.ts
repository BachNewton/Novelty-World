import type { V3 } from "../art/dealers/shell";
import type { Window } from "./place";

/*
 * A room's windows as the patches of sky they are. Panes in a row, or over each other, with only a mullion between
 * give the same light as the one opening they make, dimmed by what the mullions cover of it: a wall of eight panes
 * is one patch to work out at each pixel, not eight. Only a point a hand from the glass can tell them apart, a
 * mullion's own side, which half the sky of the pane beside it lights: each patch keeps its panes for that.
 */

/** A patch of sky: its four corners in order round it, and how much of it is glass. */
export interface SkyPatch {
  corners: Window["corners"];
  share: number;
  panes: readonly Window["corners"][];
}

/** A gap between panes no wider than this is a mullion. */
const MULLION_M = 0.2;
const SAME_M = 0.005;

const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const same = (a: V3, b: V3) => Math.hypot(...minus(a, b)) < SAME_M;

export const areaOf = ([a, b, , d]: Window["corners"]) => Math.hypot(...cross(minus(b, a), minus(d, a)));

/** Whether a gap runs on along an edge, no wider than a mullion. */
function runsOn(gap: V3, edge: V3): boolean {
  const long = Math.hypot(...edge);
  if (long < SAME_M) return false;
  const along = dot(gap, edge) / long;
  return along > -SAME_M && along < MULLION_M && Math.hypot(...cross(gap, edge)) / long < SAME_M;
}

/** One pane of two side by side or one over the other, or null where they aren't. */
function joined(first: Window["corners"], second: Window["corners"]): Window["corners"] | null {
  const [a, b, , d] = first;
  const [e, f, g, h] = second;
  const [across, up] = [minus(b, a), minus(d, a)];
  const [acrossSecond, upSecond] = [minus(f, e), minus(h, e)];
  if (same(up, upSecond) && runsOn(minus(e, b), across) && Math.hypot(...cross(across, acrossSecond)) < SAME_M && dot(across, acrossSecond) > 0) return [a, f, g, d];
  if (same(across, acrossSecond) && runsOn(minus(e, d), up) && Math.hypot(...cross(up, upSecond)) < SAME_M && dot(up, upSecond) > 0) return [a, b, g, h];
  return null;
}

export function skyPatches(windows: readonly Window[]): SkyPatch[] {
  const left = windows.map(({ corners }) => ({ corners, glassM2: areaOf(corners), panes: [corners] }));
  let merged = true;
  while (merged) {
    merged = false;
    for (let first = 0; first < left.length && !merged; first++) {
      for (let second = 0; second < left.length; second++) {
        if (second === first) continue;
        const corners = joined(left[first].corners, left[second].corners);
        if (!corners) continue;
        left[first] = { corners, glassM2: left[first].glassM2 + left[second].glassM2, panes: [...left[first].panes, ...left[second].panes] };
        left.splice(second, 1);
        merged = true;
        break;
      }
    }
  }
  return left.map(({ corners, glassM2, panes }) => ({ corners, panes, share: Math.min(1, glassM2 / areaOf(corners)) }));
}
