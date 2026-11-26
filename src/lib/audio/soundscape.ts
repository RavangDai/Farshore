// What FARSHORE sounds like on each screen: which place's ambience plays,
// the procedural scene under it, and each island's auditory identity (the
// one-shots that make the Cyclops' cave or Circe's palace recognisable with
// eyes shut). The music is the score: score.ts decides it from the same
// screen. Pure data and functions, so the rules are tested
// (tests/audio-director.test.mjs).

import type { TrialId } from "../arcade/arcade.ts";
import type { LoopName, SceneName } from "./ambience.ts";
import { TRIAL_PLACE, type AudioPlace, type SampleName } from "./library.ts";
import type { SoundName } from "./sounds.ts";

export type MusicState = "menu" | "exploration" | "introduction" | "gameplay" | "victory" | "defeat" | "homecoming" | "oracle";

export type Soundscape = {
  state: MusicState;
  /** The sampled ambience loop and its level, and the procedural scene layered under it (beds, reverb, occasional sounds). */
  ambience: AudioPlace;
  ambienceLevel: number;
  scene: SceneName;
  /** The island's identity one-shots all play on the menus; in play only those marked to, since there every sound means something. */
  identity: boolean;
};

/** The procedural scene each place's menus sit in (gameplay sets its own from the simulation). */
export const PLACE_SCENE: Record<AudioPlace, SceneName> = {
  home: "sea", "voyage-map": "sea", "lotus-eaters": "garden", "cyclops-cave": "cave", aeolus: "gale",
  "circes-palace": "hall", "sirens-passage": "calm", "scylla-charybdis": "strait", "calypsos-raft": "storm", ithaca: "hall",
};

type Screen = "splash" | "title" | "intro" | "trials" | "map" | "brief" | "play" | "result" | "ending" | "howto" | "credits" | "lab" | "crossing" | "oracle";

export function soundscape(screen: Screen | string, selected: TrialId, outcome: "victory" | "defeat" | "practice" | null = null): Soundscape {
  const place = TRIAL_PLACE[selected];
  const at = (state: MusicState, ambience: AudioPlace, identity = true, ambienceLevel = 1): Soundscape => ({ state, ambience, ambienceLevel, scene: PLACE_SCENE[ambience], identity });
  switch (screen) {
    case "map": case "crossing": return at("exploration", "voyage-map");
    // The carousel keeps one exploration theme while the ambience follows the island in view.
    case "trials": return at("exploration", place);
    case "brief": return at("introduction", place);
    // In play the ambience loop sits back; the simulation's own beds and cues carry the scene.
    case "play": return at("gameplay", place, false, 0.65);
    case "result":
      if (outcome === "victory") return at("victory", place);
      if (outcome === "defeat") return at("defeat", place);
      return at("introduction", place);
    // The Oracle of Delphi: sacred music under the temple's own air, so speech is always clear above it.
    case "oracle": return { ...at("oracle", "ithaca", false, 0.7), scene: "temple" };
    case "ending": return at("homecoming", "ithaca");
    default: return at("menu", "home");
  }
}

/** One occasional sound: a procedural recipe or a pack sample, every so many seconds, optionally answered by a second. */
export type IdentityShot = {
  sound?: SoundName; sample?: SampleName;
  /** One of these samples, chosen at random each time. */
  samples?: SampleName[];
  every: [number, number]; gain: [number, number]; rate?: [number, number]; pan?: [number, number];
  /** 0 beside you, 1 far off (the default is a little way off). */
  distance?: number;
  /** Nearer as this loop rises: the Cyclops' breathing closes with him. */
  near?: LoopName;
  /** Also heard in play, not only on the menus. */
  play?: boolean;
  then?: { sample?: SampleName; sound?: SoundName; delay: number; gain: number };
};

const shot = (s: IdentityShot) => s;

/**
 * Each island's identity, layered over its ambience loop and procedural beds
 * (the cave's air and torches, the garden's birds, the strait's whirlpool):
 * Lotus chimes; the Cyclops' distant roar and footfalls; Aeolus' sails and
 * thunder; Circe's potions and magic; the Sirens' far song; Scylla's roars and
 * the maelstrom; Calypso's raft and spray; Ithaca's bowstrings and targets.
 */
export const IDENTITY: Record<AudioPlace, IdentityShot[]> = {
  home: [shot({ sample: "sail-flap", every: [16, 28], gain: [0.15, 0.25] })],
  "voyage-map": [shot({ sample: "sail-flap", every: [12, 22], gain: [0.18, 0.3] }), shot({ sound: "bird", every: [9, 18], gain: [0.15, 0.3], rate: [0.9, 1.15], distance: 0.5 })],
  "lotus-eaters": [
    // Mystical chimes over the garden's water and birds, and the island's whispered lure, far off, in play too.
    shot({ sound: "ting", every: [2.5, 6], gain: [0.08, 0.16], rate: [1.5, 2.2] }),
    shot({ sound: "ting", every: [5, 11], gain: [0.06, 0.12], rate: [1.12, 1.34] }),
    shot({ samples: ["whisper-lotus-1", "whisper-lotus-2", "whisper-lotus-3", "whisper-lotus-4"], every: [16, 30], gain: [0.3, 0.45], pan: [-0.95, 0.95], distance: 0.6, play: true }),
  ],
  "cyclops-cave": [
    shot({ sound: "roar", every: [18, 32], gain: [0.25, 0.4], rate: [0.78, 0.9], distance: 0.7 }),
    shot({ sound: "giant-step", every: [11, 20], gain: [0.18, 0.28], distance: 0.6, then: { sound: "giant-step", delay: 0.62, gain: 0.22 } }),
    shot({ sample: "boulder-rumble", every: [22, 40], gain: [0.12, 0.2], distance: 0.6 }),
    // His breathing in the dark: distant on the menus, closing in as he does in play.
    shot({ sound: "giant-breath", every: [7, 13], gain: [0.3, 0.45], pan: [-0.5, 0.5], near: "giant", play: true }),
  ],
  aeolus: [
    shot({ sound: "flap", every: [5, 10], gain: [0.3, 0.45] }),
    shot({ sound: "gust", every: [6, 12], gain: [0.2, 0.35] }),
    shot({ sound: "distant-thunder", every: [14, 26], gain: [0.25, 0.4], distance: 0.6 }),
  ],
  "circes-palace": [
    shot({ sample: "magic-pulse", every: [8, 15], gain: [0.18, 0.28] }),
    shot({ sample: "potion-mix", every: [10, 19], gain: [0.15, 0.25] }),
    shot({ sound: "plop", every: [2.5, 6], gain: [0.08, 0.15], rate: [0.9, 1.3] }),
    shot({ sound: "fizz", every: [7, 13], gain: [0.06, 0.12] }),
  ],
  "sirens-passage": [
    shot({ sample: "siren-note", every: [9, 17], gain: [0.16, 0.26], rate: [0.94, 1.06], distance: 0.6 }),
    shot({ sound: "siren-note", every: [6, 12], gain: [0.06, 0.1], rate: [1, 1.5], distance: 0.7 }),
    shot({ sound: "lyre", every: [13, 22], gain: [0.08, 0.14] }),
  ],
  "scylla-charybdis": [
    // The pack's roar and surge read as static to a classifier; these recipes read as a roar and a wave.
    shot({ sound: "roar", every: [15, 28], gain: [0.3, 0.45], rate: [0.55, 0.7], distance: 0.65 }),
    shot({ sound: "splash-big", every: [12, 22], gain: [0.25, 0.4], rate: [0.6, 0.75], distance: 0.5 }),
    shot({ sound: "distant-thunder", every: [10, 20], gain: [0.3, 0.45], distance: 0.6 }),
    shot({ sound: "splash-big", every: [6, 12], gain: [0.12, 0.2], distance: 0.4 }),
  ],
  "calypsos-raft": [
    shot({ sound: "creak", every: [4, 9], gain: [0.3, 0.45], rate: [0.7, 0.9] }),
    shot({ sound: "splash", every: [5, 10], gain: [0.25, 0.4], distance: 0.3 }),
  ],
  ithaca: [
    // Practice in the hall: a bowstring, then the arrow finding its target.
    shot({ sample: "bow-twang", every: [12, 22], gain: [0.12, 0.2], distance: 0.4, then: { sample: "target-hit", delay: 0.55, gain: 0.16 } }),
  ],
};
