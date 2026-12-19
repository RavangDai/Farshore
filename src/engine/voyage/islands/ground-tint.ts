// The islands' ground sets and the tints that bring each to a target colour (M4.5).
// Plain data and arithmetic: the tests import it without the engine.

export const GROUND_SETS = ["basalt", "limestone", "masonry", "cliff", "grass", "sand"] as const;
export type GroundSet = (typeof GROUND_SETS)[number];

/**
 * Each set's mean albedo (linear RGB over the whole texture), measured from the files in
 * public/assets/voyage/textures (tests/voyage-m45.test.mjs re-measures them). A ground's tint is the
 * colour it should average to; dividing by these turns the tint into the multiplier that gets it there,
 * whatever the scan's own brightness and hue.
 */
export const GROUND_MEAN: Record<GroundSet, readonly [number, number, number]> = {
  basalt: [0.069, 0.052, 0.037],
  limestone: [0.301, 0.244, 0.185],
  masonry: [0.261, 0.191, 0.122],
  cliff: [0.212, 0.092, 0.034],
  grass: [0.317, 0.234, 0.105],
  sand: [0.225, 0.173, 0.108],
};

/** The multiplier that brings set `set` to average the sRGB colour `hex` (linear light). */
export function groundTint(set: GroundSet, hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const m = GROUND_MEAN[set];
  return [lin((n >> 16) & 255) / m[0], lin((n >> 8) & 255) / m[1], lin(n & 255) / m[2]];
}
