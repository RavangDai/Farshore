// Farshore Motion Engine: shared types.
//
// The motion engine is renderer-agnostic. Game code turns its own state into a
// `MotionInput`; the engine decides which animation state the character is in
// and produces a `MotionPose` (clip weights and times, plus a few procedural
// parameters); a renderer adapter (three.js today, `./three/`) applies the pose
// to a skeleton. Nothing here allocates per frame: inputs and poses are
// long-lived objects that are mutated in place.

/** Every state the engine knows. A character profile lists the subset it may use. */
export type MotionState =
  | "idle"
  | "walk"
  | "run"
  | "sprint"
  | "strafe"
  | "jump"
  | "fall"
  | "land"
  | "crouch"
  | "slide"
  | "stumble"
  | "knockback"
  | "interact"
  | "death"
  | "victory";

export const MOTION_STATES: readonly MotionState[] = [
  "idle",
  "walk",
  "run",
  "sprint",
  "strafe",
  "jump",
  "fall",
  "land",
  "crouch",
  "slide",
  "stumble",
  "knockback",
  "interact",
  "death",
  "victory",
];

export type FootSide = "left" | "right";
export type Surface = "stone" | "grass" | "wood" | "sand";

/** What the renderer knows about each clip once it has loaded it. */
export type ClipInfo = {
  /** Seconds. */
  duration: number;
  /** Metres the root travels per play-through at rate 1 (0 for in-place actions). */
  metresPerCycle: number;
  /** Fraction of the cycle (0-1) at which the left foot plants; 0 when unknown. */
  leftPlant: number;
  /** Fraction of the cycle at which the right foot plants. */
  rightPlant: number;
  loop: boolean;
};

export type ClipTable = Record<string, ClipInfo>;

/** How a hit landed, for the reaction it gets. */
export type HitKind = "trip" | "beam" | "block" | "boulder" | "caught" | "alert";

export type Terminal = "none" | "death" | "victory";

/**
 * Everything the engine needs to know about a character this frame. Game code
 * owns one per character and overwrites the fields each frame.
 */
export type MotionInput = {
  /** Real seconds since the last frame (animation keeps its own clock even in reduced motion). */
  dt: number;
  /** When true the pose holds: hit-stop, pause. */
  frozen: boolean;
  /** Planar speed in character metres per second, already smoothed by the caller if the source is steppy. */
  speed: number;
  /** Signed sideways speed, metres per second (+ = the character's right). Drives strafe steps and lean. */
  lateral: number;
  /** Jump progress 0-1 while airborne on an engine-timed jump, or -1. */
  air: number;
  /** A jump is queued (buffered press): show the anticipation crouch. */
  jumpQueued: boolean;
  /** Slide progress 0-1 while sliding, or -1. */
  slide: number;
  /** Changes whenever the character lands. Any number; only changes matter. */
  landStamp: number;
  /** Changes whenever the character is hit; `hitKind` says how. */
  hitStamp: number;
  hitKind: HitKind;
  /** Changes whenever the character starts an interaction (picking up, freeing a sailor). */
  interactStamp: number;
  terminal: Terminal;
  /** Clip to idle in (lets a profile swap idle stances: alert, dazed, seated). */
  idleClip: string;
  /** 0-1: how strongly to sweep the head (searching guards). */
  scan: number;
  /** 0-1: extra forward lean (aggressive chase). */
  urgency: number;
};

export function createMotionInput(): MotionInput {
  return {
    dt: 0,
    frozen: false,
    speed: 0,
    lateral: 0,
    air: -1,
    jumpQueued: false,
    slide: -1,
    landStamp: 0,
    hitStamp: 0,
    hitKind: "trip",
    interactStamp: 0,
    terminal: "none",
    idleClip: "idle",
    scan: 0,
    urgency: 0,
  };
}

/** One full-body clip contribution. Weights across all layers sum to 1. */
export type PoseLayer = { clip: string; weight: number; time: number };

/** One additive contribution, upper body only, layered over the full-body pose. */
export type AdditiveLayer = { clip: string; weight: number; time: number };

/** What the adapter applies to the skeleton this frame. */
export type MotionPose = {
  state: MotionState;
  /** Seconds in the current state. */
  stateTime: number;
  layers: PoseLayer[];
  additive: AdditiveLayer[];
  /** Gait phase 0-1 (0 = left foot plant); stays put when not walking. */
  phase: number;
  /** Gait cycles per second right now. */
  cadence: number;
  /** Radians. Roll toward the side being moved to (+ = right). */
  lean: number;
  /** Radians. Forward pitch: sprint posture plus hit kicks. */
  pitch: number;
  /** Radians. Hips turn into a sideways move; shoulders counter-rotate. */
  twist: number;
  /** Radians. Head yaw for searching. */
  headYaw: number;
  /** 0-1: how much the head is steadied against the body's bounce. */
  steady: number;
  /** 0-1: arms raised in triumph. */
  cheer: number;
  /** Metres the whole body drops (a heavy hit's buckle). */
  drop: number;
  /** Footfalls this frame, as a bit set: 1 = left, 2 = right. */
  footfalls: number;
  /** 0-1 strength of this frame's footfalls (louder at speed). */
  footfallIntensity: number;
};
