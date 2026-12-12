// Where the dealership tools stand the eye in a room, from the walk-in's own reading of it (`dealership.state().room`),
// each a place on the floor and a way to look, in the room's metres: at its door looking in, in the middle of its floor
// looking towards its windows, and a little way in from a pane, looking out of it.

/** How far in from a window the eye stands to look out of it. */
const BY_WINDOW_M = 2;

/** The way to look from one point of the floor to another, as the walk-in's yaw. */
export const towards = ([x, z], [toX, toZ]) => Math.atan2(-(toX - x), -(toZ - z));
const middleOf = (points) => [points.reduce((sum, [x]) => sum + x, 0) / points.length, points.reduce((sum, [, z]) => sum + z, 0) / points.length];

/** A little way in from a pane, square to it, looking out of it. */
export function outOf(room, pane) {
  const middle = middleOf(room.floor);
  const at = [pane.at[0], pane.at[2]];
  // Its way across, turned to face the middle of the floor.
  const [acrossX, acrossZ] = pane.across;
  const length = Math.hypot(acrossX, acrossZ) || 1;
  const inwards = acrossX * (middle[0] - at[0]) + acrossZ * (middle[1] - at[1]) < 0 ? -1 : 1;
  const stand = [at[0] + ((inwards * acrossX) / length) * BY_WINDOW_M, at[1] + ((inwards * acrossZ) / length) * BY_WINDOW_M];
  return [stand[0], stand[1], towards(stand, at), -0.03];
}

export function looksInside(room) {
  const middle = middleOf(room.floor);
  const view = room.windows.length > 0 ? middleOf(room.windows.map(({ at: [x, , z] }) => [x, z])) : middle;
  const biggest = room.windows.reduce((best, each) => (best === null || each.areaM2 > best.areaM2 ? each : best), null);
  return {
    door: [room.door.at[0], room.door.at[1], room.door.yaw, -0.08],
    middle: [middle[0], middle[1], towards(middle, view), -0.05],
    window: biggest === null ? [middle[0], middle[1], towards(middle, view), -0.03] : outOf(room, biggest),
  };
}

/** Beside a car's spot, on its left, looking at it. */
export function besideSpot(spot) {
  const side = 3.4;
  const [c, s] = [Math.cos(spot.yaw), Math.sin(spot.yaw)];
  const [x, z] = [spot.at[0] - side * c, spot.at[2] + side * s];
  return [x, z, towards([x, z], [spot.at[0], spot.at[2]]), -0.15];
}
