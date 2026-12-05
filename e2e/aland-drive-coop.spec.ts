// e2e-covers: src/projects/aland-drive/challenge/coop.ts src/projects/aland-drive/net/{online-world,computer-cars}.ts src/projects/aland-drive/render/shared-racers.ts src/projects/aland-drive/racers/shared.ts
import type { Server } from "node:http";
import type { Browser, Page } from "@playwright/test";
import type { RaceChallenge } from "../src/projects/aland-drive/challenge/types";
import { serveTiles } from "../src/projects/aland-drive/tools/serve-tiles.mjs";
import { layRace } from "./aland-drive-route";
import { LOCAL_RELAY } from "./relay";
import { expect, test } from "./test";
import { WEBGPU_BROWSER } from "./webgpu";

/*
 * Co-op on the run's own relay: two pages in a world of their own race one
 * racer in a co-op race of the test's own on the fixture's one tile. This is
 * the wiring alone: the invite and the join reach the other page, both count
 * down together, and the racer the first page runs drives on the second's.
 * Filling a room, leaving and retrying are `challenge/coop.test.ts`'s; who
 * runs a racer and its handover are `net/computer-cars.test.ts`'s and
 * `racers/shared.test.ts`'s. The race runs on the pages' own clocks.
 */

const PAGE = "/games/3d-games/aland-drive";
const FIXTURE_TILES = "src/projects/aland-drive/fixture";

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

test.use({ ...WEBGPU_BROWSER, openPages: 2 });
test.setTimeout(180_000);

async function joinWorld(browser: Browser, world: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  await page.goto(`${PAGE}?tiles=local:${tilesPort}&${LOCAL_RELAY}&drive-world=${world}&racers=1`);
  await page.waitForFunction(() => window.__alandDrive?.online().status === "connected" && window.__alandDrive.mapReady(), null, { timeout: 90_000 });
  return page;
}

test("a co-op race for two: invited and joined over the relay, counted down together, and the racer one page runs drives on the other", async ({ browser }) => {
  const world = `coop-${crypto.randomUUID()}`;
  const first = await joinWorld(browser, world);
  const second = await joinWorld(browser, world);
  const { race } = await layRace(first, { id: "fixture-coop-race", title: "Fixture co-op race" });
  for (const page of [first, second]) await page.evaluate((added: RaceChallenge) => window.__alandDrive?.addChallenge(added), race);

  await first.evaluate(({ x, z }) => window.__alandDrive?.placeNear(x, z), race.starts[0]);
  await first.waitForFunction(() => window.__alandDrive?.coop().kind === "free");
  await first.evaluate(() => window.__alandDrive?.coopInvite());
  await second.waitForFunction(() => window.__alandDrive?.coop().kind === "invited", null, { timeout: 30_000 });
  await second.evaluate(() => window.__alandDrive?.coopAccept());
  await first.waitForFunction(() => window.__alandDrive?.coop().joined.length === 1, null, { timeout: 30_000 });
  await first.evaluate(() => window.__alandDrive?.coopStart());
  for (const page of [first, second]) {
    await page.waitForFunction(() => window.__alandDrive?.challenge()?.phase === "countdown", null, { timeout: 30_000 });
    expect(await page.evaluate(() => window.__alandDrive?.challenge()?.players)).toBe(2);
  }

  // The first's start place is nearest the racer's grid place, so the first runs it, and the second sees it go.
  const racerOn = (page: Page) => page.evaluate(() => (window.__alandDrive?.computerCars() ?? []).find(({ driver }) => driver.kind === "racer") ?? null);
  await second.waitForFunction(() => (window.__alandDrive?.computerCars() ?? []).some(({ driver }) => driver.kind === "racer"), null, { timeout: 60_000 });
  expect(await racerOn(first)).toMatchObject({ runsHere: true });
  const seen = await racerOn(second);
  expect(seen).toMatchObject({ runsHere: false });
  const [x, , z] = seen?.position ?? [];
  await second.waitForFunction(
    (from) => {
      const racer = (window.__alandDrive?.computerCars() ?? []).find(({ driver }) => driver.kind === "racer");
      return racer !== undefined && Math.hypot(racer.position[0] - from.x, racer.position[2] - from.z) > 20;
    },
    { x, z },
    { timeout: 60_000 },
  );

  await first.context().close();
  await second.context().close();
});
