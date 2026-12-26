// Renders the game's sounds off the main thread: one recipe can take most of a
// second, which in play would be a freeze (voyage-audio.ts, prepare()).

import { bakeSound } from "./bake.ts";
import type { SoundName } from "./sounds.ts";

self.onmessage = (e: MessageEvent<{ name: SoundName; variant: number; sampleRate: number }>) => {
  const { name, variant, sampleRate } = e.data, post = self as unknown as Worker;
  try {
    const { channels, rate } = bakeSound(name, variant, sampleRate);
    post.postMessage({ name, variant, channels, rate }, channels.map(c => c.buffer as ArrayBuffer));
  } catch {
    post.postMessage({ name, variant, channels: null, rate: 0 });
  }
};
