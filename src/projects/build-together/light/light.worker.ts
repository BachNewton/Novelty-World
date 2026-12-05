import { LightWorld } from "./light-world";
import type { LightReply, LightRequest } from "./messages";

/*
 * The light grid, off the main thread: each request is applied in turn, and the
 * chunks it relit go back as transferred arrays.
 */

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<LightRequest>) => void) | null;
  postMessage: (message: LightReply, transfer?: Transferable[]) => void;
};

const world = new LightWorld();

scope.onmessage = ({ data }) => {
  const reply = world.apply(data);
  scope.postMessage(
    reply,
    reply.lit.map((chunk) => chunk.light.buffer),
  );
};
