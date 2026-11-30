// The strait's stage: one sea plane seen from a fixed three-quarter camera.
//
// Everything is laid out in the coordinates of the encounter's reference
// painting (1672 x 941, the "stage"). The sea is a true perspective plane:
// a stage point below the horizon maps to a world point (x, z) on the water,
// where x is measured in stage pixels at the ship's line and z is the depth
// from the camera, so a circle on the water is a flattened ellipse that
// narrows toward the horizon. Charybdis, the ship's path, the swell and the
// current all live on that one plane: the water layer (WebGL), the canvas
// layer and the DOM controls each place things with these functions.

import { STRAIT, currentAt } from "../encounters/strait-physics.ts";

export type V = { x: number; y: number };

export const STAGE = { w: 1672, h: 941 } as const;
export const HORIZON = 236;
/** The stage row the projection is calibrated to: one world unit is one stage pixel across here. */
export const SHIP_LINE = 742;
/** Focal length (stage px): sets how flat a circle on the water looks (ry/rx = 0.36 at the ship line). */
export const FOCAL = 1400;
export const CENTRE_X = 836;

/** A stage point on the water to world (x across, z deep). */
export function toWorld(sx: number, sy: number) {
  const rho = (SHIP_LINE - HORIZON) / Math.max(1e-3, sy - HORIZON);
  return { x: CENTRE_X + (sx - CENTRE_X) * rho, z: FOCAL * rho };
}
/** A world point on the water to the stage. */
export function toStage(x: number, z: number): V {
  const rho = z / FOCAL;
  return { x: CENTRE_X + (x - CENTRE_X) / rho, y: HORIZON + (SHIP_LINE - HORIZON) / rho };
}
/** How large something standing on the water at stage row `sy` is drawn, relative to the ship line. */
export const depthScale = (sy: number) => (sy - HORIZON) / (SHIP_LINE - HORIZON);

// ---------------------------------------------------------------------------
// The ship
// ---------------------------------------------------------------------------

/** The ship sprites are cut from the reference; this is the middle of the hull's waterline there. */
export const HULL_ANCHOR: V = { x: 352, y: 772 };
/** The hull's waterline in reference coordinates, stern to bow. */
export const WATERLINE: V[] = [
  { x: 30, y: 836 },
  { x: 160, y: 818 },
  { x: 300, y: 794 },
  { x: 440, y: 757 },
  { x: 560, y: 712 },
  { x: 680, y: 676 },
];
/** The ship's size at the ship line. */
export const SHIP_SCALE = 0.66;

/** Charybdis' eye on the stage: on the ship's own row of water, at the left of the strait. */
export const EYE: V = { x: 70, y: 742 };
/** The ship's course: level across the strait, so its distance from the eye reads directly. */
const HEADING = 0;
export const COURSE: V = { x: Math.cos(HEADING), y: Math.sin(HEADING) };
/** Stage pixels the ship's anchor moves from the eye's grip (0%) to open water (100%): its bow ends under Scylla's crag. */
export const TRAVEL = 525;

const STERN = WATERLINE[0];
/** Where the anchor sits when the stern touches the eye: the moment Charybdis takes the ship. */
export const PATH_START: V = (() => {
  const s = SHIP_SCALE * depthScale(EYE.y);
  return { x: EYE.x + (HULL_ANCHOR.x - STERN.x) * s, y: EYE.y + (HULL_ANCHOR.y - STERN.y) * s };
})();

/** The ship's anchor on the stage at `pos` metres from the eye: escape progress, drawn. */
export function shipAnchor(pos: number): V {
  const k = pos / STRAIT.length;
  return { x: PATH_START.x + COURSE.x * TRAVEL * k, y: PATH_START.y + COURSE.y * TRAVEL * k };
}
/** The inverse: metres from the eye for an anchor's stage x. */
export const posAtAnchorX = (x: number) => ((x - PATH_START.x) / (COURSE.x * TRAVEL)) * STRAIT.length;
export const shipScaleAt = (anchor: V) => SHIP_SCALE * depthScale(anchor.y);

/** A point of the ship (reference coordinates) on the stage, for a ship posed at `anchor` with `scale` and `tilt`. */
export function shipPoint(p: V, anchor: V, scale: number, tilt: number, lift = 0): V {
  const x = (p.x - HULL_ANCHOR.x) * scale, y = (p.y - HULL_ANCHOR.y) * scale;
  const c = Math.cos(tilt), s = Math.sin(tilt);
  return { x: anchor.x + x * c - y * s, y: anchor.y + x * s + y * c - lift };
}

// ---------------------------------------------------------------------------
// The shield lanes, carried with the ship
// ---------------------------------------------------------------------------

/** The raised shield's centre and the three lane heights, in reference coordinates relative to the hull. */
export const SHIELD_REF = { x: 702, lanes: [392, 522, 648] } as const;
export const LANE_NAMES = ["High", "Middle", "Low"] as const;

/** The three guard points beside the bow, on the stage, for a ship at `anchor`. */
export function lanePoints(anchor: V, scale: number): V[] {
  return SHIELD_REF.lanes.map(y => ({ x: anchor.x + (SHIELD_REF.x - HULL_ANCHOR.x) * scale, y: anchor.y + (y - HULL_ANCHOR.y) * scale }));
}

// ---------------------------------------------------------------------------
// Scylla's crag
// ---------------------------------------------------------------------------

/** Where the crag's sea-facing edge runs at stage row `y` (the water shader paints the rock right of it with the same line). */
export const cragEdge = (y: number) =>
  1050 + Math.max(0, 560 - y) * 0.42 + Math.max(0, 230 - y) * 0.9 + Math.sin(y / 37) * 9 + Math.sin(y / 17 + 1.3) * 5 + Math.sin(y / 71 + 0.4) * 12;

// ---------------------------------------------------------------------------
// The swell: the long waves the hull rides. The water shader sums the same waves.
// ---------------------------------------------------------------------------

/** Each swell: direction across the water (world), wavelength (world units), height (stage px at the ship line), speed (units/s). */
export const SWELLS = [
  { dx: 0.92, dz: 0.39, length: 620, height: 7, speed: 70 },
  { dx: -0.35, dz: 0.94, length: 410, height: 5, speed: 55 },
  { dx: 0.6, dz: -0.8, length: 260, height: 3, speed: 46 },
] as const;

/** How far Charybdis flattens the swell (it is all current near her). */
const calm = (x: number, z: number) => {
  const eye = toWorld(EYE.x, EYE.y);
  const d = Math.hypot(x - eye.x, z - eye.z);
  return 0.35 + 0.65 * Math.min(1, d / 520);
};

/** Height of the sea at a world point and time (s): positive is up (stage px). */
export function swellAt(x: number, z: number, t: number) {
  let h = 0;
  for (const w of SWELLS) {
    const k = (Math.PI * 2) / w.length;
    h += w.height * Math.sin(k * (w.dx * x + w.dz * z - w.speed * t));
  }
  return h * calm(x, z);
}

// ---------------------------------------------------------------------------
// Charybdis' current, drawn: the same field the ship feels, swirled
// ---------------------------------------------------------------------------

/** World units per metre along the ship's course, at the ship line. */
export const UNITS_PER_METRE = TRAVEL / STRAIT.length;

/**
 * The water's motion at a world point (units/s): the inward flow the ship
 * feels (`currentAt`), plus the swirl that turns it into a whirlpool. The
 * swirl is drawn only; the ship's keel holds its course through it.
 */
const EYE_WORLD = toWorld(EYE.x, EYE.y);

export function flowAt(x: number, z: number, strength: number) {
  const dx = x - EYE_WORLD.x, dz = z - EYE_WORLD.z;
  const d = Math.max(1, Math.hypot(dx, dz));
  // Distance from the eye in metres, measured as the ship's path measures it.
  const metres = d / UNITS_PER_METRE;
  const inward = -currentAt(metres, strength) * UNITS_PER_METRE;
  const swirl = strength * 9000 / (d + 140);
  return { x: (-dx / d) * inward + (dz / d) * swirl, z: (-dz / d) * inward - (dx / d) * swirl };
}
