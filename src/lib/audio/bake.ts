import { fade, normalize, rng } from "./dsp.ts";
import { sounds, type Recipe, type SoundName } from "./sounds.ts";

export type Baked = { channels: Float32Array[]; rate: number };
const hash = (text: string) => [...text].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);

/** One variant of a sound, rendered from its recipe: the same samples whether the page or the worker does it. */
export function bakeSound(name: SoundName, variant: number, sampleRate: number): Baked {
  const recipe: Recipe = sounds[name], rate = Math.min(sampleRate, recipe.rate ?? sampleRate);
  const rendered = recipe.render(rate, rng(hash(name) * 13 + variant)), channels = Array.isArray(rendered) ? rendered : [rendered];
  normalize(channels, 0.9);
  if (!recipe.loop) for (const channel of channels) fade(channel, rate);
  return { channels, rate };
}
