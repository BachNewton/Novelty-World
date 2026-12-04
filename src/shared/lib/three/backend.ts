import type { WebGPURenderer } from "three/webgpu";
import { recordGpuEvent, sendGpuReport, type UserAgentData } from "./gpu-log";

/**
 * Whether a `WebGPURenderer` should skip WebGPU and draw on its WebGL 2 backend from the start: by choice, with
 * `?webgl` in the address, or on an Xbox.
 */
export async function forceWebGL(): Promise<boolean> {
  return new URLSearchParams(window.location.search).has("webgl") || (await onXbox());
}

let xbox: Promise<boolean> | null = null;

// Edge on Xbox offers WebGPU, which Microsoft doesn't support there and which half works: what it draws can't be
// read back off its canvas, and a page's third WebGPU device takes the graphics down, after which Edge refuses the
// site WebGL too until it is quit. three.js's fallback only covers a browser with no WebGPU, so this one is told
// apart: its user agent is a Windows PC's, and only the client hints' model says Xbox.
export function onXbox(): Promise<boolean> {
  const { userAgentData } = navigator as Navigator & { userAgentData?: UserAgentData };
  xbox ??= (userAgentData?.getHighEntropyValues(["model"]) ?? Promise.resolve({ model: "no client hints" })).then((hints) => {
    const xbox = hints.model === "Xbox";
    recordGpuEvent("Backend choice", "started", `model ${JSON.stringify(hints.model)}: ${xbox ? "WebGL 2" : "WebGPU first"}`);
    return xbox;
  });
  return xbox;
}

/** How many renderers this page load has started, for the GPU log. */
let startedHere = 0;

/** Renderers being disposed, whose context is let go on purpose rather than lost. */
const disposing = new WeakSet<WebGPURenderer>();

/**
 * Starts `renderer`, named `name` for the GPU log, which records it starting, its WebGL context lost or restored,
 * and the reason the browser gives for refusing one. A loss or a failed start sends the log to the site, and a failed
 * start says the browser's reason and the report's number, where three.js alone fails on a null context.
 */
export async function startRenderer(renderer: WebGPURenderer, name: string): Promise<void> {
  const canvas = renderer.domElement;
  // Filled by the browser's event during `init`, which TypeScript can't see from here.
  const creation: { refusal?: string } = {};
  canvas.addEventListener("webglcontextcreationerror", (event) => {
    creation.refusal = (event instanceof WebGLContextEvent && event.statusMessage) || "no reason given";
  });
  canvas.addEventListener("webglcontextlost", (event) => {
    if (disposing.has(renderer)) return;
    recordGpuEvent(name, "lost", (event instanceof WebGLContextEvent && event.statusMessage) || "no reason given");
    sendGpuReport(`${name}: WebGL context lost`).catch((error: unknown) => console.error(error));
  });
  canvas.addEventListener("webglcontextrestored", () => recordGpuEvent(name, "restored", ""));

  try {
    await renderer.init();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const { refusal } = creation;
    const reason = refusal === undefined ? message : `the browser refused WebGL 2: ${refusal}`;
    recordGpuEvent(name, refusal === undefined ? "failed" : "refused", reason);
    const report = await sendGpuReport(`${name}: ${reason}`).then(
      (id) => `report ${id} sent`,
      (sendError: unknown) => (sendError instanceof Error ? sendError.message : String(sendError)),
    );
    throw new Error(`${name} couldn't start 3D (${reason}; ${report})`, { cause: error });
  }
  startedHere += 1;
  const backend = "isWebGPUBackend" in renderer.backend ? "WebGPU" : "WebGL 2";
  recordGpuEvent(name, "started", `${backend}, renderer ${startedHere} of this page load, canvas ${canvas.width}×${canvas.height}`);
}

/** Disposes a renderer `startRenderer` started: three.js lets its WebGL context go, which is no loss to report. */
export function disposeRenderer(renderer: WebGPURenderer): void {
  disposing.add(renderer);
  renderer.dispose();
}
