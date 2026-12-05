# Light

The light engine: sky light and coloured lamp light baked into a grid of the world's cells, worked out in a web worker and kept up to date brick by brick, as block games light their worlds. Nothing draws it yet; what the drawing needs is below.

## The grid

- **A cell is the building grid's own: a stud across, a plate up.** Bricks start on any plate, so a coarser cell (a brick's height) would put a plate's top face inside the plate's own cell, and a face reads the cell in front of it. It is also the grid collisions and overlap use, so which cells a brick fills is `shapes.ts`'s answer and nothing new.
- **Every cell a brick fills blocks light, slopes included.** A slope's sloped face lies inside the cells it partly fills, and counting those open would leak light through every sloped roof into the room under it; the drawing reads beside them instead (below). An L-shaped corner's empty column is open. Studs are ignored.
- **A cell is open, opaque or virtual.** Open: light spreads into it (empty, or a brick light passes through). Opaque: a brick, holding only its own glow. Virtual: a cell outside every grid, which is open sky holding no lamp light. A brick is given to the engine as a `LightBrick`: its place, the colour it glows (or none) and whether light passes through it; the caller decides those from the brick's material. A glowing brick's own cells hold its glow, and a clear glowing brick is open as well.
- **Laid out by chunk, sparse in height.** A held chunk's grid is 32 × 32 cells by its height, index `x + 32·z + 1024·y`, from plate 0 up to its tallest brick, or the tallest lamp whose light could reach it, plus `HEADROOM`, rounded up to `SPAN_STEP`. A chunk with no brick and no lamp near holds nothing. A lamp near the edge gives bare ground in the next chunk a grid, so its light on the ground doesn't stop at a chunk's edge.
- **Everything outside the grids is virtual**: above a grid, a chunk needing none, and a chunk not held. So the edge of what is held is open sky with no lamp light: a room at the edge is lit from that side until the chunk beyond loads, and a lamp beyond it lights nothing until it loads. Both are within a lamp's reach of the view distance, where things are far.
- **Below plate 0 is the ground**: opaque and dark.

## The light

- **Four channels**: lamp light's red, green and blue, and sky light. Each is a level from 0 to `MAX_LEVEL`, spreading by itself through open cells by a breadth-first flood, brightest first, falling `STEP_ACROSS` a stud and `STEP_UP` a plate (a stud is 2.5 plates, so the reach is the same distance up as across). The constants in `levels.ts` are for tuning by eye.
- **A lamp reaches 13 studs.** A stud is about a block game's block across, and 13 is that game's torch: one lamp lights a room (the city's are 8 to 16 studs) or a street and its pavements, and has faded out before the next street lamp's light takes over.
- **A level is a logarithm of brightness** (`levelBrightness`): each step dims by the same ratio, to 2% at the reach. So a coloured lamp keeps its hue as it spreads: its channels start at the logarithms of its colour (`glowLevels`) and fall by the same steps, so their ratio holds until the dimmer one runs out.
- **Lamps combine by the brightest in each channel**, as block games combine them: a cluster of lamps doesn't blow out to white, two colours still mix where they meet (a red and a blue lamp make magenta between them), and taking a lamp away is local, since only the cells it was brightest in change. A sum would have to know each lamp's own share of every cell to take one away.
- **Sky light is full in the virtual cells and spreads like lamp light, except straight down from full sky, which costs nothing**: a column with nothing over it is full to the ground, and under an overhang the sky falls a step a stud in from its edge. One brick high in the open dims the column under it by one step all the way down, as a block game's does; how visible that is is the sky's brightness curve, which is the drawing's.
- **Tinted glass is for later**: a clear brick would take its colour off each channel as light passes, which in logarithmic levels is a fixed fall per channel, so the flood stays the same flood.

## Keeping it up to date

- **The invariant: any sequence of changes gives exactly the grid lit from scratch** (`LightWorld.fromScratch`). The tests walk random changes (bricks placed and removed, glowing and clear, chunks loaded and let go, grids growing and shrinking) and compare after each, and check the flood itself against light worked out cell by cell until it settles.
- **A change takes light back, then floods again**, as block games do: from each changed cell, every neighbour whose light could have come through it (dimmer by at least the step between them, and not already as bright by its own light) is taken back to its own and walked on from; then light spreads again from the changed cells and from every lit cell at the edge of what was taken back.
- **What it can reach is bounded by the reach.** A cell's light can change only through a path from a changed cell along which it carries light, so lamp light changes only within 13 studs of a change (and 32 plates up or down). Sky light's free fall straight down means a roof brick taken away reaches the whole open column beneath it, down to the next brick or the ground, and 13 studs round that column: bounded by how deep the open space under it is.
- **A grid grows by cells that start as the virtual cells they were, and gives up cells by making them virtual first**, so the light outside never sees a jump. Loading chunks takes light back only along their edges with the cells already held: loading the whole city at once is exactly the work of lighting it from scratch.

## The worker

`light.worker.ts` holds one `LightWorld`; `light-baker.ts` is its main-thread side. A request (`messages.ts`) carries chunks loaded with their bricks (by the chunk of each brick's corner, as the world stores them), chunks let go, and bricks placed and removed, all applied as one change. The reply carries each chunk it relit, its whole grid as an RGBA8 array transferred (lamp red, green and blue, sky in alpha, as levels), the chunks that no longer hold a grid, and the work it took. The main thread sends what `BrickWorld`'s diffs and loads say, its bricks put through the material's `BrickLight`.

## What drawing it needs

- **A 3D texture per chunk**: 32 × 32 × height, RGBA8, filtered nearest; a chunk without one is (0, 0, 0, `MAX_LEVEL`).
- **A face reads the cell just in front of it**: the point on the face moved half a cell along its normal, never a blend with the cell behind, or light leaks through walls a stud thick (a filtered read mixes the wall's own cell with the room's).
- **Smooth light, the block-game way**: each corner of a face averages the open cells round it on the face's open side, leaving out opaque ones, which also darkens inside corners.
- **A sloped face lies inside its own cells**, which the grid holds as opaque: it reads the open cells beside its cell on the sides its normal faces, weighted by the normal.
- **Brightness**: `levelBrightness` for each lamp channel; the sky by a curve of the drawing's own, times the time of day. Light adds as the terms light adds up: albedo times (sun with its shadow, plus sky fill times sky, plus lamp colour).
- **A region's bricks reach past its chunk**: a brick is drawn with the region of its corner stud and reaches up to 7 studs on into +x and +z, and its faces read a cell past it on every side, so a region's instances read light from −1 to +39 studs of its chunk's corner: from the neighbours' textures, or a padded texture per region.

## Costs, counted

Measured with `measure.ts` (`npm run slot -- cores:1 -- npx tsx src/projects/build-together/light/measure.ts`) on the stress city (50,000 bricks, seed 1) with its 300 street lamps nearest the middle glowing.

- **Memory**: 5 bytes a cell (its kind and four levels; the texture alone is 4). The whole city is 449 grids, 12.1 million cells, 58 MB: grids 8 to 192 plates tall, median 24, so 40 KB to 960 KB a chunk, median 120 KB. A player at its middle at the default view distance holds 100 of them, 4.7 million cells, 22 MB in the worker, and as much again as textures. 70% of those cells are plain open sky, but they lie beside towers in the same chunks: only 3% of slices 16 plates tall are nothing else, so a grid sparse by column, not by chunk, is where memory would be saved.
- **A full compute**: 14.1 million cells spread from, about one per cell held (sky reaches most of them; a lamp spreads from about 9,000). Loading every chunk at once takes the same.
- **Single changes**, as cells taken back and cells spread from: a 2×4 brick placed on a street, 96 and 44, and removed, 96 and 68; a lamp placed on a street, 4 and 8,969 (4 chunks relit), and removed, 9,009 and 1,338; a 2×2 plate taken off the roof of a closed hall 120 plates tall, 16 and 28,808 (the hall's whole height floods), and put back, 28,816 and 4.
