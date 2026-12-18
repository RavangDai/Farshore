// Renders the narrated "How to play" lines (src/lib/arcade/tutorial.ts: the
// trials', the Rescue Race's and the Warden Hunt's) in the narrator's voice.
// Offline only: see voice-tools.mjs for the tools it needs.
//
//   node --experimental-strip-types scripts/audio/render-tutorial.mjs [line-id ...]
//
// Writes 24 kHz mono WAV masters to .cache/audio-build/tutorial; then
// scripts/audio/master_tutorial.py [line-id ...] masters them into
// public/audio/farshore/tutorial.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ALL_TUTORIAL_BEATS } from "../../src/lib/arcade/tutorial.ts";
import { CAST, createKokoro, encodeWav, renderLine, wanted } from "./voice-tools.mjs";

const out = path.join(process.cwd(), ".cache", "audio-build", "tutorial");
await mkdir(out, { recursive: true });
const beats = new Map(ALL_TUTORIAL_BEATS().map(b => [b.id, b]));
const engine = await createKokoro();
for (const id of wanted([...beats.keys()])) {
  const beat = beats.get(id), started = performance.now();
  // A teacher's pace: a clear breath between sentences.
  const audio = await renderLine(engine, beat.spoken ?? beat.text, CAST.bard, 1.6);
  await writeFile(path.join(out, `${id}.wav`), encodeWav(audio, engine.sampleRate));
  console.log(`${id.padEnd(12)} ${(audio.length / engine.sampleRate).toFixed(2)} s  (${((performance.now() - started) / 1000).toFixed(1)} s)`);
}
