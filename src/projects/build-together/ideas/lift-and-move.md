# Lifting and moving a section

Decided with the owner, not yet built. Design mode only: Play mode places one brick at a time.

A build is often made in sections, one on another. To change a section in the middle, the player lifts off everything above it as one piece, sets it aside, changes the middle, and puts the piece back on, the way bricks are unclipped and clipped back together.

## Decided

- **Grab a brick, take everything above it.** One click on a brick takes it, everything resting on it, everything resting on those, and so on up. A brick resting on both the piece and the bricks below it comes with the piece, since it sits above the brick grabbed. So does anything that would be left with nothing holding it up once the piece is gone: a brick hanging under the piece's edge goes with it rather than being cut off.
- **A move, never a carry.** The piece stays in the world while it is carried; a ghost of it shows where it would land. Dropping it moves it in one change the server applies whole, so no one ever sees it half moved, and nothing is lost if a connection drops mid-carry. Setting a piece aside is a move onto the ground, and putting it back is another move.
- **Nothing floats.** The piece lands only where it is held up as a single brick would be, on the ground or on other bricks, and its own bricks keep their connections to each other. Lifting it is checked as a removal is: if it would cut off any brick not in the piece, it is refused and those bricks flash red.
- **Others see it.** The carried piece's ghost travels on the relay as the single brick's does.
- **It turns as a brick does**, the whole piece round its own middle.

## Open

- **Copying**: the same tool dropping a copy and leaving the original in place, for builds that repeat. Cheap once moving works.
- **A box to pick a piece precisely**, if grabbing turns out not to be enough.
- How the tool is reached on each input (keyboard and mouse, controller), and how a large piece's ghost stays cheap to draw and send.
