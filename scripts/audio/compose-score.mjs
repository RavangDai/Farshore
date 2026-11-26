// Composes FARSHORE's original score and renders it, stem by stem, through a
// General MIDI orchestra (the MIT-licensed MuseScore General SoundFont).
//
//   npm i --no-save spessasynth_core@4.4.12      (or set SPESSASYNTH to its dist/index.js)
//   curl -O https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf3
//   node --experimental-strip-types scripts/audio/compose-score.mjs --soundfont MuseScore_General.sf3 [--only cyclops,menu]
//
// Writes 48 kHz float WAVs to .cache/audio-build/score (dry: the hall reverb,
// the loudness and the codecs are added by scripts/audio/master_score.py).
//
// Every cue is centred on D, so cues crossfade and the underscore and the
// Divine Wrath overlay sit under any of them. Tempos and lengths come from
// src/lib/audio/score.ts, so the files always match the engine. A loop is
// rendered three times and the middle pass kept: it starts with the first pass's
// ringing tails, exactly as it will when it repeats, so it loops seamlessly.
//
// The music is original. Its one recurring idea is the "homeward" motif
// (D, a rising fifth, an upper-neighbour fall back to D), heard on the horns
// at the menu, the lyre in Ithaca, and in major when a trial is won.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CUES, cueSeconds } from "../../src/lib/audio/score.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const arg = name => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const SOUNDFONT = arg("soundfont") ?? process.env.FARSHORE_SOUNDFONT;
const OUT = arg("out") ?? path.join(ROOT, ".cache", "audio-build", "score");
const ONLY = arg("only")?.split(",");
if (!SOUNDFONT) { console.error("Pass --soundfont path/to/MuseScore_General.sf3"); process.exit(2); }
const { SoundBankLoader, SpessaSynthProcessor } = await import(process.env.SPESSASYNTH ? pathToFileURL(process.env.SPESSASYNTH).href : "spessasynth_core");
const SR = 48000;

// ------------------------------------------------------------------ pitch
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pc = name => (PC[name[0]] + (name[1] === "b" ? -1 : name[1] === "#" ? 1 : 0) + 12) % 12;
/** "D4" → 62. */
const p = name => { const m = /^([A-G][b#]?)(-?\d)$/.exec(name); if (!m) throw new Error(`pitch ${name}`); return 12 * (Number(m[2]) + 1) + pc(m[1]); };
const QUALITY = {
  "": [0, 4, 7], m: [0, 3, 7], 5: [0, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], m9: [0, 3, 7, 10, 14], m6: [0, 3, 7, 9],
  sus2: [0, 2, 7], sus4: [0, 5, 7], add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14], dim: [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10],
};
function chord(spec) {
  const m = /^([A-G][b#]?)(maj7|madd9|m7b5|m9|m7|m6|dim7|dim|sus2|sus4|add9|m|5|7)?(?:\/([A-G][b#]?))?$/.exec(spec);
  if (!m) throw new Error(`chord ${spec}`);
  const root = pc(m[1]), ints = QUALITY[m[2] ?? ""];
  return { spec, root, tones: ints.map(i => (root + i) % 12), third: ints.find(i => i === 3 || i === 4), bass: m[3] ? pc(m[3]) : root };
}
/** One chord per bar, or [[chord, beats], ...] inside a bar. */
function harmony(bars, meter) {
  const out = [];
  let t = 0;
  for (const bar of bars) for (const [spec, beats] of Array.isArray(bar) ? bar : [[bar, meter]]) { out.push({ t, dur: beats, ch: chord(spec) }); t += beats; }
  return out;
}
const inChord = (ch, pitch) => ch.tones.includes(((pitch % 12) + 12) % 12);
function voicing(ch, lo, hi, count) {
  const cands = [];
  for (let x = lo; x <= hi; x++) if (inChord(ch, x) && (x >= 52 || x % 12 === ch.root || x % 12 === (ch.root + 7) % 12)) cands.push(x);
  if (count === 1) return [cands[0]];
  return [...new Set(Array.from({ length: count }, (_, i) => cands[Math.round((i * (cands.length - 1)) / (count - 1))]))];
}
/** Each voice moves to the nearest tone of the next chord; the third is kept. */
function lead(prev, ch, lo, hi) {
  if (!prev) return voicing(ch, lo, hi, 4);
  const next = [];
  for (const v of prev) {
    let best = null;
    for (let d = 0; d <= 7 && best === null; d++) for (const x of [v - d, v + d]) if (best === null && x >= lo && x <= hi && inChord(ch, x) && !next.includes(x)) best = x;
    next.push(best ?? v);
  }
  const third = ch.third === undefined ? -1 : (ch.root + ch.third) % 12;
  if (third >= 0 && next.length >= 3 && !next.some(x => x % 12 === third)) {
    // The voice nearest to the third (that does not double the root's only voice) moves onto it.
    let move = -1, to = 0, cost = 99;
    next.forEach((x, i) => {
      for (const y of [x - 2, x - 1, x + 1, x + 2]) if (y % 12 === third && y >= lo && y <= hi && Math.abs(y - x) < cost && x % 12 !== ch.root) { cost = Math.abs(y - x); move = i; to = y; }
    });
    if (move >= 0) next[move] = to;
  }
  return next.sort((a, b) => a - b);
}
const rootIn = (ch, oct, useBass = true) => 12 * (oct + 1) + (useBass ? ch.bass : ch.root);
/** A timpani note for a chord's bass (or `interval` above it), kept within the drums' D2..A2 compass. */
const timpPitch = (ch, interval = 0) => { let x = 36 + ((ch.bass + interval) % 12); if (x > 45) x -= 12; return x; };

// ------------------------------------------------------------------ instruments (bank:program in MuseScore General)
const I = {
  strings: { program: 49 }, stringsFast: { program: 48 }, violins: { program: 49, bank: 20 }, violas: { program: 49, bank: 30 },
  celli: { program: 49, bank: 40 }, basses: { program: 49, bank: 50 }, celliFast: { program: 48, bank: 40 }, bassesFast: { program: 48, bank: 50 },
  violinsFast: { program: 48, bank: 20 }, tremolo: { program: 44 }, violinsTrem: { program: 44, bank: 20 }, celliTrem: { program: 44, bank: 40 }, bassesTrem: { program: 44, bank: 50 },
  pizz: { program: 45 }, celliPizz: { program: 45, bank: 40 }, bassesPizz: { program: 45, bank: 50 }, slowViolin: { program: 40, bank: 8 },
  harp: { program: 46 }, timpani: { program: 47 }, choir: { program: 52 }, oohs: { program: 53 },
  horns: { program: 60 }, brass: { program: 61 }, trumpet: { program: 56 }, trombone: { program: 57 }, tuba: { program: 58 },
  flute: { program: 73 }, piccolo: { program: 72 }, oboe: { program: 68 }, englishHorn: { program: 69 }, clarinet: { program: 71 }, panFlute: { program: 75 },
  celesta: { program: 8 }, glock: { program: 9 }, bells: { program: 14 }, churchBell: { program: 14, bank: 8 },
  taiko: { program: 116 }, bassDrum: { program: 116, bank: 8 }, toms: { program: 117 }, revCymbal: { program: 119 }, templeBlocks: { program: 115, bank: 1 },
  bowedGlass: { program: 92 }, kit: { program: 48, drum: true },
};
const KIT = { crash: 49, crash2: 57, splash: 55, chinese: 52, triangle: 81, snare: 38, roll: 38 };

// ------------------------------------------------------------------ tracks and figures (times in beats)
function rng(seed) { return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; }
class Track {
  constructor(inst, { vol = 100, pan = 64, human = 1 } = {}) { this.inst = inst; this.vol = vol; this.pan = pan; this.human = human; this.notes = []; this.ccs = []; }
  n(t, dur, pitch, vel) {
    if (pitch === null || pitch === undefined) return this;
    this.notes.push({ t, dur: Math.max(0.05, dur), pitch: Math.round(typeof pitch === "string" ? p(pitch) : pitch), vel: Math.max(1, Math.min(127, Math.round(vel))) });
    return this;
  }
  cc(t, ctrl, value) { this.ccs.push({ t, ctrl, value: Math.max(0, Math.min(127, Math.round(value))) }); return this; }
  /** A CC11 (expression) ramp, eight steps a beat. */
  ramp(t0, t1, from, to, ctrl = 11) {
    const steps = Math.max(1, Math.round((t1 - t0) * 8));
    for (let i = 0; i <= steps; i++) { const k = i / steps; this.cc(t0 + (t1 - t0) * k, ctrl, from + (to - from) * (k * k * (3 - 2 * k))); }
    return this;
  }
}
/** Sustained, voice-led chords; `swell` shapes each chord with expression. */
function pad(tr, H, { lo, hi, voices = 4, vel = 64, legato = 0.15, swell = [78, 108, 86], from = 0, to = Infinity, every = 1 }) {
  tr.tie = true;
  let prev = null;
  H.forEach((seg, i) => {
    if (seg.t < from || seg.t >= to) { prev = null; return; }
    const v = prev && prev.length === voices ? lead(prev, seg.ch, lo, hi) : voicing(seg.ch, lo, hi, voices);
    prev = v;
    if (i % every) return;
    const len = H.slice(i, i + every).reduce((s, x) => s + x.dur, 0);
    for (const x of v) tr.n(seg.t, len + legato, x, vel);
    if (swell) tr.ramp(seg.t, seg.t + len * 0.45, swell[0], swell[1]).ramp(seg.t + len * 0.45, seg.t + len, swell[1], swell[2]);
  });
  return tr;
}
function bass(tr, H, { oct = 2, vel = 70, octave = false, rhythm = null, from = 0, to = Infinity, fifthAbove = false }) {
  for (const seg of H) {
    if (seg.t < from || seg.t >= to) continue;
    const r = rootIn(seg.ch, oct);
    if (!rhythm) {
      tr.n(seg.t, seg.dur + 0.1, r, vel);
      if (octave) tr.n(seg.t, seg.dur + 0.1, r - 12, vel - 8);
      if (fifthAbove) tr.n(seg.t, seg.dur + 0.1, r + 7, vel - 12);
    } else for (const [at, dur, v = vel, interval = 0] of rhythm) if (at < seg.dur) tr.n(seg.t + at, dur, r + interval, v);
  }
  return tr;
}
/** Broken chords: `pattern` indexes the chord's tones upwards from `lo`. */
function arp(tr, H, { lo, pattern, step = 0.5, vel = 60, accent = 12, ring = 2.5, from = 0, to = Infinity, span = 2 }) {
  for (const seg of H) {
    if (seg.t < from || seg.t >= to) continue;
    const tones = [];
    for (let x = lo; tones.length < pattern.length + 8 && x < lo + 12 * (span + 2); x++) if (inChord(seg.ch, x)) tones.push(x);
    const count = Math.round(seg.dur / step);
    for (let k = 0; k < count; k++) {
      const t = seg.t + k * step, beat = Math.abs((t % 1)) < 1e-6;
      tr.n(t, step * ring, tones[pattern[k % pattern.length] % tones.length], vel + (beat ? accent : 0));
    }
  }
  return tr;
}
/** An ostinato in semitones above each chord's root. */
function ost(tr, H, { cell, oct = 3, step = 0.5, vel = 70, accents = [], dur = 0.9, from = 0, to = Infinity }) {
  for (const seg of H) {
    if (seg.t < from || seg.t >= to) continue;
    const r = rootIn(seg.ch, oct, false), count = Math.round(seg.dur / step);
    for (let k = 0; k < count; k++) tr.n(seg.t + k * step, step * dur, r + cell[k % cell.length], vel + (accents.includes(k % cell.length) ? 18 : 0));
  }
  return tr;
}
/** A melody: [pitch | null, beats, velocity?]. */
function line(tr, t0, notes, { vel = 80, legato = 1.02, shift = 0 } = {}) {
  let t = t0;
  for (const [pitch, beats, v = vel] of notes) { if (pitch) tr.n(t, beats * legato, p(pitch) + shift, v); t += beats; }
  return tr;
}
/** The same bar pattern on each listed bar: [beat, pitch, velocity, beats?]. */
function hits(tr, bars, meter, pattern) {
  for (const b of bars) for (const [beat, pitch, vel, dur = 0.5] of pattern) tr.n(b * meter + beat, dur, pitch, vel);
  return tr;
}
/** A roll (timpani, snare): `rate` strokes a second, from v0 to v1. */
function roll(tr, bpm, t, beats, pitch, v0, v1, rate = 13) {
  const step = bpm / 60 / rate, count = Math.max(1, Math.round(beats / step));
  for (let k = 0; k < count; k++) tr.n(t + k * step, step * 1.2, pitch, v0 + ((v1 - v0) * k) / Math.max(1, count - 1));
  return tr;
}
const range = (a, b, by = 1) => Array.from({ length: Math.ceil((b - a) / by) }, (_, i) => a + i * by);

// The homeward motif and its answer (8 beats each, in 4/4).
const MOTIF = [["D4", 1], ["A4", 1], ["Bb4", 0.5], ["A4", 0.5], ["G4", 1], ["F4", 1], ["G4", 0.5], ["A4", 0.5], ["D4", 2]];
const ANSWER = [["F4", 1], ["E4", 0.5], ["F4", 0.5], ["G4", 1], ["A4", 1], ["Bb4", 1.5], ["A4", 0.5], ["A4", 2]];
const MOTIF_MAJOR = [["D4", 1], ["A4", 1], ["B4", 0.5], ["A4", 0.5], ["G4", 1], ["F#4", 1], ["G4", 0.5], ["A4", 0.5], ["D5", 2]];

// ------------------------------------------------------------------ the cues
const track = (inst, o) => new Track(inst, o);

const COMPOSE = {
  menu(c) {
    const H = harmony(["Dm", "Bb", "Gm", [["Asus4", 2], ["A", 2]], "Dm", "F", "C", "A", "Bb", "Gm", "Dm/A", [["Asus4", 2], ["A", 2]]], 4);
    const basses = bass(track(I.basses, { vol: 104, pan: 84 }), H, { oct: 2, vel: 72, octave: false });
    const celli = bass(track(I.celli, { vol: 92, pan: 78 }), H, { oct: 3, vel: 62, fifthAbove: true });
    const strings = pad(track(I.strings, { vol: 96, pan: 52 }), H, { lo: 57, hi: 77, vel: 60, swell: [70, 104, 80] });
    const choir = pad(track(I.choir, { vol: 78, pan: 64 }), H, { lo: 55, hi: 72, voices: 3, vel: 52, from: 16, swell: [50, 96, 70] });
    const horns = pad(track(I.horns, { vol: 70, pan: 46 }), H, { lo: 45, hi: 60, voices: 2, vel: 46, to: 16, swell: [60, 90, 70] });
    const timp = track(I.timpani, { vol: 92, pan: 74, human: 0.3 });
    for (const bar of [0, 4, 8]) timp.n(bar * 4, 2, p("D2"), 74);
    roll(timp, c.bpm, 3 * 4 + 2, 2, p("A1"), 30, 84);
    roll(timp, c.bpm, 11 * 4 + 2, 2, p("A1"), 30, 92);
    const harp = arp(track(I.harp, { vol: 84, pan: 40 }), H, { lo: 50, pattern: [0, 1, 2, 3, 4, 3, 2, 1], step: 0.5, vel: 54, ring: 3 });
    const hornTheme = line(track(I.horns, { vol: 104, pan: 50 }), 16, [...MOTIF, ...ANSWER], { vel: 86 });
    const oboe = line(track(I.oboe, { vol: 90, pan: 60 }), 32, [["D5", 2], ["C5", 1], ["Bb4", 1], ["A4", 1.5], ["G4", 0.5], ["Bb4", 2], ["A4", 2], ["F4", 1], ["E4", 1], ["D4", 2], ["C#4", 2]], { vel: 76 });
    const celesta = hits(track(I.celesta, { vol: 70, pan: 86 }), range(0, 12, 2), 4, [[0, p("A5"), 54, 2], [0.02, p("D6"), 46, 2]]);
    return { bed: [basses, celli, strings, choir, horns, timp], pulse: [harp, hornTheme, oboe, celesta] };
  },

  voyage(c) {
    const H = harmony(["Dm", "C", "Bb", "F", "Gm", "Bb", "C", "A", "Dm", "C", "Bb", "F", "Bb", "C", "Dm", "A"], 4);
    const basses = bass(track(I.basses, { vol: 100, pan: 84 }), H, { oct: 2, vel: 74 });
    const strings = pad(track(I.strings, { vol: 94, pan: 52 }), H, { lo: 57, hi: 79, vel: 64, swell: [76, 108, 88] });
    const horns = pad(track(I.horns, { vol: 78, pan: 46 }), H, { lo: 50, hi: 65, voices: 3, vel: 54, from: 32, swell: [64, 96, 76] });
    const choir = pad(track(I.choir, { vol: 70 }), H, { lo: 57, hi: 72, voices: 3, vel: 48, from: 48, swell: [40, 90, 60] });
    const celli = ost(track(I.celliFast, { vol: 96, pan: 80, human: 0.5 }), H, { cell: [0, 0, 7, 0, 12, 0, 7, 0], oct: 2, step: 0.5, vel: 66, accents: [0, 4], dur: 0.8 });
    const harp = arp(track(I.harp, { vol: 78, pan: 38 }), H, { lo: 62, pattern: [0, 1, 2, 3, 2, 1, 0, 1], step: 0.25, vel: 46, ring: 4 });
    const hornTheme = line(track(I.horns, { vol: 106, pan: 48 }), 0, [...MOTIF, ...ANSWER], { vel: 88 });
    const oboe = line(track(I.oboe, { vol: 92, pan: 62 }), 16, [["G4", 2], ["A4", 1], ["Bb4", 1], ["D5", 3], ["C5", 1], ["C5", 1.5], ["Bb4", 0.5], ["A4", 1], ["G4", 1], ["A4", 4]], { vel: 78 });
    const violins = line(track(I.violins, { vol: 96, pan: 44 }), 32, [...MOTIF, ...ANSWER], { vel: 84, shift: 12 });
    const hornsB = line(track(I.horns, { vol: 98, pan: 50 }), 32, [...MOTIF, ...ANSWER], { vel: 80 });
    const trumpet = line(track(I.trumpet, { vol: 84, pan: 70 }), 48, [["Bb4", 2], ["A4", 1], ["G4", 1], ["G4", 2], ["C5", 2], ["D5", 2], ["A4", 2], ["C#5", 4]], { vel: 80 });
    const taiko = track(I.taiko, { vol: 104, pan: 58, human: 0.4 });
    hits(taiko, range(0, 16), 4, [[0, 36, 112], [1.5, 38, 78], [2, 36, 100], [3, 38, 84], [3.5, 38, 72]]);
    for (const bar of [3, 7, 11, 15]) for (let k = 0; k < 8; k++) taiko.n(bar * 4 + 2 + k * 0.25, 0.3, 38, 60 + k * 6);
    const drum = hits(track(I.bassDrum, { vol: 96, human: 0.3 }), range(0, 16), 4, [[0, 36, 96]]);
    const timp = track(I.timpani, { vol: 92, pan: 74, human: 0.3 });
    for (const seg of H) { timp.n(seg.t, 1, timpPitch(seg.ch), 88); timp.n(seg.t + 2, 1, timpPitch(seg.ch, 7), 70); }
    const brass = track(I.brass, { vol: 92, pan: 72 });
    for (const bar of [7, 15]) for (const x of [p("A3"), p("C#4"), p("E4")]) { brass.n(bar * 4 + 2, 0.4, x, 96); brass.n(bar * 4 + 2.5, 0.4, x, 90); brass.n(bar * 4 + 3, 1, x, 104); }
    const cym = hits(track(I.kit, { vol: 80, human: 0 }), [0, 8], 4, [[0, KIT.crash, 86, 4]]);
    return { bed: [basses, strings, horns, choir], pulse: [celli, harp, hornTheme, oboe, violins, hornsB, trumpet], drive: [taiko, drum, timp, brass, cym] };
  },

  oracle(c) {
    const H = harmony(["D5", "Bb/D", "Csus2/D", "D5", "Gm/D", "Bb/D", "Asus4/D", "D5"], 4);
    const basses = track(I.basses, { vol: 92, pan: 76 });
    for (const t of [0, 8, 16, 24]) { basses.n(t, 8.1, p("D2"), 64); basses.n(t, 8.1, p("A1"), 46); }
    const choir = pad(track(I.choir, { vol: 90 }), H, { lo: 57, hi: 74, vel: 56, swell: [52, 98, 66] });
    const oohs = pad(track(I.oohs, { vol: 80, pan: 70 }), H, { lo: 62, hi: 76, voices: 3, vel: 48, swell: [40, 84, 56], every: 2 });
    const glass = pad(track(I.bowedGlass, { vol: 66, pan: 40 }), H, { lo: 74, hi: 86, voices: 2, vel: 42, every: 2, swell: [30, 80, 40] });
    const bell = hits(track(I.bells, { vol: 70, pan: 30, human: 0 }), [0, 4], 4, [[0, p("D4"), 54, 6]]);
    const celesta = hits(track(I.celesta, { vol: 62, pan: 88 }), [1, 3, 5, 7], 4, [[1, p("A5"), 40, 3], [2.5, p("E6"), 34, 3]]);
    const timp = track(I.timpani, { vol: 84, pan: 64, human: 0.2 });
    for (let b = 0; b < 32; b++) timp.n(b, 0.9, p("D2"), b % 4 === 0 ? 58 : 44);
    const harp = arp(track(I.harp, { vol: 72, pan: 36 }), H, { lo: 74, pattern: [0, 2, 1, 3], step: 0.5, vel: 40, accent: 6, ring: 4 });
    const trem = pad(track(I.violinsTrem, { vol: 62, pan: 52 }), H, { lo: 69, hi: 81, voices: 2, vel: 40, swell: [36, 78, 50] });
    return { bed: [basses, choir, oohs, glass, bell, celesta], pulse: [timp, harp, trem] };
  },

  wrath(c) {
    const basses = track(I.bassesTrem, { vol: 100, pan: 70 });
    basses.n(0, 32, p("D2"), 84).n(0, 32, p("Eb2"), 70);
    basses.ramp(0, 6, 40, 112).ramp(6, 9, 112, 54).ramp(9, 15, 54, 100).ramp(15, 16, 100, 20).ramp(16, 22, 30, 118).ramp(22, 27, 118, 60).ramp(27, 31, 60, 110).ramp(31, 32, 110, 40);
    const choir = track(I.choir, { vol: 84 });
    for (const [t, len] of [[0, 7], [12, 5], [18, 9]]) { for (const x of ["D3", "Eb3", "Ab3"]) choir.n(t, len, p(x), 58); choir.ramp(t, t + len * 0.6, 30, 104).ramp(t + len * 0.6, t + len, 104, 20); }
    // Low voices and tremolo carry the dread; brass only as a distant swell (alone it reads as a foghorn).
    const lowChoir = track(I.choir, { vol: 80, pan: 58 });
    for (const t of [2, 20]) { lowChoir.n(t, 9, p("D3"), 52).n(t, 9, p("Ab2"), 48); lowChoir.ramp(t, t + 5, 24, 96).ramp(t + 5, t + 9, 96, 18); }
    const glass = track(I.bowedGlass, { vol: 64, pan: 30 });
    for (const t of [8, 24]) { glass.n(t, 7, p("A5"), 46).n(t, 7, p("Bb5"), 42); glass.ramp(t, t + 5, 20, 90).ramp(t + 5, t + 7, 90, 10); }
    const rev = hits(track(I.revCymbal, { vol: 78, human: 0 }), [0], 4, [[12.6, 60, 70, 3.4], [28.6, 60, 76, 3.4]]);
    const violins = track(I.violinsTrem, { vol: 70, pan: 40 });
    for (const t of [10, 26]) { violins.n(t, 5, p("D5"), 50).n(t, 5, p("Eb5"), 46); violins.ramp(t, t + 4, 10, 92).ramp(t + 4, t + 5, 92, 0); }
    const low = track(I.trombone, { vol: 54, pan: 66 });
    for (const t of [4, 20]) { low.n(t, 4, p("D3"), 52); low.ramp(t, t + 3, 20, 84).ramp(t + 3, t + 4, 84, 20); }
    return { bed: [basses, choir, lowChoir, glass, rev, violins, low] };
  },

  underscore(c) {
    const strings = track(I.strings, { vol: 92, pan: 52 });
    for (const t of [0, 8, 16, 24]) { for (const x of ["D3", "A3", "D4", "A4"]) strings.n(t, 8.2, p(x), 54); strings.ramp(t, t + 4, 60, 96).ramp(t + 4, t + 8, 96, 64); }
    const basses = track(I.basses, { vol: 84, pan: 80 });
    for (const t of [0, 16]) basses.n(t, 16.2, p("D2"), 56);
    const oohs = track(I.oohs, { vol: 70 });
    for (const t of [4, 20]) { oohs.n(t, 10, p("D4"), 44).n(t, 10, p("A4"), 40); oohs.ramp(t, t + 5, 30, 86).ramp(t + 5, t + 10, 86, 30); }
    const harp = hits(track(I.harp, { vol: 62, pan: 36, human: 0 }), [0, 2, 4, 6], 4, [[0, p("A4"), 36, 6], [0.5, p("D5"), 32, 6]]);
    return { bed: [strings, basses, oohs, harp] };
  },

  lotus(c) {
    const H = harmony(["Dm9", "Ebmaj7/D", "Dm9", "Ebmaj7/D", "Bbmaj7", "Gm7", "Ebmaj7", "Asus4", "Dm9", "Ebmaj7/D", "Dm9", "Gm/D", "Bbmaj7", "Ebmaj7", "Gm6", [["Asus4", 2], ["A", 1]]], 3);
    const pedal = track(I.basses, { vol: 92, pan: 80 });
    for (const t of [0, 12, 24, 36]) pedal.n(t, 12.2, p("D2"), 60);
    const oohs = pad(track(I.oohs, { vol: 86 }), H, { lo: 62, hi: 74, voices: 3, vel: 54, swell: [52, 90, 62] });
    const glass = pad(track(I.bowedGlass, { vol: 62, pan: 34 }), H, { lo: 69, hi: 81, voices: 2, vel: 44, every: 2, swell: [30, 76, 40] });
    const strings = pad(track(I.violins, { vol: 74, pan: 48 }), H, { lo: 69, hi: 86, voices: 2, vel: 42, swell: [40, 80, 50] });
    const harp = arp(track(I.harp, { vol: 86, pan: 40 }), H, { lo: 62, pattern: [0, 2, 1, 3, 1, 2], step: 0.5, vel: 52, accent: 8, ring: 3 });
    const celesta = arp(track(I.celesta, { vol: 60, pan: 88 }), H.filter((_, i) => i % 2), { lo: 74, pattern: [0, 2, 1, 3, 1, 2], step: 0.5, vel: 40, accent: 4, ring: 2 });
    const flute = line(track(I.panFlute, { vol: 92, pan: 60 }), 12, [["A4", 2], ["F4", 1], ["G4", 1.5], ["A4", 0.5], ["Bb4", 1], ["G4", 3], ["A4", 2], [null, 1], ["D5", 1.5], ["E5", 0.5], ["F5", 1], ["Eb5", 2], ["D5", 1], ["C5", 1], ["A4", 2], ["Bb4", 1.5], ["A4", 0.5], ["G4", 1]], { vel: 74 });
    const toms = track(I.toms, { vol: 84, pan: 56, human: 0.6 });
    hits(toms, range(0, 16), 3, [[0, 43, 70], [1.5, 47, 52], [2, 45, 58], [2.5, 47, 44]]);
    const taiko = hits(track(I.taiko, { vol: 84, pan: 60 }), range(0, 16, 2), 3, [[0, 36, 74]]);
    const pizz = bass(track(I.celliPizz, { vol: 86, pan: 80 }), H, { oct: 3, vel: 70, rhythm: [[0, 0.5, 72], [2, 0.5, 60, 7]] });
    const trem = track(I.celliTrem, { vol: 80, pan: 72 });
    for (const t of [0, 24]) { trem.n(t, 12, p("D3"), 56).n(t, 12, p("Eb3"), 50); trem.ramp(t, t + 9, 20, 96).ramp(t + 9, t + 12, 96, 10); }
    const rev = hits(track(I.revCymbal, { vol: 70, human: 0 }), [0], 3, [[20.4, 60, 64, 3.4], [44.4, 60, 64, 3.4]]);
    return { bed: [pedal, oohs, glass, strings], pulse: [harp, celesta, flute], drive: [toms, taiko, pizz, trem, rev] };
  },

  cyclops(c) {
    const H = harmony(["Dm", "Dm", "Eb", "Dm", "Dm", "Bb", "C", "A", "Dm", "Dm", "Eb", "Dm", "Bb", "Gm", "Eb", "A"], 4);
    const basses = bass(track(I.basses, { vol: 106, pan: 82 }), H, { oct: 1, vel: 80, octave: false });
    const celli = bass(track(I.celli, { vol: 92, pan: 76 }), H, { oct: 2, vel: 70, fifthAbove: true });
    const tuba = track(I.tuba, { vol: 72, pan: 70 });
    for (const seg of H.filter((_, i) => i % 2 === 0)) tuba.n(seg.t, 8, rootIn(seg.ch, 1) + (rootIn(seg.ch, 1) < 33 ? 12 : 0), 72);
    const trombones = pad(track(I.trombone, { vol: 84, pan: 62 }), H, { lo: 45, hi: 58, voices: 2, vel: 62, from: 32, swell: [60, 104, 76] });
    const choir = pad(track(I.choir, { vol: 80 }), H, { lo: 50, hi: 62, voices: 3, vel: 60, from: 32, swell: [40, 100, 70] });
    const ostinato = ost(track(I.celliFast, { vol: 102, pan: 78, human: 0.4 }), H, { cell: [0, 0, 0, 1, 0, 0, -2, 0], oct: 3, step: 0.5, vel: 70, accents: [0, 3], dur: 0.75 });
    const lowOst = ost(track(I.bassesFast, { vol: 92, pan: 84, human: 0.4 }), H, { cell: [0, 0, 0, 0], oct: 2, step: 1, vel: 70, accents: [0], dur: 0.6 });
    const timp = track(I.timpani, { vol: 92, pan: 74, human: 0.3 });
    for (let b = 0; b < 64; b++) timp.n(b, 0.8, b % 2 ? p("A1") : p("D2"), b % 4 === 0 ? 80 : 60);
    const taiko = track(I.taiko, { vol: 110, pan: 56, human: 0.4 });
    hits(taiko, range(0, 16), 4, [[0, 36, 122], [0.75, 38, 70], [1, 36, 96], [2, 36, 116], [2.5, 38, 80], [3, 36, 100], [3.5, 38, 86]]);
    for (const bar of [3, 7, 11, 15]) for (let k = 0; k < 8; k++) taiko.n(bar * 4 + 2 + k * 0.25, 0.3, 38, 66 + k * 7);
    const drum = hits(track(I.bassDrum, { vol: 100 }), range(0, 16), 4, [[0, 36, 108], [2, 36, 92]]);
    const brass = track(I.brass, { vol: 96, pan: 70 });
    for (const bar of range(0, 16, 2)) {
      const ch = H[bar].ch, r = rootIn(ch, 3, false);
      for (const x of [r - 12, r - 5, r]) { brass.n(bar * 4, 0.35, x, 104); brass.n(bar * 4 + 0.75, 0.35, x, 96); brass.n(bar * 4 + 1.5, 1.6, x + (ch.root === 2 ? 1 : 0), 112); }
    }
    const cym = hits(track(I.kit, { vol: 82, human: 0 }), [0, 8], 4, [[0, KIT.crash, 92, 4]]);
    return { bed: [basses, celli, tuba, trombones, choir], pulse: [ostinato, lowOst, timp], drive: [taiko, drum, brass, cym] };
  },

  aeolus(c) {
    const H = harmony(["Dm", "Dm", "Bb", "Bb", "C", "C", "A", "A", "Dm", "Dm", "F", "F", "Gm", "Gm", "A", "A", "Bb", "Bb", "C", "C", "Dm", "Bb", "Gm", "A"], 3);
    const basses = bass(track(I.basses, { vol: 100, pan: 82 }), H, { oct: 2, vel: 74 });
    const strings = pad(track(I.strings, { vol: 92, pan: 52 }), H, { lo: 57, hi: 79, vel: 62, every: 2, swell: [70, 110, 84] });
    const horns = pad(track(I.horns, { vol: 80, pan: 46 }), H, { lo: 53, hi: 67, voices: 3, vel: 56, from: 24, every: 2, swell: [56, 100, 70] });
    const choir = pad(track(I.choir, { vol: 72 }), H, { lo: 57, hi: 74, voices: 3, vel: 50, from: 48, every: 2, swell: [36, 100, 60] });
    // Swirling runs: up the scale through one bar, down through the next.
    const scale = [0, 2, 3, 5, 7, 9, 10, 12, 14, 15, 17, 19];
    const runs = track(I.violinsFast, { vol: 94, pan: 42, human: 0.3 });
    H.forEach((seg, i) => { const r = rootIn(seg.ch, 4, false), up = i % 2 === 0; for (let k = 0; k < 6; k++) runs.n(seg.t + k * 0.5, 0.45, r + scale[up ? k : 6 - k] - (seg.ch.third === 4 && scale[up ? k : 6 - k] % 12 === 3 ? -1 : 0), 64 + (k === 0 ? 14 : 0)); });
    const flute = track(I.flute, { vol: 80, pan: 66 });
    for (const bar of range(0, 24, 4)) { const r = rootIn(H[bar].ch, 5, false); for (let k = 0; k < 12; k++) flute.n(bar * 3 + 3 + k * 0.25, 0.24, r + 7 + (k % 2 ? 2 : 0), 58 + k * 2); }
    const harp = track(I.harp, { vol: 76, pan: 36 });
    for (const bar of [7, 15, 23]) { let x = p("D4"); for (let k = 0; k < 18; k++) { harp.n(bar * 3 + k / 6, 1.5, x, 54 + k); x += [2, 1, 2, 2, 2, 1, 2][k % 7]; } }
    const brassCall = line(track(I.brass, { vol: 92, pan: 70 }), 0, [["D4", 2], ["A4", 1], ["A4", 3], ["Bb4", 2], ["A4", 1], ["F4", 3], ["G4", 2], ["E4", 1], ["C5", 3], ["C#5", 3], ["E4", 1.5], ["A4", 1.5]], { vel: 92 });
    const hornCall = line(track(I.horns, { vol: 96, pan: 48 }), 48, [["Bb4", 2], ["A4", 1], ["F4", 3], ["G4", 2], ["E4", 1], ["C5", 3], ["D5", 3], ["Bb4", 3], ["A4", 3], ["C#5", 3]], { vel: 90 });
    const timp = track(I.timpani, { vol: 94, pan: 74, human: 0.3 });
    for (const seg of H) timp.n(seg.t, 1, timpPitch(seg.ch), 96);
    for (const bar of [3, 7, 11, 15, 19, 23]) roll(timp, c.bpm, bar * 3 + 1, 2, p("A1"), 40, 100);
    const taiko = hits(track(I.taiko, { vol: 104, pan: 58 }), range(0, 24), 3, [[0, 36, 110], [2, 38, 76]]);
    const drum = hits(track(I.bassDrum, { vol: 94 }), range(0, 24, 2), 3, [[0, 36, 100]]);
    const cym = hits(track(I.kit, { vol: 76, human: 0 }), [0, 8, 16], 3, [[0, KIT.crash, 84, 6]]);
    return { bed: [basses, strings, horns, choir], pulse: [runs, flute, harp], drive: [brassCall, hornCall, timp, taiko, drum, cym] };
  },

  circe(c) {
    const H = harmony(["Dm", "Dm/C", "Bb", "A7", "Dm", "Gm", "Edim", "A7", "Dm", "Dm/C", "Bbmaj7", "Gm6", "Dm/A", "Edim", "A7", "A7"], 3);
    const strings = pad(track(I.strings, { vol: 86, pan: 52 }), H, { lo: 57, hi: 74, vel: 54, swell: [60, 94, 70] });
    const glass = pad(track(I.bowedGlass, { vol: 60, pan: 34 }), H, { lo: 74, hi: 86, voices: 2, vel: 40, every: 2, swell: [30, 70, 40] });
    const oohs = pad(track(I.oohs, { vol: 78 }), H, { lo: 64, hi: 76, voices: 3, vel: 48, from: 24, swell: [40, 84, 56] });
    const basses = bass(track(I.basses, { vol: 92, pan: 82 }), H, { oct: 2, vel: 66 });
    const harp = track(I.harp, { vol: 90, pan: 40 });
    for (const seg of H) {
      const v = voicing(seg.ch, 57, 69, 2);
      harp.n(seg.t, 2.5, rootIn(seg.ch, 3), 66);
      for (const x of v) { harp.n(seg.t + 1, 1.2, x, 50); harp.n(seg.t + 2, 1.2, x, 46); }
    }
    const melody = [["A4", 2], ["Bb4", 1], ["A4", 1.5], ["G4", 0.5], ["F4", 1], ["D5", 2], ["C5", 1], ["C#5", 2], ["E4", 1], ["F5", 1], ["E5", 1], ["D5", 1], ["Bb4", 2], ["A4", 1], ["G4", 1], ["Bb4", 1], ["C#5", 1], ["A4", 3]];
    const horn = line(track(I.englishHorn, { vol: 96, pan: 60 }), 0, melody, { vel: 80 });
    const celesta = line(track(I.celesta, { vol: 76, pan: 86 }), 24, melody, { vel: 62, shift: 12 });
    const glock = line(track(I.glock, { vol: 54, pan: 90 }), 24, melody, { vel: 44, shift: 12 });
    const pizz = track(I.pizz, { vol: 88, pan: 56 });
    for (const seg of H) for (const x of voicing(seg.ch, 57, 69, 2)) { pizz.n(seg.t + 1, 0.4, x, 72); pizz.n(seg.t + 2, 0.4, x, 66); }
    const blocks = track(I.templeBlocks, { vol: 80, pan: 70, human: 0.2 });
    for (let k = 0; k < 96; k++) blocks.n(k * 0.5, 0.3, k % 2 ? 72 : 67, k % 6 === 0 ? 66 : 50);
    const timp = hits(track(I.timpani, { vol: 82, pan: 74 }), range(0, 16), 3, [[0, p("D2"), 62, 1]]);
    const tri = hits(track(I.kit, { vol: 66, human: 0 }), range(0, 16, 2), 3, [[0, KIT.triangle, 54, 3]]);
    return { bed: [strings, glass, oohs, basses], pulse: [harp, horn, celesta, glock], drive: [pizz, blocks, timp, tri] };
  },

  sirens(c) {
    const H = harmony(["Dmadd9", "Bbmaj7", "Gm6", "Asus4", "Fmaj7", "Em7b5", "Bbmaj7", "Asus4", "Dm9", "Bbmaj7", "Gm7", "A"], 3);
    const oohs = pad(track(I.oohs, { vol: 90 }), H, { lo: 62, hi: 76, voices: 3, vel: 58, swell: [50, 96, 64] });
    const choir = pad(track(I.choir, { vol: 70, pan: 56 }), H, { lo: 57, hi: 69, voices: 2, vel: 44, swell: [36, 80, 50] });
    const strings = pad(track(I.violins, { vol: 70, pan: 46 }), H, { lo: 74, hi: 86, voices: 2, vel: 40, swell: [40, 84, 50] });
    const basses = bass(track(I.basses, { vol: 86, pan: 80 }), H, { oct: 2, vel: 56 });
    const harp = arp(track(I.harp, { vol: 86, pan: 38 }), H, { lo: 50, pattern: [0, 1, 2, 3, 4, 3], step: 0.5, vel: 52, accent: 8, ring: 3.5 });
    const song = line(track(I.oohs, { vol: 104, pan: 64 }), 0, [["A5", 2], ["G5", 0.5], ["F5", 0.5], ["E5", 1.5], ["F5", 0.5], ["A5", 1], ["D5", 2], ["E5", 1], ["E5", 3], ["F5", 1], ["A5", 1], ["C6", 1], ["Bb5", 2], ["A5", 0.5], ["G5", 0.5], ["F5", 3], ["E5", 2], ["D5", 1]], { vel: 82 });
    const harpSong = line(track(I.harp, { vol: 70, pan: 30 }), 24, [["D6", 1.5], ["C6", 1.5], ["A5", 3], ["Bb5", 1.5], ["A5", 1.5], ["G5", 3], ["C#6", 3]], { vel: 50 });
    const trem = track(I.celliTrem, { vol: 84, pan: 74 });
    for (const t of [0, 12, 24]) { trem.n(t, 12, p("D3"), 58).n(t, 12, p("Eb3"), 48); trem.ramp(t, t + 8, 16, 100).ramp(t + 8, t + 12, 100, 24); }
    const heart = hits(track(I.taiko, { vol: 92, pan: 60, human: 0.2 }), range(0, 12), 3, [[0, 34, 84], [0.4, 34, 60]]);
    const timp = track(I.timpani, { vol: 84, pan: 72 });
    for (const bar of [3, 7, 11]) roll(timp, c.bpm, bar * 3, 3, p("A1"), 24, 82);
    return { bed: [oohs, choir, strings, basses], pulse: [harp, song, harpSong], drive: [trem, heart, timp] };
  },

  scylla(c) {
    const H = harmony(["Dm", "Eb", "Dm", "Eb", "Bb", "A", "Bb", "A", "Dm", "Eb", "Gm", "Ab", "Dm", "Eb", "Bb", "A"], 4);
    const trem = pad(track(I.tremolo, { vol: 94, pan: 52 }), H, { lo: 62, hi: 75, vel: 68, swell: [70, 110, 84] });
    const basses = bass(track(I.basses, { vol: 104, pan: 82 }), H, { oct: 1, vel: 84 });
    const choir = pad(track(I.choir, { vol: 80 }), H, { lo: 50, hi: 62, voices: 3, vel: 60, from: 32, swell: [44, 104, 70] });
    const tuba = bass(track(I.tuba, { vol: 86, pan: 70 }), H, { oct: 2, vel: 66 });
    const ostinato = ost(track(I.celliFast, { vol: 104, pan: 78, human: 0.4 }), H, { cell: [0, 12, 0, 1, 0, 12, 3, 1], oct: 2, step: 0.5, vel: 72, accents: [0, 4], dur: 0.7 });
    const timp = track(I.timpani, { vol: 90, pan: 74, human: 0.3 });
    for (let k = 0; k < 128; k++) timp.n(k * 0.5, 0.5, k % 2 ? p("A1") : p("D2"), k % 8 === 0 ? 86 : 58);
    const taiko = track(I.taiko, { vol: 110, pan: 56, human: 0.3 });
    for (let k = 0; k < 128; k++) taiko.n(k * 0.5, 0.4, k % 4 === 3 ? 38 : 36, [0, 3, 4, 7].includes(k % 8) ? 112 : 72);
    const drum = hits(track(I.bassDrum, { vol: 100 }), range(0, 16), 4, [[0, 36, 110], [1, 36, 84], [2, 36, 104], [3, 36, 84]]);
    const brass = track(I.brass, { vol: 98, pan: 70 });
    for (const bar of range(1, 16, 2)) { const r = rootIn(H[bar].ch, 3, false); for (const x of [r - 12, r - 6 + 1, r]) { brass.n(bar * 4 + 0.5, 0.3, x, 104); brass.n(bar * 4 + 1.5, 0.3, x, 104); brass.n(bar * 4 + 3, 1, x, 114); } }
    const horns = track(I.horns, { vol: 96, pan: 46 });
    for (const t of [24, 56]) { for (const x of ["D4", "Eb4", "A4"]) horns.n(t, 8, p(x), 80); horns.ramp(t, t + 7.5, 30, 120); }
    const cym = hits(track(I.kit, { vol: 84, human: 0 }), [0, 8], 4, [[0, KIT.crash, 96, 4]]);
    return { bed: [trem, basses, choir, tuba], pulse: [ostinato, timp], drive: [taiko, drum, brass, horns, cym] };
  },

  calypso(c) {
    const H = harmony(["Dm", "Bb", "F", "C", "Gm", "Bb", "C", "A", "Dm", "Bb", "Gm", "A"], 4);
    const strings = pad(track(I.strings, { vol: 94, pan: 52 }), H, { lo: 57, hi: 77, vel: 62, swell: [72, 108, 84] });
    const basses = bass(track(I.basses, { vol: 100, pan: 82 }), H, { oct: 2, vel: 70 });
    const horns = pad(track(I.horns, { vol: 76, pan: 46 }), H, { lo: 50, hi: 65, voices: 3, vel: 52, from: 16, swell: [56, 96, 70] });
    const choir = pad(track(I.choir, { vol: 70 }), H, { lo: 57, hi: 72, voices: 3, vel: 48, from: 32, swell: [40, 96, 60] });
    const harp = arp(track(I.harp, { vol: 84, pan: 38 }), H, { lo: 50, pattern: [0, 1, 2, 1, 3, 1, 2, 1], step: 0.5, vel: 50, accent: 10, ring: 3 });
    const longing = [["A3", 2], ["D4", 1], ["E4", 1], ["F4", 3], ["D4", 1], ["C4", 2], ["A3", 1], ["C4", 1], ["E4", 2], ["G4", 2], ["G4", 3], ["F4", 0.5], ["E4", 0.5], ["D4", 2], ["F4", 2], ["E4", 1], ["G4", 1], ["E4", 2], ["C#4", 2], ["E4", 1], ["A4", 1]];
    const cello = line(track(I.celli, { vol: 104, pan: 70 }), 0, longing, { vel: 86 });
    const violin = line(track(I.slowViolin, { vol: 96, pan: 46 }), 32, [["A4", 2], ["D5", 1], ["E5", 1], ["F5", 3], ["D5", 1], ["D5", 2], ["Bb4", 2], ["C#5", 2], ["E5", 1], ["A5", 1]], { vel: 84 });
    const timp = track(I.timpani, { vol: 94, pan: 74 });
    for (let bar = 0; bar < 12; bar += 2) roll(timp, c.bpm, bar * 4 + 2, 2, p("D2"), 30, 96 + (bar % 4 ? 0 : 10));
    const taiko = hits(track(I.taiko, { vol: 104, pan: 58 }), range(0, 12), 4, [[0, 36, 108], [2.5, 38, 84], [3, 36, 90]]);
    const drum = hits(track(I.bassDrum, { vol: 96 }), range(0, 12), 4, [[0, 36, 102]]);
    const rev = hits(track(I.revCymbal, { vol: 74, human: 0 }), [0], 4, [[12.6, 60, 70, 3.4], [28.6, 60, 74, 3.4]]);
    const brass = pad(track(I.brass, { vol: 90, pan: 70 }), H, { lo: 50, hi: 65, voices: 3, vel: 80, swell: [30, 116, 90], from: 24 });
    const storm = track(I.violinsTrem, { vol: 84, pan: 44 });
    for (const t of [32]) { for (const x of ["A4", "D5", "F5"]) storm.n(t, 16, p(x), 64); storm.ramp(t, t + 15, 30, 114); }
    const cym = hits(track(I.kit, { vol: 80, human: 0 }), [4, 8], 4, [[0, KIT.crash, 90, 4]]);
    return { bed: [strings, basses, horns, choir], pulse: [harp, cello, violin], drive: [timp, taiko, drum, rev, brass, storm, cym] };
  },

  bow(c) {
    const H = harmony(["Dm", "F", "C", "Dm", "Bb", "F", "Gm", "A", "Dm", "Bb", "C", "D"], 4);
    const strings = pad(track(I.strings, { vol: 92, pan: 52 }), H, { lo: 57, hi: 77, vel: 60, swell: [70, 104, 82] });
    const basses = bass(track(I.basses, { vol: 98, pan: 82 }), H, { oct: 2, vel: 70 });
    const horns = pad(track(I.horns, { vol: 74, pan: 46 }), H, { lo: 53, hi: 67, voices: 3, vel: 50, swell: [56, 92, 70] });
    const lyre = line(track(I.harp, { vol: 104, pan: 40 }), 0, [...MOTIF, ...ANSWER], { vel: 88, shift: 12 });
    const lyreB = line(track(I.harp, { vol: 104, pan: 40 }), 32, [...MOTIF.slice(0, 8), ["D5", 2], ...ANSWER.slice(0, 4), ["A4", 1], ["F#4", 1], ["A4", 1], ["D5", 1]], { vel: 90, shift: 12 });
    const lyreBed = arp(track(I.harp, { vol: 70, pan: 34 }), H, { lo: 50, pattern: [0, 1, 2, 1], step: 1, vel: 48, ring: 3 });
    const oboe = line(track(I.oboe, { vol: 94, pan: 62 }), 16, [["D5", 2], ["C5", 1], ["Bb4", 1], ["A4", 3], ["C5", 1], ["Bb4", 1.5], ["A4", 0.5], ["G4", 2], ["C#5", 2], ["A4", 2]], { vel: 80 });
    const pizz = bass(track(I.bassesPizz, { vol: 90, pan: 84 }), H, { oct: 2, vel: 74, rhythm: [[0, 0.5, 76], [2, 0.5, 66, 7]] });
    const toms = track(I.toms, { vol: 92, pan: 56, human: 0.5 });
    hits(toms, range(0, 12), 4, [[0, 43, 100], [1, 45, 60], [1.5, 45, 50], [2, 43, 90], [3, 45, 60], [3.5, 47, 70]]);
    const timp = track(I.timpani, { vol: 90, pan: 74 });
    for (const seg of H) timp.n(seg.t, 1, timpPitch(seg.ch), 84);
    const snare = track(I.kit, { vol: 70, pan: 60, human: 0 });
    for (const bar of [7, 11]) roll(snare, c.bpm, bar * 4 + 2, 2, KIT.snare, 30, 90, 16);
    const brass = track(I.brass, { vol: 90, pan: 70 });
    for (const bar of [3, 7, 11]) for (const x of voicing(H[bar].ch, 50, 65, 3)) brass.n(bar * 4, 3.5, x, 92);
    const drum = hits(track(I.bassDrum, { vol: 92 }), range(0, 12), 4, [[0, 36, 100]]);
    return { bed: [strings, basses, horns], pulse: [lyre, lyreB, lyreBed, oboe, pizz], drive: [toms, timp, snare, brass, drum] };
  },
};

// ------------------------------------------------------------------ stingers (non-looping)
const STING = {
  victory: { bpm: 80, tail: 4.5, compose(c) {
    const timp = roll(track(I.timpani, { vol: 100, pan: 70 }), c.bpm, 0, 2, p("A1"), 46, 116).n(2, 2, p("D2"), 124);
    const trem = track(I.tremolo, { vol: 92 }); for (const x of ["A3", "C#4", "E4", "A4"]) trem.n(0, 2.05, p(x), 72); trem.ramp(0, 2, 40, 120);
    const brass = track(I.brass, { vol: 100, pan: 70 });
    for (const x of ["A3", "D4", "E4"]) brass.n(1, 0.5, p(x), 92); for (const x of ["A3", "C#4", "E4"]) brass.n(1.5, 0.5, p(x), 100);
    for (const x of ["D3", "A3", "D4", "F#4"]) brass.n(2, 1.5, p(x), 112); for (const x of ["D3", "B3", "D4", "G4"]) brass.n(3.5, 0.5, p(x), 104); for (const x of ["D3", "A3", "D4", "F#4", "A4"]) brass.n(4, 4, p(x), 116);
    const trumpet = line(track(I.trumpet, { vol: 104, pan: 60 }), 2, [["A4", 0.5], ["D5", 0.5], ["F#5", 0.5], ["G5", 0.5], ["A5", 4]], { vel: 108 });
    const horns = line(track(I.horns, { vol: 104, pan: 46 }), 2, [["D4", 0.5], ["F#4", 0.5], ["A4", 0.5], ["B4", 0.5], ["A4", 4]], { vel: 104 });
    const strings = track(I.strings, { vol: 100, pan: 52 }); for (const x of ["D4", "F#4", "A4", "D5", "F#5"]) strings.n(2, 6, p(x), 96);
    const low = track(I.basses, { vol: 104, pan: 82 }); low.n(2, 6, p("D2"), 100); low.n(2, 6, p("D3"), 90);
    const choir = track(I.choir, { vol: 92 }); for (const x of ["D4", "F#4", "A4", "D5"]) choir.n(2, 6, p(x), 88);
    const cym = track(I.kit, { vol: 92 }).n(2, 4, KIT.crash, 104).n(4, 4, KIT.crash2, 92);
    const drum = track(I.bassDrum, { vol: 100 }).n(2, 1, 36, 120).n(4, 1, 36, 110);
    const bells = track(I.bells, { vol: 76, pan: 30 }).n(4, 4, p("D5"), 80).n(4, 4, p("A5"), 70);
    return [timp, trem, brass, trumpet, horns, strings, low, choir, cym, drum, bells];
  } },
  defeat: { bpm: 60, tail: 4, compose(c) {
    const low = track(I.celli, { vol: 96, pan: 72 }); for (const x of ["D2", "A2", "D3"]) low.n(0, 6.5, p(x), 62); low.ramp(0, 2, 60, 96).ramp(4, 6.5, 96, 40);
    const horn = line(track(I.englishHorn, { vol: 100, pan: 56 }), 0.5, [["A4", 1.5], ["G4", 0.5], ["F4", 1], ["E4", 1], ["D4", 2.5]], { vel: 78 });
    const oohs = track(I.oohs, { vol: 78 }); oohs.n(2, 4.5, p("D4"), 50).n(2, 4.5, p("F4"), 46); oohs.ramp(2, 4, 30, 90).ramp(4, 6.5, 90, 20);
    const drum = track(I.bassDrum, { vol: 84 }).n(0, 1, 36, 64);
    const harp = track(I.harp, { vol: 76, pan: 36 }).n(6, 3, p("D2"), 60).n(6.05, 3, p("A2"), 54).n(6.1, 3, p("D3"), 50);
    const strings = track(I.strings, { vol: 82, pan: 50 }); for (const x of ["F3", "A3", "D4"]) strings.n(2, 4.5, p(x), 46); strings.n(5, 1.6, p("Bb3"), 40);
    return [low, horn, oohs, drum, harp, strings];
  } },
  prophecy: { bpm: 66, tail: 4, compose(c) {
    const celesta = track(I.celesta, { vol: 86, pan: 80 }), harp = track(I.harp, { vol: 86, pan: 40 });
    ["D5", "F#5", "A5", "D6", "E6", "F#6", "A6"].forEach((x, k) => { celesta.n(k * 0.22, 2, p(x), 60 + k * 3); harp.n(k * 0.22 + 0.05, 2.5, p(x) - 12, 56 + k * 3); });
    const glass = track(I.bowedGlass, { vol: 76 }); for (const x of ["Bb4", "D5", "F5", "A5"]) glass.n(0, 2.2, p(x), 54); glass.ramp(0, 2, 30, 100).ramp(2, 2.4, 100, 20);
    const choir = track(I.choir, { vol: 90 }); for (const x of ["Bb3", "D4", "F4", "A4"]) choir.n(0, 2.1, p(x), 60); choir.ramp(0, 2, 40, 100);
    for (const x of ["D4", "F#4", "A4", "D5"]) choir.n(2, 4, p(x), 74);
    const horns = track(I.horns, { vol: 96, pan: 46 }); for (const x of ["D4", "F#4", "A4"]) horns.n(2, 4, p(x), 74); horns.ramp(2, 3.5, 60, 104).ramp(3.5, 6, 104, 50);
    const strings = track(I.strings, { vol: 92 }); for (const x of ["D3", "A3", "D4", "F#4", "A4"]) strings.n(2, 4, p(x), 70);
    const bell = track(I.bells, { vol: 82, pan: 30 }).n(2, 4, p("D5"), 76);
    const glock = track(I.glock, { vol: 60, pan: 90 }).n(2.02, 3, p("A6"), 56);
    return [celesta, harp, glass, choir, horns, strings, bell, glock];
  } },
  unlock: { bpm: 120, tail: 3, compose(c) {
    const harp = track(I.harp, { vol: 92, pan: 40 }); let x = p("D3"); for (let k = 0; k < 21; k++) { harp.n(k / 21, 1.5, x, 60 + k * 2); x += [2, 2, 1, 2, 2, 2, 1][k % 7]; }
    const run = track(I.violinsFast, { vol: 92, pan: 46 }); ["D4", "E4", "F#4", "G4", "A4", "B4", "C#5", "D5"].forEach((y, k) => run.n(k / 8, 0.14, p(y), 70 + k * 4));
    const brass = track(I.brass, { vol: 100, pan: 70 }); for (const y of ["D3", "A3", "D4", "F#4", "A4"]) brass.n(1, 2.2, p(y), 106);
    const horns = track(I.horns, { vol: 96, pan: 46 }); for (const y of ["D4", "F#4", "A4"]) horns.n(1, 2.2, p(y), 100);
    const timp = track(I.timpani, { vol: 96 }).n(1, 1, p("D2"), 116);
    const cym = track(I.kit, { vol: 84 }).n(1, 3, KIT.crash, 96);
    const glock = track(I.glock, { vol: 64, pan: 88 }).n(1, 2, p("D6"), 70).n(1.02, 2, p("A6"), 60);
    return [harp, run, brass, horns, timp, cym, glock];
  } },
  correct: { bpm: 90, tail: 2.5, compose(c) {
    // A suspended chord that resolves: voices and strings carry it, the celesta only glints (a bell arpeggio alone reads as a ringtone).
    const oohs = track(I.oohs, { vol: 86 }); for (const x of ["D4", "G4", "A4"]) oohs.n(0, 1.05, p(x), 52); for (const x of ["D4", "F#4", "A4", "D5"]) oohs.n(1, 2.2, p(x), 60); oohs.ramp(0, 0.8, 40, 90).ramp(1, 1.6, 80, 104).ramp(1.6, 3.2, 104, 30);
    const strings = track(I.violins, { vol: 82, pan: 46 }); for (const x of ["G5", "A5"]) strings.n(0, 1.05, p(x), 48); for (const x of ["F#5", "A5"]) strings.n(1, 2.2, p(x), 54); strings.ramp(0, 1, 30, 84).ramp(1, 3.2, 84, 20);
    const harp = track(I.harp, { vol: 84, pan: 36 }); for (const [x, t] of [["D3", 1], ["A3", 1.05], ["D4", 1.1], ["F#4", 1.15], ["A4", 1.2]]) harp.n(t, 2.5, p(x), 62);
    const celesta = track(I.celesta, { vol: 58, pan: 82 }).n(1.02, 2, p("A5"), 52).n(1.02, 2, p("D6"), 46);
    const glass = track(I.bowedGlass, { vol: 56, pan: 60 }).n(1, 2, p("F#5"), 40); glass.ramp(1, 1.8, 20, 80).ramp(1.8, 3, 80, 10);
    return [oohs, strings, harp, celesta, glass];
  } },
  wrong: { bpm: 60, tail: 2.2, compose(c) {
    const celli = track(I.celli, { vol: 88, pan: 70 }).n(0, 1.6, p("D3"), 60).n(0, 1.6, p("Eb3"), 56); celli.ramp(0, 0.6, 50, 96).ramp(0.6, 1.6, 96, 30);
    const basses = track(I.basses, { vol: 82, pan: 80 }).n(0, 1.6, p("D2"), 58);
    const oohs = track(I.oohs, { vol: 64 }).n(0.1, 1.4, p("Eb4"), 42).n(0.1, 1.4, p("D4"), 40);
    const timp = track(I.timpani, { vol: 78 }).n(0, 1, p("D2"), 52);
    return [celli, basses, oohs, timp];
  } },
  chime: { bpm: 100, tail: 3.5, compose(c) {
    // Bronze struck as chords, not a stepwise arpeggio (which reads as a doorbell), over a horn call.
    const bells = track(I.bells, { vol: 92, pan: 40 }); for (const x of ["D5", "A5"]) bells.n(0, 3, p(x), 92); for (const x of ["F#5", "D6"]) bells.n(0.75, 3, p(x), 86);
    const church = track(I.churchBell, { vol: 84, pan: 64 }).n(0, 4, p("D4"), 86).n(0.75, 4, p("A3"), 70);
    const horns = track(I.horns, { vol: 90, pan: 50 }); for (const x of ["D4", "F#4", "A4"]) horns.n(0.75, 2.4, p(x), 84); horns.ramp(0.75, 1.5, 70, 110).ramp(1.5, 3.2, 110, 40);
    const brass = track(I.brass, { vol: 74, pan: 70 }); for (const x of ["D3", "A3"]) brass.n(0, 0.6, p(x), 96);
    const timp = track(I.timpani, { vol: 82 }).n(0, 1, p("D2"), 96);
    return [bells, church, horns, brass, timp];
  } },
  begin: { bpm: 90, tail: 3.5, compose(c) {
    const timp = roll(track(I.timpani, { vol: 96, pan: 70 }), c.bpm, 0, 0.75, p("A1"), 40, 100).n(0.75, 1.5, p("D2"), 120);
    const drum = track(I.bassDrum, { vol: 104 }).n(0.75, 2, 36, 124);
    const taiko = track(I.taiko, { vol: 100 }).n(0.75, 1, 34, 120).n(1.5, 1, 36, 84);
    const brass = track(I.brass, { vol: 96, pan: 70 }); for (const x of ["D2", "A2", "D3"]) brass.n(0.75, 2.4, p(x), 108);
    const tuba = track(I.tuba, { vol: 96 }).n(0.75, 2.4, p("D2"), 104);
    const choir = track(I.choir, { vol: 80 }); for (const x of ["D3", "A3", "D4"]) choir.n(0.75, 2.4, p(x), 74);
    return [timp, drum, taiko, brass, tuba, choir];
  } },
};

// ------------------------------------------------------------------ rendering
let bank = null;
function loadBank() {
  if (bank) return bank;
  const bytes = fs.readFileSync(SOUNDFONT);
  bank = SoundBankLoader.fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  return bank;
}

async function render(tracks, { bpm, seconds = null, tail = 4, seed = 1 }) {
  const synth = new SpessaSynthProcessor(SR, { effectsEnabled: false });
  synth.soundBankManager.addSoundBank(loadBank(), "main");
  await synth.ready;
  // The synth applies events on a 128-sample grid: a loop a whole number of blocks long repeats it exactly.
  const spb = 60 / bpm, loop = seconds !== null, L = loop ? Math.round((seconds * SR) / 128) * 128 : 0;
  const rand = rng(seed * 7919 + 13);
  const events = [];
  let free = 0;
  const channels = tracks.map(tr => {
    if (tr.inst.drum) return 9;
    if (free === 9) free++;
    if (free > 15) throw new Error("more than 15 melodic tracks in one stem");
    return free++;
  });
  const used = new Set();
  tracks.forEach((tr, i) => {
    const ch = channels[i];
    if (!used.has(ch)) {
      used.add(ch);
      events.push({ at: 0, order: 0, run: () => {
        if (!tr.inst.drum) synth.controllerChange(ch, 0, tr.inst.bank ?? 0);
        synth.programChange(ch, tr.inst.program);
        synth.controllerChange(ch, 7, tr.vol);
        synth.controllerChange(ch, 10, tr.pan);
        synth.controllerChange(ch, 11, tr.ccs.length ? tr.ccs[0].value : 127);
        synth.controllerChange(ch, 91, 0);
        synth.controllerChange(ch, 93, 0);
      } });
    }
    // Three passes, the middle one kept: a note humanised to start a moment early in the next pass is still heard at the end.
    const passes = loop ? [0, 1, 2] : [0];
    // The same humanisation in every pass, so the kept pass matches the one before it.
    const jitter = tr.notes.map(() => [(rand() - 0.5) * 0.024 * tr.human, Math.round((rand() - 0.5) * 10 * tr.human)]);
    const notes = [];
    for (const pass of passes) {
      const offset = pass * (loop ? L : 0);
      tr.notes.forEach((nt, k) => notes.push({
        pitch: nt.pitch,
        on: Math.max(0, Math.round((nt.t + jitter[k][0]) * spb * SR)) + offset,
        off: Math.round((nt.t + nt.dur) * spb * SR) + offset,
        vel: Math.max(1, Math.min(127, nt.vel + jitter[k][1])),
      }));
      for (const c of tr.ccs) events.push({ at: Math.round(c.t * spb * SR) + offset, order: 1, run: () => synth.controllerChange(ch, c.ctrl, c.value) });
    }
    // A note-off names only a pitch: one that lands after the same pitch is struck again would silence the new
    // note (a chord tone held over a chord change would drop out). Each note ends where its successor begins.
    notes.sort((a, b) => a.on - b.on);
    // A pad ties a common tone over the change instead of striking it again.
    const sounding = new Map(), kept = [];
    for (const nt of notes) {
      const before = sounding.get(nt.pitch);
      if (before && before.off >= nt.on) {
        if (tr.tie) { before.off = Math.max(before.off, nt.off); continue; }
        before.off = nt.on;
      }
      sounding.set(nt.pitch, nt);
      kept.push(nt);
    }
    for (const nt of kept) {
      events.push({ at: nt.on, order: 2, run: () => synth.noteOn(ch, nt.pitch, nt.vel) });
      events.push({ at: Math.max(nt.on + 1, nt.off), order: 1, run: () => synth.noteOff(ch, nt.pitch) });
    }
  });
  events.sort((a, b) => a.at - b.at || a.order - b.order);
  const lastNote = events.reduce((m, e) => Math.max(m, e.at), 0);
  const blend = Math.round(0.25 * SR);
  const total = loop ? 2 * L + blend : lastNote + Math.round(tail * SR);
  const left = new Float32Array(total), right = new Float32Array(total);
  let e = 0;
  for (let i = 0; i < total; i += 128) {
    const n = Math.min(128, total - i);
    while (e < events.length && events[e].at < i + n) events[e++].run();
    synth.process(left, right, i, n);
  }
  if (loop) {
    // The kept pass begins by blending in from what really follows its own end, so the wrap is continuous
    // even where a voice from the pass before rang differently (a long release, a voice the synth stole).
    const outL = left.slice(L, 2 * L), outR = right.slice(L, 2 * L);
    for (let i = 0; i < blend; i++) {
      const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / blend);
      outL[i] = w * left[2 * L + i] + (1 - w) * outL[i];
      outR[i] = w * right[2 * L + i] + (1 - w) * outR[i];
    }
    return [outL, outR];
  }
  // A stinger ends where its tail falls below -70 dBFS.
  let end = total;
  while (end > lastNote && Math.max(Math.abs(left[end - 1]), Math.abs(right[end - 1])) < 3e-4) end--;
  return [left.slice(0, Math.min(total, end + Math.round(0.05 * SR))), right.slice(0, Math.min(total, end + Math.round(0.05 * SR)))];
}

function writeWav(file, [left, right]) {
  const n = left.length, data = Buffer.alloc(44 + n * 8);
  data.write("RIFF", 0); data.writeUInt32LE(36 + n * 8, 4); data.write("WAVE", 8); data.write("fmt ", 12);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(3, 20); data.writeUInt16LE(2, 22); data.writeUInt32LE(SR, 24);
  data.writeUInt32LE(SR * 8, 28); data.writeUInt16LE(8, 32); data.writeUInt16LE(32, 34); data.write("data", 36); data.writeUInt32LE(n * 8, 40);
  for (let i = 0; i < n; i++) { data.writeFloatLE(left[i], 44 + i * 8); data.writeFloatLE(right[i], 48 + i * 8); }
  fs.writeFileSync(file, data);
}

const peakOf = ([l, r]) => { let m = 0; for (let i = 0; i < l.length; i++) m = Math.max(m, Math.abs(l[i]), Math.abs(r[i])); return m; };

fs.mkdirSync(OUT, { recursive: true });
const plan = { sampleRate: SR, cues: {}, stingers: {} };
let seed = 1;
for (const [id, cue] of Object.entries(CUES)) {
  seed++;
  if (ONLY && !ONLY.includes(id)) continue;
  const seconds = cueSeconds(cue), beats = cue.bars * cue.meter;
  const stems = COMPOSE[id]({ bpm: cue.bpm, meter: cue.meter, bars: cue.bars, beats });
  for (const stem of cue.stems) if (!stems[stem]) throw new Error(`${id} has no ${stem}`);
  plan.cues[id] = { seconds, bpm: cue.bpm, stems: cue.stems };
  for (const stem of cue.stems) {
    const started = performance.now();
    const audio = await render(stems[stem], { bpm: cue.bpm, seconds, seed: seed * 10 + cue.stems.indexOf(stem) });
    writeWav(path.join(OUT, `${id}-${stem}.wav`), audio);
    plan.cues[id].seconds = audio[0].length / SR;
    console.log(`${id}-${stem}`.padEnd(18), `${seconds.toFixed(2)} s`, `peak ${peakOf(audio).toFixed(3)}`, `${Math.round(performance.now() - started)} ms`);
  }
}
for (const [id, s] of Object.entries(STING)) {
  if (ONLY && !ONLY.includes(`stinger-${id}`) && !ONLY.includes("stingers")) continue;
  const audio = await render(s.compose({ bpm: s.bpm }), { bpm: s.bpm, tail: s.tail, seed: id.length });
  writeWav(path.join(OUT, `stinger-${id}.wav`), audio);
  plan.stingers[id] = { seconds: audio[0].length / SR };
  console.log(`stinger-${id}`.padEnd(18), `${(audio[0].length / SR).toFixed(2)} s`, `peak ${peakOf(audio).toFixed(3)}`);
}
const planFile = path.join(OUT, "plan.json");
const old = fs.existsSync(planFile) ? JSON.parse(fs.readFileSync(planFile, "utf8")) : { cues: {}, stingers: {} };
fs.writeFileSync(planFile, JSON.stringify({ sampleRate: SR, cues: { ...old.cues, ...plan.cues }, stingers: { ...old.stingers, ...plan.stingers } }, null, 2));
