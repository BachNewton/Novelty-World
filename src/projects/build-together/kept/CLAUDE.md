# What this browser keeps

The player's hand, the graphics settings, the debug menu's switches and where the player was in each world, all kept in this browser only: another device starts afresh. The 18 characters are named here too.

## Kept, and read back with care

- **Every part is checked as it is read back**, and one missing, of an older shape or malformed falls back to its default alone, the rest kept.
- **A kept setting earns a test only where it has a rule beyond its type** (a range, steps, a migration); a new switch or field gets none, since its type makes forgetting it an error.

## The hand

- **What a player holds is theirs, not the world's**, kept once for every world beside their character: the hotbar, the slot held or the open hand, the colour, the material, the turn, and Design's tool and brush size.
- **Play mode's open hand.** Left of the hotbar's first slot stands an open hand: no brick is held, so no ghost follows the look and a left click and restyling do nothing, while removing and taking a brick's shape and colour still work, the eyedropper putting the brick it takes in hand. A player looking round a build needn't see a brick hanging wherever they look. Design mode's tools leave an open hand nothing to do, so it isn't offered there: going into Design takes up the brick last held, and coming back to Play opens the hand again.

## Where the player was in each world

- **This browser keeps where a player was in each world, by the world's id**: the mode, and in Play their feet, their look and the view, in Design its camera; so a world they come back to has them as they left it, and one they have never been to starts them as arriving does.
- **It is kept when it matters**, since it changes every frame: as they switch mode or view, as they leave the world, as the page is hidden or closed, and every five seconds while they play, so a crash loses little.
- **A spot built over while they were away is arriving's**: once the bricks have loaded, the body is lifted onto the top of what it is in.
- **A deleted world's place goes with it**, for the lobby that deleted it and for a player in it as it went.

## Graphics settings

- **They are the device's**, kept for every world, with the same defaults on every device: nothing is detected or set per device. They are in the menu's Graphics screen, a row each, and apply as they change, with no reload.
- **Coloured glass shadows**: a switch, on by default (what it does is in `scene/CLAUDE.md`).
- **Light from glowing bricks**: a switch, on by default. Off, glowing bricks still look lit but light nothing, and the light worker isn't running: the phone's escape hatch (`scene/CLAUDE.md`).
- **The view distance**: a slider from 40 studs (a chunk and a quarter: less, and a player's own street loads round them) to 320 (ten chunks, five times the bricks of the default), in steps of 20, which a pad's left and right take a press each and which reach the default of 140 exactly.
- Lighting effects, each with its own switch, will be more rows.

## The debug menu's switches

Kept for every world as the graphics settings are, all off to start on every device but the frame meter, which every 3D game here shows. The overlays themselves are in `scene/CLAUDE.md`.
