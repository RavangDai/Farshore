// The detail drawn over the title painting (00-home) and the voyage chart,
// on top of the light atmosphere in ./art.ts: the Veil's storm light, fog
// banks, lantern light, the living sea, the chart's rhumb lines, contours and
// soundings, the flowing route and the whirlpool. The paintings themselves are
// never changed. Every position is a percentage of the un-cropped 1672 x 941
// painting (sizes in % of its width unless named otherwise), measured on the
// plates on 2026-12-19, so each effect stays on the feature it belongs to at
// any crop. Pure data and geometry: the canvas and WebGL drawing live in
// src/components/cinema, and tests/menu-details.test.mjs checks this file.

import { CHECKPOINTS, ROUTE, ROUTE_PATH, MAP_ART } from "./map-layout.ts";
import type { TrialId } from "../arcade/arcade.ts";

export type Pt = readonly [number, number];
export type Poly = readonly Pt[];
export type Area = readonly [number, number, number, number];

/** A fog bank: tiling noise wisps that drift sideways inside `area`, faded along x by `fade` ([position 0..1, opacity] stops) and feathered top and bottom. */
export type FogSpec = { area: Area; color: string; alpha: number; speed: number; scale: number; depth: number; fade: readonly Pt[]; seed: number };

/** Lantern light breathing on a painted lantern: centre and halo radius. */
export type Lantern = readonly [number, number, number];

const W = MAP_ART.width, H = MAP_ART.height;

// ------------------------------------------------------------------ title --

export const TITLE_DETAIL = {
  /** The horizon line on the painting, in % of its height. */
  horizon: 40,
  veil: {
    /** The storm wall's top edge, left to right: lightning and storm light stay under it. */
    top: [[28, 33], [32, 28], [36, 24], [40, 21], [44, 19], [50, 17], [56, 15], [60, 13.5], [62, 13]] as Poly,
    /** Where bolts may fall: the wall's open stretch, left of the sail. */
    x: [29.5, 59.5] as Pt,
    base: 39.8,
    /** Seconds between flashes, at random within. */
    every: [6, 12] as Pt,
    colors: ["#c9b6ff", "#9af3e6"],
    pools: [
      { x: 35.5, span: 4.5, r: 7, color: "#9a84ff" },
      { x: 46.5, span: 5.5, r: 8.5, color: "#55e0cf" },
      { x: 55.5, span: 3.5, r: 6.5, color: "#b39cff" },
    ],
  },
  fogs: [
    // Along the horizon: thick over the empty sea, gone before the sail.
    { area: [-5, 33, 105, 47], color: "#8ea4cc", alpha: 0.13, speed: 0.45, scale: 1, depth: -0.2, fade: [[0, 0.85], [0.3, 1], [0.5, 0.45], [0.6, 0]], seed: 3 },
    // Low over the sea, thinner across the ship.
    { area: [-5, 49, 105, 84], color: "#9cb1d6", alpha: 0.08, speed: 0.8, scale: 1, depth: 0.15, fade: [[0, 1], [0.36, 1], [0.46, 0.35], [0.92, 0.35], [1, 0.6]], seed: 7 },
    // The near corner: big, quick and closest to the camera.
    { area: [-8, 76, 46, 106], color: "#aebfdc", alpha: 0.09, speed: 1.7, scale: 1.5, depth: 1, fade: [[0, 1], [0.65, 0.85], [1, 0]], seed: 11 },
  ] as FogSpec[],
  /** Every lit lantern on the ship: bow, deck and stern rail. */
  lanterns: [[43.6, 48.8, 3.2], [54, 51.8, 2.3], [70.5, 54.4, 2.3], [82.1, 52.3, 2], [80.1, 46.5, 1.4], [87.4, 48.6, 1.6], [85.8, 39.6, 1.7], [92.5, 39.6, 1.7]] as Lantern[],
  /** Lantern light broken on the water: the bow's long gold column and the stern lights' shorter ones. */
  reflections: [
    { area: [41.5, 74, 48.5, 92] as Area, count: 18, color: "#ffc46b" },
    { area: [60, 72, 66.5, 78] as Area, count: 7, color: "#ffbe63" },
    { area: [80, 68.5, 88, 74] as Area, count: 7, color: "#ffbe63" },
  ],
  /** The lighthouse lamp; its beam sweeps once a `period` and reaches `reach`% of the width. */
  lighthouse: { lamp: [95.7, 14.3] as Pt, period: 12, reach: 48, color: "#ffdcaa" },
  /** The sail and yard, which hide the beam behind them. */
  sail: [[63.6, 19.2], [63.2, 18], [73.2, 6.6], [73.3, 3], [74.4, 3], [74.6, 8.3], [90.5, 5], [90.7, 6.9], [88, 8.8], [83, 43], [62, 46.3]] as Poly,
  /** The whole ship (hull, oars, mast, sail, lanterns): it rides the swell as one rigid body. */
  ship: [
    [42.2, 46], [42.4, 44], [43.4, 43], [44.6, 43.6], [45.6, 47.5], [47.8, 51], [55, 50], [62, 46.3], [63.6, 19.2], [63.2, 18], [73.2, 6.6], [73.3, 3], [74.4, 3], [74.6, 8.3],
    [90.5, 5], [90.7, 6.9], [88, 8.8], [83, 43], [85.5, 38.5], [86.3, 38.5], [86.8, 42], [92, 38.5], [93.2, 38.8], [93.6, 42.5], [93.4, 55], [97.4, 60.5], [96, 62.5],
    [92, 63], [88.8, 65], [82, 68.8], [76, 71], [70, 72.8], [65, 72.8], [60, 70.8], [54, 71.2], [47, 71], [45, 66], [43.6, 57], [42, 51],
  ] as Poly,
  /** Where the ship rolls about: mid-hull on the waterline. */
  pivot: [70, 66] as Pt,
  /** Rock that never moves with the sea: the lighthouse cliff and the near rocks. */
  rock: [
    [[82.8, 46], [84.2, 37.5], [87.5, 32], [92.8, 29.5], [93.2, 8], [98.6, 6.8], [101, 8], [101, 52], [97.5, 50], [94.5, 46.5], [90, 44]],
    [[78.5, 101], [81.5, 96.5], [85.5, 93.5], [88.6, 90.5], [91, 87.5], [93.5, 84], [96, 81], [101, 79.5], [101, 101]],
  ] as Poly[],
  /** The bow, where it meets the water: spray bursts here as the ship dips. */
  bow: [46.8, 69.4] as Pt,
  embers: { count: 12, color: "#ffb257" },
  spray: { count: 26, color: "#e2efff", area: [0, 58, 100, 100] as Area },
  bokeh: { count: 5, area: [55, 64, 100, 100] as Area, colors: ["#ffd08a", "#bcdcff"] },
  /** Peak displacement of the swell in the foreground, in painting pixels. */
  swellAmp: 3,
};

/**
 * The ship's motion on the swell at time t (seconds): `bob` in painting pixels
 * (down is positive) and `roll` in radians. The WebGL sea and the bow spray
 * both read it, so the spray bursts as the bow dips.
 */
export function shipMotion(t: number) {
  return { bob: 1.4 * Math.sin(t * 0.9), roll: 0.0035 * Math.sin(t * 0.9 - 0.9) };
}

/** Linear interpolation along a polyline given as [x, y] points sorted by x. */
export function polyAt(line: Poly, x: number): number {
  if (x <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++) {
    const [x1, y1] = line[i];
    if (x <= x1) { const [x0, y0] = line[i - 1]; return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0); }
  }
  return line[line.length - 1][1];
}

/** Whether a point lies inside a polygon (even-odd rule). */
export function inside(poly: Poly, x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// -------------------------------------------------------------------- map --

/** An island on the chart: `mask` covers its painted land (x, y, rx %W, ry %H); `foot` is its waterline, where depth contours start (x, y, rx %W). */
type Island = { id: TrialId; mask: readonly [number, number, number, number]; foot: readonly [number, number, number] };

export const MAP_DETAIL = {
  horizon: 11.6,
  veil: {
    /** Lightning stays left of the sunset. */
    x: [4, 72] as Pt,
    every: [4, 9] as Pt,
    colors: ["#cdb9ff", "#efe2ff"],
    pools: [
      { x: 8, span: 6, r: 8, color: "#a48cff" }, { x: 26, span: 7, r: 9, color: "#b7a0ff" }, { x: 44, span: 6, r: 8, color: "#a48cff" },
      { x: 61, span: 6, r: 8.5, color: "#c3a8ff" }, { x: 82, span: 5, r: 9, color: "#ffb98f" },
    ],
    /** The Veil ringing the sea: a slow violet breath at the edges (x, y, radius %W, height:width). */
    edges: [[-6, 36, 22, 1.5, "#8b78ff"], [106, 60, 20, 1.5, "#7f8cff"], [-3, 3, 15, 0.8, "#a58cff"]] as readonly (readonly [number, number, number, number, string])[],
  },
  /** The sun's road on the water below the sunset. */
  glitter: { area: [80, 12.2, 92, 28] as Area, count: 48, color: "#ffdcaa" },
  /** Light dancing in the shallows: the raft island's lagoon and the glowing reef (x, y, rx %W, ry %H). */
  caustics: [
    { x: 40, y: 84, rx: 14, ry: 5.5, color: "#bff8ee", alpha: 0.12 },
    { x: 86, y: 46.5, rx: 8.5, ry: 4, color: "#aaf0ff", alpha: 0.09 },
  ],
  /** The four lit buoys off the arch. */
  buoys: [[47.53, 40.2], [50.07, 38.18], [51.63, 36.16], [52.76, 34.34]] as Poly,
  /** The painted waterfalls: x, top and foot (% of height), width. */
  falls: [
    { x: 15.1, y: [38.1, 42.3] as Pt, w: 0.5 }, { x: 14, y: [36.4, 40.6] as Pt, w: 0.35 }, { x: 31.6, y: [21.4, 28] as Pt, w: 0.45 },
    { x: 77.8, y: [36.7, 40.5] as Pt, w: 0.45 }, { x: 70.8, y: [58.5, 64.2] as Pt, w: 0.55 }, { x: 75.8, y: [57.5, 62.8] as Pt, w: 0.45 },
  ],
  /**
   * The whirlpool: its eye, outer radius (%W) and how flat the sea plane makes
   * it (height:width). The painted vortex turns in three bands, the inner one
   * fastest; `rockFade` hides the rocks on its left (share of its width).
   */
  whirlpool: {
    x: 80.3, y: 71.5, rx: 11.5, squash: 0.42, rockFade: [0.18, 0.34] as Pt, flecks: 46,
    bands: [
      { mask: "#000 0%, #000 30%, transparent 44%", period: 28 },
      { mask: "transparent 26%, #000 40%, #000 58%, transparent 72%", period: 50 },
      { mask: "transparent 54%, #000 68%, #000 84%, transparent 100%", period: 90 },
    ],
  },
  fogs: [
    { area: [-6, 16, 13, 46], color: "#c3cee3", alpha: 0.2, speed: 0.3, scale: 1, depth: 0, fade: [[0, 1], [0.6, 0.8], [1, 0]], seed: 5 },
    { area: [-5, 82, 28, 105], color: "#c3cee3", alpha: 0.18, speed: 0.35, scale: 1.2, depth: 0, fade: [[0, 1], [0.7, 0.7], [1, 0]], seed: 9 },
    { area: [70, 20, 105, 54], color: "#c8d4e8", alpha: 0.16, speed: -0.3, scale: 1, depth: 0, fade: [[0, 0], [0.3, 0.8], [1, 1]], seed: 13 },
    { area: [78, 80, 105, 105], color: "#c3cee3", alpha: 0.16, speed: -0.25, scale: 1.2, depth: 0, fade: [[0, 0], [0.35, 1], [1, 1]], seed: 17 },
    { area: [26, 43, 64, 59], color: "#c3cee3", alpha: 0.06, speed: 0.45, scale: 1, depth: 0, fade: [[0, 0], [0.25, 1], [0.75, 1], [1, 0]], seed: 21 },
  ] as FogSpec[],
  islands: [
    { id: "lotus", mask: [12, 34, 11, 13], foot: [12.5, 41.5, 10] },
    { id: "cyclops", mask: [26.5, 21.5, 10, 10], foot: [26.5, 27.5, 9.5] },
    { id: "aeolus", mask: [44, 31, 9, 11], foot: [44.5, 35.5, 8.5] },
    { id: "circe", mask: [66.5, 24, 10.5, 10], foot: [66.5, 29.5, 10] },
    { id: "sirens", mask: [87, 37, 15, 15], foot: [87, 43.5, 13] },
    { id: "scylla", mask: [65, 63, 13.5, 14], foot: [65, 69, 12.5] },
    { id: "calypso", mask: [40, 76, 14, 13], foot: [40, 81.5, 13.5] },
    { id: "bow", mask: [16, 63, 15.5, 12.5], foot: [16, 69, 14] },
  ] as Island[],
  /** The compass rose, in open water between the islands: centre and radius (%W). */
  rose: { x: 45.5, y: 51.5, r: 6 },
};

// The chart's sea plane. The painting looks down on the sea at an angle, with
// mild perspective: a circle on the water appears as an ellipse whose
// height:width is (y - VANISH) / FOCAL at screen height y (painting pixels).
// Fitted to the whirlpool (0.42 at y 673) and the islands' footprints.
const VANISH = -950, FOCAL = 4000, CX = W / 2;

/** How flat a circle on the sea looks at painting height y (pixels): height over width. */
export const squashAt = (y: number) => (y - VANISH) / FOCAL;

/** A point on the sea plane, from screen (painting pixels). */
function toGround(x: number, y: number): Pt {
  const z = FOCAL / (y - VANISH);
  return [((x - CX) * z) / FOCAL, z];
}
/** Back to the screen. */
function toScreen(gx: number, gz: number): Pt {
  return [CX + (FOCAL * gx) / gz, VANISH + FOCAL / gz];
}

/** A small seeded random generator (mulberry32), so the chart is drawn the same way every time. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** A ray from (x, y) along (dx, dy) to the edge of the painting. */
function rayToEdge(x: number, y: number, dx: number, dy: number): Pt {
  let s = Infinity;
  if (dx > 1e-9) s = Math.min(s, (W - x) / dx); else if (dx < -1e-9) s = Math.min(s, -x / dx);
  if (dy > 1e-9) s = Math.min(s, (H - y) / dy); else if (dy < -1e-9) s = Math.min(s, -y / dy);
  return [x + dx * s, y + dy * s];
}

/** The rhumb lines from one wind rose: `n` rays on the sea plane, drawn to the painting's edge. */
function rhumbs(x: number, y: number, n: number, offset = 0): string {
  const [gx, gz] = toGround(x, y), eps = 0.01;
  let d = "";
  for (let i = 0; i < n; i++) {
    const a = offset + (i / n) * Math.PI * 2;
    const [px, py] = toScreen(gx + eps * Math.cos(a), gz + eps * Math.sin(a));
    const len = Math.hypot(px - x, py - y), [ex, ey] = rayToEdge(x, y, (px - x) / len, (py - y) / len);
    d += `M${r1(x)} ${r1(y)}L${r1(ex)} ${r1(ey)}`;
  }
  return d;
}

/** A closed, smooth path through points (Catmull-Rom as cubic Béziers). */
function smoothLoop(pts: Pt[]): string {
  const n = pts.length;
  let d = `M${r1(pts[0][0])} ${r1(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${r1(c1x)} ${r1(c1y)} ${r1(c2x)} ${r1(c2y)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return d + "Z";
}

/** A wobbling ring on the sea plane around (x, y) (painting pixels): horizontal radius rx, flattened by the perspective there. */
function wobblyRing(x: number, y: number, rx: number, rnd: () => number, wobble = 1): Pt[] {
  const ry = rx * squashAt(y), p1 = rnd() * 6.28, p2 = rnd() * 6.28, p3 = rnd() * 6.28, pts: Pt[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const k = 1 + wobble * (0.07 * Math.sin(3 * a + p1) + 0.045 * Math.sin(5 * a + p2) + 0.025 * Math.sin(9 * a + p3));
    pts.push([x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k]);
  }
  return pts;
}

export type RouteSamples = { x: Float32Array; y: Float32Array; s: Float32Array; total: number };

/** The route's cubic Béziers, from its SVG path (M, C and S commands, absolute). */
export function routeCurves(d: string): number[][] {
  const tokens = d.match(/[MCS]|-?\d*\.?\d+/g) ?? [];
  const curves: number[][] = [];
  let i = 0, cmd = "", x = 0, y = 0, cx = 0, cy = 0;
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[MCS]/.test(tokens[i])) cmd = tokens[i++];
    if (cmd === "M") { x = num(); y = num(); cx = x; cy = y; cmd = "C"; continue; }
    let x1: number, y1: number;
    if (cmd === "C") { x1 = num(); y1 = num(); } else { x1 = 2 * x - cx; y1 = 2 * y - cy; }
    const x2 = num(), y2 = num(), x3 = num(), y3 = num();
    curves.push([x, y, x1, y1, x2, y2, x3, y3]);
    x = x3; y = y3; cx = x2; cy = y2;
  }
  return curves;
}

/** The route as an even-ish polyline in painting pixels, with the distance sailed at each point. */
export function sampleRoute(d: string = ROUTE_PATH, steps = 48): RouteSamples {
  const xs: number[] = [], ys: number[] = [], ss: number[] = [];
  let s = 0;
  for (const [x0, y0, x1, y1, x2, y2, x3, y3] of routeCurves(d)) {
    for (let j = xs.length ? 1 : 0; j <= steps; j++) {
      const t = j / steps, u = 1 - t;
      const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
      const y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
      if (xs.length) s += Math.hypot(x - xs[xs.length - 1], y - ys[ys.length - 1]);
      xs.push(x); ys.push(y); ss.push(s);
    }
  }
  return { x: Float32Array.from(xs), y: Float32Array.from(ys), s: Float32Array.from(ss), total: s };
}

/** How far along the route each island lies (the nearest point to its marker), in voyage order. */
export function routeStops(r: RouteSamples = sampleRoute()): number[] {
  return ROUTE.map(id => {
    const px = (CHECKPOINTS[id].x / 100) * W, py = (CHECKPOINTS[id].y / 100) * H;
    let best = Infinity, at = 0;
    for (let i = 0; i < r.x.length; i++) {
      const d = (r.x[i] - px) ** 2 + (r.y[i] - py) ** 2;
      if (d < best) { best = d; at = r.s[i]; }
    }
    return at;
  });
}

/** The point at distance s along the route. */
export function routePoint(r: RouteSamples, s: number): Pt {
  const { x, y } = r, ss = r.s;
  if (s <= 0) return [x[0], y[0]];
  if (s >= r.total) return [x[x.length - 1], y[y.length - 1]];
  let lo = 0, hi = ss.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ss[mid] < s) lo = mid; else hi = mid; }
  const f = (s - ss[lo]) / (ss[hi] - ss[lo] || 1);
  return [x[lo] + (x[hi] - x[lo]) * f, y[lo] + (y[hi] - y[lo]) * f];
}

function distToRoute(r: RouteSamples, px: number, py: number) {
  let best = Infinity;
  for (let i = 0; i < r.x.length; i++) best = Math.min(best, (r.x[i] - px) ** 2 + (r.y[i] - py) ** 2);
  return Math.sqrt(best);
}

/** The ellipse test for an island's painted land (pixels), grown by `grow`. */
function onIsland(island: Island, px: number, py: number, grow = 1) {
  const [x, y, rx, ry] = island.mask;
  return ((px - (x / 100) * W) / ((rx / 100) * W * grow)) ** 2 + ((py - (y / 100) * H) / ((ry / 100) * H * grow)) ** 2 < 1;
}

export type Sounding = { x: number; y: number; depth: number; size: number };

export type Chart = {
  /** The rhumb lines from the rose itself, and from the ring of lesser roses around it. */
  rhumbs: string; lesser: string;
  rose: { rings: string[]; ticks: string; light: string; dark: string; north: Pt; squash: number };
  /** Depth contours: the shallow line (solid), then deeper ones (dashed, dotted). */
  contours: [string, string, string];
  soundings: Sounding[];
  /** The painted land and the Veil, which the chart never draws over: ellipses in pixels. */
  holes: { x: number; y: number; rx: number; ry: number }[];
};

/**
 * The faint nautical chart over the voyage map, in painting pixels: a
 * portolan's wind rose with its web of rhumb lines, depth contours around each
 * island and the whirlpool, and soundings scattered over the open water clear
 * of islands, markers, the route and the rose. Deterministic.
 */
export function chartGeometry(): Chart {
  const rnd = seeded(1672);
  const route = sampleRoute();
  const { rose: R, islands, whirlpool: wp } = MAP_DETAIL;
  const hx = (R.x / 100) * W, hy = (R.y / 100) * H, [gx, gz] = toGround(hx, hy);
  const rG = ((R.r / 100) * W * gz) / FOCAL;
  const at = (a: number, r: number) => toScreen(gx + r * Math.cos(a), gz + r * Math.sin(a));
  const pathOf = (pts: Pt[], close = false) => pts.map((p, i) => `${i ? "L" : "M"}${r1(p[0])} ${r1(p[1])}`).join("") + (close ? "Z" : "");

  // Sixteen points of the rose as rays; the lesser roses sit on a ring around it, as on a portolan.
  const main = rhumbs(hx, hy, 32);
  let lesser = "";
  for (let j = 0; j < 8; j++) {
    const [sx, sy] = at(Math.PI / 8 + (j / 8) * Math.PI * 2, rG * 5.4);
    if (sx > -200 && sx < W + 200 && sy > H * 0.13 && sy < H + 200) lesser += rhumbs(sx, sy, 16, Math.PI / 16);
  }

  // North is away from the viewer, up the chart towards the Veil.
  const N = Math.PI / 2;
  const ring = (r: number) => pathOf(Array.from({ length: 72 }, (_, i) => at((i / 72) * Math.PI * 2, r)), true);
  let ticks = "";
  for (let deg = 0; deg < 360; deg += 5) {
    const a = N - (deg * Math.PI) / 180, long = deg % 45 === 0 ? 0.84 : deg % 15 === 0 ? 0.88 : 0.91;
    const [ax, ay] = at(a, rG * long), [bx, by] = at(a, rG * 0.95);
    ticks += `M${r1(ax)} ${r1(ay)}L${r1(bx)} ${r1(by)}`;
  }
  let light = "", dark = "";
  for (let i = 0; i < 8; i++) {
    const a = N - (i * Math.PI) / 4, cardinal = i % 2 === 0;
    const tip = at(a, rG * (cardinal ? 0.8 : 0.52)), w = cardinal ? 0.13 : 0.09, c = at(0, 0);
    const left = at(a + Math.PI / 4, rG * w), right = at(a - Math.PI / 4, rG * w);
    light += pathOf([c, tip, left], true);
    dark += pathOf([c, tip, right], true);
  }

  // Contours: three around each island's waterline, three more ringing the whirlpool's deep.
  const shallow: string[] = [], mid: string[] = [], deep: string[] = [];
  for (const isl of islands) {
    const [fx, fy, frx] = isl.foot, x = (fx / 100) * W, y = (fy / 100) * H, rx = (frx / 100) * W;
    shallow.push(smoothLoop(wobblyRing(x, y, rx * 1.12, rnd)));
    mid.push(smoothLoop(wobblyRing(x, y, rx * 1.34, rnd)));
    deep.push(smoothLoop(wobblyRing(x, y, rx * 1.6, rnd)));
  }
  const wx = (wp.x / 100) * W, wy = (wp.y / 100) * H, wrx = (wp.rx / 100) * W;
  shallow.push(smoothLoop(wobblyRing(wx, wy, wrx * 1.08, rnd, 0.6)));
  mid.push(smoothLoop(wobblyRing(wx, wy, wrx * 1.3, rnd, 0.6)));
  deep.push(smoothLoop(wobblyRing(wx, wy, wrx * 1.55, rnd, 0.6)));

  // Soundings: a jittered grid over the open water, deeper away from land and deepest by the whirlpool.
  const soundings: Sounding[] = [];
  const markers = ROUTE.map(id => [(CHECKPOINTS[id].x / 100) * W, (CHECKPOINTS[id].y / 100) * H] as const);
  for (let gy = 150; gy < H - 30; gy += 92) {
    for (let gxp = 40; gxp < W - 30; gxp += 104) {
      const x = gxp + (rnd() - 0.5) * 60, y = gy + (rnd() - 0.5) * 50, depthJitter = rnd();
      if (y < H * 0.16) continue;
      if (islands.some(isl => onIsland(isl, x, y, 1.18))) continue;
      if (markers.some(([mx, my]) => Math.hypot(mx - x, my - y) < 75)) continue;
      if (distToRoute(route, x, y) < 34) continue;
      if (((x - hx) / ((R.r / 100) * W * 1.35)) ** 2 + ((y - hy) / ((R.r / 100) * W * 1.35 * squashAt(hy))) ** 2 < 1) continue;
      const wd = ((x - wx) / (wrx * 1.2)) ** 2 + ((y - wy) / (wrx * 1.2 * wp.squash)) ** 2;
      if (wd < 1) continue;
      // Under the screen's glass: the progress plaque (bottom left) and the trial panel (bottom right).
      if ((x < W * 0.22 && y > H * 0.86) || (x > W * 0.66 && y > H * 0.78)) continue;
      const shore = Math.min(...islands.map(isl => {
        const [fx, fy, frx] = isl.foot, rx = (frx / 100) * W, ry = rx * squashAt((fy / 100) * H);
        return Math.max(0, Math.hypot((x - (fx / 100) * W) / rx, (y - (fy / 100) * H) / ry) - 1) * rx;
      }));
      const depth = Math.round(Math.min(64, 3 + shore / 20 + depthJitter * 4 + (wd < 3 ? 22 : 0)));
      soundings.push({ x: r1(x), y: r1(y), depth, size: r1(10 + 6 * (y / H)) });
    }
  }

  const holes = islands.map(isl => ({ x: (isl.mask[0] / 100) * W, y: (isl.mask[1] / 100) * H, rx: (isl.mask[2] / 100) * W, ry: (isl.mask[3] / 100) * H }));
  return {
    rhumbs: main, lesser,
    rose: { rings: [ring(rG), ring(rG * 0.95), ring(rG * 0.6)], ticks, light, dark, north: at(N, rG * 1.12), squash: squashAt(hy) },
    contours: [shallow.join(""), mid.join(""), deep.join("")],
    soundings, holes,
  };
}
