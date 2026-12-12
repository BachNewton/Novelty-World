# Åland Drive: on foot

The one system a player walks any place by, in first person in the live world: a dealership's room (`dealership/CLAUDE.md`) and a home (`homes/CLAUDE.md`). Paths are relative to the project's folder, `src/projects/aland-drive/`; the project's own `CLAUDE.md` there is the overview.

**A kind of place says only what is its own**: how it's gone into, what a car there does, how it's left. Walking, looking, sitting, revving, the light and the camera are this folder's, and no kind of place has a copy of any of them.

## The parts

- **`place.ts`** is a place as data: the edge the body keeps inside (`within`), floors, solids and rooms. A floor is level, a slope (stairs, a ramp) or the land as it lies, which is never the sea. A solid stands between a bottom and a top, every height unless it says, so what's overhead is walked under. A room has its spaces, windows, openings and light.
- **`plan.ts`** is the geometry on the plan: outlines, boxes and posts, each way out found exactly, with no search.
- **`walk.ts`** moves the body, a circle 0.3 m round and the height of the floor under its middle. A move is taken in strides of 0.1 m, and each lands only where the body can be: inside the place, on a floor within a step (0.3 m) of the last, clear of what stands between its shins and its head, sliding along what it meets. So it can always go back the way it came, and can't be stuck or fall off anything. The one exception is something moved against it, a turntable's car, which pushes it out. `reachable` floods a place by the same rules, for the tests, the tools and the garage's way out of a car.
- **`foot.ts`** is the player on foot: the eye 1.62 m up, following the floor smoothly up a stair, WASD or the left stick, jogging, looking, the car at hand on the storey stood on, revving it, sitting in it, and the world's camera put at the eye.
- **`walk-in.ts`** is what the game holds: the dealerships' and the homes' walk-ins behind one `holds` and one `inside`. While the player is on foot the drive is held and every simulated car is away (`dealership/CLAUDE.md`, "The cars are away"), on a home's terrace, balcony and yard as in a room, and at a home from driving into the garage (`homes/CLAUDE.md`).

## The light

`room-light.ts` is one light for every place, in one shader built before the drive (`room-materials.ts`): a place's rooms are numbers written into one uniform array, and **a pixel sums only the lamps and windows of the room it is in**, found from its place a little in front of its face. Its cost is the thing to keep down, since a room covers the screen:

- **Panes are patches of sky.** Panes with only a mullion between are one patch (`panes.ts`), dimmed by what the mullions cover, and only within 0.4 m of the glass are they summed one by one, where a mullion's side can tell. A patch's form factor is exact but for each edge's angle, a fitted curve in place of an arccosine.
- **The sun is looked for** only on a face turned to a sun that's up, pane by pane until one answers.
- **The lamps are one loop**, with a highlight only on a glossy face.
- **A car takes the lamps and the sky at its vertices**, a hand apart, and only the sun's patch at each pixel.
- **A room's depth is drawn first** (`room-depth`, `render/draw-order.ts`) and its colour after the cars, so no floor is lit under a car and no wall behind another.

A new room or window costs only where it is, and a limit (`MOST_*` in `place.ts`) is the array's size, not a budget: widen it there.

`glass.ts` is every pane: from inside, the live view with a touch of tint and the room mirrored at a glancing angle. A home's is also seen from outside, where it mirrors the world and closes with distance to exactly the glass its far version has, so a home's rooms can be left out behind it.

## What keeps out

A dealership's room is cut out of the world, one box (`fitRoomVolume`, `art/car-volume.ts`), since its building's own exterior stands in it. A home is one building and cuts nothing: its plot is clear at the source (`render/plot-clearing.ts`), no rain falls under its roofs (`sheltered`, `render/precipitation.ts`), and its terrace, balcony and yard are the world.
