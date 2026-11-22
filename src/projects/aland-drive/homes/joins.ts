import type { Surface } from "../sim/surfaces";
import type { PlanRect } from "../walk-in/place";

/*
 * Where level surfaces meet edge to edge at one height, a floor and a forecourt or two slabs, a slab lies across the
 * join for the car: a piece of each, at their height and inside them. Rapier holds each surface in 32-bit floats in
 * its own frame, so two edges written as one line are two lines there, a float's step apart at some origins and
 * turns, and a wheel's ray goes down between them. Across a join no surface has an edge for it to find.
 */

/** A level top that's driven on. */
export interface Top {
  rect: PlanRect;
  y: number;
  surface: Surface;
}

/** How far across a join its slab reaches into each side. */
const ACROSS_M = 0.1;
/** Plan coordinates nearer than this are one line, as a design wrote them. */
const ONE_LINE_M = 1e-6;

function slabsAcross(tops: readonly Top[]): Top[] {
  const slabs: Top[] = [];
  for (const { rect: a, y, surface } of tops) {
    for (const { rect: b, y: otherY } of tops) {
      if (Math.abs(y - otherY) > ONE_LINE_M) continue;
      const [x0, x1] = [Math.max(a[0], b[0]), Math.min(a[2], b[2])];
      const [z0, z1] = [Math.max(a[1], b[1]), Math.min(a[3], b[3])];
      if (Math.abs(a[2] - b[0]) <= ONE_LINE_M && z1 - z0 > ONE_LINE_M) {
        slabs.push({ rect: [a[2] - Math.min(ACROSS_M, a[2] - a[0]), z0, b[0] + Math.min(ACROSS_M, b[2] - b[0]), z1], y, surface });
      }
      if (Math.abs(a[3] - b[1]) <= ONE_LINE_M && x1 - x0 > ONE_LINE_M) {
        slabs.push({ rect: [x0, a[3] - Math.min(ACROSS_M, a[3] - a[1]), x1, b[1] + Math.min(ACROSS_M, b[3] - b[1])], y, surface });
      }
    }
  }
  return slabs;
}

/** The slabs across every join of the tops, and across those slabs' own, where joins cross or end on one another. */
export function joinsOf(tops: readonly Top[]): Top[] {
  const slabs = slabsAcross(tops);
  return [...slabs, ...slabsAcross(slabs)];
}
