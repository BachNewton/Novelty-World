# Restyling placed bricks

An idea for later, not yet decided.

A brick keeps the colour and the material (solid, see-through, glowing) it was placed in: changing either means removing it and placing it again, which the no-floating rule refuses for any brick holding others up. Restyling would give a placed brick the colour and material held, where it stands: a wall turned to glass, a window made a lamp, a tower repainted.

The likely shape, in both modes:

- **A key, the eyedropper's opposite.** The eyedropper takes a brick's colour and material into the hand; R would give the brick aimed at the colour and material in hand, in Play and Design alike (R is free; a pad's RB does nothing in Play). As the eraser lights the brick it would remove, the brick under aim would show the style it is about to take.
- **A tool in Design's panel**, beside place, erase and paint: click a brick to restyle it, or drag across bricks to restyle each one the stroke crosses, a whole wall in one sweep.
- **Not the ground's brush.** The brush paints the ground through any brick in the way, which is what makes painting under a build easy; it can't also paint bricks without losing that.

Open: whether colour and material always go together, or a restyle can change one and keep the other (repaint a lamp without making it solid, glaze a wall in its own colour).

A restyle is a change of its own, ordered by the server as every change is, with the last one winning. Done as a removal and a placement it would trip the no-floating rule and show other players the brick vanishing for a moment, so the world's change log, its database function and the sync each gain a restyle beside placing, removing and painting the ground. A material change also changes the light the brick gives or lets through, which the light engine takes as it takes a brick removed and placed. History and undo (`history-and-undo.md`) would treat it like any other change.
