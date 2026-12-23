// The voyage's four quality tiers (M4.5). The game's own setting has three
// (cinematic, balanced, lite; lite shows the painted film instead), so the
// voyage maps it onto these, and drops a tier for the next crossing when a
// crossing measured slow on this device (see `noteFrameTimes`).

import type { ShipDetail } from "../../engine/ships/farshore-ship.ts";
import type { TrialId } from "../arcade/arcade.ts";

export type VoyageTier = "low" | "medium" | "high" | "cinematic";
export const VOYAGE_TIER_ORDER: readonly VoyageTier[] = ["low", "medium", "high", "cinematic"];

export type TierBudget = {
  /** The canvas's device-pixel-ratio cap. */
  dpr: number;
  /** Internal render scale, applied after the device-pixel-ratio cap. */
  renderScale?: number;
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
  /** Rowers each side, instanced from two separately posed bodies. */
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
  /**
   * Surface detail on the ship: 0 the texture sets alone; 1 adds edge wear (paint chipped and wood worn
   * bare on real edges) and cavity shading (grime where the deck meets the bulwark); 2 adds parallax
   * occlusion from each set's height map.
   */
  surface: 0 | 1 | 2;
  /** The islands' ground displaced by its rock's height map: 0 none, 1 or 2 finer meshes. */
  displace: 0 | 1 | 2;
  /** Sun shadow cascades (0: one map round the ship); contact-hardening (PCSS) penumbrae. */
  cascades: number;
  contactHardening: boolean;
  /** Screen-space ambient occlusion. */
  ssao: boolean;
  /** Bounce light from the sun (reflective shadow maps). */
  gi: boolean;
  /** The sea's planar reflection of the ship and islands, at this fraction of the canvas size (0: none). */
  mirror: number;
  /** Shafts of light round the sail, the rigging and the islands when the sun or moon is in the sky. */
  godRays: boolean;
  /** Lens flare on the sun. */
  flares: boolean;
  /** The moving cloud deck (and its shadows on the sea, ship and islands): 0 the painted sky alone, 1, 2 finer. */
  clouds: 0 | 1 | 2;
  /** Spindrift, mist, sparks, splashes and wind streaks (a multiplier on each emitter's count; 0: none). */
  particles: number;
  /** Grass and fern tufts on the islands (a multiplier on their count; 0: none). */
  foliage: number;
};

export const VOYAGE_TIERS: Record<VoyageTier, TierBudget> = {
  low: { dpr: 1, ocean: { segments: 96, rings: 72 }, ship: "low", islands: 0, shadows: 0, bloom: false, dof: false, msaa: 1, fxaa: false, rowers: 8, hands: false, coat: false, rain: 700, spray: 120, probe: 64,
    surface: 0, displace: 0, cascades: 0, contactHardening: false, ssao: false, gi: false, mirror: 0, godRays: false, flares: false, clouds: 0, particles: 0, foliage: 0 },
  medium: { dpr: 1, renderScale: 0.9, ocean: { segments: 160, rings: 100 }, ship: "medium", islands: 1, shadows: 1024, bloom: true, dof: false, msaa: 1, fxaa: true, rowers: 8, hands: true, coat: true, rain: 1400, spray: 260, probe: 128,
    surface: 1, displace: 1, cascades: 0, contactHardening: false, ssao: false, gi: false, mirror: 0, godRays: false, flares: true, clouds: 1, particles: 0.5, foliage: 0.5 },
  high: { dpr: 1.25, ocean: { segments: 224, rings: 128 }, ship: "high", islands: 2, shadows: 1536, bloom: true, dof: false, msaa: 4, fxaa: false, rowers: 8, hands: true, coat: true, rain: 2200, spray: 400, probe: 256,
    surface: 2, displace: 2, cascades: 2, contactHardening: false, ssao: false, gi: false, mirror: 0, godRays: false, flares: true, clouds: 2, particles: 0.75, foliage: 0.75 },
  // The heavy set (AO, bounce light, the sea's mirror, god rays, cascaded soft shadows) is the Cinematic
  // setting's alone: it is filmed for 30 fps on an integrated GPU (see noteFrameTimes), the others for 60.
  cinematic: { dpr: 1.5, renderScale: 0.85, ocean: { segments: 256, rings: 144 }, ship: "high", islands: 2, shadows: 1536, bloom: true, dof: true, msaa: 2, fxaa: false, rowers: 8, hands: true, coat: true, rain: 2800, spray: 520, probe: 256,
    surface: 2, displace: 2, cascades: 3, contactHardening: true, ssao: true, gi: true, mirror: 0.5, godRays: true, flares: true, clouds: 2, particles: 1, foliage: 1 },
};

const GALE_TIERS: Record<VoyageTier, TierBudget> = {
  // The Gale's scripted shots are of the hands on deck, so even the low tier has them (far-detail).
  low: { ...VOYAGE_TIERS.low, hands: true },
  // The Gale's sea throws far more spray (fine droplets, so many more of them).
  medium: { ...VOYAGE_TIERS.medium, renderScale: .86, spray: 420 },
  high: { ...VOYAGE_TIERS.high, renderScale: .86, msaa: 2, cascades: 0, spray: 700 },
  // Overcast Gale gets its deck fill from the sky and lantern. Keep AO, depth of field,
  // contact-hardening shadows and reflections without rendering a direct-sun bounce map.
  cinematic: { ...VOYAGE_TIERS.cinematic, renderScale: .74, cascades: 2, gi: false, mirror: .33, spray: 900 },
};

export const voyageBudget = (tier: VoyageTier, destination: TrialId): TierBudget => (
  destination === "aeolus" ? GALE_TIERS[tier] : VOYAGE_TIERS[tier]
);

/** The frame each tier is filmed for (ms): CINEMATIC carries the heavy effects and holds 30 fps; the rest hold 60. */
export const TIER_FRAME_MS: Record<VoyageTier, number> = { low: 16.7, medium: 16.7, high: 16.7, cinematic: 33.3 };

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
 * measured (ms, the film's own frames). A 60 fps tier whose median frame ran
 * slower than 50 fps, or whose slowest tenth ran under 30, steps down one
 * tier; CINEMATIC (filmed for 30) steps down when its median ran under 30 fps
 * or its slowest tenth under 20. One that held its rate is left where it is
 * (never raised automatically: the player's setting is the ceiling).
 */
export function noteFrameTimes(tier: VoyageTier, frames: readonly number[]): VoyageTier {
  if (frames.length < 60) return tier;
  const sorted = [...frames].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)], p90 = sorted[Math.floor(sorted.length * 0.9)];
  const i = VOYAGE_TIER_ORDER.indexOf(tier);
  const [slowMedian, slowTenth] = TIER_FRAME_MS[tier] > 20 ? [33.4, 50] : [20, 33];
  if ((median > slowMedian || p90 > slowTenth) && i > 0) return VOYAGE_TIER_ORDER[i - 1];
  return tier;
}
