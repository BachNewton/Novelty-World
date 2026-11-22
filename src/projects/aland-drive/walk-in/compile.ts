import type { Object3D, PerspectiveCamera, Scene, WebGPURenderer } from "three/webgpu";

/** Compiles what's under `holding` for the world's scene, every part of it whether or not the camera sees it now, so it compiles nothing when it joins. */
export async function compileWhole(renderer: WebGPURenderer, holding: Object3D, camera: PerspectiveCamera, scene: Scene) {
  const culled: Object3D[] = [];
  holding.traverse((part) => {
    if (part.frustumCulled) culled.push(part);
    part.frustumCulled = false;
  });
  await renderer.compileAsync(holding, camera, scene);
  for (const part of culled) part.frustumCulled = true;
}
