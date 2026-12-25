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
  /** The raised foredeck Kael reads the stones from: it starts at `from` (two steps up from the main deck). */
  foredeck: { from: 7.2, deck: 2.3 },
  /** The forward end of the main deck on the centreline, and the stem post's head (it curls aft over the bow). */
  bowDeck: 9.35,
  stem: { z: 10.35, top: 5.35 },
  mast: { z: 0.35, radius: 0.19, height: 11.7 },
  /** The staff above the masthead the pennant flies from. */
  staff: 0.72,
  yard: { height: 10.65, half: 5.35, radius: 0.13 },
  /** The square sail hung from the yard: its top and foot above the deck, half-widths, and where it hangs (z, before the mast). */
  sail: { top: 10.5, foot: 3.35, halfTop: 4.95, halfFoot: 4.6, z: 0.66 },
  /** Eight oars a side through ports in the bulwark; rowers sit on benches inboard of them, facing aft. */
  oars: { count: 8, z0: -3.6, dz: 1.18, port: 0.36, length: 6.4, inboard: 1.3 },
  /**
   * The prow lantern (the foot of its glass), hung on a chain from the stem's curl at Kael's eye height,
   * so it lights his face. The Veilstones sit in a brass ring slung under it at his chest: `drop` below
   * the lantern's foot, `radius` round. The ring turns, bringing the socket of the stone being set to his hand.
   */
  lantern: { x: 0, y: 3.8, z: 9.85 },
  stoneRing: { drop: 0.3, radius: 0.15 },
  /**
   * Where Kael stands to read the stones (feet, on the foredeck), facing the bow, the bulwark at his waist:
   * a step to port of the lantern, so his right hand reaches across to the ring and his left holds the
   * Wayglass clear of it.
   */
  prowStand: { x: -0.3, z: 9.28 },
  /** Lashed cargo stacks clear of the gangway (|x| < 0.85) and the benches: x, z centre, width (x), depth (z), height. */
  cargo: [
    { x: 0.0, z: -5.55, w: 1.5, d: 1.1, h: 0.95 },
    { x: 1.55, z: 5.95, w: 0.95, d: 1.3, h: 0.85 },
    { x: -1.5, z: 6.1, w: 0.9, d: 1.0, h: 0.7 },
  ],
  /** The top of the tarp over the aft stack, above the deck: the cook lashes it down (engine/voyage/crew.ts). */
  tarp: 1.18,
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
  return base + bow * bow * 0.62 + stern * (FARSHORE.castle.deck + FARSHORE.bulwark - base);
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
  const c = FARSHORE.castle, s = FARSHORE.stairs, f = FARSHORE.foredeck;
  if (z <= c.to) return c.deck;
  if (z >= f.from) return f.deck;
  // Two steps up to the foredeck over its last 0.3 m.
  if (z >= f.from - 0.3) return FARSHORE.deck + (z >= f.from - 0.15 ? 2 : 1) * ((f.deck - FARSHORE.deck) / 3);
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

/** The ring's turn (radians about the vertical) that brings socket `k` to the near side, a little to port, by Kael's right hand. */
export const ringTurn = (k: number) => (k * Math.PI) / 4 + Math.PI / 4;

/**
 * Veilstone socket `k` (story order, 0..7), ship-local, with the ring turned by `turn` radians
 * (Babylon's sense: +turn carries +z toward +x). Unturned, socket 0 is nearest Kael, a little to his right.
 */
export function stoneSocket(k: number, turn = 0): [number, number, number] {
  const a = (k / 8) * Math.PI * 2 + Math.PI / 8 - turn;
  const L = FARSHORE.lantern, R = FARSHORE.stoneRing;
  return [L.x + Math.sin(a) * R.radius, L.y - R.drop, L.z - Math.cos(a) * R.radius];
}
