// Plays Betrayal headless, scenario by scenario, each a stretch of a real game driven the way a player would drive it,
// and says which played through. It answers "does the whole game still play on each input?" after a change to the UI,
// the controls or the cards' flow: each input method is complete on its own (the project's CLAUDE.md), so a game is
// played on the pad alone, a trade on the keyboard and mouse alone, and a turn by touch alone. It is a tool, run when
// that question comes up, never in the suite; the wiring each input needs is the e2e specs' (e2e/betrayal-*.spec.ts).
//
//   pad             a whole game on the pad alone: a discovery and the room turned, a card's damage split on the
//                   d-pad, a trade offered and accepted, the omen that starts haunt 13, its reveal read, and every
//                   seat's Ready; no key, pointer or wheel is ever used, and the old debug panel never shows
//   keyboard-mouse  I opens the explorer's card, a trade is built with clicks, Tab stays inside the trade sheet on
//                   its way to Offer, and Enter offers it
//   touch           at 360 wide: the seat's chip opens the explorer's card, a card is dropped, the game menu's Slow
//                   is set, and End turn ends the turn
//   cards           keyboard and mouse: Skeletons' card waits for a press, its die is picked and rerolled with the
//                   Lucky Stone, the Skull's offer previews the physical tracks, and the damage split is moved with
//                   the arrows, previewed on the tracks and taken
//
// Each scenario resumes a seeded game saved in the browser, in a fresh context, so they never affect each other. Every
// wait is on the game's own state (window.__betrayalPlay), never a pause. A page error ends the run.
//
// Prereq: a server of the app on a free port, never the owner's dev server on 3001: in a worktree,
// `npx next dev --port <port>`, or a production build served with `next start --port <port>`.
// Usage: npm run slot -- browser -- npx tsx src/projects/betrayal/tools/playtest.ts --port <port> [scenario ...]
//   With no scenario named, it plays them all, one after another. It exits non-zero if any failed.

import { chromium, type BrowserContextOptions, type Locator, type Page } from "playwright";
import { expect } from "@playwright/test";
import { requireSlot } from "../../../../scripts/machine-budget.mjs";
import { BUTTON, clickTarget, openSaved, padTo, readout, resume, seededGame, until, type Pad } from "../../../../e2e/betrayal-game";

// The page's house is WebGL: run it on the GPU, as the e2e specs do, rather than a slow software renderer.
const LAUNCH_ARGS = ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu"];

/** Zoe holds the Music Box and the Lucky Stone, Ox the Rabbit's Foot; all three start in the Entrance Hall. */
const HOLDING = seededGame({ explorers: [{ seat: 0, cards: ["music-box", "lucky-stone"] }, { seat: 1, cards: ["rabbits-foot"] }] });

// ---- A stand-in controller ----

/** One standard controller the page reads in place of a real one, its buttons set through `window.testPad`. */
async function withPad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pad = {
      index: 0,
      id: "Test pad (STANDARD GAMEPAD)",
      mapping: "standard",
      connected: true,
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    Object.assign(window, { testPad: pad });
    Object.defineProperty(navigator, "getGamepads", { value: () => [pad, null, null, null] });
  });
}

/** Waits for `count` animation frames: the gamepad library reads the pads once a frame. */
const frames = (page: Page, count = 2): Promise<void> =>
  page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let left = n;
        const step = () => {
          left--;
          if (left <= 0) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count,
  );

/** Sets a pad button down or up, then waits for the pad to be read twice, so the page has seen it. */
async function setButton(page: Page, button: number, pressed: boolean): Promise<void> {
  await page.evaluate(
    ([index, down]) => {
      const pad = (window as unknown as { testPad: { buttons: { pressed: boolean; value: number }[] } }).testPad;
      pad.buttons[index] = { ...pad.buttons[index], pressed: down, value: down ? 1 : 0 };
    },
    [button, pressed] as const,
  );
  await frames(page);
}

/** Presses and lets go of a pad button. */
async function tapButton(page: Page, button: number): Promise<void> {
  await setButton(page, button, true);
  await setButton(page, button, false);
}

/** Waits until the game's state passes `check`, settled or not: for a state seen while beats play. */
async function whilePlaying(page: Page, check: string): Promise<void> {
  await page.waitForFunction((body) => (new Function("play", `return ${body}`) as (play: unknown) => boolean)(window.__betrayalPlay?.play()), check, { timeout: 60_000 });
}

/** Holds a pad button until the game's state passes `check` (seen while beats play too), then lets go: End turn is X held. */
async function holdButton(page: Page, button: number, check: string): Promise<void> {
  await setButton(page, button, true);
  await whilePlaying(page, check);
  await setButton(page, button, false);
}

const onePad = (page: Page): Pad => (button) => tapButton(page, button);

/** Moves the focus to a button with the d-pad, and presses A on it. */
async function choose(page: Page, name: string | RegExp, within = page.locator("body")): Promise<void> {
  await padTo(within.getByRole("button", { name }).first(), onePad(page));
  await tapButton(page, BUTTON.A);
}

/** Brings the reticle to a target with the d-pad's right alone. */
async function stepTo(page: Page, id: string): Promise<void> {
  const reticle = () => page.evaluate(() => window.__betrayalPlay?.reticle() ?? null);
  for (let presses = 0, at = await reticle(); at !== id; presses++, at = await reticle()) {
    if (presses > 12) throw new Error(`The d-pad never brought the reticle to ${id}`);
    await tapButton(page, BUTTON.DpadRight);
    await until(page, `window.__betrayalPlay.reticle() !== ${JSON.stringify(at)}`);
  }
}

// ---- What a scenario watches ----

/** Records every pointer press, key and wheel the page sees, for a scenario played on the pad alone. */
async function otherInput(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const other: string[] = [];
    Object.assign(window, { otherInput: other });
    for (const type of ["pointerdown", "keydown", "wheel"]) window.addEventListener(type, (event) => other.push(event.type), { capture: true });
  });
  return () => page.evaluate(() => (window as unknown as { otherInput: string[] }).otherInput);
}

/** Records whether the old debug panel ever shows on the page. */
async function watchDebugPanel(page: Page): Promise<() => Promise<boolean>> {
  await page.addInitScript(() => {
    const seen = { debug: false };
    Object.assign(window, { debugPanelSeen: seen });
    new MutationObserver(() => {
      if (document.querySelector("[data-debug-panel]")) seen.debug = true;
    }).observe(document, { childList: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { debugPanelSeen: { debug: boolean } }).debugPanelSeen.debug);
}

/** The drawn card over its room, once the beats before it (the walk into the room) have played and it shows. */
async function drawnCard(page: Page, card: string, name: string): Promise<Locator> {
  await whilePlaying(page, `play.card?.card === ${JSON.stringify(card)}`);
  const shown = page.getByRole("dialog", { name: `Card drawn: ${name}` });
  await expect(shown).toBeVisible();
  return shown;
}

// ---- The scenarios ----

interface Scenario {
  context?: BrowserContextOptions;
  play: (page: Page) => Promise<void>;
}

const SCENARIOS: Record<string, Scenario> = {
  pad: {
    async play(page) {
      await withPad(page);
      const others = await otherInput(page);
      const debugShown = await watchDebugPanel(page);
      // On this seed Skeletons deals Zoe damage, and Ox's omen, the Ring, starts haunt 13 at his turn's end.
      const game = seededGame(
        { stack: ["game-room", "junk-room"], decks: { event: ["skeletons"], omen: ["ring"] }, explorers: [{ seat: 0, cards: ["skull"] }, { seat: 1, cards: ["music-box"] }] },
        "pad-305",
      );
      await openSaved(page, { ...game, game: { ...game.game, chosenHaunt: 13 } });
      await choose(page, "Resume");
      await until(page, "play.holder === 0 && play.pending?.kind === 'turn'");

      // Zoe explores north, steps the Game Room's ghost a way round, and places it.
      await stepTo(page, "explore:ground:2:-1");
      await tapButton(page, BUTTON.A);
      await until(page, "play.ghost?.tile === 'game-room'");
      await tapButton(page, BUTTON.DpadRight);
      await until(page, "play.ghost?.rotation === 1");
      await tapButton(page, BUTTON.A);
      // Skeletons: A goes on from the card, and the damage is chosen and split in the box.
      await drawnCard(page, "skeletons", "Skeletons");
      await tapButton(page, BUTTON.A);
      await until(page, "play.pending?.kind === 'damage-kind'");
      await choose(page, /./, page.getByLabel("Damage"));
      await until(page, "play.pending?.kind === 'split-damage'");
      // The split's control has the focus: the d-pad's right moves it a point, and A takes it.
      const split = page.getByLabel("Damage").getByRole("slider", { name: "Split the damage" });
      await expect(split).toBeFocused();
      const even = await split.getAttribute("aria-valuetext");
      await tapButton(page, BUTTON.DpadRight);
      await expect(split).not.toHaveAttribute("aria-valuetext", even ?? "");
      await tapButton(page, BUTTON.A);
      await until(page, "play.pending?.kind === 'turn' && play.holder === 0");
      await holdButton(page, BUTTON.X, "play.holder === 1 && play.turnSeat === 1");

      // Ox trades: Y, Trade with Father Rhinehardt, the Music Box marked to give, and Offer.
      await until(page, "play.holder === 1 && play.pending?.kind === 'turn'");
      await tapButton(page, BUTTON.Y);
      await choose(page, "Trade with Father Rhinehardt", page.getByRole("dialog", { name: "Ox Bellows's character card" }));
      const trade = page.getByRole("dialog", { name: "Trade with Father Rhinehardt" });
      await choose(page, "Music Box", trade);
      await expect(trade.getByLabel("The offer")).toHaveText("Give Father Rhinehardt your Music Box");
      await choose(page, "Offer", trade);
      // Father Rhinehardt is asked, by name, and accepts in the box.
      await until(page, "play.holder === 2 && play.pending?.kind === 'trade-offer'");
      await expect(page.getByLabel("What you can do now")).toContainText("accept Ox Bellows's trade?");
      await choose(page, "Accept the trade");
      await until(page, "play.holder === 1 && play.pending?.kind === 'turn'");

      // Ox explores south into the Junk Room, draws the Ring, and ends his turn: the haunt roll starts the haunt.
      await stepTo(page, "explore:ground:2:1");
      await tapButton(page, BUTTON.A);
      await drawnCard(page, "ring", "Ring");
      await tapButton(page, BUTTON.A);
      await until(page, "play.pending?.kind === 'turn' && play.canEnd");
      await holdButton(page, BUTTON.X, "play.pending?.type === 'ready'");

      // The reveal: a half is read and scrolled on the pad, and every seat says Ready with A.
      await until(page, "play.pending?.type === 'ready'");
      const reveal = page.getByLabel("The haunt begins");
      const half = reveal.getByRole("button").first();
      const title = (await half.textContent()) ?? "";
      await padTo(half, onePad(page));
      await tapButton(page, BUTTON.A);
      const reader = page.getByRole("dialog", { name: title });
      await expect(reader).toBeVisible();
      await tapButton(page, BUTTON.DpadDown);
      await tapButton(page, BUTTON.B);
      await expect(reader).toBeHidden();
      for (let seats = 0; (await readout(page)).pending?.type === "ready"; seats++) {
        if (seats > 3) throw new Error("Ready never went round every seat");
        const holder = (await readout(page)).holder;
        await choose(page, "Ready", reveal);
        await until(page, `play.pending?.type !== 'ready' || play.holder !== ${holder}`);
      }
      expect((await readout(page)).status).toBe("haunt");
      expect(await others()).toEqual([]);
      expect(await debugShown()).toBe(false);
    },
  },

  "keyboard-mouse": {
    async play(page) {
      await resume(page, HOLDING);
      await until(page, "play.holder === 0 && play.pending?.kind === 'turn'");
      await page.keyboard.press("KeyI");
      const sheet = page.getByRole("dialog", { name: "Zoe Ingstrom's character card" });
      await expect(sheet).toBeVisible();
      await sheet.getByRole("button", { name: "Trade with Ox Bellows" }).click();
      const trade = page.getByRole("dialog", { name: "Trade with Ox Bellows" });
      await trade.getByRole("button", { name: "Music Box" }).click();
      await trade.getByRole("button", { name: "Rabbit's Foot" }).click();
      // Tab goes round the trade sheet's own buttons, to Offer, and Enter offers it.
      const offer = trade.getByRole("button", { name: "Offer" });
      for (let tabs = 0; !(await offer.evaluate((button) => button === document.activeElement)); tabs++) {
        if (tabs > 10) throw new Error("Tab never reached Offer");
        await page.keyboard.press("Tab");
        expect(await trade.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
      }
      await page.keyboard.press("Enter");
      await until(page, "play.holder === 1 && play.pending?.kind === 'trade-offer'");
      await page.getByRole("button", { name: "Accept the trade" }).click();
      await until(page, "play.holder === 0 && play.pending?.kind === 'turn'");
      await expect(page.locator("[data-mark='ox-bellows']")).toHaveAttribute("aria-label", "Ox Bellows: character card, 1 card held");
    },
  },

  touch: {
    context: { viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true },
    async play(page) {
      await resume(page, HOLDING);
      await until(page, "play.holder === 0 && play.pending?.kind === 'turn'");
      await page.locator("header").getByRole("button", { name: /: character card, \d+ actions$/ }).tap();
      const sheet = page.getByRole("dialog", { name: "Zoe Ingstrom's character card" });
      await sheet.getByRole("listitem").filter({ hasText: "Lucky Stone" }).getByRole("button", { name: "Drop" }).tap();
      await until(page, "!play.panel.includes('Drop the Lucky Stone')");

      await page.getByRole("button", { name: "Menu", exact: true }).tap();
      const menu = page.getByRole("dialog", { name: "Game menu" });
      await menu.getByRole("button", { name: "Slow" }).tap();
      await expect(menu.getByRole("button", { name: "Slow" })).toHaveAttribute("aria-pressed", "true");
      await menu.getByRole("button", { name: "Close" }).tap();
      await expect(menu).toBeHidden();
      await page.getByRole("button", { name: "End turn" }).tap();
      await until(page, "play.holder === 1");
    },
  },

  cards: {
    async play(page) {
      const debugShown = await watchDebugPanel(page);
      await resume(page, seededGame({ stack: ["game-room"], decks: { event: ["skeletons"] }, explorers: [{ seat: 0, cards: ["lucky-stone", "skull"] }] }));
      await until(page, "play.holder === 0 && play.pending?.kind === 'turn'");

      await clickTarget(page, "explore:ground:2:-1");
      await until(page, "play.ghost?.tile === 'game-room'");
      await page.keyboard.press("Enter");

      // The draw: the card over the room, its text waiting for a press (its mark shows it), and no choice offered until it is read.
      const beat = await drawnCard(page, "skeletons", "Skeletons");
      await expect(beat).toContainText("Take 1 die of mental damage.");
      expect(await readout(page)).toMatchObject({ playing: true, panel: [], pending: { kind: "roll-after" }, card: { card: "skeletons", asks: false } });
      await expect(beat.locator("[data-continue]")).toBeVisible();
      await beat.click();

      // The roll: its die, 0, and Lucky Stone offered to reroll the dice picked from it.
      await until(page, "play.pending?.kind === 'roll-after'");
      const roll = page.getByLabel("The roll");
      await expect(roll.getByLabel("total 0")).toBeVisible();
      const stone = roll.getByRole("button", { name: /Lucky Stone/ });
      await expect(stone).toBeDisabled();
      await roll.getByRole("button", { name: "A die showing 0" }).click();
      await expect(stone).toHaveText(/Use Lucky Stone: reroll the picked die/);
      await stone.click();

      // The damage: the Skull's offer previews the physical tracks, taking it as it is the mental ones.
      await until(page, "play.pending?.kind === 'damage-kind'");
      const damage = page.getByLabel("Damage");
      await damage.getByRole("button", { name: "Use Skull: take 2 physical damage instead" }).hover();
      await expect(damage.getByLabel("Might track")).toBeVisible();
      await damage.getByRole("button", { name: "Take 2 mental damage" }).hover();
      await expect(damage.getByLabel("Sanity track")).toBeVisible();
      await damage.getByRole("button", { name: "Take 2 mental damage" }).click();

      // The split: one control between the two tracks, starting even and focused; the arrows move it a point at a
      // time, the tracks show where each clip would land, and nothing is taken until the split is.
      await until(page, "play.pending?.kind === 'split-damage'");
      const split = damage.getByRole("slider", { name: "Split the damage" });
      await expect(split).toBeFocused();
      await expect(split).toHaveAttribute("aria-valuetext", "Take 1 Sanity and 1 Knowledge");
      await expect(damage.getByLabel("Sanity track").locator("[data-after]")).toHaveCount(1);
      await expect(damage.getByLabel("Knowledge track").locator("[data-after]")).toHaveCount(1);
      await page.keyboard.press("ArrowRight");
      await expect(split).toHaveAttribute("aria-valuetext", "Take 2 Sanity and 0 Knowledge");
      await expect(damage.getByLabel("Knowledge track").locator("[data-after]")).toHaveCount(0);
      await page.keyboard.press("ArrowLeft");
      expect((await readout(page)).pending?.kind).toBe("split-damage");
      await damage.getByRole("button", { name: "Take 1 Sanity and 1 Knowledge" }).click();

      // The loss floats up over Zoe as it lands.
      await expect(page.locator("[data-float='zoe-ingstrom']")).toHaveCount(2);
      await until(page, "play.pending?.kind === 'turn'");
      expect(await debugShown()).toBe(false);
    },
  },
};

// ---- The run ----

const argv = process.argv.slice(2);
const portAt = argv.indexOf("--port");
const port = portAt === -1 ? undefined : argv[portAt + 1];
if (port === undefined) throw new Error("playtest: pass --port <port> of a server of the app (never the owner's dev server on 3001)");
const named = argv.filter((arg, i) => !arg.startsWith("--") && i !== portAt + 1);
const unknown = named.filter((name) => !(name in SCENARIOS));
if (unknown.length > 0) throw new Error(`playtest: no scenario ${unknown.join(", ")}; there are ${Object.keys(SCENARIOS).join(", ")}`);
const chosen = named.length > 0 ? named : Object.keys(SCENARIOS);

// One page at a time, on the Radeon.
requireSlot("Betrayal's playtest", { radeon: 1 });
// The page sizes its bake's worker pool to the cores it is told it has: tell it the slot's.
const cores = (JSON.parse(process.env.MACHINE_CLAIM ?? "{}") as { cores?: number }).cores ?? 2;

const browser = await chromium.launch({ headless: true, args: LAUNCH_ARGS });
const failed: string[] = [];
for (const name of chosen) {
  const context = await browser.newContext({ baseURL: `http://localhost:${port}`, viewport: { width: 1280, height: 720 }, ...SCENARIOS[name].context });
  // tsx compiles this file keeping function names, through a `__name` helper the functions sent to the page call there,
  // where it doesn't exist; Playwright's own test runner compiles without it.
  await context.addInitScript("globalThis.__name = (target) => target;");
  await context.addInitScript((share) => {
    Object.defineProperty(Navigator.prototype, "hardwareConcurrency", { get: () => share });
  }, cores);
  const page = await context.newPage();
  const started = performance.now();
  try {
    await SCENARIOS[name].play(page);
    console.log(`played  ${name} (${((performance.now() - started) / 1000).toFixed(1)} s)`);
  } catch (error) {
    failed.push(name);
    console.log(`FAILED  ${name}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await context.close();
  }
}
await browser.close();
if (failed.length > 0) {
  console.log(`\n${failed.length} of ${chosen.length} failed: ${failed.join(", ")}`);
  process.exitCode = 1;
}
