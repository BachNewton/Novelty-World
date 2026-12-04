import { appStorage } from "@/shared/lib/storage";

/**
 * What the page's renderers went through: each one started, a WebGL context lost or restored, the browser refusing
 * one. Kept in this browser across reloads, so what came before a failure can still be read after it, and sent to
 * the site (`/api/gpu-report`, the `gpu_reports` table) when something goes wrong, so a failure on a console or a
 * phone can be read without anyone copying it off the screen.
 */

export interface GpuEvent {
  at: string;
  page: string;
  renderer: string;
  kind: "started" | "lost" | "restored" | "refused" | "failed";
  detail: string;
}

const KEY = "gpu-log";
const KEEP = 40;

export function gpuLog(): GpuEvent[] {
  return appStorage.get<GpuEvent[]>(KEY) ?? [];
}

export function recordGpuEvent(renderer: string, kind: GpuEvent["kind"], detail: string): void {
  const event: GpuEvent = { at: new Date().toISOString(), page: window.location.pathname, renderer, kind, detail };
  appStorage.set(KEY, [...gpuLog(), event].slice(-KEEP));
}

/** Sends the log to the site with `reason`, any `details`, and what the device says it is, answering with the report's number. */
export async function sendGpuReport(reason: string, details?: unknown): Promise<number> {
  const response = await fetch("/api/gpu-report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      reason,
      details,
      version: process.env.APP_VERSION,
      screen: { width: window.innerWidth, height: window.innerHeight, pixelRatio: window.devicePixelRatio },
      device: await deviceInfo(),
      events: gpuLog(),
    }),
  });
  const body = (await response.json()) as { id?: number; error?: string };
  if (!response.ok || body.id === undefined) throw new Error(`the GPU report wasn't kept: ${body.error ?? response.statusText}`);
  return body.id;
}

/** What a part of the device info said, or why it couldn't say. */
async function asked(question: () => unknown): Promise<unknown> {
  try {
    return await question();
  } catch (error) {
    return `couldn't ask: ${error instanceof Error ? error.message : String(error)}`;
  }
}

export interface UserAgentData {
  getHighEntropyValues(hints: string[]): Promise<Record<string, unknown>>;
}

interface WebGPUAdapter {
  info: { vendor: string; architecture: string; device: string; description: string };
}

/**
 * What the device says it is, beyond a user agent that can hide it (Edge on Xbox gives a Windows PC's): the user
 * agent's client hints, the WebGPU adapter and the WebGL renderer, each the GPU's own name where the browser tells it.
 */
async function deviceInfo(): Promise<Record<string, unknown>> {
  const { userAgentData } = navigator as Navigator & { userAgentData?: UserAgentData };
  // The installed WebGPU typings declare `gpu` on every navigator and an adapter without `info`; browsers differ on both.
  const { gpu } = navigator as unknown as { gpu?: { requestAdapter(): Promise<WebGPUAdapter | null> } };
  return {
    userAgentHints: await asked(() =>
      userAgentData?.getHighEntropyValues(["platform", "platformVersion", "model", "architecture", "bitness", "formFactors", "fullVersionList"]) ?? "none",
    ),
    webgpuAdapter: await asked(async () => {
      if (gpu === undefined) return "no WebGPU";
      const adapter = await gpu.requestAdapter();
      if (adapter === null) return "no adapter";
      const { vendor, architecture, device, description } = adapter.info;
      return { vendor, architecture, device, description };
    }),
    webglRenderer: await asked(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      if (gl === null) return "no WebGL 2 context";
      const names = gl.getExtension("WEBGL_debug_renderer_info");
      const said = names === null ? { renderer: gl.getParameter(gl.RENDERER) as unknown } : { vendor: gl.getParameter(names.UNMASKED_VENDOR_WEBGL) as unknown, renderer: gl.getParameter(names.UNMASKED_RENDERER_WEBGL) as unknown };
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return said;
    }),
    cores: navigator.hardwareConcurrency,
  };
}
