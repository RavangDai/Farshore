// Character profiles: which states each character may enter and how it moves.
//
// Clip names are Farshore's canonical names (see public/assets/asset-manifest.json
// and scripts/build-character-assets.mjs), never a source pack's names.

import type { MotionProfile, Reaction } from "./motion-machine.ts";

const react = (r: Partial<Reaction> & Pick<Reaction, "clip">): Reaction => ({
  from: 0,
  to: 0.3,
  rate: 1,
  weight: 1,
  release: 0.18,
  ref: 0,
  pitch: 0,
  drop: 0,
  ...r,
});

/**
 * Odysseus in the Cyclops' Cave. The causeway scrolls at arcade speed
 * (15-28 m/s, about 2.6 times a human sprint), so speeds are scaled by 2.6
 * before they reach the clips: cadence stays human (1.1 to 1.9 strides a
 * second) and the stride lengthens instead. Reactions are upper-body layers so
 * the legs keep running, because the engine keeps him running through a hit.
 */
export const CAVE_RUNNER: MotionProfile = {
  name: "cave-runner",
  states: ["idle", "run", "sprint", "strafe", "jump", "fall", "land", "slide", "stumble", "knockback", "death", "victory"],
  locomotion: ["jog", "sprint"],
  speedScale: 2.6,
  maxCadence: 2.4,
  fade: 0.18,
  steady: 0.55,
  leanPerLateral: 0.055,
  maxLean: 0.32,
  twistPerLateral: 0.04,
  sprintPitch: 0.1,
  reactions: {
    // Clipped a crate or a vent: a stumble that pitches him forward.
    trip: react({ clip: "stumble", to: 0.33, weight: 1.3, state: "stumble", pitch: 0.32, drop: 0.12 }),
    // The beam takes him across the shoulders: head and chest snap back.
    beam: react({ clip: "flinch", to: 0.43, weight: 1.5, state: "knockback", pitch: -0.42, drop: 0.08, release: 0.22 }),
    // Ran into a pillar or debris: a hard recoil.
    block: react({ clip: "stumble", to: 0.33, rate: 0.8, weight: 1.9, state: "knockback", pitch: -0.5, drop: 0.16, release: 0.28 }),
    // A boulder lands on him: he buckles under it and comes up running.
    boulder: react({ clip: "flinch", to: 0.43, rate: 0.85, weight: 2, state: "knockback", pitch: 0.55, drop: 0.32, release: 0.3 }),
  },
  jump: { start: "jump_start", air: "jump_air", land: "jump_land", landSeconds: 0.26 },
  slide: { start: "slide_start", loop: "slide", exit: "slide_exit" },
  death: "death",
};

/** Odysseus in the Lotus garden: walks on a tap, sprints on a held key. */
export const LOTUS_HERO: MotionProfile = {
  name: "lotus-hero",
  states: ["idle", "walk", "run", "sprint", "knockback", "interact", "death", "victory"],
  locomotion: ["walk", "jog", "sprint"],
  speedScale: 1,
  maxCadence: 2.4,
  fade: 0.14,
  steady: 0.3,
  leanPerLateral: 0,
  maxLean: 0,
  twistPerLateral: 0,
  sprintPitch: 0.08,
  reactions: {
    // A warden's touch: he is thrown down (the engine holds him, then sends him back).
    caught: react({ clip: "knockback", to: 0.36, state: "knockback", full: true, pitch: 0 }),
  },
  // Freeing a sailor: he reaches down and pulls them up.
  interact: react({ clip: "pick_up", from: 0.12, to: 0.7, weight: 0.9, state: "interact", release: 0.2 }),
  death: "death",
};

/** A rescued sailor following Odysseus, or waiting dazed by the lotus. */
export const LOTUS_CREW: MotionProfile = {
  name: "lotus-crew",
  states: ["idle", "walk", "run", "sprint", "stumble", "victory"],
  locomotion: ["walk", "jog", "sprint"],
  speedScale: 1,
  maxCadence: 2.4,
  fade: 0.16,
  steady: 0.25,
  leanPerLateral: 0,
  maxLean: 0,
  twistPerLateral: 0,
  sprintPitch: 0.06,
  reactions: {
    caught: react({ clip: "stumble", to: 0.33, weight: 1.2, state: "stumble", pitch: 0.2 }),
  },
};

/** A Lotus Warden: patrols, searches with a raised light, runs you down. */
export const LOTUS_WARDEN: MotionProfile = {
  name: "lotus-warden",
  states: ["idle", "walk", "run", "sprint"],
  locomotion: ["walk", "jog", "sprint"],
  speedScale: 1,
  maxCadence: 2.4,
  fade: 0.2,
  steady: 0.35,
  leanPerLateral: 0,
  maxLean: 0,
  twistPerLateral: 0,
  sprintPitch: 0.06,
  reactions: {
    // Spotting Odysseus: a startle (head snaps back) before the chase.
    alert: react({ clip: "flinch", to: 0.3, weight: 0.9, pitch: -0.25, release: 0.15 }),
  },
};

/** Kael in the Glass Conservatory: bent low and creeping, or running for a fern. */
export const GLASSHOUSE_HERO: MotionProfile = {
  ...LOTUS_HERO,
  name: "glasshouse-hero",
  locomotion: ["crouch_walk", "jog"],
  // His own pace is the engine's: a creep at 2.3 m/s is a quick, short step.
  maxCadence: 2.2,
  steady: 0.5,
};

/** Vessaline on her rounds: a walk that never hurries, and the run she keeps for you. */
export const VESSALINE: MotionProfile = {
  name: "vessaline",
  states: ["idle", "walk", "run", "sprint"],
  locomotion: ["walk", "jog"],
  speedScale: 1,
  maxCadence: 2.2,
  fade: 0.22,
  steady: 0.85,
  leanPerLateral: 0,
  maxLean: 0,
  twistPerLateral: 0,
  sprintPitch: 0.16,
  reactions: { alert: react({ clip: "flinch", to: 0.3, weight: 0.7, pitch: -0.2, release: 0.15 }) },
};

export const PROFILES = { CAVE_RUNNER, LOTUS_HERO, LOTUS_CREW, LOTUS_WARDEN, GLASSHOUSE_HERO, VESSALINE };

/** Every canonical clip a profile can ask for (the asset test checks the library has them all). */
export function profileClips(p: MotionProfile, idleClips: readonly string[] = ["idle"]) {
  const out = new Set<string>([...p.locomotion, ...idleClips]);
  for (const r of Object.values(p.reactions)) if (r) out.add(r.clip);
  if (p.interact) out.add(p.interact.clip);
  if (p.jump) [p.jump.start, p.jump.air, p.jump.land].forEach(c => out.add(c));
  if (p.slide) [p.slide.start, p.slide.loop, p.slide.exit].forEach(c => out.add(c));
  if (p.death) out.add(p.death);
  return [...out];
}
