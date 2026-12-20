// The crossing film's camera feel (graphics upgrade): what makes the timeline's
// camera read as a camera on a ship rather than a point on a rail. Three layers,
// all pure functions of the film's time (render(t) stays a pure function of t,
// so a seek or the pre-roll draws exactly the frame the film will):
//
//   - handheld: a slow, breathing drift, larger on the wide shots, small on the
//     close-ups of his face and the Wayglass (where a shake would read as a fault);
//   - the bow's slam: a short jolt when she stops falling into a trough (the
//     pitch rate turning from down to up), stronger in a storm;
//   - thunder: a rumble shortly after each lightning strike.
//
// The result is an offset in the camera's own frame (right, up, forward, metres)
// and small turns (yaw, pitch, roll, radians), applied after the camera aims at its
// target, so the shot's framing is kept and only its feel changes.

import type { VoyageShotName } from "./voyage.ts";

export type CameraFeel = { right: number; up: number; forward: number; yaw: number; pitch: number; roll: number };

/** Per shot: how far the handheld drift moves (m) and turns (rad). */
export const HANDHELD: Record<VoyageShotName, { move: number; turn: number }> = {
  establishing: { move: 0.06, turn: 0.0035 },
  hull: { move: 0.05, turn: 0.008 },
  lantern: { move: 0.012, turn: 0.0025 },
  wayglass: { move: 0.015, turn: 0.003 },
  reveal: { move: 0.04, turn: 0.005 },
};

/** How long after a strike its thunder shakes the camera (s), and how fast the rumble dies away (1/s). */
export const THUNDER = { delay: 0.45, decay: 2.6, move: 0.035, turn: 0.006 } as const;

/**
 * Smooth noise, about -1 to 1: incommensurate sines, so it never visibly repeats within a film. `seed` picks
 * an independent channel.
 */
export function wobble(t: number, seed: number) {
  const s = seed * 1.618;
  return (Math.sin(t * 1.13 + s * 3.1) * 0.5 + Math.sin(t * 2.37 + s * 5.7) * 0.3 + Math.sin(t * 4.11 + s * 1.9) * 0.2);
}

/** A fast, rough shake, about -1 to 1 (for a jolt: the slam, the thunder). */
export function judder(t: number, seed: number) {
  const s = seed * 2.414;
  return Math.sin(t * 31 + s) * 0.55 + Math.sin(t * 47.3 + s * 3.3) * 0.3 + Math.sin(t * 13.7 + s * 7.1) * 0.15;
}

/** The bow's slam reads the pitch at `t`, `t - SLAM_STEP`, ... (SLAM_SAMPLES instants in all). */
export const SLAM_STEP = 0.06;
export const SLAM_SAMPLES = 7;

/**
 * The bow's slam, 0 - 1, from the ship's pitch (radians, bow up positive) sampled at `t`, `t - SLAM_STEP`, ...:
 * the moment her bow stops falling and is thrown up again, held for a short ring. Past instants, not state, so the
 * frame at `t` is the same however it was reached.
 */
export function bowSlam(pitch: readonly number[], storm: number) {
  const h = SLAM_STEP;
  let slam = 0;
  for (let j = 0; j + 2 < Math.min(pitch.length, SLAM_SAMPLES); j++) {
    // The pitch's acceleration: positive when a fall is being stopped.
    const accel = (pitch[j] - 2 * pitch[j + 1] + pitch[j + 2]) / (h * h);
    // Measured on the seven crossings: the pitch's acceleration peaks at 0.2 rad/s² on a calm sea and 1 in a storm,
    // its 90th percentile at 0.04 - 0.13. Only the hardest falls slam.
    const hit = Math.max(0, accel - 0.18) * 2.2 * (0.5 + storm);
    slam = Math.max(slam, Math.min(1, hit) * Math.exp(-j * h * 9));
  }
  return slam;
}

/** The thunder's rumble at `t`, 0 - 1: after each strike, a delayed jolt that rolls away. */
export function thunderAt(strikes: readonly number[], t: number) {
  let rumble = 0;
  for (const s of strikes) {
    const since = t - s - THUNDER.delay;
    if (since >= 0) rumble = Math.max(rumble, Math.exp(-since * THUNDER.decay) * Math.min(1, since * 12));
  }
  return rumble;
}

/**
 * The camera's feel at `t` in the shot `shot`: handheld drift, the bow's slam (`slam`, from bowSlam) and the
 * thunder after `strikes`. `storm` (0 - 1) roughens the drift. Writes into `out` (a frame allocates nothing).
 */
export function cameraFeel(t: number, shot: VoyageShotName, o: { storm: number; strikes: readonly number[]; slam: number }, out: CameraFeel): CameraFeel {
  const hand = HANDHELD[shot];
  const rough = 1 + o.storm * 0.8;
  const move = hand.move * rough, turn = hand.turn * rough;
  // The close shots keep their framing: the jolts there are a third as large.
  const close = shot === "lantern" || shot === "wayglass" ? 0.35 : 1;
  const rumble = thunderAt(o.strikes, t) * close;
  const slam = o.slam * close;
  const jolt = slam * 0.05 + rumble * THUNDER.move;
  const twist = slam * 0.006 + rumble * THUNDER.turn;
  out.right = wobble(t * 0.9, 1) * move + judder(t, 1) * jolt;
  out.up = wobble(t * 0.8, 2) * move * 0.8 + judder(t, 2) * jolt * 1.4;
  out.forward = wobble(t * 0.6, 3) * move * 0.5;
  out.yaw = wobble(t * 0.7, 4) * turn + judder(t, 4) * twist * 0.5;
  out.pitch = wobble(t * 0.75, 5) * turn * 0.8 + judder(t, 5) * twist;
  out.roll = wobble(t * 0.55, 6) * turn * 1.2 + judder(t, 6) * twist * 0.8;
  return out;
}
