# Recolouring placed bricks

An idea for later, not yet decided.

A brick keeps the colour it was placed in: changing it means removing it and placing it again, which the no-floating rule refuses for any brick holding others up. Recolouring would paint a placed brick in the colour held, where it stands.

The likely shape, in both modes:

- **A key, the eyedropper's opposite.** The eyedropper takes a brick's colour into the hand; R would give the brick aimed at the colour in hand, in Play and Design alike (R is free; a pad's RB does nothing in Play). As the eraser lights the brick it would remove, the brick under aim would show the colour it is about to take.
- **A tool in Design's panel**, beside place, erase and paint: click a brick to recolour it, or drag across bricks to recolour each one the stroke crosses, a whole wall in one sweep.
- **Not the ground's brush.** The brush paints the ground through any brick in the way, which is what makes painting under a build easy; it can't also paint bricks without losing that.

A recolour is a change of its own, ordered by the server as every change is, with the last one winning. Done as a removal and a placement it would trip the no-floating rule and show other players the brick vanishing for a moment, so the world's change log, its database function and the sync each gain a recolour beside placing, removing and painting the ground. History and undo (`history-and-undo.md`) would treat it like any other change.
