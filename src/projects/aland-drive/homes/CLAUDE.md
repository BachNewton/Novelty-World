# Åland Drive: homes

Player homes: each one real building in the live world, a living area and a garage with a door between, driven into and out of with no menu, no cover and no loading screen. Paths are relative to the project's folder, `src/projects/aland-drive/`; the project's own `CLAUDE.md` there is the overview, and `walk-in/CLAUDE.md` the system a home is walked and lit by. Owning, buying and fast travel to a home aren't built and aren't decided; as built, any player can use any home.

## A home is one building

A home's outside and inside are one model. Each wall is one wall: its faces on the world are lit as the world is and drawn from the road, its faces into a room are lit by that room and seen through the glass, from inside, or not at all from far off. So nothing is cut away for a player inside, there are no double walls, and from the terrace, the balcony or the yard the world is the world: the view, the weather and the sound whole, where indoors they come through the walls at a share.

## Writing a design

A design is art and data, and no code in the system:

1. **Its listing** (`homes/listings.ts`): an id, a name, the plot it clears and where its drive leaves the forecourt. This is all a tile's worker reads, so no art is in it.
2. **Its art** (`art/player-homes/<design>.ts`): a function returning a `HomeDefinition`, written with the builder, `House` (`homes/structure.ts`), from the kit's furniture (`art/player-homes/kit.ts`) and the dealer kit's paints, patterns and finishes (`art/dealers/shell.ts`; a new colour is a token in `art/player-homes/tokens.css` and a paint there). `art/player-homes/waterfront.ts` is the one to copy.
3. **A line in the registry** (`homes/registry.ts`), and **a line for each plot** (`homes/sites.ts`).

The frame: the garage's floor about y 0, +z to the road, a yaw anticlockwise from above with 0 facing -z.

| `House` | Says | And gives |
|---|---|---|
| the constructor | each room: its spaces, its walls', floor's and ceiling's finishes, its light | which faces are indoors, and whose |
| `block` | any box | the drawing, a solid to the body, a box to the car |
| `wall` | a wall and its openings | all of those, each side lined by the room it faces, with its reveals |
| `floor` | a slab by its top | those, and a floor to walk and drive on |
| `window` | glass in a frame, and the rooms it lights | the panes seen through, the day, no way through |
| `opening` | a way with no glass, always open | the day |
| `balustrade` | glass at an edge | no way over, for a body or a car: the floor along it is no car's, all the way up |
| `stairs` | the foot's and head's middles | treads, rails, the slope walked, no way in at the side |
| `piece` | anything that isn't boxes: furniture, a sloped roof, a gable | its drawing, and with `solid` its footprint to both |
| `garageDoor` | an up-and-over door in a wall's opening | its panel, opening by itself, and the day as far as it's open |
| `build` | the walk's edge, the land walked, bays, standby, parking, footprints, pads, views | the definition |

What to know writing one:

- **Boxes make their own faces** (`homes/faces.ts`). One covering another's hides it, the later of two in a plane has it, and none is drawn inside a wall, so walls may meet and overlap. Pieces don't: stand them a little proud.
- **A room's spaces run to the middle of the walls between rooms and to the inner face of those to the world**, and up to the middle of a slab between storeys. That is what puts each face in the right light.
- **A window lights only the rooms it's given.** A room open to another borrows its nearest panes by naming both.
- **Everything the car or the body meets is said with the thing itself.** What is `detail` is drawn near only and stops nothing.
- **The far version is made for you**: the outside without its detail, with glass and doors shut. Keep the detail to what's gone at the swap, and the swap is measured (`art/CLAUDE.md`).
- **The first bay is left free to come home to**, so put the one in line with the drive first. A garage starts with one car fewer than its bays, from the car list less the one the player started in, spread down it.
- **Nothing a car can reach is open underneath.** A deck is boarded down to the ground and an outdoor stair closed to it: a low car's body goes under what its drawn roof doesn't.
- **`views` name what's worth standing at**, the first in the garage. The rules walk to every one and the film visits them.

`homes/homes.test.ts` holds every design to the rules (`homes/rules.ts`): its limits and its plot, every car on the list standing in every bay and swept out through its door, every view walked to from the garage, nobody walked off a floor or stuck, and no car fitted into a wall.

## A plot

**A site is one line and needs no tile rebuilt.** The home is laid on the land as the land is loaded (`homes/plot.ts`):

- **It stands** as low as leaves no land up through a floor: the highest ground under each of its `footprints`, less that footprint's height.
- **The forecourt and drive are one set of triangles** (`homes/earthworks.ts`): level tops (`pads`) and a way graded to the road's point, battered down at a slope every car climbs until they run under the land. They are drawn, driven on and walked on as they are, and where the land rises through them the land is all three.
- **Whatever a car can reach is a collider as it's drawn** (`sim/built.ts`): every floor, wall, pane and step as its box, the earthworks as their triangles. No wheel rides land buried under a slab. Where surfaces at one height meet edge to edge, floors or a floor and a pad, a slab across the join (`homes/joins.ts`) leaves no edge for a wheel's ray to fall between, whatever the origin and the turn. What stands up, all but a `floor`, also has a skin for a car's body alone, as far out as a car's box is held to its drawn body and never lower than the highest car's box rides, so no drawn bumper is in a wall or over a tyre stack. So mark what a car is meant to climb, a kerb or a low step, as a floor. A floor with a balustrade along it is closed to a car's body all the way up (`noCars`), since land that rises before a deck throws a car over any rail: so never put one along a floor a car is meant to drive on.
- **The plot is cleared as its tile lands** (`render/plot-clearing.ts`), in the tile's worker: the canopy off it and its edge in the clearing every tree, planting and outcrop keeps off.

So a site's plot must have nothing of the map's on it: no building, wall, road, placed thing or water. **`tools/home-check.ts` says so of any line**, and how high it stands, and drives every car in, out and at it: run it on a line before committing the line.

`render/homes.ts` draws them. The nearest home within the glass's reach has the one light, its rooms and its standing cars; every other, and every one while the player is in a dealership, has its glass closed. **Coming to a home costs the drive nothing to compile or to build.** The rooms' pipelines and every car's are built before the drive (`render/car-shaders.ts`), and so is the art of the cars a garage starts with, which the car the player starts in decides, so they are the same few however many homes there are. The car got out of stands at once, in the art it was driven in. So whatever joins a garage takes its material from the cars' shared nodes (`art/cars/material.ts`) and its art from the game's (`createCarArts`).

## Coming home and going out

**A player is home from driving in** (`homes/in-garage.ts`): from the moment any of the car's drawn body is in a garage until all of it is half a metre out, they are away for everyone, so nobody else sees, meets or is lit by their car, and they see no other player's car, racer or other simulated car but their own. That is what lets every player have standing cars of their own in one garage: they are all whole inside it, so a car out of it is in none of them. A page also takes another's car as away wherever it shows it in a garage, a moment after its player has left, since it shows it that moment late. Out, both are back, touching nothing until they're clear, and neither is drawn inside the other meanwhile.

`homes/visit.ts`. Stopped with the whole car in the garage, F or the d-pad's up gets out: the simulated car gives way to a standing car at the same pose to the bit, as a dealership's stock stands, and the player is on foot beside it, at the nearest place by its driver's door that leads out of the garage. On foot, on the terrace, the balcony and the yard too, they are as away as in the garage, and their own car's lamps with them. At any standing car, F gets in: it is the player's, put under them exactly where it stood, and drives straight out of the door, which is open by then. C sits in it and R revs it, as in a dealership. So a garage holds one car fewer than its bays while the player is out, and theirs with them while they're home. It lasts as long as the page.

- **A car put anywhere is fitted** (`fitCar`, `homes/garage.ts`), never set where another stood: a menu's swap moves the new car no more than clears the walls and the cars beside it, else to a free bay.
- **A door opens for who comes**: a car near it, quick or slow, a body at it, the car at hand behind it, and it stays open over a car in its line. It stops nothing itself, and is open before anything reaches it.
- **The chase camera keeps this side of a wall and under a raised door** (`clearTo`, `headroom`), so a car in a garage is still seen: a wall pulls it in, and a door only lowers it.

`?home=<id>` starts the drive on the road at a home's drive, facing it. `tools/home-film.mjs` films coming home and going out, played with the keys (`tools/home-play.mjs`).
