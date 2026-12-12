# Handoff: the way builder and the land tool, built and waiting for the owner's first try

**What this is.** A resume-here note for a fresh session, on the branch `adventure/ways`. It is
ephemeral: once the work lands, its durable parts go into Adventure's `CLAUDE.md` and
`ideas/way-builder.md`, and this file is deleted.

**Where the work is.** One commit on `adventure/ways`, branched from main before main's later Risk
commits, so it needs main merged in before it lands. Nothing of it is on main. The owner has **not
tried it yet**: the first step is theirs.

## Goal

An editor for Adventure's map that builds the way RollerCoaster Tycoon 2 builds: the owner said it
should work and look "almost exactly" like RCT2. Their walk-through of what it must allow:

1. Build a path one cell at a time, with turns.
2. Slope it up a few cells, one at a time.
3. At the height reached, make a 5×5 area of stone terrain.
4. Place things on that terrain.

The owner never needs to know a height number: each step lands where they'd expect from the ones
before it.

## The owner's model (settled, don't relitigate)

- **Terrain, ways and things are three separate systems.**
  - Terrain is the land: elevation, and what holds things up.
  - Ways are paths, stairs, slopes and water, laid on or inset into the terrain.
  - Things are props and buildings.
- **The builder never touches the terrain.** It adds no terrain or supports under a way and
  doesn't check what's beneath it ("that's for the player"). A way may change how the terrain
  looks, as a dirt path inset into plateau grass does.
- **A way cell is a type, a direction and a slope.**
  - Type is the art family: dirt track, stone ramp, stone steps.
  - Direction is abstract: four ways.
  - Slope is abstract: level, gentle or steep, up or down.
  - The system looks up whether the type has an art piece for that slope. If it has none, the slope
    can't be built and its button is greyed out.
- **Water is a way.**
- **The land tool works as RCT2's does.** Pick a style and a square size, see the highlighted area,
  then press and drag: up raises it, down lowers it.
- **Placement.**
  - Grid pieces (building parts) stay locked to cells.
  - Decoration goes anywhere on the ground.
  - There is no scatter brush any more: the owner dropped it.

## What's built (on the branch)

- **`way-layer.ts`**, new, is the way layer, pure:
  - `WAY_TYPES` maps each type to its level tile and its slope pieces: the Nature Kit's cliff steps
    and sloped blocks, in stone and red rock. The track is level only.
  - `stepFrom` lays the next cell from the way's end.
  - `drawnWays` turns ways into what is drawn. A level cell on the land at the land's height
    repaints the land's cell as dirt, so the existing tile joins apply. Any other cell becomes its
    own piece, joined to neighbours by `sideHeight`.
- **`way-layer.test.ts`**, new, covers placing steep slopes up and down, refusing slopes a type has
  no piece for, and the drawing rules.
- **`editor/map.ts`**:
  - The map holds `ways` and the format is version 5.
  - Versions 1 to 4 still read, with no ways.
  - `parseWays` validates the ways.
  - `drawnOf(map)` gives what a map draws, ways included.
- **`ground.ts`**:
  - Heights go up to 35 half storeys, written as base-36 marks.
  - `levelled()` is new.
  - `rampsOf` lets a dirt end run out level onto a Nature climb's head.
- **`scene/map-editor.ts`**: the editor gains a ways mode and the land tool, which replaces the
  raise and lower brushes.
- **`components/map-editor-panel.tsx`**:
  - The ways tools: a picture of each type, five slope buttons, turn, build, undo and redo.
  - The land tool's square size.
- **`editor/keys.ts`**: new keys.
  - In ways mode: B, V for the next type, R/F for the slope, Q/E to turn, Del to remove.
  - The land tool: 5, with [ and ] for its size.
- **`scene/character-viewer.ts`**: draws the ways in play.
- **The idea docs.** `ideas/way-builder.md` is rewritten around this model, and
  `ideas/placement-grid.md` records the grid-versus-anywhere rule.

**How to try it.**

- **Ways:** M opens the editor, then B.
  - Click the land to start a way, or drag across level land to lay track.
  - Click the see-through next cell, or press the hammer, to build it.
  - Click an existing way to carry on from it.
- **Land:** G, then 5. Press on the highlighted square and drag up or down.

**Checked.** Typecheck and lint were clean, and the tests the change reaches passed (85 in 7 files,
including the 4 way-layer tests and 27 map tests). It was also tried in the browser pane:

- dragging track onto land;
- steps up a raised 3×3 square, with track across its top;
- raising a square with the land tool.

## Next

1. **The owner tries it** and says whether it is headed the right way. Fold their notes in as if
   they had been the plan all along.
2. **Then land it.**
   - Merge main into the branch.
   - Update Adventure's `CLAUDE.md`, which still describes the raise (5) and lower (6) brushes and
     map version 4. The editor section, the map file section and the code map all need it.
   - Run typecheck, lint, `npm run test` and `npm run test:e2e`, then merge.
   - Afterwards, go through `ideas/way-builder.md` with the owner to see what is covered.
3. **Still to build**, roughly in the walk-through's order:
   - Things placed on the surface under the pointer (walk-through step 4).
   - The town kit's paving and stairs as way types.
   - Water as a way, and the ground's dirt, water and step faces moved into ways.
   - The eyedropper taking up a way's type.
   - A fresh empty map in small, medium or large, with no animals or NPCs. The owner asked for this
     earlier.
   - Removing ground cells to shrink and shape the map, and adding them to grow it. Also asked for
     earlier.
   - Grid-locked versus free decoration placement, which so far is only recorded in the idea doc.

## Gotchas

- **The saved map's version.** The browser keeps the map in local storage under
  `nw:adventure:map`. An edit saved on the branch writes version 5, which main can't read. The
  owner's saved map is version 4 at the time of writing.
- **Tests that edit save into that map.** The editor saves every change to the owner's own map. A
  session testing in the browser backs it up first and restores it after.
- **The browser pane while it's hidden.** It runs at about one frame a second and screenshots go
  stale. Read state through JavaScript, through local storage and the DOM, instead.
- **Slope heads are fiddly to click** from straight overhead. A missed click starts a new way on the
  grass beyond the head.
- **Formatting.** The repo has no prettier config, and running prettier reformats a whole file.
  Don't.
- **Other sessions' work on main.** The main checkout often holds uncommitted Risk changes from
  other sessions. Leave them alone.
