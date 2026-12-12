# Player homes: handoff

Where the player-home work stands on the branch `aland-drive/player-homes`, and what comes next. How a home works is in `homes/CLAUDE.md`, and the walk and light it shares with the dealerships in `walk-in/CLAUDE.md`. Delete this file when it has served its purpose.

## What's on the branch

The branch is cut from `main`. It is not pushed or merged: the owner sees it as work in progress, not ready for `main`. It holds three pieces of work:

- **The dealerships' live windows.** The real world drawn through every window, in place of the old still images, which only looked right from one spot. Reviewed by the owner on recordings, who called it working.
- **The first home, the modern waterfront house** (`art/player-homes/waterfront.ts`). It stands on a provisional plot, `lemland-skerry` in Lemland. It has four bays, a living room and kitchen behind one glass wall, a sauna, a terrace, and a sea-view room and balcony upstairs. `?home=lemland-skerry` starts the drive on the road at its drive.
- **The plots proposal** (`ideas/home-plots.md`): three plots for each design and a runner-up, none chosen.

To walk it: check the branch out in a worktree, start a dev server there on a spare port, and open `/games/3d-games/aland-drive?home=lemland-skerry&date=2026-06-21&hour=14`. Add `&drive-world=<name>` to keep out of the shared online world. Homes have no map icon. The home is by Gillskär, at the south end of Lemland.

## Decided by the owner

- **Twelve homes**: four designs on three plots each. A red cottage with a sauna on the shore (1 bay), a farmhouse with a barn garage (2), a Mariehamn wooden villa (2), and the modern waterfront house (4).
- **Each home is one building**: a living area joined to a garage. The player drives straight in and out, with no menu or loading screen.
- **Through every window is the real world**, for dealerships and homes alike. The view is what a home is for: a terrace to the sea, a city balcony in reach of the church bells, a forest view at a quiet farm.
- **The old `art/homes` kit is rejected as art.** It stays only as the brief for the cottage, farmhouse and villa, and goes once all four designs are in.
- **Inside a dealership or a home**, the player's car, other players' cars and the AI racers disappear. Traffic, walkers, cyclists and the other everyday life outside stay. The player also disappears for everyone else.
- **Order of work:** the first home is the standard the other three copy. They are built only after the owner has judged it, one subagent each.

## Where it stands

**The first home was reviewed at `503d7de6`**, and the review page is https://claude.ai/artifact/KkZ4Gz7oY5WmXdR26AbZnk (a film of coming home and going out, and stills by day, dusk and night). At that commit these passed: typecheck, lint, the unit and slow tests, and the e2e tests it reached. `tools/home-check.ts` found nothing broken on the provisional plot or on any of the four modern-house plots. The tyres sit on the floor in a bay, across the threshold and on the forecourt, and no car clips in the garage with one player.

**Three bugs were found and are fixed on the branch.** None of the fixes has been checked in a browser since.

| Bug | Fix | What has been checked |
|---|---|---|
| The game froze 0.3 s on first coming within 150 m of a home, and 0.08 s on each return: the garage's cars compiled their shaders mid-drive | `550d08d0`: every car shares one shader, and the garage's first cars are built before the drive | The building agent's counts: no pipeline or shader module compiled after the drive starts, through arriving, every car in and out and sitting in each; the longest frame 17 ms against 326 ms before; every car in every paint and every cockpit identical to the pixel |
| Two players' cars drew inside one another in a shared garage, since each player has their own cars standing there | `e614248e`: a player is home, and away for everyone, from the moment any of their car is in the garage until all of it is half a metre out | A two-player simulation test (`homes/shared-garage.test.ts`), which fails without the fix. In the browser, one partial run: no fused frames, and two failed checks the agent blamed on its own probe, which was corrected but never rerun |
| From the driver's seat, away from any home, the dashboard was washed pale blue by day and purple by night | `1f495299` | Pixel-identical to before the home work in four shots |

On the final tree, typecheck, lint and the unit tests pass. The slow tests, the e2e, `home-check`, the played walk-through and the film haven't been rerun since `503d7de6`.

The scripts the review and the agent used to check these fixes in the browser (the freeze probe, the two-player garage probe, the compile counter and the look comparison) lived in a temporary folder that has since been cleaned. Rewritten, they belong beside the project as tools.

## Waiting on the owner

1. **Is the waterfront house the standard for the other three?** The recommendation is yes, with polish first:
   - **Denser rooms:** the living floor, the hall, the sauna and the upstairs room have large bare areas.
   - **A weaker reflection in the glass at night:** it washes out the sea.

   Also for the owner to judge: the road side is plain, mostly garage doors; the front and terrace doors always stand open; and a parked car's headlights seem to shine through the house onto the rock behind it, which is inferred from stills and not traced in code.
2. **The plots.** The recommendation is the twelve in `ideas/home-plots.md`, which reach every municipality of the main island. The picker page is https://claude.ai/artifact/TL1Q9LxWADFmyzRrcZbQFj. The plots to look at before agreeing are V3 at Kastelholm (beside the castle), V2 in the east harbour (public park), F2 at Finström (the plainest view), and M1 at Eckerö (the best view, but the longest drive). Once chosen, the modern house moves from the provisional plot to its three plots.
3. **A map icon for homes.** Offered, not answered.
4. **Owning a home, buying one, fast travel to it, and several players each with homes of their own** aren't built and aren't decided. As built, any player can use any home.

Choices the building agent made that the owner hasn't seen:

- A car thrown at a guarded deck or balcony meets an invisible wall above it, which only a flying car reaches.
- A garage starts with one car fewer than its bays, from the car list, decided by the car the player started in. So changing car from the menu can leave a duplicate of the player's car standing.
- Each player sees their own garage cars, and they last as long as the page.
- Parked within half a metre outside the door after being in, the player still counts as home.
- While home, other players are also off that player's maps.
- A car coming back out can be invisible briefly while it overlaps another.
- The upstairs sea-view room has a bed and there's no separate bedroom. Garage doors open by themselves, while the front and terrace doors stand open.
- Granite outcrops now keep out of building clearings across the island.

## Next, in order

1. **Check the three fixes in the browser:** two players sharing a garage in both roles, with the network on time and late; the freeze probe; the compile and shader counts; looks against before; frame cost at the home; the played walk-through and the film; `home-check`; then the slow tests and the e2e the branch reaches.
2. **The owner's verdict on the waterfront house**, then the polish it asks for.
3. **The cottage, farmhouse and villa**, one subagent each, written to `homes/CLAUDE.md`'s "Writing a design".
4. **The chosen plots**: a line each in `homes/sites.ts`, checked with `tools/home-check.ts --try=` before it's committed.

## Known problems

- **Shaders compiled mid-drive that predate the homes:** people and cyclists on first sight of a town (7 pipelines, the agent's count), and a dealership's window panes from both sides under its cover.
- **Main-thread work that isn't compiling:** taking or swapping a car builds its cockpit (about 115 ms measured in Node, not in the browser), and another player's car builds its art the first time it appears (about 70 ms). Either may hitch.
- The start-up time the prebuilt garage cars add hasn't been measured.
- Blue puffs from the tyres, seen by the agent, cause unknown.
- Cars cast no shadow anywhere in the game, so a parked car looks afloat. Cars also sink into the dealership forecourts.
- Leaving a used-car lot, the chase camera can start inside a display car.
- A live race with a player away in a dealership or home hasn't been tried.
- The yacht dealership's starboard quay reads as sand.
- `tools/unset-reads.mjs` watches node variables but not varyings, which is how the dashboard bug got past it. The agent's own scan flagged four other modules, which looked harmless.
- The Next.js dev server stopped once on a security advisory that suggested an upgrade. Nothing was upgraded.

## Not tested

A controller, the sound by ear, rain, snow and fog, the live relay with real players, the full LOD check of the house, and the house at night from the road.
