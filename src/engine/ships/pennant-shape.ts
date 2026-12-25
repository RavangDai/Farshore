// The shape of the pennant at the masthead, a pure function of time: each strip
// of cloth turns through an angle that travels from the hoist to the fly, and
// the flag is laid out strip by strip along those angles, so it curls, snaps
// and droops but never stretches. No renderer here, so the tests can fly it.

import type { SailWind } from "./sail-cloth.ts";

const COLS = 34, ROWS = 6, STRIDE = COLS + 1;
/** Metres along the flag, up its hoist, and up its fly. */
export const PENNANT = { long: 3.5, hoist: 1.02, fly: 0.6 } as const;

/** Vertices along the flag and from its head to its foot, as `layPennant` writes them. */
export const PENNANT_GRID = { cols: COLS, rows: ROWS } as const;

/** The flag at `t`, from the staff's head (ship's axes: +x starboard, +z the bow), row by row into `P`. */
export function layPennant(P: Float32Array, t: number, wind: SailWind) {
  const w = Math.max(0.05, Math.min(1, wind.strength)), blow = Math.max(0, Math.min(1, wind.gust ?? 0));
  const force = Math.min(1, 0.22 + 0.7 * w + 0.25 * blow);
  // Out over her lee side and a little aft, veering. Her own way draws the wind ahead at the masthead, so the flag
  // stands well aft of where the sail fills (voyage.ts apparentWind); and the establishing shots look from downwind
  // of the sail, where a flag that flew with it would show them nothing but its end.
  const heading = -1.9 * wind.side + 0.11 * Math.sin(t * 0.61 + 0.8) + 0.05 * Math.sin(t * 1.7);
  // The folds' own clock runs at the wind's steady rate: a gust hurries them along a little, and never by more the
  // later in the film it comes.
  const run = t * (6.6 + 4.9 * w) + blow * 1.6, step = PENNANT.long / COLS;
  // A light air lets it hang; a gale holds it out and cracks its fly.
  const hang = 0.9 * (1 - force) ** 1.6 + 0.04, swing = 0.44 - 0.1 * force, snap = 0.1 + 0.14 * force + 0.14 * blow;
  for (let j = 0; j <= ROWS; j++) {
    const v = j / ROWS;
    let x = 0, y = 0, z = 0.03;
    for (let i = 0; i <= COLS; i++) {
      const u = i / COLS, k = (j * STRIDE + i) * 3;
      const tall = PENNANT.hoist + (PENNANT.fly - PENNANT.hoist) * u;
      P[k] = x;
      P[k + 1] = y - (PENNANT.hoist - tall) * 0.5 - v * tall;
      P[k + 2] = z;
      // The strip from here: how far the cloth has turned, the foot trailing the head so the folds lean.
      const grow = Math.min(1, u * 2.6), at = (u + 0.5 / COLS) * Math.PI * 2;
      const yaw = heading + grow * (swing * Math.sin(at * 1.3 - run - v * 0.8) + snap * (0.4 + u) * Math.sin(at * 2.9 - run * 1.9 - v * 1.7 + 0.7));
      const dip = hang * (0.55 + 0.45 * u) + 0.1 * grow * Math.sin(at * 1.1 - run * 0.8 + 1.9 + v * 0.6);
      const level = Math.cos(dip) * step;
      x += Math.sin(yaw) * level;
      z += Math.cos(yaw) * level;
      y -= Math.sin(dip) * step;
    }
  }
  return P;
}
