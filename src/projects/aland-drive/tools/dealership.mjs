// Walks into each dealership and shoots it at each hour asked: from its door, from the middle of its floor towards its
// windows, close to a window looking out, beside its first car with that car's figures up, and from that car's
// driver's seat. The island through the windows is the live world, drawn from the same eye, so these are what a
// player sees. For judging the rooms, their light and the view by eye. Headless Chromium, on a tile server of its own.
//
// Prereq: a page server. Usage:
//   node src/projects/aland-drive/tools/dealership.mjs <folder> [--size=1720x720] [--folder=<tiles>] [--sites=town-dealer,...] [--hours=13,22] [--date=2026-06-21]
// --date holds that date, as the game's own link does; today's otherwise. ALAND_DRIVE_URL overrides the page's address.

import { openGame } from "./game-page.mjs";
import { besideSpot, looksInside } from "./dealership-looks.mjs";
import { serveTiles } from "./serve-tiles.mjs";

const option = (name, otherwise) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? otherwise;
const OUT = process.argv[2];
const [WIDTH, HEIGHT] = option("size", "1720x720").split("x").map(Number);
const PAGE = process.env.ALAND_DRIVE_URL ?? "http://localhost:3001/games/3d-games/aland-drive";
const FOLDER = option("folder", "src/projects/aland-drive/.data/tiles");
const HOURS = option("hours", "13,22").split(",").map(Number);
const DATE = option("date", "");
const FRAMES_TO_SETTLE = 6;

const tiles = await serveTiles(FOLDER);
const { page, step, reported, close } = await openGame(`${PAGE}?tiles=local:${tiles.port}${DATE ? `&date=${DATE}` : ""}`, { width: WIDTH, height: HEIGHT, ready: () => window.__alandDrive?.mapReady() === true, cleanup: () => tiles.server.close() });

const settle = (frames = FRAMES_TO_SETTLE) =>
  page.evaluate(async (count) => {
    const probe = window.__alandDrive;
    const frame = probe.frames() + count;
    while (probe.frames() < frame) await new Promise(requestAnimationFrame);
  }, frames);
const shoot = async (name) => {
  await settle();
  await page.screenshot({ path: `${OUT}/${name}.png` });
};

const doors = await page.evaluate(() => window.__alandDrive.dealership.doors());
const sites = option("sites", doors.map(({ site }) => site).join(",")).split(",");
for (const site of sites) {
  const door = doors.find((candidate) => candidate.site === site);
  if (!door) throw new Error(`no dealership at ${site}`);
  const inside = await step(`going into ${site}`, async () => {
    await page.evaluate(async ({ x, z, site }) => {
      const probe = window.__alandDrive;
      probe.hold(true);
      probe.loadAround({ x, z });
      await new Promise(requestAnimationFrame);
      while (probe.stream().loading > 0) await new Promise(requestAnimationFrame);
      // The car stands in the door's ring, as a player's would.
      probe.startLine([x + 4, 0, z + 4, x + 8, 0, z + 8], 0);
      probe.loadAround(null);
      probe.dealership.enterAt(site);
      while (probe.dealership.state().phase !== "inside") await new Promise(requestAnimationFrame);
    }, { ...door, site });
    return page.evaluate(() => window.__alandDrive.dealership.state());
  });
  const { room } = inside;
  const stand = (at) => page.evaluate((at) => window.__alandDrive.dealership.standAt(...at), at);
  const looks = looksInside(room);

  for (const hour of HOURS) {
    await page.evaluate((hour) => window.__alandDrive.setDay({ hour, held: true }), hour);
    const name = (shot) => `${site}-${String(hour).padStart(2, "0")}-${shot}`;
    await stand(looks.door);
    await shoot(name("door"));
    const counts = await page.evaluate(() => window.__alandDrive.counts());
    await stand(looks.middle);
    await shoot(name("middle"));
    await stand(looks.window);
    await shoot(name("window"));

    const spot = room.spots[0];
    if (spot) {
      await stand(besideSpot(spot));
      await shoot(name("car"));
      await page.evaluate(() => window.__alandDrive.dealership.sitAt(0));
      await shoot(name("seat"));
      await page.evaluate(() => window.__alandDrive.dealership.sitAt(null));
    }
    console.log(site, hour, JSON.stringify({ cars: inside.cars, draws: counts.drawCalls, triangles: counts.triangles }));
  }
  await page.evaluate(() => window.__alandDrive.dealership.leave());
  await page.evaluate(() => window.__alandDrive.setCamera("chase"));
}
const problems = reported();
if (problems) console.log(`The page reported:\n${problems}`);
await close();
