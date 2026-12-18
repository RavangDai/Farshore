// The FARSHORE audio asset pack (docs/ai-eval/Farshore-Audio-Assets), as the
// game uses it: one ambience loop per place, the voice lines with their
// speakers and subtitles, and the sampled effects. The files are mastered into
// public/audio/farshore by scripts/audio/master_audio.py (the whispered
// phrases by scripts/audio/master_score.py); tests/audio-library.test.mjs
// keeps this registry in step with the pack's audio-manifest.json. The music
// is the score (score.ts), which replaced the pack's music loops.

import type { TrialId } from "../arcade/arcade.ts";
import type { VoiceId } from "../arcade/rivals.ts";
import { FIGURES, HERO, TRIAL_LORE, WORLD } from "../lore/names.ts";

export const AUDIO_ROOT = "/audio/farshore";

/** The places with their own ambience (and, through score.ts, their own music). */
export type AudioPlace = "home" | "voyage-map" | "lotus-eaters" | "cyclops-cave" | "aeolus" | "circes-palace" | "sirens-passage" | "scylla-charybdis" | "calypsos-raft" | "ithaca";

export const TRIAL_PLACE: Record<TrialId, AudioPlace> = {
  lotus: "lotus-eaters", cyclops: "cyclops-cave", aeolus: "aeolus", circe: "circes-palace",
  sirens: "sirens-passage", scylla: "scylla-charybdis", calypso: "calypsos-raft", bow: "ithaca",
};

export const PLACES: Record<AudioPlace, { name: string; narration: LineId | null }> = {
  home: { name: "The Long Way Home", narration: "intro" },
  "voyage-map": { name: `Chart of ${WORLD.sea}`, narration: null },
  "lotus-eaters": { name: "Hushbloom Garden", narration: "lotus-eaters" },
  "cyclops-cave": { name: "Deepshepherd's Hollow", narration: "cyclops-cave" },
  aeolus: { name: "Gale Reaches", narration: "aeolus" },
  "circes-palace": { name: "Glass Conservatory", narration: "circes-palace" },
  "sirens-passage": { name: "Choir Narrows", narration: "sirens-passage" },
  "scylla-charybdis": { name: "Gullet Strait", narration: "scylla-charybdis" },
  "calypsos-raft": { name: "Driftwreck Crossing", narration: "calypsos-raft" },
  ithaca: { name: "Hall of Twelve Rings", narration: "ithaca" },
};

/**
 * narration: the bard's chapter lines (once per voyage, never on a revisit).
 * character: a rival or the captain, tied to a real moment in play.
 */
export type LineKind = "narration" | "character";
export type LineId =
  | "intro" | "lotus-eaters" | "cyclops-cave" | "aeolus" | "circes-palace" | "sirens-passage" | "scylla-charybdis" | "calypsos-raft" | "ithaca"
  | "sailor-rescued" | "cyclops-approach" | "circe-challenge" | "sirens-warning"
  | "victory" | "defeat" | "homecoming";

export type VoiceLine = { role: string; voice: VoiceId; kind: LineKind; subtitle: string };

const narrator = (subtitle: string): VoiceLine => ({ role: "Narrator", voice: "bard", kind: "narration", subtitle });

export const LINES: Record<LineId, VoiceLine> = {
  intro: narrator("The world was broken. Eight islands drift where one land stood, and the Veil holds them all. Eight stones stand between you and home. The sea remembers. Something beyond it is listening. Your journey begins now."),
  "lotus-eaters": narrator("Beware the sweetness of forgetting. The dreambloom has stolen your sailors' memories. Bring your crew home before the island claims them."),
  "cyclops-cave": narrator("Within the darkness, something vast is listening. The cave is not your home. Run, and find the light beyond the mountain."),
  aeolus: narrator("A great shape rides the gale above these reaches. Read the changing currents, master the storm, and guide your ship onward."),
  "circes-palace": narrator(`Not every enchantment can be broken by strength. In ${FIGURES.alchemist}'s glasshouse, wisdom may be your only way through.`),
  "sirens-passage": narrator("Listen carefully, but do not surrender. The most beautiful song upon these waters may be your last."),
  "scylla-charybdis": narrator("Between two terrors lies a narrow passage. Steady your vessel. Every choice you make will carry you closer to the far shore."),
  "calypsos-raft": narrator("The Still Isle can offer peace, but your journey is not yet ended. Freedom lies beyond the breaking waves."),
  ithaca: narrator("At last, the lights of Saltspire rise before you. One final trial remains. Claim the last of the stones."),
  "sailor-rescued": { role: HERO.first, voice: "captain", kind: "character", subtitle: "One more sailor safely home. Keep moving." },
  "cyclops-approach": { role: FIGURES.giant, voice: "cyclops", kind: "character", subtitle: "You tread upon the stones of my cave." },
  "circe-challenge": { role: FIGURES.alchemist, voice: "circe", kind: "character", subtitle: "Come, wanderer. Let us see how well you understand enchantment." },
  "sirens-warning": { role: TRIAL_LORE.sirens.threat, voice: "sirens", kind: "character", subtitle: "Come closer, traveler. The sea has such sweet secrets." },
  victory: narrator("Another trial is behind you. Another stone burns in the prow. Continue your voyage."),
  defeat: narrator("The sea has turned against you. Yet your story is not over. Rise, and try again."),
  homecoming: narrator(`Eight stones burn in the prow, and the Veil is parting. The storms, the monsters, and the trials could not stop you. Beyond ${WORLD.veil}, a light is waiting, ${HERO.first}.`),
};

/** The pack's sampled effects. `bus` is the mixer channel each one plays on. */
export type SampleName =
  | "ui-hover" | "ui-select" | "ui-back" | "glass-open" | "glass-close" | "checkpoint-complete" | "checkpoint-locked"
  | "countdown" | "trial-start" | "victory" | "defeat" | "pickup" | "sailor-rescue"
  | "damage" | "warning" | "footstep-stone" | "footstep-grass" | "gate-open" | "cave-impact" | "cyclops-growl" | "boulder-rumble"
  | "wind-gust" | "sail-flap" | "potion-mix" | "magic-pulse" | "siren-note" | "maelstrom-surge" | "sea-monster-roar"
  | "raft-creak" | "water-splash" | "bow-twang" | "target-hit"
  | "whisper-lotus-1" | "whisper-lotus-2" | "whisper-lotus-3" | "whisper-lotus-4"
  | "whisper-wrath-1" | "whisper-wrath-2" | "whisper-wrath-3" | "whisper-wrath-4";

export type Bus = "music" | "ambience" | "voice" | "sfx" | "ui";

export const SAMPLES: Record<SampleName, { bus: Bus; gain: number }> = {
  "ui-hover": { bus: "ui", gain: 0.32 }, "ui-select": { bus: "ui", gain: 0.6 }, "ui-back": { bus: "ui", gain: 0.55 },
  "glass-open": { bus: "ui", gain: 0.5 }, "glass-close": { bus: "ui", gain: 0.45 },
  "checkpoint-complete": { bus: "ui", gain: 0.8 }, "checkpoint-locked": { bus: "ui", gain: 0.6 },
  countdown: { bus: "sfx", gain: 0.7 }, "trial-start": { bus: "sfx", gain: 0.75 },
  // The two stingers are music: they sit on the music bus and the score makes room for them.
  victory: { bus: "music", gain: 1 }, defeat: { bus: "music", gain: 1 },
  pickup: { bus: "sfx", gain: 0.7 }, "sailor-rescue": { bus: "sfx", gain: 0.8 }, damage: { bus: "sfx", gain: 0.7 }, warning: { bus: "sfx", gain: 0.6 },
  "footstep-stone": { bus: "sfx", gain: 0.5 }, "footstep-grass": { bus: "sfx", gain: 0.5 }, "gate-open": { bus: "sfx", gain: 0.8 },
  "cave-impact": { bus: "sfx", gain: 0.7 }, "cyclops-growl": { bus: "sfx", gain: 0.7 }, "boulder-rumble": { bus: "sfx", gain: 0.7 },
  "wind-gust": { bus: "sfx", gain: 0.6 }, "sail-flap": { bus: "sfx", gain: 0.6 }, "potion-mix": { bus: "sfx", gain: 0.6 },
  "magic-pulse": { bus: "sfx", gain: 0.6 }, "siren-note": { bus: "sfx", gain: 0.6 }, "maelstrom-surge": { bus: "sfx", gain: 0.7 },
  "sea-monster-roar": { bus: "sfx", gain: 0.7 }, "raft-creak": { bus: "sfx", gain: 0.6 }, "water-splash": { bus: "sfx", gain: 0.6 },
  "bow-twang": { bus: "sfx", gain: 0.6 }, "target-hit": { bus: "sfx", gain: 0.7 },
  // Real phrases, whispered (the Hushbloom Garden's lure, the Sleeper's voices under the Hard difficulty): heard far off, never over a voice.
  "whisper-lotus-1": { bus: "ambience", gain: 1 }, "whisper-lotus-2": { bus: "ambience", gain: 1 }, "whisper-lotus-3": { bus: "ambience", gain: 1 }, "whisper-lotus-4": { bus: "ambience", gain: 1 },
  "whisper-wrath-1": { bus: "ambience", gain: 0.6 }, "whisper-wrath-2": { bus: "ambience", gain: 0.6 }, "whisper-wrath-3": { bus: "ambience", gain: 0.6 }, "whisper-wrath-4": { bus: "ambience", gain: 0.6 },
};


/** OGG Vorbis where the browser decodes it (smaller), MP3 elsewhere (Safari). */
export type AudioFormat = "ogg" | "mp3";
export function pickFormat(canPlay: (type: string) => string): AudioFormat {
  return canPlay('audio/ogg; codecs="vorbis"') ? "ogg" : "mp3";
}

export const ambienceUrl = (place: AudioPlace, format: AudioFormat) => `${AUDIO_ROOT}/ambience/${place}.${format}`;
export const lineUrl = (line: LineId, format: AudioFormat) => `${AUDIO_ROOT}/voice/${line}.${format}`;
export const sampleUrl = (name: SampleName, format: AudioFormat) => `${AUDIO_ROOT}/sfx/${name}.${format}`;
/** A line of a trial's narrated "How to play" (src/lib/arcade/tutorial.ts), in the bard's voice. */
export const tutorialUrl = (id: string, format: AudioFormat) => `${AUDIO_ROOT}/tutorial/${id}.${format}`;
