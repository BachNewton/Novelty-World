# The ground's cost, and a cheaper ground: handoff

Work in progress on branch `bt-ground` (pushed to origin, no worktree), not on main. Check it out into a worktree to pick it up. The owner is unhappy with how the fog ground looks and has feedback they haven't given yet. **Start by asking for it.** Nothing below is decided except where it says so.

## The goal

The House world runs at a smooth 100 FPS, with no dips, on the Radeon 780M iGPU at 3440×1440 and 100 Hz. The iGPU is the target. The RTX 4070 eGPU may be used to compare, never as the goal.

## What is known

- **The ground is nearly the whole cost.** On main, the owner gets about 75 FPS with the GPU at 100%. With the ground removed from the scene, it is a smooth 100 with the GPU at 50–65% outdoors, and about 94 indoors (the rest is glass).
- **Bisected by the owner's eye:**
  - Commit `d4d5655e`, real studs near the player and fog beyond, was a smooth 100.
  - Commit `451becf6`, the ground reaching the horizon, brought dips to 85.
  - Glass and day/night later each cost more.
- **Today's ground** has three bands, real studs near, ray-traced studs in the middle and an averaged far band (`docs/ground.md`).
  - Its shaders are about 4400 instructions at about 99 VGPRs; a brick's is about 900.
  - It writes its own depth, so ground hidden behind walls is still shaded.
- **Shader cuts don't move the frame.**
  - Two that changed nothing you can see are on main: lamp light only where a lamp reaches, and the stud-cylinder early-out.
  - Two more are on this branch: A1, the sun's ray worked out once per light step, and A2, untinted ground twins.
  - None changed the owner's FPS or the measured frame. Cost scales with how much of the screen is ground, not with per-pixel tricks.
- **A flat ground with shadows costs about 1.6–2× no ground**, across open land. That is the price of lighting the bottom half of the screen, and the floor for any shadowed ground.

## What was tried (all on this branch, behind `?ground=`)

Whole-frame GPU time, as a ratio to today's ground (`traced`) on the Radeon. Today's ground against itself varied 0.88–1.08.

| `?ground=` | What | Open ground | Inside | Owner's verdict |
|---|---|---|---|---|
| `traced` | today's ground (default) | 1.00 | 1.00 | the look they want; too slow |
| `split` | today's ground with a depth pre-pass | 1.12 | 0.88 | — |
| `geometry` | real instanced studs to the horizon | 0.77 | 0.69 | "ok", better but not 100, and **the rectangles where detail switches are visible** while moving |
| `parallax` | parallax occlusion mapping | 0.76 | 0.80 | — |
| `normals` | flat plate with a normal map | 0.57 | 0.64 | fails: flat at grazing angles, a brick's foot cut straight through the studs |
| `fog` | the fog-of-war ground (below) | 0.65 | 0.67 | **unhappy with the look**; feedback pending |
| `none` | no ground | 0.23 | 0.63 | — |

`&groundcount` turns on per-pixel work counters.

## The fog ground (the latest attempt)

These are the owner's ideas from the conversation:
- **Real studs around builds:** within a reach of any placed brick or painted cell, growing as the world grows.
- **A small disc of real studs at the player's feet.**
- **Plain flat plate elsewhere**, hazing into the sky by distance from the nearest build, not from the player. "Unbuilt land reads as quiet and unexplored" is an aesthetic the owner liked in principle, but wanted to see before deciding.

As built:
- **Code:** `scene/ground-fog.ts`, `scene/build-field.ts` (distance to the nearest build, rebuilt on change, eased so nothing pops) and `scene/ground-tiles.ts` (detail levels morph before a tile switches).
- **Presets:** `&fog=close`, `&fog=settled` (default) and `&fog=open`.
- **Cost:** 0.61–0.69× today's, including a large test world of about 60 huts. A big world costs about what a small one does. Against no ground it is 1.1× indoors, 1.8–2.7× across open land and 3.2× from Design's high orbit.
- **Its builder's own flags:**
  - studs give way at about 6 px on screen, not 1;
  - the player's own spot counts as built;
  - the haze shows strongly only from above;
  - plain land can look smudgy toward the sun, because it uses the far band's averaged colour.

## Open decisions

1. **What's wrong with the fog ground's look**: the owner's feedback, still to be heard. Then fix it, or drop the direction.
2. **Is an endless studded ground a hard requirement?** The owner was unsure, and the fog ground was the test of "no". Their reaction to it is the answer.
3. **A1 and A2 on this branch** keep the look exactly but bought nothing measurable. The recommendation is to drop them rather than land them; the owner hasn't ruled.
4. **Not yet tried with `geometry`:**
   - a stripped stud material;
   - boxes sooner in the distance;
   - a hybrid, real studs where walls hide the ground and traced studs in the open.

## Running it

- **The dev server:** check the branch out into a worktree (the `worktree` skill), serve it with `npx next dev <worktree> --port 3003`, and open `http://localhost:3003/3d-games/build-together?ground=fog`. It uses the real worlds, so the House world is there.
- **The comparison pages, measuring tools and readings** are gitignored, so they were saved outside git, in the main checkout's `.claude/ground-work/`:
  - `fog/page/fog-ground.html` is the fog comparison (open in Chrome).
  - `ground-compare/sheet/index.html` is the five-way contact sheet.
  - The tools are in `fog/` and `ground-compare/tools/`; they expect to run from a worktree of this branch.

## Rules that bit during this work

- **One headless page at a time**, through `npm run slot -- browser -- …`. The Radeon also draws the owner's desktop: four pages at once made the machine unusable.
- **Every headless page fakes pointer lock** (look.mjs's fakePointerLock). A real one steals the owner's mouse.
- **Count before timing.** Shader cost:
  - Dump the WGSL and convert it with `naga in.wgsl out.spv`.
  - Run `C:\Users\Kyle\tools\rga\rga.exe -s vk-spv-offline -c gfx1103 --frag out.spv --isa isa.txt -a stats.txt`.
  - Whole-frame claims need GPU-timestamp ratios in alternated pairs, with a control pair.
- **A part-work count is not a frame gain.** Confirm every cut against whole-frame GPU time and the owner's FPS before calling it a fix.
- **E2E hasn't been run for any of this.**

## Also waiting on the owner (not about the ground)

These are items left open from the same stretch of work, still needing the owner's review:

1. **Idea docs for work that has landed on main** haven't been gone through with the owner, as the repo's `CLAUDE.md` asks:
   - `glowing-bricks.md` still says "an idea for later";
   - `restyle.md` still says "not yet built";
   - `lift-and-move.md` still says "not yet built", and has an "Open" section;
   - `lighting.md` covers the day/night cycle and lamp light.

   All four features are built. For each doc, ask which parts are covered: delete it if all are, keep only what's still open if not. Restyle, glow and lift each left decisions open for the owner, and these docs are where they sit.
2. **What's next after the ground:** split screen (`split-screen.md`) and sky light (`lighting.md`) were queued in that order. Confirm the order with the owner.
