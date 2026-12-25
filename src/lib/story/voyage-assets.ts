// Every file the voyage loads (M4.5), and a preload that warms the browser's
// cache while the player is still in a trial, so the crossing starts at once.
// Plain data: the arcade shell can import it without pulling in the engine.

import { STORY_ORDER } from "../../systems/ship/voyage-marks.ts";
import type { TrialId } from "../arcade/arcade.ts";
import type { VoyageTier } from "./voyage-quality.ts";

export const VOYAGE_ROOT = "/assets/voyage";
const SHIP_SETS = ["hull", "deck", "timber", "canvas", "iron"] as const;

/** The ground texture sets each island is built from (rock, cover). */
export const ISLAND_GROUND: Record<TrialId, readonly string[]> = {
  lotus: ["limestone", "grass", "masonry"],
  cyclops: ["basalt", "grass", "masonry"],
  aeolus: ["limestone", "grass", "masonry"],
  circe: ["cliff", "grass", "masonry"],
  sirens: ["basalt", "limestone", "masonry"],
  scylla: ["cliff", "masonry"],
  calypso: ["limestone", "sand", "masonry"],
  bow: ["limestone", "grass", "masonry"],
};

export const VOYAGE_CHARACTERS = ["/assets/characters/kael-crossing.glb", "/assets/characters/sailor-lod1.glb", "/assets/animations/farshore-motion.glb", "/assets/characters/sailor.glb"] as const;
export const GALE_LAND = `${VOYAGE_ROOT}/gale-headland.glb`;
export const GALE_DECK = `${VOYAGE_ROOT}/gale-deck.glb`;
export const GALE_SHORE = `${VOYAGE_ROOT}/gale-shoreline.bin`;
export const GALE_SHORE_SIZE = 160;
/** The crossings' cast (scripts/cast): Kael, the crew, and the costume textures the whole cast shares. */
export const CAST_ROOT = "/assets/characters/cast";
export const CAST_TEXTURES = ["cloth_albedo", "cloth_normal", "leather_albedo", "leather_normal", "trim_albedo", "hair_strands"].map(name => `${CAST_ROOT}/textures/${name}.webp`);
export const GALE_KAEL = `${CAST_ROOT}/kael.glb`;
/** Kael for a trial that shows him from well off the ship. */
export const KAEL_FAR = `${CAST_ROOT}/kael-far.glb`;
const castMember = (name: string) => `${CAST_ROOT}/${name}.glb`;
/** Four rowers, each on every other bench of a side (port: oarsman, oarswoman; starboard: veteran, youth). */
export const GALE_ROWERS = ["oarsman", "oarswoman", "veteran", "youth"].map(castMember);
/** The stations on deck: helmsman, rope handler, navigator, lookout, cook (engine/voyage/crew.ts). */
export const GALE_HANDS = ["helmsman", "rigger", "navigator", "lookout", "cook"].map(castMember);
export const GALE_CREW = [...GALE_ROWERS, ...GALE_HANDS];
/** The rowers as the low and medium tiers draw them (small, down the deck): under half the triangles. */
export const GALE_ROWERS_FAR = GALE_ROWERS.map(url => url.replace(/\.glb$/, "-far.glb"));
export const galeRowers = (tier: VoyageTier) => (tier === "low" || tier === "medium" ? GALE_ROWERS_FAR : GALE_ROWERS);
/** The deck hands a tier draws: the low tier seats the four its shots show, far-detail (no cook). */
export const GALE_HANDS_LOW = GALE_HANDS.slice(0, 4).map(url => url.replace(/\.glb$/, "-far.glb"));
export const galeHands = (tier: VoyageTier) => (tier === "low" ? GALE_HANDS_LOW : GALE_HANDS);

/** The files a crossing to `to` from `from` needs on a tier. */
export function voyageAssetUrls(from: TrialId | null, to: TrialId, tier: VoyageTier = "medium"): string[] {
  const ship = SHIP_SETS.flatMap(s => ["albedo", "normal", "arm"].map(k => `${VOYAGE_ROOT}/textures/${s}_${k}.webp`));
  const sets = new Set([...(from ? ISLAND_GROUND[from] : []), ...ISLAND_GROUND[to]]);
  const ground = [...sets].flatMap(s => [
    `${VOYAGE_ROOT}/textures/${s}_albedo.webp`,
    `${VOYAGE_ROOT}/textures/${s}_normal.webp`,
    `${VOYAGE_ROOT}/textures/${s}_height.bin`,
  ]);
  const gale = [GALE_KAEL, ...CAST_TEXTURES, VOYAGE_CHARACTERS[2], GALE_LAND, GALE_DECK, GALE_SHORE, ...galeRowers(tier), ...galeHands(tier)];
  const characterFiles = to === "aeolus" ? gale : VOYAGE_CHARACTERS;
  // The Gale Reaches astern keeps the headland she sailed to.
  const astern = from === "aeolus" && to !== "aeolus" ? [GALE_LAND, GALE_SHORE] : [];
  return [...ship, ...ground, `${VOYAGE_ROOT}/voyage-props.glb`, `${VOYAGE_ROOT}/voyage-rocks.glb`, `${VOYAGE_ROOT}/voyage-rocks-balanced.glb`, ...characterFiles, ...astern];
}

const warmed = new Set<string>();

/**
 * Fetch the next crossing's files into the HTTP cache at low priority. Safe to
 * call often; each file is requested once per page. `from` is the trial being
 * played (its island will fall astern), `to` the next in the story.
 */
export function preloadVoyageAssets(from: TrialId, tier: VoyageTier = "medium") {
  if (typeof window === "undefined" || typeof fetch === "undefined") return;
  const next = STORY_ORDER[STORY_ORDER.indexOf(from) + 1];
  if (!next) return;
  const run = () => {
    for (const url of voyageAssetUrls(from, next, tier)) {
      if (warmed.has(url)) continue;
      warmed.add(url);
      fetch(url, { cache: "force-cache", priority: "low" } as RequestInit).catch(() => warmed.delete(url));
    }
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(run, { timeout: 4000 });
  else window.setTimeout(run, 1500);
}
