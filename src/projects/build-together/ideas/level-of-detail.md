# Level of detail

An idea for later, not yet decided. The game draws every brick with the kit's high-detail models, as the owner chose.

Kenney ships every shape in each style twice: high detail, and low detail with about 40% fewer triangles, mostly studs with fewer sides. In the round style, a 2×4 brick is 324 triangles high and 188 low, and a 4×8 plate 1,236 and 716. The low-detail models are in `kenney_brick-kit.zip` as `round-lq-<shape>.glb`, and are not in the repo.

When a large world shows that drawing costs too much, far bricks could switch:

- **To the low-detail models**, which look the same from a distance, for about 40% fewer triangles.
- **To a brick without studs**, a plain block of a dozen triangles, for far more, at a distance where studs are a pixel or less. This changes how a distant build looks, so the owner sees it before it goes in.

Questions to settle when it is picked up: the distances, measured by triangles drawn and not by frame time; whether a brick's switch shows as a pop, and whether that matters at the distance chosen; and how it fits with drawing bricks instanced by region.
