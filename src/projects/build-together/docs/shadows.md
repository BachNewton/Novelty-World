# The sun's shadow, in full

The reasoning and measurements behind Build Together's shadows (`scene/cascades.ts`, `scene/stage.ts`). The decisions themselves are in `scene/CLAUDE.md`; read this when changing the bias, the boxes, the tint maps or how the light moves.

## The bias, for hard edges

Each pixel makes one unfiltered comparison with each shadow map it lies in, so the bias is set for hard edges, where any excess shows, by which way each face is turned, since the maps hold only the faces turned from the sun (the models are closed).

- **A face turned to the sun** never meets itself in the map, only what stands behind it, so its depth is pushed a texel and a half away from the sun. A texel's depth is taken at its middle, which on the foot of a wall can lie that far past where the wall meets the floor; pushed less, a lit sliver opens between every stud, brick and foot and the shadow it casts, which on bricks this plain is half their relief.
- **A face turned away, or so nearly edge-on** (its cosine to the sun under a quarter) that the face behind it is a hair away, meets itself in the map, and is pulled toward the sun by a texel and two for each unit its depth falls across a texel, so the facets of a round stud, which the light shades smoothly as they turn from the sun, never speckle.
- **Which way a face is turned is the triangle's own**, not the smooth normal it is shaded by: the map holds triangles.
- **A push along the surface of one texel stays**, for the same facets.
- Both are in texels of the map looked up, so every level of detail is set alike.

## The boxes

Three boxes nested round the player, 8, 25 and 80 units across, each with its own shadow map 2048 texels wide. In first person the smallest makes a texel at the feet about two pixels of a 1440-tall screen; each next box is about three times as wide, so a texel stays within one to three pixels as the distance grows; the largest keeps shadows at full strength 30 units out, and then fades them out. Across the outer quarter of each box a pixel blends into the next (the last into no shadow), so within that band an edge's stair-steps pass from one size to the next.

**What they cost**: three walks of the scene for the shadow. In first person about 43 draws and 22 thousand triangles, where one map drew 16 and 10 thousand.

**Why not three's own cascaded shadows.** They cut the view into slices by depth instead: their boxes turn and slide with every look, their last slice ends the shadows at a fixed depth from the camera, which a high Design camera's ground lies past unless every slice is stretched to reach it, and their blend between slices narrows to a sliver near the player. To turn without changing size, each slice's box is as wide as the diagonal of its far end, nearly three times its depth on a 16:9 screen with this game's 70° view and more on an ultrawide, where a box round the player reaching as far is twice it.

**Whole texels.** Each box moves in whole texels of its own across the sun's own frame, so every stair-step of an edge stays on the same texels from frame to frame; a box moved by fractions of a texel re-cuts every edge each frame, and hard edges crawl and shimmer as the player walks. What a whole-texel step still moves is where a box's blend begins, by one texel, one level in 8 bits on a few pixels.

**The light in steps.** A light turned every frame re-cuts every edge every frame, so it turns once a second (`LIGHT_STEP_MS`), by the wall clock so everyone's turns together, and every shadow holds still between. A step moves the sun 0.2° (the moon, crossing in six minutes, 0.5°): frames within a step are the same pixel for pixel, and a step with the sun low at dusk moves about one pixel in a hundred, all of them along shadow edges, by a pixel or two: a tick, not a crawl.

## Light through glass

Each shadow box has a second map beside its depth map, its tint map, drawn from the same camera at the same size so its texels lie on the depth map's, of only the see-through bricks (on a layer of their own, which the depth maps never see, so to the depth maps light passes them).

- **Each texel holds the product of the colours of every see-through brick its ray passes through**, each once, on the face where the ray leaves it, so light through red glass and then blue is both; and the depth where the ray first enters one. Colours multiply and depths take the least, whatever order the bricks come in, so the pass needs no sorting and no depth test.
- **A point deeper than that entry takes their colour**; a point in front takes full light; and the depth map's shadow multiplies it, so nothing solid lets tinted light through, glass over a solid brick or a solid brick over glass alike. The entry rather than the exit counts, so what stands inside a see-through brick's box (the studs of the brick under it) is behind it.
- **A see-through brick's own faces would meet their own entry**, so they take no tint, only the shadows of what is solid; glass behind glass is not tinted by the glass in front's light (it is seen through it, which mixes the two colours anyway).
- **The tint is looked up where the depth is**, with the same push for which way the face is turned, nearest-texel, so its edges are as hard as the shadows' and meet them texel for texel along a window's frame.
- **A box holds its tint map only while the setting is on and see-through bricks are in the box** (by their meshes' bounds, across the sun's frame), and five seconds after the last leaves it, so walking along a box's edge with glass just past it doesn't allocate and free the map over and over; otherwise the map is a single texel, neither drawn nor costing memory.
- **Memory**: a map held is 2048 half-float texels square in four channels, 32 MB. So no glass near, or the setting off, costs nothing, glass near the player only in the largest box 32 MB, and glass in all three 96 MB (each depth map's own target, its depth and the colour three gives it, is as large again).
- **Draws**: each map held is one more walk of the scene, of only the see-through layer: among a house with nine windows, a wall of twelve see-through bricks and a few stacks, 7 to 10 draws and 13 to 15 thousand triangles more a frame.
- **Taking a map up resizes its texture, which builds no shader**; the tint pass's own pipeline is built the first time any see-through brick is drawn into a map, a one-off stutter as the first glass comes near, as the first solid brick's shadow pass is.
- **A resized map is a new texture, so everything that looks it up is bound to it again that frame.** Three rebinds a material's textures only when it refreshes the material in full, and one without nodes of its own (the solid bricks', the figures') it refreshes in full only when something it is drawn with changes, the size of a shadow map among them, which it reads from the light's `shadow.mapSize`. The tint maps are sized behind it, so each frame one is taken up or freed counts in the sun's own `shadow.mapSize`, which nothing else reads (the sun's shadow is the boxes'). Without it, a still brick keeps drawing with the texture the resize destroyed, which WebGPU refuses every frame: the view freezes. `tools/glass-transitions.mjs` walks every way a map changes, headless on WebGPU, and reports any such error.
