import type { Space } from "./dsp.ts";
import type { SoundName } from "./sounds.ts";

// Where each encounter takes place, as sound: looping beds, occasional
// one-shots (a drip, a bird, distant thunder), and the reverb everything in
// the scene is heard through.

export type SceneName = "sea" | "calm" | "cave" | "collapse" | "daylight" | "garden" | "gale" | "hall" | "strait" | "storm" | "glasshouse";
/** Continuous sounds whose level the game sets every frame. */
export type LoopName = "giant" | "run" | "row" | "whirlpool" | "gust" | "downpour";
type Range = [number, number];
export type Shot = { sound: SoundName; every: Range; gain: Range; pan: Range; rate: Range; distance?: Range };
export type Scene = {
  space: Space;
  /** `drive` scales a bed by a loop level, so the whirlpool roars with Charybdis' pull. */
  beds: { sound: SoundName; gain: number; drive?: LoopName }[];
  shots: Shot[];
};

const creaks: Shot = { sound: "creak", every: [6, 13], gain: [0.3, 0.5], pan: [-0.7, 0.7], rate: [0.85, 1.1] };

export const scenes: Record<SceneName, Scene> = {
  sea: { space: "sea", beds: [{ sound: "sea", gain: 0.8 }], shots: [{ ...creaks, every: [10, 20] }] },
  calm: { space: "sea", beds: [{ sound: "sea", gain: 0.6 }], shots: [creaks] },
  cave: {
    space: "cave",
    beds: [{ sound: "cave-air", gain: 0.8 }, { sound: "torch", gain: 0.35 }],
    shots: [
      { sound: "drip", every: [0.8, 3], gain: [0.2, 0.55], pan: [-0.9, 0.9], rate: [0.8, 1.25], distance: [0, 0.5] },
      // Stones loosening somewhere in the dark.
      { sound: "pebbles", every: [9, 19], gain: [0.25, 0.5], pan: [-0.9, 0.9], rate: [0.85, 1.15], distance: [0.3, 0.8] },
    ],
  },
  collapse: {
    space: "cave",
    beds: [{ sound: "cave-air", gain: 0.9 }],
    shots: [
      { sound: "rumble", every: [3, 6], gain: [0.4, 0.8], pan: [-0.5, 0.5], rate: [0.85, 1.1] },
      { sound: "drip", every: [1.5, 4], gain: [0.15, 0.4], pan: [-0.9, 0.9], rate: [0.8, 1.2] },
      { sound: "pebbles", every: [2.5, 6], gain: [0.4, 0.8], pan: [-0.8, 0.8], rate: [0.8, 1.1], distance: [0.05, 0.5] },
    ],
  },
  daylight: { space: "sea", beds: [{ sound: "wind", gain: 0.45 }, { sound: "sea", gain: 0.5 }], shots: [] },
  // The lotus island: wind in the leaves, water running between the beds, birds, and something that is not a bird.
  garden: {
    space: "sea", beds: [{ sound: "garden-air", gain: 0.9 }, { sound: "stream", gain: 0.55 }],
    shots: [
      { sound: "bird", every: [2.5, 7], gain: [0.3, 0.7], pan: [-0.9, 0.9], rate: [0.9, 1.15], distance: [0.1, 0.7] },
      { sound: "whisper", every: [16, 30], gain: [0.25, 0.4], pan: [-0.95, 0.95], rate: [0.92, 1.05], distance: [0.55, 0.8] },
    ],
  },
  gale: { space: "sea", beds: [{ sound: "wind", gain: 0.7, drive: "gust" }, { sound: "sea", gain: 0.6 }], shots: [{ ...creaks, every: [4, 9] }] },
  hall: { space: "hall", beds: [{ sound: "hall-air", gain: 0.7 }, { sound: "torch", gain: 0.5 }], shots: [] },
  // Under the glass: rain on the roof, water finding its way in, iron easing in the wind, and somebody who may be speaking.
  glasshouse: {
    space: "hall", beds: [{ sound: "rain-glass", gain: 0.95, drive: "downpour" }, { sound: "cave-air", gain: 0.45 }],
    shots: [
      { sound: "drip", every: [1, 3.4], gain: [0.15, 0.45], pan: [-0.9, 0.9], rate: [0.85, 1.3], distance: [0.05, 0.55] },
      { sound: "creak", every: [9, 19], gain: [0.2, 0.4], pan: [-0.8, 0.8], rate: [1.25, 1.7], distance: [0.3, 0.7] },
      { sound: "glass-crack", every: [17, 34], gain: [0.12, 0.28], pan: [-0.9, 0.9], rate: [0.8, 1.1], distance: [0.45, 0.85] },
      { sound: "whisper", every: [21, 40], gain: [0.22, 0.4], pan: [-0.95, 0.95], rate: [0.86, 0.98], distance: [0.45, 0.75] },
    ],
  },
  strait: { space: "sea", beds: [{ sound: "sea", gain: 0.8 }, { sound: "whirlpool", gain: 0.7, drive: "whirlpool" }], shots: [{ ...creaks, every: [5, 10] }] },
  storm: {
    space: "storm",
    beds: [{ sound: "rain", gain: 0.8 }, { sound: "wind", gain: 0.55 }],
    shots: [{ sound: "distant-thunder", every: [7, 15], gain: [0.4, 0.8], pan: [-0.7, 0.7], rate: [0.85, 1.1] }],
  },
};
