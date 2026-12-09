// Camera motion that comes from the character's body, not from noise.
//
// The view bobs with the runner's actual footfalls (the gait phase), widens a
// few degrees as he reaches sprint speed, dips on a landing and kicks on a hit.
// Everything is an offset the renderer adds to its own camera placement, and
// everything is zero in reduced motion or with screen shake turned off.

import { clamp01, spring, springTo } from "../animation/springs.ts";

export type CameraMotionInput = {
  dt: number;
  /** Gait phase 0-1 (0 = left foot plant). */
  phase: number;
  /** 0-1: how much of the body is in a running gait (0 in the air, sliding, standing). */
  stride: number;
  /** 0-1: speed across the run's range. */
  speed: number;
  /** Changes on each landing; on each hit (with `heavy` for a big one). */
  landStamp: number;
  hitStamp: number;
  heavy: boolean;
  still: boolean;
  /** The player's screen-shake setting, 0-1. */
  shake: number;
};

export type CameraOffsets = { x: number; y: number; roll: number; fov: number; pitch: number };

export class CameraMotion {
  readonly out: CameraOffsets = { x: 0, y: 0, roll: 0, fov: 0, pitch: 0 };
  private bobAmp = 0.035;
  private swayAmp = 0.018;
  private maxFov = 6;
  private dip = spring();
  private kick = spring();
  private roll = spring();
  private fov = spring();
  private lastLand: number | null = null;
  private lastHit: number | null = null;

  constructor(options: { bob?: number; sway?: number; maxFov?: number } = {}) {
    this.bobAmp = options.bob ?? this.bobAmp;
    this.swayAmp = options.sway ?? this.swayAmp;
    this.maxFov = options.maxFov ?? this.maxFov;
  }

  update(i: CameraMotionInput): CameraOffsets {
    const o = this.out;
    if (this.lastLand === null) this.lastLand = i.landStamp;
    if (this.lastHit === null) this.lastHit = i.hitStamp;
    const motion = i.still ? 0 : clamp01(i.shake);
    if (i.landStamp !== this.lastLand) {
      this.lastLand = i.landStamp;
      this.dip.velocity -= 1.6 * motion;
    }
    if (i.hitStamp !== this.lastHit) {
      this.lastHit = i.hitStamp;
      this.kick.velocity -= (i.heavy ? 5 : 3) * motion;
      this.roll.velocity += (i.heavy ? 1.1 : 0.6) * motion * (i.hitStamp % 2 ? 1 : -1);
    }
    springTo(this.dip, 0, 0.09, i.dt);
    springTo(this.kick, 0, 0.07, i.dt);
    springTo(this.roll, 0, 0.1, i.dt);
    // The sprint widening is a comfort setting too: it follows reduced motion.
    springTo(this.fov, i.still ? 0 : clamp01(i.speed) * this.maxFov, 0.5, i.dt);
    const w = i.stride * motion;
    const a = i.phase * Math.PI * 2;
    // Lowest as each foot plants (phase 0 and 0.5), highest mid-stride; the
    // sway leans over the planted foot.
    o.y = -this.bobAmp * w * (1 - Math.abs(Math.sin(a))) + this.dip.value;
    o.x = this.swayAmp * w * Math.sin(a);
    o.roll = this.roll.value * 0.05;
    o.pitch = this.kick.value * 0.02;
    o.fov = this.fov.value;
    return o;
  }
}
