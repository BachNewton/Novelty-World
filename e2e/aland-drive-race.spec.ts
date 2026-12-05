// e2e-covers: src/projects/aland-drive/challenge/session.ts src/projects/aland-drive/render/challenge-marks.ts src/projects/aland-drive/components/aland-drive.tsx
import type { Server } from "node:http";
import type { Page } from "@playwright/test";
import type { RaceChallenge } from "../src/projects/aland-drive/challenge/types";
import { serveTiles } from "../src/projects/aland-drive/tools/serve-tiles.mjs";
import { challengeOf, COUNTDOWN_STEPS, layRace, STEPS_A_SECOND } from "./aland-drive-route";
import { expect, test } from "./test";
import { WEBGPU_BROWSER } from "./webgpu";

/*
 * A race of the test's own on the fixture's one tile (`aland-drive-route.ts`),
 * a sprint played solo. The simulation is held and stepped by hand once the race
 * is chosen, so the countdown and the run play out the same however fast the
 * machine draws. This is the wiring alone, the one solo challenge's: the ring's
 * button opens the race's card, and a finish brings up the result card. Places,
 * medals and laps are `challenge/`'s own tests'; how a racer drives is
 * `racers/`'s own tests' and the vetting tool's.
 */

const PAGE = "/games/3d-games/aland-drive";
const FIXTURE_TILES = "src/projects/aland-drive/fixture";
const TITLE = "Fixture race";
/** The scripted driver's speed: this is wiring, not racecraft. */
const FAST_MS = 24;

let tiles: Server;
let tilesPort: number;

test.beforeAll(async () => {
  const { server, port } = await serveTiles(FIXTURE_TILES);
  tiles = server;
  tilesPort = port;
});

test.afterAll(() => {
  tiles.close();
});

test.use(WEBGPU_BROWSER);
test.setTimeout(120_000);

/** Steps a held page by hand, with the scripted driver along the race's route at this speed, until its own finish is in. */
const driveToFinish = (page: Page, cruiseMS: number, longestS = 240) =>
  page.evaluate(
    ({ cruise, limit }) => {
      const probe = window.__alandDrive;
      if (!probe) throw new Error("no probe");
      probe.driveChallenge(cruise);
      for (let step = 0; step < limit; step++) {
        const run = probe.challenge();
        if (!run || run.outcome || run.results[run.seat] !== null) break;
        probe.advance(1);
      }
      return probe.challenge();
    },
    { cruise: cruiseMS, limit: longestS * STEPS_A_SECOND },
  );

const advance = (page: Page, steps: number) => page.evaluate((count) => window.__alandDrive?.advance(count), steps);

test("a solo race: its card opens from its ring, and a finish brings up its result card", async ({ page }) => {
  await page.goto(`${PAGE}?tiles=local:${tilesPort}&racers=0`);
  await page.waitForFunction(() => window.__alandDrive !== undefined && window.__alandDrive.frames() > 0, null, { timeout: 60_000 });
  const { race } = await layRace(page, { id: "fixture-race", title: TITLE });
  await page.evaluate((added: RaceChallenge) => {
    const probe = window.__alandDrive;
    if (!probe) throw new Error("no probe");
    probe.addChallenge(added);
    probe.hold(true);
    probe.placeNear(added.starts[0].x, added.starts[0].z);
  }, race);

  await expect(page.getByLabel("Race here")).toContainText(TITLE);
  await page.keyboard.press("KeyF");
  const card = page.getByRole("dialog", { name: "Race" });
  await card.getByRole("button", { name: "Start" }).click();
  await expect(card).toBeHidden();
  expect(await challengeOf(page)).toMatchObject({ id: race.id, phase: "countdown" });

  await advance(page, COUNTDOWN_STEPS + 1);
  const finished = await driveToFinish(page, FAST_MS);
  expect(finished?.outcome?.passed).toBe(true);
  await expect(page.getByRole("dialog", { name: "Race result" })).toBeVisible();
});
