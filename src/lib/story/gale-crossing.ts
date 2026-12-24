// The crossing to the Gale Reaches, as a director's script (director.ts).
//
//    0.0  departure  wide, the island just cleared falling astern
//    4.0  oars       down the deck from aft: the rowers' faces, pulling
//    5.6  halyard    the rope handler hauling as a gust takes the sail
//    6.8  helm       from off the stern: the helmsman at the steering oar, the navigator beside
//    7.8  lookout    from inboard: the lookout calling the beacons, an arm out to them
//    9.0  medallion  close on Kael: the compass under his hand, the new stone catching
//   12.6  sea        over his shoulder as she plunges and a sea breaks over the bow
//   15.0  reveal     from behind his shoulder, rising over him and the bow to the Gale Reaches
//
// Ship-local metres (+z to the bow, +x to starboard). The camera limits the
// tests hold (out of the hull, mast, sail and people; above the sea; the
// island in frame for its title) apply to these as to every shot.

import type { CrossingScript, Point } from "./director.ts";

const kael = (x: number, y: number, z: number) => ({ anchor: "kael-head" as const, offset: [x, y, z] as Point });

export const GALE_CROSSING: CrossingScript = {
  duration: 21.6,
  shots: [
    { id: "departure", from: 0, feel: "establishing", fov: [0.72, 0.68], aperture: 0, follow: 0.15,
      pos: [[-24, 3.4, 15], [-22.5, 3.25, 12.75], [-21, 3.1, 10.5]], target: [[1, 4.4, -2], [1.5, 4.45, -3], [2, 4.5, -4]] },
    { id: "oars", from: 4.0, feel: "hull", fov: [0.66, 0.6], aperture: 0.1, follow: 0.9, fill: { at: [0.5, 4.4, -3.9], intensity: 55 },
      pos: [[-0.2, 2.98, -4.7], [-0.3, 2.93, -4.3], [-0.42, 2.88, -3.9]], target: [[-1.1, 2.42, 0.6], [-1.15, 2.4, 1.0], [-1.2, 2.38, 1.4]] },
    { id: "halyard", from: 5.6, feel: "hull", fov: [0.62, 0.56], aperture: 0.2, follow: 0.9, fill: { at: [1.3, 4.3, 1.9], intensity: 30 },
      pos: [[1.0, 3.45, 2.45], [0.97, 3.42, 2.25], [0.94, 3.4, 2.05]], target: [[0.42, 3.12, -0.2], [0.42, 3.15, -0.2], [0.42, 3.2, -0.2]] },
    { id: "helm", from: 6.8, feel: "hull", fov: [0.64, 0.58], aperture: 0.15, follow: 0.85, fill: { at: [2.1, 6.0, -10.4], intensity: 12 },
      pos: [[2.05, 5.05, -11.2], [1.95, 5.05, -11.0], [1.85, 5.05, -10.8]], target: [[0.45, 4.72, -8.6], [0.45, 4.75, -8.6], [0.45, 4.78, -8.6]] },
    // From inboard, so the pointing arm is seen in profile rather than end on.
    { id: "lookout", from: 7.8, feel: "hull", fov: [0.64, 0.58], aperture: 0.2, follow: 0.9, fill: { at: [-0.1, 4.2, 8.3], intensity: 14 },
      pos: [[-0.85, 3.52, 8.15], [-0.77, 3.49, 8.2], [-0.69, 3.46, 8.25]], target: [[1.3, 3.1, 7.4], [1.3, 3.11, 7.4], [1.3, 3.12, 7.4]] },
    { id: "medallion", from: 9.0, feel: "lantern", fov: [0.52, 0.48], aperture: 0.76, follow: 0.96,
      pos: [[-1.82, 4.12, 10.87], [-1.66, 4.08, 10.76], [-1.5, 4.04, 10.66]], target: [kael(-0.06, -0.14, 0.06), kael(-0.05, -0.13, 0.06), kael(-0.04, -0.12, 0.06)] },
    { id: "sea", from: 12.6, feel: "hull", fov: [0.66, 0.6], aperture: 0.15, follow: 0.35,
      pos: [[1.32, 4.62, 8.02], [1.22, 4.54, 8.18], [1.1, 4.44, 8.34]], target: [[-0.5, 3.34, 10.3], [-0.48, 3.34, 10.3], [-0.45, 3.36, 10.25]] },
    { id: "reveal", from: 15.0, feel: "reveal", fov: [0.68, 0.5], aperture: 0, follow: 0.12, clearBow: true,
      pos: [[0.95, 4.12, 6.1], [-1.3, 5.6, 8.3], [-2.8, 9.6, 12.4]], target: [[-9, 6.5, 60], [-10, 19, 110], [-14, 27, 130]] },
  ],
  // The walk is the deck script's own; the stone catches as he holds the compass, and the title beat falls in the reveal.
  clock: [[0, 0], [6, 6], [10.2, 6.9], [15, 12], [17.2, 15.1], [20.8, 17.7], [21.6, 18.4]],
  narration: [4.4, 8.6],
  captions: { cleared: [0.6, 2.8], stone: [10.55, 14.6], reveal: [17.2, 21.6] },
  stills: [1.9, 8.4, 11.3, 19.8],
  fade: [20.8, 21.6],
  tracks: {
    // He watches the lookout's beacons, looks down to the compass, to the lantern as the stone takes, and ahead
    // again; turns his face from the sea that breaks, then finds the island.
    "kael.lookYaw": [[5.9, 0], [7.9, 0], [8.6, -0.18], [9.1, 0], [10.15, 0], [10.55, 0.36], [11.1, 0.3], [11.7, -0.14], [13, -0.1], [13.4, 0.42], [14.4, 0.16], [15.4, -0.16]],
    "kael.lookPitch": [[8.6, 0], [9.4, -0.32], [10.15, -0.3], [10.6, -0.12], [11.3, -0.14], [11.9, 0.09], [13.1, 0.02], [13.45, -0.2], [14.6, 0.04], [15.6, 0.1]],
    "kael.medallion": [[9.0, 0], [9.7, 1], [11.5, 1], [12.2, 0]],
    "kael.grip": [[12.1, 0], [12.85, 1], [14.6, 1], [15.8, 0.7]],
    "kael.brace": [[12.9, 0.2], [13.35, 1], [14.2, 0.45], [15.5, 0.3]],
    "kael.smile": [[11.4, 0], [12.0, 0.28], [12.7, 0]],
    "lookout.point": [[7.75, 0], [8.25, 1], [9.0, 1], [9.7, 0]],
    "wind.gust": [[5.5, 0], [6.1, 0.55], [7.6, 0.15], [12.8, 0.15], [13.3, 0.5], [15, 0.1]],
    // A sea under her bow: it drops, a wall of water comes over the stem, and she lifts clear.
    "wave.dip": [[12.85, 0], [13.3, 0.055], [13.8, -0.028], [14.5, 0]],
    "camera.shake": [[13.2, 0], [13.35, 1], [14.1, 0]],
    "light.rim": [[9, 0], [10.2, 0.25], [12.59, 0], [12.6, 1.6], [15, 1.6], [15.01, 0]],
    // Graded by the shot: the deck, in the lee of the sail, is lifted for the crew.
    // Stepped on the cuts only: each change makes every material work out its shader again (about a frame's work).
    "light.exposure": [[3.99, 0], [4, 0.12], [8.99, 0.12], [9, 0], [14.99, 0], [15, 0.06]],
  },
  bursts: [13.3],
  cues: [
    { t: 5.65, sound: "rope", gain: 0.42, emitter: "mast" },
    { t: 6.0, sound: "flap", gain: 0.45 },
    { t: 6.9, sound: "creak", gain: 0.4, emitter: "stern" },
    { t: 7.95, sound: "crew-murmur", gain: 0.62, emitter: "bow" },
    { t: 13.25, sound: "slap", gain: 0.62, emitter: "bow" },
    { t: 13.34, sound: "splash", gain: 0.55, emitter: "bow" },
    { t: 15.1, sound: "gust", gain: 0.36, pan: -0.2 },
  ],
};
