// Offline voice rendering for FARSHORE's recorded lines. The game itself never
// loads a speech model: every line is rendered once, here, then mastered and
// shipped as plain audio files. Nothing in this folder runs in the game.
//
// The speech engine is not a dependency of the game. Install it anywhere
// outside the project, and point FARSHORE_VOICE_TOOLS at that folder:
//
//   npm install --prefix <dir> kokoro-js@1.2.1 @huggingface/transformers@3.8.1
//
// The model (onnx-community/Kokoro-82M-v1.0-ONNX, Apache-2.0) is cached in
// .cache/models, or FARSHORE_MODEL_CACHE. The lines it makes are AI-generated
// audio: see docs/ART-CREDITS.md for the disclosure.

import { existsSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spoken } from "../../src/lib/lore/names.ts";

export const KOKORO_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
export const SAMPLE_RATE = 24000;

/**
 * Who reads what: the Kokoro voice and speed for each speaker. Big voices get
 * their weight from EQ in the browser (src/lib/arcade/rivals.ts), never from
 * a pitch shift here.
 */
export const CAST = {
  bard: { voice: "bm_george", speed: 0.95 },
  captain: { voice: "am_michael", speed: 0.95 },
  lotus: { voice: "af_heart", speed: 0.9 },
  cyclops: { voice: "am_fenrir", speed: 0.88 },
  aeolus: { voice: "am_puck", speed: 1.05 },
  circe: { voice: "bf_emma", speed: 0.95 },
  sirens: { voice: "af_bella", speed: 0.88 },
  scylla: { voice: "am_michael", speed: 0.92 },
  calypso: { voice: "am_fenrir", speed: 0.9 },
  bow: { voice: "bm_fable", speed: 1.03 },
};

/** The speech engine's packages, from the tools folder, as one module so kokoro-js and transformers share one instance. */
export async function loadTools() {
  const dir = process.env.FARSHORE_VOICE_TOOLS;
  if (!dir || !existsSync(path.join(dir, "node_modules", "kokoro-js"))) {
    throw new Error("Set FARSHORE_VOICE_TOOLS to a folder with kokoro-js@1.2.1 and @huggingface/transformers@3.8.1 installed (see scripts/audio/voice-tools.mjs).");
  }
  const entry = path.join(dir, "farshore-voice-entry.mjs");
  if (!existsSync(entry)) {
    writeFileSync(entry, 'export * from "@huggingface/transformers";\nexport { KokoroTTS } from "kokoro-js";\nexport { phonemize } from "phonemizer";\n');
  }
  return import(pathToFileURL(entry).href);
}

/** Loads Kokoro once and warms it, so the first line does not pay for graph optimization. */
export async function createKokoro() {
  const tools = await loadTools();
  const { env, AutoTokenizer, StyleTextToSpeech2Model, KokoroTTS } = tools;
  env.cacheDir = process.env.FARSHORE_MODEL_CACHE || path.join(process.cwd(), ".cache", "models");
  const threads = Math.max(2, Math.min(8, Math.floor(os.availableParallelism() / 2)));
  const [model, tokenizer] = await Promise.all([
    StyleTextToSpeech2Model.from_pretrained(KOKORO_MODEL, {
      dtype: "uint8",
      device: "cpu",
      session_options: { intraOpNumThreads: threads, interOpNumThreads: 1, graphOptimizationLevel: "all", executionMode: "sequential" },
    }),
    AutoTokenizer.from_pretrained(KOKORO_MODEL),
  ]);
  const tts = new KokoroTTS(model, tokenizer);
  await tts.generate("Ready.", { voice: "bm_george" });
  return {
    sampleRate: SAMPLE_RATE,
    /** One piece of text, read with the invented names respelled for the voice. */
    async say(text, { voice, speed }) {
      const audio = await tts.generate(spoken(text), { voice, speed });
      return prepareSpeech(audio.audio, SAMPLE_RATE);
    },
  };
}

/**
 * A whole line: sentence by sentence, with a breath between them (`breath`
 * scales the pause after each), so long lines keep their phrasing.
 */
export async function renderLine(engine, text, speaker, breath = 1.6) {
  const parts = [];
  for (const piece of sentences(text)) {
    parts.push(await engine.say(piece, speaker));
    parts.push(new Float32Array(Math.round(engine.sampleRate * pauseAfter(piece) * breath)));
  }
  parts.pop();
  const joined = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { joined.set(p, at); at += p.length; }
  return joined;
}

/** Splits a line into sentences; fragments under 16 characters stay with a neighbour, and an over-long sentence breaks at commas. */
export function sentences(text) {
  const out = [];
  for (const part of text.trim().split(/(?<=[.!?…]["')\]]*)\s+/)) {
    if (!part) continue;
    if (out.length && (part.length < 16 || out[out.length - 1].length < 16)) out[out.length - 1] += " " + part;
    else out.push(part);
  }
  return out.flatMap(sentence => {
    if (sentence.length <= 200) return [sentence];
    const parts = [];
    for (const clause of sentence.split(/(?<=[,;:])\s+/)) {
      if (parts.length && parts[parts.length - 1].length + clause.length < 200) parts[parts.length - 1] += " " + clause;
      else parts.push(clause);
    }
    return parts;
  });
}

/** The pause after a piece: a full stop breathes longer than a comma. */
export const pauseAfter = piece => (/[.!?…]["')\]]*$/.test(piece) ? 0.2 : /[,;:—]$/.test(piece) ? 0.1 : 0.12);

const SILENCE = 10 ** (-50 / 20), TARGET_RMS = 10 ** (-18 / 20), PEAK = 0.89;

/** A second-order Butterworth high-pass, in place. */
function highPass(samples, sampleRate, cutoff) {
  const w = (2 * Math.PI * cutoff) / sampleRate, cos = Math.cos(w), alpha = Math.sin(w) / Math.SQRT2;
  const a0 = 1 + alpha, b0 = (1 + cos) / 2 / a0, b1 = -(1 + cos) / a0, b2 = b0, a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    samples[i] = y;
  }
}

/** RMS over the 20 ms windows that hold speech, ignoring the pauses. */
function speechRms(samples, sampleRate) {
  const size = Math.max(1, Math.round(sampleRate * 0.02)), windows = [];
  for (let at = 0; at < samples.length; at += size) {
    let sum = 0, n = 0;
    for (let i = at; i < Math.min(samples.length, at + size); i++, n++) sum += samples[i] * samples[i];
    windows.push(Math.sqrt(sum / Math.max(1, n)));
  }
  const gate = Math.max(...windows) * 10 ** (-30 / 20), voiced = windows.filter(v => v >= gate);
  return Math.sqrt(voiced.reduce((s, v) => s + v * v, 0) / Math.max(1, voiced.length));
}

/** Trims silence (keeping 40 ms), removes rumble below 70 Hz, levels speech to -18 dBFS RMS with peaks under -1 dBFS, and fades the ends. */
export function prepareSpeech(samples, sampleRate) {
  let start = 0, end = samples.length - 1;
  while (start < samples.length && Math.abs(samples[start]) < SILENCE) start++;
  if (start === samples.length) return new Float32Array(0);
  while (end > start && Math.abs(samples[end]) < SILENCE) end--;
  const margin = Math.round(sampleRate * 0.04);
  const out = samples.slice(Math.max(0, start - margin), Math.min(samples.length, end + 1 + margin));
  highPass(out, sampleRate, 70);
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const rms = speechRms(out, sampleRate);
  if (peak > 0 && rms > 0) {
    const gain = Math.min(TARGET_RMS / rms, PEAK / peak);
    for (let i = 0; i < out.length; i++) out[i] *= gain;
  }
  const fadeIn = Math.min(out.length, Math.round(sampleRate * 0.008)), fadeOut = Math.min(out.length, Math.round(sampleRate * 0.01));
  for (let i = 0; i < fadeIn; i++) out[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut; i++) out[out.length - 1 - i] *= i / fadeOut;
  return out;
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples, sampleRate) {
  const bytes = new Uint8Array(44 + samples.length * 2), view = new DataView(bytes.buffer);
  const text = (offset, value) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
  text(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); text(8, "WAVE"); text(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return bytes;
}

/** The ids asked for on the command line, or every id when none were. */
export const wanted = ids => {
  const only = new Set(process.argv.slice(2).filter(a => !a.startsWith("--")));
  return only.size ? ids.filter(id => only.has(id)) : ids;
};
