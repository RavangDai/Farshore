// Renders the narrated "How to play" lines (src/lib/arcade/tutorial.ts: the
// trials', the Rescue Race's and the Lotus Hunt's) in the
// bard's Kokoro-82M voice, the same engine, voice and clean-up as the pack's
// narration. Free and offline once the model is cached.
//
//   node --experimental-strip-types scripts/audio/render-tutorial.mjs [line-id ...]
//
// Writes 24 kHz mono WAV masters to .cache/audio-build/tutorial; then
// scripts/audio/master_tutorial.py masters them into public/audio/farshore/tutorial.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createKokoroEngine } from "../../server/lib/kokoro.ts";
import { encodeWav, prepareSpeech } from "../../server/lib/wav.ts";
import { ALL_TUTORIAL_BEATS } from "../../src/lib/arcade/tutorial.ts";
import { voices } from "../../src/lib/arcade/rivals.ts";
import { pronounce } from "../../src/lib/speech/lexicon.ts";
import { pauseAfter, sentences } from "../../src/lib/speech/sentences.ts";

const out = path.join(process.cwd(), ".cache", "audio-build", "tutorial");
await mkdir(out, { recursive: true });
const only = new Set(process.argv.slice(2));
const engine = await createKokoroEngine();
const bard = voices.bard;

for (const beat of ALL_TUTORIAL_BEATS()) {
  if (only.size && !only.has(beat.id)) continue;
  const started = performance.now(), parts = [];
  for (const piece of sentences(beat.spoken ?? beat.text)) {
    const raw = await engine.synthesize(pronounce(piece), bard.kokoro, bard.speed);
    parts.push(prepareSpeech(raw, engine.sampleRate));
    // A teacher's pace: a clear breath between sentences, as the pack's narration has.
    parts.push(new Float32Array(Math.round(engine.sampleRate * pauseAfter(piece) * 1.6)));
  }
  parts.pop();
  const total = parts.reduce((n, p) => n + p.length, 0), joined = new Float32Array(total);
  let at = 0;
  for (const p of parts) { joined.set(p, at); at += p.length; }
  await writeFile(path.join(out, `${beat.id}.wav`), encodeWav(joined, engine.sampleRate));
  console.log(`${beat.id.padEnd(12)} ${(total / engine.sampleRate).toFixed(2)} s  (${((performance.now() - started) / 1000).toFixed(1)} s)`);
}
