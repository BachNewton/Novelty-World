import type { Paint, Shell, V3 } from "../dealers/shell";
import type { PlanRect } from "../../walk-in/place";

/*
 * The furniture of the player homes, each at its own origin on the floor, its front to +z, stood by a design with
 * `House.piece`. Each has its footprint beside it, so the piece drawn is the piece walked round. A box has no
 * underside, and what rests on another rests whole on it or stands a little proud of it, so no two faces share a
 * plane.
 */

/** A piece's footprint and height, for `House.piece`'s `solid`. */
export interface Stands {
  rect: PlanRect;
  tallM: number;
}

const halves = (wide: number, deep: number, tallM: number): Stands => ({ rect: [-wide / 2, -deep / 2, wide / 2, deep / 2], tallM });
const FOLIAGE: readonly Paint[] = ["tree-birch", "house-moss", "tree-spruce"];

/** A long sofa on a timber plinth: seat and back cushions and two throws. */
export function sofa(s: Shell, wide: number, cloth: Paint, throws: readonly [Paint, Paint]) {
  s.box([-wide / 2 + 0.04, 0, -0.42], [wide / 2 - 0.04, 0.14, 0.4], "dealer-timber-dark");
  s.box([-wide / 2 + 0.17, 0.14, -0.43], [wide / 2 - 0.17, 0.34, 0.43], cloth, { shade: 0.85 });
  for (const side of [-1, 1]) s.box([side * (wide / 2 - 0.085) - 0.08, 0.14, -0.45], [side * (wide / 2 - 0.085) + 0.08, 0.62, 0.45], cloth, { shade: 0.92 });
  s.box([-wide / 2 + 0.18, 0.34, -0.425], [wide / 2 - 0.18, 0.8, -0.28], cloth, { shade: 0.8 });
  const seats = Math.max(2, Math.round((wide - 0.36) / 0.85));
  const step = (wide - 0.4) / seats;
  for (let seat = 0; seat < seats; seat++) {
    const x0 = -(wide - 0.4) / 2 + seat * step;
    s.box([x0 + 0.015, 0.34, -0.11], [x0 + step - 0.015, 0.47, 0.42], cloth);
    s.box([x0 + 0.03, 0.34, -0.275], [x0 + step - 0.03, 0.88, -0.12], cloth, { shade: [0.88, 0.88, 1, 1] });
  }
  throws.forEach((paint, index) => {
    s.within({ x: (index === 0 ? -1 : 1) * (wide / 2 - 0.5), y: 0.474, z: 0.02, yaw: index === 0 ? 0.35 : -0.3 }, () => s.box([-0.22, 0, -0.08], [0.22, 0.36, 0.06], paint));
  });
}
export const sofaStands = (wide: number) => halves(wide, 0.96, 0.88);

export function armchair(s: Shell, cloth: Paint, frame: Paint) {
  for (const x of [-0.39, 0.39]) {
    for (const z of [-0.31, 0.31]) s.box([x - 0.03, 0, z - 0.03], [x + 0.03, 0.56, z + 0.03], frame);
    s.box([x - 0.04, 0.561, -0.36], [x + 0.04, 0.6, 0.37], frame, {}, []);
  }
  s.box([-0.35, 0.28, -0.22], [0.35, 0.44, 0.34], cloth, {}, []);
  s.within({ y: 0.4, z: -0.27, pitch: -0.2 }, () => s.box([-0.34, 0, -0.07], [0.34, 0.5, 0.07], cloth, { shade: 0.9 }));
}
export const armchairStands = halves(0.86, 0.8, 0.9);

export function lowTable(s: Shell, wide: number, deep: number, top: Paint) {
  s.box([-wide / 2, 0.34, -deep / 2], [wide / 2, 0.4, deep / 2], top, { gloss: 0.3 }, []);
  for (const x of [-1, 1]) s.box([x * (wide / 2 - 0.12) - 0.05, 0, -deep / 2 + 0.09], [x * (wide / 2 - 0.12) + 0.05, 0.338, deep / 2 - 0.09], "dealer-steel-dark");
  s.box([-wide / 4, 0.403, -0.12], [-wide / 4 + 0.3, 0.44, 0.1], "house-sea");
  s.box([-wide / 4 + 0.03, 0.44, -0.1], [-wide / 4 + 0.27, 0.47, 0.08], "house-wool");
  s.within({ x: wide / 4, y: 0.403 }, () => s.lathe([[0.06, 0], [0.1, 0.06], [0.11, 0.1]], 9, "house-concrete"));
}
export const lowTableStands = (wide: number, deep: number) => halves(wide, deep, 0.47);

export function rug(s: Shell, wide: number, deep: number, field: Paint, border: Paint) {
  s.box([-wide / 2, 0, -deep / 2], [wide / 2, 0.012, deep / 2], border);
  s.box([-wide / 2 + 0.14, 0.012, -deep / 2 + 0.14], [wide / 2 - 0.14, 0.02, deep / 2 - 0.14], field, { pattern: "speckle" });
}

function diningChair(s: Shell, seat: Paint, frame: Paint) {
  for (const x of [-0.19, 0.19]) {
    for (const z of [-0.185, 0.185]) s.box([x - 0.025, 0, z - 0.025], [x + 0.025, 0.429, z + 0.025], frame);
    s.box([x - 0.02, 0.481, -0.205], [x + 0.02, 0.84, -0.165], frame);
  }
  s.box([-0.225, 0.43, -0.225], [0.225, 0.48, 0.225], seat, {}, []);
  s.box([-0.168, 0.7, -0.2], [0.168, 0.83, -0.172], frame, {}, []);
}

/** A long table, chairs down both sides, set for a meal. */
export function diningSet(s: Shell, wide: number, top: Paint, seat: Paint) {
  s.box([-wide / 2, 0.72, -0.47], [wide / 2, 0.77, 0.47], top, { gloss: 0.25 }, []);
  for (const x of [-1, 1]) s.box([x * (wide / 2 - 0.3) - 0.05, 0, -0.34], [x * (wide / 2 - 0.3) + 0.05, 0.718, 0.34], "dealer-steel-dark");
  const each = Math.floor((wide - 0.3) / 0.65);
  for (let index = 0; index < each; index++) {
    const x = (index - (each - 1) / 2) * 0.65;
    for (const side of [-1, 1]) {
      s.within({ x, z: side * 0.66, yaw: side > 0 ? Math.PI : 0 }, () => diningChair(s, seat, "dealer-timber-dark"));
      s.within({ x, y: 0.773, z: side * 0.28 }, () => s.lathe([[0.13, 0], [0.12, 0.012], [0, 0.014]], 10, "house-wool", { gloss: 0.2 }));
    }
  }
  s.within({ y: 0.773 }, () => {
    s.lathe([[0.07, 0], [0.1, 0.12], [0.05, 0.2]], 8, "house-sea", { gloss: 0.4 });
    for (let branch = 0; branch < 5; branch++) s.bar([0, 0.15, 0], [Math.cos(branch * 1.3) * 0.14, 0.4 + (branch % 2) * 0.07, Math.sin(branch * 1.3) * 0.14], 0.018, "tree-birch");
  });
}
export const diningSetStands = (wide: number) => halves(wide, 1.82, 0.84);

/** A run of cupboards with a wall behind it: a worktop, a sink and tap, a hob and oven, and shelves of crockery over. */
export function kitchenRun(s: Shell, wide: number, front: Paint, top: Paint) {
  s.box([-wide / 2 + 0.03, 0, -0.28], [wide / 2 - 0.03, 0.099, 0.22], "dealer-shade");
  s.box([-wide / 2, 0.1, -0.3], [wide / 2, 0.859, 0.25], front, { shade: 0.72 }, []);
  const doors = Math.max(2, Math.round(wide / 0.6));
  const step = wide / doors;
  for (let door = 0; door < doors; door++) {
    const x0 = -wide / 2 + door * step;
    const oven = door === doors - 2;
    s.box([x0 + 0.008, 0.112, 0.25], [x0 + step - 0.008, 0.848, 0.275], oven ? "dealer-rubber" : front, oven ? { gloss: 0.5 } : {}, ["north"]);
    s.box([x0 + 0.1, 0.76, 0.275], [x0 + step - 0.1, 0.785, 0.3], "house-brass", { gloss: 0.4 }, ["north"]);
  }
  s.box([-wide / 2 - 0.006, 0.86, -0.306], [wide / 2 + 0.006, 0.905, 0.31], top, { gloss: 0.45 }, []);
  const sink = -wide / 4;
  s.box([sink - 0.3, 0.905, -0.17], [sink + 0.3, 0.915, 0.21], "dealer-steel", { gloss: 0.5 });
  s.box([sink - 0.24, 0.915, -0.11], [sink + 0.24, 0.922, 0.16], "dealer-shade");
  s.bar([sink, 0.91, -0.22], [sink, 1.2, -0.22], 0.03, "house-brass", { gloss: 0.5 });
  s.bar([sink, 1.2, -0.233], [sink, 1.2, -0.03], 0.026, "house-brass", { gloss: 0.5 });
  const hob = wide / 2 - 1.5 * step;
  s.box([hob - 0.28, 0.905, -0.2], [hob + 0.28, 0.917, 0.22], "dealer-rubber", { gloss: 0.7 });
  for (const y of [1.48, 1.86]) {
    s.box([-wide / 2 + 0.1, y, -0.3], [wide / 2 - 0.1, y + 0.035, -0.06], "house-oak", {}, []);
    for (let x = -wide / 2 + 0.32, index = 0; x < wide / 2 - 0.2; x += 0.34, index++) {
      if (index % 4 === 3) continue;
      const high = 0.07 + (index % 3) * 0.04;
      s.within({ x, y: y + 0.038, z: -0.18 }, () => s.lathe([[0.07, 0], [0.09, high], [0, high + 0.005]], 8, (["house-wool", "house-sea", "house-rust"] as const)[index % 3], { gloss: 0.3 }));
    }
  }
}
export const kitchenRunStands = (wide: number) => halves(wide, 0.64, 0.95);

/** An island with a stone top, three stools on its front and a bowl of apples. */
export function island(s: Shell, wide: number, front: Paint, top: Paint) {
  s.box([-wide / 2 + 0.05, 0, -0.4], [wide / 2 - 0.05, 0.859, 0.14], front, { pattern: "boards" });
  s.box([-wide / 2, 0.86, -0.46], [wide / 2, 0.92, 0.46], top, { gloss: 0.45 }, []);
  for (const at of [-1, 0, 1]) {
    s.within({ x: (at * wide) / 3.4, z: 0.56 }, () => {
      s.lathe([[0.17, 0], [0.03, 0.03], [0.025, 0.63]], 8, "dealer-steel-dark");
      s.lathe([[0.025, 0.63], [0.18, 0.64], [0.18, 0.68], [0, 0.69]], 12, "dealer-leather");
    });
  }
  s.within({ x: wide / 3.2, y: 0.923, z: -0.1 }, () => {
    s.lathe([[0.09, 0], [0.19, 0.09]], 10, "house-oak");
    for (const [x, z] of [[-0.06, 0], [0.06, 0.04], [0.02, -0.07]]) s.within({ x, z, y: 0.03 }, () => s.lathe([[0.02, 0], [0.055, 0.04], [0.04, 0.09], [0, 0.085]], 7, "house-rust"));
  });
}
export const islandStands = (wide: number): Stands => ({ rect: [-wide / 2, -0.46, wide / 2, 0.74], tallM: 0.92 });

/** A round steel stove on a slate, its fire lit, its flue up to the ceiling and logs stacked beside it. */
export function woodStove(s: Shell, ceilingM: number) {
  s.box([-0.55, 0, -0.45], [0.95, 0.02, 0.5], "house-slate", { gloss: 0.3 });
  s.within({ y: 0.022 }, () => {
    s.lathe([[0.3, 0], [0.32, 0.06], [0.32, 1.1], [0.27, 1.17], [0.09, 1.19], [0, 1.19]], 14, "dealer-rubber", { gloss: 0.3 });
    s.box([-0.22, 0.33, 0.27], [0.22, 0.83, 0.345], "dealer-steel-dark", {}, ["north"]);
    s.box([-0.17, 0.38, 0.345], [0.17, 0.78, 0.352], "house-ember", { glow: 1 }, ["north"]);
    for (const [x, high] of [[-0.09, 0.2], [0, 0.31], [0.09, 0.16]] as const) s.tri([x - 0.05, 0.39, 0.358], [x + 0.04, 0.39, 0.358], [x, 0.39 + high, 0.358], "house-bulb", { glow: 1 });
    s.lathe([[0.085, 1.192], [0.085, ceilingM - 0.022]], 10, "dealer-rubber", { gloss: 0.3 });
  });
  for (let row = 0; row < 4; row++) {
    for (let log = 0; log < 3 - (row % 2); log++) {
      const [x, y] = [0.56 + log * 0.14 + (row % 2) * 0.07, 0.09 + row * 0.119];
      s.bar([x, y, -0.22], [x, y, 0.24 + (log % 2) * 0.03], 0.11, log % 2 ? "house-oak" : "house-aspen", { shade: 0.85 });
    }
  }
}
export const woodStoveStands: Stands = { rect: [-0.5, -0.4, 0.95, 0.45], tallM: 2 };

export function floorLamp(s: Shell, shade: Paint) {
  s.lathe([[0.17, 0], [0.17, 0.025], [0.02, 0.04], [0.015, 1.4]], 10, "dealer-steel-dark");
  s.lathe([[0.22, 1.36], [0.13, 1.66]], 12, shade, { glow: 0.55 });
  s.lathe([[0.1, 1.39], [0, 1.4]], 8, "house-bulb", { glow: 1 });
}
export const floorLampStands = halves(0.4, 0.4, 1.66);

/** A pendant hung from its origin. */
export function pendant(s: Shell, dropM: number, shade: Paint) {
  s.bar([0, 0, 0], [0, -dropM + 0.2, 0], 0.014, "dealer-rubber");
  s.lathe([[0.27, -dropM], [0.22, -dropM + 0.13], [0.05, -dropM + 0.22]], 14, shade, { gloss: 0.2 });
  s.lathe([[0.12, -dropM + 0.03], [0, -dropM + 0.02]], 10, "house-bulb", { glow: 1 });
}

/** A light set in the ceiling it hangs from, at its origin. */
export function downlight(s: Shell) {
  s.box([-0.075, -0.022, -0.075], [0.075, 0, 0.075], "dealer-steel-dark", {}, ["top", "bottom"]);
  s.box([-0.055, -0.018, -0.055], [0.055, -0.012, 0.055], "house-bulb", { glow: 1 }, []);
}

/** A light on a wall behind its origin, shining down it. */
export function wallLight(s: Shell) {
  s.box([-0.07, -0.16, 0], [0.07, 0.12, 0.11], "dealer-steel-dark", {}, ["north"]);
  s.box([-0.05, -0.174, 0.02], [0.05, -0.165, 0.09], "house-bulb", { glow: 1 }, []);
}

/** Open shelves of books against a wall behind them. */
export function bookshelf(s: Shell, wide: number, tall: number, timber: Paint) {
  for (const x of [-wide / 2, wide / 2 - 0.04]) s.box([x, 0, -0.17], [x + 0.04, tall, 0.17], timber);
  const colours: readonly Paint[] = ["house-sea", "house-rust", "house-wool", "house-moss", "house-linen", "dealer-timber-dark"];
  for (let y = 0.06, shelf = 0; y < tall - 0.3; y += 0.4, shelf++) {
    s.box([-wide / 2 + 0.04, y, -0.16], [wide / 2 - 0.04, y + 0.03, 0.16], timber, {}, []);
    for (let x = -wide / 2 + 0.09, book = 0; x < wide / 2 - 0.16; book++) {
      const thick = 0.035 + ((book * 7 + shelf * 3) % 5) * 0.012;
      if ((book + shelf * 2) % 9 !== 4) s.box([x, y + 0.03, -0.14 + ((book * 3) % 4) * 0.012], [x + thick, y + 0.2 + ((book * 5 + shelf) % 4) * 0.035, 0.1], colours[(book * 2 + shelf) % colours.length]);
      x += thick + 0.008;
    }
  }
}
export const bookshelfStands = (wide: number, tall: number) => halves(wide, 0.36, tall);

export function plant(s: Shell, tall: number, pot: Paint) {
  s.lathe([[0.19, 0], [0.25, 0.4], [0.22, 0.4], [0.2, 0.36], [0, 0.36]], 10, pot);
  for (let leaf = 0; leaf < 9; leaf++) {
    const turn = leaf * 2.4;
    const high = tall * (0.55 + ((leaf * 5) % 9) / 20);
    const [x, z] = [Math.cos(turn), Math.sin(turn)];
    const tip: V3 = [x * 0.36, high, z * 0.36];
    const middle = (side: number): V3 => [x * 0.16 - z * 0.09 * side, 0.36 + (high - 0.36) * 0.6, z * 0.16 + x * 0.09 * side];
    s.tri([0, 0.36, 0], middle(1), middle(-1), FOLIAGE[leaf % 3]);
    s.tri(middle(-1), middle(1), tip, FOLIAGE[leaf % 3], {}, [0.9, 0.9, 1.1]);
  }
}
export const plantStands = halves(0.5, 0.5, 1.2);

/** A picture on a wall behind its origin: an island on the sea in three flat colours. */
export function picture(s: Shell, wide: number, tall: number) {
  s.box([-wide / 2, -tall / 2, 0], [wide / 2, tall / 2, 0.035], "dealer-timber-dark", {}, ["north"]);
  const [x, y] = [wide / 2 - 0.07, tall / 2 - 0.07];
  s.quad([-x, -y, 0.04], [x, -y, 0.04], [x, y, 0.04], [-x, y, 0.04], "house-linen");
  s.quad([-x, -y, 0.045], [x, -y, 0.045], [x, -y * 0.2, 0.045], [-x, -y * 0.2, 0.045], "house-sea");
  s.tri([-x * 0.7, -y * 0.2, 0.05], [x * 0.5, -y * 0.2, 0.05], [-x * 0.2, y * 0.3, 0.05], "house-rust");
}

/** Two benches of aspen slats, the back one high, with a wall behind them. */
export function saunaBenches(s: Shell, wide: number) {
  for (const [y, z] of [[0.44, 0.32], [0.88, -0.3]] as const) {
    for (let slat = 0; slat < 5; slat++) s.box([-wide / 2, y, z - 0.28 + slat * 0.117], [wide / 2, y + 0.035, z - 0.28 + slat * 0.117 + 0.1], "house-aspen", {}, []);
    for (const x of [-wide / 2 + 0.12, wide / 2 - 0.18]) s.box([x, 0, z - 0.2], [x + 0.06, y - 0.003, z + 0.22], "house-aspen", { shade: 0.7 });
  }
  for (const y of [1.25, 1.42]) s.box([-wide / 2, y, -0.58], [wide / 2, y + 0.09, -0.55], "house-aspen", {}, []);
  s.within({ x: wide / 2 - 0.3, y: 0.917, z: -0.3 }, () => s.box([-0.2, 0, -0.16], [0.2, 0.03, 0.2], "house-wool"));
}
export const saunaBenchesStands = (wide: number): Stands => ({ rect: [-wide / 2, -0.62, wide / 2, 0.6], tallM: 1.5 });

/** A sauna's stove piled with stones, a bucket and ladle by it. */
export function saunaStove(s: Shell) {
  s.box([-0.3, 0, -0.28], [0.3, 0.66, 0.28], "dealer-rubber", { gloss: 0.2 });
  s.box([-0.16, 0.2, 0.28], [0.16, 0.42, 0.295], "house-ember", { glow: 0.9 }, ["north"]);
  for (let stone = 0; stone < 11; stone++) {
    const ring = stone === 10 ? 0 : 0.2;
    const turn = stone * 0.63;
    s.within({ x: Math.cos(turn) * ring, z: Math.sin(turn) * ring, y: stone === 10 ? 0.72 : 0.663, yaw: turn * 1.7 }, () => s.lathe([[0.07, 0], [0.11, 0.06], [0.05, 0.14], [0, 0.15]], 5, "house-slate", { shade: 0.8 + (stone % 4) * 0.12 }));
  }
  s.within({ x: 0.5, z: 0.2 }, () => {
    s.lathe([[0.13, 0], [0.16, 0.26]], 9, "house-aspen");
    s.lathe([[0.15, 0.2], [0, 0.2]], 9, "water", { gloss: 0.6 });
    s.bar([0.02, 0.21, 0], [0.3, 0.38, 0.05], 0.02, "house-oak");
  });
}
export const saunaStoveStands: Stands = { rect: [-0.32, -0.3, 0.66, 0.36], tallM: 0.9 };

/** A low bed, its head to -z, made with a wool throw. */
export function bed(s: Shell) {
  s.box([-0.96, 0, -1.08], [0.96, 0.26, 1.06], "house-oak", { shade: 0.85 });
  s.box([-1.08, 0, -1.2], [1.08, 0.92, -1.1], "house-oak", { pattern: "boards" });
  s.box([-0.9, 0.26, -1.06], [0.9, 0.48, 1.02], "house-wool");
  s.box([-0.915, 0.4, 0.05], [0.915, 0.505, 1.04], "house-sea", { pattern: "speckle" }, []);
  for (const x of [-0.45, 0.45]) s.box([x - 0.34, 0.48, -0.98], [x + 0.34, 0.62, -0.62], "house-linen");
}
export const bedStands: Stands = { rect: [-1.08, -1.2, 1.08, 1.06], tallM: 0.92 };

/** A lounger of deck boards with a cushion, its foot to +z. */
export function lounger(s: Shell, cloth: Paint) {
  for (const x of [-0.3, 0.25]) s.box([x, 0, -0.7], [x + 0.05, 0.299, 0.84], "house-deck", { shade: 0.8 });
  for (let slat = 0; slat < 9; slat++) s.box([-0.34, 0.3, -0.44 + slat * 0.145], [0.34, 0.33, -0.44 + slat * 0.145 + 0.115], "house-deck");
  s.box([-0.3, 0.332, -0.38], [0.3, 0.39, 0.8], cloth, {}, []);
  s.within({ y: 0.36, z: -0.45, pitch: -0.75 }, () => {
    s.box([-0.34, 0, -0.03], [0.34, 0.75, 0.01], "house-deck", {}, []);
    s.box([-0.29, 0.04, 0.012], [0.29, 0.7, 0.07], cloth, {}, ["north"]);
  });
}
export const loungerStands: Stands = { rect: [-0.36, -1, 0.36, 0.88], tallM: 0.95 };

/** A steel fire bowl, its coals glowing. */
export function fireBowl(s: Shell) {
  s.lathe([[0.22, 0], [0.16, 0.12]], 12, "dealer-steel-dark");
  s.lathe([[0.16, 0.12], [0.48, 0.34], [0.46, 0.37], [0.4, 0.31]], 12, "dealer-steel-dark", { gloss: 0.2 });
  s.lathe([[0.42, 0.29], [0, 0.33]], 12, "house-ember", { glow: 0.65, pattern: "speckle" });
}
export const fireBowlStands = halves(0.96, 0.96, 0.4);

/** Hooks with two coats over a bench and boots, a wall behind them. */
export function coatWall(s: Shell) {
  s.box([-0.6, 1.62, -0.2], [0.6, 1.7, -0.17], "house-oak", {}, []);
  for (const [x, paint] of [[-0.32, "house-rust"], [0.25, "house-sea"]] as const) s.box([x - 0.2, 0.92, -0.168], [x + 0.2, 1.6, -0.05], paint, { shade: [0.75, 0.75, 1, 1] }, []);
  s.box([-0.6, 0.4, -0.2], [0.6, 0.45, 0.17], "house-oak", {}, []);
  for (const x of [-0.5, 0.44]) s.box([x, 0, -0.15], [x + 0.06, 0.398, 0.13], "dealer-steel-dark");
  for (const x of [-0.2, -0.04, 0.2, 0.36]) s.box([x - 0.05, 0, -0.04], [x + 0.05, 0.2, 0.15], x < 0.1 ? "dealer-rubber" : "dealer-leather");
}
export const coatWallStands: Stands = { rect: [-0.62, -0.22, 0.62, 0.2], tallM: 1.7 };

/** A low post light by a drive. */
export function pathLight(s: Shell) {
  s.box([-0.06, 0, -0.06], [0.06, 0.66, 0.06], "dealer-steel-dark");
  s.box([-0.05, 0.68, -0.05], [0.05, 0.74, 0.05], "house-bulb", { glow: 1 }, []);
  s.box([-0.075, 0.76, -0.075], [0.075, 0.8, 0.075], "dealer-steel-dark", {}, []);
}
export const pathLightStands = halves(0.15, 0.15, 0.8);
