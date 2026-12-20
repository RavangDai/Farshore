// The FARSHORE cinematic asset pack, as the menus use it: one painted
// environment per screen (docs/Farshore-Cinematic-Assets, copied to
// public/art/cinematic by scripts/build-cinematic-assets.mjs), where to crop
// it, and the light atmospheric effects drawn over it. Every position here is
// a percentage of the un-cropped 1672 x 941 painting, so effects stay pinned
// to the torch, the lotus or the sea they belong to at any crop.

import type { TrialId } from "../arcade/arcade.ts";
import type { WorldSpec } from "./scenes.ts";

export const ART_WIDTH = 1672;
export const ART_HEIGHT = 941;
const ROOT = "/art/cinematic";

export type EnvId = "home" | "lotus-briefing" | TrialId;

/** A particle stream. Area is [x0, y0, x1, y1] in % of the painting; drift is % per second; size is in painting pixels. */
export type FxEmitter = { kind: "petals" | "embers" | "motes" | "wind" | "rain" | "spray" | "bubbles" | "mist"; count: number; color: string; size: number; area: [number, number, number, number]; drift?: [number, number] };
/** A light that breathes or flickers (torches, braziers, the lotus): centre and radius in % of the painting width. */
export type FxGlow = { x: number; y: number; r: number; color: string; flicker: number };
export type FxSpec = {
  emitters: FxEmitter[];
  glows: FxGlow[];
  /** Twinkling glints on water. */
  shimmer?: { area: [number, number, number, number]; count: number; color: string };
  /** A distant lightning flash now and then, centred here, in the storm's own colour (a cold lavender by default). */
  lightning?: { x: number; y: number; color?: string };
};

export type Environment = {
  /** File stem in public/art/cinematic/environments. */
  file: string;
  /** Where the wide crop anchors (object-position, 0..1): the focal subject stays in frame. */
  focus: [number, number];
  /** Horizontal crop for portrait cards and thumbnails, in %. */
  card: number;
  fx: FxSpec;
};

const e = (kind: FxEmitter["kind"], count: number, color: string, size: number, area: FxEmitter["area"], drift?: FxEmitter["drift"]): FxEmitter => ({ kind, count, color, size, area, drift });
const g = (x: number, y: number, r: number, color: string, flicker = 0.4): FxGlow => ({ x, y, r, color, flicker });

// Measured on the M3 plates (2026-12-18): every glow sits on a lantern, lure or
// light source the painting shows, and every area covers the water, lava or sky
// its particles belong to.
export const ENVIRONMENTS: Record<EnvId, Environment> = {
  home: {
    file: "00-home", focus: [0.76, 0.32], card: 76,
    fx: {
      // Its fog, storm light, lanterns and swell are detail layers (detail-layers.ts).
      emitters: [e("motes", 26, "#ffd48a", 2.2, [44, 18, 100, 72], [0.25, -0.15]), e("spray", 28, "#e4ecff", 1.6, [43, 64, 96, 74])],
      glows: [g(43.6, 48.8, 1.6, "#ffb347", 0.45), g(54.1, 52.1, 1.1, "#ffb347", 0.45), g(70.6, 54.7, 1.1, "#ffb347", 0.45), g(82.1, 52.4, 1.1, "#ffb347", 0.45), g(95.6, 11.7, 3.6, "#ffcf87", 0.15)],
      shimmer: { area: [34, 66, 100, 95], count: 40, color: "#fff1cf" },
    },
  },
  lotus: {
    file: "01-lotus-eaters", focus: [0.7, 0.5], card: 70,
    fx: {
      emitters: [e("petals", 34, "#f39cc0", 9, [0, -4, 100, 100], [1.1, 2.4]), e("motes", 24, "#ffd88c", 2, [38, 5, 100, 72], [0.1, -0.3])],
      glows: [g(66.5, 66, 3.2, "#ffc46b", 0.35), g(59.8, 43.5, 1.2, "#ffc46b", 0.5), g(43.6, 45.5, 1, "#ffc46b", 0.5), g(72, 23, 2.6, "#c98bff", 0.3), g(84, 12, 7, "#ffb0d6", 0.15)],
      shimmer: { area: [28, 72, 62, 94], count: 30, color: "#ffd7a8" },
    },
  },
  "lotus-briefing": {
    file: "01-lotus-briefing", focus: [0.75, 0.55], card: 84,
    fx: {
      emitters: [e("petals", 28, "#f59ac4", 9, [0, -4, 100, 100], [1.4, 2.2]), e("motes", 34, "#ffe2a0", 1.8, [52, 0, 100, 62], [-0.4, 0.2])],
      glows: [g(83.5, 64, 3.6, "#ffc46b", 0.3), g(72.5, 44, 1.2, "#ffc46b", 0.5), g(48, 44.5, 1.1, "#ffc46b", 0.5), g(97.5, 55, 1.4, "#ffc46b", 0.45), g(84, 22, 8, "#ffd27a", 0.1)],
      shimmer: { area: [38, 82, 100, 100], count: 36, color: "#fff0c0" },
    },
  },
  cyclops: {
    file: "02-cyclops-cave", focus: [0.6, 0.3], card: 60,
    fx: {
      emitters: [e("embers", 40, "#ff8a3d", 2.2, [38, 70, 100, 100], [0.2, -5]), e("motes", 16, "#d8f0ff", 1.4, [20, 26, 34, 58], [0.1, 0.2]), e("motes", 24, "#ffb27a", 1.6, [40, 30, 100, 82], [0.15, -0.2]), e("mist", 6, "#d9b8a0", 140, [55, 62, 100, 82], [0.5, 0])],
      glows: [g(93.8, 10, 3.6, "#ffb347", 0.3), g(43, 19, 1.3, "#ffb347", 0.45), g(39.3, 37.5, 1, "#ffb347", 0.45), g(86, 14, 1.4, "#ffb347", 0.35), g(72, 92, 9, "#ff6a2a", 0.25), g(70, 12, 6, "#46e0b4", 0.12)],
    },
  },
  aeolus: {
    file: "03-aeolus", focus: [0.72, 0.2], card: 80,
    fx: {
      emitters: [e("wind", 18, "#d9ecff", 2.4, [-10, 4, 100, 60], [30, 0.6]), e("spray", 44, "#e6f2ff", 1.8, [38, 66, 100, 100]), e("motes", 14, "#fff0c8", 1.6, [50, 5, 90, 40], [1.5, 0])],
      glows: [g(27.5, 26.5, 2.2, "#ffc46b", 0.4), g(10.5, 49, 1.1, "#ffc46b", 0.45), g(45.4, 51, 0.9, "#ffc46b", 0.5), g(73.8, 56.5, 0.9, "#ffc46b", 0.5), g(89.8, 53.8, 1.6, "#ffc46b", 0.45), g(75, 18, 10, "#9fd8ff", 0.1)],
    },
  },
  circe: {
    file: "04-circes-palace", focus: [0.64, 0.4], card: 74,
    fx: {
      emitters: [e("bubbles", 22, "#d6a8ff", 2.6, [86, 44, 94, 60], [0, -2.4]), e("motes", 26, "#c79bff", 2, [38, 20, 100, 80], [0.3, -0.4]), e("petals", 16, "#c26ad8", 8, [0, -4, 100, 100], [0.8, 2])],
      glows: [g(10.5, 25, 2.4, "#ffa040", 0.5), g(47.3, 33.5, 1.6, "#ffa040", 0.5), g(22.2, 43, 1, "#ffa040", 0.5), g(79, 23, 2.4, "#c070ff", 0.3), g(89.5, 54, 4, "#c070ff", 0.25), g(92, 76, 4, "#b060ff", 0.2)],
    },
  },
  sirens: {
    file: "05-sirens-passage", focus: [0.72, 0.38], card: 88,
    fx: {
      emitters: [e("motes", 40, "#b8cdf5", 2, [30, 10, 100, 80], [0.4, -0.2]), e("mist", 7, "#a9b8e6", 150, [0, 34, 56, 70], [0.6, 0]), e("spray", 12, "#dfe8ff", 1.4, [42, 68, 56, 76])],
      glows: [g(76.5, 30, 3, "#bfe6ff", 0.2), g(69.5, 6, 5, "#dfe8ff", 0.06), g(87, 11.5, 1.8, "#ffc46b", 0.4), g(62, 34, 1, "#ffc46b", 0.45), g(48, 28, 1, "#ffc46b", 0.45), g(77, 88, 8, "#6fc8ff", 0.15)],
      shimmer: { area: [40, 72, 70, 92], count: 40, color: "#e9efff" },
    },
  },
  scylla: {
    file: "06-scylla-charybdis", focus: [0.55, 0.45], card: 50,
    fx: {
      emitters: [e("rain", 130, "#bcd7e6", 1, [-10, -5, 100, 100], [-6, 95]), e("spray", 56, "#e3f5ff", 2, [45, 58, 100, 100]), e("mist", 6, "#9fb8c4", 160, [30, 40, 100, 70], [0.8, 0])],
      glows: [g(34.5, 21.5, 1.4, "#b98aff", 0.45), g(60.5, 17.5, 1.6, "#b98aff", 0.45), g(49.2, 34.5, 1.4, "#b98aff", 0.45), g(31.7, 40.5, 1.4, "#b98aff", 0.45), g(41, 56.5, 1.4, "#b98aff", 0.45), g(67.8, 51.5, 1.6, "#b98aff", 0.45), g(96.5, 9.5, 1.8, "#ffb347", 0.4), g(80, 46, 1.6, "#ffb347", 0.4), g(48, 84, 9, "#5fe8e0", 0.15)],
      lightning: { x: 53, y: 12 },
    },
  },
  calypso: {
    file: "07-calypsos-raft", focus: [0.66, 0.42], card: 70,
    fx: {
      emitters: [e("mist", 6, "#9fd8c8", 150, [10, 46, 70, 70], [0.5, 0]), e("motes", 22, "#bfffe6", 1.8, [50, 5, 100, 50], [-0.5, 0.1])],
      glows: [g(59, 15, 3.4, "#8fffe0", 0.2), g(46.5, 34, 1.8, "#8fffe0", 0.25), g(74.5, 36, 1.8, "#ffc070", 0.45), g(70.3, 44, 1.1, "#ffc070", 0.45), g(14.3, 52.8, 0.8, "#ffc070", 0.35)],
      shimmer: { area: [40, 60, 100, 95], count: 36, color: "#ffd29a" },
      lightning: { x: 86, y: 12, color: "#c8ffe8" },
    },
  },
  bow: {
    file: "08-ithaca", focus: [0.68, 0.45], card: 85,
    fx: {
      emitters: [e("motes", 70, "#ffd99a", 1.6, [55, 0, 95, 60], [0.25, 0.15]), e("spray", 26, "#e8f2ff", 1.6, [36, 46, 58, 60])],
      glows: [g(32.8, 11, 2.6, "#ffa848", 0.45), g(53, 18.5, 1.8, "#ffa848", 0.45), g(61.8, 29, 1.4, "#ffa848", 0.45), g(67.5, 30.5, 1.3, "#ffa848", 0.45), g(96.5, 30.5, 1.8, "#ffa848", 0.45)],
      shimmer: { area: [55, 60, 100, 95], count: 30, color: "#ffd99a" },
    },
  },
};

/** The voyage chart's own atmosphere: petals off the garden isle, glints on the sea, island lights. Its fog, storm light and route are detail layers (detail-layers.ts). */
export const MAP_FX: FxSpec = {
  emitters: [e("petals", 16, "#f39cc0", 6, [0, 14, 24, 46], [0.8, 0.9])],
  glows: [g(19.5, 60, 3.4, "#ffcf87", 0.2), g(12.4, 33, 4, "#ff9ad0", 0.18), g(27.4, 24.5, 2, "#ffa040", 0.45), g(65, 22.5, 4, "#ffd27a", 0.14), g(41.5, 68.5, 2.2, "#ffb050", 0.35), g(86, 40, 4, "#7fd8ff", 0.15), g(79.7, 71, 5, "#5fe0e0", 0.12)],
  shimmer: { area: [14, 26, 96, 96], count: 54, color: "#ffe2b0" },
};

export const envSrc = (id: EnvId) => `${ROOT}/environments/${ENVIRONMENTS[id].file}.webp`;
export const envCard = (id: EnvId) => `${ROOT}/environments/${ENVIRONMENTS[id].file}-card.webp`;

/** Which painting a menu world shows. The voyage chart draws its own stage. */
export function envFor(world: WorldSpec): EnvId | null {
  if (world.kind === "map") return null;
  if (world.kind === "aegean") return "home";
  if (world.id === "lotus" && world.framing === "close") return "lotus-briefing";
  return world.id;
}
