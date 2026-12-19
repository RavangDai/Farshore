// The Farshore's lines and deck plan as plain numbers (M4.5): the hull's
// shape, the decks, the mast and sail, the oars, the cargo and where the crew
// stand. The voyage's ship builder (engine/ships/farshore-ship.ts), the deck
// script (lib/story/voyage-deck.ts) and the tests all read this one table, so
// a camera key, a walk or a crate can be checked against the hull without a
// renderer.
//
// Ship-local frame: +z to the bow, +x to starboard, +y up; the waterline at
// y = 0, amidships at z = 0. Metres.

export const FARSHORE = {
  length: 20,
  beam: 5.4,
  /** The main deck's height above the waterline. */
  deck: 1.75,
  /** The keel's underside amidships. */
  keel: -1.25,
  /** How high the bulwark's rail stands above the main deck amidships. */
  bulwark: 1.0,
  /** Where the beam is widest (z). */
  widest: -1.2,
  /** The stern castle: its z range and deck height; the stair up to it on the port side. */
  castle: { from: -9.7, to: -6.4, deck: 3.6 },
  stairs: { x: -1.6, width: 0.95, bottom: -3.95, top: -6.4 },
  /** The forward end of the main deck on the centreline, and the stem post's head (it curls aft over the bow). */
  bowDeck: 9.35,
  stem: { z: 10.35, top: 5.35 },
  mast: { z: 0.35, radius: 0.19, height: 11.7 },
  yard: { height: 10.65, half: 5.35, radius: 0.13 },
  /** The square sail hung from the yard: its top and foot above the deck, half-widths, and where it hangs (z, before the mast). */
  sail: { top: 10.5, foot: 3.35, halfTop: 4.95, halfFoot: 4.6, z: 0.66 },
  /** Eight oars a side through ports in the bulwark; rowers sit on deck benches facing aft. */
  oars: { count: 8, z0: -3.3, dz: 1.18, port: 0.45, length: 6.4, inboard: 1.3 },
  /** The prow lantern, hung from the stem's curl: the Veilstones sit in a ring round its foot. */
  lantern: { x: 0, y: 3.55, z: 9.72 },
  /** Where Kael stands to read the stones (feet), facing the bow. */
  prowStand: { x: 0, z: 8.72 },
  /** Cargo on the centreline (lashed stacks): x, z centre, width (x), depth (z), height. */
  cargo: [
    { x: 0.42, z: -1.85, w: 1.1, d: 1.9, h: 1.05 },
    { x: -0.55, z: 2.25, w: 0.95, d: 1.5, h: 0.9 },
    { x: 0.0, z: -4.9, w: 1.3, d: 1.1, h: 0.75 },
  ],
} as const;

export type ShipPoint = readonly [number, number, number];

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const L = FARSHORE.length, B = FARSHORE.beam;

/** Position along the hull, 0 at the stern post and 1 at the stem (at the waterline). */
export const hullU = (z: number) => (z + L / 2) / L;

/** Half the beam at a station (u: 0 stern, 1 bow), at the widest part of the section. */
export function halfBeamAt(u: number) {
  const um = hullU(FARSHORE.widest);
  if (u >= um) {
    const f = Math.min(1, (u - um) / (1 - um));
    return (B / 2) * Math.pow(Math.max(0, 1 - Math.pow(f, 2.15)), 0.6);
  }
  const f = Math.min(1, (um - u) / um);
  // A fuller stern that closes on a narrow transom under the castle.
  return (B / 2) * (0.2 + 0.8 * Math.pow(Math.max(0, 1 - Math.pow(f, 2.8)), 0.5));
}

/** The keel line's height at a station: straight amidships, sweeping up into the forefoot and the stern post. */
export function keelAt(u: number) {
  const fore = smooth((u - 0.8) / 0.2), aft = smooth((0.13 - u) / 0.13);
  return FARSHORE.keel + fore * fore * 1.55 + aft * 0.75;
}

/** The sheer (the bulwark's top edge) at a station: it rises gently to the bow and steeply to the castle. */
export function sheerAt(u: number) {
  const base = FARSHORE.deck + FARSHORE.bulwark;
  const bow = smooth((u - 0.66) / 0.34), stern = smooth((0.33 - u) / 0.2);
  return base + bow * bow * 0.95 + stern * (FARSHORE.castle.deck + FARSHORE.bulwark - base);
}

/** The section's half-width at height fraction v (0 keel, 1 sheer) as a share of the station's half-beam: a round bilge, a slight tumblehome. */
export function sectionAt(v: number) {
  const bilge = Math.sin((Math.PI / 2) * Math.min(1, v / 0.62));
  const tumble = 1 - smooth((v - 0.82) / 0.18) * 0.04;
  return Math.pow(Math.max(0, bilge), 0.62) * tumble;
}

/** How far the hull's ends rake out with height (z added at fraction v of the side): the stem leans forward, the stern post aft. */
export function rakeAt(u: number, v: number) {
  const bow = smooth((u - 0.86) / 0.14), stern = smooth((0.1 - u) / 0.1);
  return bow * Math.pow(v, 1.4) * 1.05 - stern * v * 0.55;
}

/** A point on the hull's outer skin: station u, height fraction v, side (+1 starboard, -1 port). */
export function hullPoint(u: number, v: number, side = 1): [number, number, number] {
  const keel = keelAt(u), sheer = sheerAt(u);
  const y = keel + (sheer - keel) * v;
  const x = side * halfBeamAt(u) * sectionAt(v);
  const z = -L / 2 + u * L + rakeAt(u, v);
  return [x, y, z];
}

/** The hull's inner half-width at a height and z (for keeping cameras, crew and cargo inside or outside). */
export function halfWidthAt(z: number, y: number) {
  const u = Math.min(1, Math.max(0, hullU(z)));
  const keel = keelAt(u), sheer = sheerAt(u);
  if (y < keel || y > sheer + 0.05) return 0;
  return halfBeamAt(u) * sectionAt((y - keel) / Math.max(0.01, sheer - keel));
}

/** The deck's height under a point (the castle deck aft, the stair between). */
export function deckHeightAt(x: number, z: number) {
  const c = FARSHORE.castle, s = FARSHORE.stairs;
  if (z <= c.to) return c.deck;
  if (Math.abs(x - s.x) <= s.width / 2 && z < s.bottom) return FARSHORE.deck + ((s.bottom - z) / (s.bottom - s.top)) * (c.deck - FARSHORE.deck);
  return FARSHORE.deck;
}

/** Oar k (0 aft .. 7 forward) on a side: its port (the pivot) in the bulwark. */
export function oarPort(k: number, side: number): [number, number, number] {
  const o = FARSHORE.oars;
  const z = o.z0 + k * o.dz;
  const y = FARSHORE.deck + o.port;
  return [side * (halfWidthAt(z, y) - 0.06), y, z];
}

/** Where the prow lantern hangs (ship-local). */
export const lanternAt = (): ShipPoint => [FARSHORE.lantern.x, FARSHORE.lantern.y, FARSHORE.lantern.z];

/** The eight Veilstone sockets round the lantern's foot, in story order (k = 0..7), ship-local. */
export function stoneSocket(k: number): [number, number, number] {
  const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
  return [FARSHORE.lantern.x + Math.sin(a) * 0.2, FARSHORE.lantern.y - 0.27, FARSHORE.lantern.z - Math.cos(a) * 0.2];
}
