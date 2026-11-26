// Renders the phrases FARSHORE whispers (the Lotus-Eaters' lure, the gods'
// voices in Divine Wrath) with the game's own Kokoro-82M voices. The voicing
// is replaced by breath in scripts/audio/master_score.py, which keeps each
// phrase's own spectral envelope (LPC), so they are real words, whispered.
//
//   node --experimental-strip-types scripts/audio/render-whispers.mjs
//
// Writes 24 kHz mono WAVs to .cache/audio-build/whisper.

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createKokoroEngine } from "../../server/lib/kokoro.ts";
import { encodeWav, prepareSpeech } from "../../server/lib/wav.ts";

/** name: [Kokoro voice, speed, phrase]. Original lines. */
export const WHISPERS = {
  "lotus-1": ["af_bella", 0.82, "Stay. Forget the sea."],
  "lotus-2": ["af_heart", 0.8, "Sleep now. Sweet lotus."],
  "lotus-3": ["af_bella", 0.82, "Home is only a dream."],
  "lotus-4": ["af_nicole", 0.8, "Why sail, when you could rest?"],
  "wrath-1": ["am_fenrir", 0.8, "We see you."],
  "wrath-2": ["af_nicole", 0.78, "Hubris."],
  "wrath-3": ["bm_george", 0.8, "Kneel, mortal."],
  "wrath-4": ["af_bella", 0.8, "The gods remember."],
};

const out = path.join(process.cwd(), ".cache", "audio-build", "whisper");
await mkdir(out, { recursive: true });
const engine = await createKokoroEngine();
for (const [name, [voice, speed, text]] of Object.entries(WHISPERS)) {
  const raw = await engine.synthesize(text, voice, speed);
  await writeFile(path.join(out, `${name}.wav`), encodeWav(prepareSpeech(raw, engine.sampleRate), engine.sampleRate));
  console.log(name.padEnd(10), voice.padEnd(10), text);
}
