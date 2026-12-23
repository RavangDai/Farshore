// The crossing director: a crossing as data (its shots, camera splines, clock,
// performance tracks, captions and sound) evaluated as pure functions of film
// time, so a seek, a held frame or the pre-roll draws exactly what the film
// will, and skipping leaves nothing to undo. The renderer supplies where the
// people it aims at actually are (anchors); tests use the layout's positions.
//
// A route without a script keeps voyage.ts's generic shots.

import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { smooth, span, type CinemaCue } from "./cinema.ts";
import { crossingTrack } from "./crossing-direction.ts";
import type { KaelOnDeck } from "./voyage-deck.ts";

export type Point = readonly [number, number, number];

/** Someone a shot can aim at: where their head is this frame, ship-local. */
export type AnchorName = "kael-head" | "lookout-head";
export type Anchors = Partial<Record<AnchorName, Point>>;

/** A ship-local point, or an offset from an anchor. */
export type Aim = Point | { readonly anchor: AnchorName; readonly offset: Point };

/** Where the anchors stand on the plan, for tests and before the crew are posed. */
export const ANCHORS: Record<AnchorName, Point> = {
  "kael-head": [FARSHORE.prowStand.x, FARSHORE.foredeck.deck + 1.6, FARSHORE.prowStand.z + 0.06],
  "lookout-head": [1.48, FARSHORE.deck + 1.66, 6.95],
};

/** The camera feel and lighting family of a shot (voyage-motion.ts HANDHELD). */
export type ShotFeel = "establishing" | "hull" | "lantern" | "wayglass" | "reveal";

export type DirectorShot = {
  id: string;
  /** Film time it cuts in (s); it runs to the next shot's. */
  from: number;
  /** Camera and target splines, ship-local, eased at both ends. */
  pos: readonly [Aim, Aim, Aim];
  target: readonly [Aim, Aim, Aim];
  /** Vertical field of view at the cut in and at the end (radians). */
  fov: readonly [number, number];
  /** Depth of field: 0 none - 1 a close-up's. */
  aperture: number;
  /** How much the camera rides her pitch and roll (0 steady on the sea - 1 bolted to the deck). */
  follow: number;
  feel: ShotFeel;
  /** A soft fill on the crew for this shot: where it hangs (ship-local) and how strong. */
  fill?: { readonly at: Point; readonly intensity: number };
  /** Leave out the forestay, so it never crosses what a shot past the bow shows. */
  clearBow?: boolean;
};

/** Keyframes [film time, value], eased between; held before the first and after the last. */
export type Keys = readonly (readonly [number, number])[];

export type TrackName =
  | "kael.lookYaw" | "kael.lookPitch" | "kael.medallion" | "kael.grip" | "kael.brace" | "kael.smile"
  | "lookout.point" | "wind.gust" | "wave.dip" | "camera.shake"
  | "light.key" | "light.rim" | "light.exposure";

export type CrossingScript = {
  duration: number;
  shots: readonly DirectorShot[];
  /**
   * Film time to the deck script's time (Kael's walk, the stone catching, the sparks): [film, action] pairs,
   * straight between them. The beats in VOYAGE_BEATS are action times.
   */
  clock: readonly (readonly [number, number])[];
  narration: readonly [number, number];
  captions: { cleared: readonly [number, number]; stone: readonly [number, number]; reveal: readonly [number, number] };
  /** The frames of the reduced-motion crossing, one per caption and the narration. */
  stills: readonly number[];
  fade: readonly [number, number];
  tracks: Partial<Record<TrackName, Keys>>;
  /** Film times a sea breaks over the bow. */
  bursts: readonly number[];
  /** Sounds of its own, on top of the voyage's. */
  cues: readonly (CinemaCue & { emitter?: "bow" | "mast" | "stern" | "port-oar" | "starboard-oar" })[];
};

/** A track's value at `t` (0 when the script has no such track). */
export function trackAt(script: CrossingScript, name: TrackName, t: number) {
  const keys = script.tracks[name];
  if (!keys?.length) return 0;
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [at, value] = keys[i];
    if (t < at) {
      const [from, was] = keys[i - 1];
      return was + (value - was) * smooth(span(t, from, at));
    }
  }
  return keys[keys.length - 1][1];
}

/** Straight between the pairs, extrapolating the end segments. `column` 0 maps film to action, 1 back. */
function mapClock(clock: CrossingScript["clock"], t: number, column: 0 | 1) {
  const other = column === 0 ? 1 : 0;
  let i = 1;
  while (i < clock.length - 1 && t > clock[i][column]) i++;
  const a = clock[i - 1], b = clock[i];
  const u = (t - a[column]) / (b[column] - a[column]);
  return a[other] + (b[other] - a[other]) * u;
}

export const actionTime = (script: CrossingScript, film: number) => mapClock(script.clock, film, 0);
export const filmTime = (script: CrossingScript, action: number) => mapClock(script.clock, action, 1);

export function shotIndex(script: CrossingScript, t: number) {
  for (let i = script.shots.length - 1; i > 0; i--) if (t >= script.shots[i].from) return i;
  return 0;
}

const resolve = (aim: Aim, anchors: Anchors): [number, number, number] => {
  if (!("anchor" in aim)) return [aim[0], aim[1], aim[2]];
  const at = anchors[aim.anchor] ?? ANCHORS[aim.anchor];
  return [at[0] + aim.offset[0], at[1] + aim.offset[1], at[2] + aim.offset[2]];
};

/** The script's camera at `t`: the shot, its spline position and target, lens and ride. */
export function directedCamera(script: CrossingScript, t: number, anchors: Anchors = {}) {
  const i = shotIndex(script, t), shot = script.shots[i];
  const end = i + 1 < script.shots.length ? script.shots[i + 1].from : script.duration;
  const u = span(t, shot.from, end);
  const track = (aims: readonly [Aim, Aim, Aim]) => crossingTrack([resolve(aims[0], anchors), resolve(aims[1], anchors), resolve(aims[2], anchors)], u);
  const pos = track(shot.pos), target = track(shot.target);
  const focus = Math.hypot(target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]);
  return { pos, target, fov: shot.fov[0] + (shot.fov[1] - shot.fov[0]) * smooth(u), focus, aperture: shot.aperture, follow: shot.follow, shot, index: i };
}

/**
 * Kael's part, over the deck script's walk: his looks, the medallion in his
 * hand, the rail when she plunges. The deck script's own lantern reach and
 * Wayglass are not used by a scripted crossing.
 */
export function directKael(script: CrossingScript, t: number, deck: KaelOnDeck): KaelOnDeck {
  // His look back at the island astern, as he sets off, is the deck script's.
  const early = 1 - smooth(span(t, 0.9, 1.5));
  const grip = trackAt(script, "kael.grip", t);
  return {
    ...deck,
    lookYaw: deck.lookYaw * early + trackAt(script, "kael.lookYaw", t),
    lookPitch: trackAt(script, "kael.lookPitch", t) + deck.lookPitch * early,
    reach: 0,
    hold: 0,
    signal: 0,
    inspect: 0,
    medallion: trackAt(script, "kael.medallion", t),
    grip,
    brace: Math.min(1, Math.max(deck.brace * 0.6, trackAt(script, "kael.brace", t), 0.85 * grip)),
    smile: trackAt(script, "kael.smile", t),
  };
}
