// The FARSHORE gameplay asset manifest.
//
// Every sprite, plate and cinematic the trials draw is listed here once, with
// its pixel size, so renderers can lay a sprite out before its pixels arrive
// and the preloader knows what each trial needs. The files are produced by
// `scripts/build-sprite-atlas.mjs` (atlas A, from the M3 sprite paintings in
// art-src/m3/sprites) and `scripts/build-gameplay-assets.py` (atlas B and the
// paintings); sizes below are their output, and `tests/asset-manifest.test.mjs`
// checks they match `public/assets/farshore/sprites.json`.

import type { TrialId } from "../arcade/arcade";

export const ASSET_ROOT = "/assets/farshore";

export type SpriteFolder = "characters" | "enemies" | "objects" | "effects";

export const SPRITES = {
  "odysseus-stand": { folder: "characters", w: 338, h: 596 },
  "odysseus-run": { folder: "characters", w: 490, h: 520 },
  "odysseus-leap": { folder: "characters", w: 563, h: 456 },
  sailor: { folder: "characters", w: 213, h: 315 },
  siren: { folder: "characters", w: 315, h: 342 },
  cyclops: { folder: "enemies", w: 560, h: 596 },
  "scylla-head": { folder: "enemies", w: 349, h: 340 },
  lotus: { folder: "objects", w: 596, h: 596 },
  "maze-wall": { folder: "objects", w: 290, h: 352 },
  ship: { folder: "objects", w: 596, h: 408 },
  boulder: { folder: "objects", w: 596, h: 583 },
  brazier: { folder: "objects", w: 194, h: 596 },
  "wind-compass": { folder: "objects", w: 478, h: 596 },
  "wind-bag": { folder: "objects", w: 330, h: 288 },
  cauldron: { folder: "objects", w: 308, h: 337 },
  potion: { folder: "objects", w: 194, h: 345 },
  lyre: { folder: "objects", w: 285, h: 340 },
  shield: { folder: "objects", w: 206, h: 340 },
  driftwood: { folder: "objects", w: 342, h: 326 },
  raft: { folder: "objects", w: 357, h: 338 },
  bow: { folder: "objects", w: 126, h: 363 },
  "axe-target": { folder: "objects", w: 258, h: 360 },
  whirlpool: { folder: "effects", w: 348, h: 338 },
  lightning: { folder: "effects", w: 190, h: 347 },
  // The Lotus-Eaters' illustrated cast and props, cut from the supplied target reference.
  "lotus-warden": { folder: "enemies", w: 133, h: 123 },
  "odysseus-lotus": { folder: "characters", w: 116, h: 128 },
  "sailor-bound-a": { folder: "characters", w: 78, h: 100 },
  "sailor-bound-b": { folder: "characters", w: 87, h: 106 },
  "olive-tree": { folder: "objects", w: 207, h: 208 },
  "rowboat": { folder: "objects", w: 147, h: 164 },
  "laurel": { folder: "objects", w: 54, h: 50 },
  "lotus-bloom": { folder: "objects", w: 77, h: 57 },
  "torch-stand": { folder: "objects", w: 38, h: 64 },
  // Scylla & Charybdis: independent layers cut from the encounter's target reference
  // (scripts/scylla_cutouts.py). Each is placed at its reference box and animated on its own.
  "ship-hull": { folder: "objects", w: 661, h: 580 },
  "ship-sail": { folder: "objects", w: 233, h: 267 },
  "ship-pennant": { folder: "objects", w: 138, h: 58 },
  "scylla-0": { folder: "enemies", w: 90, h: 123 },
  "scylla-1": { folder: "enemies", w: 89, h: 135 },
  "scylla-2": { folder: "enemies", w: 108, h: 117 },
  "scylla-3": { folder: "enemies", w: 146, h: 161 },
  "scylla-4": { folder: "enemies", w: 101, h: 106 },
  "scylla-5": { folder: "enemies", w: 81, h: 121 },
  "strait-rocks": { folder: "objects", w: 576, h: 425 },
} as const satisfies Record<string, { folder: SpriteFolder; w: number; h: number }>;

export type SpriteId = keyof typeof SPRITES;

type Point = { readonly x: number; readonly y: number };

/**
 * Points on the painted sprites that the renderers hang light and props on,
 * as fractions of the built sprite (x from its left edge, y from its top).
 * Measured on the M3 atlas A build of 2026-12-18
 * (`scripts/build-sprite-atlas.mjs`); re-measure them when the art changes.
 */
export const SPRITE_POINTS = {
  cyclops: {
    /** Gorrath's raised palm, where the boulder he throws is drawn. */
    hand: { x: 0.23, y: 0.12 },
    /** The glow-worm colonies along his shoulders: his only light, for he has no eyes. */
    glow: [{ x: 0.52, y: 0.23 }, { x: 0.6, y: 0.29 }, { x: 0.68, y: 0.33 }, { x: 0.78, y: 0.4 }, { x: 0.82, y: 0.46 }, { x: 0.27, y: 0.3 }] as readonly Point[],
    /** The raised hand, its shackle and chain: cut out for the shot of him reaching in. */
    reach: { x: 0, y: 0, w: 0.4, h: 0.42 },
  },
  /** The flame inside the lantern brazier's glass. */
  brazier: { flame: { x: 0.5, y: 0.32 } },
  /** The Farshore's prow lantern. She faces right, as painted. */
  ship: { lantern: { x: 0.97, y: 0.66 } },
  /** The dreambloom's glowing throat. */
  lotus: { throat: { x: 0.7, y: 0.5 } },
  /** The pivot of the Wayglass needle, which the compass turns about. */
  "wind-compass": { pivot: { x: 0.5, y: 0.52 } },
} as const satisfies Partial<Record<SpriteId, Record<string, Point | readonly Point[] | { x: number; y: number; w: number; h: number }>>>;

/** Kael's three poses share one scale in the atlas: a pose's height relative to his standing height. */
export const kaelPoseScale = (id: "odysseus-stand" | "odysseus-run" | "odysseus-leap") => SPRITES[id].h / SPRITES["odysseus-stand"].h;

export const spriteUrl = (id: SpriteId) => `${ASSET_ROOT}/${SPRITES[id].folder}/${id}.webp`;

/** The painted environment behind each trial, with a tiny soft copy that paints at once. */
export const environmentUrl = (trial: TrialId) => `${ASSET_ROOT}/environments/${trial}.webp`;
export const environmentPreviewUrl = (trial: TrialId) => `${ASSET_ROOT}/environments/${trial}-lq.webp`;

/**
 * The cinematic plate for each trial's loading film: the supplied gameplay
 * artwork. Used only inside the loading film (which masks its painted HUD),
 * never as a stand-in for the playable scene.
 */
export const cinematicUrl = (trial: TrialId) => `${ASSET_ROOT}/cinematics/${trial}.webp`;

/**
 * The Island of Aeolus art, cut from its own supplied sheets by
 * `scripts/build-aeolus-assets.py`: the seamless sea, four coast pieces whose
 * traced outlines the engine collides against (encounters/aeolus-shores.ts),
 * the ship, the gate buoy and Aeolus himself.
 */
export const AEOLUS_ROOT = "/assets/aeolus";
export const AEOLUS_ART = {
  ocean: "ocean.webp",
  "coastline-01": "coastline-01.png",
  "coastline-02": "coastline-02.png",
  island: "island.png",
  harbor: "harbor.png",
  ship: "ship.png",
  buoy: "buoy.png",
  aeolus: "aeolus.png",
} as const;
export type AeolusArt = keyof typeof AEOLUS_ART;
export const aeolusUrl = (id: AeolusArt) => `${AEOLUS_ROOT}/${AEOLUS_ART[id]}`;

/** The painted plates are all 1672 x 941, as is the Scylla reference the strait's layers are placed on. */
export const PLATE = { w: 1672, h: 941 } as const;

/**
 * What each trial draws. The preloader fetches a trial's bundle while the
 * player reads the map and briefing, so the round opens on decoded pixels.
 */
export const TRIAL_ASSETS: Record<TrialId, { sprites: SpriteId[]; environment: boolean; /** Art outside the shared sprite set. */ extra?: readonly string[] }> = {
  lotus: { sprites: ["odysseus-lotus", "lotus-warden", "sailor-bound-a", "sailor-bound-b", "olive-tree", "rowboat", "laurel", "lotus-bloom", "torch-stand"], environment: true },
  cyclops: { sprites: ["cyclops", "boulder", "brazier", "odysseus-run", "odysseus-leap"], environment: true },
  // The compass is the opening film's; everything in play is the trial's own art.
  aeolus: { sprites: ["wind-compass"], environment: true, extra: (Object.keys(AEOLUS_ART) as AeolusArt[]).map(aeolusUrl) },
  circe: { sprites: ["cauldron", "potion", "lotus"], environment: true },
  sirens: { sprites: ["lyre", "siren", "ship"], environment: true },
  scylla: { sprites: ["ship-hull", "ship-sail", "ship-pennant", "scylla-0", "scylla-1", "scylla-2", "scylla-3", "scylla-4", "scylla-5", "strait-rocks", "whirlpool"], environment: true },
  calypso: { sprites: ["raft", "driftwood", "odysseus-leap", "odysseus-stand", "lightning"], environment: true },
  bow: { sprites: ["bow", "axe-target"], environment: true },
};

/** Every URL a trial needs, plate first (it is the largest and the first thing seen). */
export function trialUrls(trial: TrialId): string[] {
  const bundle = TRIAL_ASSETS[trial];
  return [...(bundle.environment ? [environmentUrl(trial)] : []), ...bundle.sprites.map(spriteUrl), ...(bundle.extra ?? [])];
}
