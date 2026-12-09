// Gait: the stride clock that keeps legs in step with real movement.
//
// A walk or run cycle is two steps. Playing a locomotion clip at a fixed rate
// while the body moves at another speed is what makes characters "skate". The
// gait clock instead advances its phase by the distance actually covered,
// divided by the length of one cycle, so the feet move exactly as fast as the
// body does: phase += speed * dt / metresPerCycle.
//
// Arcade speeds can exceed anything a human leg could match (the cave runner
// moves at 15-28 m/s). There the cadence is capped at a sprinter's limit and
// the stride is allowed to lengthen instead, so legs never blur. The cap is
// part of each profile and is monotonic: faster never means slower legs.

import { clamp } from "./springs.ts";

export type GaitSettings = {
  /** Highest cadence allowed, cycles per second (an elite sprinter is about 2.4: 4.8 steps/s). */
  maxCadence: number;
  /** Below this speed (m/s) the clock does not advance. */
  minSpeed: number;
};

export class Gait {
  /** 0-1; 0 is the left foot planting, about 0.5 the right. */
  phase = 0;
  /** Cycles per second at the last update. */
  cadence = 0;
  private settings: GaitSettings;
  constructor(settings: GaitSettings) {
    this.settings = settings;
  }

  /** The cadence a speed asks for, given how far one cycle carries the body. */
  cadenceFor(speed: number, metresPerCycle: number) {
    if (speed < this.settings.minSpeed || metresPerCycle <= 0) return 0;
    return Math.min(this.settings.maxCadence, speed / metresPerCycle);
  }

  /**
   * Advance by one frame. Returns the footfalls crossed (bit 1 left, bit 2
   * right), with the right foot planting at `rightPlant` (relative to left = 0).
   */
  advance(speed: number, metresPerCycle: number, dt: number, rightPlant = 0.5): number {
    this.cadence = this.cadenceFor(speed, metresPerCycle);
    if (this.cadence <= 0 || dt <= 0) return 0;
    const before = this.phase;
    // Bounded so one long frame can at most complete a cycle.
    const after = before + clamp(this.cadence * dt, 0, 0.999);
    this.phase = after % 1;
    let falls = 0;
    if (after >= 1) falls |= 1;
    if ((before < rightPlant && after >= rightPlant) || (after >= 1 + rightPlant)) falls |= 2;
    return falls;
  }

  reset(phase = 0) {
    this.phase = phase;
    this.cadence = 0;
  }
}

/**
 * Time within a locomotion clip for a gait phase: clips do not all start on the
 * same foot, so each is offset by where its own left foot plants.
 */
export function clipTimeAt(phase: number, duration: number, leftPlant: number) {
  const p = (((phase + leftPlant) % 1) + 1) % 1;
  return p * duration;
}
