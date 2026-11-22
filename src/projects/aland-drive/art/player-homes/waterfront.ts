import type { HomeDefinition } from "../../homes/home";
import type { Coat } from "../../homes/faces";
import { House, type RoomSpec } from "../../homes/structure";
import type { Lamp, Spot } from "../../walk-in/place";
import type { Paint, V3 } from "../dealers/shell";
import * as kit from "./kit";

/*
 * The house on the rocks: a long low house of dark larch with a wall of glass to the sea, a red box slid out over it
 * open at both the stair and the water, and along the road a garage for four behind two doors. Its front door opens
 * on a hall two storeys high with the stair in it and the sea straight ahead. Downstairs is the living room and
 * kitchen in one, a sauna looking out beside it, and a deck the length of the house with steps down to the rock;
 * upstairs one room under the red roof, a reading corner and a bed facing the water, and the balcony along it.
 *
 * +z is the road and -z the sea: the garage's four bays along -x, the hall beside them, the living room behind
 * both.
 */

const LARCH: Coat = { paint: "house-larch", finish: { pattern: "boards" } };
const RED: Coat = { paint: "wall-red", finish: { pattern: "boards" } };
const TRIM: Coat = { paint: "wall-trim" };
const CONCRETE: Coat = { paint: "house-concrete", finish: { pattern: "speckle" } };
const STEEL: Coat = { paint: "dealer-steel-dark" };
const DECK: Coat = { paint: "house-deck", finish: { pattern: "planks" } };
const OAK: Coat = { paint: "house-oak", finish: { pattern: "planks", gloss: 0.18 } };
const SLATE: Coat = { paint: "house-slate", finish: { pattern: "tiles", gloss: 0.3 } };
const PLASTER: Coat = { paint: "house-plaster" };
const ASPEN: Coat = { paint: "house-aspen", finish: { pattern: "boards" } };

/** Where the plinth runs down to: under the land at any plot a home may take. */
const FOOT = -3.6;
const CEILING = 3.1;
const UPPER = 3.4;
const UPPER_CEILING = 6.2;
/** Halfway through the slab between the storeys, where a storey's room gives over to the next. */
const BETWEEN = (CEILING + UPPER) / 2;
const DECK_Y = -0.15;
/** The hall's walls are in two lifts, and shade as one. */
const HALL_SHADE = [0, UPPER_CEILING] as const;
/** Where the side deck ends in its stair down to the rock. */
const SIDE_END = -11.4;
/** The sliding doors to the deck and the balcony. */
// Narrower than the narrowest car, as the front door is.
const SLIDE = { from: 2.1, to: 3.5 } as const;
const SLIDE_TOP = 2.6;
const FRONT_DOOR = { from: 1.15, to: 2.45, top: 2.4 } as const;
const GARAGE_DOORS = [
  { from: -13.6, to: -7.75 },
  { from: -6.65, to: -0.8 },
] as const;
const DOOR_TALL = 2.75;
const DOOR_Z = -0.1;
const OUT = Math.PI;
// The bay in line with the drive first: it's the one left free to come home to.
const BAYS: readonly Spot[] = [-5.175, -9.225, -12.125, -2.275].map((x) => ({ at: [x, 0, -4], yaw: OUT }));

const warm = (at: V3, power: number, reachM: number, paint: Paint = "house-bulb"): Lamp => ({ kind: "point", at, paint, power, reachM });
const down = (x: number, y: number, z: number, power = 0.8): Lamp => ({ kind: "spot", at: [x, y - 0.06, z], aim: [0, -1, 0], coneDeg: 96, paint: "house-bulb", power, reachM: 3.4 });

const DOWNLIGHTS = {
  living: [[-6.4, -14.6], [-2.6, -14.6], [5.4, -14.6], [-6.4, -10.4], [5.4, -10.4], [12.6, -12.6]],
  upper: [[0.4, -12.8], [8, -12.8], [12.6, -8.2]],
} as const;
const STAIR = { x: 5, wideM: 1.4, footZ: -2.7, headZ: -7.5 } as const;

const ROOMS: readonly RoomSpec[] = [
  {
    id: "hall",
    spaces: [
      { low: [0.35, 0, -8.85], high: [5.8, BETWEEN, -1.4] },
      { low: [0.5, BETWEEN, -6.6], high: [5.75, UPPER_CEILING, -1.5] },
    ],
    walls: PLASTER,
    floor: SLATE,
    ceiling: ASPEN,
    light: {
      ambient: 0.22,
      ambientPaint: "dealer-light-warm",
      lamps: [warm([2.6, 4.3, -4.2], 0.9, 3.6), warm([1.8, 2.6, -8.1], 0.45, 2.2)],
      mirrors: ["house-slate", "house-plaster"],
    },
  },
  {
    id: "living",
    spaces: [{ low: [-9, 0, -16.32], high: [14, BETWEEN, -8.85] }],
    walls: PLASTER,
    floor: OAK,
    ceiling: ASPEN,
    light: {
      ambient: 0.22,
      ambientPaint: "dealer-light-warm",
      lamps: [
        ...DOWNLIGHTS.living.map(([x, z]) => down(x, CEILING, z)),
        warm([8.3, 1.8, -13.3], 0.75, 2.6),
        warm([10.1, 1.8, -13.3], 0.75, 2.6),
        warm([-7.9, 1.4, -15.5], 0.5, 2.2),
        warm([-1.2, 0.6, -9.8], 0.45, 1.6, "house-ember"),
        { kind: "strip", from: [8, 1.45, -9.3], to: [13.2, 1.45, -9.3], paint: "house-bulb", power: 0.5, reachM: 1.3 },
      ],
      mirrors: ["house-oak", "house-aspen"],
    },
  },
  {
    id: "upper",
    spaces: [{ low: [-1.2, BETWEEN, -14.36], high: [14.2, UPPER_CEILING, -6.6] }],
    walls: PLASTER,
    floor: OAK,
    ceiling: ASPEN,
    light: {
      ambient: 0.22,
      ambientPaint: "dealer-light-warm",
      lamps: [...DOWNLIGHTS.upper.map(([x, z]) => down(x, UPPER_CEILING, z)), warm([-0.6, UPPER + 1.45, -7.4], 0.55, 2.4), warm([7.6, UPPER + 1, -7.1], 0.4, 1.8)],
      mirrors: ["house-oak", "house-aspen"],
    },
  },
  {
    id: "sauna",
    spaces: [{ low: [-14.2, 0, -15.29], high: [-9, CEILING + 0.1, -8.85] }],
    walls: ASPEN,
    floor: SLATE,
    ceiling: ASPEN,
    light: {
      ambient: 0.16,
      ambientPaint: "dealer-light-warm",
      lamps: [warm([-12.6, 1.9, -9.6], 0.7, 2.6), warm([-10.1, 0.5, -10], 0.5, 1.4, "house-ember"), { kind: "strip", from: [-13.9, 0.3, -14.2], to: [-13.9, 0.3, -10.4], paint: "house-bulb", power: 0.4, reachM: 1.2 }],
      mirrors: ["house-slate", "house-aspen"],
    },
  },
  {
    id: "garage",
    spaces: [{ low: [-14.2, 0, -8.85], high: [0.35, CEILING + 0.1, -0.16] }],
    walls: { paint: "dealer-panel" },
    floor: { paint: "dealer-concrete", finish: { pattern: "speckle", gloss: 0.22 } },
    ceiling: { paint: "dealer-ceiling" },
    light: {
      ambient: 0.3,
      ambientPaint: "dealer-light-cool",
      lamps: [-11.5, -8, -4.5, -1.5].map((x): Lamp => ({ kind: "strip", from: [x, CEILING - 0.1, -7.2], to: [x, CEILING - 0.1, -3.2], paint: "dealer-light-cool", power: 0.6, reachM: 3.6 })),
      mirrors: ["dealer-concrete", "dealer-ceiling"],
    },
  },
];

function ground(house: House) {
  house.floor([-14.5, -9, 0.5, 0], 0, -FOOT, CONCRETE);
  house.floor([0.5, -9, 6, -1.2], 0, -FOOT, CONCRETE);
  house.floor([0.5, -1.2, 6, 0], 0, -FOOT, CONCRETE);
  house.floor([-9, -16.5, 14.3, -9], 0, -FOOT, CONCRETE);
  house.floor([-14.5, -15.5, -9, -9], 0, -FOOT, CONCRETE);

  // The garage and the hall along the road.
  house.wall({ along: "x", at: -0.15, thickM: 0.3, from: -14.5, to: 0.5, bottom: 0, top: CEILING, coat: LARCH, gaps: GARAGE_DOORS.map(({ from, to }) => ({ from, to, bottom: 0, top: DOOR_TALL })) });
  house.wall({ along: "z", at: -14.35, thickM: 0.3, from: -15.5, to: -0.3, bottom: 0, top: CEILING, coat: LARCH, gaps: [{ from: -7.6, to: -5.2, bottom: 2, top: 2.6 }] });
  house.window({ along: "z", at: -14.35, from: -7.6, to: -5.2, bottom: 2, top: 2.6, out: -1, bays: 2, frame: STEEL, rooms: ["garage"] });
  house.wall({ along: "z", at: 0.35, thickM: 0.3, from: -8.7, to: -0.3, bottom: 0, top: CEILING, coat: LARCH, shaded: HALL_SHADE, gaps: [{ from: -7.9, to: -6.6, bottom: 0, top: 2.35 }] });
  house.wall({ along: "x", at: -8.85, thickM: 0.3, from: -14.2, to: 0.5, bottom: 0, top: CEILING, coat: PLASTER });
  house.wall({
    along: "x", at: -1.35, thickM: 0.3, from: 0.5, to: 6, bottom: 0, top: UPPER_CEILING, coat: LARCH,
    gaps: [{ from: FRONT_DOOR.from, to: FRONT_DOOR.to, bottom: 0, top: FRONT_DOOR.top }, { from: 3.1, to: 5.5, bottom: 0.3, top: 5.8 }],
  });
  house.window({ along: "x", at: -1.35, from: 3.1, to: 5.5, bottom: 0.3, top: 5.8, out: 1, bays: 2, bars: [BETWEEN], frame: STEEL, rooms: ["hall", "upper"] });
  house.opening({ along: "x", at: -1.35, from: FRONT_DOOR.from, to: FRONT_DOOR.to, bottom: 0, top: FRONT_DOOR.top, rooms: ["hall"] });
  house.wall({ along: "z", at: 5.875, thickM: 0.25, from: -8.7, to: -1.5, bottom: 0, top: CEILING, coat: LARCH, shaded: HALL_SHADE });
  house.wall({ along: "x", at: -8.85, thickM: 0.3, from: 5.75, to: 14.3, bottom: 0, top: CEILING, coat: LARCH, gaps: [{ from: 8.1, to: 13.1, bottom: 2.1, top: 2.8 }] });
  house.block([6, FOOT, -9], [14.3, 0, -8.7], CONCRETE);
  house.window({ along: "x", at: -8.85, from: 8.1, to: 13.1, bottom: 2.1, top: 2.8, out: 1, bays: 3, frame: STEEL, rooms: ["living"] });

  // The living room's glass to the sea, the post it all hangs from, and the sauna's beside it.
  const sea = { along: "x", at: -16.38, bottom: 0, top: CEILING, out: -1, frame: STEEL } as const;
  house.window({ ...sea, from: -8.9, to: -1, bays: 3, rooms: ["living"] });
  house.window({ ...sea, from: -1, to: SLIDE.from, bays: 1, rooms: ["living", "hall"] });
  house.window({ ...sea, from: SLIDE.from, to: SLIDE.to, bottom: SLIDE_TOP, bays: 1, rooms: ["living"] });
  house.window({ ...sea, from: SLIDE.to, to: 6.2, bays: 1, rooms: ["living", "hall"] });
  house.window({ ...sea, from: 6.2, to: 14, bays: 3, rooms: ["living"] });
  house.opening({ ...sea, from: SLIDE.from, to: SLIDE.to, bottom: 0, top: SLIDE_TOP, rooms: ["living"] });
  house.wall({ along: "z", at: 14.15, thickM: 0.3, from: -16.5, to: -9, bottom: 0, top: CEILING, coat: LARCH, gaps: [{ from: -15.9, to: -12.2, bottom: 0, top: 2.8 }] });
  house.window({ along: "z", at: 14.15, from: -15.9, to: -12.2, bottom: 0, top: 2.8, out: 1, bays: 2, frame: STEEL, rooms: ["living"] });
  house.wall({ along: "z", at: -9, thickM: 0.2, from: -16.5, to: -9, bottom: 0, top: CEILING, coat: LARCH, gaps: [{ from: -11.5, to: -10.4, bottom: 0, top: 2.25 }] });
  house.wall({ along: "x", at: -15.35, thickM: 0.3, from: -14.2, to: -9.1, bottom: 0, top: CEILING, coat: LARCH, gaps: [{ from: -13.8, to: -9.5, bottom: 0, top: 2.7 }] });
  house.window({ along: "x", at: -15.35, from: -13.8, to: -9.5, bottom: 0, top: 2.7, out: -1, bays: 2, frame: STEEL, rooms: ["sauna"] });
}

function upstairs(house: House) {
  const slab = (low: readonly [number, number], high: readonly [number, number]) => house.block([low[0], CEILING, low[1]], [high[0], UPPER, high[1]], TRIM, { lined: true });
  // The low roofs round the red box.
  slab([-14.9, -9], [-1.5, 0.6]);
  slab([-1.5, -6.3], [0.5, 0.6]);
  slab([-14.9, -16.9], [-1.5, -9]);
  house.floor([-1.5, -17, 14.5, -14.4], UPPER, UPPER - CEILING, TRIM);
  house.block([-1.2, UPPER, -16.86], [14.2, UPPER + 0.025, -14.48], DECK, { stops: false });
  house.floor([-1.5, -14.4, 14.5, -9], UPPER, UPPER - CEILING, TRIM);
  house.floor([-1.5, -9, 4.25, -6.6], UPPER, UPPER - CEILING, TRIM);
  house.floor([4.25, -9, 5.75, STAIR.headZ], UPPER, UPPER - CEILING, TRIM);
  house.floor([5.75, -9, 14.5, -6.6], UPPER, UPPER - CEILING, TRIM);

  // The red box, its sides and roof run out past its glass round the balcony.
  house.wall({ along: "x", at: -6.45, thickM: 0.3, from: -1.5, to: 0.5, bottom: CEILING, top: UPPER_CEILING, coat: RED });
  house.wall({ along: "x", at: -6.45, thickM: 0.3, from: 5.75, to: 14.5, bottom: CEILING, top: UPPER_CEILING, coat: RED, gaps: [{ from: 9, to: 13, bottom: 4.5, top: 5.5 }] });
  house.window({ along: "x", at: -6.45, from: 9, to: 13, bottom: 4.5, top: 5.5, out: 1, bays: 2, frame: STEEL, rooms: ["upper"] });
  house.wall({ along: "z", at: -1.35, thickM: 0.3, from: -17, to: -6.6, bottom: UPPER, top: UPPER_CEILING, coat: RED });
  house.wall({ along: "z", at: 14.35, thickM: 0.3, from: -17, to: -6.6, bottom: UPPER, top: UPPER_CEILING, coat: RED, gaps: [{ from: -12.8, to: -8, bottom: 4.1, top: 5.8 }] });
  house.window({ along: "z", at: 14.35, from: -12.8, to: -8, bottom: 4.1, top: 5.8, out: 1, bays: 3, frame: STEEL, rooms: ["upper"] });
  house.block([-1.9, UPPER_CEILING, -17.2], [14.9, 6.62, -6.3], TRIM, { lined: true });
  house.block([-1.2, UPPER_CEILING - 0.03, -17], [14.2, UPPER_CEILING, -14.48], ASPEN, { stops: false });
  // The hall's own walls above the low roofs, and its roof.
  house.wall({ along: "z", at: 0.35, thickM: 0.3, from: -6.3, to: -1.2, bottom: CEILING, top: UPPER_CEILING, coat: LARCH, shaded: HALL_SHADE });
  house.wall({ along: "z", at: 5.875, thickM: 0.25, from: -6.3, to: -1.5, bottom: CEILING, top: UPPER_CEILING, coat: LARCH, shaded: HALL_SHADE });
  house.block([0.1, UPPER_CEILING, -6.3], [6.2, 6.48, -0.6], TRIM, { lined: true });

  const sea = { along: "x", at: -14.42, bottom: UPPER, top: UPPER_CEILING, out: -1, frame: STEEL } as const;
  house.window({ ...sea, from: -1.2, to: SLIDE.from, bays: 2, rooms: ["upper"] });
  house.window({ ...sea, from: SLIDE.from, to: SLIDE.to, bottom: UPPER + SLIDE_TOP, bays: 1, rooms: ["upper"] });
  house.window({ ...sea, from: SLIDE.to, to: 14.2, bays: 5, rooms: ["upper"] });
  house.opening({ ...sea, from: SLIDE.from, to: SLIDE.to, bottom: UPPER, top: UPPER + SLIDE_TOP, rooms: ["upper"] });
  house.balustrade({ along: "x", at: -16.91, from: -1.2, to: 14.2, y: UPPER, out: -1, rail: STEEL });

  house.stairs({ from: [STAIR.x, 0, STAIR.footZ], to: [STAIR.x, UPPER, STAIR.headZ], wideM: STAIR.wideM, coat: { paint: "house-oak", finish: { gloss: 0.2 } }, foot: "open", rails: ["left"], rail: STEEL });
  house.balustrade({ along: "x", at: -6.67, from: 0.5, to: 4.2, y: UPPER, out: 1, rail: STEEL });
  house.balustrade({ along: "z", at: 4.2, from: STAIR.headZ, to: -6.63, y: UPPER, out: 1, rail: STEEL });
}

function deck(house: House) {
  const boards = { surface: "asphalt" } as const;
  house.floor([-14.5, -22.4, 16.8, -16.5], DECK_Y, 0.22, DECK, boards);
  house.floor([-14.5, -16.5, -9.1, -15.5], DECK_Y, 0.22, DECK, boards);
  house.floor([14.3, -16.5, 16.8, SIDE_END], DECK_Y, 0.22, DECK, boards);
  for (const x of [-13.8, -8, -2, 4, 9, 12.4, 16.2]) house.block([x - 0.18, FOOT, -22], [x + 0.18, DECK_Y - 0.22, -21.64], CONCRETE);
  for (const x of [-11, -4.5, 2, 8.5, 15]) house.block([x - 0.15, FOOT, -19], [x + 0.15, DECK_Y - 0.22, -18.7], CONCRETE);
  // Boarded down to the rock all round, a hair in from the boards' edge: no low car gets under a deck.
  const skirt = (x0: number, z0: number, x1: number, z1: number) => house.block([x0, FOOT, z0], [x1, DECK_Y - 0.22, z1], LARCH);
  skirt(-14.48, -22.38, 9.4, -22.26);
  skirt(11.6, -22.38, 16.78, -22.26);
  skirt(-14.48, -22.26, -14.36, -15.52);
  skirt(16.66, -22.26, 16.78, SIDE_END - 0.02);
  skirt(14.3, SIDE_END - 0.14, 15.1, SIDE_END - 0.02);
  house.balustrade({ along: "x", at: -22.31, from: -14.35, to: 9.4, y: DECK_Y, out: -1, rail: STEEL });
  house.balustrade({ along: "x", at: -22.31, from: 11.6, to: 16.65, y: DECK_Y, out: -1, rail: STEEL });
  house.balustrade({ along: "z", at: -14.4, from: -22.25, to: -15.55, y: DECK_Y, out: -1, rail: STEEL });
  house.balustrade({ along: "z", at: 16.71, from: -22.25, to: SIDE_END - 0.05, y: DECK_Y, out: 1, rail: STEEL });
  house.balustrade({ along: "x", at: SIDE_END - 0.06, from: 14.35, to: 15.05, y: DECK_Y, out: 1, rail: STEEL });
  // Down to the rock by the water, and round to the drive.
  house.stairs({ from: [10.5, FOOT, -27.8], to: [10.5, DECK_Y, -22.4], wideM: 2.1, coat: DECK, foot: FOOT, rails: ["left", "right"], rail: STEEL });
  house.stairs({ from: [15.85, -2.2, SIDE_END + 3.2], to: [15.85, DECK_Y, SIDE_END], wideM: 1.5, coat: DECK, foot: FOOT, rails: ["left", "right"], rail: STEEL });
}

function garage(house: House) {
  for (const { from, to } of GARAGE_DOORS) {
    house.garageDoor({ at: [(from + to) / 2, 0, DOOR_Z], yaw: 0, wideM: to - from, tallM: DOOR_TALL, room: "garage" }, { paint: "dealer-steel-dark", finish: { pattern: "boards" } }, STEEL);
  }
  for (const x of [-11.5, -8, -4.5, -1.5]) {
    house.piece({ x, y: CEILING }, (s) => {
      s.box([-0.07, -0.07, -7.2], [0.07, 0, -3.2], "dealer-steel-dark", {}, ["top", "bottom"]);
      s.box([-0.05, -0.085, -7.15], [0.05, -0.072, -3.25], "dealer-light-cool", { glow: 1 }, []);
    });
  }
  house.piece({ x: -12.6, z: -8.32, yaw: 0 }, (s) => {
    s.box([-1.2, 0.82, -0.32], [1.2, 0.88, 0.32], "house-oak", {}, []);
    for (const x of [-1.1, 1.1]) s.box([x - 0.04, 0, -0.26], [x + 0.04, 0.816, 0.26], "dealer-steel-dark");
    s.box([-0.9, 0, -0.27], [-0.3, 0.7, 0.25], "wall-red", { pattern: "ribs" });
    s.box([0.4, 0.88, -0.14], [0.85, 1.1, 0.12], "wall-red");
    s.box([-1.2, 1.1, -0.365], [1.2, 2.05, -0.34], "dealer-steel-dark");
    for (const [x, long] of [[-0.8, 0.4], [-0.5, 0.5], [-0.2, 0.3], [0.2, 0.55], [0.6, 0.35]] as const) s.box([x - 0.025, 1.85 - long, -0.338], [x + 0.025, 1.85, -0.31], "dealer-steel");
  }, { solid: { rect: [-1.22, -0.38, 1.22, 0.32], tallM: 1.1 } });
  for (const x of [-7.6, -6.8]) {
    house.piece({ x, z: -8.3 }, (s) => {
      for (let tyre = 0; tyre < 3; tyre++) s.lathe([[0.2, 0.004 + tyre * 0.235], [0.33, 0.004 + tyre * 0.235], [0.33, 0.224 + tyre * 0.235], [0.2, 0.224 + tyre * 0.235]], 10, "dealer-rubber");
    }, { solid: { rect: [-0.33, -0.33, 0.33, 0.33], tallM: 0.7 } });
  }
}

function living(house: House) {
  const piece = house.piece.bind(house);
  for (const [x, z] of DOWNLIGHTS.living) piece({ x, y: CEILING, z }, kit.downlight);
  for (const [x, z] of DOWNLIGHTS.upper) piece({ x, y: UPPER_CEILING, z }, kit.downlight);

  // The sitting end: a long sofa facing the sea, the stove on the wall behind it.
  piece({ x: -4.6, z: -13.4 }, (s) => kit.rug(s, 4.4, 3.4, "house-linen", "house-sea"));
  piece({ x: -4.6, y: 0.021, z: -12.2, yaw: Math.PI }, (s) => kit.sofa(s, 3.3, "house-linen", ["house-sea", "house-rust"]), { solid: kit.sofaStands(3.3) });
  piece({ x: -4.6, y: 0.021, z: -13.6 }, (s) => kit.lowTable(s, 1.5, 0.8, "house-oak"), { solid: kit.lowTableStands(1.5, 0.8) });
  piece({ x: -7.1, z: -13.7, yaw: Math.PI / 2 }, (s) => kit.armchair(s, "house-rust", "dealer-timber-dark"), { solid: kit.armchairStands });
  piece({ x: -7.9, z: -15.5 }, (s) => kit.floorLamp(s, "house-wool"), { solid: kit.floorLampStands });
  piece({ x: -1.4, z: -9.48, yaw: Math.PI }, (s) => kit.woodStove(s, CEILING), { solid: kit.woodStoveStands });
  piece({ x: -6.2, z: -9.2, yaw: Math.PI }, (s) => kit.bookshelf(s, 2.2, 2.2, "house-oak"), { solid: kit.bookshelfStands(2.2, 2.2) });
  piece({ x: -3.6, y: 1.75, z: -9.003, yaw: Math.PI }, (s) => kit.picture(s, 1.5, 1));

  // The table by the glass, the kitchen behind it.
  piece({ x: 9.2, z: -13.6 }, (s) => kit.diningSet(s, 3, "house-oak", "house-linen"), { solid: kit.diningSetStands(3) });
  for (const x of [8.3, 10.1]) piece({ x, y: CEILING, z: -13.6 }, (s) => kit.pendant(s, 1.2, "house-sea"));
  piece({ x: 10.6, z: -9.312, yaw: Math.PI }, (s) => kit.kitchenRun(s, 5.2, "house-sea", "house-concrete"), { solid: kit.kitchenRunStands(5.2) });
  piece({ x: 10, z: -10.98, yaw: Math.PI }, (s) => kit.island(s, 2.8, "house-oak", "house-slate"), { solid: kit.islandStands(2.8) });
  piece({ x: 6.4, z: -15.7 }, (s) => kit.plant(s, 1.3, "house-concrete"), { solid: kit.plantStands });

  // The hall.
  piece({ x: 0.704, z: -3.6, yaw: Math.PI / 2 }, kit.coatWall, { solid: kit.coatWallStands });
  piece({ x: 2.4, z: -2.5 }, (s) => kit.rug(s, 1.5, 1, "house-slate", "dealer-rubber"));
  piece({ x: 2.6, y: UPPER_CEILING, z: -4.2 }, (s) => kit.pendant(s, 1.9, "house-brass"));
  piece({ x: 0.504, y: 4.3, z: -3.6, yaw: Math.PI / 2 }, (s) => kit.picture(s, 1.6, 1.2));
  piece({ x: FRONT_DOOR.from + 0.02, z: -1.52, yaw: 1.75 }, (s) => {
    s.box([0, 0.02, -0.025], [FRONT_DOOR.to - FRONT_DOOR.from - 0.06, FRONT_DOOR.top - 0.02, 0.025], "house-oak", { pattern: "boards" }, []);
  }, { solid: { rect: [0, -0.03, 1.22, 0.03], tallM: 2.3 } });

  // The sauna, the water beside its benches and the stove at their feet.
  piece({ x: -13.56, z: -12.4, yaw: Math.PI / 2 }, (s) => kit.saunaBenches(s, 3.4), { solid: kit.saunaBenchesStands(3.4) });
  piece({ x: -10.3, z: -9.5, yaw: Math.PI }, kit.saunaStove, { solid: kit.saunaStoveStands });

  // Upstairs: a bed looking out over the water, and a corner to read in at the stair's head.
  const y = UPPER;
  piece({ x: 10.9, y, z: -7.805, yaw: Math.PI }, kit.bed, { solid: kit.bedStands });
  piece({ x: 10.9, y, z: -11.4 }, (s) => kit.rug(s, 2.8, 1.8, "house-wool", "house-moss"));
  piece({ x: 0.7, y, z: -11.2 }, (s) => kit.rug(s, 2.7, 2.5, "house-linen", "house-rust"));
  piece({ x: 0, y: y + 0.021, z: -10.9, yaw: 0.5 + Math.PI }, (s) => kit.armchair(s, "house-sea", "dealer-timber-dark"), { solid: kit.armchairStands });
  piece({ x: -0.6, y, z: -7.4 }, (s) => kit.floorLamp(s, "house-wool"), { solid: kit.floorLampStands });
  piece({ x: -1.015, y, z: -9.2, yaw: Math.PI / 2 }, (s) => kit.bookshelf(s, 1.8, 1.6, "house-oak"), { solid: kit.bookshelfStands(1.8, 1.6) });
  piece({ x: 13.5, y, z: -13.6 }, (s) => kit.plant(s, 1.1, "house-rust"), { solid: kit.plantStands });
}

function outdoors(house: House) {
  const y = DECK_Y;
  for (const [x, yaw] of [[-5.2, Math.PI - 0.12], [-3.7, Math.PI + 0.1]] as const) house.piece({ x, y, z: -19.8, yaw }, (s) => kit.lounger(s, "house-linen"), { solid: kit.loungerStands });
  house.piece({ x: 6.6, y, z: -19.6 }, kit.fireBowl, { solid: kit.fireBowlStands });
  for (const [x, yaw] of [[5.1, Math.PI / 2], [8.1, -Math.PI / 2]] as const) house.piece({ x, y, z: -19.6, yaw }, (s) => kit.armchair(s, "house-rust", "house-deck"), { solid: kit.armchairStands });
  house.piece({ x: -11.8, y, z: -21.2 }, (s) => kit.diningSet(s, 2, "house-deck", "house-linen"), { solid: kit.diningSetStands(2) });
  house.piece({ x: 11.6, y: UPPER + 0.026, z: -15.75, yaw: Math.PI }, (s) => kit.armchair(s, "house-sea", "house-deck"), { solid: kit.armchairStands });
  house.piece({ x: 0, y: UPPER + 0.026, z: -15.75, yaw: Math.PI }, (s) => kit.armchair(s, "house-sea", "house-deck"), { solid: kit.armchairStands });
  for (const x of [-14.1, -7.2, -0.25]) house.piece({ x, y: 2.5, z: 0.001 }, kit.wallLight, { detail: true });
  house.piece({ x: 2.75, y: 2.6, z: -1.199 }, kit.wallLight, { detail: true });
  for (const x of [-9, 14.15]) house.piece({ x, y: 2.75, z: -16.501, yaw: Math.PI }, kit.wallLight, { detail: true });
  for (const [x, z] of [[-14.3, 2.4], [-14.3, 6.4], [7.8, 1.2], [7.8, 5.2]] as const) house.piece({ x, z }, kit.pathLight, { solid: kit.pathLightStands });
}

export function waterfrontHouse(): HomeDefinition {
  const house = new House("waterfront", ROOMS);
  ground(house);
  upstairs(house);
  deck(house);
  garage(house);
  living(house);
  outdoors(house);
  return house.build({
    within: [[-17.8, -29.8], [19.3, -29.8], [19.3, 1.8], [12.8, 1.8], [12.8, 11.8], [-17.8, 11.8]],
    land: [
      [-17.8, -29.8, 19.3, 1.8],
      [-17.8, 1.8, 12.8, 11.8],
    ],
    bays: BAYS,
    standby: { at: [4.5, 0, 4.5], yaw: OUT },
    // Into the walls round it, so a car nosed against one is still in; only the doors' side is strict.
    parking: [[-14.5, -9, 0.5, -0.22]],
    footprints: [
      { rect: [-14.5, -9, 0.5, 0], y: 0 },
      { rect: [0.5, -9, 6, 0], y: 0 },
      { rect: [-14.5, -16.5, 14.3, -9], y: 0 },
      { rect: [-14.5, -22.4, 16.8, -16.5], y: DECK_Y - 0.22 },
      // The side deck lies on the rock where it rises: no more than up to its boards.
      { rect: [14.3, -16.5, 16.8, SIDE_END], y: DECK_Y - 0.06 },
      { rect: [-14.5, 0, 8, 8.5], y: 0 },
    ],
    pads: [{ rect: [-14.5, 0, 8, 8.5], y: 0 }],
    views: [
      { name: "garage", at: [-7.2, 0, -7.2], yaw: Math.PI, pitch: -0.1 },
      { name: "hall", at: [2.2, 0, -3.1], yaw: 0, pitch: 0.05 },
      { name: "living", at: [0.6, 0, -11], yaw: 0.35 },
      { name: "glass", at: [-2.2, 0, -15.6], yaw: 0.15 },
      { name: "kitchen", at: [7.2, 0, -11.4], yaw: -1.2, pitch: -0.1 },
      { name: "sauna", at: [-11.4, 0, -11.6], yaw: 0.2 },
      { name: "terrace", at: [1.5, DECK_Y, -21.5], yaw: 0.2 },
      { name: "stair", at: [2.6, 0, -2.4], yaw: -0.6, pitch: 0.2 },
      { name: "upper", at: [3.2, UPPER, -9.4], yaw: 0 },
      { name: "bed", at: [8.2, UPPER, -9.4], yaw: -0.3 },
      { name: "balcony", at: [5.6, UPPER, -16.3], yaw: 0.15, pitch: -0.08 },
      { name: "porch", at: [1.8, 0, 2.6], yaw: 0 },
      { name: "side", at: [15.6, DECK_Y, -14], yaw: 0 },
    ],
  });
}
