import type { TrialId } from "../arcade/arcade.ts";
import { REVELATIONS } from "../lore/chronicle.ts";
import { TRIAL_LORE, WORLD } from "../lore/names.ts";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { STORY_ORDER } from "../../systems/ship/voyage-marks.ts";
import { clamp01, smooth, span, type Caption, type CinemaCue } from "./cinema.ts";
import { catchesBetween, kaelSteps } from "./voyage-deck.ts";
import { crossingDirection, crossingTrack } from "./crossing-direction.ts";
import { actionTime, directedCamera, filmTime, shotIndex, type Anchors, type CrossingScript } from "./director.ts";
import { GALE_CROSSING } from "./gale-crossing.ts";

/**
 * The voyage between two islands (M4.5), as plain data and pure functions of
 * time. src/engine/voyage/voyage-scene.ts draws it in real time.
 *
 * A departure, a hull track, a Veilstone beat, the route's performance beat,
 * and a reveal. The route supplies the spline keys and the performance. A
 * route with a director's script (director.ts) is filmed by that instead.
 */

export const VOYAGE_DURATION = 18.4;

/** The crossings filmed from a director's script. */
const SCRIPTS: Partial<Record<TrialId, CrossingScript>> = { aeolus: GALE_CROSSING };
export const crossingScript = (to: TrialId): CrossingScript | null => SCRIPTS[to] ?? null;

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

export const VOYAGE_BEATS = { ignite: 6.9, needle: [9.9, 11.5], reveal: 15.1, fade: [17.7, VOYAGE_DURATION] } as const;
export const VOYAGE_NARRATION = [3.05, 7.45] as const;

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
  wayglass: [FARSHORE.prowStand.x - 0.22, FARSHORE.foredeck.deck + 1.21, FARSHORE.prowStand.z + 0.44] as V3,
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

export const voyageDuration = (to: TrialId) => crossingScript(to)?.duration ?? VOYAGE_DURATION;

const feelIndex = (name: VoyageShotName) => VOYAGE_SHOTS.findIndex(s => s.name === name);

/** Which shot `t` falls in (0 - 4); a scripted shot counts as the one its feel names. */
export function shotAt(t: number, to?: TrialId) {
  const script = to ? crossingScript(to) : null;
  if (script) return feelIndex(script.shots[shotIndex(script, t)].feel);
  for (let i = VOYAGE_SHOTS.length - 1; i > 0; i--) if (t >= VOYAGE_SHOTS[i].from) return i;
  return 0;
}

/** The deck script's time at film time `t`: the walk, the stone, the beats (a scripted crossing keeps its own clock). */
export function voyageActionTime(t: number, to: TrialId) {
  const script = crossingScript(to);
  return script ? actionTime(script, t) : t;
}

export function voyageTimelineTime(to: TrialId, action: number) {
  const script = crossingScript(to);
  return script ? filmTime(script, action) : action;
}

/** Film times whose frames the scene compiles for before the film starts; it ends on the first frame. */
export function voyageWarmupTimes(to: TrialId) {
  const script = crossingScript(to);
  if (!script) return [0.15, 3.05, 6.05, 7.0, 9.05, 10.0, 12.05, 15.2, 17.7, 0];
  // Each shot's first frame and the beats: the rest of a shot compiles nothing new, and on a slow GPU every
  // extra frame pushed the film past its load limit.
  const cuts = script.shots.map(s => s.from + 0.12);
  return [...cuts, filmTime(script, VOYAGE_BEATS.ignite) + 0.1, ...script.bursts.map(b => b + 0.3), script.captions.reveal[0] + 0.1, script.fade[1] - 0.2, 0];
}

const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The camera for shot `i` at progress `u` (0 - 1), ship-local. */
function shotCamera(i: number, u: number, r: VoyageRoute): VoyageCamera {
  const s = r.side, v = r.variant, e = ease(u);
  const direction = crossingDirection(r.to);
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
    const pos = crossingTrack(direction.approach, u);
    return { pos, target: [pos[0] * 0.21, direction.action === "brace" ? 3.6 : 2.45, pos[2] * 0.55], fov: 0.69, focus: 9, aperture: 0.12, follow: 0.37, shot: i };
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
    if (direction.action === "medallion") {
      const [x, y, z] = PROW.face;
      const pos = crossingTrack([[x - 1.66, y + 0.31, z + 1.27], [x - 1.55, y + 0.29, z + 1.18], [x - 1.42, y + 0.23, z + 1.07]], u);
      const target: V3 = [x - 0.08, y - 0.30, z + 0.22];
      return { pos, target, fov: 0.51, focus: dist(pos, PROW.wayglass), aperture: 0.53, follow: 0.97, shot: i };
    }
    if (direction.action !== "survey") {
      const [x, y, z] = PROW.face;
      if (direction.action === "brace") {
        const pos = crossingTrack([[-3.8, 4.68, 6.0], [-3.5, 4.52, 8.2], [-2.8, 4.41, 9.74]], u);
        return { pos, target: [x - 0.1, y - 0.45, z], fov: 0.58, focus: dist(pos, PROW.face), aperture: 0.48, follow: 0.78, shot: i };
      }
      const pos = crossingTrack(direction.action === "farewell"
        ? [[x - 0.65, y + 0.3, z + 2.6], [x - 0.57, y + 0.28, z + 2.42], [x - 0.51, y + 0.24, z + 2.21]]
        : [[x - 2.15, y + 0.16, z + 1.4], [x - 1.94, y + 0.15, z + 1.25], [x - 1.8, y + 0.14, z + 1.1]], u);
      const head: V3 = direction.action === "farewell" ? [x - 0.81, y - 0.06, z - 0.70] : [x + 0.03, y - 0.17, z + 0.06];
      return { pos, target: head, fov: direction.action === "farewell" ? 0.63 : 0.49, focus: dist(pos, PROW.face), aperture: 0.64, follow: 0.94, shot: i };
    }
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
  const lift = smooth(span(u, 0.04, 0.46));
  const pos = crossingTrack(direction.reveal, u);
  const ahead: V3 = [pos[0] + (r.toIsland[0] - pos[0]) * 0.15, pos[1] + 1.4, 66];
  const target = mix3([PROW.face[0], PROW.face[1], 14], ahead, lift);
  return { pos, target, fov: 0.71 - lift * 0.05, focus: dist(pos, PROW.face) + 90 * lift, aperture: 0, follow: 0.58 - 0.33 * lift, shot: i };
}

export const voyageFade = (t: number, to?: TrialId) => {
  const [from, until] = (to && crossingScript(to)?.fade) || VOYAGE_BEATS.fade;
  return smooth(span(t, from, until));
};
export const voyageNarration = (to: TrialId): readonly number[] => crossingScript(to)?.narration ?? VOYAGE_NARRATION;

/** `anchors`: where the people a scripted shot aims at are this frame (ship-local). */
export function voyageShot(t: number, hasStone: boolean, route: VoyageRoute = voyageRoute("cyclops"), anchors: Anchors = {}): VoyageShot {
  const elapsed = Math.max(0, Math.min(voyageDuration(route.to), t));
  const time = voyageActionTime(elapsed, route.to);
  const script = crossingScript(route.to);
  let camera: VoyageCamera;
  if (script) {
    const d = directedCamera(script, elapsed, anchors);
    camera = { pos: d.pos, target: d.target, fov: d.fov, focus: d.focus, aperture: d.aperture, follow: d.follow, shot: feelIndex(d.shot.feel) };
  } else {
    const i = shotAt(elapsed), s = VOYAGE_SHOTS[i];
    camera = shotCamera(i, span(time, s.from, s.to), route);
  }
  const lit = hasStone ? span(time, VOYAGE_BEATS.ignite, VOYAGE_BEATS.ignite + 0.6) : 0;
  const flare = hasStone && time >= VOYAGE_BEATS.ignite ? Math.exp(-(time - VOYAGE_BEATS.ignite) * 3.2) : 0;
  return {
    camera,
    stone: clamp01(smooth(lit) + flare * 0.6),
    needle: smooth(span(time, VOYAGE_BEATS.needle[0], VOYAGE_BEATS.needle[1])),
    fade: voyageFade(elapsed, route.to),
    shipZ: VOYAGE_SHIP.speed * elapsed,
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

/**
 * Each island's sky. The sun is the key: it and the sky's light stand apart in colour (a warm sun over a cool sky, or
 * the other way about), and the sun is the stronger by far wherever it can be seen, so she has a lit side and a
 * shaded one. A crossing sails under the sky of the island it leaves (routeWeather).
 */
export const VOYAGE_WEATHER: Record<TrialId, VoyageWeather> = {
  lotus: W({
    label: "Violet dusk", sky: ["#2e2a62", "#e29caa"], clouds: 0.4, cloudColour: "#7d5a86", stars: false,
    haze: "#b49dbd", fog: 0.00165, sun: { elevation: 10, azimuth: 100, colour: "#ffbe86", intensity: 3.3 },
    ambient: { sky: "#9897d6", ground: "#5a4c58", intensity: 0.8 }, sea: "#343c59", shallow: "#657d91", storm: 0.16, wind: 0.32, rain: 0, mist: 0.4, lightning: null, exposure: 1.05,
    grade: { tint: "#fbf1f8", saturation: 0.98, contrast: 1.08 }, shafts: 0.5, birds: true,
  }),
  cyclops: W({
    label: "Grey coastal drizzle", sky: ["#454f59", "#9aa3a8"], clouds: 0.92, cloudColour: "#5d666e", stars: false,
    haze: "#8b949a", fog: 0.0018, sun: { elevation: 24, azimuth: -32, colour: "#dfe3e6", intensity: 1.15 },
    ambient: { sky: "#a7b0b6", ground: "#2e3439", intensity: 0.85 }, sea: "#2d3e46", shallow: "#4f8e8a", storm: 0.38, wind: 0.5, rain: 0.35, mist: 0.35, lightning: null, exposure: 1.05,
    grade: { tint: "#e4eef2", saturation: 0.82, contrast: 1.08 }, shafts: 0.15, birds: true,
  }),
  aeolus: W({
    label: "Clear windy daylight", sky: ["#2f70bd", "#b6dcee"], clouds: 0.45, cloudColour: "#f4f7fa", stars: false,
    haze: "#c2dde9", fog: 0.0009, sun: { elevation: 38, azimuth: 42, colour: "#ffecc8", intensity: 4.6 },
    ambient: { sky: "#a6cbec", ground: "#5b5a50", intensity: 0.8 }, sea: "#17506e", shallow: "#37bdb4", storm: 0.5, wind: 1, rain: 0, lightning: null, exposure: 1.02,
    grade: { tint: "#fffaf0", saturation: 1.04, contrast: 1.1 }, shafts: 0.3, birds: true,
  }),
  circe: W({
    label: "Crimson sunset", sky: ["#33305c", "#ee8558"], clouds: 0.36, cloudColour: "#9c4d60", stars: false,
    haze: "#cb8270", fog: 0.0015, sun: { elevation: 5, azimuth: -9, colour: "#ffa464", intensity: 3.8 },
    ambient: { sky: "#9d99d2", ground: "#6b4650", intensity: 1.35 }, sea: "#32334f", shallow: "#b98674", storm: 0.05, wind: 0.15, rain: 0, lightning: null, exposure: 1,
    grade: { tint: "#ffe9de", saturation: 1.02, contrast: 1.12 }, shafts: 0.8, birds: true,
  }),
  sirens: W({
    label: "Moonlit mist", sky: ["#070b1c", "#2a3a5c"], clouds: 0.25, cloudColour: "#1b2440", stars: true,
    haze: "#34445f", fog: 0.0021, sun: { elevation: 22, azimuth: -12, colour: "#bcd0ff", intensity: 1.7 },
    ambient: { sky: "#6077ab", ground: "#232c48", intensity: 1.25 }, sea: "#16223d", shallow: "#2e5d78", storm: 0.12, wind: 0.2, rain: 0, mist: 0.85, lightning: null, exposure: 1.55,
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
    haze: "#34403f", fog: 0.0019, sun: { elevation: 24, azimuth: 40, colour: "#d2efe4", intensity: 1.7 },
    ambient: { sky: "#7b9a95", ground: "#263331", intensity: 1.25 }, sea: "#1b2f2d", shallow: "#2f6a5a", storm: 0.65, wind: 0.65, rain: 0.5, mist: 0.3,
    lightning: { colour: "#c8ffe4", at: [1.5, 4.6, 7.9, 10.9, 13.8] }, exposure: 1.5,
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
 * The departures carry their island's light. The incoming Gale front and the
 * quiet Driftwreck approach have their own weather before landfall.
 */
export function routeWeather(to: TrialId): VoyageWeather {
  if (to === "aeolus") return GALE_APPROACH;
  if (to === "calypso") return DRIFTWRECK_APPROACH;
  const i = STORY_ORDER.indexOf(to);
  return VOYAGE_WEATHER[STORY_ORDER[Math.max(0, i - 1)]];
}

const GALE_APPROACH = W({
  label: "Cold Gale front", sky: ["#2a4058", "#b8c8cf"], clouds: 0.84, cloudColour: "#81909c", stars: false,
  haze: "#a7b8c2", fog: 0.00116, sun: { elevation: 24, azimuth: -68, colour: "#f3eee2", intensity: 2.15 },
  ambient: { sky: "#c2d4df", ground: "#5d6267", intensity: 1.10 }, sea: "#17353f", shallow: "#3a7a76", storm: 0.78,
  wind: 0.96, rain: 0.24, mist: 0.34, lightning: null, exposure: 1.08,
  grade: { tint: "#e1edf1", saturation: 0.76, contrast: 1.08 }, birds: false,
});

const DRIFTWRECK_APPROACH = W({
  label: `${TRIAL_LORE.calypso.short} moonlight`, sky: ["#101b2e", "#526a82"], clouds: 0.47, cloudColour: "#526478", stars: true,
  haze: "#4d6478", fog: 0.00235, sun: { elevation: 15, azimuth: -7, colour: "#cfe2ff", intensity: 2.3 },
  ambient: { sky: "#7393ad", ground: "#293843", intensity: 0.72 }, sea: "#263e52", shallow: "#426a78",
  storm: 0.24, wind: 0.22, rain: 0, mist: 0.84, lightning: null, exposure: 1.30,
  grade: { tint: "#e5f0fa", saturation: 0.77, contrast: 1.07 }, shafts: 0.17,
});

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

export type VoyageEmitter = "bow" | "mast" | "stern" | "port-oar" | "starboard-oar";
type VoyageCue = CinemaCue & { emitter?: VoyageEmitter };

/**
 * The voyage's sound: the sea and the rigging, the oars' catches, Kael's steps
 * on the deck, the stone catching, the weather and the birds of the island
 * ahead. Gains and pans follow the shot (the low water shot hears the oars
 * close on its side; the close shots hear the lantern). Sorted by time.
 */
export function voyageCues(to: TrialId, hasStone: boolean, steps: readonly number[] = kaelSteps(0, VOYAGE_DURATION)): VoyageCue[] {
  const w = routeWeather(to), route = voyageRoute(to);
  const direction = crossingDirection(to), script = crossingScript(to);
  const quiet = direction.action === "medallion";
  const duration = voyageDuration(to), atAction = (t: number) => voyageTimelineTime(to, t);
  const cues: VoyageCue[] = [
    { t: 0.05, sound: "sea", gain: 0.45 },
    { t: 0.1, sound: "wind", gain: 0.17 + w.wind * 0.39 },
    { t: 0.5, sound: "sail", gain: 0.4, emitter: "mast" },
    { t: 1.3, sound: "creak", gain: 0.35, emitter: "stern" },
    { t: 2.2, sound: "rope", gain: 0.3, emitter: "mast" },
    { t: 2.8, sound: "flap", gain: 0.35 },
    { t: 3.15, sound: "slap", gain: 0.45, pan: -route.side * 0.5 },
    { t: 5.4, sound: "creak", gain: 0.3, emitter: "stern" },
    { t: 6.15, sound: "clink", gain: 0.3 },
    { t: 9.15, sound: "clink", gain: 0.3, pan: 0.1 },
    { t: 10.0, sound: "rope", gain: 0.25, emitter: direction.action === "brace" ? "bow" : "mast" },
    { t: 12.2, sound: "gust", gain: quiet ? 0.07 : 0.22 + w.wind * 0.26, pan: -0.2 },
    { t: 12.9, sound: "flap", gain: quiet ? 0.08 : 0.35 },
    { t: direction.soundAt, sound: direction.sound, gain: quiet ? 0.32 : 0.43 },
    { t: 16.3, sound: "slap", gain: 0.18, pan: 0.35 },
  ];
  if (!quiet) cues.push({ t: 4.81, sound: "crew-murmur", gain: 0.62, emitter: "mast" });
  // The oars: each stroke's catch, loud on the low shot beside them, quieter elsewhere.
  for (const at of catchesBetween(0.2, duration - 0.6, strokePeriod(w))) {
    const t = Math.round(at * 100) / 100;
    const close = shotAt(t, to) === 1;
    const side = Math.sign(direction.approach[1][0]);
    const emitter = side < 0 ? "port-oar" : "starboard-oar";
    cues.push({ t, sound: "oar", gain: close ? 0.5 : quiet ? 0.09 : 0.18, emitter });
    if (close) cues.push({ t: Math.round((t + 0.06) * 100) / 100, sound: "splash", gain: 0.28, emitter });
  }
  // Kael's steps along the deck (the deck script's footfalls), heard on the wide shots.
  for (const s of steps) if (s < VOYAGE_DURATION) cues.push({ t: Math.round(atAction(s) * 100) / 100, sound: "step-wood", gain: s < 3 ? 0.16 : 0.24, pan: route.side * 0.15 });
  if (hasStone) cues.push({ t: atAction(VOYAGE_BEATS.ignite) - 0.05, sound: "relic", gain: quiet ? 0.28 : 0.48, emitter: "bow" }, { t: atAction(VOYAGE_BEATS.ignite) + 0.05, sound: "ting", gain: quiet ? 0.18 : 0.38, emitter: "bow" });
  if (w.rain > 0) cues.push({ t: 0.2, sound: "rain", gain: 0.3 + w.rain * 0.4 });
  if (w.wind >= 0.6) cues.push({ t: 3.4, sound: "gust", gain: 0.5, pan: 0.2 }, { t: 10.6, sound: "gust", gain: 0.45, pan: -0.15 });
  if (w.birds) cues.push({ t: 0.9, sound: "bird", gain: 0.22, pan: route.side * 0.4 }, { t: 13.9, sound: "bird", gain: 0.26, pan: -route.side * 0.3 });
  if (to === "scylla") cues.push({ t: 13.2, sound: "whirlpool", gain: 0.35 });
  // Thunder a moment after each flash: the first far off, the rest nearer.
  if (w.lightning) w.lightning.at.forEach((s, i) => cues.push({ t: Math.round((s + 0.4) * 100) / 100, sound: i === 0 ? "distant-thunder" : "thunder", gain: i === 0 ? 0.5 : 0.62 }));
  if (script) cues.push(...script.cues);
  return cues.filter(c => c.t < duration).sort((a, b) => a.t - b.t);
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
export function voyageCaptions(past: { id: TrialId; number: number; title: string } | null, next: { number: number; title: string; kind: string }, stones: number, to?: TrialId): Caption[] {
  const out: Caption[] = [];
  const own = to ? crossingScript(to)?.captions : null;
  const [cleared, stone, reveal] = own
    ? [own.cleared, own.stone, own.reveal]
    : [[0.6, 2.8], [VOYAGE_BEATS.ignite + 0.8, 12.6], [VOYAGE_BEATS.reveal + 0.1, VOYAGE_DURATION]];
  // Only the island ahead gets a title: the one astern is a chapter line, or the film would open on the wrong name.
  if (past) out.push({ from: cleared[0], to: cleared[1], eyebrow: `Trial ${past.number} cleared`, title: past.title, chapter: true });
  if (past && stones > 0) out.push({ from: stone[0], to: stone[1], eyebrow: `${WORLD.stone} ${stones} of 8`, title: TRIAL_LORE[past.id].short, line: REVELATIONS[past.id], story: true });
  out.push({ from: reveal[0], to: reveal[1], eyebrow: `Trial ${next.number} of 8`, title: next.title, line: next.kind });
  return out;
}

/** How long the words take to come up and to go, in seconds, and to be uncovered (the title's letters, the new stone's light). */
export const WORDS = { rise: 0.55, set: 0.4, reach: 1.5 } as const;

/**
 * How brightly words shown from `from` to `to` stand at film time `t` (0 - 1): they come up and go on the film's
 * own clock, so a pause holds them too. Words that last to the film's `end` stay; the film's fade takes them.
 */
export function wordsLight(t: number, from: number, to: number, end: number) {
  if (t < from || t > to) return 0;
  return smooth(span(t, from, from + WORDS.rise)) * (to >= end ? 1 : 1 - smooth(span(t, to - WORDS.set, to)));
}

/** How much of them is uncovered (0 - 1). */
export const wordsReach = (t: number, from: number) => smooth(span(t, from, from + WORDS.reach));

/**
 * With reduced motion the crossing plays as stills: one composed frame of the film
 * for each caption and for the narrator's line, held and faded through black, so the
 * voyage reads the same with nothing moving. `at` are film times, `hold` and `dip` seconds.
 */
export function voyageTableaux(to: TrialId, captions: readonly Caption[], hold = 4.3, dip = 0.45) {
  const narration = voyageNarration(to), script = crossingScript(to);
  // A script names its own frames (its captions' and the narration's), dropping the stone's when there is none.
  const at = script
    ? script.stills.filter(t => captions.some(c => t >= c.from && t < c.to) || (t >= narration[0] && t < narration[1]))
    : [...captions.map(c => c.from + (c.to - c.from) * 0.6), (narration[0] + narration[1]) / 2].sort((a, b) => a - b);
  return { at, hold, dip, length: at.length * (hold + dip) };
}

/** The tableau on screen `clock` seconds into the still crossing, and the black laid over it (0 - 1). */
export function tableauAt(clock: number, plan: ReturnType<typeof voyageTableaux>) {
  const slot = plan.hold + plan.dip;
  const index = Math.max(0, Math.min(plan.at.length - 1, Math.floor(clock / slot)));
  const local = clock - index * slot;
  const black = local < plan.dip ? 1 - local / plan.dip : local > plan.hold ? (local - plan.hold) / plan.dip : 0;
  return { index, time: plan.at[index], black: Math.max(0, Math.min(1, black)) };
}
