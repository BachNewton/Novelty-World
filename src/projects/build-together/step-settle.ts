/**
 * A step drawn as a step, pure. The body steps up or down a ledge in one frame, as its collisions say; drawn that way,
 * the camera on it and its figure jolt. So what is drawn trails the body by a lag that eases to nothing over a
 * short settle, whatever the frame rate. Only a step is eased: a jump or a fall already moves smoothly, and a
 * camera or figure trailing those would feel floaty.
 */

/** The lag shrinks to about a third in this many seconds, and to a twentieth in three times as long. */
export const STEP_SETTLE = 0.05;

/** The lag below the body's height (above it, below 0) after a frame of `dt` seconds in which a step raised the body by `stepped` (lowered it, below 0). */
export function settled(lag: number, stepped: number, dt: number): number {
  return (lag - stepped) * Math.exp(-dt / STEP_SETTLE);
}
