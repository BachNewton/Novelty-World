# The way builder

A design. Its sockets, their catalogue and the debug view that proves them are built (Adventure's `CLAUDE.md`, "Sockets"); the builder is not. It replaces the editor's face brush: steps, ramps and bridges stop being decorations of a cliff's edge and become what a way is made of where it changes height, as paths are built in RollerCoaster Tycoon 2. Raise and lower stay for shaping the land into levels; getting between the levels is a way the owner draws.

## The problem it solves

Flat ground is easy to make: paint its kind, raise and lower it. Moving between two heights is not: today a climb is a face set on a raised cell (steps, a ramp), chosen by a brush that cycles through faces, with no say in where the climb starts, which way it runs or what it is built of. RCT2 shows the other way: the player draws the route a tile at a time, saying up, level or down, and the game lays the piece that does that and joins it to the last.

## Ways are a 3D path, made of pieces with sockets

The hard part is knowing which pieces join which, in three dimensions, for every kit, including ones not yet added. The builder never knows a piece by its name. Each piece's **sockets** are measured from its geometry, the way its collision stand-in is:

- A way piece fills one or more cells. On each side of each cell it fills, where a player can walk across that side, its socket is the height of its walking surface at that side's middle (and how wide the walkable stretch is). A side nothing can be walked across has no socket.
- Two pieces join across a side when their sockets there are at the same height. That is the whole rule. Width counts by the stretches of the side a body crosses: two sockets meet stretch for stretch, or one is open across its whole side (level ground, a landing) and the other's stretches all lie at its height, so a narrow flight lands on a landing but not on a wider flight, and a narrow footbridge joins a broad street only through a landing or the street's open side. A flight of stairs is a piece with a socket low on one side and high on the opposite one; a landing has all four sockets at one height; a bridge's span has sockets at each end, over a cell whose ground is lower.
- The land has sockets too: flat ground offers one on every side at its height. So a way joins the land wherever their heights meet, and a climb is any chain of way pieces from one height to another.
- **The terrain is the player's, not the builder's.** The terrain and the ways are two systems: the player shapes the land and lays ways, and the builder neither adds land, a block or a support to hold a way up nor asks what is under a piece. Whether a way stands on the land or hangs in the air is the player's to see and shape. A way may change how the land under it is drawn, since the art goes together that way (a dirt track sunk into a plateau's grass, a flight standing in the place of the cliff face it climbs), but never its heights. The builder lays only pieces whose sockets meet.

The catalogue of every piece's sockets is built by a tool from the kits' files, like `town-variants.ts`, and checked: a piece meant to be walked whose sockets come out wrong (a way with none, a flight that can't be got onto, a socket off the drawn surface) is listed for a look. A new pack is measured, not described. A way is laid at the ground's levels, half a storey apart, so a join's height is the level that brings its sockets together.

## Seeing that the sockets are right

The owner sees the socket system work before anything is built on it, in a debug view of its own, built:

- **Every piece's sockets on the bench.** The piece bench (`?view=pieces`) marks each socket on its piece: a disc at the side's middle at the socket's height, its width drawn along the side, and its height as a label. A walkable side with no socket, or a socket floating off the walking surface, shows at a glance.
- **Every join, built** (`?view=joins&piece=…`, or J on the bench, and the summary the owner reviews, `?view=joins&summary`). For a piece chosen on the bench, a row of it joined to each piece its sockets say fits it, on each side, laid as the builder would lay them: a flight met by each landing and each flight that fits its top and its foot, from both kits. Each join is drawn as the pieces really meet, so a step in the walking surface, a gap or an overlap where two pieces join is seen, not computed. A join the sockets allow and the eye rejects is the evidence that the measuring is wrong.
- **Where no piece fits** (`?view=nofit`), the builder says so rather than laying something wrong. A cell whose sockets ask for a piece no kit has (a flight turning a corner as it climbs, say) is drawn crossed out, with the sockets it needs shown on its sides, so the gap in the kits is seen for what it is, never mistaken for the builder joining badly. The path painter does the same today for shapes the Nature Kit has no tile for.
- **In the world, the ~ overlay** draws the sockets of the way cells round the player, green where they join a neighbour and red where a side's socket meets nothing at its height.

The player can walk the joins on the bench, too: what the sockets say is walkable is what the collision stand-ins hold up.

## Type, direction and slope, as RCT2 builds a path

A way is built as RollerCoaster Tycoon 2 builds a footpath, and looks it: a cell at a time, each of a **type**, going a **direction**, on a **slope**.

- **Direction and slope are abstract.** A direction is one of the four ways; a slope is level, or gentle or steep, up or down. Steep is a storey; gentle is less, however far the type's gentle piece rises.
- **A type is art.** It has a piece for some slopes and not others, and the builder looks it up: the Nature Kit's dirt track is level only; its stone and red-rock ramps are gentle (the half ramp) and steep (the walled ramp); its stone and red-rock steps are steep. A slope a type has no piece for can't be built, and its button is greyed out. The town's paving (level, and its gentle sloped paving) and its stairs come as types of their own.
- **Shapes join themselves.** A level cell's tile is chosen from which of its sides join a neighbour of the way, as the dirt track's tiles are: the player never picks a corner or a junction. Where a type has no tile for a shape, the cell is crossed out in orange.
- **Building on.** From a way's open end the player chooses the type, the slope (R and F) and the direction (Q and E; a slope can't turn), and builds the next cell, shown see-through before it goes down. Clicking the land starts a way, and dragging over level land lays the track across it.

## The land, as RCT2 shapes it

The terrain has a tool of its own in the same spirit: the player picks a style (the rock its cliffs are made of) and a square's size, the square under the pointer is highlighted, and pressing on it and dragging up raises it, dragging down lowers it, half a storey a step: the first step up brings an uneven square level with its highest cell, and the first step down with its lowest. Land rises to `MAX_HEIGHT`.

## Heights the builder never asks about

The builder never shows a height or offers a choice of one. The player builds on what they can see:

- **On what is under the pointer.** Ground, a terrace, a wall's walk, a block's top: a way goes on the surface pointed at, at its height, whatever that height is.
- **The heights come from the art.** The heights a way reaches are whatever its slopes add up to, measured from the pieces, never a grid chosen for them.
- **The player fits the land and the way together.** To reach a plateau or a mountain's top, the player builds the way up and shapes the land round it, in whichever order they like.
- **Only the top surface offers a way.** In a cell where one piece lies on another, what is walked on is what joins.
- **A step a walker doesn't notice is no step.** Sockets meet within what the player's round foot rides over in play (`MEET`, from the physics), so a plank floor laid on a storey meets the stair up to it, as the inn's balcony does.
- **Nothing on the player's behalf**: the builder never decides to climb, nor raises anything to meet a way. Over water or a drop, a bridge is one more piece a style may offer.
- **Undo** takes back a cell, or a whole drag.

## In the map's file

The ways are a list of cells beside the ground, each its place, the height of its foot in half storeys, its type, and for a slope which and the way it climbs (`way-layer.ts`, from the map's version 5). Once the ground's dirt and water and its steps and ramp faces move into ways, the faces list loses steps and ramps; caves and cut corners stay as decorations of a cliff.

## Every family of joining pieces

The kits hold more families than the ground's dirt and water that join by their neighbours, and today each is placed by hand, piece by piece:

- **Ways laid flat:** the Nature Kit's plank path (`path_wood`, its corner and end) and stone path (`path_stone`, corner, end, a round one), and the town kit's paving (`road`, its edges, curbs, corners, bend and slopes).
- **Lines along the cells' edges:** the town's fences and hedges, small and large, with their curves, gates and broken stretches, and the Nature Kit's fences.

Sockets cover them all, so they are one tool, not one each. A flat way is a style of way: drawn as dirt is, its tiles chosen by the sockets its neighbours offer, V among the ones that fit, the eyedropper taking up its style, and a shape no piece fits crossed out. A fence or hedge is the same idea along the edges between cells instead of across them: a socket at each end of a piece, where the next joins, drawn as a line, with its corners and curves chosen by where the line turns, and a gate or a gap where the owner asks for one. The dirt and water painter becomes the first style of the same tool.

## A first slice

The Nature Kit's types: its dirt track, whose level tiles already join themselves, and its ramps and steps in grey stone and red rock, built a cell at a time and the track dragged out over level land; ways a layer of their own in the map's file; and the land tool. The town's paving and stairs, water, and the eyedropper taking up a way's type come after.

## Terrain, ways and things

A map is three things, each with a tool of its own:

- **Terrain**: the land. How high each cell is and what holds things up; its cliffs follow from its heights. Raised, lowered, taken away to shape the map's edge, and grown to extend it.
- **Ways**: what is laid on the terrain or sunk into it to go along or between heights: dirt tracks, paving, plank paths, stairs, slopes, ramps, bridges, and water. A way is a layer of its own over the terrain, as RCT's paths are; today's dirt and water kinds, the ground's steps and ramp faces, and the kits' stairs and paving placed as pieces all move into it.
- **Things**: what stands on the terrain or a way and is no way to anywhere: buildings, trees, fences, lamps, props. The palette, less its ways.

## To settle

- Whether the Nature Kit's blocks, which are land and so terrain, become finer heights the terrain draws itself, or stay pieces the player sets on the land. Either way the player places them; the builder never does.
- What the editor shows while drawing: the see-through route, the height of the cell under the pointer, the sockets on offer.
