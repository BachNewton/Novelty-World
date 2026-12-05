# Lighting

The direction the game's light is going, and the order it is built in. The day and night cycle is built and decided (the project's `CLAUDE.md`, under Light); everything after it here is planned, not built, and each step is settled when it is picked up.

## The direction

The bricks are visually simple, so the game's beauty comes from light and shading, the way a block game's shader packs bring a world of plain blocks to life. Light is built one effect at a time, and each effect beyond the cycle has its own switch in the Graphics menu, so a phone can turn it off and keep the game playable.

## Decided and built: the day and night cycle

- **One time for everyone, from the wall clock.** Every player in every world sees the same time of day and the same moon, worked out from the clock, so nothing is sent between players; devices' clocks differ by seconds at most.
- **A twenty-minute day**: fourteen minutes of day and six of night, with dawn and dusk across the horizon.
- **The moon's phases** run over eight nights, from the clock too. The phase sets how bright the night is, a full moon the brightest and a new moon the darkest: a moonlit night where lamps will matter, with builds still seen. The owner tunes both ends by eye from stills, from the named constants at the top of `time-of-day.ts`.
- **No player controls time.** `?time=` and `?moon=` in the address hold a moment still for tools and for judging the look.

## Planned, in order

1. **Sky light in a grid**, worked out in a worker: how much of the sky each cell round the player sees, so interiors, overhangs and the spaces between tall builds darken. It scales the sky's fill, which is one light today (`scene/stage.ts`), so it slots in as a per-pixel factor on that light alone, leaving the sun's or moon's shadows as they are.
2. **Glowing bricks feeding lamp light into the grid**: a glowing brick (`glowing-bricks.md`) is a light source in the same grid, spread through the cells as the sky light is, so a lamp lights the room it is in and night is where it shows. It adds to the light beside the sky's fill, coloured by the brick.
3. **More effects, each behind its own switch**, chosen one at a time by what the world most needs once the grid is in: the owner picks each from stills.

## Not yet decided

- How big the grid's cells are and how far round the player it reaches, which sets its memory and the worker's time.
- How the grid updates as bricks are placed and removed: a cell's change spreading only as far as its light can reach.
- How a phone that switches the grid off is lit: the plain sky fill as today.
