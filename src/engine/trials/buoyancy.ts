// A hull that floats: the ships and rafts of the trials ride the water by
// weight and displacement, not by copying its slope.
//
// The hull is a set of columns standing in the sea (bow to stern, both sides).
// Each frame every column is pushed up by the water it displaces and dragged
// by the water moving past it, and those forces lift, pitch and roll a body
// with real mass and inertia. So she is late on a swell, carries on past level
// and settles; a bow driven off a crest hangs, drops and slams; and the wind in
// the sail heels her until the water she leans on holds her up.
//
// Three degrees of freedom only (heave, pitch, roll): where she is on the chart
// belongs to the trial's rules. No renderer here, so Node can test it.
//
// Signs are Babylon's left-handed frame, as in ocean/gerstner.ts: +pitch is bow
// down, +roll lifts the starboard side.

/** The water's height at a point of the hull: `x` to starboard and `z` toward the bow of her middle, metres. */
export type WaterAt = (x: number, z: number) => number;

export type HullSpec = {
  length: number;
  beam: number;
  /** How deep she sits at rest, and how far her sides stand above the water before the deck goes under. */
  draft: number;
  freeboard: number;
  /** How fast she answers the sea on her own (rad/s) in heave, pitch and roll, and how quickly that dies (1 = critically). */
  heave: number;
  pitch: number;
  roll: number;
  damping: { heave: number; pitch: number; roll: number };
  /** Columns along the hull (each is a port and starboard pair). */
  stations?: number;
};

/** The Farshore: 20 m, heavy, a long quick pitch and a slower roll. */
export const FARSHORE_HULL: HullSpec = {
  length: 17.6, beam: 4.6, draft: 1.15, freeboard: 1.7,
  heave: 2.7, pitch: 2.5, roll: 1.7,
  damping: { heave: 0.42, pitch: 0.45, roll: 0.42 },
};

/** A raft of lashed timbers: light, broad and shallow, so it takes every wave at once. */
export const RAFT_HULL: HullSpec = {
  length: 5, beam: 3.2, draft: 0.28, freeboard: 0.32,
  heave: 4.2, pitch: 3.6, roll: 3.6,
  damping: { heave: 0.62, pitch: 0.7, roll: 0.7 },
  stations: 3,
};

export type Attitude = { heave: number; pitch: number; roll: number };

const STEP = 1 / 120;
const G = 9.81;

export class FloatingHull {
  heave = 0;
  pitch = 0;
  roll = 0;
  vHeave = 0;
  vPitch = 0;
  vRoll = 0;
  /** How hard the bow last met the water, 0 - 1, dying away (spray, the camera's jolt, the boom of the hull). */
  slam = 0;
  readonly spec: HullSpec;
  private readonly z: number[] = [];
  private readonly share: number[] = [];
  private readonly half: number;
  private readonly kHeave: number;
  private readonly kPitch: number;
  private readonly kRoll: number;
  private readonly before: Float64Array;
  private readonly now: Float64Array;
  private carry = 0;
  private primed = false;

  constructor(spec: HullSpec) {
    this.spec = spec;
    const n = spec.stations ?? 5;
    let sum = 0, long = 0;
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
      // She is fullest amidships and fine at the ends.
      const w = 1 - 0.55 * u * u;
      this.z.push((u * spec.length) / 2);
      this.share.push(w);
      sum += w;
    }
    for (let i = 0; i < n; i++) {
      this.share[i] /= sum;
      long += this.share[i] * this.z[i] ** 2;
    }
    this.half = spec.beam * 0.42;
    // Per unit of mass: the stiffness that gives each motion its own natural rhythm.
    this.kHeave = spec.heave ** 2;
    this.kPitch = spec.pitch ** 2 / Math.max(1e-6, long);
    this.kRoll = spec.roll ** 2 / this.half ** 2;
    this.before = new Float64Array(n * 2);
    this.now = new Float64Array(n * 2);
  }

  /** Put her at rest on the water as it is now (a new round, a jump in time). */
  settle(water: WaterAt) {
    this.read(water, this.now);
    let mean = 0, trim = 0, long = 0, list = 0;
    for (let i = 0; i < this.z.length; i++) {
      const port = this.now[i * 2], star = this.now[i * 2 + 1], w = this.share[i];
      mean += (w * (port + star)) / 2;
      trim += w * this.z[i] * ((port + star) / 2);
      long += w * this.z[i] ** 2;
      list += w * (star - port);
    }
    this.heave = mean;
    this.pitch = -Math.atan(trim / Math.max(1e-6, long));
    this.roll = Math.atan(list / (2 * this.half));
    this.vHeave = this.vPitch = this.vRoll = this.slam = this.carry = 0;
    this.before.set(this.now);
    this.primed = true;
  }

  private read(water: WaterAt, out: Float64Array) {
    for (let i = 0; i < this.z.length; i++) {
      out[i * 2] = water(-this.half, this.z[i]);
      out[i * 2 + 1] = water(this.half, this.z[i]);
    }
  }

  /**
   * Carry her `dt` seconds on. `heel` and `trim` are what the wind and the helm lean her by (the angle, rad, she
   * would settle at in flat water); `lift` presses her down or takes weight off her (m).
   */
  step(dt: number, water: WaterAt, heel = 0, trim = 0, lift = 0): Attitude {
    if (!this.primed) this.settle(water);
    const span = Math.min(0.1, Math.max(0, dt)) + this.carry;
    const steps = Math.floor(span / STEP + 1e-9);
    this.carry = span - steps * STEP;
    if (steps === 0) return this;
    this.read(water, this.now);
    const { z, share, half, before, now, spec } = this;
    const cH = 2 * spec.damping.heave * spec.heave, cP = 2 * spec.damping.pitch * spec.pitch, cR = 2 * spec.damping.roll * spec.roll;
    const bow = z.length - 1;
    for (let s = 1; s <= steps; s++) {
      const f = s / steps;
      let aH = 0, aP = 0, aR = 0, rising = 0, tilting = 0, listing = 0, long = 0;
      const sp = Math.sin(this.pitch), sr = Math.sin(this.roll);
      for (let i = 0; i < z.length; i++) {
        for (let side = 0; side < 2; side++) {
          const k = i * 2 + side, x = side ? half : -half, w = share[i] / 2;
          const level = before[k] + (now[k] - before[k]) * f;
          const speed = (now[k] - before[k]) / (steps * STEP);
          // How much deeper this column stands than at rest. Out of the water it can displace no less than
          // nothing, and past the deck's edge no more than the hull.
          const at = this.heave - z[i] * sp + x * sr;
          const deep = Math.max(-spec.draft, Math.min(spec.freeboard, level - at));
          aH += w * this.kHeave * deep;
          aP -= w * this.kPitch * z[i] * deep;
          aR += w * this.kRoll * x * deep;
          // The water carries her with it only where she is in it.
          const wet = Math.min(1, Math.max(0, (deep + spec.draft) / spec.draft));
          rising += w * speed * wet;
          tilting -= w * z[i] * speed * wet;
          listing += w * x * speed * wet;
          long += w * z[i] ** 2;
        }
      }
      aH -= cH * (this.vHeave - rising) - this.kHeave * lift;
      aP -= cP * (this.vPitch - tilting / Math.max(1e-6, long)) - spec.pitch ** 2 * trim;
      aR -= cR * (this.vRoll - listing / half ** 2) - spec.roll ** 2 * heel;
      // Rolling and pitching far, the water she pushes aside resists as the square of it.
      aP -= 1.4 * this.vPitch * Math.abs(this.vPitch);
      aR -= 1.1 * this.vRoll * Math.abs(this.vRoll);
      this.vHeave += Math.max(-G, aH) * STEP;
      this.vPitch += aP * STEP;
      this.vRoll += aR * STEP;
      this.heave += this.vHeave * STEP;
      this.pitch += this.vPitch * STEP;
      this.roll += this.vRoll * STEP;
      this.slam *= Math.exp(-STEP * 3.2);
    }
    // The bow meeting the water: how fast it is falling against how fast the sea there is rising.
    const level = (now[bow * 2] + now[bow * 2 + 1]) / 2, was = (before[bow * 2] + before[bow * 2 + 1]) / 2;
    const falling = -(this.vHeave - z[bow] * Math.cos(this.pitch) * this.vPitch), climb = (level - was) / (steps * STEP);
    const under = level - (this.heave - z[bow] * Math.sin(this.pitch));
    const hit = (falling + climb - 2.1) / 3.6;
    if (under > -0.35 && under < spec.freeboard && hit > this.slam) this.slam = Math.min(1, hit);
    before.set(now);
    return this;
  }
}
