// e2e-covers: src/projects/betrayal/input/controls.ts src/projects/betrayal/art/{house-scene,house-targets}.ts src/projects/betrayal/components/play/{play-screen,play-game}.tsx src/projects/betrayal/share.ts
import { test, expect } from "./test";
import { clickTarget, pointOf, readout, resume, seededGame, until } from "./betrayal-game";

/**
 * Betrayal's hot-seat game, the page's default, reached by real input: the
 * mouse picking a target in the 3D house and the keyboard turning and placing
 * a room, a turn ended and the game resumed from this browser's save; and a
 * finger's first tap previewing a move and its second making it. What each
 * input means is unit-tested (`input/`, `play/`); these check the browser's
 * own events reach the game. Every wait is on the game's own state
 * (window.__betrayalPlay), never a pause.
 */

test.use({ launchOptions: { args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu"] } });
test.setTimeout(120_000);

/** The room stack is the Game Room, and the event deck starts with Something Hidden, which asks a question. */
const GAME = seededGame({ stack: ["game-room"], decks: { event: ["something-hidden"] } });

test("keyboard and mouse: a target picked in the house, a room turned and placed from the keys, a turn ended, and a reload resumes", async ({ page }) => {
  await resume(page, GAME);
  await until(page, "play.holder === 0 && play.pending?.kind === 'turn'");

  await clickTarget(page, "explore:ground:2:-1");
  await until(page, "play.ghost?.tile === 'game-room' && play.ghost.rotation === 0");
  await page.keyboard.press("Tab");
  await until(page, "play.ghost?.rotation === 1");
  await page.keyboard.press("Enter");

  await until(page, "play.pending?.kind === 'choose-one' && play.card?.asks === true");
  await page.getByRole("dialog", { name: "Card drawn: Something Hidden" }).getByRole("button", { name: "Don't roll" }).click();
  await until(page, "play.holder === 0 && play.pending?.kind === 'turn'");
  await page.getByRole("button", { name: "End turn" }).click();
  await until(page, "play.holder === 1 && play.turnSeat === 1 && play.pending?.kind === 'turn'");

  const { version } = await readout(page);
  await page.reload();
  await page.getByRole("button", { name: "Resume" }).click();
  await until(page, `play.version === ${version} && play.holder === 1 && play.rotations['game-room'] === 1`);
});

test.describe("touch", () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

  test("a first tap previews a move, and a second makes it", async ({ page }) => {
    const LANDING = "room:upper-landing";
    await resume(page, GAME);
    await until(page, "play.holder === 0 && play.pending?.kind === 'turn' && play.floor === 'ground'");
    const stairs = await pointOf(page, LANDING);
    await page.touchscreen.tap(stairs.x, stairs.y);
    await until(page, `play.preview?.target === '${LANDING}'`);
    expect((await readout(page)).rooms["zoe-ingstrom"]).toBe("entrance-hall");
    await page.touchscreen.tap(stairs.x, stairs.y);
    await until(page, `play.rooms['zoe-ingstrom'] === 'upper-landing' && play.holder === 0`);
  });
});
