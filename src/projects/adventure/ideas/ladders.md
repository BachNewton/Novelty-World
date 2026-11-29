# Climbing ladders

An idea, deferred: nothing here is decided.

The Mini Forest's `forest/ladder` stands against its watchtower and lookout, and a player expects to climb it. Nothing in the game climbs: collision meets the ladder as a thin piece, so the towers can be reached only by a jump, and not at all from the ground.

## What makes it tricky

- **No climbing clip.** None of the characters' packs has an animation for climbing, so a climb would have to be made from what they have: a clip held or looped (`interact-*`, `pick-up`, the walk slowed), or a pose moved by code, as the jump supplies its own height while its clip holds a pose.
- **A climb isn't a walk.** The kinematic controller walks a slope up to `MAX_SLOPE`; a ladder is vertical. Climbing means a mode of its own: catching the ladder from in front of it, moving up and down it, and stepping off at the top onto what it leans against, or dropping off it.
- **Where a ladder joins.** As a way, a ladder is a climb whose foot is the ground and whose top is the platform it leans on: sockets at both ends, held up by what it leans against. The way builder would offer it like any climb.

## To settle

- How a climb looks without a clip of its own, judged in the running game.
- Whether a ladder is caught by walking into it, or by a button.
- Whether other things are climbed the same way (the town kit has none; a cliff never).
