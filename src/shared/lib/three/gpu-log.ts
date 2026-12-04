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

/** Sends the log to the site with `reason`, answering with the report's number. */
export async function sendGpuReport(reason: string): Promise<number> {
  const response = await fetch("/api/gpu-report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      reason,
      screen: { width: window.innerWidth, height: window.innerHeight, pixelRatio: window.devicePixelRatio },
      webgpu: "gpu" in navigator,
      events: gpuLog(),
    }),
  });
  const body = (await response.json()) as { id?: number; error?: string };
  if (!response.ok || body.id === undefined) throw new Error(`the GPU report wasn't kept: ${body.error ?? response.statusText}`);
  return body.id;
}
