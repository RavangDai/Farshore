// Renders the narrator's chapter lines and the characters' lines
// (src/lib/audio/library.ts LINES), each in its speaker's voice (CAST).
// Offline only: see voice-tools.mjs for the tools it needs.
//
//   node --experimental-strip-types scripts/audio/render-voices.mjs [line-id ...]
//
// Writes 24 kHz mono WAV masters to .cache/audio-build/voice; then
// scripts/audio/master_audio.py --voices [line-id ...] masters them into
// public/audio/farshore/voice.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { LINES } from "../../src/lib/audio/library.ts";
import { CAST, createKokoro, encodeWav, renderLine, wanted } from "./voice-tools.mjs";

const out = path.join(process.cwd(), ".cache", "audio-build", "voice");
await mkdir(out, { recursive: true });
const engine = await createKokoro();
for (const id of wanted(Object.keys(LINES))) {
  const line = LINES[id], started = performance.now();
  // Narration breathes a little longer between sentences than a character does.
  const audio = await renderLine(engine, line.subtitle, CAST[line.voice], line.kind === "narration" ? 1.8 : 1.2);
  await writeFile(path.join(out, `${id}.wav`), encodeWav(audio, engine.sampleRate));
  console.log(`${id.padEnd(20)} ${line.voice.padEnd(9)} ${(audio.length / engine.sampleRate).toFixed(2)} s  (${((performance.now() - started) / 1000).toFixed(1)} s)`);
}
