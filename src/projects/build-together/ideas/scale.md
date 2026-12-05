# Scale

Measurements of how the game copes with a big world, and where the costs will grow, so the next changes for size are picked by what is counted rather than guessed. Nothing here is decided: it is the first of three scales the owner chose to measure (about 50,000 bricks, then about 250,000, then perhaps a million), and the projections for the bigger two are from counts at the first, to be checked when those worlds are built.

## The world measured

"Stress test 50k", a normal world in the real database, listed in the lobby: 50,000 bricks, changes 1 to 50,000, built by `tools/generate-world.ts` from seed 1 (`tools/city.ts`). It is a city on a grid of streets, a block 32 studs square beside a street 8 wide, built outward from the world's middle in order of distance until the count is reached: towers of up to twelve storeys round the middle (walls in a running bond with windows of glass, a floor of plates on every storey, terraces where a tower steps in, roofs of slopes, eaves of inverted slopes under parapets), lower towers and then houses with hipped roofs further out, parks with trees and benches, road and pavement plates and lamps. It reaches 364 studs from the middle and 188 plates up. Every brick is checked in memory against the game's own rules (`SpatialIndex` for overlap, `holdsOn` for studs) before it is saved, and saved through `build_together_place` inside the database, so each takes its number, its log row and the server's overlap test as one placed through the route does; the tool then loads chunks through `build_together_load` and holds them, the tally and the log to what it generated.

Its bricks, by shape: 1×2 10,095; 1×1 9,076; 1×4 5,757; plate 4×8 5,562; plate 2×8 3,889; outside corner slope 3,712; round 1×1 3,060; slope 1×2 1,426; round plate 1×1 1,020; 1×6 963; plate 4×4 849; plate 2×4 725; corner 560; slope 2×2 554; plate 1×2 541; slope 2×3 358; 1×8 328; slope 2×4 268; plate 2×6 244; plate 1×4 237; inverted slope 1×2 208; plate 2×2 151; plate 4×6 148; inverted slope 2×2 148; inverted outside corner slope 64; and a few dozen more plates. 28 of the kit's 37 shapes.

The world is held 160 studs round the player, 121 chunks. At the spawn that is 28,400 of the 50,000; at the edge (330 studs out) 6,700.

## What was measured (5 December 2026)

Counts from the probe (`window.__buildTogether`) in headless Chromium on WebGPU (the integrated Radeon), at 1280×800, through `tools/measure-scale.mjs`, against a dev server on the Supabase store. The baseline is a world of 32 bricks, at its spawn.

| Spot | Bricks held | Draws (of them shadow) | Triangles (of them shadow) | Shadow share of triangles |
|---|---|---|---|---|
| Baseline, 32 bricks | 32 | 50 (42) | 0.13 M (0.07 M) | 52% |
| Spawn, first person | 28,399 | 1,098 (588) | 9.43 M (6.37 M) | 68% |
| Street at x = 40, first person, looking along it | 29,330 | 1,355 (613) | 9.90 M (5.65 M) | 57% |
| Design, camera 80 units above and 100 from the middle | 29,635 | 1,087 (456) | 8.11 M (3.89 M) | 48% |
| Edge of the build, first person, looking in | 6,684 | 705 (233) | 2.42 M (0.85 M) | 35% |

Loads, as the route answered them (bytes of the JSON body; the time to the first byte is context only, on a dev server across the network to the database):

| Spot | Chunks asked | Bricks | Bytes | Time to first byte |
|---|---|---|---|---|
| Spawn, arriving | 121 | 28,399 | 3.10 MB | 1.1 s |
| Street | 40 | 2,824 | 0.31 MB | 0.4 s |
| Design, high | 34 | 2,704 | 0.30 MB | 0.3 s |
| Edge | 103 | 4,164 | 0.46 MB | 0.6 s |

A brick costs about 109 bytes on the wire. Arriving asks for every chunk round the player in one request (up to 1,024 chunks a request), so the first load carries the whole neighbourhood at once.

The page's JavaScript heap (`performance.memory`, with no garbage collection forced, so an upper bound) went from 84 MB at the baseline to 128 MB at the spawn: about 1.5 KB for each brick held, the parsed load, the world's maps and spatial index and the instance buffers together. It stayed between 126 and 136 MB as the player moved, including at the edge with a quarter as many bricks held, which is garbage not yet collected rather than bricks kept.

The database, before and after: 84 MB, then 132 MB (88.3 to 138.6 million bytes). The bricks table holds 50,000 rows in 19.2 MB (11.6 MB of rows, 7.6 MB of indexes: 383 bytes a brick), the change log 50,000 rows in 27.7 MB (14.4 MB of rows, 13.3 MB of indexes: 553 bytes a brick). A brick costs about 940 bytes, three fifths of it its log row and that row's two indexes. The worlds table grew 4.4 MB for three rows: every change updates the world's row, and the old versions wait for autovacuum, which reclaims them.

`EXPLAIN (ANALYZE, BUFFERS)` of `build_together_load` for the 121 chunks round the spawn: 2,057 shared buffers hit (1,825 of them the index scan of the bricks table, 28,466 rows) and 603 temporary blocks written and read back, which is the one `jsonb_agg` of every brick spilling past the session's working memory. In time, 405 ms in all, of which the index scan was 15 ms and the rest building the JSON (context only).

The stills are `stress50k-spawn.png`, `stress50k-street.png`, `stress50k-design-high.png`, `stress50k-edge.png` and `stress50k-baseline.png`, kept with the session that took them, not in the repo.

## Where the costs grow

**With what is near the player** (the 121 chunks held, and what of them is in view or in a shadow box):

- **Triangles.** About 330 a brick held, across the view and the shadow passes. They are the largest number here, and the shadow passes are most of them in first person: three boxes round the player, the largest 80 units across, each drawing every region that reaches it, towers included, in the kit's high-detail models.
- **Draws.** About one for each shape in each region in view, for the view and again for each shadow box. They grow with how varied the bricks of a region are and how many regions are in view, not with the count: a dense region already holds most of the shapes, so the spawn's 1,098 is near what this city can reach.
- **The load.** Bytes on the wire, the database's buffers and its JSON building all go with the bricks in the chunks asked for; the arriving load asks for all of them at once.
- **The client's memory**, about 1.5 KB a brick held.

**With the world's total**: only the database's storage (about 940 bytes a brick, the log the larger part) and the work of building the world in the first place. Loading reads the chunk index, whose depth grows with the logarithm of the table, so a far bigger world loads the same neighbourhood for about the same work.

## What may hurt first at 250,000 and a million

The generator builds the same city wider at a bigger count, densest at the middle. Counted from its plans with the same seed: held round the spawn, 75,700 bricks at 250,000 and 118,000 at a million (the middle saturates, every block round it a full block of towers); the city reaches 844 and 1,684 studs from the middle. By the counts above:

| | 50,000 (measured) | 250,000 (projected) | 1,000,000 (projected) |
|---|---|---|---|
| Bricks held at the spawn | 28,400 | 75,700 | 118,000 |
| Arriving load | 3.1 MB | 8.3 MB | 12.9 MB |
| Triangles a frame at the spawn | 9.4 M | 25 M | 39 M |
| Client heap for the world | about 44 MB | about 115 MB | about 180 MB |
| Database | 132 MB | about 320 MB (this world deleted first) | about 1 GB |

In the order they are likely to hurt:

1. **The arriving load's size on the live site.** Vercel refuses a function's response over 4.5 MB, so the live route can't return a load of more than about 41,000 bricks; at 250,000 the spawn's first load is past that by nearly twice, and the visit would fail to load at all there, while a local dev server, which has no such limit, would work. A load split into several requests (the client already queues them) or a leaner encoding of a brick are the ways round it; this wants confirming on the live site with the 250,000 world before it is built on.
2. **The database's free tier.** At about 940 bytes a brick, 500 MB holds about 440,000 bricks beside what is there now: 250,000 fits, a million doesn't, by about twice. Dropping the build's log rows would nearly halve it but give up history for those bricks (`history-and-undo.md`); a million-brick world wants either a paid tier or a leaner log.
3. **Triangles, the shadow passes most.** Nine million a frame already at 50,000, two thirds in shadow; 25 million at 250,000 is likely too many for a phone, and perhaps for a laptop's integrated GPU, before draws are. This is where `level-of-detail.md` bears: its low-detail models take about 40% off every far brick, and a brick without studs (a dozen triangles) drawn only into the shadow maps, where studs barely change a shadow, would take most of the shadow passes' share without changing how anything looks. That second one is new to that idea and is the larger saving by these counts.
4. **The client's memory**, 115 to 180 MB for the bricks held on a phone's browser, beside the page's own.

Draws are unlikely to grow much: the spawn already holds most shapes in every region. The database's work per load and per change grows with the neighbourhood, not the world.

## Ways to make it smaller, when a limit bites

None of these is worth doing before a limit is actually reached: each is kept here with the limit that would call for it. What is stored and what is sent are separate costs, and only what is sent meets Vercel's limit.

**What is sent** (about 109 bytes a brick: each brick a JSON object, its field names and shape's name spelled out every time). Called for by the live route's 4.5 MB response limit, a slow first load, or the bandwidth Vercel's plan counts each month.

- **A compact encoding of a load**: each brick as a few small numbers (shape and colour as codes, the position relative to its chunk's corner, the turn), about 10 to 15 bytes, seven to ten times smaller. At that size one response holds around 300,000 bricks.
- **Nearest chunks first, in small requests, a few in flight**: the ground under the player arrives first, no single response nears the limit, and chunks coming into view arrive sooner while moving.
- **Chunks kept in the browser** (IndexedDB), each with the sequence number it was read at: a world visited before shows at once, and only the changes since are asked for, from the log. A kept chunk can't go stale unnoticed, since the log says what changed after its number.
- **Loading ahead along the way the player moves**, once the three above show whether it is needed.

**What is stored** (about 940 bytes a brick). Called for by the database's free tier, 500 MB.

| Change | Saves a brick, about | Its catch |
|---|---|---|
| The log keeps only recent changes in each world: catching up needs only the last few hundred (a client further behind loads afresh) | 550 bytes, and more as a world is rebuilt, since removals and strokes add rows | Gives up the history that undo and history would read (`history-and-undo.md`); the log is also what keeps a brick id from being placed twice, which compact random ids would then keep instead |
| A world as a small number, not its 36-character id repeated in every brick row and in two indexes | 100 bytes | A one-time migration of every world |
| A brick's id as a compact number or `uuid`, not 36 characters of text | 40 bytes | The same migration |
| The shape and the chunk as numbers rather than text | 20 to 30 bytes | None |

Together, about 940 bytes down to about 200, four to five times the bricks in the same space; these are estimated from how Postgres stores each kind of value, and want measuring before and after.

## How to repeat it

- `npx tsx src/projects/build-together/tools/generate-world.ts plan --bricks N` builds the city in memory and reports its shapes, extent and the bricks held at spots, touching nothing; `size` reports the database's and the tables' sizes.
- `... delete --bricks 50000` deletes "Stress test 50k" as the lobby does; `... write --bricks 250000` makes and fills "Stress test 250k", resuming where it stopped if run again; `... verify --bricks 250000` checks it again.
- The probe's counts come from `tools/measure-scale.mjs`, a scenario for `tools/look.mjs` that visits the four spots, records `drawn()`, `bricks()`, `performance.memory` and each load's chunks, bricks and bytes, and takes a still at each, against a dev server of its own on the Supabase store (its usage is at its top). The spots are fixed in grid units, so a bigger city is measured at the same places.
