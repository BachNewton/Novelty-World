// Where the dealership tools stand the eye in a room, from the walk-in's own reading of it (`dealership.state().room`),
// each a place on the floor and a way to look, in the room's metres: at its door looking in, in the middle of its floor
// looking towards its windows, and a little way in from its biggest pane, looking out of it.

/** How far in from a window the eye stands to look out of it. */
const BY_WINDOW_M = 2;

/** The way to look from one point of the floor to another, as the walk-in's yaw. */
const towards = ([x, z], [toX, toZ]) => Math.atan2(-(toX - x), -(toZ - z));
const middleOf = (points) => [points.reduce((sum, [x]) => sum + x, 0) / points.length, points.reduce((sum, [, z]) => sum + z, 0) / points.length];

export function looksInside(room) {
  const windows = room.windows.map(({ at: [x, , z] }) => [x, z]);
  const middle = middleOf(room.floor);
  const view = windows.length > 0 ? middleOf(windows) : middle;
  const biggest = room.windows.reduce((best, each) => (best === null || each.areaM2 > best.areaM2 ? each : best), null);
  const pane = biggest === null ? view : [biggest.at[0], biggest.at[2]];
  // Straight in from the pane, square to it: its way across turned to face the middle of the floor.
  const [acrossX, acrossZ] = biggest === null ? [middle[0] - pane[0], middle[1] - pane[1]] : biggest.across;
  const length = Math.hypot(acrossX, acrossZ) || 1;
  const inwards = acrossX * (middle[0] - pane[0]) + acrossZ * (middle[1] - pane[1]) < 0 ? -1 : 1;
  const byPane = [pane[0] + ((inwards * acrossX) / length) * BY_WINDOW_M, pane[1] + ((inwards * acrossZ) / length) * BY_WINDOW_M];
  return {
    door: [room.door.at[0], room.door.at[1], room.door.yaw, -0.08],
    middle: [middle[0], middle[1], towards(middle, view), -0.05],
    window: [byPane[0], byPane[1], towards(byPane, pane), -0.03],
  };
}

/** Beside a car's spot, on its left, looking at it. */
export function besideSpot(spot) {
  const side = 3.4;
  const [c, s] = [Math.cos(spot.yaw), Math.sin(spot.yaw)];
  const [x, z] = [spot.at[0] - side * c, spot.at[2] + side * s];
  return [x, z, towards([x, z], [spot.at[0], spot.at[2]]), -0.15];
}
