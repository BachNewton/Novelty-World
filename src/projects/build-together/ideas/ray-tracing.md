# Ray-traced lighting

An idea for later, not decided: lighting the world by tracing rays through it, as an optional top tier of the graphics settings for desktop graphics cards. It follows the baked light grid in `lighting.md` and builds on it; nothing here is scheduled.

## Why it is within reach here

General ray tracing tests rays against millions of arbitrary triangles through a search structure rebuilt as things move. Build Together's bricks fill grid cells, so a ray can step through the grid cell by cell (a 3D DDA) and ask only whether a cell is solid. This is how voxel games such as Teardown, and the ray-traced Minecraft shader packs, light their worlds: through a voxel copy of the world, not its triangles. Studs and slopes don't fill cells exactly, which doesn't matter for light bouncing round a room.

## The platform's limit

A browser can't reach a graphics card's ray-tracing hardware. Native games use an RTX card's RT cores through DirectX's DXR or Vulkan's ray tracing; WebGPU, which three.js draws through, exposes no ray tracing at all, since it offers only what works on every vendor's hardware, phones included. Rays here are traced in ordinary compute shaders. A strong card still helps through its raw compute, but its RT cores sit idle.

## How it would be built

1. **The world as solid or empty cells on the GPU**, kept only round the player, sparse, and updated as bricks change. The baked light grid needs the same data, so building it first is half of this.
2. **A compute pass tracing rays through those cells** for:
   - the sun's light with accurate soft shadows
   - sky light reaching into rooms
   - light bouncing off coloured walls, so a red wall tints the floor beside it
   - glowing bricks lighting what's round them
   - glass tinting the light through it

   It would be traced at a low resolution and spread over frames to keep its cost down.
3. **Noise removal.** A few rays a pixel look grainy, so results are averaged across frames and smoothed. This is the hard part: done badly it smears as things move, lags behind a placed brick, or flickers. Most of the effort of real-time ray tracing goes here.
4. **A graphics setting.** It would be an "ultra" lighting tier, off by default, for desktop cards. Every other device keeps the baked grid, which looks similar for far less.

## Questions to settle when it is picked up

- What the baked grid still lacks, judged from the owner's screenshots, that rays would add. That is the case for building this at all.
- The grid's resolution: per stud and plate, or coarser for light.
- How far rays reach, and how the traced region follows the player within the view distance.
- How many frames light may take to settle after a change, and whether a placed brick's light should be immediate.
- Whether WebGPU gains hardware ray tracing before this is picked up, which would change the approach.
