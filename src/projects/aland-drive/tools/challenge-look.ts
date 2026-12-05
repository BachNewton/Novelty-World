// A solo challenge played through headless, start to leave, as a player meets it: drives into its start ring and
// presses its button, opens the run's Settings, floors it through the countdown, lets the scripted driver take it to
// the finish, and leaves from the result card. Each step prints what the page reads (the run, the car, the day, the
// weather and the ground) and shoots the view, so a change to how a challenge starts, holds its own conditions or
// gives the world back is seen in one run. The simulation is held and stepped by hand from the ring on, so the
// countdown and the run play out the same however fast the machine draws.
//
// Prereq: a dev server and a tile server (`tools/serve-tiles.mjs`). Usage:
//   npm run slot -- browser -- npx tsx src/projects/aland-drive/tools/challenge-look.ts <challenge id> [<folder for the shots>]
// ALAND_DRIVE_URL is the page's address, with ?tiles=local:<port>.

import { mkdirSync } from "node:fs";
import { challengeById } from "../challenge/list";
import { openGame } from "./game-page.mjs";

const STEPS_A_SECOND = 120;
const COUNTDOWN_STEPS = 3 * STEPS_A_SECOND;
/** The scripted driver's cruise: this walks the challenge through, it doesn't chase its target. */
const CRUISE_MS = 20;
const LONGEST_S = 600;

const [id = "ship-at-three", out = "src/projects/aland-drive/.data/challenge-look"] = process.argv.slice(2);
const BASE = process.env.ALAND_DRIVE_URL ?? "http://localhost:3161/games/3d-games/aland-drive";
const challenge = challengeById(id);
const [start] = challenge.starts;
// eslint-disable-next-line security/detect-non-literal-fs-filename -- the folder the caller named for the shots
mkdirSync(out, { recursive: true });
const { page, step, close } = await openGame(BASE, { width: 1280, height: 720, init: undefined, initArg: undefined, clock: undefined });

const read = () =>
  page.evaluate(() => {
    const probe = window.__alandDrive;
    if (!probe) throw new Error("no probe");
    const run = probe.challenge();
    const [x, , z] = probe.car().position;
    return { run: run && { phase: run.phase, attempt: run.attempt, clockS: run.clockS, outcome: run.outcome }, car: probe.carId(), at: [Math.round(x), Math.round(z)], day: probe.day().date, hour: probe.day().hour.toFixed(2), weather: probe.weather()?.state ?? null, ground: probe.condition() };
  });
let shots = 0;
const show = async (moment: string) => {
  shots++;
  console.log(`${moment}: ${JSON.stringify(await read())}`);
  await page.screenshot({ path: `${out}/${String(shots).padStart(2, "0")}-${moment.replaceAll(" ", "-")}.png` });
};

console.log(`${challenge.title}: ${challenge.conditions.date.year}-${challenge.conditions.date.month}-${challenge.conditions.date.day} at ${challenge.conditions.hour}, ${challenge.conditions.weather}, in the ${challenge.car}`);
await step("map ready", () => page.waitForFunction(() => window.__alandDrive?.mapReady() === true, null, { timeout: 0 }));
await show("the world before");

await step("into the ring", async () => {
  await page.evaluate(({ x, z }) => {
    window.__alandDrive?.hold(true);
    window.__alandDrive?.placeNear(x, z);
  }, start);
  await page.getByLabel("Challenge here").waitFor({ timeout: 0 });
});
await show("in the ring");
await step("its button", async () => {
  await page.keyboard.press("KeyF");
  await page.waitForFunction(() => window.__alandDrive?.challenge()?.phase === "countdown", null, { timeout: 0 });
  // Its own day comes in behind the time cover.
  await page.waitForFunction((date) => window.__alandDrive?.day().date === date, `${challenge.conditions.date.year}-${String(challenge.conditions.date.month).padStart(2, "0")}-${String(challenge.conditions.date.day).padStart(2, "0")}`, { timeout: 0 });
});
await show("on the line");

await step("the run's Settings", async () => {
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Game menu" }).getByRole("button", { name: "Settings" }).click();
  await page.getByRole("dialog", { name: "Settings" }).waitFor({ timeout: 0 });
});
console.log(`Settings offer tyres: ${(await page.getByRole("radiogroup", { name: "Tyres" }).count()) > 0}`);
await show("settings");
await step("back to the run", async () => {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Game menu" }).waitFor({ state: "hidden", timeout: 0 });
});

await step("floored through the countdown", () => page.evaluate((steps) => window.__alandDrive?.advance(steps, { throttle: 1, brake: 0, steer: 0, handbrake: false }), COUNTDOWN_STEPS - 1));
await show("a step before green");
await step("green", () => page.evaluate(() => window.__alandDrive?.advance(2)));
await show("green");

await step("driven to the finish", () =>
  page.evaluate(
    ({ cruise, limit }) => {
      const probe = window.__alandDrive;
      if (!probe) throw new Error("no probe");
      probe.driveChallenge(cruise);
      for (let second = 0; second < limit && !probe.challenge()?.outcome; second++) probe.advance(120);
    },
    { cruise: CRUISE_MS, limit: LONGEST_S },
  ),
);
await step("the result card", () => page.getByRole("dialog", { name: "Challenge result" }).waitFor({ timeout: 0 }));
console.log(`the result card's focus: ${await page.evaluate(() => document.activeElement?.textContent ?? null)}`);
await show("finished");

await step("left from the card", async () => {
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Challenge result" }).waitFor({ state: "hidden", timeout: 0 });
});
await show("left");
await close();
