import { describe, expect, it } from "vitest";
import { PRESENCE_INTERVAL_MS, type Presence } from "../protocol";
import { PLAYBACK_DELAY_MS, PresenceTimeline } from "./presence-timeline";

const STANDING: Presence = {
  mode: "play",
  character: "character-a",
  position: { x: 0, y: 0, z: 0 },
  facing: 0,
  gait: "idle",
  grounded: true,
  look: { yaw: 0, pitch: 0 },
  aim: null,
  ghost: null,
  carry: null,
};

const at = (z: number, gait: Presence["gait"] = "walk"): Presence => ({ ...STANDING, position: { x: 0, y: 0, z }, gait });

interface Sent {
  presence: Presence;
  sentAt: number;
  heardAt: number;
}

/** The z drawn on each 60 Hz frame from `from` to `to` ms on the watcher's clock, each presence heard as it arrives. */
function drawn(timeline: PresenceTimeline, sent: Sent[], from: number, to: number): number[] {
  const arriving = [...sent].sort((a, b) => a.heardAt - b.heardAt);
  const zs: number[] = [];
  for (let now = from; now < to; now += 1000 / 60) {
    while (arriving.length > 0 && arriving[0].heardAt <= now) {
      const { presence, sentAt, heardAt } = arriving[0];
      timeline.hear(presence, sentAt, heardAt);
      arriving.shift();
    }
    const presence = timeline.sample(now);
    if (presence === null) throw new Error("nothing drawn");
    zs.push(presence.position.z);
  }
  return zs;
}

describe("a remote player drawn from their presences", () => {
  it("walks at a steady pace however unevenly the presences arrive", () => {
    // The walker's clock is 5 s behind the watcher's; each presence takes 30 to 70 ms on the way, in no order of size.
    const delays = [30, 70, 45, 30, 65, 40, 30, 55, 70, 35];
    const speed = 2 / 1000; // studs a ms
    const sent = Array.from({ length: 60 }, (_, i) => {
      const sentAt = i * PRESENCE_INTERVAL_MS;
      return { presence: at(sentAt * speed), sentAt, heardAt: 5000 + sentAt + delays[i % delays.length] };
    });
    const zs = drawn(new PresenceTimeline(), sent, 5030, 7800).slice(20);
    const steps = zs.slice(1).map((z, i) => z - zs[i]);
    for (const step of steps) expect(step).toBeCloseTo((speed * 1000) / 60, 6);
  });

  it("stands still through a quiet spell, and moves off only as the player did", () => {
    const timeline = new PresenceTimeline();
    // Every presence takes 40 ms, so the figure is drawn 40 ms and the delay behind the stamps.
    const behind = 40 + PLAYBACK_DELAY_MS;
    // Nothing for two seconds while they stand, then they walk a stud in each send.
    const sent = [0, 2000, 2000 + PRESENCE_INTERVAL_MS].map((sentAt, i) => ({ presence: at(i, i === 0 ? "idle" : "walk"), sentAt, heardAt: sentAt + 40 }));
    for (const z of drawn(timeline, sent, 40, 2000 - PRESENCE_INTERVAL_MS + behind)) expect(z).toBe(0);
    expect(timeline.sample(2000 + behind)?.position.z).toBe(1);
  });

  it("goes at once across a jump, and plays each presence's gait", () => {
    const timeline = new PresenceTimeline();
    timeline.hear(at(0, "sprint"), 0, 40);
    expect(timeline.sample(40)?.gait).toBe("sprint");
    timeline.hear({ ...at(500, "idle"), mode: "design" }, PRESENCE_INTERVAL_MS, 40 + PRESENCE_INTERVAL_MS);
    expect(timeline.sample(41 + PRESENCE_INTERVAL_MS)).toMatchObject({ mode: "design", position: { z: 500 }, gait: "idle" });
  });
});
