// Secondary motion for Kael's coat tails and sword (engine-neutral).
//
// Kael's GLB (scripts/build-kael.mjs) adds nine bones under the pelvis that
// no clip keys: a front and a back tail chain on each side of the coat skirt
// (coat_fl/fr/bl/br, two bones each) and the scabbard. Their bind-pose frames
// are square to the model (glTF axes: +Y up, +Z forward, +X his left), so an
// angle here is a turn of the hem about his own side or forward axis.
//
// Each chain is a damped spring toward a target built from what the body is
// doing: gravity (the tails hang plumb however the hips tilt), the wind of his
// speed (they stream back), the sideways lurch of a lane change (they swing
// out the other way), the fall of a jump (they lift and flare), the slide (they
// trail behind), and a flutter that grows with speed. The tip bone lags its
// root bone, so the hem whips. The scabbard is a stiffer pendulum that footfalls
// kick. Adapters (three.js CharacterRig, Babylon Hero) supply the sample and
// write `out` into the bones; nothing here allocates per frame.

export const COAT_CHAINS = ["fl", "fr", "bl", "br"] as const;
export type CoatChain = (typeof COAT_CHAINS)[number];
/** Bone names, root then tip, per chain. */
export const COAT_BONES: Record<CoatChain, readonly [string, string]> = {
  fl: ["coat_fl_01", "coat_fl_02"],
  fr: ["coat_fr_01", "coat_fr_02"],
  bl: ["coat_bl_01", "coat_bl_02"],
  br: ["coat_br_01", "coat_br_02"],
};
export const SCABBARD_BONE = "scabbard_l";

export type CoatSample = {
  /** Seconds since the last sample (0 holds the cloth still: pause, hit-stop). */
  dt: number;
  /** Airspeed along his facing, m/s: the run speed, even where the world moves instead of him. */
  forward: number;
  /** His sideways and vertical velocity in model axes (x his left, y up), m/s. */
  lateral: number;
  vertical: number;
  /** Slide progress 0-1, or below 0 when not sliding. */
  slide: number;
  /** Gravity's direction in the coat bones' rest frame (unit vector, model axes as the pelvis carries them). */
  gx: number;
  gy: number;
  gz: number;
  /** A footfall this sample: its strength (0 for none). */
  footfall: number;
};

export const createCoatSample = (): CoatSample => ({ dt: 0, forward: 0, lateral: 0, vertical: 0, slide: -1, gx: 0, gy: -1, gz: 0, footfall: 0 });

type Spring = { a: number; v: number };
const spring = (): Spring => ({ a: 0, v: 0 });

const CHAIN = {
  fl: { side: 1, back: 0 },
  fr: { side: -1, back: 0 },
  bl: { side: 1, back: 1 },
  br: { side: -1, back: 1 },
} as const;

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Spring stiffness/damping for the root bones, the tips (quicker, looser), and the scabbard. */
const ROOT = { w: 8.5, z: 0.5 };
const TIP = { w: 13, z: 0.36 };
const SWORD = { w: 10, z: 0.3 };

export class CoatDynamics {
  /** Root-bone and tip-bone angles per chain (pitch: hem swings back for +; roll: hem swings to his left for +). */
  readonly out = {
    pitch1: new Float32Array(4),
    roll1: new Float32Array(4),
    pitch2: new Float32Array(4),
    roll2: new Float32Array(4),
    scabbardPitch: 0,
    scabbardRoll: 0,
  };
  private p1 = COAT_CHAINS.map(spring);
  private r1 = COAT_CHAINS.map(spring);
  private p2 = COAT_CHAINS.map(spring);
  private r2 = COAT_CHAINS.map(spring);
  private sp = spring();
  private sr = spring();
  private clock = 0;
  private primed = false;
  private stride = 1;

  private simulate: boolean;

  /** `simulate` false (the lite tier): the cloth sits at its targets, no springs. */
  constructor(simulate = true) {
    this.simulate = simulate;
  }

  reset() {
    this.primed = false;
    for (const s of [...this.p1, ...this.r1, ...this.p2, ...this.r2, this.sp, this.sr]) {
      s.a = 0;
      s.v = 0;
    }
  }

  update(s: CoatSample, timelineTime?: number) {
    if (timelineTime === undefined && s.dt <= 0 && this.primed) return;
    const dt = Math.min(0.1, Math.max(0, s.dt));
    if (timelineTime === undefined) this.clock += dt;
    const solveSprings = this.simulate && this.primed && timelineTime === undefined;
    // Angles that hang a tail plumb, from gravity in its frame.
    const hangPitch = Math.atan2(-s.gz, -s.gy);
    const hangRoll = Math.atan2(s.gx, -s.gy);
    const wind = 1 - Math.exp(-Math.max(0, s.forward) / 7);
    const backing = Math.min(1, Math.max(0, -s.forward) / 4);
    const fall = clamp(-s.vertical / 5, 0, 1);
    const rise = clamp(s.vertical / 5, 0, 1);
    const slide = s.slide >= 0 ? Math.sin(Math.min(1, s.slide * 3) * Math.PI * 0.5) * (1 - Math.max(0, s.slide - 0.8) * 2.5) : 0;
    const t = timelineTime ?? this.clock;
    COAT_CHAINS.forEach((id, k) => {
      const c = CHAIN[id];
      const loose = c.back ? 1 : 0.6;
      const phase = k * 1.7;
      const flutterP = wind * (0.07 * Math.sin(t * 11 + phase) + 0.04 * Math.sin(t * 17.3 + phase * 2));
      const flutterR = wind * 0.05 * Math.sin(t * 9.1 + phase * 3);
      let pitch = hangPitch * loose + (c.back ? 0.95 : 0.33) * wind - 0.3 * backing + 0.3 * fall - 0.12 * rise + (c.back ? 1.05 : 0.3) * slide + flutterP;
      let roll = hangRoll * loose - 0.035 * s.lateral + c.side * (0.1 * wind + 0.18 * fall) + flutterR;
      pitch = c.back ? clamp(pitch, -0.35, 1.35) : clamp(pitch, -0.5, 0.7);
      roll = clamp(roll, -0.6, 0.6);
      // The tip curls further the same way, and lags its root.
      const tipPitch = (pitch - hangPitch * loose) * 0.45;
      const tipRoll = (roll - hangRoll * loose) * 0.35;
      if (!solveSprings) {
        this.p1[k].a = pitch;
        this.r1[k].a = roll;
        this.p2[k].a = tipPitch;
        this.r2[k].a = tipRoll;
        return;
      }
      this.step(this.p1[k], pitch, ROOT, dt);
      this.step(this.r1[k], roll, ROOT, dt);
      this.step(this.p2[k], tipPitch + 0.6 * (pitch - this.p1[k].a), TIP, dt);
      this.step(this.r2[k], tipRoll + 0.6 * (roll - this.r1[k].a), TIP, dt);
    });
    // The sword: a stiff pendulum from the belt, kicked by each footfall.
    const swordPitch = 0.45 * hangPitch + 0.22 * wind + 0.15 * fall + 0.5 * slide;
    const swordRoll = 0.45 * hangRoll + 0.06 - 0.012 * s.lateral;
    if (!solveSprings) {
      this.sp.a = swordPitch;
      this.sr.a = swordRoll;
    } else {
      if (s.footfall > 0) {
        this.stride = -this.stride;
        this.sp.v += 0.9 * s.footfall;
        this.sr.v += 0.5 * s.footfall * this.stride;
      }
      this.step(this.sp, clamp(swordPitch, -0.4, 0.9), SWORD, dt);
      this.step(this.sr, clamp(swordRoll, -0.4, 0.5), SWORD, dt);
    }
    this.primed = true;
    const o = this.out;
    COAT_CHAINS.forEach((_, k) => {
      o.pitch1[k] = this.p1[k].a;
      o.roll1[k] = this.r1[k].a;
      o.pitch2[k] = this.p2[k].a;
      o.roll2[k] = this.r2[k].a;
    });
    o.scabbardPitch = clamp(this.sp.a, -0.5, 1);
    o.scabbardRoll = clamp(this.sr.a, -0.5, 0.6);
  }

  private step(s: Spring, target: number, k: { w: number; z: number }, dt: number) {
    // Semi-implicit Euler in steps of at most 1/120 s.
    let left = dt;
    while (left > 1e-6) {
      const h = Math.min(1 / 120, left);
      s.v += (k.w * k.w * (target - s.a) - 2 * k.z * k.w * s.v) * h;
      s.a += s.v * h;
      left -= h;
    }
  }
}

/** The bone-local turn for a pitch (about +X) then roll (about +Z): q = Rx(pitch) * Rz(roll), as [x, y, z, w]. */
export function coatTurn(pitch: number, roll: number, out: number[] | Float32Array, o = 0) {
  const sx = Math.sin(pitch / 2), cx = Math.cos(pitch / 2);
  const sz = Math.sin(roll / 2), cz = Math.cos(roll / 2);
  out[o] = sx * cz;
  out[o + 1] = -sx * sz;
  out[o + 2] = cx * sz;
  out[o + 3] = cx * cz;
  return out;
}
