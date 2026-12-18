import type { TrialId } from "../arcade/arcade.ts";
import { REVELATIONS } from "../lore/chronicle.ts";
import { TRIAL_LORE, WORLD } from "../lore/names.ts";
import { clamp01, smooth, span, type Caption, type CinemaCue } from "./cinema.ts";

/**
 * The voyage between two islands, as plain data and pure functions of time.
 * src/engine/voyage/voyage-scene.ts draws it in real time: the Farshore
 * under sail on an open sea, the island just cleared falling astern, the
 * Veilstone it gave lighting in the prow lantern, and the next island rising
 * ahead under its own weather.
 *
 * Beats (seconds):
 *   0.0  the ship sails away from the cleared island (the camera ahead of her, looking back)
 *   3.9  close on the prow lantern; at 4.6 the new stone ignites and the island's revelation shows
 *   6.3  the Wayglass needle swings to the next island
 *   7.5  the camera swings out to port and rises; the next island rises ahead, over the bow
 *  11.0  fade to dark, then the briefing
 *
 * Everything is deterministic in `t`, so a late frame or a seek never changes
 * the film, and the tests can check every beat.
 */

export const VOYAGE_DURATION = 11.6;

/** The Farshore as the voyage builds her: metres, and her speed in metres per second (she heads +z). */
export const VOYAGE_SHIP = { length: 18, beam: 4.8, deck: 1.55, speed: 6 } as const;

/** Where the islands lie in the world (x, z): the ship starts at the origin heading +z. */
export const VOYAGE_LAYOUT = { from: [-110, -430] as const, to: [-60, 560] as const };

export const VOYAGE_BEATS = { ignite: 4.6, needle: [6.3, 7.6], reveal: 8.6, fade: [11.0, VOYAGE_DURATION] } as const;

type V3 = readonly [number, number, number];
/** A camera key: where it stands and looks (ship frame), its field of view, and whether it comes to rest there (`settle`) or glides through. */
type Key = { t: number; pos: V3; target: V3; fov: number; settle?: boolean };

/**
 * The camera, in the ship's frame. Keys are kept clear of the hull, the mast
 * and the sail (a test samples the whole path), and the reveal looks past the
 * sail on the port side so the next island is never hidden behind the cloth.
 */
const KEYS: Key[] = [
  { t: 0, pos: [-16, 5.5, 32], target: [-6, 4, -20], fov: 0.8, settle: true },
  { t: 2.6, pos: [-11, 4.2, 20], target: [-2, 3.5, -8], fov: 0.72 },
  { t: 3.9, pos: [-3.4, 4.1, 12.8], target: [0, 3.6, 8.4], fov: 0.55, settle: true },
  { t: 6.4, pos: [-2.6, 4.5, 12], target: [0, 3.7, 8.4], fov: 0.5, settle: true },
  { t: 7.5, pos: [-13, 8, 3], target: [-2, 5, 40], fov: 0.75 },
  { t: 8.7, pos: [-11, 7, -14], target: [-11, 7, 100], fov: 0.7 },
  { t: 10.4, pos: [-9.5, 6.4, -11], target: [-10, 8, 100], fov: 0.56 },
  { t: VOYAGE_DURATION, pos: [-9, 6.2, -10], target: [-10, 8.5, 100], fov: 0.5, settle: true },
];

/** The leg of the path `t` falls in (the last leg holds the end). */
function leg(t: number) {
  for (let n = 0; n < KEYS.length - 1; n++) if (t < KEYS[n + 1].t) return n;
  return KEYS.length - 2;
}

/** The path's velocity at a key (units per second): zero where it settles, else the slope between its neighbours. */
function tangent(i: number, pick: (k: Key) => V3, j: number) {
  const k = KEYS[i];
  if (k.settle || i === 0 || i === KEYS.length - 1) return 0;
  return (pick(KEYS[i + 1])[j] - pick(KEYS[i - 1])[j]) / (KEYS[i + 1].t - KEYS[i - 1].t);
}

/** A cubic Hermite through the keys in real time: smooth through gliding keys, at rest on settling ones. */
function along(t: number, pick: (k: Key) => V3): [number, number, number] {
  const i = leg(t), a = KEYS[i], b = KEYS[i + 1], h = b.t - a.t;
  const u = span(t, a.t, b.t), u2 = u * u, u3 = u2 * u;
  const out: [number, number, number] = [0, 0, 0];
  for (let j = 0; j < 3; j++) {
    out[j] = (2 * u3 - 3 * u2 + 1) * pick(a)[j] + (u3 - 2 * u2 + u) * h * tangent(i, pick, j) + (-2 * u3 + 3 * u2) * pick(b)[j] + (u3 - u2) * h * tangent(i + 1, pick, j);
  }
  return out;
}

export type VoyageShot = {
  camera: { pos: [number, number, number]; target: [number, number, number]; fov: number };
  /** The new stone's light, 0 (dark) to 1 (burning); a flare overshoots as it catches. */
  stone: number;
  /** How far the Wayglass needle has swung from the island behind to the island ahead, 0 to 1. */
  needle: number;
  /** The fade to dark before the briefing, 0 to 1. */
  fade: number;
  /** Where the ship is along her course (world z; she heads +z from the origin). */
  shipZ: number;
};

export function voyageShot(t: number, hasStone: boolean): VoyageShot {
  const time = Math.max(0, Math.min(VOYAGE_DURATION, t));
  const pos = along(time, k => k.pos), target = along(time, k => k.target);
  const i = leg(time);
  const fov = KEYS[i].fov + (KEYS[i + 1].fov - KEYS[i].fov) * smooth(span(time, KEYS[i].t, KEYS[i + 1].t));
  const lit = hasStone ? span(time, VOYAGE_BEATS.ignite, VOYAGE_BEATS.ignite + 0.5) : 0;
  const flare = hasStone ? Math.exp(-Math.max(0, time - VOYAGE_BEATS.ignite) * 3.2) * (time >= VOYAGE_BEATS.ignite ? 1 : 0) : 0;
  return {
    camera: { pos, target, fov },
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
  /** Multiplies the sea's colour. */
  sea: string;
  /** 0 - 1: the swell (as the ocean shader reads it), the wind in the sail and the spray, the rain. */
  storm: number;
  wind: number;
  rain: number;
  /** Lightning: its colour and when it strikes (seconds into the voyage). */
  lightning: { colour: string; at: readonly number[] } | null;
  exposure: number;
};

/** Each route's weather is the weather of the island ahead. */
export const VOYAGE_WEATHER: Record<TrialId, VoyageWeather> = {
  lotus: {
    label: "Violet dusk", sky: ["#2b2350", "#d98fb0"], clouds: 0.35, cloudColour: "#6a4a70", stars: false,
    haze: "#b98aa8", fog: 0.0014, sun: { elevation: 6, azimuth: -12, colour: "#ffb07a", intensity: 2.2 },
    ambient: { sky: "#9a86c0", ground: "#3a2c48", intensity: 0.75 }, sea: "#b2a6d4", storm: 0.1, wind: 0.3, rain: 0, lightning: null, exposure: 1,
  },
  cyclops: {
    label: "Grey drizzle", sky: ["#4a5560", "#9aa3a8"], clouds: 0.9, cloudColour: "#59636b", stars: false,
    haze: "#8c959a", fog: 0.0019, sun: { elevation: 25, azimuth: -30, colour: "#d8dde0", intensity: 1.1 },
    ambient: { sky: "#a7b0b6", ground: "#2e3439", intensity: 0.9 }, sea: "#93a3a8", storm: 0.35, wind: 0.45, rain: 0.35, lightning: null, exposure: 1.05,
  },
  aeolus: {
    label: "High wind, bright sun", sky: ["#3d7fc4", "#bfe3f2"], clouds: 0.45, cloudColour: "#f4f7fa", stars: false,
    haze: "#cfe6ee", fog: 0.001, sun: { elevation: 48, azimuth: 25, colour: "#fff3dc", intensity: 3.2 },
    ambient: { sky: "#b9daf0", ground: "#3d5866", intensity: 0.85 }, sea: "#d6f4f0", storm: 0.45, wind: 1, rain: 0, lightning: null, exposure: 0.95,
  },
  circe: {
    label: "Red sun on a glass-calm sea", sky: ["#3a1d2e", "#e8603c"], clouds: 0.25, cloudColour: "#7a3040", stars: false,
    haze: "#c86a55", fog: 0.0016, sun: { elevation: 4, azimuth: -8, colour: "#ff6a3a", intensity: 2.6 },
    ambient: { sky: "#c48a8a", ground: "#3a1c22", intensity: 0.7 }, sea: "#cfa194", storm: 0, wind: 0.1, rain: 0, lightning: null, exposure: 1,
  },
  sirens: {
    label: "Moonlit mist", sky: ["#070b1c", "#2a3a5c"], clouds: 0.2, cloudColour: "#1b2440", stars: true,
    haze: "#3a4a6a", fog: 0.0019, sun: { elevation: 28, azimuth: -10, colour: "#a9c4ff", intensity: 0.9 },
    ambient: { sky: "#4a5c88", ground: "#0c1222", intensity: 0.7 }, sea: "#6a84b4", storm: 0.1, wind: 0.2, rain: 0, lightning: null, exposure: 1.35,
  },
  scylla: {
    label: "Storm, violet lightning", sky: ["#1c1a2a", "#4b4660"], clouds: 1, cloudColour: "#2a2738", stars: false,
    haze: "#4a4558", fog: 0.002, sun: { elevation: 20, azimuth: 0, colour: "#b9a8d8", intensity: 0.8 },
    ambient: { sky: "#6a6484", ground: "#15141c", intensity: 0.8 }, sea: "#6a7888", storm: 0.9, wind: 0.8, rain: 0.7,
    lightning: { colour: "#b58cff", at: [2.1, 5.3, 8.9, 10.5] }, exposure: 1.2,
  },
  calypso: {
    label: "A storm wall with green lightning", sky: ["#10161a", "#3b4a48"], clouds: 0.95, cloudColour: "#1e2827", stars: false,
    haze: "#34403f", fog: 0.0019, sun: { elevation: 12, azimuth: 40, colour: "#9fc9b8", intensity: 0.7 },
    ambient: { sky: "#5a7470", ground: "#0e1414", intensity: 0.8 }, sea: "#566664", storm: 0.6, wind: 0.6, rain: 0.5,
    lightning: { colour: "#6dffb8", at: [1.6, 4.9, 8.8, 10.2] }, exposure: 1.2,
  },
  bow: {
    label: "Cold clear dawn", sky: ["#3a5a86", "#f3c58e"], clouds: 0.3, cloudColour: "#e8cdb5", stars: false,
    haze: "#d9c3a6", fog: 0.0013, sun: { elevation: 8, azimuth: -18, colour: "#ffd9a0", intensity: 2.4 },
    ambient: { sky: "#a8b8d0", ground: "#2e3440", intensity: 0.8 }, sea: "#bccbd4", storm: 0.15, wind: 0.35, rain: 0, lightning: null, exposure: 1,
  },
};

/** Towards the sun (or the moon), as a unit vector in the world (the ship heads +z, +x is starboard). */
export function sunDirection(w: VoyageWeather): [number, number, number] {
  const el = (w.sun.elevation * Math.PI) / 180, az = (w.sun.azimuth * Math.PI) / 180;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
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

/** The voyage's sound: the sea and the rigging, the stone catching, the weather of the island ahead. Sorted by time. */
export function voyageCues(to: TrialId, hasStone: boolean): CinemaCue[] {
  const w = VOYAGE_WEATHER[to];
  const cues: CinemaCue[] = [
    { t: 0.05, sound: "sea", gain: 0.45 },
    { t: 0.1, sound: "wind", gain: 0.3 + w.wind * 0.25 },
    { t: 0.6, sound: "sail", gain: 0.5 },
    { t: 1.4, sound: "creak", gain: 0.4, pan: -0.2 },
    { t: 2.8, sound: "flap", gain: 0.35 },
    { t: 6.35, sound: "clink", gain: 0.35 },
    { t: 7.5, sound: "gust", gain: 0.45, pan: -0.2 },
    { t: VOYAGE_BEATS.reveal, sound: "rumble", gain: 0.45 },
  ];
  if (hasStone) cues.push({ t: VOYAGE_BEATS.ignite - 0.05, sound: "relic", gain: 0.75 }, { t: VOYAGE_BEATS.ignite + 0.05, sound: "ting", gain: 0.6 }, { t: VOYAGE_BEATS.ignite + 0.3, sound: "blessing", gain: 0.55 });
  if (w.rain > 0) cues.push({ t: 0.2, sound: "rain", gain: 0.3 + w.rain * 0.4 });
  if (w.wind >= 0.6) cues.push({ t: 3.2, sound: "gust", gain: 0.5, pan: 0.2 }, { t: 9.6, sound: "gust", gain: 0.45, pan: -0.15 });
  // Thunder a moment after each flash: the first far off, the rest nearer.
  if (w.lightning) w.lightning.at.forEach((s, i) => cues.push({ t: Math.round((s + 0.4) * 100) / 100, sound: i === 0 ? "distant-thunder" : "thunder", gain: i === 0 ? 0.5 : 0.65 }));
  return cues.filter(c => c.t < VOYAGE_DURATION).sort((a, b) => a.t - b.t);
}

/**
 * The captions: the trial just cleared, then (when its stone is won) the
 * Veilstone and what the island revealed, then the trial ahead.
 */
export function voyageCaptions(past: { id: TrialId; number: number; title: string } | null, next: { number: number; title: string; kind: string }, stones: number): Caption[] {
  const out: Caption[] = [];
  if (past) out.push({ from: 0.5, to: 3.0, eyebrow: `Trial ${past.number} cleared`, title: past.title });
  if (past && stones > 0) out.push({ from: VOYAGE_BEATS.ignite + 0.3, to: 7.6, eyebrow: `${WORLD.stone} ${stones} of 8`, title: TRIAL_LORE[past.id].short, line: REVELATIONS[past.id], story: true });
  out.push({ from: 8.9, to: VOYAGE_DURATION, eyebrow: `Trial ${next.number} of 8 · ahead`, title: next.title, line: next.kind });
  return out;
}
