// What the sea has broken up: the hulls in the Driftwreck, and the timbers and
// lashed rafts adrift between them. Built from the Farshore's own parts (clinker
// strakes on sawn ribs, rope laid round spars) and drawn with her materials, so
// a wreck is a ship like hers that did not get home. Plain geometry, seeded: the
// same wreck every time.

import { Geo, type V3 } from "../ships/geo.ts";
import { ROPE_LAY } from "../ships/cordage.ts";
import { mark, place, tilt } from "./islands/shapes.ts";

function seeded(seed: number) {
  let a = (Math.abs(Math.round(seed)) % 2147483646) + 1;
  return () => ((a = (a * 16807) % 2147483647) / 2147483647);
}

/** An accumulator for timbers (the grain along each) or for rope. */
export function woodGeo() {
  const geo = new Geo();
  geo.grain = true;
  return geo;
}
export function ropeGeo() {
  const geo = new Geo();
  geo.lay = ROPE_LAY;
  return geo;
}

const DEPTH = 3.4, STRAKES = 9;
/** Half her beam at a station (0 stern - 1 stem). */
const halfBeam = (f: number) => 3.5 * Math.pow(Math.max(0.02, Math.sin(Math.PI * (0.06 + 0.88 * f))), 0.62);

/**
 * A wreck: keel, stem and stern posts, sawn ribs snapped off at different
 * heights, the strakes that still hold to them with their broken ends, a few
 * deck beams and the stump of the mast. `timber` takes the frames, `planking`
 * the strakes (its planks run with u, as the ship's hull texture does).
 */
export function wreck(timber: Geo, planking: Geo, x: number, z: number, yaw: number, roll: number, len: number) {
  const from = mark(timber), fromPlanks = mark(planking);
  const rnd = seeded(x * 131 + z * 17 + len * 7);
  const at = (f: number) => -len / 2 + f * len;
  // The keel lifts toward both ends.
  const keel = (f: number) => 0.9 * Math.pow(Math.abs(f - 0.5) * 2, 3);
  const point = (side: number, f: number, u: number, out = 0): V3 => {
    const a = u * 1.42, w = halfBeam(f) + out;
    return [side * w * Math.sin(a), keel(f) + (DEPTH + out - keel(f) * 0.5) * (1 - Math.cos(a)) * 1.12, at(f)];
  };
  timber.tube(Array.from({ length: 13 }, (_, k) => [0, keel(k / 12) - 0.1, at(k / 12)] as V3), 0.21, 4, 1, true);
  // The stem still stands, its scroll gone; the stern post is snapped.
  timber.tube([[0, keel(1) - 0.1, at(1)], [0, keel(1) + 1.6, at(1) + 0.75], [0, keel(1) + 3.4, at(1) + 1.2], [0.05, keel(1) + 4.7, at(1) + 1.25]], [0.21, 0.19, 0.16, 0.08], 6, 1, true);
  timber.tube([[0, keel(0) - 0.1, at(0)], [0, keel(0) + 1.5, at(0) - 0.4], [0.03, keel(0) + 2.5, at(0) - 0.55]], [0.2, 0.17, 0.09], 6, 1, true);

  const ribs = Math.round(len / 0.95), standing = [new Float32Array(ribs), new Float32Array(ribs)];
  // Where she struck: a bite out of one side.
  const bite = 0.25 + rnd() * 0.5, struck = rnd() < 0.5 ? 0 : 1;
  for (let i = 0; i < ribs; i++) for (const s of [0, 1]) {
    const f = 0.05 + (i / (ribs - 1)) * 0.9, side = s ? 1 : -1;
    const lost = s === struck ? Math.exp(-(((f - bite) / 0.13) ** 2)) * 0.75 : 0;
    const top = (standing[s][i] = Math.max(0.22, Math.min(1.12, 0.72 + rnd() * 0.5 - lost)));
    if (rnd() < 0.08) continue;
    const n = 7, lean = (rnd() - 0.5) * 0.18;
    const path = Array.from({ length: n + 1 }, (_, k) => {
      const p = point(side, f, (k / n) * top, -0.09);
      return [p[0], p[1], p[2] + lean * (k / n) ** 2] as V3;
    });
    timber.tube(path, path.map((_, k) => (k === n ? 0.035 : 0.115 - 0.03 * (k / n))), 4, 1, false);
  }

  // The strakes: long ones low down, less and less of them above, each run ending in splinters.
  const board = (side: number, s: number, a: number, b: number) => {
    const u0 = (s + 0.02) / STRAKES, u1 = (s + 0.98) / STRAKES, cols = Math.max(2, Math.round(((b - a) * len) / 0.9));
    const v0 = ((s * 5 + (side > 0 ? 0 : 6)) % 13) / 13 - 40 / 1024, shift = rnd(), width = 0.42;
    const slip = [(rnd() - 0.5) * 0.09, (rnd() - 0.5) * 0.09, (rnd() - 0.5) * 0.09, (rnd() - 0.5) * 0.09];
    for (const face of [1, -1]) {
      const o = planking.count;
      for (let c = 0; c <= cols; c++) for (const r of [0, 1]) {
        // The ends break on a slant, further along one edge of the board than the other.
        const f = a + ((b - a) * c) / cols + (c === 0 ? slip[r] : c === cols ? slip[2 + r] : 0);
        const p = point(side, Math.min(0.985, Math.max(0.015, f)), r ? u1 : u0, 0.02 + (r ? 0 : 0.035) - (face < 0 ? 0.045 : 0));
        const k = planking.vertex(p[0], p[1], p[2], (f * len) / 3.2 + shift, v0 + (0.08 + 0.84 * r) / 13);
        planking.setEdge(k, f * len, r * width, len, width);
      }
      for (let c = 0; c < cols; c++) {
        const k = o + c * 2;
        if ((side > 0) === (face > 0)) planking.quad(k, k + 2, k + 3, k + 1);
        else planking.quad(k, k + 1, k + 3, k + 2);
      }
    }
  };
  for (const s of [0, 1]) for (let k = 0; k < STRAKES; k++) {
    let f = 0.02 + rnd() * 0.05 * k;
    while (f < 0.95) {
      const long = (0.16 + rnd() * 0.42) * (1 - k * 0.055), end = Math.min(0.98, f + long);
      // A board holds only as high as the ribs under it stand.
      let a = f, b = f;
      for (let g = f; g <= end; g += 0.02) {
        const rib = Math.min(ribs - 1, Math.max(0, Math.round(((g - 0.05) / 0.9) * (ribs - 1))));
        if (standing[s][rib] * STRAKES < k + 0.7) break;
        b = g;
      }
      if (b - a > 0.05 && rnd() > 0.05 + k * 0.045) board(s ? 1 : -1, k, a, b);
      a = b;
      f = end + 0.01 + rnd() * 0.05 * (1 + k * 0.5);
    }
  }

  // Deck beams, one fallen in, and the mast broken off a man's height above them.
  for (let i = 0; i < 6; i++) {
    const f = 0.16 + i * 0.13, w = halfBeam(f) * 0.9, y = 1.9 + keel(f);
    if (rnd() < 0.3) continue;
    const drop = rnd() < 0.35 ? 1.3 : 0;
    timber.tube([[-w, y - drop, at(f)], [0, y + 0.08 - drop * 0.5, at(f)], [w, y, at(f)]], 0.1, 4, 1, true);
  }
  const step = at(0.54), height = 4.2 + rnd() * 4.5;
  timber.tube([[0, 0, step], [0.12, height * 0.6, step - 0.35], [0.26, height, step - 0.75], [0.3, height + 0.7, step - 0.8]], [0.27, 0.24, 0.2, 0.03], 8, 1, false);
  // Its upper part lies across her, still hanging by a shroud.
  timber.tube([[-1.2, 2.1, step + 1.6], [2.3, 3.2, step + 4.2], [5.4, 3.7, step + 6.4]], [0.2, 0.17, 0.1], 7, 1, true);

  for (const [g, o] of [[timber, from], [planking, fromPlanks]] as const) {
    tilt(g, o, 0.12, roll);
    place(g, o, x, -1.2, z, yaw);
  }
}

/** One plank, sawn at one end and broken at the other. */
export function plank(wood: Geo, x: number, y: number, z: number, width: number, thick: number, long: number, yaw: number, seed: number) {
  const rnd = seeded(seed), teeth = 5, o = wood.count, c = Math.cos(yaw), s = Math.sin(yaw), cu = rnd(), cv = rnd();
  const end = Array.from({ length: teeth + 1 }, (_, i) => long / 2 - rnd() * 0.34 * Math.min(1, long) - (i % 2 ? 0.1 : 0));
  const put = (px: number, py: number, pz: number, u: number, v: number) => wood.vertex(x + px * c + pz * s, y + py, z - px * s + pz * c, cu + u, cv + v);
  for (const up of [1, -1]) {
    const base = wood.count;
    for (let i = 0; i <= teeth; i++) {
      const px = (i / teeth - 0.5) * width;
      put(px, (up * thick) / 2, -long / 2, px, 0);
      put(px, (up * thick) / 2, end[i], px, end[i] + long / 2);
    }
    for (let i = 0; i < teeth; i++) {
      const k = base + i * 2;
      if (up > 0) wood.quad(k, k + 1, k + 3, k + 2);
      else wood.quad(k, k + 2, k + 3, k + 1);
    }
  }
  // Its edges, the sawn end and the splintered one.
  const edge = (points: [number, number][]) => {
    for (let i = 0; i + 1 < points.length; i++) {
      const [ax, az] = points[i], [bx, bz] = points[i + 1], d = Math.hypot(bx - ax, bz - az);
      const k = put(ax, -thick / 2, az, 0, 0);
      put(bx, -thick / 2, bz, 0, d);
      put(bx, thick / 2, bz, thick, d);
      put(ax, thick / 2, az, thick, 0);
      wood.quad(k, k + 1, k + 2, k + 3);
    }
  };
  edge([[-width / 2, -long / 2], [width / 2, -long / 2], ...end.map((e, i) => [(i / teeth - 0.5) * width, e] as [number, number]).reverse(), [-width / 2, -long / 2]]);
  return o;
}

/**
 * A raft someone made of a wreck's spars: seven logs of uneven length, two
 * cross pieces, every crossing lashed, planks nailed on for a deck and a stump
 * of a mast stayed fore and aft.
 */
export function raft(wood: Geo, rope: Geo, seed: number) {
  const rnd = seeded(seed), logs = 7, gap = 0.33, across = ((logs - 1) * gap) / 2;
  for (let i = 0; i < logs; i++) {
    const x = i * gap - across, r = 0.14 + rnd() * 0.035, a = -1.75 - rnd() * 0.5, b = 1.7 + rnd() * 0.6, bend = (rnd() - 0.5) * 0.06;
    wood.tube([[x, 0, a], [x + bend, 0.02, a * 0.3], [x + bend, 0.02, b * 0.4], [x, 0, b]], [r * 0.86, r, r, r * 0.9], 9, 1.2, true);
  }
  for (const z of [-1.15, 1.15]) {
    wood.tube([[-across - 0.35, 0.24, z], [0, 0.25, z + 0.03], [across + 0.35, 0.24, z]], 0.085, 8, 1.2, true);
    // The lashing goes round each log and over the cross piece.
    for (let i = 0; i < logs; i++) {
      const x = i * gap - across;
      for (const dz of [-0.09, 0.02, 0.1]) {
        rope.tube(Array.from({ length: 13 }, (_, k) => {
          const t = (k / 12) * Math.PI * 2;
          return [x + Math.sin(t) * 0.17 + dz * 0.35, 0.07 + Math.cos(t) * 0.265, z + dz * Math.cos(t) * 0.9] as V3;
        }), 0.016, 5, 1);
      }
    }
  }
  for (let i = 0; i < 4; i++) plank(wood, (rnd() - 0.5) * 0.12, 0.36, -0.78 + i * 0.46, 0.3, 0.045, 2 * across + 0.2 + rnd() * 0.3, Math.PI / 2 + (rnd() - 0.5) * 0.09, seed + i * 13);
  wood.tube([[0, 0.1, 0.35], [0.05, 1.3, 0.3], [0.12, 2.15, 0.22]], [0.075, 0.065, 0.05], 8, 1.2, true);
  for (const [x, z] of [[-across, -1.6], [across, -1.5], [0, 1.75]]) rope.tube([[0.11, 2.02, 0.23], [(0.11 + x) / 2, 1.02, (0.23 + z) / 2 + 0.05], [x, 0.14, z]], 0.014, 5, 1);
  // Slack line trailing over the side.
  rope.tube([[across, 0.17, 0.4], [across + 0.25, 0.05, 0.62], [across + 0.42, -0.03, 1.1], [across + 0.4, -0.05, 1.7], [across + 0.7, -0.05, 2.3]], 0.016, 5, 1);
}
