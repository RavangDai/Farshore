// FARSHORE's mix: the level of every channel, how far each one ducks under a
// voice, and the dynamics on the master. Pure numbers and functions, so
// tests/audio-mix.test.mjs checks them and the browser check measures them.

export const LEVELS = {
  /**
   * Each channel's gain at a slider value of 1. The sliders stay linear (a saved
   * 0.24 still means what it meant); these place the defaults where a film mix
   * would: dialogue near -18 LUFS, the full score about 5 dB under it, the
   * effects' big moments level with the voice and the interface well below.
   */
  ref: { score: 3.1, effects: 1.8, ambience: 0.8, ui: 1.6, voice: 1.25 },
  /** Glue on the score, ambience, effects and interface together. */
  glue: { threshold: -16, ratio: 2, attack: 0.012, release: 0.25 },
  /** Evens out the voices (quiet live lines, loud ones) before they meet the mix. */
  leveller: { threshold: -20, ratio: 2, attack: 0.005, release: 0.2 },
  /** Catches peaks on the master; the clipper after it never lets one through. */
  limiter: { threshold: -2.5, ratio: 20, attack: 0.002, release: 0.12 },
  /**
   * Under any voice, in dB: the score 15 dB down (the brief asks 12-18) with a
   * 5 dB pocket cut where speech lives, the ambience 9 dB, the effects 4 dB.
   * Time constants in seconds: down in about 0.4 s, back up over about 2 s
   * once a short breath has passed, so the music never pumps between sentences.
   */
  duck: { score: -15, ambience: -9, effects: -4, ui: -2, pocket: -5, air: -3, attack: 0.12, hold: 0.45, release: 0.7 },
};

export const duckGain = (db: number) => 10 ** (db / 20);

/**
 * The automatic make-up gain a Web Audio DynamicsCompressorNode adds with a
 * hard knee: the spec's (1 / curve(0 dBFS)) ^ 0.6. The engine divides it out,
 * so compressing never makes the game louder.
 */
export function compressorMakeup(threshold: number, ratio: number) {
  const atFullScale = threshold * (1 - 1 / ratio);
  return 10 ** ((-0.6 * atFullScale) / 20);
}

/** A safety clipper: transparent below `knee`, then a smooth curve that never passes `ceiling` (-0.3 dBFS). */
export function clipperCurve(size = 4097, knee = 0.84, ceiling = 0.966) {
  const curve = new Float32Array(size), span = ceiling - knee;
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1, a = Math.abs(x);
    curve[i] = Math.sign(x) * (a <= knee ? a : knee + span * Math.tanh((a - knee) / span));
  }
  return curve;
}
