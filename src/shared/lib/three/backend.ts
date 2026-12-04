/**
 * Whether a `WebGPURenderer` should skip WebGPU and draw on its WebGL 2 backend from the start: by choice, with
 * `?webgl` in the address, or on an Xbox.
 */
export async function forceWebGL(): Promise<boolean> {
  return new URLSearchParams(window.location.search).has("webgl") || (await onXbox());
}

interface UserAgentData {
  getHighEntropyValues(hints: string[]): Promise<{ model?: string }>;
}

let xbox: Promise<boolean> | null = null;

// Edge on Xbox offers WebGPU, which Microsoft doesn't support there and which half works: what it draws can't be
// read back off its canvas, and a page's third WebGPU device takes the graphics down, after which Edge refuses the
// site WebGL too until it is quit. three.js's fallback only covers a browser with no WebGPU, so this one is told
// apart: its user agent is a Windows PC's, and only the client hints' model says Xbox.
function onXbox(): Promise<boolean> {
  const { userAgentData } = navigator as Navigator & { userAgentData?: UserAgentData };
  xbox ??= userAgentData?.getHighEntropyValues(["model"]).then((hints) => hints.model === "Xbox") ?? Promise.resolve(false);
  return xbox;
}
