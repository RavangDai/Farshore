import {
  Biquad, brown, env, filtered, grains, length, mix, modal, mul, pink, seamless, softClip, tone, white,
  type FilterType, type Rand, type Stereo,
} from "./dsp.ts";

// Farshore's sound library. Every sound is rendered in code from a seed: a
// recipe models the physical event (a string plucked, bronze struck, gravel
// scattered, a giant's throat) instead of playing back a recording. The bank
// renders a few variants of each so repeats never sound identical, normalizes
// them, and mixes them at the `gain` given here. Low, heavy sounds render at
// a lower `rate` to save time; the audio hardware resamples them.
//
// The recipes were checked against an AudioSet classifier, which hears the
// boulder as an explosion, the shield as a clang, the coin as a ding, the roar
// as a bellow, the rain as rain and the strummed lyre as a plucked string.

type Render = (sampleRate: number, rand: Rand) => Float32Array | Stereo;
export type Recipe = { seconds: number; variants: number; gain: number; rate?: number; loop?: boolean; render: Render };

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const sweep = (from: number, to: number, seconds: number) => (t: number) => from * Math.pow(to / from, Math.min(1, t / seconds));
const glide = (from: number, to: number, time: number) => (t: number) => to + (from - to) * Math.exp(-t / time);
const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));
const noise = { white, pink, brown };

function layer(sr: number, seconds: number, ...parts: [Float32Array, number, number?][]) {
  const out = new Float32Array(length(seconds, sr));
  for (const [signal, gain, offset = 0] of parts) mix(out, signal, gain, Math.round(offset * sr));
  return out;
}

/** Shaped, filtered noise: the body of scrapes, splashes, cracks and wind. */
function burst(sr: number, rand: Rand, seconds: number, o: { type: FilterType; freq: number | ((t: number) => number); q: number; attack: number; decay: number; hold?: number; color?: keyof typeof noise }) {
  const n = length(seconds, sr);
  return mul(filtered(noise[o.color ?? "white"](n, rand), o.type, o.freq, o.q, sr), env(n, sr, o.attack, o.decay, o.hold ?? 0));
}

/** A whoosh: band-passed pink noise whose band travels from `from` to `to`. */
const swish = (sr: number, rand: Rand, seconds: number, from: number, to: number, q: number, attack: number, decay: number) =>
  burst(sr, rand, seconds, { type: "bandpass", freq: sweep(from, to, seconds), q, attack, decay, color: "pink" });

/** A body landing on something: low-passed noise with a short sub-bass kick under it. */
function thud(sr: number, rand: Rand, seconds: number, cutoff: number, decay: number, sub = 0.5) {
  const n = length(seconds, sr);
  const body = mul(filtered(white(n, rand), "lowpass", cutoff, 0.7, sr), env(n, sr, 0.0008, decay));
  return mix(body, mul(tone(n, sr, glide(cutoff * 0.22, cutoff * 0.15, 0.03)), env(n, sr, 0.001, Math.min(0.06, decay * 0.7))), sub);
}

/** Gravel, grit and splinters: many tiny grains settling away. */
const crunch = (sr: number, rand: Rand, seconds: number, rate: number, settle: number, band: [number, number], gain = 0.6, size: [number, number] = [0.0008, 0.003]) =>
  grains(length(seconds, sr), sr, rand, { rate: t => rate * Math.exp(-t / settle), size, band, gain });

/** Larger debris: stones and chips scattering after an impact. */
const debris = (sr: number, rand: Rand, seconds: number, rate: number, settle: number, band: [number, number] = [500, 4000], gain = 0.6) =>
  crunch(sr, rand, seconds, rate, settle, band, gain, [0.002, 0.012]);

/**
 * A plucked string built from its partials: plucking position shapes them,
 * stiffness spreads them slightly, and high partials die first, so the note
 * mellows the way gut strings do.
 */
function string(n: number, sr: number, f0: number, { decay = 1.2, brightness = 0.5, position = 0.2, stiffness = 0.00012, damping = 0.06, rand }: { decay?: number; brightness?: number; position?: number; stiffness?: number; damping?: number; rand: Rand }) {
  const out = new Float32Array(n), attack = Math.round(sr * 0.0015);
  for (let k = 1; k <= 40; k++) {
    const f = k * f0 * Math.sqrt(1 + stiffness * k * k);
    if (f > sr * 0.45) break;
    const a = Math.abs(Math.sin(k * Math.PI * position)) / Math.pow(k, 2 - brightness);
    if (a < 1e-4) continue;
    const rate = 6.9 / ((decay / (1 + damping * (k - 1) * (k - 1))) * sr), w = (2 * Math.PI * f) / sr, phase = rand() * 0.3;
    // a * exp(-i * rate) * sin(w * i + phase), by its recurrence x[i] = 2r cos(w) x[i-1] - r^2 x[i-2] (r = exp(-rate))
    // instead of an exp and a sin per sample, and only until it is below hearing: the sail's four strings took
    // over a third of a second a variant the direct way, rendered as the voyage film opened.
    const r = Math.exp(-rate), c = 2 * r * Math.cos(w), r2 = r * r, end = Math.min(n, Math.ceil(Math.log(1e-7 / a) / -rate));
    let prev = a * Math.sin(phase), cur = a * r * Math.sin(w + phase);
    if (end > 0) out[0] += prev;
    for (let i = 1; i < end; i++) {
      out[i] += cur;
      const next = c * cur - r2 * prev;
      prev = cur;
      cur = next;
    }
  }
  for (let i = 0; i < attack && i < n; i++) out[i] *= i / attack;
  return out;
}

/** Lyre and harp: plucked strings with a pick, through a small wooden soundbox. */
function lyre(sr: number, rand: Rand, seconds: number, notes: number[], { spacing = 0.06, decay = 1.3, brightness = 0.5, level = 0.5 } = {}) {
  const n = length(seconds, sr), strings = new Float32Array(n);
  notes.forEach((midi, i) => {
    const at = Math.round(i * spacing * sr);
    if (at >= n) return;
    mix(strings, string(n - at, sr, hz(midi), { decay: decay * Math.pow(220 / hz(midi), 0.3), brightness, rand }), level, at);
    mix(strings, burst(sr, rand, 0.01, { type: "bandpass", freq: 3000, q: 0.8, attack: 0.0002, decay: 0.004 }), level * 0.12, at);
  });
  const out = strings.slice();
  mix(out, filtered(strings, "bandpass", 380, 1.4, sr), 0.4);
  return mix(out, filtered(strings, "bandpass", 1000, 1.8, sr), 0.15);
}

/** A struck metal or glass body with the given partial ratios. */
function bell(sr: number, rand: Rand, seconds: number, f: number, decay: number, ratios = [1, 2.76, 5.4, 8.93], gains = [1, 0.45, 0.25, 0.12]) {
  return modal(length(seconds, sr), sr, ratios.map((r, i) => ({ freq: f * r, decay: decay / (1 + i * 0.7), gain: gains[i] ?? 0.1 })), rand);
}

/** Air bubbles and water droplets: sine chirps rising as each bubble shrinks. */
function bubbles(sr: number, rand: Rand, seconds: number, count: number, [lo, hi]: [number, number], spread: number, level = 0.4) {
  const n = length(seconds, sr), out = new Float32Array(n);
  for (let b = 0; b < count; b++) {
    const at = Math.round(rand() * spread * sr), f = lo * Math.pow(hi / lo, rand()), life = 0.012 + rand() * 0.03, m = length(life * 2, sr);
    mix(out, mul(tone(m, sr, t => f * (1 + 1.4 * Math.min(1, t / life))), env(m, sr, 0.001, life)), level * (0.4 + 0.6 * rand()), at);
  }
  return out;
}

/** A slow random wander between 0 and 1, for gusts, swells and flicker. */
function wander(n: number, sr: number, rand: Rand, rate: number) {
  const out = new Float32Array(n), step = Math.max(1, Math.round(sr / (rate * 8)));
  let value = rand(), from = value, target = rand();
  for (let i = 0; i < n; i++) {
    if (i % step === 0) { from = value; target = rand(); }
    const t = (i % step) / step;
    value = from + (target - from) * (t * t * (3 - 2 * t));
    out[i] = value;
  }
  return out;
}

/** Stereo loop: each channel renders with its own noise, then wraps without a seam. */
function loop(sr: number, rand: Rand, seconds: number, channel: (n: number, rand: Rand) => Float32Array): Stereo {
  const n = length(seconds + 0.5, sr);
  return seamless([channel(n, rand), channel(n, rand)], sr, 0.5) as Stereo;
}

/**
 * A throat: glottal pulses with cycle-to-cycle jitter, uneven strength and
 * alternate weak pulses (period doubling), plus breath. Rough settings give a
 * giant's grunt or roar; this is what makes it an animal and not an engine.
 */
function glottal(sr: number, rand: Rand, seconds: number, pitch: (t: number) => number, { jitter = 0.1, shimmer = 0.4, doubling = 0.5, breath = 1 } = {}) {
  const n = length(seconds, sr), pulses = new Float32Array(n), open = new Float32Array(n);
  let t = 0, odd = false;
  while (t < seconds) {
    const period = (1 / pitch(t)) * (1 + jitter * (rand() * 2 - 1)), amp = (1 + shimmer * (rand() * 2 - 1)) * (odd ? 1 - doubling : 1);
    const start = Math.round(t * sr), span = Math.max(2, Math.round(period * sr));
    for (let k = 0; k < span && start + k < n; k++) {
      const x = k / span, g = x < 0.6 ? 0.5 * (1 - Math.cos((Math.PI * x) / 0.6)) : x < 0.85 ? Math.cos((Math.PI * (x - 0.6)) / 0.5) : 0;
      pulses[start + k] += amp * g;
      open[start + k] = g;
    }
    odd = !odd;
    t += period;
  }
  for (let i = n - 1; i > 0; i--) pulses[i] = (pulses[i] - pulses[i - 1]) * 8;
  const air = white(n, rand);
  for (let i = 0; i < n; i++) pulses[i] += air[i] * breath * (0.3 + open[i]);
  return pulses;
}

/** The mouth: two moving formants and a fixed third shape the throat into a vowel. */
function mouth(sr: number, source: Float32Array, f1: (t: number) => number, f2: (t: number) => number, f3 = 2500) {
  const out = new Float32Array(source.length);
  mix(out, filtered(source, "bandpass", f1, 4, sr), 1);
  mix(out, filtered(source, "bandpass", f2, 5, sr), 0.6);
  return mix(out, filtered(source, "bandpass", f3, 6, sr), 0.25);
}

/** One sung "ah" or "oh": harmonics under vowel formants, with a soft scoop and vibrato. */
function sung(sr: number, rand: Rand, seconds: number, f0: number, vowel: number[][], { detune = 1, vibrato = 0.004, breath = 0.15 } = {}) {
  const n = length(seconds, sr), out = new Float32Array(n);
  const shape = (f: number) => vowel.reduce((a, [F, B, g]) => a + g / (1 + ((f - F) / B) ** 2), 0.01);
  const count = Math.min(24, Math.floor(6000 / f0)), phases = Array.from({ length: count }, () => rand() * 2 * Math.PI), weights = new Float32Array(count);
  let phase = 0, drift = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    if (i % 128 === 0) drift += (rand() * 2 - 1) * 0.0015 - drift * 0.05;
    const f = f0 * detune * (1 + vibrato * Math.min(1, Math.max(0, (t - 0.15) / 0.3)) * Math.sin(2 * Math.PI * 5.3 * t) + (t < 0.08 ? -0.03 * (1 - t / 0.08) : 0) + drift);
    phase += f / sr;
    if (i % 64 === 0) for (let k = 1; k <= count; k++) weights[k - 1] = shape(k * f) / Math.pow(k, 1.6);
    let s = 0;
    for (let k = 1; k <= count; k++) s += weights[k - 1] * Math.sin(2 * Math.PI * k * phase + phases[k - 1]);
    out[i] = s;
  }
  mix(out, filtered(pink(n, rand), "bandpass", 2800, 0.8, sr), breath * 0.05);
  return mul(out, env(n, sr, 0.12, seconds * 0.4, seconds * 0.42));
}
const AH = [[750, 90, 1], [1150, 110, 0.55], [2800, 160, 0.3], [3300, 200, 0.12]];
const OH = [[500, 80, 1], [880, 100, 0.5], [2700, 160, 0.2]];

/** Stick-slip friction (a hull, a mast, a bow): fast, jittered slips ringing a wooden body. */
function creaking(sr: number, rand: Rand, seconds: number, rate: (t: number) => number, body: number) {
  const n = length(seconds, sr), pulses = new Float32Array(n);
  for (let t = 0; t < seconds; t += (1 / rate(t)) * (1 + 0.5 * (rand() * 2 - 1))) {
    const i = Math.round(t * sr);
    if (i < n) pulses[i] = 0.5 + 0.5 * rand();
  }
  return mix(filtered(pulses, "bandpass", body, 5, sr), filtered(pulses, "bandpass", body * 2.3, 4, sr), 0.6);
}

/** Fire: clusters of sharp crackles, a few at a time, at random moments. */
function crackles(sr: number, rand: Rand, n: number, perSecond: number) {
  const out = new Float32Array(n);
  for (let t = -Math.log(1 - rand()) / perSecond; t < n / sr; t += -Math.log(1 - rand()) / perSecond) {
    for (let c = 1 + Math.floor(rand() * 5); c > 0; c--) {
      const at = Math.round((t + rand() * 0.06) * sr), span = Math.max(2, Math.round((0.0003 + rand() * 0.0012) * sr));
      const filter = new Biquad("highpass", sr).set(1500 + rand() * 3000), amp = 0.4 + 0.6 * rand();
      for (let k = 0; k < span && at + k < n; k++) out[at + k] += filter.run((rand() * 2 - 1) * amp * (1 - k / span));
    }
  }
  return out;
}

/** Thunder after the crack: rolling, irregular low rumble with a few late booms. */
function rolling(sr: number, rand: Rand, seconds: number, attack: number) {
  const n = length(seconds, sr);
  const low = mul(mul(filtered(brown(n, rand), "lowpass", 220, 0.7, sr), wander(n, sr, rand, 0.9).map(v => 0.3 + 0.7 * v)), env(n, sr, attack, seconds * 0.85));
  const mid = mul(mul(filtered(pink(n, rand), "bandpass", 450, 0.7, sr), wander(n, sr, rand, 1.3)), env(n, sr, attack, seconds * 0.6));
  const out = mix(low, mid, 0.35);
  for (let b = 0; b < 2; b++) mix(out, thud(sr, rand, 0.8, 160, 0.5, 0.6), 0.4 + rand() * 0.2, Math.round((0.4 + rand() * 1.2) * sr));
  return out;
}

export const sounds = {
  // --- Interface and story ------------------------------------------------
  "ui-tick": { seconds: 0.08, variants: 3, gain: 0.3, render: (sr, r) => layer(sr, 0.08, [modal(length(0.08, sr), sr, [{ freq: 1800, decay: 0.02, gain: 1 }, { freq: 3900, decay: 0.012, gain: 0.4 }], r), 1], [burst(sr, r, 0.01, { type: "highpass", freq: 4000, q: 0.7, attack: 0.0002, decay: 0.003 }), 0.3]) },
  "ui-confirm": { seconds: 0.9, variants: 2, gain: 0.42, render: (sr, r) => lyre(sr, r, 0.9, [74, 81], { spacing: 0.07, decay: 0.9 }) },
  "ui-back": { seconds: 0.8, variants: 2, gain: 0.38, render: (sr, r) => lyre(sr, r, 0.8, [69, 62], { spacing: 0.08, decay: 0.8 }) },
  reply: { seconds: 1.1, variants: 2, gain: 0.42, render: (sr, r) => lyre(sr, r, 1.1, [74, 77, 81], { spacing: 0.08, decay: 1 }) },
  costly: { seconds: 1, variants: 2, gain: 0.5, render: (sr, r) => layer(sr, 1, [lyre(sr, r, 1, [50, 51, 45], { spacing: 0.02, decay: 1, brightness: 0.35 }), 1], [thud(sr, r, 0.3, 220, 0.12), 0.4]) },
  sail: { seconds: 1.7, variants: 2, gain: 0.5, render: (sr, r) => layer(sr, 1.7, [lyre(sr, r, 1.7, [62, 66, 69, 74], { spacing: 0.025, decay: 1.5 }), 1], [swish(sr, r, 1.2, 300, 900, 0.8, 0.4, 0.6), 0.3]) },
  countdown: { seconds: 0.4, variants: 2, gain: 0.55, render: (sr, r) => layer(sr, 0.4, [modal(length(0.4, sr), sr, [{ freq: 110, decay: 0.22, gain: 1 }, { freq: 175, decay: 0.15, gain: 0.5 }, { freq: 235, decay: 0.1, gain: 0.3 }], r), 0.8], [burst(sr, r, 0.06, { type: "bandpass", freq: 900, q: 1, attack: 0.0005, decay: 0.03 }), 0.4], [thud(sr, r, 0.12, 250, 0.05), 0.5]) },
  go: { seconds: 1.5, variants: 1, gain: 0.6, render: (sr, r) => layer(sr, 1.5, [lyre(sr, r, 1.5, [62, 66, 69, 74, 78], { spacing: 0.015, decay: 1.3, brightness: 0.65 }), 1], [modal(length(0.5, sr), sr, [{ freq: 95, decay: 0.3, gain: 1 }, { freq: 152, decay: 0.2, gain: 0.5 }], r), 0.6], [burst(sr, r, 1, { type: "highpass", freq: 6000, q: 0.7, attack: 0.002, decay: 0.6 }), 0.12]) },
  victory: { seconds: 2.8, variants: 1, gain: 0.6, render: (sr, r) => layer(sr, 2.8, [lyre(sr, r, 2.8, [62, 66, 69, 74, 78, 81], { spacing: 0.07, decay: 2.2 }), 1], [lyre(sr, r, 2.3, [50, 57, 62], { spacing: 0.01, decay: 2.4, brightness: 0.4 }), 0.7, 0.42], [burst(sr, r, 1.8, { type: "highpass", freq: 7000, q: 0.7, attack: 0.3, decay: 1.2 }), 0.1, 0.4]) },
  defeat: { seconds: 2.3, variants: 1, gain: 0.55, render: (sr, r) => layer(sr, 2.3, [lyre(sr, r, 2.3, [62, 60, 57, 53, 50], { spacing: 0.13, decay: 1.4, brightness: 0.35 }), 1], [thud(sr, r, 0.6, 180, 0.35), 0.5, 0.55]) },

  // --- Moving through the world -------------------------------------------
  "step-stone": { seconds: 0.22, variants: 4, gain: 0.3, render: (sr, r) => layer(sr, 0.22, [thud(sr, r, 0.1, 380, 0.03, 0.3), 1], [thud(sr, r, 0.08, 520, 0.02, 0.2), 0.5, 0.05 + r() * 0.03], [crunch(sr, r, 0.22, 2000, 0.04, [1200, 7000]), 0.3], [burst(sr, r, 0.06, { type: "bandpass", freq: 2200, q: 0.8, attack: 0.001, decay: 0.025 }), 0.2, 0.05]) },
  "step-grass": { seconds: 0.22, variants: 4, gain: 0.26, render: (sr, r) => layer(sr, 0.22, [thud(sr, r, 0.1, 220, 0.035, 0.2), 0.6], [crunch(sr, r, 0.22, 3000, 0.07, [2500, 9000], 0.6, [0.001, 0.004]), 0.7], [burst(sr, r, 0.15, { type: "bandpass", freq: 4000, q: 0.7, attack: 0.004, decay: 0.09, color: "pink" }), 0.35]) },
  // A bare foot on a dock plank: a knock, the plank's hollow ring under it, a little grit.
  "step-wood": { seconds: 0.26, variants: 4, gain: 0.3, render: (sr, r) => layer(sr, 0.26, [thud(sr, r, 0.12, 420, 0.03, 0.3), 1], [modal(length(0.26, sr), sr, [{ freq: 180 + r() * 25, decay: 0.07, gain: 1 }, { freq: 415 + r() * 35, decay: 0.045, gain: 0.55 }, { freq: 790 + r() * 50, decay: 0.028, gain: 0.3 }], r), 0.6], [crunch(sr, r, 0.12, 900, 0.02, [1500, 5000], 0.3), 0.15]) },
  // Sand: a soft thump and a hiss of grains shifting underfoot.
  "step-sand": { seconds: 0.24, variants: 4, gain: 0.26, render: (sr, r) => layer(sr, 0.24, [thud(sr, r, 0.1, 200, 0.04, 0.2), 0.5], [crunch(sr, r, 0.24, 5000, 0.05, [1800, 7000], 0.5, [0.0005, 0.002]), 0.8], [burst(sr, r, 0.18, { type: "bandpass", freq: 2600, q: 0.6, attack: 0.006, decay: 0.07, color: "pink" }), 0.4]) },
  jump: { seconds: 0.34, variants: 3, gain: 0.32, render: (sr, r) => layer(sr, 0.34, [swish(sr, r, 0.34, 380, 1500, 2.2, 0.1, 0.16), 1], [crunch(sr, r, 0.1, 1500, 0.03, [1500, 6000], 0.4), 0.3]) },
  land: { seconds: 0.28, variants: 3, gain: 0.42, render: (sr, r) => layer(sr, 0.28, [thud(sr, r, 0.2, 260, 0.07, 0.5), 1], [crunch(sr, r, 0.28, 3500, 0.06, [1000, 6000]), 0.6], [burst(sr, r, 0.08, { type: "bandpass", freq: 1800, q: 0.8, attack: 0.001, decay: 0.03 }), 0.25, 0.01]) },
  slide: {
    seconds: 0.65, variants: 3, gain: 0.34,
    render: (sr, r) => {
      const n = length(0.65, sr), shape = env(n, sr, 0.04, 0.25, 0.3);
      return mul(layer(sr, 0.65, [filtered(pink(n, r), "bandpass", sweep(1600, 1100, 0.6), 0.8, sr), 1], [grains(n, sr, r, { rate: 6000, size: [0.0005, 0.0015], band: [1500, 7000], gain: 0.35 }), 0.9], [filtered(white(n, r), "lowpass", 250, 0.7, sr), 0.15]), shape);
    },
  },
  swish: { seconds: 0.32, variants: 3, gain: 0.28, render: (sr, r) => swish(sr, r, 0.32, 1400, 500, 1.6, 0.1, 0.18) },
  "pass-by": { seconds: 0.44, variants: 3, gain: 0.22, render: (sr, r) => swish(sr, r, 0.44, 900, 300, 1.8, 0.16, 0.22) },

  // --- Rewards -------------------------------------------------------------
  coin: { seconds: 0.6, variants: 2, gain: 0.32, render: (sr, r) => layer(sr, 0.6, [bell(sr, r, 0.6, 1976, 0.35), 0.7], [bell(sr, r, 0.55, 2637, 0.4), 0.9, 0.055]) },
  precise: { seconds: 0.55, variants: 2, gain: 0.34, render: (sr, r) => layer(sr, 0.55, [lyre(sr, r, 0.55, [86], { decay: 0.6, brightness: 0.7 }), 1], [swish(sr, r, 0.2, 3000, 1500, 1.4, 0.01, 0.1), 0.3]) },
  rescue: { seconds: 1.5, variants: 2, gain: 0.5, render: (sr, r) => layer(sr, 1.5, [lyre(sr, r, 1.5, [62, 66, 69, 74], { spacing: 0.07, decay: 1.5 }), 1], [lyre(sr, r, 1.5, [50], { decay: 1.6, brightness: 0.4 }), 0.6]) },
  blessing: {
    seconds: 1.9, variants: 3, gain: 0.34,
    render: (sr, r) => {
      const out = new Float32Array(length(1.9, sr)), notes = [86, 88, 90, 93, 95];
      for (let i = 0; i < 5; i++) mix(out, bell(sr, r, 1.4, hz(notes[Math.floor(r() * notes.length)]), 1.1, [1, 2.76, 5.4], [1, 0.3, 0.12]), 0.4 + r() * 0.3, Math.round(r() * 0.5 * sr));
      return out;
    },
  },
  relic: { seconds: 1.4, variants: 2, gain: 0.36, render: (sr, r) => layer(sr, 1.4, [bell(sr, r, 1.4, hz(81), 1.1, [1, 2.1, 3.9], [1, 0.4, 0.2]), 0.6], [bell(sr, r, 1.3, hz(88), 1, [1, 2.1, 3.9], [1, 0.4, 0.2]), 0.5, 0.09], [burst(sr, r, 1.2, { type: "highpass", freq: 6000, q: 0.7, attack: 0.2, decay: 0.8 }), 0.15]) },

  // --- Harm ----------------------------------------------------------------
  hit: { seconds: 0.5, variants: 3, gain: 1, render: (sr, r) => softClip(layer(sr, 0.5, [thud(sr, r, 0.3, 420, 0.1, 0.6), 1], [burst(sr, r, 0.12, { type: "bandpass", freq: 900, q: 0.9, attack: 0.0008, decay: 0.05 }), 0.5], [crunch(sr, r, 0.5, 1500, 0.08, [700, 4000], 0.5, [0.002, 0.008]), 0.5]), 1.6) },
  "hull-crack": { seconds: 0.6, variants: 3, gain: 1, render: (sr, r) => layer(sr, 0.6, [burst(sr, r, 0.04, { type: "highpass", freq: 1800, q: 0.7, attack: 0.0003, decay: 0.02 }), 1], [crunch(sr, r, 0.35, 4000, 0.06, [1500, 7000], 0.8, [0.0004, 0.002]), 0.8], [modal(length(0.2, sr), sr, [{ freq: 220, decay: 0.04, gain: 0.6 }, { freq: 480, decay: 0.03, gain: 0.4 }, { freq: 1100, decay: 0.02, gain: 0.3 }, { freq: 2300, decay: 0.012, gain: 0.2 }], r), 0.8], [mul(creaking(sr, r, 0.32, () => 260, 900), env(length(0.32, sr), sr, 0.02, 0.2)), 0.25, 0.08]) },
  splash: { seconds: 0.9, variants: 3, gain: 0.45, render: (sr, r) => layer(sr, 0.9, [burst(sr, r, 0.08, { type: "bandpass", freq: 1100, q: 0.9, attack: 0.001, decay: 0.03 }), 0.3], [burst(sr, r, 0.9, { type: "highpass", freq: 1800, q: 0.7, attack: 0.01, decay: 0.6 }), 0.6], [bubbles(sr, r, 0.9, 40, [800, 4000], 0.7), 0.6], [bubbles(sr, r, 0.9, 10, [200, 500], 0.4, 0.5), 0.5]) },
  "splash-big": { seconds: 1.6, variants: 2, gain: 0.6, render: (sr, r) => layer(sr, 1.6, [thud(sr, r, 0.5, 300, 0.14, 0.4), 0.5], [burst(sr, r, 1.6, { type: "highpass", freq: 1500, q: 0.7, attack: 0.02, decay: 1 }), 0.7], [bubbles(sr, r, 1.6, 80, [600, 4000], 1.2, 0.5), 0.6], [bubbles(sr, r, 1.6, 25, [200, 600], 0.9, 0.4), 0.5]) },

  // --- The Cyclops' cave ---------------------------------------------------
  "giant-step": { seconds: 1, variants: 3, gain: 0.7, rate: 24000, render: (sr, r) => softClip(layer(sr, 1, [mul(tone(length(1, sr), sr, glide(58, 30, 0.08)), env(length(1, sr), sr, 0.002, 0.45)), 1], [burst(sr, r, 1, { type: "lowpass", freq: 140, q: 0.8, attack: 0.01, decay: 0.6, color: "brown" }), 0.9], [debris(sr, r, 1, 120, 0.3, [400, 2500], 0.4), 0.4, 0.06]), 1.3) },
  windup: {
    seconds: 1.25, variants: 2, gain: 0.55, rate: 24000,
    render: (sr, r) => {
      const n = length(1.25, sr);
      const rumble = filtered(brown(n, r), "lowpass", sweep(80, 280, 1.1), 1.2, sr);
      const grind = grains(n, sr, r, { rate: t => 300 + 900 * t, size: [0.003, 0.01], band: [200, 1500], gain: 0.5 });
      const strain = softClip(mouth(sr, glottal(sr, r, 0.9, t => 75 + 20 * t, { jitter: 0.12, shimmer: 0.45, doubling: 0.55, breath: 1.3 }), () => 400, () => 900), 3);
      return mul(layer(sr, 1.25, [rumble, 1], [grind, 0.6], [mul(strain, env(strain.length, sr, 0.3, 0.3, 0.3)), 0.45, 0.25]), env(n, sr, 0.8, 0.4));
    },
  },
  throw: {
    seconds: 0.8, variants: 2, gain: 0.6, rate: 24000,
    render: (sr, r) => {
      const effort = softClip(mouth(sr, glottal(sr, r, 0.3, t => 110 - 80 * t, { jitter: 0.14, shimmer: 0.5, doubling: 0.6, breath: 1.4 }), () => 600, () => 1050), 3.5);
      return layer(sr, 0.8, [burst(sr, r, 0.8, { type: "bandpass", freq: t => (t < 0.3 ? 200 + 2000 * t : 800 - 900 * (t - 0.3)), q: 1.4, attack: 0.15, decay: 0.4, color: "pink" }), 1], [mul(effort, env(effort.length, sr, 0.02, 0.2)), 0.4]);
    },
  },
  crash: { seconds: 1.7, variants: 3, gain: 0.95, render: (sr, r) => softClip(layer(sr, 1.7, [mul(tone(length(1.7, sr), sr, glide(68, 28, 0.06)), env(length(1.7, sr), sr, 0.002, 0.55)), 1], [burst(sr, r, 0.06, { type: "highpass", freq: 1200, q: 0.7, attack: 0.0003, decay: 0.03 }), 0.9], [modal(length(0.8, sr), sr, [{ freq: 95, decay: 0.4, gain: 0.6 }, { freq: 160, decay: 0.3, gain: 0.4 }, { freq: 260, decay: 0.2, gain: 0.3 }], r), 0.7], [debris(sr, r, 1.7, 2500, 0.25, [300, 4000]), 0.7], [burst(sr, r, 1.7, { type: "lowpass", freq: 120, q: 0.8, attack: 0.02, decay: 1.2, color: "brown" }), 0.7]), 1.5) },
  roar: {
    seconds: 2.2, variants: 2, gain: 0.319, rate: 24000,
    render: (sr, r) => {
      const throat = glottal(sr, r, 2.2, t => (t < 0.3 ? 92 + 160 * t : 140 - 40 * (t - 0.3)), { jitter: 0.16, shimmer: 0.55, doubling: 0.65, breath: 1.6 });
      const voice = mouth(sr, throat, t => lerp(420, 740, t / 0.35) - lerp(0, 320, (t - 1.2) / 1), t => lerp(860, 1250, t / 0.35) - lerp(0, 430, (t - 1.2) / 1));
      return mul(softClip(mix(voice, filtered(throat, "lowpass", 220, 0.8, sr), 0.3), 4.5), env(length(2.2, sr), sr, 0.18, 0.75, 1.2));
    },
  },
  wool: { seconds: 0.7, variants: 2, gain: 0.28, render: (sr, r) => { const n = length(0.7, sr), shape = env(n, sr, 0.15, 0.4); return layer(sr, 0.7, [mul(filtered(pink(n, r), "bandpass", 2500, 0.6, sr), shape), 0.6], [mul(grains(n, sr, r, { rate: 900, size: [0.001, 0.003], band: [2000, 6000], gain: 0.3 }), shape), 0.5]); } },

  // --- Circe's potions -----------------------------------------------------
  "glass-tick": { seconds: 0.15, variants: 3, gain: 0.26, render: (sr, r) => modal(length(0.15, sr), sr, [{ freq: 2900 + r() * 300, decay: 0.07, gain: 1 }, { freq: 6100, decay: 0.05, gain: 0.5 }, { freq: 8800, decay: 0.03, gain: 0.3 }], r) },
  clink: { seconds: 0.3, variants: 3, gain: 0.3, render: (sr, r) => layer(sr, 0.3, [bell(sr, r, 0.2, 2400, 0.12, [1, 2.4, 4.6], [1, 0.4, 0.2]), 1], [bell(sr, r, 0.2, 3100, 0.1, [1, 2.4, 4.6], [1, 0.4, 0.2]), 0.8, 0.04]) },
  plop: { seconds: 0.3, variants: 3, gain: 0.4, render: (sr, r) => layer(sr, 0.3, [bubbles(sr, r, 0.12, 1, [300, 320], 0.001, 1), 1], [burst(sr, r, 0.05, { type: "bandpass", freq: 2000, q: 1, attack: 0.001, decay: 0.03 }), 0.3], [bubbles(sr, r, 0.12, 1, [600, 700], 0.001, 0.6), 1, 0.06]) },
  fizz: { seconds: 0.8, variants: 3, gain: 0.36, render: (sr, r) => { const n = length(0.8, sr); return layer(sr, 0.8, [bubbles(sr, r, 0.8, 60, [1500, 5000], 0.7, 0.4), 1], [mul(grains(n, sr, r, { rate: 3500, size: [0.0003, 0.001], band: [4000, 11000], gain: 0.4 }), env(n, sr, 0.01, 0.55)), 0.7]); } },
  curse: {
    seconds: 1.1, variants: 2, gain: 0.397,
    render: (sr, r) => {
      const n = length(1.1, sr), low = filtered(mix(tone(n, sr, 73.4, "saw"), tone(n, sr, 77.8, "saw")), "lowpass", 420, 1, sr);
      return softClip(mul(layer(sr, 1.1, [filtered(pink(n, r), "bandpass", sweep(200, 700, 1), 3, sr), 1], [low, 0.4]), env(n, sr, 0.4, 0.4)), 1.4);
    },
  },

  // --- The Sirens ----------------------------------------------------------
  "siren-note": {
    seconds: 1, variants: 2, gain: 0.297, rate: 24000,
    render: (sr, r) => {
      const out = new Float32Array(length(1, sr));
      for (let v = 0; v < 4; v++) mix(out, sung(sr, r, 1, hz(60), v % 2 ? OH : AH, { detune: 1 + (v - 1.5) * 0.004 }), 0.25);
      for (let v = 0; v < 2; v++) mix(out, sung(sr, r, 1, hz(72), OH, { detune: 1 + (v - 0.5) * 0.004 }), 0.2);
      return out;
    },
  },
  lyre: { seconds: 1, variants: 3, gain: 0.45, render: (sr, r) => lyre(sr, r, 1, [60], { decay: 1.1, level: 1 }) },
  // The rhythm passage's backing, tuned to its C minor: a frame drum on each
  // bar, a light tick on the other beats, a sung chord under each section, a
  // bright chime on a perfect strike and a dull string on a miss.
  "beat-drum": { seconds: 0.7, variants: 2, gain: 0.5, rate: 24000, render: (sr, r) => layer(sr, 0.7, [thud(sr, r, 0.7, 160, 0.28, 0.7), 1], [modal(length(0.4, sr), sr, [{ freq: 110, decay: 0.25, gain: 1 }, { freq: 172, decay: 0.15, gain: 0.4 }], r), 0.6]) },
  "beat-tick": { seconds: 0.25, variants: 3, gain: 0.2, render: (sr, r) => burst(sr, r, 0.25, { type: "bandpass", freq: 5200, q: 1.2, attack: 0.002, decay: 0.07 }) },
  "beat-pad": {
    seconds: 7, variants: 1, gain: 0.3, rate: 24000,
    render: (sr, r) => {
      const out = new Float32Array(length(7, sr));
      const midi = (m: number) => 440 * 2 ** ((m - 69) / 12);
      for (const [m, vowel] of [[48, AH], [55, OH], [63, AH], [67, OH]] as const) mix(out, sung(sr, r, 7, midi(m), vowel, { vibrato: 0.003, breath: 0.08 }), 0.22);
      return mul(out, env(out.length, sr, 1.2, 2.5, 3.3));
    },
  },
  "perfect-chime": { seconds: 0.8, variants: 2, gain: 0.3, render: (sr, r) => layer(sr, 0.8, [lyre(sr, r, 0.8, [84, 91], { spacing: 0.02, decay: 0.7, brightness: 0.75 }), 1], [burst(sr, r, 0.5, { type: "highpass", freq: 8000, q: 0.7, attack: 0.005, decay: 0.3 }), 0.15]) },
  "note-miss": { seconds: 0.6, variants: 2, gain: 0.38, render: (sr, r) => layer(sr, 0.6, [lyre(sr, r, 0.6, [47, 48], { spacing: 0.01, decay: 0.35, brightness: 0.2 }), 1], [thud(sr, r, 0.3, 200, 0.1), 0.4]) },
  "song-won": { seconds: 1.6, variants: 1, gain: 0.5, render: (sr, r) => layer(sr, 1.6, [lyre(sr, r, 1.6, [72, 74, 76, 79, 81, 84, 86, 88], { spacing: 0.045, decay: 1.2, brightness: 0.6 }), 1], [burst(sr, r, 1.2, { type: "highpass", freq: 7000, q: 0.7, attack: 0.2, decay: 0.8 }), 0.1]) },
  "song-lost": { seconds: 1.3, variants: 1, gain: 0.5, render: (sr, r) => layer(sr, 1.3, [lyre(sr, r, 1.3, [50, 51, 45], { spacing: 0.012, decay: 1.2, brightness: 0.35 }), 1], [burst(sr, r, 1.3, { type: "lowpass", freq: 300, q: 1, attack: 0.3, decay: 0.7, color: "brown" }), 0.5]) },

  // --- Scylla and Charybdis -------------------------------------------------
  hiss: { seconds: 0.9, variants: 2, gain: 0.3, render: (sr, r) => { const n = length(0.9, sr); return mul(filtered(filtered(white(n, r), "highpass", 3000, 0.7, sr), "bandpass", 6500, 0.6, sr), env(n, sr, 0.12, 0.3, 0.4)); } },
  strike: { seconds: 0.32, variants: 3, gain: 0.8, render: (sr, r) => layer(sr, 0.32, [swish(sr, r, 0.32, 2600, 700, 1.5, 0.015, 0.16), 1], [burst(sr, r, 0.02, { type: "highpass", freq: 3000, q: 0.7, attack: 0.0002, decay: 0.006 }), 0.5, 0.2]) },
  clang: { seconds: 1.3, variants: 3, gain: 0.55, render: (sr, r) => layer(sr, 1.3, [bell(sr, r, 1.3, 420, 1.2, [1, 1.59, 2.14, 2.3, 2.65, 3.16, 3.94, 5.4], [1, 0.8, 0.6, 0.5, 0.45, 0.35, 0.25, 0.15]), 0.8], [burst(sr, r, 0.03, { type: "highpass", freq: 2000, q: 0.7, attack: 0.0005, decay: 0.02 }), 0.6], [thud(sr, r, 0.12, 300, 0.05), 0.5]) },
  oar: { seconds: 0.9, variants: 3, gain: 0.32, render: (sr, r) => layer(sr, 0.9, [burst(sr, r, 0.9, { type: "bandpass", freq: t => (t < 0.25 ? 500 + 3200 * t : 1300 - 1100 * (t - 0.25)), q: 0.9, attack: 0.18, hold: 0.1, decay: 0.35, color: "pink" }), 0.8], [bubbles(sr, r, 0.6, 10, [700, 2500], 0.5), 0.4, 0.3], [burst(sr, r, 0.3, { type: "highpass", freq: 2500, q: 0.7, attack: 0.01, decay: 0.2 }), 0.25, 0.15], [mul(creaking(sr, r, 0.25, () => 300, 900), env(length(0.25, sr), sr, 0.05, 0.15)), 0.12]) },

  // --- Ithaca's bow --------------------------------------------------------
  "bow-draw": { seconds: 0.45, variants: 3, gain: 0.24, render: (sr, r) => layer(sr, 0.45, [mul(creaking(sr, r, 0.45, t => 320 + 260 * t, 1500), env(length(0.45, sr), sr, 0.2, 0.2)), 1], [burst(sr, r, 0.45, { type: "highpass", freq: 4000, q: 0.7, attack: 0.25, decay: 0.15 }), 0.1]) },
  "bow-release": { seconds: 0.6, variants: 2, gain: 0.5, render: (sr, r) => layer(sr, 0.6, [string(length(0.6, sr), sr, 98, { decay: 0.45, brightness: 0.9, position: 0.08, damping: 0.02, rand: r }), 1], [burst(sr, r, 0.02, { type: "highpass", freq: 2000, q: 0.7, attack: 0.0005, decay: 0.015 }), 0.6], [thud(sr, r, 0.1, 350, 0.03), 0.4]) },
  arrow: { seconds: 0.45, variants: 3, gain: 0.32, render: (sr, r) => { const n = length(0.45, sr), flutter = tone(n, sr, 60).map(v => 0.75 + 0.25 * v); return mul(swish(sr, r, 0.45, 3500, 1200, 2, 0.05, 0.3), flutter); } },
  thunk: { seconds: 0.3, variants: 3, gain: 0.706, render: (sr, r) => layer(sr, 0.3, [modal(length(0.3, sr), sr, [{ freq: 250, decay: 0.035, gain: 1 }, { freq: 560, decay: 0.025, gain: 0.6 }, { freq: 1250, decay: 0.018, gain: 0.4 }, { freq: 2600, decay: 0.01, gain: 0.25 }], r), 1], [burst(sr, r, 0.02, { type: "highpass", freq: 2500, q: 0.7, attack: 0.0003, decay: 0.008 }), 0.5], [thud(sr, r, 0.1, 300, 0.04), 0.6]) },
  // A struck bronze bowl, its two nearly equal modes beating slowly as it fades: the temple's own voice.
  "temple-bowl": { seconds: 5, variants: 2, gain: 0.334, rate: 24000, render: (sr, r) => { const f = 130 + r() * 8; return layer(sr, 5, [bell(sr, r, 5, f, 3.4, [1, 2.74, 5.3, 8.6], [1, 0.5, 0.22, 0.08]), 0.8], [bell(sr, r, 5, f * 1.006, 3.2, [1, 2.76], [0.8, 0.3]), 0.6], [thud(sr, r, 0.2, 240, 0.07), 0.25]); } },
  // Breath rising from the chasm under the tripod.
  vapour: { seconds: 3.4, variants: 2, gain: 0.3, rate: 24000, render: (sr, r) => layer(sr, 3.4, [burst(sr, r, 3.4, { type: "bandpass", freq: t => 260 + 460 * Math.sin(Math.PI * Math.min(1, t / 3)), q: 0.9, attack: 1.1, hold: 0.4, decay: 1.8, color: "pink" }), 1], [burst(sr, r, 3.4, { type: "lowpass", freq: 160, q: 0.8, attack: 0.9, decay: 2.2, color: "brown" }), 0.7]) },
  ting: { seconds: 0.4, variants: 2, gain: 0.22, render: (sr, r) => bell(sr, r, 0.4, 2637, 0.25, [1, 2.32, 3.53], [1, 0.4, 0.2]) },

  // --- Sea and storm ---------------------------------------------------------
  flap: { seconds: 0.3, variants: 3, gain: 0.34, render: (sr, r) => { const n = length(0.3, sr), flutter = tone(n, sr, 24).map(v => 0.6 + 0.4 * v); return layer(sr, 0.3, [mul(burst(sr, r, 0.3, { type: "lowpass", freq: 1800, q: 0.7, attack: 0.01, decay: 0.15 }), flutter), 1], [thud(sr, r, 0.1, 300, 0.04), 0.4]); } },
  gust: { seconds: 1.3, variants: 3, gain: 0.32, render: (sr, r) => layer(sr, 1.3, [burst(sr, r, 1.3, { type: "bandpass", freq: t => 400 + 500 * Math.sin(Math.PI * Math.min(1, t / 1.1)), q: 1.5, attack: 0.4, hold: 0.2, decay: 0.5, color: "pink" }), 1], [burst(sr, r, 1.3, { type: "bandpass", freq: sweep(1400, 1700, 1.2), q: 12, attack: 0.5, decay: 0.5, color: "pink" }), 0.15]) },
  hop: { seconds: 0.3, variants: 3, gain: 0.36, render: (sr, r) => layer(sr, 0.3, [burst(sr, r, 0.2, { type: "bandpass", freq: 1800, q: 0.8, attack: 0.002, decay: 0.12 }), 0.6], [modal(length(0.2, sr), sr, [{ freq: 300, decay: 0.06, gain: 0.6 }, { freq: 700, decay: 0.04, gain: 0.4 }], r), 1]) },
  driftwood: { seconds: 0.6, variants: 2, gain: 0.4, render: (sr, r) => layer(sr, 0.6, [modal(length(0.3, sr), sr, [{ freq: 190, decay: 0.06, gain: 1 }, { freq: 430, decay: 0.04, gain: 0.6 }, { freq: 980, decay: 0.03, gain: 0.3 }], r), 1], [lyre(sr, r, 0.5, [74], { decay: 0.5 }), 0.6, 0.08]) },
  charge: {
    seconds: 1.6, variants: 2, gain: 0.4,
    render: (sr, r) => {
      const n = length(1.6, sr), buzz = filtered(tone(n, sr, 50, "square"), "bandpass", 1600, 1.5, sr);
      return mul(layer(sr, 1.6, [grains(n, sr, r, { rate: t => 100 + 1500 * t, size: [0.0003, 0.0015], band: [2500, 10000], gain: 0.8 }), 1], [mul(buzz, env(n, sr, 1.4, 0.2)), 0.12]), env(n, sr, 1.3, 0.3));
    },
  },
  thunder: { seconds: 3.2, variants: 3, gain: 0.95, render: (sr, r) => softClip(layer(sr, 3.2, [burst(sr, r, 0.1, { type: "highpass", freq: 800, q: 0.7, attack: 0.001, decay: 0.07 }), 1], [crunch(sr, r, 0.8, 3000, 0.15, [1000, 6000], 0.8, [0.001, 0.004]), 0.7], [thud(sr, r, 1, 180, 0.5, 0.6), 0.8], [rolling(sr, r, 3.2, 0.05), 1]), 1.5) },

  // --- Ambience one-shots ------------------------------------------------------
  drip: {
    seconds: 0.25, variants: 4, gain: 0.3,
    render: (sr, r) => {
      // A falling drop rings as a bubble whose pitch shoots up as it closes.
      const n = length(0.25, sr), base = 500 + r() * 400, plip = length(0.06, sr);
      return layer(sr, 0.25,
        [mul(tone(n, sr, t => base * (1 + 1.4 * Math.min(1, t / 0.005))), env(n, sr, 0.0005, 0.025)), 1],
        [burst(sr, r, 0.01, { type: "bandpass", freq: 3000, q: 1, attack: 0.0002, decay: 0.004 }), 0.3],
        [mul(tone(plip, sr, t => base * 1.3 * (1 + 1.2 * Math.min(1, t / 0.004))), env(plip, sr, 0.0005, 0.018)), 0.3, 0.07 + r() * 0.06]);
    },
  },
  rumble: { seconds: 3, variants: 2, gain: 0.5, rate: 24000, render: (sr, r) => layer(sr, 3, [burst(sr, r, 3, { type: "lowpass", freq: 110, q: 0.8, attack: 1, hold: 0.5, decay: 1.5, color: "brown" }), 1], [debris(sr, r, 3, 60, 1.5, [500, 2500], 0.3), 0.4, 0.6]) },
  bird: {
    seconds: 1.1, variants: 4, gain: 0.18,
    render: (sr, r) => {
      const out = new Float32Array(length(1.1, sr)), chirps = 3 + Math.floor(r() * 4), base = 2600 + r() * 1400;
      for (let c = 0, at = 0; c < chirps; c++, at += 0.08 + r() * 0.12) {
        const m = length(0.07, sr), up = 1.2 + r() * 0.6;
        mix(out, mul(tone(m, sr, t => base * (1 + (up - 1) * Math.sin((Math.PI * t) / 0.07))), env(m, sr, 0.008, 0.05)), 0.7, Math.round(at * sr));
      }
      return out;
    },
  },
  creak: { seconds: 0.9, variants: 3, gain: 0.22, render: (sr, r) => { const body = 950 + r() * 300; return mul(creaking(sr, r, 0.9, t => 260 + 160 * Math.sin((Math.PI * t) / 0.9), body), env(length(0.9, sr), sr, 0.2, 0.3, 0.3)); } },
  // A rope taking the strain: a slow, low stretch of fibres (the voyage's sheets and braces).
  rope: { seconds: 1.1, variants: 3, gain: 0.2, render: (sr, r) => { const body = 520 + r() * 160; return layer(sr, 1.1, [mul(creaking(sr, r, 1.1, t => 120 + 90 * t + 30 * Math.sin(t * 9), body), env(length(1.1, sr), sr, 0.35, 0.25, 0.4)), 1], [burst(sr, r, 1.1, { type: "bandpass", freq: 2400, q: 1.4, attack: 0.4, decay: 0.5, color: "pink" }), 0.08]); } },
  "crew-murmur": {
    seconds: 1.15, variants: 3, gain: 0.14, rate: 24000,
    render: (sr, random) => {
      const signal = new Float32Array(length(1.15, sr));
      const pitch = 94 + random() * 38, accent = 0.42 + random() * 0.16;
      let phase = 0;
      for (let i = 0; i < signal.length; i++) {
        const t = i / sr;
        phase += 2 * Math.PI * (pitch + 12 * Math.sin(t * 4.3) - t * 15) / sr;
        const syllables = Math.exp(-(((t - 0.21) / 0.091) ** 2)) + 0.73 * Math.exp(-(((t - accent) / 0.13) ** 2)) + 0.34 * Math.exp(-(((t - 0.83) / 0.12) ** 2));
        const vowel = Math.sin(phase) * 0.57 + Math.sin(phase * 2) * 0.26 + Math.sin(phase * 5) * 0.11 + Math.sin(phase * 8) * 0.06;
        signal[i] = (vowel + (random() - 0.5) * 0.16) * syllables;
      }
      return filtered(signal, "lowpass", 960, 0.65, sr);
    },
  },
  // A wave slapping the hull: a hollow knock and the wash running off.
  slap: { seconds: 1.2, variants: 3, gain: 0.4, render: (sr, r) => layer(sr, 1.2, [thud(sr, r, 0.25, 140, 0.09, 0.5), 0.8], [burst(sr, r, 1.1, { type: "lowpass", freq: 900, q: 0.7, attack: 0.01, decay: 0.7, color: "pink" }), 0.6], [bubbles(sr, r, 1.1, 18, [300, 1400], 0.8, 0.5), 0.35, 0.05]) },
  "distant-thunder": { seconds: 3.5, variants: 3, gain: 0.45, rate: 24000, render: (sr, r) => rolling(sr, r, 3.5, 0.4) },

  // --- Ambience loops (stereo, seamless) ----------------------------------------
  "cave-air": { seconds: 10, variants: 1, gain: 0.3, rate: 24000, loop: true, render: (sr, r) => loop(sr, r, 10, (n, rr) => mix(mul(filtered(pink(n, rr), "bandpass", 220, 1, sr), wander(n, sr, rr, 0.15).map(v => 0.6 + 0.4 * v)), filtered(brown(n, rr), "lowpass", 90, 0.7, sr), 0.3)) },
  torch: {
    seconds: 8, variants: 1, gain: 0.26, loop: true,
    render: (sr, r) => loop(sr, r, 8, (n, rr) => layer(sr, 8.5,
      [mul(filtered(pink(n, rr), "bandpass", 700, 0.6, sr), wander(n, sr, rr, 4).map(v => 0.4 + 0.6 * v)), 0.5],
      [crackles(sr, rr, n, 4), 1.4],
      [grains(n, sr, rr, { rate: 1, size: [0.003, 0.01], band: [600, 2500], gain: 1.4 }), 0.5])),
  },
  sea: {
    seconds: 10, variants: 1, gain: 0.25, loop: true,
    render: (sr, r) => loop(sr, r, 10, (n, rr) => {
      // Waves roll in, crash and wash back: brightness and level rise and fall together.
      const starts = [0, 4.4 + rr() * 0.8, 8.6 + rr() * 0.6, 12.8], sizes = starts.map(() => 0.6 + 0.4 * rr());
      const crest = (t: number) => {
        let c = 0;
        starts.forEach((s, i) => { const x = (t - s) / 5.5; if (x >= 0 && x < 1) c = Math.max(c, sizes[i] * (x < 0.18 ? (x / 0.18) ** 2 : Math.exp(-(x - 0.18) * 5))); });
        return c;
      };
      const level = new Float32Array(n);
      for (let i = 0; i < n; i++) level[i] = 0.12 + crest(i / sr);
      const wash = mul(filtered(pink(n, rr), "lowpass", t => 400 + 2000 * crest(t), 0.7, sr), level);
      const foam = mul(filtered(white(n, rr), "highpass", 2500, 0.7, sr), level.map(v => v * v));
      return mix(mix(wash, foam, 0.25), mul(filtered(brown(n, rr), "lowpass", 150, 0.7, sr), level), 0.3);
    }),
  },
  wind: {
    seconds: 10, variants: 1, gain: 0.36, loop: true,
    render: (sr, r) => loop(sr, r, 10, (n, rr) => {
      const gusts = wander(n, sr, rr, 0.4);
      return layer(sr, 10.5,
        [mul(filtered(pink(n, rr), "bandpass", 450, 0.7, sr), gusts.map(v => 0.3 + 0.7 * v)), 0.9],
        [mul(filtered(pink(n, rr), "bandpass", t => 1100 + 250 * Math.sin(2 * Math.PI * 0.13 * t), 12, sr), gusts.map(v => v * v)), 0.35],
        [mul(filtered(pink(n, rr), "highpass", 3000, 0.7, sr), gusts), 0.1]);
    }),
  },
  rain: { seconds: 8, variants: 1, gain: 0.34, loop: true, render: (sr, r) => loop(sr, r, 8, (n, rr) => layer(sr, 8.5, [grains(n, sr, rr, { rate: 1500, size: [0.001, 0.003], band: [2000, 8000], gain: 0.5 }), 1], [filtered(pink(n, rr), "highpass", 1500, 0.7, sr), 0.25], [filtered(brown(n, rr), "lowpass", 250, 0.7, sr), 0.3])) },
  whirlpool: {
    seconds: 8, variants: 1, gain: 0.4, rate: 24000, loop: true,
    render: (sr, r) => loop(sr, r, 8, (n, rr) => {
      const swirl = tone(n, sr, 0.25, "sine", rr()).map(v => 0.55 + 0.45 * v);
      return layer(sr, 8.5, [mul(filtered(brown(n, rr), "lowpass", 300, 0.8, sr), swirl), 1], [filtered(pink(n, rr), "bandpass", t => 700 + 250 * Math.sin(2 * Math.PI * 0.5 * t), 0.6, sr), 0.4], [bubbles(sr, rr, 8.5, 60, [200, 600], 8.4, 0.3), 0.5]);
    }),
  },
  "garden-air": {
    seconds: 10, variants: 1, gain: 0.24, loop: true,
    render: (sr, r) => loop(sr, r, 10, (n, rr) => {
      const out = mul(filtered(pink(n, rr), "bandpass", 900, 0.4, sr), wander(n, sr, rr, 0.25).map(v => 0.4 + 0.6 * v));
      // Leaves stir now and then rather than all the time.
      for (let k = 0; k < 3; k++) {
        const m = length(0.7, sr);
        mix(out, mul(grains(m, sr, rr, { rate: 900, size: [0.001, 0.003], band: [2500, 8000], gain: 0.35 }), env(m, sr, 0.25, 0.4)), 0.8, Math.round(rr() * (n - m)));
      }
      return out;
    }),
  },
  "hall-air": { seconds: 8, variants: 1, gain: 0.16, loop: true, render: (sr, r) => loop(sr, r, 8, (n, rr) => mix(filtered(pink(n, rr), "bandpass", 380, 0.4, sr), filtered(brown(n, rr), "lowpass", 120, 0.7, sr), 0.2)) },
  /** Water running between the lotus beds: a brook's chatter of small bubbles over a soft wash. */
  stream: {
    seconds: 9, variants: 1, gain: 0.2, loop: true,
    render: (sr, r) => loop(sr, r, 9, (n, rr) => layer(sr, 9.5,
      [mul(filtered(pink(n, rr), "bandpass", 1800, 0.6, sr), wander(n, sr, rr, 0.6).map(v => 0.5 + 0.5 * v)), 0.5],
      [bubbles(sr, rr, 9.5, 420, [500, 2600], 9.4, 0.22), 1],
      [bubbles(sr, rr, 9.5, 60, [250, 600], 9.4, 0.3), 0.6])),
  },

  // --- The interface, one voice per purpose ---------------------------------
  /** Hover: a small bronze bowl touched with a felt mallet. Quiet and short, so it can repeat. */
  "ui-hover": { seconds: 0.45, variants: 4, gain: 0.079, render: (sr, r) => { const n = length(0.45, sr), f = 1480 * (0.97 + r() * 0.06); return mul(modal(n, sr, [{ freq: f, decay: 0.36, gain: 1 }, { freq: f * 2.71, decay: 0.16, gain: 0.32 }, { freq: f * 5.12, decay: 0.07, gain: 0.12 }], r), env(n, sr, 0.004, 0.5)); } },
  /** A button: a soft brass latch, pressed and released. */
  "ui-click": {
    seconds: 0.14, variants: 3, gain: 0.369,
    render: (sr, r) => { const press = (f: number) => modal(length(0.05, sr), sr, [{ freq: f, decay: 0.014, gain: 1 }, { freq: f * 2.13, decay: 0.009, gain: 0.4 }, { freq: f * 3.4, decay: 0.006, gain: 0.2 }], r); return layer(sr, 0.14, [press(2300 + r() * 200), 1], [thud(sr, r, 0.05, 900, 0.02, 0.2), 0.5], [press(3100 + r() * 200), 0.45, 0.035 + r() * 0.01]); },
  },
  /** Back: the same latch, lower, easing shut. */
  "ui-back-latch": {
    seconds: 0.2, variants: 2, gain: 0.25,
    render: (sr, r) => layer(sr, 0.2, [modal(length(0.08, sr), sr, [{ freq: 1500, decay: 0.02, gain: 1 }, { freq: 3300, decay: 0.012, gain: 0.35 }], r), 1], [thud(sr, r, 0.08, 600, 0.03, 0.3), 0.6], [swish(sr, r, 0.18, 1800, 700, 1.2, 0.02, 0.12), 0.25]),
  },
  /** Choosing a tab, an option or an island: one lyre string and a bronze tick. */
  "ui-choose": {
    seconds: 0.5, variants: 3, gain: 0.178,
    render: (sr, r) => layer(sr, 0.5, [lyre(sr, r, 0.5, [81 + [0, 2, 4][Math.floor(r() * 3)]], { decay: 0.45, brightness: 0.6, level: 0.8 }), 1], [modal(length(0.12, sr), sr, [{ freq: 2900, decay: 0.05, gain: 1 }, { freq: 6100, decay: 0.03, gain: 0.3 }], r), 0.25]),
  },
  /** A switch: a latch and a faint high bell. */
  "ui-toggle": {
    seconds: 0.3, variants: 2, gain: 0.2,
    render: (sr, r) => layer(sr, 0.3, [modal(length(0.06, sr), sr, [{ freq: 2600, decay: 0.012, gain: 1 }, { freq: 5400, decay: 0.008, gain: 0.3 }], r), 1], [bell(sr, r, 0.3, 3150, 0.22, [1, 2.4], [1, 0.3]), 0.3, 0.02]),
  },
  /** Opening a panel: air rising past glass. */
  "ui-open": {
    seconds: 0.7, variants: 2, gain: 0.12,
    render: (sr, r) => layer(sr, 0.7, [swish(sr, r, 0.6, 500, 2600, 1.1, 0.25, 0.3), 1], [bell(sr, r, 0.45, hz(81), 0.35, [1, 2.4, 3.9], [1, 0.3, 0.1]), 0.08, 0.18], [bell(sr, r, 0.4, hz(88), 0.3, [1, 2.4, 3.9], [1, 0.3, 0.1]), 0.06, 0.3]),
  },
  /** Closing a panel: a gentle descending breath, glass settling. */
  "ui-close": {
    seconds: 0.8, variants: 2, gain: 0.13,
    render: (sr, r) => layer(sr, 0.8, [swish(sr, r, 0.75, 2400, 450, 1.1, 0.08, 0.5), 1], [bell(sr, r, 0.45, hz(86), 0.35, [1, 2.4, 3.9], [1, 0.3, 0.1]), 0.07, 0.04], [bell(sr, r, 0.5, hz(79), 0.4, [1, 2.4, 3.9], [1, 0.3, 0.1]), 0.06, 0.17]),
  },
  /** Locked: a dull knock on old wood and stone. */
  "ui-locked": { seconds: 0.3, variants: 2, gain: 0.3, render: (sr, r) => layer(sr, 0.3, [modal(length(0.2, sr), sr, [{ freq: 390, decay: 0.035, gain: 1 }, { freq: 940, decay: 0.022, gain: 0.6 }, { freq: 1730, decay: 0.012, gain: 0.35 }], r), 1], [burst(sr, r, 0.03, { type: "bandpass", freq: 1500, q: 0.8, attack: 0.0004, decay: 0.01 }), 0.6], [modal(length(0.2, sr), sr, [{ freq: 380, decay: 0.03, gain: 1 }, { freq: 900, decay: 0.02, gain: 0.5 }], r), 0.6, 0.11]) },
  /** Opening the chart: parchment unfolding, crackle by crackle, fold by fold. */
  parchment: {
    seconds: 1.1, variants: 3, gain: 0.3,
    render: (sr, r) => {
      const n = length(1.1, sr), out = new Float32Array(n);
      for (let fold = 0; fold < 3; fold++) {
        const at = 0.03 + fold * (0.24 + r() * 0.08), m = length(0.45, sr), shape = mul(env(m, sr, 0.14, 0.3), wander(m, sr, r, 9).map(v => 0.35 + 0.65 * v));
        mix(out, mul(filtered(crackles(sr, r, m, 320), "highpass", 1800, 0.7, sr), shape), 1 - fold * 0.15, Math.round(at * sr));
        mix(out, mul(grains(m, sr, r, { rate: 1400, size: [0.0003, 0.0012], band: [2500, 11000], gain: 0.45 }), shape), 0.8, Math.round(at * sr));
        mix(out, mul(filtered(pink(m, r), "bandpass", 3200, 0.7, sr), shape), 0.08, Math.round(at * sr));
      }
      return out;
    },
  },
  /** Beginning a trial: an ancient gate. The bolt is drawn, a chain ratchets, stone grinds, and the gate settles open. */
  "gate-mechanism": {
    seconds: 2.8, variants: 2, gain: 0.55,
    render: (sr, r) => {
      const n = length(2.8, sr), out = new Float32Array(n);
      mix(out, softClip(layer(sr, 0.8, [thud(sr, r, 0.6, 320, 0.26, 0.6), 1], [modal(length(0.7, sr), sr, [{ freq: 142, decay: 0.42, gain: 0.8 }, { freq: 311, decay: 0.26, gain: 0.5 }, { freq: 628, decay: 0.16, gain: 0.3 }, { freq: 1187, decay: 0.09, gain: 0.2 }], r), 0.7]), 1.2), 1);
      for (let k = 0, t = 0.22; k < 11 && t < 1.5; k++, t += 0.09 + 0.05 * Math.sin(k * 0.6) + r() * 0.03) {
        mix(out, modal(length(0.06, sr), sr, [{ freq: 880 + r() * 120, decay: 0.03, gain: 1 }, { freq: 2240 + r() * 200, decay: 0.02, gain: 0.5 }, { freq: 3720, decay: 0.012, gain: 0.25 }], r), 0.35 + 0.15 * r(), Math.round(t * sr));
      }
      const g = length(1.6, sr), grind = mul(filtered(brown(g, r), "bandpass", t => 220 + 160 * Math.sin(t * 3.1), 0.9, sr), mul(wander(g, sr, r, 3).map(v => 0.5 + 0.5 * v), env(g, sr, 0.4, 1.1, 0.2)));
      mix(out, grind, 1.6, Math.round(0.18 * sr));
      const hinge = length(1.3, sr);
      mix(out, mul(creaking(sr, r, 1.3, t => 38 + 70 * t, 620), env(hinge, sr, 0.3, 0.9, 0.15)), 0.5, Math.round(0.3 * sr));
      mix(out, mul(grains(g, sr, r, { rate: 500, size: [0.001, 0.004], band: [700, 3200], gain: 0.4 }), env(g, sr, 0.4, 1.1, 0.2)), 0.6, Math.round(0.18 * sr));
      mix(out, softClip(layer(sr, 1, [thud(sr, r, 1, 150, 0.7, 0.8), 1], [burst(sr, r, 1, { type: "lowpass", freq: 110, q: 0.8, attack: 0.01, decay: 0.8, color: "brown" }), 0.8]), 1.3), 1, Math.round(1.72 * sr));
      return out;
    },
  },
  /** Choosing a difficulty: bronze struck in ceremony over a frame drum. */
  ceremony: {
    seconds: 2, variants: 2, gain: 0.303,
    render: (sr, r) => {
      const f = 196 * (0.98 + r() * 0.04), ratios = [1, 1.47, 2.09, 2.56, 3.14, 3.76, 4.45, 5.2, 6.1, 7.3];
      const bronze = modal(length(2, sr), sr, ratios.map((k, i) => ({ freq: f * k, decay: 1.7 / (1 + i * 0.45), gain: 1 / (1 + i * 0.35) })), r);
      return layer(sr, 2, [bronze, 0.8], [burst(sr, r, 1.2, { type: "highpass", freq: 4500, q: 0.7, attack: 0.002, decay: 0.7 }), 0.12], [thud(sr, r, 0.5, 230, 0.3, 0.7), 0.7]);
    },
  },

  // --- Trial design: Gorrath, the dreambloom, the Sleeper -------------------
  /** The Cyclops breathing in the dark: a slow, rough inhale and a growling exhale from a vast chest. */
  "giant-breath": {
    seconds: 3.8, variants: 3, gain: 0.8, rate: 24000,
    render: (sr, r) => {
      const n = length(3.8, sr), out = new Float32Array(n), inhale = length(1.5, sr);
      mix(out, mul(filtered(pink(inhale, r), "bandpass", t => 260 + 340 * Math.min(1, t / 1.3), 1.3, sr), env(inhale, sr, 1.1, 0.5)), 0.9);
      mix(out, mul(filtered(glottal(sr, r, 1.5, () => 31, { jitter: 0.25, shimmer: 0.6, doubling: 0.7, breath: 2 }), "lowpass", 380, 0.7, sr), env(inhale, sr, 1, 0.6)), 0.25);
      const ex = length(2.1, sr), growl = mouth(sr, glottal(sr, r, 2.1, t => 36 - 6 * t / 2.1, { jitter: 0.22, shimmer: 0.6, doubling: 0.6, breath: 1.4 }), () => 330, () => 760, 1700);
      mix(out, mul(growl, env(ex, sr, 0.25, 1.6, 0.2)), 0.7, Math.round(1.6 * sr));
      mix(out, mul(filtered(brown(ex, r), "lowpass", 300, 0.7, sr), env(ex, sr, 0.2, 1.7)), 0.6, Math.round(1.6 * sr));
      return out;
    },
  },
  /** Stones loosening from the cave roof: a couple of heavy ones, then pebbles bouncing away. */
  pebbles: {
    seconds: 1.8, variants: 3, gain: 0.64,
    render: (sr, r) => {
      const n = length(1.8, sr), out = new Float32Array(n);
      for (let k = 0, t = 0, gap = 0.16; k < 14 && t < 1.6; k++, t += gap, gap *= 0.82 + r() * 0.12) {
        const big = k < 2, f = big ? 700 + r() * 300 : 1900 + r() * 2400;
        mix(out, modal(length(0.06, sr), sr, [{ freq: f, decay: big ? 0.03 : 0.012, gain: 1 }, { freq: f * (1.7 + r() * 0.9), decay: big ? 0.02 : 0.008, gain: 0.6 }, { freq: f * (2.9 + r()), decay: 0.006, gain: 0.4 }], r), (big ? 0.6 : 0.35) * Math.pow(0.88, k), Math.round(t * sr));
        mix(out, burst(sr, r, 0.04, { type: "bandpass", freq: f * 1.2, q: 0.7, attack: 0.0004, decay: big ? 0.02 : 0.01 }), (big ? 0.9 : 0.7) * Math.pow(0.9, k), Math.round(t * sr));
        if (big) mix(out, thud(sr, r, 0.2, 500, 0.08, 0.4), 0.7, Math.round(t * sr));
      }
      return mix(out, mul(grains(n, sr, r, { rate: t => 300 * Math.exp(-t / 0.5), size: [0.0008, 0.003], band: [1500, 6000], gain: 0.25 }), env(n, sr, 0.01, 1.2)), 1);
    },
  },
  /** Whispers: breath shaped into syllables nobody quite says. */
  whisper: {
    seconds: 2.4, variants: 4, gain: 0.3,
    render: (sr, r) => {
      const n = length(2.4, sr), out = new Float32Array(n);
      for (let t = 0.05 + r() * 0.1; t < 2.1;) {
        const len = 0.14 + r() * 0.14, m = length(len, sr), a1 = 300 + r() * 300, b1 = 500 + r() * 350, a2 = 900 + r() * 700, b2 = 1400 + r() * 900;
        const shape = env(m, sr, len * 0.3, len * 0.65);
        // A whispered vowel: breath through three formants that glide as the mouth moves through the syllable.
        mix(out, mul(mouth(sr, white(m, r), u => a1 + (b1 - a1) * Math.min(1, u / len), u => a2 + (b2 - a2) * Math.min(1, u / len), 2600 + r() * 400), shape), 1.4, Math.round(t * sr));
        const sib = r();
        if (sib < 0.6) {
          const c = length(0.06 + r() * 0.05, sr), band = sib < 0.3 ? 6800 : 3200;
          mix(out, mul(filtered(white(c, r), "bandpass", band, 1.6, sr), env(c, sr, 0.015, 0.05)), 0.5, Math.round((sib < 0.45 ? Math.max(0, t - 0.05) : t + len) * sr));
        }
        t += len + 0.03 + r() * 0.1;
      }
      return out;
    },
  },
  // --- The Glass Conservatory --------------------------------------------------
  /** A sheet of glass coming down: the crack, the burst, and the pieces ringing out over stone for a second after. */
  shatter: {
    seconds: 1.9, variants: 3, gain: 0.62,
    render: (sr, r) => {
      const n = length(1.9, sr), out = new Float32Array(n);
      mix(out, burst(sr, r, 0.12, { type: "highpass", freq: 1800, q: 0.7, attack: 0.0004, decay: 0.045 }), 1);
      mix(out, thud(sr, r, 0.16, 700, 0.05, 0.4), 0.6);
      mix(out, crunch(sr, r, 1.2, 2600, 0.16, [2600, 11000], 0.8, [0.0008, 0.004]), 0.9);
      // Each piece is a small bell of its own, and each lands once.
      for (let i = 0; i < 46; i++) {
        const at = 0.015 + r() ** 2.2 * 1.35, f = 1900 + r() ** 1.4 * 6200, m = length(0.32, sr);
        mix(out, modal(m, sr, [{ freq: f, decay: 0.05 + r() * 0.1, gain: 1 }, { freq: f * 1.51, decay: 0.045, gain: 0.55 }, { freq: f * 2.27, decay: 0.03, gain: 0.3 }], r), (0.34 * (1 - at / 1.9)) * (0.4 + 0.6 * r()), Math.round(at * sr));
      }
      return softClip(out, 1.3);
    },
  },
  /** Glass giving way under the hand: a few dry ticks and the note each leaves. */
  "glass-crack": {
    seconds: 0.5, variants: 4, gain: 0.34,
    render: (sr, r) => {
      const out = new Float32Array(length(0.5, sr));
      for (let i = 0, at = 0.004; i < 5; i++, at += 0.02 + r() * 0.08) {
        const f = 2300 + r() * 3600;
        mix(out, burst(sr, r, 0.02, { type: "highpass", freq: 3000, q: 0.8, attack: 0.0002, decay: 0.006 }), 0.8 / (1 + i * 0.3), Math.round(at * sr));
        mix(out, modal(length(0.2, sr), sr, [{ freq: f, decay: 0.05, gain: 0.5 }, { freq: f * 1.73, decay: 0.03, gain: 0.3 }], r), 0.6, Math.round(at * sr));
      }
      return out;
    },
  },
  /** Glass turning on glass, where nothing should turn: a dry squeal in jerks, going up. */
  "glass-scrape": {
    seconds: 1.05, variants: 3, gain: 0.4,
    render: (sr, r) => {
      const n = length(1.05, sr), rub = creaking(sr, r, 1.05, t => 150 + 260 * t + 60 * Math.sin(t * 31), 2100 + r() * 500);
      return layer(sr, 1.05, [mul(rub, env(n, sr, 0.03, 0.35, 0.5)), 1], [mul(filtered(rub, "bandpass", t => 3300 + 1500 * t, 7, sr), env(n, sr, 0.03, 0.3, 0.55)), 1.6], [burst(sr, r, 1.05, { type: "bandpass", freq: 5200, q: 2, attack: 0.05, hold: 0.4, decay: 0.3 }), 0.1]);
    },
  },
  /** The scare itself: a crowd of high strings, none of them agreeing, struck all at once over a low blow. */
  sting: {
    seconds: 2.2, variants: 2, gain: 0.66,
    render: (sr, r) => {
      const n = length(2.2, sr), out = new Float32Array(n);
      for (let i = 0; i < 11; i++) {
        const f = hz(77 + i * 1.03 + r() * 0.7), shake = 13 + r() * 5, phase = r() * 6.28;
        const bow = tone(n, sr, t => f * (1 + 0.012 * Math.sin(2 * Math.PI * shake * t + phase) + 0.035 * Math.min(1, t / 1.2)), "saw", r());
        mix(out, filtered(bow, "bandpass", 2300 + r() * 1500, 0.8, sr), 0.17);
      }
      mix(out, burst(sr, r, 2.2, { type: "bandpass", freq: 4200, q: 0.8, attack: 0.004, decay: 0.3 }), 0.3);
      const shaped = mul(out, env(n, sr, 0.006, 0.75, 0.22));
      mix(shaped, thud(sr, r, 0.9, 210, 0.34, 0.9), 1.25);
      return softClip(mix(shaped, modal(n, sr, [{ freq: 61, decay: 1.5, gain: 0.8 }, { freq: 97, decay: 0.9, gain: 0.4 }, { freq: 139, decay: 0.6, gain: 0.3 }], r), 0.6), 1.6);
    },
  },
  /** Vessaline when she has you: breath drawn, and a scream that breaks. */
  shriek: {
    seconds: 1.6, variants: 2, gain: 0.62,
    render: (sr, r) => {
      const n = length(1.6, sr), pitch = (t: number) => (t < 0.18 ? 480 + 2900 * t : 1000 + 130 * Math.sin(t * 27) - 330 * Math.max(0, t - 0.85));
      const voice = mouth(sr, glottal(sr, r, 1.6, pitch, { jitter: 0.045, shimmer: 0.45, doubling: 0.38, breath: 0.7 }), t => 900 + 350 * Math.min(1, t * 4), t => 1750 + 500 * Math.min(1, t * 3), 3600);
      const out = mul(voice, env(n, sr, 0.05, 0.5, 0.75));
      mix(out, mul(filtered(white(n, r), "bandpass", 3400, 1.2, sr), env(n, sr, 0.09, 0.45, 0.6)), 0.16);
      return softClip(out, 2.2);
    },
  },
  /** Leaves: into a fern, or a hand among the stems. */
  rustle: { seconds: 0.62, variants: 4, gain: 0.34, render: (sr, r) => layer(sr, 0.62, [crunch(sr, r, 0.62, 3400, 0.2, [2200, 9000], 0.6, [0.001, 0.006]), 1], [burst(sr, r, 0.5, { type: "bandpass", freq: t => 3200 + 1500 * Math.sin(t * 21), q: 0.8, attack: 0.05, decay: 0.2, color: "pink" }), 0.6], [crunch(sr, r, 0.4, 1200, 0.12, [1200, 5000], 0.5, [0.002, 0.008]), 0.5, 0.17]) },
  /** Her tread: a hard heel, a sole, and the lamp swinging on its ring. */
  "her-step": { seconds: 0.5, variants: 5, gain: 0.44, render: (sr, r) => layer(sr, 0.5, [thud(sr, r, 0.14, 620, 0.028, 0.5), 1], [modal(length(0.12, sr), sr, [{ freq: 1150 + r() * 200, decay: 0.014, gain: 0.8 }, { freq: 2300 + r() * 300, decay: 0.009, gain: 0.4 }], r), 0.7], [thud(sr, r, 0.1, 380, 0.022, 0.2), 0.45, 0.085 + r() * 0.02], [mul(creaking(sr, r, 0.26, t => 210 + 240 * t, 1900 + r() * 400), env(length(0.26, sr), sr, 0.06, 0.07, 0.05)), 0.16, 0.16]) },
  /** Rain on a glass roof, heard from inside: a close patter ringing the panes, over the wash of it. */
  "rain-glass": {
    seconds: 9, variants: 1, gain: 0.44, loop: true,
    render: (sr, r) => loop(sr, r, 9, (n, rr) => {
      const patter = grains(n, sr, rr, { rate: 520, size: [0.0008, 0.003], band: [1400, 6500], gain: 0.6 });
      return layer(sr, 9.5, [patter, 0.9], [filtered(patter, "bandpass", 2750, 9, sr), 0.7], [filtered(patter, "bandpass", 1480, 8, sr), 0.6], [filtered(pink(n, rr), "bandpass", 1100, 0.5, sr), 0.2], [mul(filtered(brown(n, rr), "lowpass", 260, 0.7, sr), wander(n, sr, rr, 0.3).map(v => 0.5 + 0.5 * v)), 0.4]);
    }),
  },
  /** A heartbeat: lub, then dub. */
  heartbeat: {
    seconds: 0.7, variants: 2, gain: 0.7, rate: 24000,
    render: (sr, r) => {
      const beat = (from: number, to: number, decay: number) => { const m = length(0.3, sr); return mix(mul(tone(m, sr, glide(from, to, 0.04)), env(m, sr, 0.004, decay)), mul(filtered(brown(m, r), "lowpass", 140, 0.7, sr), env(m, sr, 0.003, decay * 0.8)), 0.6); };
      return layer(sr, 0.7, [beat(72, 44, 0.16), 1], [beat(88, 54, 0.12), 0.62, 0.27]);
    },
  },
  /** The Sleeper's Wrath: the air draws in, then a blow from somewhere vast, with bronze ringing under it. */
  "divine-impact": {
    seconds: 4.2, variants: 2, gain: 0.505, rate: 24000,
    render: (sr, r) => {
      const n = length(4.2, sr), out = new Float32Array(n), at = 0.4, k = Math.round(at * sr);
      const swell = length(at + 0.05, sr);
      mix(out, mul(filtered(pink(swell, r), "bandpass", t => 200 + 900 * (t / at), 1, sr), env(swell, sr, at, 0.06)), 0.25);
      const m = n - k;
      mix(out, mul(tone(m, sr, glide(58, 27, 0.35)), env(m, sr, 0.003, 2.4)), 1, k);
      mix(out, mul(filtered(brown(m, r), "lowpass", 130, 0.7, sr), env(m, sr, 0.004, 1.8)), 0.8, k);
      mix(out, modal(m, sr, [1, 1.53, 2.31, 3.07, 4.12].map((q, i) => ({ freq: 82 * q, decay: 3.2 / (1 + i * 0.5), gain: 0.5 / (1 + i) })), r), 0.5, k);
      mix(out, rolling(sr, r, 3, 0.2), 0.35, k + Math.round(0.15 * sr));
      return softClip(out, 1.2);
    },
  },
} satisfies Record<string, Recipe>;

export type SoundName = keyof typeof sounds;
export const soundNames = Object.keys(sounds) as SoundName[];
