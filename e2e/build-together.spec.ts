// e2e-covers: src/projects/build-together/{session,use-world-session,protocol,api,server,memory-store,world,input}.ts src/projects/build-together/scene/{game-view,players,figure}.ts src/projects/build-together/components/{build-together,lobby,game}.tsx src/app/api/build-together/route.ts
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "./test";
import { LOCAL_RELAY } from "./relay";
import { WEBGPU_BROWSER } from "./webgpu";

/**
 * Build Together in a browser: two players in one world, through the route (on the run's own memory store) and the
 * run's relay. One makes the world in the lobby and places a brick with a click in Design mode; the other joins
 * from the list of worlds, sees the brick arrive and sees the first player's figure. Collisions, reach and where a
 * brick may go are the rules' (`physics.test.ts`, `building.test.ts`). The page's probe
 * (`window.__buildTogether`) reports what is drawn and where everyone is.
 */

test.use({ ...WEBGPU_BROWSER, openPages: 2 });
test.describe.configure({ timeout: 240_000 });

const VIEWPORT = { width: 640, height: 400 };

interface Probe {
  ready(): boolean;
  mode(): "play" | "design";
  bricks(): number;
  remotes(): { name: string; drawnAt: { x: number; y: number; z: number } | null }[];
}
/** The page's window, with its probe: functions run in the page, so each reaches it through this. */
type Paged = { __buildTogether?: Probe };

async function lobby(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: VIEWPORT })).newPage();
  await page.goto(`/games/3d-games/build-together?${LOCAL_RELAY}`);
  await page.getByLabel("Your name").fill(name);
  return page;
}

async function entered(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as unknown as Paged).__buildTogether?.ready() === true, null, { timeout: 120_000 });
}

test("a brick placed by one player appears for another, who sees their figure", async ({ browser }) => {
  const world = `Test ${crypto.randomUUID().slice(0, 8)}`;
  const ada = await lobby(browser, "Ada");
  await ada.getByLabel("New world's name").fill(world);
  await ada.getByRole("button", { name: "Create" }).click();
  await expect(ada).toHaveURL(/world=/);
  await entered(ada);

  const ben = await lobby(browser, "Ben");
  await ben.getByRole("button", { name: world }).click();
  await entered(ben);
  await expect(ben.getByTestId("players")).toHaveAttribute("title", "Ada");

  // Design mode builds where the pointer is, without pointer lock: the click lands on the ground in front.
  await ada.keyboard.press("Tab");
  await ada.waitForFunction(() => (window as unknown as Paged).__buildTogether?.mode() === "design");
  await ada.mouse.click(VIEWPORT.width / 2, VIEWPORT.height / 2);
  await ada.waitForFunction(() => (window as unknown as Paged).__buildTogether?.bricks() === 1);

  await ben.waitForFunction(() => (window as unknown as Paged).__buildTogether?.bricks() === 1);
  await ben.waitForFunction(() => (window as unknown as Paged).__buildTogether?.remotes().some((r) => r.name === "Ada" && r.drawnAt !== null) === true);
});
