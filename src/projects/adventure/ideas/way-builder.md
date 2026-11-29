# The way builder

A design. Its sockets, their catalogue and the debug view that proves them are built (Adventure's `CLAUDE.md`, "Sockets"); the builder is not. It replaces the editor's face brush: steps, ramps and bridges stop being decorations of a cliff's edge and become what a way is made of where it changes height, as paths are built in RollerCoaster Tycoon 2. Raise and lower stay for shaping the land into levels; getting between the levels is a way the owner draws.

## The problem it solves

Flat ground is easy to make: paint its kind, raise and lower it. Moving between two heights is not: today a climb is a face set on a raised cell (steps, a ramp), chosen by a brush that cycles through faces, with no say in where the climb starts, which way it runs or what it is built of. RCT2 shows the other way: the player draws the route a tile at a time, saying up, level or down, and the game lays the piece that does that and joins it to the last.

## Ways are a 3D path, made of pieces with sockets

The hard part is knowing which pieces join which, in three dimensions, for every kit, including ones not yet added. The builder never knows a piece by its name. Each piece's **sockets** are measured from its geometry, the way its collision stand-in is:

- A way piece fills one or more cells. On each side of each cell it fills, where a player can walk across that side, its socket is the height of its walking surface at that side's middle (and how wide the walkable stretch is). A side nothing can be walked across has no socket.
- Two pieces join across a side when their sockets there are at the same height. That is the whole rule. Width counts by the stretches of the side a body crosses: two sockets meet stretch for stretch, or one is open across its whole side (level ground, a landing) and the other's stretches all lie at its height, so a narrow flight lands on a landing but not on a wider flight, and a narrow footbridge joins a broad street only through a landing or the street's open side. A flight of stairs is a piece with a socket low on one side and high on the opposite one; a landing has all four sockets at one height; a bridge's span has sockets at each end, over a cell whose ground is lower.
- The land has sockets too: flat ground offers one on every side at its height. So a way joins the land wherever their heights meet, and a climb is any chain of way pieces from one height to another.
- **Everything is held up.** Sockets meeting is half of a join; the other half is that every piece stands on something, down to the ground. Ground can't float: a tile of the ground is never placed at a height but lies on its cell raised to it, with the cliffs the heights derive round it. Any other piece at a height stands on supports (blocks, plinths: pieces measured to carry a standing surface over their cell from their foot). If what holding a piece up needs would cut through the piece beside it (a cliff under raised ground through the flight beside it), the join is no join. The builder offers only joins that keep both rules, and V and its choices come only from them; which of the valid pieces is used is the owner's taste, never a rule.

The catalogue of every piece's sockets is built by a tool from the kits' files, like `town-variants.ts`, and checked: a piece meant to be walked whose sockets come out wrong (a way with none, a flight that can't be got onto, a socket off the drawn surface) is listed for a look. A new pack is measured, not described. A way is laid at the ground's levels, half a storey apart, so a join's height is the level that brings its sockets together.

## Seeing that the sockets are right

The owner sees the socket system work before anything is built on it, in a debug view of its own, built:

- **Every piece's sockets on the bench.** The piece bench (`?view=pieces`) marks each socket on its piece: a disc at the side's middle at the socket's height, its width drawn along the side, and its height as a label. A walkable side with no socket, or a socket floating off the walking surface, shows at a glance.
- **Every join, built** (`?view=joins&piece=…`, or J on the bench, and the summary the owner reviews, `?view=joins&summary`). For a piece chosen on the bench, a row of it joined to each piece its sockets say fits it, on each side, laid as the builder would lay them: a flight met by each landing and each flight that fits its top and its foot, from both kits. Each join is drawn as the pieces really meet, so a step in the walking surface, a gap or an overlap where two pieces join is seen, not computed. A join the sockets allow and the eye rejects is the evidence that the measuring is wrong.
- **Where no piece fits** (`?view=nofit`), the builder says so rather than laying something wrong. A cell whose sockets ask for a piece no kit has (a flight turning a corner as it climbs, say) is drawn crossed out, with the sockets it needs shown on its sides, so the gap in the kits is seen for what it is, never mistaken for the builder joining badly. The path painter does the same today for shapes the Nature Kit has no tile for.
- **In the world, the ~ overlay** draws the sockets of the way cells round the player, green where they join a neighbour and red where a side's socket meets nothing at its height.

The player can walk the joins on the bench, too: what the sockets say is walkable is what the collision stand-ins hold up.

## Several valid pieces: V, as on the paths

Where more than one piece fits a cell's sockets (stone stairs, timber stairs, the Nature Kit's cliff steps, a road slope; a plain landing or one with a rail), the builder lays the plain one, and V on the cell gives the next that fits, as it does for the path tiles today. A cell remembers what it was given while its sockets still allow it. The eyedropper picks up a way piece as its style, and the builder carries on in it: pick up timber stairs and the next climb is timber. So the rule for which piece is valid is mechanical (the sockets match), and which of the valid ones is used is the owner's choice, with a plain default.

## Heights the builder never asks about

The builder never shows a height or offers a choice of one. The player builds on what they can see:

- **On what is under the pointer.** Ground, a terrace, a wall's walk, a block's top: a way goes on the surface pointed at, at its height, whatever that height is.
- **A piece at a time, as RCT2 builds a path.** The player sees the pieces they want and joins them up one cell at a time, the way growing as they go: from a way's open end, the next cell offers only the pieces whose sockets fit that end and that can be held up there, in the style being built (a flight up, a landing, a turn, the town's gentle paving ramp), and the player picks. The builder never plans a route or chains pieces on its own, mixing art just because the geometry meets; the choice of each piece is the player's, among the valid. Where nothing fits, it says so with the orange cross.
- **The heights come from the art.** The kits can't change, so the heights a way can reach are whatever their climbs add up to, measured from the pieces (a storey, a half storey, the paving ramp's lesser rise), never a grid chosen for them. They stay inside the builder: how it knows what fits, never a list the player picks from.
- **Which support is an art choice, so it is the player's.** A piece placed above what is under it stands on a support the builder offers from those that really hold it up there (a stack of blocks, raised ground with its cliffs, the Mini Forest's frame of posts, a block of rock), the default the one last used in that style, or else its own kit's; V steps through the others, shown see-through, and the eyedropper takes one up. Each style remembers its own.
- **Supports may be sunk.** Where no support stands exactly as tall as a way needs, the builder sinks one into the ground so its top meets the way, as the guildhall's terrace is built on half blocks sunk under the street. The ground holds a sunk support, so it is held up.
- **Only the top surface offers a way.** In a cell where a way lies on a support, the support's buried top is no way: what is walked on is what joins.
- **A step a walker doesn't notice is no step.** Sockets meet within what the player's round foot rides over in play (`MEET`, from the physics), so a plank floor laid on a storey meets the stair up to it, as the inn's balcony does.

## Drawing a way

- **Extend from an open end, a cell at a time.** The next piece is shown see-through where it would go, from the pieces that fit; the player turns through them (V, or up, level and down as RCT's buttons) and places it, and the way's new end is where the next starts. Flat stretches over level ground may be dragged out cell by cell in the same piece.
- **Off the land**, a piece placed higher than the ground under it stands on supports the builder puts under it; it never decides to climb on the player's behalf.
- **Over water or a drop** the route becomes a bridge where the style has one.
- **Undo** takes the whole stroke back, as with the ground's.

## In the map's file

A way is cells, each with the piece it is (or a plain default) and its height, like the ground's chosen tiles; the faces list loses steps and ramps. Caves and cut corners stay as decorations of a cliff, set as today.

## Every family of joining pieces

The kits hold more families than the ground's dirt and water that join by their neighbours, and today each is placed by hand, piece by piece:

- **Ways laid flat:** the Nature Kit's plank path (`path_wood`, its corner and end) and stone path (`path_stone`, corner, end, a round one), and the town kit's paving (`road`, its edges, curbs, corners, bend and slopes).
- **Lines along the cells' edges:** the town's fences and hedges, small and large, with their curves, gates and broken stretches, and the Nature Kit's fences.

Sockets cover them all, so they are one tool, not one each. A flat way is a style of way: drawn as dirt is, its tiles chosen by the sockets its neighbours offer, V among the ones that fit, the eyedropper taking up its style, and a shape no piece fits crossed out. A fence or hedge is the same idea along the edges between cells instead of across them: a socket at each end of a piece, where the next joins, drawn as a line, with its corners and curves chosen by where the line turns, and a gate or a gap where the owner asks for one. The dirt and water painter becomes the first style of the same tool.

## A first slice

Ways on the land only: drag a route, climbs laid where the land changes height, V among the pieces that fit, the eyedropper's style. Raised walks with supports, bridges and cuts come after, on the same sockets.

## To settle

- Whether a way is a layer of its own beside the ground's (as in RCT) or a kind of ground.
- What the editor shows while drawing: the see-through route, the height of the cell under the pointer, the sockets on offer.
