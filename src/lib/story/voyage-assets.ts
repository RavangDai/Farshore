// Every file the voyage loads (M4.5), and a preload that warms the browser's
// cache while the player is still in a trial, so the crossing starts at once.
// Plain data: the arcade shell can import it without pulling in the engine.

import { STORY_ORDER } from "../../systems/ship/voyage-marks.ts";
import type { TrialId } from "../arcade/arcade.ts";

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
export const GALE_KAEL = "/assets/characters/kael-gale.glb";
export const GALE_CREW = ["oarsman", "riveter", "lookout", "deckhand", "helmswoman", "rigger"].map(role => `/assets/characters/gale-${role}.glb`);

/** The files a crossing to `to` from `from` needs. */
export function voyageAssetUrls(from: TrialId | null, to: TrialId): string[] {
  const ship = SHIP_SETS.flatMap(s => ["albedo", "normal", "arm"].map(k => `${VOYAGE_ROOT}/textures/${s}_${k}.webp`));
  const sets = new Set([...(from ? ISLAND_GROUND[from] : []), ...ISLAND_GROUND[to]]);
  const ground = [...sets].flatMap(s => [
    `${VOYAGE_ROOT}/textures/${s}_albedo.webp`,
    `${VOYAGE_ROOT}/textures/${s}_normal.webp`,
    `${VOYAGE_ROOT}/textures/${s}_height.bin`,
  ]);
  const characterFiles = to === "aeolus" ? [GALE_KAEL, ...VOYAGE_CHARACTERS.slice(1, 3), GALE_LAND, GALE_DECK, GALE_SHORE, ...GALE_CREW] : VOYAGE_CHARACTERS;
  return [...ship, ...ground, `${VOYAGE_ROOT}/voyage-props.glb`, `${VOYAGE_ROOT}/voyage-rocks.glb`, `${VOYAGE_ROOT}/voyage-rocks-balanced.glb`, ...characterFiles];
}

const warmed = new Set<string>();

/**
 * Fetch the next crossing's files into the HTTP cache at low priority. Safe to
 * call often; each file is requested once per page. `from` is the trial being
 * played (its island will fall astern), `to` the next in the story.
 */
export function preloadVoyageAssets(from: TrialId) {
  if (typeof window === "undefined" || typeof fetch === "undefined") return;
  const next = STORY_ORDER[STORY_ORDER.indexOf(from) + 1];
  if (!next) return;
  const run = () => {
    for (const url of voyageAssetUrls(from, next)) {
      if (warmed.has(url)) continue;
      warmed.add(url);
      fetch(url, { cache: "force-cache", priority: "low" } as RequestInit).catch(() => warmed.delete(url));
    }
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(run, { timeout: 4000 });
  else window.setTimeout(run, 1500);
}
