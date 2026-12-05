# Split screen

A design for local co-op in Build Together, not yet decided: two players on one machine, the screen split left and right, both real players in the online world. It is for the owner to settle the decisions at the end before a session builds it. Everything here was worked out from the code and from Adventure's split screen; nothing has been measured in a split frame yet.

## What it is

Adventure's split screen, as the owner liked it (`src/projects/adventure/CLAUDE.md`, "Local co-op" and the paragraph on bringing in a second player), with its lineup of inputs (`input/lineup.ts`):

- The keyboard and mouse is one input, each pad another. Alone, the first player plays on all of them.
- Menu on a pad, or Enter on the keyboard, joins a second player on an input the first isn't using. The second holds that input alone and leaves by pressing it again, or when their pad is unplugged. Pressing join never counts as using an input.
- Two players at most, the first on the left, the second on the right, a line between. Each half has its own camera, hints, hotbar and prompts.
- Online, the second is a player like any other: everyone else in the world sees their figure, name, ghost and aim, and they build into the world as the first does.

Build Together already binds Menu and Esc to its menu. Following Adventure exactly, Menu on the pad the first player is using still opens the menu, Menu on another pad joins, and the second's own Menu leaves. Enter is unbound today, so it is free to join. See the decisions below on whether the second has a menu at all.

## The shape of the change

Today `scene/game-view.ts` is one closure holding one player: their body or orbit, look, aim, ghost, glow, brush, own figure, presence and the camera, with one `Stage` that renders once a frame. The hand is one global store (`useHand`), and `input.ts` reads one frame for everyone. Split screen is mostly a refactor that turns these into **a local player**, of which there are one or two, over **one shared world**: the scene, the bricks, others' figures, the sun, the renderer and the session.

A local player owns: its camera, its body or orbit and mode and view, its input frame, its hand store, its aim, ghost, eraser glow, red flash and brush outline, its own figure (casting its shadow), its ground (below), its name labels, and its presence. The stage draws each local player's view into its half, in turn, in one frame.

**Nothing is hidden, shown or rebuilt between halves.** What differs between halves goes through three things that cost no pipeline: an object's place (moved before each half is drawn), a uniform's value (read as each half is drawn), and **camera layers**. Each local player's camera sees layer 0 and a layer of its own (one for the left half, one for the right); something only one half should show sits on the other half's layer, never toggled visible. Lights stay on layer 0, which every camera sees, so both halves light alike and no lit material's state is rebuilt (the platform playbook's rule on lights between views).

Adventure's other split-screen lesson applies as is: the sky must be the renderer's clear colour, not the scene's background, which would clear the whole canvas before each half; the first half clears, the second draws without clearing, since a WebGPU pass clears its whole target whatever its viewport.

## 1. Shadows

**Each half gets its own three cascades, by moving the same three boxes before that half is drawn.** Verified in the code and in three r187:

- The sun's shadow is one node of our own (`CascadedShadow`) over three stand-in lights that are never in the scene, each with its own shadow node and map. Each of those inner shadow nodes renders its map once **per camera** per frame, as the platform playbook says (three's shadow node keeps the frame it last drew for each camera). Two halves through two cameras redraw every map before each half.
- Where a pixel looks its shadow up is each box's shadow matrix, a uniform three refreshes on every render from the box's own matrix. So placing the boxes round the second player between the two renders, as the stage already places them round the focus each frame (snapped to whole texels in the sun's frame), is all a half needs. No material, uniform layout or pipeline changes.
- **The boxes' sizes and map size must stay fixed.** Each box's depth bias is worked out in texels as a fixed number when the node is built, from that box's width; a box resized between halves would carry the wrong bias, and a map resized would reallocate its target. A split-only quality that changes a box's size would first have to make that bias a uniform.
- The stage counts shadow passes as renders through any camera but its one view camera; with two view cameras, any camera that isn't a view's.

**What it costs.** Every shadow pass is a walk of the whole scene, and a second half doubles them: alone, one view and three shadow renders; split, two and six. Bricks are drawn as instanced meshes a region (32 studs, 25.6 units) and a shape at a time, and a shadow box culls whole regions, not bricks: even the 8-unit box draws every region it touches, one to four. So the shadow's cost follows how many regions each box touches, and a smaller box saves little until it touches fewer regions. At the 50k spawn the shadow passes drew 588 draws and 6.37 M triangles (`scale.md`); split with the players apart, that is paid twice.

**What keeps it affordable**, in order:

1. **Share the outer box when the players are near.** The largest box (80 units across) touches by far the most regions, so it is most of the shadow's triangles. When both players' foci lie well inside one placement of it (say within its middle half, centred between them), place it once and draw it once: turn its automatic redraw off and ask for one redraw before the first half only, which the shadow node honours per frame; the second half reads the map and matrix the first left. Its full-strength reach from each player shrinks by how far apart they are, which within that margin is a few units of 30. The two inner boxes are redrawn per half, and near each other they touch the same few regions. Nothing is rebuilt: the redraw flag is read each render, not compiled.
2. **Shadow-only bricks without studs** (`level-of-detail.md`, as `scale.md` points out): drawn into the maps alone, a dozen triangles instead of hundreds, with almost no change to a shadow. It takes most of every shadow pass's triangles, alone and split, so it is the lever if a split frame on the Radeon is too much, rather than any shadow that is worse in split.
3. Only if both fall short: fewer cascades when split (the outer box off, shadows ending near 9 units), which is visibly worse and needs the owner's eye.

Adventure's mistakes avoided: no box stretched over both players (it blurred as they parted), no light hidden or shown between halves (it froze frames), and the per-camera redraw used on purpose.

## 2. Everything else that follows one camera or one player

- **The ground** (`scene/baseplate.ts`) follows its camera by whole studs: the real studs' instances, the disc round the camera and the ring beyond it are moved, the disc reshaped by the camera's height, and the paint read through the camera's cell and the cell the world is held round, as uniforms. Moving it per half would work for everything but the paint (below), and would rewrite the disc's geometry twice a frame whenever the halves' cameras stand at different heights. **Recommended: each local player has its own ground**, on its half's layer, sharing the brick material's pipeline and the table of averages baked at load (the second ground's materials build the same shader, so they reuse the first's pipelines; build them at start, as the stage builds everything before the first frame, so a join doesn't stall). Each ground follows only its own camera, so nothing is rewritten between halves.
- **The paint** is one texture 1,024 cells square that the world wraps round, every held chunk within half of it from where the world is held. Two players far apart hold chunks that share places in it: at the default view distance once they are more than about 600 studs apart along an axis, at the farthest view distance from about 250. So **each local player's ground reads a paint texture of its own**, holding the chunks within its own player's reach, filled from the world as chunks come within that reach and painted bare as they leave it. That is a second texture of about 5.3 MB with its averages, and a stroke uploads both textures where both reach it, until uploads send only what changed.
- **Ghosts.** Each local player's ghost is its own (ghosts already have a material each, so others' ghosts take their colours); both are seen in both halves, as anyone's ghost is seen by everyone.
- **Design's eraser glow, the red flash of a refused removal, and the brush's outline** are the player's own pointers, not part of the world: each local player has its own, on its own half's layer only. Others online see only the painter's aim line, so the partner sees the same.
- **The aim and picking** are per camera: a ray through that half's camera. Design's pointer is read relative to the keyboard player's half (outside it, it aims at nothing); a pad player in Design aims at the middle of their view, as today.
- **The player's own figure.** In first person it is drawn only into the shadow maps today (the shadow-only layer). With a partner, it is also on the other half's layer, so the partner sees it; in the third person it is on layer 0. Exactly one copy of each player casts: the partner is drawn from their live state, without the playback delay others' figures have, and in Design as the floating head and aim line others see, from the same code that draws remote players.
- **Name labels** are CSS elements placed by one CSS renderer over the whole canvas, and an element belongs to one renderer's layer at a time. Each half gets its own label renderer sized to the half, and each figure a label on each half's layer (the CSS renderer skips objects not on its camera's layers).
- **The HUD**, per half: the Play/Design switch, the hotbar and the hand's prompts in that player's input, Design's tools and brush sizes, the colour grid at the middle of that half's right edge. A 1920-wide screen gives each half 960, room for all twelve slots. The connection, the frame meter and the refusal notice stay once (a refusal names whose change it was by sitting in that player's half; see 5).
- **The menu and the picker.** Pad navigation moves one real DOM focus, and listens to every pad. So **one overlay at a time**: the picker opens in the opener's half, the menu over the screen, and only the opener's input drives it while the other keeps playing. That needs the shared `usePadNavigation` to take which pads drive it, a small addition that leaves every other game as it is, and the game's input disabled per player rather than all at once.
- **Pointer lock** belongs to the keyboard player alone, in Play. Losing it opens the menu for that player. A pad player never locks or needs it.
- **Touch: no split.** A join needs a keyboard or a pad, and while touch is the input in use, or the window is narrower than twice the phone floor (720 CSS pixels), a join press does nothing.
- **The debug view** outlines the boxes of whichever half it is drawn in, updated before each half.

## 3. Loading

The world is held round one focus today (`viewFocus`, `session.setFocus`). With two players it is held round **two circles**, the union of the chunks round each focus at the device's view distance, nearest to either focus first; a chunk is let go once it is past the drop margin from both. Each player's focus refocuses on its own four-stud move. One circle round both would hold the whole area between them, growing with the square of their distance; two circles never hold more than twice one.

Cost: near each other, almost nothing more (the circles overlap). Apart, up to twice the bricks held, and so twice the client's memory for them (about 1.5 KB a brick: at the 50k spawn about 28,000 bricks and 44 MB, so up to about 88 MB), and a second arriving load where the second player goes (about 3 MB at the spawn). What is drawn doesn't double with it: each half culls to its own view, and each half's shadow boxes touch only what is round its player.

Whether a body's ground has loaded is one flag for the whole world today; a player who goes into Design and comes back to Play far away waits the same way it does alone.

## 4. Modes

**Each half is independent: Play or Design, first or third person, its own camera, view and zoom.** Once a local player owns its state this falls out for free; tying the two together would be extra code. The only shared things are the keyboard and mouse (with its player) and the device's graphics settings.

## 5. Online identity

Today a tab is one connection, one player in the room's list with the site's profile name, one presence, one listing on the room list.

**(a) Two connections from one tab.** The relay would accept it (it keys players by connection, not profile), but the tab would hear every change and presence twice, either connection could be elected host when the room is claimed again (so both would have to be full participants, forwarding guests' messages), and the session holds one world, which both would have to share while ignoring each other. The room list keeps one listing per client per channel; a second from the same tab means a second Realtime channel to the same topic, which Supabase's client is not built for.

**(b) One connection carrying two players.** Recommended. Everything stays in the game: the shared peer module and the room list are unchanged.

- Presence carries a seat, first or second, and the second's carries its name (the room's player list holds the connection's, the first's). Others key remote figures by connection and seat; a connection leaving takes both. The second leaving sends a word that its seat is empty.
- A change passed on over the relay names its maker's seat beside the connection, so the right figure plays its place or pick-up. The route needs nothing: it doesn't record who placed or removed anything.
- The world listing gains the second player (name and character), so the lobby shows both as here, and the menu's list of who is here counts and names them.
- The one world session, its one store of chunks and its one queue of changes serve both local players; each change in the queue carries its seat, so a refusal shows in the right half.
- A tab still on the old code during a deploy would take the second's presence as the first's and its figure would jump between them, for as long as that tab is open; acceptable for a hobby game, and the deploy is the moment to make sure nobody is playing split.

**The second's name and character.** The site's profile is the first player's. Adventure picks the second's character for them, one the first isn't. Recommended for Build Together: the second gets a character other than the first's to start, and a name of their own, both kept in this browser with their hand, and both changed in their own half; the name starts as the first's name with "2" after it, so others can tell whose couch it is. Their profile id is derived from the first's, so they are the same second player each visit.

## 6. The hand and what is kept

- **The hand** becomes a store per local player: the second's kept under a key of its own beside the first's, every world alike, with its character in it. Graphics stay the device's, once.
- **Where they left off** stays the first player's alone, per world. The second joins beside the first, as in Adventure: to the first's right as their camera sees it in Play, or on what the first's Design camera orbits, in Play, looking the way the first looks, lifted out of any bricks as arriving is. A pair coming back to a world finds the first where they were and the second at their side the moment they join, which is what a couch wants; keeping the second's place too would put them wherever they last stood, perhaps far away.

## 7. The cost of a split frame

Counted at the 50k spawn in first person on a 1280×800 window (`scale.md`), estimated for split from those counts, not measured:

| | Renders (scene walks) | Draws | Triangles |
|---|---|---|---|
| Alone | 4 (1 view, 3 shadow) | 1,098 (510 view, 588 shadow) | 9.4 M (3.1 view, 6.4 shadow) |
| Split, apart | 8 | about 1,800 | about 16.5 M |
| Split, near, outer box shared | 7 | about 1,350 | about 10 to 11 M |

- **Views.** The vertical field of view stays 70°, so a half sees about 58° across where the whole window saw 96°: each half draws about 60–65% of a full view's regions, the two together about 1.2–1.3 times one view (about 640 draws, 3.8 M triangles).
- **Shadows.** Apart, every box per half: twice 588 draws and 6.4 M. Near, the outer box once and the inner two twice; the inner boxes touch few regions, so taking the outer as about two thirds of the shadow (it touches the most regions, not counted by box yet) gives the row above. The first build step counts each box's share from the probe, which settles it.
- **Pixels.** The two halves together cover the screen once, so the ground's shader and every lit pixel cost what one full view does. The real studs, 52 thousand triangles a view, come twice.
- **Each extra render walks the scene**, a few thousand instanced meshes at the spawn: eight walks a frame where there were four.

So split costs about 1.75 times one player's triangles at worst, nearly all of it the second set of shadow passes. Stud-less shadow casters would take most of both sets.

## 8. Order of building

Each step lands and can be tried on its own:

1. **One local player, refactored.** The per-player state out of the game view's closure into a local player; the stage drawing a list of views with their own cameras, layers, grounds and label renderers; the sky as the clear colour; the hand as a store per player. Nothing changes on screen; the probe's counts alone are what they were.
2. **Local split.** The lineup (Adventure's `lineup.ts`, moved into `src/shared/lib/input/` and used by both games), join and leave, the halves, the cascades placed per half, each player's ground and paint, the HUD per half, one overlay at a time with pad navigation by its opener's pad, pointer lock to the keyboard player, the world held round two circles. The second builds into the world for real, but others online see their bricks appear without a figure.
3. **Measure and share.** The probe counts each half and each box; the outer box is shared when the players are near; the split frame is counted at the 50k spawn near and apart, and the owner decides from it whether stud-less shadow casters are needed.
4. **Online identity.** Seats in presence and passed-on changes, the second's name in theirs, the listing and the menu's list with both, refusals in the right half.
5. **The second's name and character chosen in their half**, if the owner wants them changeable (decision 3).

## Why it is harder here than in Adventure

- **The shadow is most of the frame.** Adventure's only casters are the players; here every brick casts into three boxes, a region at a time, so a second set of shadow passes nearly doubles the frame's triangles.
- **The ground follows the camera**, studs, disc and paint, so each half needs a ground of its own, and the paint's one wrapped texture can't serve two players far apart.
- **The world streams round a focus**, where Adventure's is all there; two players means two circles.
- **It is online.** Presence, the room's player list and the room list all assume one player per tab.
- **Building is pointer- and HUD-heavy**: pointer lock, Design's pointer, the hotbar, picker, colour grid and menus, with pad navigation that has one focus for the whole page.
- **One player's state is spread across a closure, a global hand store and one input**, where Adventure already had a player view per player.

## Decisions for the owner

1. **The second's identity online: one connection carrying two players** (b), or two connections from one tab (a). Recommended: (b).
2. **The second player's name.** Recommended: their own, kept in this browser, starting as the first's name with "2" after it, changed in their half.
3. **The second's character.** Recommended: one other than the first's to start, kept with their hand, changed in their half as the first's is in the lobby.
4. **Where the second starts and whether their place is kept per world.** Recommended: beside the first each time they join, as in Adventure; only the first's place is kept.
5. **Does the second have a menu?** Recommended: no, as in Adventure: their Menu (or Enter) leaves, Y opens their picker, and the first's menu serves both (the world, who is here, Graphics, leaving). The alternative is the second's Menu opening the menu with a way out in it, which breaks Adventure's join-and-leave.
6. **One overlay at a time**, the picker in the opener's half and the menu over the screen, driven only by the opener, while the other plays on. Recommended: yes; two at once would need pad navigation with a focus of its own per player.
7. **Each half's mode and view independent.** Recommended: yes.
8. **No split on touch or below 720 CSS pixels wide.** Recommended: yes.
9. **Shadows in split.** Recommended: full cascades per half, the outer box shared while the players are near, and stud-less shadow casters (from `level-of-detail.md`) if the counted frame is too heavy, before any shadow worse in split than alone.
10. **Holding the world round two circles**, at up to twice the bricks held when the players are far apart. Recommended: yes; a cap on how far apart they may be is the alternative.
