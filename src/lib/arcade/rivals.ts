import type { TrialId } from "./arcade.ts";
import type { Space } from "../audio/dsp.ts";
import { HERO, TRIAL_LORE } from "../lore/names.ts";

// Who speaks: the narrator, the captain and each trial's rival. Every line is a
// recorded file; a voice here is only its name and how the line is placed in
// the scene (EQ, space, chorus). Presentation only.
export type Speaker = "bard" | "rival";
export type VoiceId = "bard" | "captain" | TrialId;

/** How a recorded line is placed in the scene once it reaches the browser. */
export type VoiceFx = {
  /** Low shelf at 160 Hz, in dB: weight for giants and gods. */
  low?: number;
  /** Peak at 2.5 kHz, in dB: below 0 takes the edge off a huge voice. */
  presence?: number;
  /** High shelf at 3.8 kHz, in dB: air for spirits and winds. */
  high?: number;
  space: Space;
  /** Reverb send, 0 to 0.3. */
  wet: number;
  /** Two slowly drifting copies a few milliseconds behind: a chorus of Sirens, a second head. */
  chorus?: { delayMs: number; depthMs: number; gain: number };
};

export type VoiceProfile = { name: string; fx: VoiceFx };

// Big voices get their weight from EQ, never from a pitch shift.
export const voices: Record<VoiceId, VoiceProfile> = {
  bard: { name: "The Narrator", fx: { space: "hall", wet: 0.1, low: 1.5 } },
  captain: { name: HERO.name, fx: { space: "hall", wet: 0.08 } },
  lotus: { name: TRIAL_LORE.lotus.threat, fx: { space: "ethereal", wet: 0.24, high: 2 } },
  cyclops: { name: TRIAL_LORE.cyclops.threat, fx: { low: 4, presence: -2, space: "cave", wet: 0.24 } },
  aeolus: { name: TRIAL_LORE.aeolus.threat, fx: { space: "ethereal", wet: 0.2, high: 3 } },
  circe: { name: TRIAL_LORE.circe.threat, fx: { space: "hall", wet: 0.15 } },
  sirens: { name: TRIAL_LORE.sirens.threat, fx: { space: "ethereal", wet: 0.26, high: 1, chorus: { delayMs: 14, depthMs: 2, gain: 0.35 } } },
  scylla: { name: TRIAL_LORE.scylla.threat, fx: { low: 3, presence: -1, space: "sea", wet: 0.2, chorus: { delayMs: 21, depthMs: 3, gain: 0.3 } } },
  calypso: { name: TRIAL_LORE.calypso.threat, fx: { low: 4, presence: -1.5, space: "storm", wet: 0.24 } },
  bow: { name: TRIAL_LORE.bow.threat, fx: { space: "hall", wet: 0.1 } },
};
