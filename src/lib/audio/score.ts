// FARSHORE's original score, as the engine plays it.
//
// Every cue is centred on D (minor, Dorian or Phrygian), so any two can
// crossfade, and the narration underscore and the Divine Wrath overlay can sit
// under any of them without a clash. A cue is made of up to three stems of the
// same tempo and length, started together on the audio clock and looped:
//
//   bed    the harmony and the place's colour (always heard)
//   pulse  the motion: ostinati, arpeggios, the melody
//   drive  the danger: percussion and brass, faded in by real tension
//
// so the music can grow from atmosphere to a chase without restarting. The
// stems are composed in scripts/audio/compose-score.mjs (which reads the
// tempos and lengths below, so the files and the engine agree) and mastered by
// scripts/audio/master_score.py. Pure data and functions:
// tests/audio-score.test.mjs checks the rules.

import type { TrialId } from "../arcade/arcade.ts";
import { AUDIO_ROOT, type AudioFormat } from "./library.ts";

export type CueId =
  | "menu" | "voyage" | "oracle" | "wrath" | "underscore"
  | "lotus" | "cyclops" | "aeolus" | "circe" | "sirens" | "scylla" | "calypso" | "bow";
export type StemId = "bed" | "pulse" | "drive";
export type ScoreCue = { title: string; mood: string; bpm: number; meter: number; bars: number; stems: StemId[] };

export const CUES: Record<CueId, ScoreCue> = {
  menu: { title: "The Long Way Home", mood: "mysterious, majestic", bpm: 60, meter: 4, bars: 12, stems: ["bed", "pulse"] },
  voyage: { title: "Aegean Atlas", mood: "expansive, adventurous", bpm: 88, meter: 4, bars: 16, stems: ["bed", "pulse", "drive"] },
  oracle: { title: "The Pythia", mood: "sacred, supernatural", bpm: 56, meter: 4, bars: 8, stems: ["bed", "pulse"] },
  wrath: { title: "Divine Wrath", mood: "relentless, intimidating", bpm: 60, meter: 4, bars: 8, stems: ["bed"] },
  underscore: { title: "Under the Bard", mood: "warm, supportive", bpm: 60, meter: 4, bars: 8, stems: ["bed"] },
  lotus: { title: "Sweetness of Forgetting", mood: "hypnotic, unsettling", bpm: 72, meter: 3, bars: 16, stems: ["bed", "pulse", "drive"] },
  cyclops: { title: "The Single Eye", mood: "heavy, dark, pursuing", bpm: 100, meter: 4, bars: 16, stems: ["bed", "pulse", "drive"] },
  aeolus: { title: "Lord of Winds", mood: "swirling, stormy", bpm: 138, meter: 3, bars: 24, stems: ["bed", "pulse", "drive"] },
  circe: { title: "The Enchantress", mood: "enchanting, sly", bpm: 84, meter: 3, bars: 16, stems: ["bed", "pulse", "drive"] },
  sirens: { title: "The Sweetest Song", mood: "seductive, dangerous", bpm: 60, meter: 3, bars: 12, stems: ["bed", "pulse", "drive"] },
  scylla: { title: "Six Heads, One Ship", mood: "terror, relentless", bpm: 120, meter: 4, bars: 16, stems: ["bed", "pulse", "drive"] },
  calypso: { title: "Beyond the Breaking Waves", mood: "longing, storm", bpm: 84, meter: 4, bars: 12, stems: ["bed", "pulse", "drive"] },
  bow: { title: "The Bow of Odysseus", mood: "noble, tense", bpm: 76, meter: 4, bars: 12, stems: ["bed", "pulse", "drive"] },
};

/** One-shot orchestral moments; they play on the score channel and the loop makes room for them. */
export type StingerId = "victory" | "defeat" | "prophecy" | "unlock" | "correct" | "wrong" | "chime" | "begin";
export const STINGERS: Record<StingerId, { mood: string; gain: number }> = {
  victory: { mood: "powerful orchestral resolution", gain: 1 },
  defeat: { mood: "haunting, restrained", gain: 0.9 },
  prophecy: { mood: "celestial reveal, warm resolution", gain: 0.85 },
  unlock: { mood: "rising orchestral flourish", gain: 0.8 },
  correct: { mood: "mystical harmonic resolution", gain: 0.55 },
  wrong: { mood: "dark, restrained dissonance", gain: 0.5 },
  chime: { mood: "triumphant bronze chime", gain: 0.6 },
  begin: { mood: "a heavy gate, a low boom", gain: 0.7 },
};

export const TRIAL_CUE: Record<TrialId, CueId> = {
  lotus: "lotus", cyclops: "cyclops", aeolus: "aeolus", circe: "circe", sirens: "sirens", scylla: "scylla", calypso: "calypso", bow: "bow",
};

export const cueSeconds = (cue: ScoreCue) => (cue.bars * cue.meter * 60) / cue.bpm;
export const stemUrl = (cue: CueId, stem: StemId, format: AudioFormat) => `${AUDIO_ROOT}/score/${cue}-${stem}.${format}`;
export const stingerUrl = (id: StingerId, format: AudioFormat) => `${AUDIO_ROOT}/score/stinger-${id}.${format}`;

export type StemLevels = Record<StemId, number>;
/** What the score should be doing now. */
export type ScoreMix = {
  cue: CueId;
  stems: StemLevels;
  /** 0..1: the score is muffled (a low-pass closes) as defeat nears, or after it. */
  muffle: number;
  /** 0..1: the Divine Wrath overlay under the cue. */
  wrath: number;
};

export type ScoreScreen = "splash" | "title" | "intro" | "trials" | "map" | "brief" | "play" | "result" | "ending" | "howto" | "credits" | "lab" | "crossing" | "oracle";
export type ScoreInput = {
  screen: ScoreScreen | string;
  trial: TrialId;
  outcome?: "victory" | "defeat" | "practice" | null;
  /** 0..1 from the simulation: a closing pursuer, the whirlpool's pull, a rival pulling ahead. */
  tension?: number;
  /** 0..1 from the simulation: how close the player is to losing the round. */
  peril?: number;
  /** Divine Wrath: the hardest difficulty, in play. */
  wrath?: boolean;
  /** The Oracle is consulting the model (a question is being answered). */
  thinking?: boolean;
};

const clamp01 = (v: number | undefined) => Math.max(0, Math.min(1, Number.isFinite(v) ? (v as number) : 0));
const smooth = (v: number) => v * v * (3 - 2 * v);
const levels = (bed: number, pulse = 0, drive = 0): StemLevels => ({ bed, pulse, drive });

/**
 * The adaptive score: which cue plays on each screen and how far each layer is
 * open. In play the pulse is always there; the drive opens with real tension
 * (a chase at full tension is the drive at full); near defeat the music thins
 * and muffles under the heartbeat.
 */
export function scoreMix(input: ScoreInput): ScoreMix {
  const trial = TRIAL_CUE[input.trial];
  const at = (cue: CueId, stems: StemLevels, muffle = 0, wrath = 0): ScoreMix => ({ cue, stems, muffle, wrath });
  switch (input.screen) {
    case "map": return at("voyage", levels(1, 0.9, 0.45));
    case "crossing": return at("voyage", levels(1, 1, 0.7));
    case "trials": return at("voyage", levels(1, 0.7, 0));
    // The trial's own atmosphere: its colour and a hint of its motion while the briefing is read.
    case "brief": return at(trial, levels(1, 0.4, 0));
    case "play": {
      // The Sirens' passage brings its own music, beat for beat with the notes; the score steps aside.
      if (input.trial === "sirens") return at(trial, levels(0, 0, 0));
      const tension = clamp01(input.tension), peril = clamp01(input.peril);
      const drive = 0.18 + 0.82 * smooth(tension);
      // Near defeat the drive and pulse step back, the score closes, and the heartbeat takes over.
      const thin = 1 - 0.55 * smooth(peril);
      return at(trial, levels(1, 1 * thin, drive * thin), 0.85 * smooth(peril), input.wrath ? 0.5 + 0.5 * tension : 0);
    }
    case "result":
      // The stinger has the moment; the score returns underneath.
      if (input.outcome === "victory") return at("voyage", levels(0.9, 0.55, 0));
      if (input.outcome === "defeat") return at(trial, levels(0.6, 0, 0), 0.45);
      return at(trial, levels(0.8, 0.3, 0));
    case "oracle": return at("oracle", levels(1, input.thinking ? 1 : 0, 0));
    case "ending": return at("bow", levels(1, 0.8, 0));
    case "intro": return at("menu", levels(1, 0, 0));
    case "howto": case "credits": case "lab": return at("menu", levels(0.85, 0.35, 0));
    case "splash": return at("menu", levels(0.8, 0, 0));
    default: return at("menu", levels(1, 1, 0));
  }
}

/** The older screens (?voyage, ?mystery) name a mood; each is now a cue of the score. */
export const MOOD_CUE: Record<"title" | "voyage" | "danger" | "home", ScoreMix> = {
  title: { cue: "menu", stems: levels(1, 1, 0), muffle: 0, wrath: 0 },
  voyage: { cue: "voyage", stems: levels(1, 0.9, 0.3), muffle: 0, wrath: 0 },
  danger: { cue: "cyclops", stems: levels(1, 1, 0.5), muffle: 0, wrath: 0 },
  home: { cue: "bow", stems: levels(1, 0.8, 0), muffle: 0, wrath: 0 },
};
