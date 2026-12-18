// Renders the phrases FARSHORE whispers: the Hushbloom Garden's lure, and the
// Sleeper's voices under the hardest difficulty. scripts/audio/master_score.py
// --whispers replaces the voicing with breath (it keeps each phrase's own
// spectral envelope, LPC), so they are real words, whispered. Offline only:
// see voice-tools.mjs for the tools it needs.
//
//   node --experimental-strip-types scripts/audio/render-whispers.mjs [name ...]
//
// Writes 24 kHz mono WAVs to .cache/audio-build/whisper.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createKokoro, encodeWav, wanted } from "./voice-tools.mjs";

/** name: [Kokoro voice, speed, phrase]. Original lines. */
export const WHISPERS = {
  "lotus-1": ["af_bella", 0.82, "Stay. Forget the sea."],
  "lotus-2": ["af_heart", 0.8, "Sleep now. Sweet dreambloom."],
  "lotus-3": ["af_bella", 0.82, "Home is only a dream."],
  "lotus-4": ["af_nicole", 0.8, "Why sail, when you could rest?"],
  "wrath-1": ["am_fenrir", 0.8, "We see you."],
  "wrath-2": ["af_nicole", 0.78, "Wake us."],
  "wrath-3": ["bm_george", 0.8, "Kneel, wanderer."],
  "wrath-4": ["af_bella", 0.8, "The deep remembers."],
};

const out = path.join(process.cwd(), ".cache", "audio-build", "whisper");
await mkdir(out, { recursive: true });
const engine = await createKokoro();
for (const name of wanted(Object.keys(WHISPERS))) {
  const [voice, speed, text] = WHISPERS[name];
  await writeFile(path.join(out, `${name}.wav`), encodeWav(await engine.say(text, { voice, speed }), engine.sampleRate));
  console.log(name.padEnd(10), voice.padEnd(10), text);
}
