// The motion state machine: game state in, animation pose out.
//
// One machine drives one character. Every frame it reads a `MotionInput`,
// decides the state (idle, run, jump, slide, a hit reaction, death...), fades
// clip weights toward that state's targets, sets every clip's time (gait-locked
// for locomotion, progress-locked for engine-timed actions such as a jump), and
// fills a `MotionPose`. It never reaches into the game or the renderer, which
// keeps it testable in Node and reusable by a different renderer later.
//
// Engine-timed actions are mapped onto their clips rather than played freely:
// the cave's jump lasts exactly the engine's 700 ms whatever the clip length,
// so takeoff, apex and touchdown always match the hitbox.

import { Gait, clipTimeAt } from "./gait.ts";
import { blendWeights, blendedStride, type BlendPoint } from "./locomotion-blend.ts";
import { approach, clamp, clamp01, lerp, spring, springTo } from "./springs.ts";
import type { ClipTable, HitKind, MotionInput, MotionPose, MotionState, PoseLayer } from "./types.ts";

/** A reaction to a hit or an interaction, layered over the upper body (or full body for `full`). */
export type Reaction = {
  clip: string;
  /** Clip window, seconds. */
  from: number;
  to: number;
  /** Playback rate through the window. */
  rate: number;
  /** Additive weight (can exceed 1 to exaggerate a small clip). */
  weight: number;
  /** Seconds after the window to fade out. */
  release: number;
  /** Clip time used as the additive reference pose. */
  ref: number;
  /** State reported while it plays (none: the body's state stays the label, as for a startle). */
  state?: MotionState;
  /** Radians of forward (+) or backward (-) pitch kick at the peak. */
  pitch: number;
  /** Metres the body drops at the peak. */
  drop: number;
  /** Replace the whole pose instead of layering over it (and stop locomotion). */
  full?: boolean;
};

export type MotionProfile = {
  name: string;
  /** The states this character may enter; anything else is never activated. */
  states: readonly MotionState[];
  /** Locomotion clips, slowest first (the idle clip comes from the input). */
  locomotion: readonly string[];
  /** Game speed units per natural metre per second (the cave runs at arcade speed). */
  speedScale: number;
  /** Gait cap, cycles per second. */
  maxCadence: number;
  /** Default crossfade, seconds. */
  fade: number;
  /** 0-1 head steadiness. */
  steady: number;
  /** Radians of lean per unit of sideways speed, and its cap. */
  leanPerLateral: number;
  maxLean: number;
  twistPerLateral: number;
  /** Radians of forward pitch at full sprint. */
  sprintPitch: number;
  reactions: Partial<Record<HitKind, Reaction>>;
  interact?: Reaction;
  jump?: { start: string; air: string; land: string; landSeconds: number };
  slide?: { start: string; loop: string; exit: string };
  death?: string;
};

const LOCOMOTION_STATES: readonly MotionState[] = ["idle", "walk", "run", "sprint", "strafe"];

type Slot = PoseLayer & { target: number; timed: boolean; locomotion: boolean; info: { duration: number; metresPerCycle: number; leftPlant: number; rightPlant: number; loop: boolean } };

const smoothstep = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

export class MotionMachine {
  readonly profile: MotionProfile;
  readonly pose: MotionPose;
  private clips: ClipTable;
  private slots: Slot[] = [];
  private slotByClip = new Map<string, Slot>();
  private allowed: Set<MotionState>;
  private points: BlendPoint[];
  private blend: number[];
  private gait: Gait;
  private clock = 0;
  private started = false;
  private lastLand = 0;
  private lastHit = 0;
  private lastInteract = 0;
  private landT = Infinity;
  private reaction: Reaction | null = null;
  private reactionT = 0;
  private interactT = Infinity;
  private fadeRate = 0;
  private leanS = spring();
  private twistS = spring();
  private pitchS = spring();
  private headS = spring();
  private cheerS = spring();
  private dropS = spring();
  private stateTime = 0;
  private rightPlant = 0.5;

  constructor(profile: MotionProfile, clips: ClipTable) {
    this.profile = profile;
    this.clips = clips;
    this.allowed = new Set(profile.states);
    for (const [name, info] of Object.entries(clips)) {
      const slot: Slot = { clip: name, weight: 0, time: 0, target: 0, timed: false, locomotion: profile.locomotion.includes(name), info };
      this.slots.push(slot);
      this.slotByClip.set(name, slot);
    }
    const speedOf = (clip: string) => {
      const c = clips[clip];
      return c && c.duration > 0 ? c.metresPerCycle / c.duration : 0;
    };
    // Natural speed of each moving clip, so the blend lands each clip on the speed it was authored for.
    this.points = [{ clip: "", speed: 0 }, ...profile.locomotion.filter(c => clips[c]).map(c => ({ clip: c, speed: speedOf(c) }))];
    this.blend = new Array(this.points.length).fill(0);
    // Where the right foot plants relative to the left, from the lead locomotion clip (0.5 if unmeasured).
    const lead = this.points[1] ? clips[this.points[1].clip] : undefined;
    this.rightPlant = lead && lead.rightPlant > 0 ? (((lead.rightPlant - lead.leftPlant) % 1) + 1) % 1 : 0.5;
    this.gait = new Gait({ maxCadence: profile.maxCadence, minSpeed: 0.05 });
    this.pose = {
      state: "idle",
      stateTime: 0,
      layers: this.slots,
      additive: [],
      phase: 0,
      cadence: 0,
      lean: 0,
      pitch: 0,
      twist: 0,
      headYaw: 0,
      steady: profile.steady,
      cheer: 0,
      drop: 0,
      footfalls: 0,
      footfallIntensity: 0,
    };
    // Additive layers are fixed up front: every reaction and the interaction.
    const reactions = [...Object.values(profile.reactions), profile.interact].filter((r): r is Reaction => !!r && !r.full && !!clips[r.clip]);
    for (const r of reactions) if (!this.pose.additive.some(a => a.clip === r.clip)) this.pose.additive.push({ clip: r.clip, weight: 0, time: r.ref });
  }

  /** Forget events and reactions (a retry restarts every stamp from zero). */
  reset() {
    this.started = false;
    this.reaction = null;
    this.landT = Infinity;
    this.interactT = Infinity;
  }

  /** Clips this profile layers additively, with the reference time each is made additive against. */
  additiveClips(): { clip: string; ref: number }[] {
    const out: { clip: string; ref: number }[] = [];
    for (const r of [...Object.values(this.profile.reactions), this.profile.interact]) {
      if (!r || r.full || !this.clips[r.clip] || out.some(o => o.clip === r.clip)) continue;
      out.push({ clip: r.clip, ref: r.ref });
    }
    return out;
  }

  can(state: MotionState) {
    return this.allowed.has(state);
  }

  /** Natural speed (m/s) the profile maps a game speed onto. */
  animSpeed(speed: number) {
    return speed / this.profile.speedScale;
  }

  update(input: MotionInput): MotionPose {
    const pose = this.pose;
    const p = this.profile;
    const dt = input.frozen ? 0 : Math.max(0, input.dt);
    this.clock += dt;
    pose.footfalls = 0;

    // --- Events (stamps that changed since last frame) -------------------
    if (!this.started) {
      this.started = true;
      this.lastLand = input.landStamp;
      this.lastHit = input.hitStamp;
      this.lastInteract = input.interactStamp;
    }
    if (input.landStamp !== this.lastLand) {
      this.lastLand = input.landStamp;
      if (this.can("land") && p.jump) this.landT = 0;
    }
    if (input.hitStamp !== this.lastHit) {
      this.lastHit = input.hitStamp;
      const r = p.reactions[input.hitKind];
      if (r && (!r.state || this.can(r.state))) {
        this.reaction = r;
        this.reactionT = 0;
      }
    }
    if (input.interactStamp !== this.lastInteract) {
      this.lastInteract = input.interactStamp;
      if (p.interact && this.can("interact")) this.interactT = 0;
    }
    this.landT += dt;
    this.interactT += dt;
    if (this.reaction) {
      this.reactionT += dt;
      const r = this.reaction;
      if (this.reactionT > (r.to - r.from) / r.rate + r.release) this.reaction = null;
    }

    // --- State --------------------------------------------------------------
    const anim = this.animSpeed(Math.max(0, input.speed));
    blendWeights(this.points, anim, this.blend);
    const fullReaction = this.reaction?.full ? this.reaction : null;
    let state: MotionState;
    if (input.terminal === "death" && this.can("death")) state = "death";
    else if (input.terminal === "victory" && this.can("victory")) state = "victory";
    else if (fullReaction) state = fullReaction.state ?? "knockback";
    else if (input.slide >= 0 && this.can("slide") && p.slide) state = "slide";
    else if (input.air >= 0 && this.can("jump") && p.jump) state = input.air > 0.55 && this.can("fall") ? "fall" : "jump";
    else if (this.landT < (p.jump?.landSeconds ?? 0) && this.can("land")) state = "land";
    else state = this.locomotionState(anim, input.lateral);
    if (state !== pose.state) {
      this.fadeRate = 1 / this.fadeFor(pose.state, state);
      pose.state = state;
      this.stateTime = 0;
    } else this.stateTime += dt;
    pose.stateTime = this.stateTime;

    // --- Targets ------------------------------------------------------------
    for (const s of this.slots) {
      s.target = 0;
      s.timed = false;
    }
    const idle = this.slotByClip.get(input.idleClip) ?? this.slotByClip.get("idle");
    const setLocomotion = (scale: number) => {
      for (let i = 0; i < this.points.length; i++) {
        const w = this.blend[i] * scale;
        if (w <= 0) continue;
        const slot = i === 0 ? idle : this.slotByClip.get(this.points[i].clip);
        if (slot) slot.target += w;
      }
    };
    const set = (clip: string | undefined, w: number, time?: number) => {
      if (!clip) return;
      const slot = this.slotByClip.get(clip);
      if (!slot) return;
      slot.target += w;
      if (time !== undefined) {
        slot.time = clamp(time, 0, slot.info.duration);
        slot.timed = true;
      }
    };
    let fade = this.fadeRate || 1 / p.fade;
    switch (state) {
      case "jump":
      case "fall": {
        const j = p.jump!;
        const a = input.air;
        // Crouch and spring (the start clip's first 0.2 s) over the first tenth of
        // the engine's jump, the leap (knee driven up) through the rise and apex,
        // then legs reaching down for the ground.
        const spring = 1 - smoothstep((a - 0.1) / 0.18);
        const reach = smoothstep((a - 0.55) / 0.4);
        const startTime = a < 0.1 ? lerp(0, 0.2, a / 0.1) : lerp(0.2, 0.42, (a - 0.1) / 0.18);
        const airClip = this.clips[j.air];
        set(j.start, spring * (1 - reach), startTime);
        set(j.air, (1 - spring) * (1 - reach), airClip ? (a * 0.9) % airClip.duration : 0);
        set(j.land, reach, 0.02);
        fade = 1 / 0.06;
        break;
      }
      case "land": {
        const j = p.jump!;
        const t = this.landT / j.landSeconds;
        const w = 1 - smoothstep(t);
        // The impact crouch: the clip's first 0.2 s, played across the landing.
        set(j.land, w, lerp(0.02, 0.24, clamp01(t * 1.3)));
        setLocomotion(1 - w);
        fade = 1 / 0.05;
        break;
      }
      case "slide": {
        const sl = p.slide!;
        const a = input.slide;
        if (a < 0.4) set(sl.start, 1, lerp(0, 0.36, a / 0.4));
        else if (a < 0.78) set(sl.loop, 1, ((a - 0.4) * 1.2) % (this.clips[sl.loop]?.duration ?? 1));
        else set(sl.exit, 1, lerp(0.12, 0.5, (a - 0.78) / 0.22));
        fade = 1 / 0.07;
        break;
      }
      case "death":
        set(p.death, 1, Math.min(this.stateTime, this.clips[p.death ?? ""]?.duration ?? 0));
        fade = 1 / 0.12;
        break;
      default: {
        if (fullReaction) {
          const r = fullReaction;
          set(r.clip, 1, Math.min(r.to, r.from + this.reactionT * r.rate));
          fade = 1 / 0.06;
          break;
        }
        setLocomotion(1);
      }
    }

    // --- Weights: fade toward targets, then normalise to sum 1 --------------
    let total = 0;
    for (const s of this.slots) {
      s.weight = dt > 0 ? approach(s.weight, s.target, fade, dt) : s.weight;
      total += s.weight;
    }
    if (total <= 1e-4) {
      for (const s of this.slots) s.weight = s.target;
      total = this.slots.reduce((n, s) => n + s.weight, 0);
      if (total <= 1e-4 && idle) {
        idle.weight = 1;
        total = 1;
      }
    }
    for (const s of this.slots) s.weight /= total;

    // --- Gait and clip times --------------------------------------------------
    const moving = LOCOMOTION_STATES.includes(state) || state === "land" || state === "victory";
    if (moving && dt > 0) {
      const stride = blendedStride(this.points, this.blend, this.metresOf, 1);
      pose.footfalls = state === "land" ? 0 : this.gait.advance(anim, stride, dt, this.rightPlant);
    }
    pose.phase = this.gait.phase;
    pose.cadence = moving ? this.gait.cadence : 0;
    pose.footfallIntensity = clamp(anim / 8, 0.25, 1);
    for (let i = 1; i < this.points.length; i++) {
      const slot = this.slotByClip.get(this.points[i].clip);
      if (slot) slot.time = clipTimeAt(this.gait.phase, slot.info.duration, slot.info.leftPlant);
    }
    // Idle stances and other loops nobody timed run on their own clock, so they never restart on a fade.
    for (const s of this.slots) {
      if (s.info.loop && !s.locomotion && !s.timed) s.time = this.clock % Math.max(0.001, s.info.duration);
    }

    // --- Additive reactions -----------------------------------------------
    let kick = 0;
    let drop = 0;
    for (const a of pose.additive) a.weight = 0;
    if (this.reaction && !this.reaction.full) {
      const r = this.reaction;
      const span = (r.to - r.from) / r.rate;
      const env = this.reactionT < 0.04 ? this.reactionT / 0.04 : this.reactionT <= span ? 1 : 1 - (this.reactionT - span) / r.release;
      const layer = this.additiveOf(r.clip);
      if (layer) {
        layer.weight = r.weight * clamp01(env);
        layer.time = Math.min(r.to, r.from + this.reactionT * r.rate);
      }
      kick += r.pitch * clamp01(env);
      drop += r.drop * clamp01(env);
      if (r.state && pose.state !== "death" && pose.state !== "victory" && this.can(r.state) && LOCOMOTION_STATES.includes(state)) pose.state = r.state;
    } else if (fullReaction) {
      kick += fullReaction.pitch;
    }
    if (p.interact && this.interactT < (p.interact.to - p.interact.from) / p.interact.rate + p.interact.release) {
      const r = p.interact;
      const span = (r.to - r.from) / r.rate;
      const env = this.interactT < 0.08 ? this.interactT / 0.08 : this.interactT <= span ? 1 : 1 - (this.interactT - span) / r.release;
      const layer = this.additiveOf(r.clip);
      if (layer) {
        layer.weight = Math.max(layer.weight, r.weight * clamp01(env));
        layer.time = Math.min(r.to, r.from + this.interactT * r.rate);
      }
      if (LOCOMOTION_STATES.includes(pose.state)) pose.state = "interact";
    }

    // --- Procedural layer ----------------------------------------------------
    const lateral = input.lateral;
    const sprintW = this.weightOf(p.locomotion[p.locomotion.length - 1]);
    const grounded = state !== "jump" && state !== "fall";
    springTo(this.leanS, grounded ? clamp(lateral * p.leanPerLateral, -p.maxLean, p.maxLean) : clamp(lateral * p.leanPerLateral * 0.5, -p.maxLean, p.maxLean), 0.07, dt);
    springTo(this.twistS, clamp(lateral * p.twistPerLateral, -0.35, 0.35), 0.06, dt);
    springTo(this.pitchS, p.sprintPitch * sprintW + input.urgency * 0.14 + kick, kick !== 0 ? 0.03 : 0.12, dt);
    springTo(this.dropS, drop, 0.04, dt);
    springTo(this.headS, input.scan > 0 ? Math.sin(this.clock * 1.25) * 0.85 * input.scan : 0, 0.18, dt);
    springTo(this.cheerS, state === "victory" ? 1 : 0, 0.22, dt);
    pose.lean = this.leanS.value;
    pose.twist = this.twistS.value;
    pose.pitch = this.pitchS.value;
    pose.headYaw = this.headS.value;
    pose.cheer = this.cheerS.value;
    pose.drop = this.dropS.value;
    pose.steady = p.steady;
    return pose;
  }

  private additiveOf(clip: string) {
    for (const a of this.pose.additive) if (a.clip === clip) return a;
    return undefined;
  }

  private metresOf = (clip: string) => this.clips[clip]?.metresPerCycle ?? 0;

  /** Current weight of a full-body clip. */
  weightOf(clip: string | undefined) {
    return clip ? (this.slotByClip.get(clip)?.weight ?? 0) : 0;
  }

  private locomotionState(anim: number, lateral: number): MotionState {
    if (anim < 0.25 && this.can("idle")) return "idle";
    if (Math.abs(lateral) > 1.2 && this.can("strafe")) return "strafe";
    // Name the gait by the clip carrying most of the weight.
    let best = 0;
    for (let i = 1; i < this.blend.length; i++) if (this.blend[i] > this.blend[best]) best = i;
    const clip = this.points[best]?.clip ?? "";
    const named: MotionState = best === 0 ? "idle" : /sprint/.test(clip) ? "sprint" : /walk/.test(clip) ? "walk" : "run";
    if (this.can(named)) return named;
    for (const s of ["run", "sprint", "walk", "idle"] as const) if (this.can(s)) return s;
    return "idle";
  }

  private fadeFor(from: MotionState, to: MotionState) {
    if (to === "death") return 0.12;
    if (to === "jump" || to === "slide") return 0.06;
    if (from === "slide") return 0.12;
    if (LOCOMOTION_STATES.includes(from) && LOCOMOTION_STATES.includes(to)) return this.profile.fade;
    return this.profile.fade * 0.8;
  }
}
