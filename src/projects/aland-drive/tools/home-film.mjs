// A video of coming home and going out, played with the keys (`home-play.mjs`): up the drive and in at the garage door,
// out of the car, through the house to the terrace and up to the balcony, back down into a car that faces the door and
// straight out to the road.
// The page runs on the tool's clock, so it plays at real speed with the world going on as it would. ffmpeg, which must
// be on the PATH, encodes it, and a contact sheet of its frames is laid beside it, to look at every one.
//
// Prereq: a page server. Usage:
//   npm run slot -- browser -- node src/projects/aland-drive/tools/home-film.mjs <folder> [--site=<id>] [--size=1280x720] [--folder=<tiles>] [--hour=14] [--date=2026-06-21] [--sheet-every=1]

/* eslint-disable security/detect-non-literal-fs-filename -- a localhost tool writing to the folder it was told */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FRAME_MS } from "./game-page.mjs";
import { playHome, TICKS_A_FRAME } from "./home-play.mjs";

const option = (name, otherwise) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? otherwise;
const OUT = resolve(process.argv[2]);
const [WIDTH, HEIGHT] = option("size", "1280x720").split("x").map(Number);
const FOLDER = option("folder", "src/projects/aland-drive/.data/tiles");
const SITE = option("site", "lemland-skerry");
const HOUR = Number(option("hour", "14"));
const DATE = option("date", "2026-06-21");
const SHEET_EVERY_S = Number(option("sheet-every", "1"));
const FPS = 1000 / (FRAME_MS * TICKS_A_FRAME);

mkdirSync(OUT, { recursive: true });
const shots = mkdtempSync(join(tmpdir(), "aland-home-film-"));
const play = await playHome({ site: SITE, width: WIDTH, height: HEIGHT, folder: FOLDER, query: `&date=${DATE}&car=fjard`, hour: HOUR });
const { page, home, wait, press, face, walkTo, getInto, facesOut, driveHome, driveOut, step, close, reported } = play;
// The frame meter measures the machine, which reads as nonsense on a clock that moves a frame at a time.
await page.evaluate(() => {
  for (const element of document.body.children) if (element instanceof HTMLElement && element.style.right === "0px" && element.querySelector("canvas")) element.style.display = "none";
});
let shot = 0;
play.record(async (target) => {
  await target.screenshot({ path: join(shots, `${String(shot++).padStart(5, "0")}.jpg`), type: "jpeg", quality: 92 });
});

const view = (name) => home.views.find((each) => each.name === name);
const visit = async (name, seconds = 1.6) => {
  const at = view(name);
  if (!at) return;
  await walkTo(at.at);
  await face(at.yaw, at.pitch ?? 0);
  await wait(seconds);
};

await step("playing the film", async () => {
  await wait(1.5);
  const stopped = await driveHome();
  await wait(0.8);
  if (stopped.reading?.kind !== "parked") throw new Error(`no way out offered where the car stopped, at ${stopped.car.at.join(", ")}`);
  await press("KeyF");
  await play.until(() => window.__alandDrive.homes.state().at !== null);
  await wait(1);
  await visit("hall");
  await visit("living");
  await visit("kitchen");
  await visit("sauna");
  await visit("glass");
  await visit("terrace", 2.5);
  const out = view("terrace");
  if (out) {
    await face(out.yaw + 0.9, 0.02);
    await face(out.yaw - 0.9, 0.02);
    await face(out.yaw + Math.PI, 0.1);
    await wait(1.2);
  }
  await visit("upper");
  await visit("bed");
  await visit("balcony", 3);
  const { cars } = await play.look();
  // Into one standing nose to the door, beside the one driven home, to drive straight out.
  const fromOwn = ({ at }) => Math.hypot(at[0] - home.bays[0].at[0], at[2] - home.bays[0].at[2]);
  await getInto(cars.filter(facesOut).sort((a, b) => fromOwn(a) - fromOwn(b))[0] ?? cars[0]);
  await wait(1);
  const driving = await play.look();
  await driveOut({ at: driving.car.at, yaw: driving.car.yaw });
  await wait(1.5);
}, 3000);

const problems = play.problems();
const complaints = reported();
await close();

const video = join(OUT, `home-${SITE}-${HOUR}.mp4`);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(shots, "%05d.jpg"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", video]);
console.log(`${video}: ${Math.round(shot / FPS)} s, ${shot} frames`);
const sheet = join(OUT, `home-${SITE}-${HOUR}-sheet-%02d.jpg`);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", video, "-vf", `fps=1/${SHEET_EVERY_S},scale=384:-1,tile=5x8`, sheet]);
console.log(`contact sheets: ${sheet}`);
rmSync(shots, { recursive: true });
for (const problem of problems) console.log(`BROKEN ${problem}`);
if (complaints) console.log(`The page reported:\n${complaints}`);
process.exitCode = problems.length === 0 ? 0 : 1;
