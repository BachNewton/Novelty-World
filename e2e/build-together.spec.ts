// e2e-covers: src/projects/build-together/{session,use-world-session,protocol,api,server,memory-store,world,world-list,input}.ts src/projects/build-together/scene/{game-view,players,figure}.ts src/projects/build-together/components/{build-together,lobby,game}.tsx src/app/api/build-together/route.ts
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "./test";
import { localRoomList } from "./relay";
import { WEBGPU_BROWSER } from "./webgpu";

/**
 * Build Together in a browser: two players in one world, through the route (on the run's own memory store), the
 * run's relay and its room list's stand-in. One makes the world in the lobby and places a brick with a click in
 * Design mode, while the other's lobby, open all along, shows the world appear with the first player in it and its
 * brick count rise; the other then joins from that list, sees the brick arrive and sees the first player's figure.
 * Last, the first goes back to the lobby and deletes the world, and the other, still in it, is told it is gone.
 * Collisions, reach and where a brick may go are the rules' (`physics.test.ts`, `building.test.ts`), and how the
 * lobby merges its lists is `world-list.test.ts`'s. The page's probe (`window.__buildTogether`) reports what is
 * drawn and where everyone is.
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

/** A player's lobby, in a browser with its own saved profile, on the test's own room list. */
async function lobby(browser: Browser, name: string, roomList: string): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEWPORT });
  const profile = JSON.stringify({ state: { id: crypto.randomUUID(), name }, version: 0 });
  await context.addInitScript((value) => localStorage.setItem("nw:profile", value), profile);
  const page = await context.newPage();
  await page.goto(`/games/3d-games/build-together?${roomList}`);
  return page;
}

async function entered(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as unknown as Paged).__buildTogether?.ready() === true, null, { timeout: 120_000 });
}

test("a brick placed by one player appears for another, whose lobby saw it live, who sees their figure, and who learns the world was deleted", async ({ browser }) => {
  const world = `Test ${crypto.randomUUID().slice(0, 8)}`;
  const roomList = localRoomList();
  const ben = await lobby(browser, "Ben", roomList);
  const ada = await lobby(browser, "Ada", roomList);
  await ada.getByLabel("New world's name").fill(world);
  await ada.getByRole("button", { name: "Create" }).click();
  await expect(ada).toHaveURL(/world=/);
  await entered(ada);

  const listed = ben.getByRole("button", { name: world });
  await expect(listed.getByTestId("here")).toHaveAttribute("title", "Ada");
  await expect(listed.getByLabel("0 bricks")).toBeVisible();

  // Design mode builds where the pointer is, without pointer lock: the click lands on the ground in front.
  await ada.keyboard.press("Tab");
  await ada.waitForFunction(() => (window as unknown as Paged).__buildTogether?.mode() === "design");
  await ada.mouse.click(VIEWPORT.width / 2, VIEWPORT.height / 2);
  await ada.waitForFunction(() => (window as unknown as Paged).__buildTogether?.bricks() === 1);
  await expect(listed.getByLabel("1 bricks")).toBeVisible();

  await listed.click();
  await entered(ben);
  // Who is here is in the menu, the player first.
  await ben.keyboard.press("Escape");
  await expect(ben.getByRole("dialog", { name: "Menu" }).getByTestId("players")).toHaveAttribute("title", "Ben, Ada");
  await ben.waitForFunction(() => (window as unknown as Paged).__buildTogether?.bricks() === 1);
  await ben.waitForFunction(() => (window as unknown as Paged).__buildTogether?.remotes().some((r) => r.name === "Ada" && r.drawnAt !== null) === true);

  // Delete on a world asks to delete it, as holding it does.
  await ada.keyboard.press("Escape");
  await ada.getByRole("button", { name: "Leave the world" }).click();
  const own = ada.getByRole("button", { name: world });
  await own.focus();
  await ada.keyboard.press("Delete");
  await ada.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(own).toHaveCount(0);
  await expect(ben.getByRole("alertdialog", { name: "This world was deleted" })).toContainText("Ada deleted this world.");
});
