import type { LightReply, LightRequest } from "./messages";

/**
 * The light worker as the main thread uses it: requests go in the order they are made, and every reply comes
 * back to the listener in the same order. A worker that fails fails loudly.
 */
export class LightBaker {
  private readonly worker = new Worker(new URL("./light.worker.ts", import.meta.url), { type: "module" });

  constructor(onLight: (reply: LightReply) => void) {
    this.worker.onmessage = ({ data }: MessageEvent<LightReply>) => {
      onLight(data);
    };
    this.worker.onerror = (event) => {
      throw new Error(`The light worker failed: ${event.message} (${event.filename}:${event.lineno})`);
    };
  }

  send(request: LightRequest): void {
    this.worker.postMessage(request);
  }

  dispose(): void {
    this.worker.terminate();
  }
}
