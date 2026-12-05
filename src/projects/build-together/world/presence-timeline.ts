import { PLATE, STUD } from "../building/grid";
import { angleBetween } from "../body/look";
import { PRESENCE_INTERVAL_MS, type Point3, type Presence } from "../protocol";

/**
 * Another player as their figure is drawn, pure: their presences placed on a timeline by when they were so (the
 * stamp of their own frame), and played back a short delay behind, blending between the two around that moment. A
 * steady walk is so drawn at a steady pace however unevenly its presences arrive, and each presence's gait plays
 * as its player moved. Easing toward the latest presence instead surges after each one and stalls before the next.
 *
 * The two clocks differ by an unknown amount, so playback runs by the quickest trip among the last two seconds'
 * presences (each one's arrival on this clock less its stamp on theirs, which holds the clocks' difference and the
 * shortest time on the way): a figure is drawn that long, and the delay more, behind this clock. The quickest of
 * many trips holds steady while the network does, and a route that has slowed for good is learnt as the quick
 * trips before it pass out of the window.
 */

/** How far behind its player a figure is drawn, past the quickest trip: two sends, which a presence held up on the way nearly always arrives within. */
export const PLAYBACK_DELAY_MS = 2 * PRESENCE_INTERVAL_MS;
/** How many presences' trips the quickest is taken from: two seconds' worth. */
const TRIPS_KEPT = 40;
/** A move this far between two presences, in world units, is a jump across the world (a switch of mode): it goes at once. */
const JUMP = 8;
/** The most presences held: a second's, far more than the delay needs. */
const MOST_HELD = 20;

interface Snapshot {
  /** When the player was so, on their clock (ms). */
  at: number;
  presence: Presence;
}

function worldDistance(a: Point3, b: Point3): number {
  return Math.hypot((a.x - b.x) * STUD, (a.y - b.y) * PLATE, (a.z - b.z) * STUD);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class PresenceTimeline {
  private snapshots: Snapshot[] = [];
  private readonly trips: number[] = [];
  /** The quickest of `trips`; null before the first presence. */
  private trip: number | null = null;

  /** A presence their frame at `sentAt` (their clock) was in, which arrived at `heardAt` (this clock). An old or repeated one is ignored. */
  hear(presence: Presence, sentAt: number, heardAt: number): void {
    const last = this.snapshots.at(-1);
    if (last !== undefined && sentAt <= last.at) return;
    this.trips.push(heardAt - sentAt);
    if (this.trips.length > TRIPS_KEPT) this.trips.shift();
    this.trip = Math.min(...this.trips);
    if (last !== undefined && (presence.mode !== last.presence.mode || worldDistance(last.presence.position, presence.position) > JUMP)) {
      this.snapshots = [];
    } else if (last !== undefined && sentAt - last.at > 2 * PRESENCE_INTERVAL_MS) {
      // Presence is sent only when it changes: after a quiet spell, the player was where they last said until a send before this.
      this.snapshots.push({ at: sentAt - PRESENCE_INTERVAL_MS, presence: last.presence });
    }
    this.snapshots.push({ at: sentAt, presence });
    if (this.snapshots.length > MOST_HELD) this.snapshots.splice(0, this.snapshots.length - MOST_HELD);
  }

  /** The player as drawn at `now` on this clock; null before their first presence. */
  sample(now: number): Presence | null {
    if (this.trip === null) return null;
    const playAt = now - this.trip - PLAYBACK_DELAY_MS;
    while (this.snapshots.length > 1 && this.snapshots[1].at <= playAt) this.snapshots.shift();
    const from = this.snapshots[0];
    const to = this.snapshots.at(1);
    if (to === undefined || playAt <= from.at) return from.presence;
    const t = (playAt - from.at) / (to.at - from.at);
    const a = from.presence;
    const b = to.presence;
    return {
      ...a,
      position: { x: lerp(a.position.x, b.position.x, t), y: lerp(a.position.y, b.position.y, t), z: lerp(a.position.z, b.position.z, t) },
      facing: a.facing + angleBetween(a.facing, b.facing) * t,
      // Between two presences standing, a rise is a step up.
      grounded: a.grounded && b.grounded,
      look: { yaw: a.look.yaw + angleBetween(a.look.yaw, b.look.yaw) * t, pitch: lerp(a.look.pitch, b.look.pitch, t) },
    };
  }
}
