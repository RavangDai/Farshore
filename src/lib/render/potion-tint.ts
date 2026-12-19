// The Glass Conservatory's potions: one painted flask (art-src/m3/sprites/
// flask.png, a clear glass flask of strong blue liquid under a cork and a
// brass collar), its liquid recoloured per brew. Only the liquid changes: the
// glass, its highlights, the cork and the brass keep their own colours, which
// a whole-sprite hue rotation could not. Pure: the scene runs it on canvas
// pixels once per brew, the tests on the built sprite.

import type { Tile } from "../encounters/mythic";

export type Rgb = readonly [number, number, number];

/** How each brew looks: its liquid, the glow it throws, and the mark painted over the glass. */
export const POTION_LOOKS: Record<Exclude<Tile, 0>, { liquid: Rgb; glow: string; mark: "" | "swine" | "rune" | "curse" }> = {
  /** Wine. */
  1: { liquid: [206, 34, 48], glow: "#ff3a3a", mark: "" },
  /** Wakeroot. */
  2: { liquid: [64, 196, 58], glow: "#9cff7a", mark: "" },
  /** Husk: the swine brew. */
  3: { liquid: [240, 142, 186], glow: "#ffc6dc", mark: "swine" },
  /** Rune. */
  4: { liquid: [146, 72, 232], glow: "#b06bff", mark: "rune" },
  /** Curse. */
  5: { liquid: [44, 30, 56], glow: "#7a3aa8", mark: "curse" },
};

/** The painted liquid's mean colour (measured on the built sprite, 2026-12-18). */
export const LIQUID_MEAN: Rgb = [34, 129, 221];

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** How much a pixel is the flask's liquid (0-1): how far its blue leads its red and green. */
export function liquidWeight(r: number, g: number, b: number, a: number) {
  if (a < 8) return 0;
  const lead = b - Math.max(r, g);
  return Math.min(1, Math.max(0, (lead - 18) / 40));
}

/**
 * Recolour the liquid of an RGBA buffer to `target`, in place. Each liquid
 * pixel keeps its shading (its brightness against the liquid's mean), so the
 * flask's depth and the light through it survive; everything else is untouched.
 */
export function tintLiquid(data: Uint8ClampedArray | Uint8Array, target: Rgb, mean: Rgb = LIQUID_MEAN) {
  const ref = luma(mean[0], mean[1], mean[2]);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const m = liquidWeight(r, g, b, data[i + 3]);
    if (m <= 0) continue;
    const shade = Math.pow(luma(r, g, b) / ref, 0.9);
    for (let k = 0; k < 3; k++) {
      const v = Math.min(255, target[k] * shade);
      data[i + k] = Math.round(data[i + k] + (v - data[i + k]) * m);
    }
  }
  return data;
}
