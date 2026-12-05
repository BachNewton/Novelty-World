// A scenario for `look.mjs` that measures Build Together in a big world (`generate-world.ts`): at the spawn, down a
// street, in Design high over the middle and at the edge of the build, what the frame draws (the probe's draws and
// triangles, the shadow passes' share), the bricks held, the heap, and each load's chunks, bricks and bytes, with a
// still at each. A small world is measured first, as the baseline. The world ids come from the environment:
//
//   WORLD=<id> BASELINE=<id> SHOTS=<folder> [TAG=stress50k] npm run slot -- browser -- //     node src/projects/build-together/tools/look.mjs --scenario src/projects/build-together/tools/measure-scale.mjs --port <P>
//
// against a dev server of its own on the Supabase store, since the world is in the database. It writes `<TAG>.json`
// and `<TAG>-<spot>.png` into SHOTS.

/* eslint-disable security/detect-non-literal-fs-filename -- a tool writing its results into the folder named in its environment */
import { writeFileSync } from "node:fs";

const STUD = 0.8;
const PLATE = 0.32;
const world = process.env.WORLD;
const baseline = process.env.BASELINE;
const shots = process.env.SHOTS;
const tag = process.env.TAG ?? "stress50k";

export default async function measureScale({ open, shot, frames }) {
  const results = { spots: [] };

  async function watch(page) {
    const loads = [];
    let inflight = 0;
    page.on("request", (r) => {
      if (r.url().includes("/api/build-together") && r.method() === "POST" && (r.postData() ?? "").includes('"op":"load"')) inflight++;
    });
    page.on("requestfinished", async (r) => {
      if (!(r.url().includes("/api/build-together") && (r.postData() ?? "").includes('"op":"load"'))) return;
      const body = await (await r.response()).body();
      const asked = JSON.parse(r.postData()).chunks.length;
      const reply = JSON.parse(body.toString());
      const t = r.timing();
      loads.push({ chunks: asked, bricks: reply.bricks.length, bytes: body.length, serverMs: Math.round(t.responseStart - t.requestStart) });
      inflight--;
    });
    page.on("requestfailed", (r) => {
      if (r.url().includes("/api/build-together") && (r.postData() ?? "").includes('"op":"load"')) inflight--;
    });
    /** Waits, frame by frame, until no load is in flight and the bricks drawn have held still. */
    async function settle() {
      let last = -1;
      for (;;) {
        await frames(page, 5);
        const now = await page.evaluate(() => window.__buildTogether.bricks());
        if (inflight === 0 && now === last) return;
        last = now;
      }
    }
    return { loads, settle };
  }

  async function measure(page, name, loads) {
    const samples = [];
    for (let i = 0; i < 3; i++) {
      await frames(page, 2);
      samples.push(await page.evaluate(() => window.__buildTogether.drawn()));
    }
    const probe = await page.evaluate(() => ({
      bricks: window.__buildTogether.bricks(),
      mode: window.__buildTogether.mode(),
      position: window.__buildTogether.position(),
      camera: window.__buildTogether.camera(),
      heap: performance.memory?.usedJSHeapSize ?? null,
      backend: window.__buildTogether.backend(),
    }));
    const file = `${shots}/${tag}-${name}.png`;
    await shot(page, file);
    const spot = { name, ...probe, drawn: samples, loads: loads.splice(0), file };
    results.spots.push(spot);
    console.log(JSON.stringify(spot));
  }

  const pose = (page, grid, look) =>
    page.evaluate(([at, l]) => window.__buildTogether.pose(at, l), [{ x: grid.x * STUD, y: grid.y * PLATE, z: grid.z * STUD }, look]);

  // A small world first, for what the page costs with next to nothing in it.
  {
    const page = await open(`world=${baseline}`);
    const { loads, settle } = await watch(page);
    await page.reload();
    await page.waitForFunction(() => (window.__buildTogether?.frames() ?? 0) > 2 && window.__buildTogether.ready(), null, { timeout: 180_000 });
    await pose(page, { x: 0.5, y: 0, z: 0.5 }, { yaw: 0, pitch: -0.1 });
    await settle();
    await measure(page, "baseline", loads);
    await page.context().browser().close();
  }

  const page = await open(`world=${world}`);
  const { loads, settle } = await watch(page);
  await page.reload();
  await page.waitForFunction(() => (window.__buildTogether?.frames() ?? 0) > 2 && window.__buildTogether.ready(), null, { timeout: 180_000 });
  await pose(page, { x: 0.5, y: 0, z: 0.5 }, { yaw: 0, pitch: -0.1 });
  await settle();
  await measure(page, "spawn", loads);

  // Down the street at x = 40, between the second column of blocks, looking along it toward +z.
  await pose(page, { x: 40.5, y: 0, z: -60 }, { yaw: Math.PI, pitch: 0.1 });
  await settle();
  await measure(page, "street", loads);

  // Design, from high above the middle: a camera 100 units from what it orbits, the furthest it goes.
  await page.keyboard.press("Tab");
  await page.waitForFunction(() => window.__buildTogether.mode() === "design");
  await pose(page, { x: 0, y: 80 / PLATE, z: 60 / STUD }, { yaw: 0, pitch: -Math.atan2(80, 60) });
  await settle();
  await measure(page, "design-high", loads);

  // The edge of the build, on foot, looking back in toward the middle.
  await page.keyboard.press("Tab");
  await page.waitForFunction(() => window.__buildTogether.mode() === "play");
  await pose(page, { x: 330.5, y: 0, z: 0.5 }, { yaw: Math.PI / 2, pitch: 0.05 });
  await settle();
  await measure(page, "edge", loads);

  writeFileSync(`${shots}/${tag}.json`, JSON.stringify(results, null, 2));
}
