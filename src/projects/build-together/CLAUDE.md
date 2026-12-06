# Build Together

An online co-op building game with toy bricks. Players share named worlds and build in them together in real time, or alone whenever they like: every brick goes into the world for good, and the next player to visit finds it. It is creative and fun, with no goals and no failing: the world is the point.

## Goals

- **For anyone who wants to build with friends**, casually or seriously. Building is the whole game.
- **Two ways to build, one world.** Play mode is the casual builder: first person, on foot, placing one brick at a time where you look, as in Minecraft. Design mode is the power builder: a camera orbiting the build as an editor's does, building anywhere you click, with more tools. Players in either mode see each other. Play mode also has an immersive view, a simple third-person camera behind the player's own figure, for walking round the world and taking it in, with nothing to build and nothing on the screen.
- **Seeing each other is communication.** Every player is visible to the others in both modes, and so is where they are looking and the brick they are about to place, so intent reads without words.
- **Devices.** Play mode on keyboard and mouse, controller, and phone touch. Design mode on keyboard and mouse, and controller; it expects a desktop, so it has no touch controls. The floor is the repo's: phones up to four years old, 360×640 portrait.
- **The look comes from asset packs, not code.** The bricks are Kenney's Brick Kit and the players are Kenney's Blocky Characters, both CC0 (`public/build-together/`, credited in `credits.ts`). No new art or animation goes in without the owner seeing and approving it first; where something visual is missing, the plainest stand-in is used and listed as an open question in the folder it belongs to.
- **Unlimited worlds.** A world has no edge, so only the area round each player is loaded and drawn.
- **Real time, multiplayer, long-lived.** Worlds persist indefinitely and grow.

## Decided, across the game

- **Worlds are open and public, and built in good faith.** Anyone can create a world by naming it, or join one from the list. Anyone can remove any brick (no ownership, no confirmation) and anyone can delete any world. History and undo are an idea for later (`ideas/history-and-undo.md`).
- **Online only.** Building needs a connection; there is no offline building, so nothing is ever merged.
- **Every change is live and permanent.** A brick placed, removed or restyled, a piece moved, or a stroke of paint, is saved to the world at once, whether others are there or not, and players in the world see it within moments.
- **The last change wins.** When two changes collide, the one the server takes last wins: a placed brick, or a moved piece, removes whatever it overlaps. Players build in good faith, so collisions are accidents and rare.
- **Every brick is connected to the ground, by its studs, as the toy's are.** No brick floats, in the air or holding on only to others that float. Placing goes only where a brick would be connected, and a removal that would cut any brick off is refused, the bricks it would cut off flashing red. The rule, its search and its edge cases are in `building/CLAUDE.md`; every way of placing and removing, in either mode, keeps it.
- **Never "LEGO".** The game, its text and its code never use the name or branding; the bricks are Kenney's own designs.
- **World units.** The kit's models are drawn ten times their size, so a stud is 0.8 across, a plate 0.32 tall and a brick 0.96, about a block of a block game: the camera's near plane, collision tolerances and walking speeds all behave at metre-like sizes. Every system measures in these.
- **Plain three.js, no React Three Fiber.** The frame loop owns the scene and React only the overlay (`scene/game-view.ts` against `components/`).
- **Changes go through the server; presence only through the relay.** Bricks, paint and worlds are saved by the server, which orders them. Players' positions, gaze, ghost bricks and the pieces they carry travel on the relay, often, and are never saved.
- **Tests never touch Supabase or the production relay.** E2E runs use the local relay, the route's in-memory world store (`BUILD_TOGETHER_STORE=memory`) and the relay's stand-in for the room list (`?room-list=local:<name>` beside `?relay=local:<port>`, kept as the page moves between the lobby and a world).

## Where it's written down

This file holds what applies everywhere. Each system's detail is in the `CLAUDE.md` beside its code, read when working there:

| Folder | What it holds |
|---|---|
| `building/` | The bricks and the grid, how bricks hold on by their studs, where the held brick goes, lifting and moving a piece, the palette and materials, the ground's paint and the brush |
| `body/` | The body on foot and its collisions, which way a player looks, the third-person and Design cameras, a step eased, switching modes and arriving |
| `world/` | How a change travels, the world as a client holds it, chunks and loading round the player, presence and others played back, the live world list, deleting a world |
| `kept/` | What this browser keeps: the hand, the graphics settings, the debug switches, where the player was in each world |
| `input/` | The controls on every input, pointer lock, touch |
| `scene/` | Drawing: bricks, glass, the light and the time of day, shadows, the ground, the sky, figures, the debug overlays, the page's probe |
| `components/` | The lobby, the screen in play, the hotbar and the picker, the menus |
| `light/` | The light engine: sky and lamp light baked into a grid in a worker, fed from the world shown; glowing bricks light what is round them from it |

**The route's own code stays at the root**, since the app's route (`src/app/api/build-together/route.ts`) imports it there: `server.ts` over a world store, `supabase-store.ts` and `memory-store.ts`, and `protocol.ts`, the wire both sides share. They follow `world/CLAUDE.md`, which holds how a change travels from end to end. The tables and functions are `supabase/build-together.sql`.

Plans not yet built are in `ideas/`. Measurements and long reasoning behind the shadows and the ground are in `docs/`.

## Seeing it

`tools/look.mjs` takes stills of the page from headless Chromium (`npm run slot -- browser -- node src/projects/build-together/tools/look.mjs --out <file> [--query <q>]`), or with `--scenario <file.mjs>` runs a script that opens players' pages (each in a browser of its own, as pointer lock is one per browser; a page can be a phone or have a controller), drives them and takes stills, so a session sees what it built in both modes. Point it (`--port`, `--relay`) at a dev server started with `BUILD_TOGETHER_STORE=memory`, its own `NEXT_DIST_DIR` and `E2E_TSCONFIG`, so it never touches the owner's, and a local relay started with `ROOM_LIST=local`, so nothing reaches Supabase or the real relay. The page's probe, `window.__buildTogether`, is described in `scene/CLAUDE.md`.
