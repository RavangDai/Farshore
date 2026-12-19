// The voyage's four quality tiers (M4.5). The game's own setting has three
// (cinematic, balanced, lite; lite shows the painted film instead), so the
// voyage maps it onto these, and drops a tier for the next crossing when a
// crossing measured slow on this device (see `noteFrameTimes`).

import type { ShipDetail } from "../../engine/ships/farshore-ship.ts";

export type VoyageTier = "low" | "medium" | "high" | "cinematic";
export const VOYAGE_TIER_ORDER: readonly VoyageTier[] = ["low", "medium", "high", "cinematic"];

export type TierBudget = {
  /** The canvas's device-pixel-ratio cap. */
  dpr: number;
  ocean: { segments: number; rings: number };
  ship: ShipDetail;
  /** Island dressing: 0 about half the rocks and small props, 1 or 2 all of them (the builders test it as on or off). */
  islands: 0 | 1 | 2;
  /** The sun's shadow map size (0: no shadows). */
  shadows: number;
  bloom: boolean;
  /** Depth of field on the close shots. */
  dof: boolean;
  /** Multisampling of the post-process target (1: none). */
  msaa: number;
  fxaa: boolean;
  /** Rowers each side (one skinned body each side; the rest instanced). */
  rowers: number;
  /** The helmsman and the hand at the mast. */
  hands: boolean;
  /** The coat tails' spring simulation (off: they hang). */
  coat: boolean;
  /** Rain drops at full rain; spray droplets. */
  rain: number;
  spray: number;
  /** The reflection probe's face size. */
  probe: number;
};

export const VOYAGE_TIERS: Record<VoyageTier, TierBudget> = {
  low: { dpr: 1, ocean: { segments: 96, rings: 72 }, ship: "low", islands: 0, shadows: 0, bloom: false, dof: false, msaa: 1, fxaa: false, rowers: 4, hands: false, coat: false, rain: 700, spray: 120, probe: 64 },
  medium: { dpr: 1, ocean: { segments: 160, rings: 100 }, ship: "medium", islands: 1, shadows: 1024, bloom: true, dof: false, msaa: 1, fxaa: true, rowers: 8, hands: true, coat: true, rain: 1400, spray: 260, probe: 128 },
  high: { dpr: 1.25, ocean: { segments: 224, rings: 128 }, ship: "high", islands: 2, shadows: 2048, bloom: true, dof: false, msaa: 4, fxaa: false, rowers: 8, hands: true, coat: true, rain: 2200, spray: 400, probe: 256 },
  cinematic: { dpr: 1.5, ocean: { segments: 256, rings: 144 }, ship: "high", islands: 2, shadows: 2048, bloom: true, dof: true, msaa: 4, fxaa: false, rowers: 8, hands: true, coat: true, rain: 2800, spray: 520, probe: 256 },
};

export const TIER_KEY = "farshore-voyage-tier-v1";

/** The game's graphics setting as a voyage tier, less any step down this device earned on an earlier crossing. */
export function voyageTier(quality: "cinematic" | "balanced", stored: string | null = null): VoyageTier {
  const wanted: VoyageTier = quality === "cinematic" ? "cinematic" : "medium";
  const cap = VOYAGE_TIER_ORDER.includes(stored as VoyageTier) ? (stored as VoyageTier) : null;
  if (!cap) return wanted;
  return VOYAGE_TIER_ORDER[Math.min(VOYAGE_TIER_ORDER.indexOf(wanted), VOYAGE_TIER_ORDER.indexOf(cap))];
}

/**
 * After a crossing: the tier the next one should use, from the frame times
 * measured (ms, the film's own frames). A crossing whose median frame ran
 * slower than 50 fps, or whose slowest tenth ran under 30, steps down one
 * tier; one that held 60 comfortably is left where it is (never raised
 * automatically: the player's setting is the ceiling).
 */
export function noteFrameTimes(tier: VoyageTier, frames: readonly number[]): VoyageTier {
  if (frames.length < 60) return tier;
  const sorted = [...frames].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)], p90 = sorted[Math.floor(sorted.length * 0.9)];
  const i = VOYAGE_TIER_ORDER.indexOf(tier);
  if ((median > 20 || p90 > 33) && i > 0) return VOYAGE_TIER_ORDER[i - 1];
  return tier;
}
