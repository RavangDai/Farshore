// What happens on the Farshore's deck during a voyage (M4.5), as pure
// functions of time: where Kael walks and stands, where he looks, when he
// reaches for the lantern and holds the Wayglass; the oars' stroke and the
// rowers' lean; the deckhands' work. The renderer (engine/voyage/crew.ts)
// poses the characters from these numbers, so a seek, a skipped frame or a
// test sees the same deck.
//
// Ship-local frame (systems/ship/farshore-layout.ts): +z to the bow, +x to
// starboard, y up from the waterline. Yaw 0 faces the bow; positive yaw turns
// toward starboard.

import { FARSHORE, deckHeightAt, oarPort } from "../../systems/ship/farshore-layout.ts";
import { smooth, span } from "./cinema.ts";
import type { DeckAction } from "./crossing-direction.ts";

/** The motion library's walk: metres covered per cycle (two steps). Kael's feet are timed by distance, so they never slide. */
export const WALK_CYCLE = 1.346;

/** Kael's walk from beside the mast to the prow: points on the deck (x, z) and when he sets off and arrives. */
const WALK = { start: 0.75, end: 6.0 };
// He sets off from just forward of the mast, so the walk keeps a walker's pace (about 1.5 m/s at most).
const PATH: readonly (readonly [number, number])[] = [
  [0.32, 2.2],
  [0.12, 3.2],
  [0, 4.2],
  [0, 6.8],
  [0, FARSHORE.foredeck.from + 0.35],
  // The last stretch straight at the bow, so he arrives facing it (no turn on the spot).
  [FARSHORE.prowStand.x, FARSHORE.prowStand.z - 0.8],
  [FARSHORE.prowStand.x, FARSHORE.prowStand.z],
];

const segs = PATH.slice(1).map((p, i) => Math.hypot(p[0] - PATH[i][0], p[1] - PATH[i][1]));
/** The walk's length, metres. */
export const WALK_LENGTH = segs.reduce((a, b) => a + b, 0);

/** The point `d` metres along the path, and the heading there. */
function along(d: number): [number, number, number] {
  let left = Math.max(0, Math.min(WALK_LENGTH, d));
  for (let i = 0; i < segs.length; i++) {
    const a = PATH[i], b = PATH[i + 1];
    if (left <= segs[i] || i === segs.length - 1) {
      const f = segs[i] > 0 ? Math.min(1, left / segs[i]) : 1;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[0] - a[0], b[1] - a[1])];
    }
    left -= segs[i];
  }
  const last = PATH[PATH.length - 1];
  return [last[0], last[1], 0];
}

/** Distance walked at `t`: eased in and out over the walk, so he starts and stops rather than gliding. */
export function walked(t: number) {
  const u = span(t, WALK.start, WALK.end);
  // Ease over the first and last 12%: a trapezoid speed profile, integrated.
  const a = 0.12;
  const vmax = 1 / (1 - a);
  let s: number;
  if (u < a) s = (vmax * u * u) / (2 * a);
  else if (u > 1 - a) s = 1 - (vmax * (1 - u) * (1 - u)) / (2 * a);
  else s = vmax * (u - a / 2);
  return WALK_LENGTH * Math.max(0, Math.min(1, s));
}

export type KaelOnDeck = {
  /** Feet, ship-local. */
  x: number;
  y: number;
  z: number;
  /** Body heading (radians, 0 = the bow). */
  yaw: number;
  /** Walking: speed (m/s) and the walk's phase in cycles (distance / WALK_CYCLE). */
  speed: number;
  phase: number;
  /** Where his head turns (relative to his body, radians: + toward his right) and tilts (+ up). */
  lookYaw: number;
  lookPitch: number;
  /** His right hand at the lantern's stone ring (0 - 1). */
  reach: number;
  /** The Wayglass out of its harness and in his left hand, raised to read (0 - 1). */
  hold: number;
  /** Bracing against the sea (a wider, lower stance), 0 - 1. */
  brace: number;
  grip: number;
  signal: number;
  inspect: number;
  /** A scripted crossing (director.ts): his right hand to the compass medallion on his chest (0 - 1). */
  medallion?: number;
  /** A small smile (0 - 1). */
  smile?: number;
};

/** Where the island astern lies from the ship (world x, z), so he can look back at it. */
export function kaelAt(t: number, side: 1 | -1, shipZ = 0, from: readonly [number, number] = [side * 170, -400], lightning: readonly number[] = [], storm = 0, action: DeckAction = "survey"): KaelOnDeck {
  const d = walked(t);
  const [x, z, heading] = along(d);
  const moving = t > WALK.start && t < WALK.end;
  // Speed from the walked distance (central difference over 1/30 s).
  const speed = moving ? (walked(t + 1 / 60) - walked(t - 1 / 60)) * 30 : 0;

  // Before he sets off he looks back over his shoulder at the island just cleared; then forward, then down at the lantern and the glass.
  const back = Math.atan2(from[0], from[1] - shipZ);
  const startYaw = side * 0.95;
  const turn = smooth(span(t, WALK.start - 0.35, WALK.start + 0.55));
  let yaw = startYaw + (heading - startYaw) * turn;
  if (!moving && t >= WALK.end) yaw = 0;
  const lookBack = Math.max(-1.25, Math.min(1.25, wrap(back - startYaw))) * (1 - smooth(span(t, WALK.start - 0.3, WALK.start + 0.35)));
  const reach = smooth(span(t, 6.15, 6.75)) * (1 - smooth(span(t, 8.3, 8.95)));
  const beat = smooth(span(t, 8.65, 9.45)) * (1 - smooth(span(t, 11.75, 13.3)));
  const hold = action === "survey" || action === "medallion" ? smooth(span(t, 8.72, 9.0)) * (1 - smooth(span(t, 12.25, 13.35))) : 0;
  // At the lantern he looks down at the stones; reading the glass, down at his hand; at the end, out to the island ahead.
  let lookPitch = -0.25 * reach - 0.30 * hold + 0.05 * smooth(span(t, 13.2, 14.2));
  let lookYaw = lookBack - side * 0.18 * smooth(span(t, 13.0, 14.4));
  if (action === "farewell") {
    yaw -= 1.22 * beat;
    lookYaw -= 0.96 * beat;
    lookPitch += 0.11 * beat;
  } else if (action === "listen") {
    lookYaw += 0.65 * beat;
    lookPitch += (0.11 + 0.04 * Math.sin(t * 2.6)) * beat;
  } else if (action === "signal" || action === "homeward") {
    lookYaw += (action === "signal" ? -0.36 : 0.24) * beat;
    lookPitch += 0.14 * beat;
  } else if (action === "brace") {
    const toWind = smooth(span(t, 5.85, 6.2)) * (1 - smooth(span(t, 6.56, 7.08)));
    lookYaw -= .34 * toWind;
    lookPitch += .155 * toWind;
  }
  // He braces as he arrives on the foredeck, harder on a storm route, and flinches at every strike.
  let brace = storm * 0.6 * smooth(span(t, 6.0, 7.0));
  for (const s of lightning) if (t >= s) brace = Math.max(brace, Math.exp(-(t - s) * 2.5) * 0.9);
  const grip = action === "brace" ? beat : 0;
  const signal = action === "signal" ? beat : 0;
  return { x, y: deckHeightAt(x, z), z, yaw, speed, phase: d / WALK_CYCLE, lookYaw, lookPitch: lookPitch - 0.08 * grip, reach, hold, brace: Math.min(1, Math.max(brace, 0.88 * grip)), grip, signal, inspect: action === "medallion" ? beat : 0 };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** His footfalls (seconds) between two times: a step every half cycle of the walk. */
export function kaelSteps(from = 0, to = 20): number[] {
  const out: number[] = [];
  let last = Math.floor((walked(from) / WALK_CYCLE) * 2);
  for (let t = from; t <= to; t += 1 / 120) {
    const n = Math.floor((walked(t) / WALK_CYCLE) * 2);
    if (n > last) out.push(Math.round(t * 1000) / 1000);
    last = n;
  }
  return out;
}

// ---------------------------------------------------------------- the oars --

export type OarPose = {
  /** Fore-and-aft swing about the port (radians, + blade toward the bow). */
  sweep: number;
  /** How far the loom points down from level (radians). */
  dip: number;
  /** The blade's turn about the loom (0 square to the water, pi/2 flat). */
  feather: number;
  /** The blade is in the water (0 - 1). */
  wet: number;
};

/** The stroke's phase at `t`, 0 - 1 (0 = the catch). Oars forward lead those aft by a little, as a real crew does. */
export const strokePhase = (t: number, period: number, k = 0) => {
  const p = (t + 0.35 * period - 0.35 - k * 0.012 * period) / period;
  return p - Math.floor(p);
};

/** Alternating benches share two skinning palettes while trailing the catch slightly. */
const BENCH_GROUPS = [0, 1, 1, 0, 1, 0, 0, 1] as const;
export const benchGroup = (k: number) => BENCH_GROUPS[k % BENCH_GROUPS.length];
export const seatStroke = (t: number, period: number, k: number) => strokePhase(t, period, benchGroup(k) * 2);

export function lastOarCatch(t: number, period: number, k: number) {
  return t - seatStroke(t - period * 0.04, period, k) * period;
}

/** The drive (blade in the water) takes this share of the stroke. */
export const DRIVE = 0.44;

const outboard = FARSHORE.oars.length - FARSHORE.oars.inboard;
/** The loom's dip with the blade just buried, and lifted clear on the recovery. */
const DIP_IN = Math.asin((FARSHORE.deck + FARSHORE.oars.port + 0.12) / (outboard - 0.55));
const DIP_OUT = DIP_IN - 0.2;

/** The sweep at the catch (blade forward) and at the finish (blade aft), radians. */
const SWEEP = [0.3, -0.26] as const;

export function oarAt(phase: number): OarPose {
  let sweep: number, dip: number, feather: number, wet: number;
  if (phase < DRIVE) {
    const u = phase / DRIVE;
    // A fixed bench: the handle travels about 0.6 m, what a seated man covers with his arms and a lean.
    sweep = SWEEP[0] - (SWEEP[0] - SWEEP[1]) * smooth(u);
    const enter = smooth(span(u, 0, 0.12)), leave = smooth(span(u, 0.9, 1));
    dip = DIP_OUT + (DIP_IN - DIP_OUT) * enter * (1 - leave);
    feather = 0;
    wet = enter * (1 - leave);
  } else {
    const u = (phase - DRIVE) / (1 - DRIVE);
    sweep = SWEEP[1] + (SWEEP[0] - SWEEP[1]) * smooth(u);
    dip = DIP_OUT + (DIP_IN - DIP_OUT) * smooth(span(u, 0.9, 1)) * 0.6;
    feather = (Math.PI / 2) * smooth(span(u, 0.05, 0.25)) * (1 - smooth(span(u, 0.8, 0.98)));
    wet = 0;
  }
  return { sweep, dip, feather, wet };
}

/** Oar k's frame from its pose: the port (pivot), the loom's unit direction outboard, ship-local. */
export function oarFrame(k: number, side: number, pose: OarPose): { pivot: [number, number, number]; dir: [number, number, number] } {
  const pivot = oarPort(k, side);
  const ch = Math.cos(pose.dip);
  return { pivot, dir: [side * Math.cos(pose.sweep) * ch, -Math.sin(pose.dip), Math.sin(pose.sweep) * ch] };
}

/** The blade's centre (ship-local) for oar k. */
export function bladeAt(k: number, side: number, pose: OarPose): [number, number, number] {
  const { pivot, dir } = oarFrame(k, side, pose);
  const r = outboard - 0.55;
  return [pivot[0] + dir[0] * r, pivot[1] + dir[1] * r, pivot[2] + dir[2] * r];
}

/** The handle (where the rower's hands are), ship-local. */
export function handleAt(k: number, side: number, pose: OarPose): [number, number, number] {
  const { pivot, dir } = oarFrame(k, side, pose);
  const r = FARSHORE.oars.inboard - 0.15;
  return [pivot[0] - dir[0] * r, pivot[1] - dir[1] * r, pivot[2] - dir[2] * r];
}

/** The catches (blade entering the water) between two times, for the splashes and the sound. */
export function catchesBetween(from: number, to: number, period: number): number[] {
  const out: number[] = [];
  const offset = 0.35 - 0.31 * period;
  const first = Math.ceil((from - offset) / period - 1e-9);
  for (let n = first; ; n++) {
    const t = n * period + offset;
    if (t >= to) break;
    if (t >= from) out.push(t);
  }
  return out;
}

/**
 * Where rower k sits: his hips, on the bench, facing aft. The same place relative to every port (the hull
 * narrows forward), so each man's hands meet his own oar: across from the handle's mid-stroke, and toward
 * the bow of it by a forearm, so the finish comes to his chest and the catch is a full reach and a lean.
 */
export function rowerSeat(k: number, side: number): [number, number, number] {
  const port = oarPort(k, side);
  return [port[0] - side * 1.15, FARSHORE.deck + 0.46, port[2] + 0.53];
}

/** The rowers' lean (radians, + toward the stern they face) through the stroke. */
export function rowerLean(phase: number) {
  if (phase < DRIVE) return 0.42 - 0.72 * smooth(phase / DRIVE);
  return -0.3 + 0.72 * smooth((phase - DRIVE) / (1 - DRIVE));
}
