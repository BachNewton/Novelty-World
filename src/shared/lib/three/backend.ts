/**
 * Whether a `WebGPURenderer` should skip WebGPU and draw on its WebGL 2 backend from the start: by choice, with
 * `?webgl` in the address, or in a browser where trying WebGPU breaks 3D for the page.
 */
export function forceWebGL(): boolean {
  return new URLSearchParams(window.location.search).has("webgl") || webGPUBreaksWebGL();
}

// Edge on Xbox: merely trying WebGPU leaves the site with no WebGL 2 context either (getContext returns null), and
// it stays that way until Edge is quit, so the fallback three.js makes after WebGPU fails can never succeed there.
function webGPUBreaksWebGL(): boolean {
  return navigator.userAgent.includes("Xbox");
}
