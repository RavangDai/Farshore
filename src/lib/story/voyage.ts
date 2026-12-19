import type { TrialId } from "../arcade/arcade.ts";
import { REVELATIONS } from "../lore/chronicle.ts";
import { TRIAL_LORE, WORLD } from "../lore/names.ts";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { STORY_ORDER } from "../../systems/ship/voyage-marks.ts";
import { clamp01, smooth, span, type Caption, type CinemaCue } from "./cinema.ts";
import { catchesBetween, kaelSteps } from "./voyage-deck.ts";

/**
 * The voyage between two islands (M4.5), as plain data and pure functions of
 * time. src/engine/voyage/voyage-scene.ts draws it in real time.
 *
 * Five shots, cut hard between them:
 *   0.0 - 3.0   wide: the Farshore under sail, the island just cleared falling astern
 *   3.0 - 6.0   low on the water, tracking along the hull and the oars
 *   6.0 - 9.0   close on Kael at the prow lantern; the new Veilstone lights his face (6.9)
 *   9.0 - 12.0  over his shoulder: the Wayglass needle turns to the next island
 *   12.0 - 15.5 the camera rises from the deck past Kael and over the sail; the next island appears (13.6)
 *
 * Everything is deterministic in `t`, so a late frame or a seek never changes
 * the film and the tests can check every frame. Seven routes vary the shots
 * (the side the camera works from, heights, the tracking direction).
 */

export const VOYAGE_DURATION = 15.5;

/** The Farshore as the voyage sails her: her size (the layout's), and her speed in metres per second (she heads +z). */
export const VOYAGE_SHIP = { length: FARSHORE.length, beam: FARSHORE.beam, deck: FARSHORE.deck, speed: 5.2 } as const;

export const VOYAGE_SHOTS = [
  { name: "establishing", from: 0, to: 3 },
  { name: "hull", from: 3, to: 6 },
  { name: "lantern", from: 6, to: 9 },
  { name: "wayglass", from: 9, to: 12 },
  { name: "reveal", from: 12, to: VOYAGE_DURATION },
] as const;
export type VoyageShotName = (typeof VOYAGE_SHOTS)[number]["name"];

export const VOYAGE_BEATS = { ignite: 6.9, needle: [9.9, 11.5], reveal: 13.6, fade: [14.9, VOYAGE_DURATION] } as const;

type V3 = [number, number, number];

/** How a route frames its shots: the side the camera works from (+1 port, -1 starboard) and one of three variants. */
export type VoyageRoute = {
  /** The island ahead. */
  to: TrialId;
  side: 1 | -1;
  variant: 0 | 1 | 2;
  /** The island astern and the island ahead, in the world (x, z); the ship starts at the origin heading +z. */
  fromIsland: readonly [number, number];
  toIsland: readonly [number, number];
};

/** The route's framing, from the island ahead (deterministic: the same crossing always films the same). */
export function voyageRoute(to: TrialId): VoyageRoute {
  const i = Math.max(0, STORY_ORDER.indexOf(to));
  const side = i % 2 === 0 ? 1 : -1;
  return { to, side, variant: (i % 3) as 0 | 1 | 2, fromIsland: [side * 170, -400], toIsland: [-side * 70, 540] };
}

/** Where the islands lie for the default route (the tests' and the old scene's reference). */
export const VOYAGE_LAYOUT = { from: voyageRoute("cyclops").fromIsland, to: voyageRoute("cyclops").toIsland };

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const mix3 = (a: V3, b: V3, u: number): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];

/** Kael's face and the Wayglass in his hand, ship-local, as the deck script places them (lib/story/voyage-deck.ts). */
export const PROW = {
  face: [FARSHORE.prowStand.x, FARSHORE.foredeck.deck + 1.58, FARSHORE.prowStand.z + 0.12] as V3,
  wayglass: [FARSHORE.prowStand.x - 0.22, FARSHORE.foredeck.deck + 1.09, FARSHORE.prowStand.z + 0.5] as V3,
};

export type VoyageCamera = {
  pos: V3;
  target: V3;
  /** Vertical field of view, radians. */
  fov: number;
  /** Depth of field: the distance in focus (m) and how shallow it is (0 none - 1 a close-up's). */
  focus: number;
  aperture: number;
  /** How much the camera rides with the ship's pitch and roll (0 steady on the sea - 1 bolted to the deck). */
  follow: number;
  shot: number;
};

export type VoyageShot = {
  camera: VoyageCamera;
  /** The new stone's light, 0 (dark) to 1 (burning); a flare overshoots as it catches. */
  stone: number;
  /** How far the Wayglass needle has swung from the island behind to the island ahead, 0 to 1. */
  needle: number;
  /** The fade to dark before the briefing, 0 to 1. */
  fade: number;
  /** Where the ship is along her course (world z; she heads +z from the origin). */
  shipZ: number;
};

/** Which shot `t` falls in (0 - 4). */
export function shotAt(t: number) {
  for (let i = VOYAGE_SHOTS.length - 1; i > 0; i--) if (t >= VOYAGE_SHOTS[i].from) return i;
  return 0;
}

const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The camera for shot `i` at progress `u` (0 - 1), ship-local. */
function shotCamera(i: number, u: number, r: VoyageRoute): VoyageCamera {
  const s = r.side, v = r.variant, e = ease(u);
  if (i === 0) {
    // Wide, ahead and to one side, looking back along her with the cleared island beyond: a slow push in.
    const P: [V3, V3][] = [
      [[-s * 21, 6.2, 24], [-s * 17.5, 5.2, 19.5]],
      [[-s * 26, 10.5, 29], [-s * 22, 9.2, 24.5]],
      [[-s * 24, 3.4, 15], [-s * 21, 3.1, 10.5]],
    ];
    const T: [V3, V3][] = [
      [[s * 2.5, 4.0, -3], [s * 3.2, 3.8, -4.5]],
      [[s * 1.5, 3.4, -2], [s * 2.5, 3.3, -4]],
      [[s * 1.0, 4.4, -2], [s * 2.0, 4.5, -4]],
    ];
    const pos = mix3(P[v][0], P[v][1], e), target = mix3(T[v][0], T[v][1], e);
    return { pos, target, fov: 0.72 - 0.04 * e, focus: dist(pos, target), aperture: 0, follow: 0.15, shot: i };
  }
  if (i === 1) {
    // Low on the water off her side, tracking along the hull past the oars (aft, or forward on variant 1).
    // Higher the rougher the route's sea, so the crests pass under the lens (the scene still keeps it off the water).
    const forward = v === 1;
    const h = (v === 2 ? 1.75 : 1.4) + 1.9 * routeWeather(r.to).storm;
    const pos: V3 = forward ? mix3([-s * 9.2, h + 0.1, -9], [-s * 9.4, h, 6], e) : mix3([-s * 9.4, h, 13.5], [-s * 9.0, h - 0.1, -1.5], e);
    const target: V3 = forward ? mix3([-s * 2.9, 2.3, -1], [-s * 2.9, 2.3, 12], e) : mix3([-s * 2.9, 2.1, 6], [-s * 2.9, 2.2, -8], e);
    return { pos, target, fov: 0.66, focus: 7.5, aperture: 0.25, follow: 0.45, shot: i };
  }
  if (i === 2) {
    // Close on his face from off the port bow, three-quarters: the lantern burns at the frame's edge beside
    // him and the stone ring hangs below it, so the stone lights his face from below as it catches. A slow
    // push in. Always from port: he stands to port of the lantern, and from starboard it would hide his face.
    // The variants change the height and the push.
    const x0 = PROW.face[0];
    const dy = [0, -0.16, 0.14][v], push = [0.22, 0.3, 0.16][v];
    const pos = mix3([x0 - 1.58, 4.0 + dy, 10.62], [x0 - 1.58 + push, 3.97 + dy, 10.62 - push], e);
    const look: V3 = [x0 - 0.12, PROW.face[1] - 0.12, PROW.face[2] + 0.16];
    const target = mix3(look, [look[0], look[1] - 0.04, look[2] + 0.06], e);
    return { pos, target, fov: 0.5, focus: dist(pos, PROW.face), aperture: 1, follow: 0.9, shot: i };
  }
  if (i === 3) {
    // Over his right shoulder, a hand above it: the side of his head at the top left of the frame, the
    // Wayglass in his left hand below it in the middle, the sea beyond (the lantern burns just off the right
    // edge). Once the needle settles the camera tips up a little along the same line (out past the port bow,
    // never across the lantern) and the focus pulls from the glass to the horizon.
    const x0 = PROW.face[0], fy = PROW.face[1], fz = PROW.face[2];
    const h = fy + 0.12 + v * 0.03;
    const pos = mix3([x0 + 0.54, h + 0.03, fz - 0.44], [x0 + 0.5, h + 0.01, fz - 0.38], e);
    const look = smooth(span(u, 0.62, 1));
    // Aim a little above the glass, so his head and collar edge the frame's top left; then tip the aim up by
    // angle (not by sliding the target, which swings the frame at this range) about a quarter of the way to
    // level, along the same bearing.
    const glass: V3 = [PROW.wayglass[0], PROW.wayglass[1] + 0.04, PROW.wayglass[2]];
    const dx = glass[0] - pos[0], dy = glass[1] - pos[1], dz = glass[2] - pos[2], flat = Math.hypot(dx, dz);
    const down = Math.atan2(dy, flat);
    const tip = down + (-0.06 - down) * look * 0.26;
    const target: V3 = [pos[0] + dx, pos[1] + Math.tan(tip) * flat, pos[2] + dz];
    const near = dist(pos, PROW.wayglass);
    return { pos, target, fov: 0.48, focus: near + (40 - near) * look, aperture: 0.8 * (1 - 0.6 * look), follow: 0.9, shot: i };
  }
  // The reveal: down the gangway between the rowers, under the sail's foot, then up behind Kael at the prow;
  // the island ahead rises into the frame past his shoulder. (The deckhand at the halyard works the other
  // side of the gangway: see Crew.)
  // Between the rowers at their eye level, then up over their heads before it passes the forward benches.
  const go = smooth(span(u, 0, 0.62));
  const lift = smooth(span(u, 0.15, 0.95));
  const pos: V3 = [-s * (0.45 + 0.55 * lift), 2.75 + 2.2 * lift, -1.6 + 6.4 * go];
  const tx = r.toIsland[0];
  const ahead: V3 = [tx * 0.12, pos[1] - 3.4, 60];
  const target = mix3([PROW.face[0], 3.4, PROW.face[2]], ahead, smooth(span(u, 0.3, 0.9)));
  return { pos, target, fov: 0.7 - 0.08 * lift, focus: dist(pos, PROW.face) + 50 * lift, aperture: 0, follow: 0.6 - 0.2 * lift, shot: i };
}

export function voyageShot(t: number, hasStone: boolean, route: VoyageRoute = voyageRoute("cyclops")): VoyageShot {
  const time = Math.max(0, Math.min(VOYAGE_DURATION, t));
  const i = shotAt(time), s = VOYAGE_SHOTS[i];
  const camera = shotCamera(i, span(time, s.from, s.to), route);
  const lit = hasStone ? span(time, VOYAGE_BEATS.ignite, VOYAGE_BEATS.ignite + 0.6) : 0;
  const flare = hasStone && time >= VOYAGE_BEATS.ignite ? Math.exp(-(time - VOYAGE_BEATS.ignite) * 3.2) : 0;
  return {
    camera,
    stone: clamp01(smooth(lit) + flare * 0.6),
    needle: smooth(span(time, VOYAGE_BEATS.needle[0], VOYAGE_BEATS.needle[1])),
    fade: smooth(span(time, VOYAGE_BEATS.fade[0], VOYAGE_BEATS.fade[1])),
    shipZ: VOYAGE_SHIP.speed * time,
  };
}

// ------------------------------------------------------------- the weather --

export type VoyageWeather = {
  /** What the narrator would call it ("Violet dusk"), for the tests and the docs. */
  label: string;
  /** Sky colours at the zenith and the horizon. */
  sky: readonly [string, string];
  /** Cloud cover 0 - 1 and the clouds' colour. */
  clouds: number;
  cloudColour: string;
  stars: boolean;
  /** The haze the distance fades into, and the fog's density (exp2, per metre). */
  haze: string;
  fog: number;
  /** The sun (or the moon): degrees above the horizon, degrees right of the bow, colour, intensity. */
  sun: { elevation: number; azimuth: number; colour: string; intensity: number };
  /** The sky's and the sea's light on everything (a hemisphere). */
  ambient: { sky: string; ground: string; intensity: number };
  /** The sea's deep and shallow colours (sRGB). */
  sea: string;
  shallow: string;
  /** 0 - 1: the swell, the wind in the sail and the spray, the rain. */
  storm: number;
  wind: number;
  rain: number;
  /** Mist lying on the water, 0 - 1. */
  mist: number;
  /** Lightning: its colour and when it strikes (seconds into the voyage). */
  lightning: { colour: string; at: readonly number[] } | null;
  exposure: number;
  /** The grade: a tint the whole frame leans to, its saturation and contrast. */
  grade: { tint: string; saturation: number; contrast: number };
  /** Light shafts through the clouds, 0 - 1 (the cinematic tier draws them). */
  shafts: number;
  /** Seabirds wheel over the island ahead. */
  birds: boolean;
};

const W = (w: Omit<VoyageWeather, "shallow" | "mist" | "grade" | "shafts" | "birds"> & Partial<VoyageWeather>): VoyageWeather => ({
  shallow: "#3fb6b0", mist: 0, grade: { tint: "#ffffff", saturation: 1, contrast: 1.1 }, shafts: 0, birds: false, ...w,
});

/** Each island's sky. A crossing sails under the sky of the island it leaves (routeWeather). */
export const VOYAGE_WEATHER: Record<TrialId, VoyageWeather> = {
  lotus: W({
    label: "Violet dusk", sky: ["#2b2350", "#d98fb0"], clouds: 0.4, cloudColour: "#7a5478", stars: false,
    haze: "#b98aa8", fog: 0.0013, sun: { elevation: 9, azimuth: 104, colour: "#ffb07a", intensity: 2.4 },
    ambient: { sky: "#9a86c0", ground: "#3a2c48", intensity: 0.7 }, sea: "#3b3f72", shallow: "#5fb0b8", storm: 0.12, wind: 0.32, rain: 0, lightning: null, exposure: 1,
    grade: { tint: "#f2dcff", saturation: 1.05, contrast: 1.12 }, shafts: 0.6, birds: true,
  }),
  cyclops: W({
    label: "Grey coastal drizzle", sky: ["#454f59", "#9aa3a8"], clouds: 0.92, cloudColour: "#5d666e", stars: false,
    haze: "#8b949a", fog: 0.0018, sun: { elevation: 24, azimuth: -32, colour: "#dfe3e6", intensity: 1.15 },
    ambient: { sky: "#a7b0b6", ground: "#2e3439", intensity: 0.85 }, sea: "#2d3e46", shallow: "#4f8e8a", storm: 0.38, wind: 0.5, rain: 0.35, mist: 0.35, lightning: null, exposure: 1.05,
    grade: { tint: "#e4eef2", saturation: 0.82, contrast: 1.08 }, shafts: 0.15, birds: true,
  }),
  aeolus: W({
    label: "Clear windy daylight", sky: ["#3a7cc2", "#c4e6f3"], clouds: 0.45, cloudColour: "#f4f7fa", stars: false,
    haze: "#cfe6ee", fog: 0.0009, sun: { elevation: 46, azimuth: 28, colour: "#fff3dc", intensity: 3.2 },
    ambient: { sky: "#b9daf0", ground: "#3d5866", intensity: 0.85 }, sea: "#1e5a7a", shallow: "#3fd0c4", storm: 0.5, wind: 1, rain: 0, lightning: null, exposure: 0.95,
    grade: { tint: "#fffaf0", saturation: 1.1, contrast: 1.1 }, shafts: 0.3, birds: true,
  }),
  circe: W({
    label: "Crimson sunset", sky: ["#3a1d2e", "#e8603c"], clouds: 0.3, cloudColour: "#8a3444", stars: false,
    haze: "#c86a55", fog: 0.0015, sun: { elevation: 4, azimuth: -9, colour: "#ff6a3a", intensity: 2.7 },
    ambient: { sky: "#c48a8a", ground: "#3a1c22", intensity: 0.65 }, sea: "#3a2a3e", shallow: "#c0806a", storm: 0.05, wind: 0.15, rain: 0, lightning: null, exposure: 1,
    grade: { tint: "#ffd8c8", saturation: 1.1, contrast: 1.15 }, shafts: 0.8, birds: true,
  }),
  sirens: W({
    label: "Moonlit mist", sky: ["#070b1c", "#2a3a5c"], clouds: 0.25, cloudColour: "#1b2440", stars: true,
    haze: "#34445f", fog: 0.0021, sun: { elevation: 26, azimuth: -12, colour: "#a9c4ff", intensity: 0.95 },
    ambient: { sky: "#4a5c88", ground: "#0c1222", intensity: 0.65 }, sea: "#121c33", shallow: "#2e5d78", storm: 0.12, wind: 0.2, rain: 0, mist: 0.85, lightning: null, exposure: 1.4,
    grade: { tint: "#cfdcff", saturation: 0.85, contrast: 1.12 }, shafts: 0.35, birds: false,
  }),
  scylla: W({
    label: "Violet thunderstorm", sky: ["#1c1a2a", "#4b4660"], clouds: 1, cloudColour: "#2a2738", stars: false,
    haze: "#4a4558", fog: 0.002, sun: { elevation: 18, azimuth: 0, colour: "#b9a8d8", intensity: 0.85 },
    ambient: { sky: "#6a6484", ground: "#15141c", intensity: 0.75 }, sea: "#1d2230", shallow: "#3a5a6a", storm: 0.92, wind: 0.85, rain: 0.75, mist: 0.2,
    lightning: { colour: "#b58cff", at: [2.0, 5.1, 8.4, 11.6, 14.1] }, exposure: 1.2,
    grade: { tint: "#e2d8ff", saturation: 0.9, contrast: 1.18 },
  }),
  calypso: W({
    label: "Green-white supernatural storm", sky: ["#10161a", "#3b4a48"], clouds: 0.96, cloudColour: "#1e2827", stars: false,
    haze: "#34403f", fog: 0.0019, sun: { elevation: 12, azimuth: 40, colour: "#bfe9d8", intensity: 0.75 },
    ambient: { sky: "#5a7470", ground: "#0e1414", intensity: 0.78 }, sea: "#15211f", shallow: "#2f6a5a", storm: 0.65, wind: 0.65, rain: 0.5, mist: 0.3,
    lightning: { colour: "#c8ffe4", at: [1.5, 4.6, 7.9, 10.9, 13.8] }, exposure: 1.2,
    grade: { tint: "#dcfff0", saturation: 0.85, contrast: 1.16 },
  }),
  bow: W({
    label: "Cold clear dawn", sky: ["#3a5a86", "#f3c58e"], clouds: 0.3, cloudColour: "#e8cdb5", stars: false,
    haze: "#d9c3a6", fog: 0.0012, sun: { elevation: 8, azimuth: -18, colour: "#ffd9a0", intensity: 2.5 },
    ambient: { sky: "#a8b8d0", ground: "#2e3440", intensity: 0.8 }, sea: "#22405a", shallow: "#5cb8b4", storm: 0.15, wind: 0.35, rain: 0, lightning: null, exposure: 1,
    grade: { tint: "#fff0e0", saturation: 1, contrast: 1.1 }, shafts: 0.7, birds: true,
  }),
};

/**
 * The sky a crossing sails under: the seven routes take the seven skies in the order they are sailed
 * (violet dusk leaving the Hushbloom Garden, grey drizzle leaving the Hollow, and so on to the
 * green-white storm off the Driftwreck). A route is the sky of the island it leaves behind, so the
 * frame opens in the light of the trial just cleared and the island ahead rises out of it. The
 * harbour's own dawn (bow) is the one sky no crossing leaves from.
 */
export function routeWeather(to: TrialId): VoyageWeather {
  const i = STORY_ORDER.indexOf(to);
  return VOYAGE_WEATHER[STORY_ORDER[Math.max(0, i - 1)]];
}

/** Towards the sun (or the moon), as a unit vector in the world (the ship heads +z, +x is starboard). */
export function sunDirection(w: VoyageWeather): [number, number, number] {
  const el = (w.sun.elevation * Math.PI) / 180, az = (w.sun.azimuth * Math.PI) / 180;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}

/**
 * The wind as it blows across her deck (ship frame, towards which it blows):
 * from her starboard quarter (port quarter when the route is mirrored, side
 * -1), strength 0 - 1. The waves run the same way (gerstner.ts WAVE_WIND).
 */
export function apparentWind(w: VoyageWeather, side: 1 | -1 = 1): [number, number, number] {
  const k = 0.35 + w.wind * 0.65;
  return [-0.6 * k * side, 0, 0.8 * k];
}

/** The lightning's light at `t`, 0 - 1: a double flash at each strike (the second a little after and weaker). */
export function lightningAt(w: VoyageWeather, t: number) {
  if (!w.lightning) return 0;
  let flash = 0;
  for (const s of w.lightning.at) {
    if (t >= s) flash = Math.max(flash, Math.exp(-(t - s) * 14));
    if (t >= s + 0.14) flash = Math.max(flash, 0.7 * Math.exp(-(t - s - 0.14) * 14));
  }
  return flash;
}

// ------------------------------------------------------ sound and captions --

/** One rowing stroke, seconds (calmer seas row slower), and when the blades catch the water within it. */
export const strokePeriod = (w: VoyageWeather) => 2.7 - w.storm * 0.5;

/**
 * The voyage's sound: the sea and the rigging, the oars' catches, Kael's steps
 * on the deck, the stone catching, the weather and the birds of the island
 * ahead. Gains and pans follow the shot (the low water shot hears the oars
 * close on its side; the close shots hear the lantern). Sorted by time.
 */
export function voyageCues(to: TrialId, hasStone: boolean, steps: readonly number[] = kaelSteps(0, VOYAGE_DURATION)): CinemaCue[] {
  const w = routeWeather(to), route = voyageRoute(to);
  const cues: CinemaCue[] = [
    { t: 0.05, sound: "sea", gain: 0.45 },
    { t: 0.1, sound: "wind", gain: 0.3 + w.wind * 0.25 },
    { t: 0.5, sound: "sail", gain: 0.4 },
    { t: 1.3, sound: "creak", gain: 0.35, pan: -0.2 },
    { t: 2.2, sound: "rope", gain: 0.3, pan: 0.25 },
    { t: 2.8, sound: "flap", gain: 0.35 },
    { t: 3.15, sound: "slap", gain: 0.45, pan: -route.side * 0.5 },
    { t: 5.4, sound: "creak", gain: 0.3, pan: -route.side * 0.3 },
    { t: 6.15, sound: "clink", gain: 0.3 },
    { t: 9.15, sound: "clink", gain: 0.3, pan: 0.1 },
    { t: 10.0, sound: "rope", gain: 0.25, pan: -0.2 },
    { t: 12.2, sound: "gust", gain: 0.45, pan: -0.2 },
    { t: 12.9, sound: "flap", gain: 0.4 },
    { t: VOYAGE_BEATS.reveal, sound: "rumble", gain: 0.4 },
  ];
  // The oars: each stroke's catch, loud on the low shot beside them, quieter elsewhere.
  for (const at of catchesBetween(0.2, VOYAGE_DURATION - 0.6, strokePeriod(w))) {
    const t = Math.round(at * 100) / 100;
    const close = t >= 3 && t < 6;
    cues.push({ t, sound: "oar", gain: close ? 0.5 : 0.18, pan: close ? -route.side * 0.6 : 0 });
    if (close) cues.push({ t: Math.round((t + 0.06) * 100) / 100, sound: "splash", gain: 0.28, pan: -route.side * 0.7 });
  }
  // Kael's steps along the deck (the deck script's footfalls), heard on the wide shots.
  for (const s of steps) if (s < VOYAGE_DURATION) cues.push({ t: Math.round(s * 100) / 100, sound: "step-wood", gain: s < 3 ? 0.16 : 0.24, pan: route.side * 0.15 });
  if (hasStone) cues.push({ t: VOYAGE_BEATS.ignite - 0.05, sound: "relic", gain: 0.75 }, { t: VOYAGE_BEATS.ignite + 0.05, sound: "ting", gain: 0.6 }, { t: VOYAGE_BEATS.ignite + 0.3, sound: "blessing", gain: 0.55 });
  if (w.rain > 0) cues.push({ t: 0.2, sound: "rain", gain: 0.3 + w.rain * 0.4 });
  if (w.wind >= 0.6) cues.push({ t: 3.4, sound: "gust", gain: 0.5, pan: 0.2 }, { t: 10.6, sound: "gust", gain: 0.45, pan: -0.15 });
  if (w.birds) cues.push({ t: 0.9, sound: "bird", gain: 0.22, pan: route.side * 0.4 }, { t: 13.9, sound: "bird", gain: 0.26, pan: -route.side * 0.3 });
  if (to === "scylla") cues.push({ t: 13.2, sound: "whirlpool", gain: 0.35 });
  // Thunder a moment after each flash: the first far off, the rest nearer.
  if (w.lightning) w.lightning.at.forEach((s, i) => cues.push({ t: Math.round((s + 0.4) * 100) / 100, sound: i === 0 ? "distant-thunder" : "thunder", gain: i === 0 ? 0.5 : 0.62 }));
  return cues.filter(c => c.t < VOYAGE_DURATION).sort((a, b) => a.t - b.t);
}

/**
 * Every sound a crossing to `to` plays, in order of first use: what to render
 * before the film opens (they are made in code the first time they play, and
 * rendered on their cue, in a frame, the opening ones stalled it).
 */
export function voyageSounds(to: TrialId, hasStone = true): CinemaCue["sound"][] {
  return [...new Set(voyageCues(to, hasStone).map(cue => cue.sound))];
}

/**
 * The captions, one phase at a time and never two at once: the trial just
 * cleared (the opening wide), then the Veilstone and what the island revealed
 * (the lantern and the Wayglass), then the island ahead (once it has risen
 * over the sail).
 */
export function voyageCaptions(past: { id: TrialId; number: number; title: string } | null, next: { number: number; title: string; kind: string; place?: string }, stones: number): Caption[] {
  const out: Caption[] = [];
  if (past) out.push({ from: 0.6, to: 2.8, eyebrow: `Trial ${past.number} cleared`, title: past.title });
  if (past && stones > 0) out.push({ from: VOYAGE_BEATS.ignite + 0.35, to: 11.7, eyebrow: `${WORLD.stone} ${stones} of 8`, title: TRIAL_LORE[past.id].short, line: REVELATIONS[past.id], story: true });
  out.push({ from: VOYAGE_BEATS.reveal + 0.1, to: VOYAGE_DURATION, eyebrow: `Trial ${next.number} of 8`, title: next.title, line: next.place ? `${next.place} · ${next.kind}` : next.kind });
  return out;
}
