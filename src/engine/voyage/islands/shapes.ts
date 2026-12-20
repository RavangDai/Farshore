// The islands' geometry, pure (no Babylon), so the tests can build and check
// it: smooth noise, the terrain's polar grid with its cliffs, terraces and
// inlets, round-arched arcades, lantern towers, lumps and horns.

import { Geo, type V3 } from "../../ships/geo.ts";

// ------------------------------------------------------------------ noise --

const hash = (x: number, z: number, seed: number) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Smooth value noise, 0 - 1. */
export function noise2(x: number, z: number, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed), c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/** Fractal noise, roughly 0 - 1. */
export function fbm(x: number, z: number, seed = 0, octaves = 4) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x * f, z * f, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

// ---------------------------------------------------------------- terrain --

export type TerrainShape = {
  /** Shore radius (m) and the height of the land (m). */
  radius: number;
  height: number;
  seed: number;
  /** Height 0 - 1 for a normalized distance s (0 centre, 1 shore) and angle a. */
  profile: (s: number, a: number, n: number) => number;
  /** How ragged the coast is (0 round - 0.5 very), and the island's aspect (x, z stretch). */
  ragged?: number;
  aspect?: readonly [number, number];
  /** The ground's bumpiness as a share of the height (default 0.12). */
  roughness?: number;
  /** An inlet cut into the coast at angle `at` (radians, 0 = +z), half-width in radians, depth 0 - 1. */
  inlet?: { at: number; width: number; depth: number };
  /** The highest the ground may stand at (x, z), island-local: cuts a corridor for a cave's tunnel. */
  carve?: (x: number, z: number) => number;
  rings?: number;
  segments?: number;
};

/** The shore radius at angle a (with the inlet), shared by the mesh and the sea's surf. */
export function shoreAt(t: TerrainShape, a: number) {
  const r = t.ragged ?? 0.22;
  let k = 1 + (fbm(Math.cos(a) * 2.2 + 7, Math.sin(a) * 2.2 + 3, t.seed, 3) - 0.5) * 2 * r;
  if (t.inlet) {
    let d = Math.abs(a - t.inlet.at) % (Math.PI * 2);
    if (d > Math.PI) d = Math.PI * 2 - d;
    k *= 1 - t.inlet.depth * Math.exp(-Math.pow(d / t.inlet.width, 4));
  }
  return t.radius * k;
}

/**
 * An island's ground: a polar grid from the summit to a shelf under the sea.
 * Heights come from the profile (cliffs, terraces, spires) plus fractal noise;
 * the coast is ragged, and a little beyond it the ground drops to -14 m.
 */
/**
 * The ground's height at radius fraction `s` (1 = the shore line) and angle `a`, with noise `n`. The
 * profile shapes the land; toward the shore the ground is pulled down hard (COAST_DROP over the last
 * 7%), so cliffs and slopes run straight into the sea instead of ending on a flat apron at the water;
 * past the shore it falls away to the sea bed.
 */
export function heightAt(t: TerrainShape, s: number, a: number, n: number) {
  if (s > 1) return -COAST_DROP - (14 - COAST_DROP) * Math.min(1, (s - 1) / 0.2);
  // The surface noise fades out at the coast, so the land meets the water's edge without a step.
  const land = t.height * Math.max(0, t.profile(s, a, n)) + (n - 0.5) * t.height * (t.roughness ?? 0.12) * (1 - s * 0.6) * (1 - smoothstep(0.85, 1, s));
  return land - COAST_DROP * smoothstep(0.93, 1, s);
}
const COAST_DROP = 6;

export const HORIZON_ATTRIBUTE = "fsHorizon";

export type TerrainRelief = { tile: Uint8Array; mean: number; detail: 1 | 2 };

function reliefHeight(relief: TerrainRelief, x: number, z: number) {
  const u = x * (64 / 27), v = z * (64 / 27);
  const i = Math.floor(u), j = Math.floor(v);
  const a = u - i, b = v - j;
  const { tile, mean } = relief;
  const k = (j & 63) * 64, l = ((j + 1) & 63) * 64;
  const left = i & 63, right = (i + 1) & 63;
  const top = tile[k + left] * (1 - a) + tile[k + right] * a;
  const bottom = tile[l + left] * (1 - a) + tile[l + right] * a;
  return (top * (1 - b) + bottom * b - mean) / 255;
}

export function terrain(geo: Geo, t: TerrainShape, relief?: TerrainRelief, horizon?: number[]) {
  const fine = relief?.detail === 2;
  const rings = t.rings ?? (fine ? 54 : 44), segs = t.segments ?? (fine ? 112 : 96);
  const [ax, az] = t.aspect ?? [1, 1];
  const base = geo.positions.length / 3;
  for (let i = 0; i <= rings; i++) {
    const s = Math.pow(i / rings, 0.85) * 1.22;
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      const R = shoreAt(t, a);
      const x = Math.sin(a) * R * s * ax, z = Math.cos(a) * R * s * az;
      let h = heightAt(t, s, a, fbm(x / 38, z / 38, t.seed, 5));
      if (relief && s < 0.94) {
        const strength = Math.min(2.4, t.height * 0.035) * (fine ? 1 : 0.65);
        h += reliefHeight(relief, x, z) * strength * (1 - smoothstep(0.8, 0.94, s));
      }
      const y = t.carve ? Math.min(h, t.carve(x, z)) : h;
      geo.vertex(x, y, z, j / segs, s, 0, 1, 0);
    }
  }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < segs; j++) {
      const a = base + i * (segs + 1) + j, b = a + 1, c = a + segs + 1, d = c + 1;
      geo.quad(a, b, d, c);
    }
  if (horizon) {
    const p = geo.positions;
    const directions = [[-1, -2], [-1, 0], [-1, 2], [0, -2], [0, 2], [1, -2], [1, 0], [1, 2]];
    for (let i = 0; i <= rings; i++) for (let j = 0; j <= segs; j++) {
      const a = (base + i * (segs + 1) + j) * 3;
      let occlusion = 0;
      for (const [di, dj] of directions) {
        const ring = Math.max(0, Math.min(rings, i + di));
        const spoke = (j + dj + segs) % segs;
        const b = (base + ring * (segs + 1) + spoke) * 3;
        const run = Math.hypot(p[b] - p[a], p[b + 2] - p[a + 2]);
        occlusion += smoothstep(0.05, 1.5, (p[b + 1] - p[a + 1]) / Math.max(0.25, run));
      }
      horizon.push(1 - occlusion * 0.045);
    }
  }
}

export const smoothstep = (a: number, b: number, x: number) => {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Profiles: cliffs round a plateau, terraces, a peak. */
export const PROFILES = {
  plateau: (edge = 0.86) => (s: number, _a: number, n: number) => smoothstep(1.0, edge, s) * (0.82 + 0.3 * n),
  terraces: (steps = 4) => (s: number, _a: number, n: number) => {
    const h = Math.pow(Math.max(0, 1 - s * s), 0.8) * steps;
    const k = Math.floor(h), f = h - k;
    return (k + smoothstep(0.72, 0.95, f)) / steps * (0.9 + 0.2 * n);
  },
  peak: (sharp = 2) => (s: number, _a: number, n: number) => Math.pow(Math.max(0, 1 - s), sharp) * (0.75 + 0.5 * n),
  crag: () => (s: number, a: number, n: number) => smoothstep(1.0, 0.7, s) * (0.6 + 0.4 * Math.pow(Math.max(0, Math.cos(a * 1.5 + 0.4)), 2)) * (0.8 + 0.45 * n),
  /** A sea stack: sheer sides from the water, tapering to a ragged crown that leans to one side. */
  spire: () => (s: number, a: number, n: number) => smoothstep(1.0, 0.8, s) * (0.55 + 0.45 * Math.pow(Math.max(0, 1 - s), 0.6)) * (0.8 + 0.25 * Math.cos(a - 0.7) + 0.3 * n),
};

// ------------------------------------------------------- placement helpers --

/** Rotate (yaw about y), scale and move everything added to `geo` since vertex index `from`. */
export function place(geo: Geo, from: number, x: number, y: number, z: number, yaw = 0, scale = 1) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = geo.positions, N = geo.normals;
  for (let i = from * 3; i < P.length; i += 3) {
    const px = P[i] * scale, py = P[i + 1] * scale, pz = P[i + 2] * scale;
    P[i] = px * c + pz * s + x;
    P[i + 1] = py + y;
    P[i + 2] = -px * s + pz * c + z;
    const nx = N[i], nz = N[i + 2];
    N[i] = nx * c + nz * s;
    N[i + 2] = -nx * s + nz * c;
  }
}

export const mark = (geo: Geo) => geo.positions.length / 3;

/**
 * A wall of round-arched bays along local x (centred), `bays` wide in all,
 * open below the arches: piers, the arch rings' soffits, the spandrels up to a
 * flat top, front and back. Thickness along z.
 */
export function arcade(geo: Geo, length: number, bays: number, height: number, thick: number, spring = 0.55, steps = 10) {
  const bay = length / bays, hb = bay / 2, pier = bay * 0.16, r = hb - pier / 2;
  // The arch's crown stays below the top, whatever the proportions asked for.
  const ys = Math.max(0.5, Math.min(height * spring, height - r * 1.12));
  const H2 = height - ys;
  // Sample angles, with the two that pass exactly through the bay's top corners.
  const corner = Math.atan2(H2, hb);
  const angles: number[] = [];
  for (let k = 0; k <= steps; k++) angles.push((k / steps) * Math.PI);
  angles.push(corner, Math.PI - corner);
  angles.sort((x, y) => x - y);
  const n = angles.length - 1;
  for (let b = 0; b < bays; b++) {
    const cx = -length / 2 + hb + b * bay;
    // Piers either side (shared ones overlap harmlessly).
    for (const sx of [-1, 1]) geo.box(cx + sx * (hb - pier / 4), ys / 2, 0, pier / 2, ys, thick, 0, 0.25);
    // Spandrels, front and back: from the arch out along each ray to the bay's sides or the top.
    for (const fz of [-1, 1]) {
      const z = (fz * thick) / 2;
      const o = mark(geo);
      for (const a of angles) {
        const dx = Math.cos(a), dy = Math.sin(a);
        const tx = Math.abs(dx) > 1e-6 ? hb / Math.abs(dx) : 1e9, ty = H2 / Math.max(1e-6, dy);
        const t = Math.min(tx, ty);
        geo.vertex(cx + dx * r, ys + dy * r, z, a / Math.PI, 0, 0, 0, fz);
        geo.vertex(cx + dx * t, ys + dy * t, z, a / Math.PI, 1, 0, 0, fz);
      }
      for (let k = 0; k < n; k++) {
        const q = o + k * 2;
        if (fz > 0) geo.quad(q, q + 2, q + 3, q + 1);
        else geo.quad(q, q + 1, q + 3, q + 2);
      }
    }
    // The soffit under the arch.
    const o = mark(geo);
    for (const a of angles) {
      const ix = cx + Math.cos(a) * r, iy = ys + Math.sin(a) * r;
      geo.vertex(ix, iy, -thick / 2, a / Math.PI, 0, -Math.cos(a), -Math.sin(a), 0);
      geo.vertex(ix, iy, thick / 2, a / Math.PI, 1, -Math.cos(a), -Math.sin(a), 0);
    }
    for (let k = 0; k < n; k++) {
      const q = o + k * 2;
      geo.quad(q, q + 2, q + 3, q + 1);
    }
  }
  // A coping along the top.
  geo.box(0, height + 0.35, 0, length + 0.6, 0.7, thick + 0.5, 0, 0.25);
}

/** A round tower with a lantern room and a pointed roof: the stone part into `stone`, the roof into `roof`, the lit room into `lamp`. */
export function tower(stone: Geo, roof: Geo, lamp: Geo, r: number, h: number) {
  stone.lathe([[r * 1.25, -2], [r * 1.18, 0], [r, h * 0.12], [r * 0.92, h], [r * 1.22, h + 0.4], [r * 1.22, h + 1.6], [r * 0.95, h + 1.7]], 20, 0, 0, 0, 0.25);
  lamp.lathe([[r * 0.7, h + 1.6], [r * 0.7, h + 1.6 + r * 1.1]], 12, 0, 0, 0, 1);
  roof.lathe([[r * 1.05, h + 1.6 + r * 1.1], [r * 0.9, h + 1.9 + r * 1.1], [0.05, h + 1.9 + r * 2.6]], 12, 0, 0, 0, 0.5);
  // Posts round the lantern room.
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    roof.box(Math.sin(a) * r * 0.72, h + 1.6 + r * 0.55, Math.cos(a) * r * 0.72, 0.25, r * 1.1, 0.25, a, 0.5);
  }
}

/** A sphere-ish lump (for canopies, blossom clumps, crystals' bases). */
export function lump(geo: Geo, x: number, y: number, z: number, r: number, squash = 1, segs = 8, seed = 0) {
  const o = mark(geo);
  const prof: [number, number][] = [];
  for (let i = 0; i <= 5; i++) {
    const a = -Math.PI / 2 + (i / 5) * Math.PI;
    prof.push([Math.max(0.001, Math.cos(a)), Math.sin(a) * squash]);
  }
  geo.lathe(prof, segs, 0, 0, 0, 0.5);
  const P = geo.positions;
  for (let i = o * 3; i < P.length; i += 3) {
    const j = 0.82 + 0.36 * noise2(P[i] * 3 + seed, P[i + 2] * 3 + P[i + 1] * 2, seed);
    P[i] = P[i] * r * j + x;
    P[i + 1] = P[i + 1] * r * j + y;
    P[i + 2] = P[i + 2] * r * j + z;
  }
}

/** A tapering, curving tube along `path` (radii from `r0` at the start to `r1`). */
export function horn(geo: Geo, path: readonly V3[], r0: number, r1: number, sides = 8) {
  const radii = path.map((_, i) => r0 + (r1 - r0) * (i / (path.length - 1)));
  geo.tube(path, radii, sides, 0.2, true);
}

/** The ground's height at island-local (x, z), from the same formula as the mesh (to stand things on it). */
export function terrainHeight(t: TerrainShape, x: number, z: number) {
  const [ax, az] = t.aspect ?? [1, 1];
  const lx = x / ax, lz = z / az;
  const a = (Math.atan2(lx, lz) + Math.PI * 2) % (Math.PI * 2);
  const R = shoreAt(t, a);
  const s = Math.hypot(lx, lz) / R;
  const h = heightAt(t, s, a, fbm(x / 38, z / 38, t.seed, 5));
  return t.carve ? Math.min(h, t.carve(x, z)) : h;
}

/** Tilt everything since `from` about the origin: `rx` about x, then `rz` about z (normals are recomputed later). */
export function tilt(geo: Geo, from: number, rx: number, rz: number) {
  const cx = Math.cos(rx), sx = Math.sin(rx), cz = Math.cos(rz), sz = Math.sin(rz);
  const P = geo.positions;
  for (let i = from * 3; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    const y1 = y * cx - z * sx, z1 = y * sx + z * cx;
    P[i] = x * cz - y1 * sz;
    P[i + 1] = x * sz + y1 * cz;
    P[i + 2] = z1;
  }
}

/** A six-sided crystal with a pointed top, leaning, standing at (x, y, z). */
export function crystal(geo: Geo, x: number, y: number, z: number, h: number, r: number, rx = 0, rz = 0) {
  const o = mark(geo);
  geo.lathe([[r * 0.8, -h * 0.1], [r, h * 0.15], [r * 0.9, h * 0.78], [0.02, h]], 6, 0, 0, 0, 1);
  tilt(geo, o, rx, rz);
  place(geo, o, x, y, z);
}

/**
 * A cliff face `W` wide and `H` tall with an arched mouth (`w` wide, `h` tall,
 * from the waterline) running `depth` back into the rock: the face (front and
 * its outer edges), and the tunnel's walls and roof facing in. The back of the
 * tunnel is left open for a glowing cap.
 */
export function portal(geo: Geo, W: number, H: number, w: number, h: number, depth: number, steps = 16, round = false) {
  const corner = Math.atan2(H, W / 2);
  const angles: number[] = [];
  for (let k = 0; k <= steps; k++) angles.push((k / steps) * Math.PI);
  if (!round) angles.push(corner, Math.PI - corner);
  angles.sort((a, b) => a - b);
  const n = angles.length - 1;
  const o = mark(geo);
  for (const a of angles) {
    const dx = Math.cos(a), dy = Math.sin(a);
    const ex = (w / 2) * dx, ey = h * dy;
    const tx = Math.abs(dx) > 1e-6 ? W / 2 / Math.abs(dx) : 1e9, ty = H / Math.max(1e-6, dy);
    const t = Math.min(tx, ty);
    geo.vertex(ex, ey, 0, a / Math.PI, 0);
    // Round: the outer edge is an arch too (half an ellipse W wide, H tall), so its top meets a slope.
    if (round) geo.vertex((W / 2) * dx, H * dy, 0, a / Math.PI, 1);
    else geo.vertex(dx * t, dy * t, 0, a / Math.PI, 1);
  }
  for (let k = 0; k < n; k++) {
    const q = o + k * 2;
    geo.quad(q, q + 2, q + 3, q + 1);
  }
  // The tunnel: the mouth's curve carried back (narrowing a little), facing in.
  const rings = 6, t0 = mark(geo);
  for (let i = 0; i <= rings; i++) {
    const f = i / rings, k = 1 - 0.25 * f;
    for (const a of angles) geo.vertex((w / 2) * k * Math.cos(a), h * k * Math.sin(a), -depth * f, a / Math.PI, f);
  }
  for (let i = 0; i < rings; i++)
    for (let k = 0; k < n; k++) {
      const a = t0 + i * (n + 1) + k, b = a + 1, c = a + n + 2, d = a + n + 1;
      geo.quad(a, d, c, b);
    }
  // Its outside, facing out a little beyond the walls: where the hill over it is cut low, rock shows, not the way in.
  const t1 = mark(geo);
  for (let i = 0; i <= rings; i++) {
    const f = i / rings, k = 1 - 0.25 * f;
    for (const a of angles) geo.vertex((w / 2 + 0.8) * k * Math.cos(a), (h + 0.8) * k * Math.sin(a), -depth * f, a / Math.PI, f);
  }
  for (let i = 0; i < rings; i++)
    for (let k = 0; k < n; k++) {
      const a = t1 + i * (n + 1) + k, b = a + 1, c = a + n + 2, d = a + n + 1;
      geo.quad(a, b, c, d);
    }
}

/** The whirlpool's funnel: a disc of `R` sinking to `depth` at the centre, its rim level with the sea. */
export function funnel(geo: Geo, R: number, depth: number, rings = 18, segs = 64) {
  const o = mark(geo);
  for (let i = 0; i <= rings; i++) {
    const f = i / rings, r = R * (0.03 + 1.12 * Math.pow(f, 0.7));
    const y = r > R ? 0.25 : -depth * Math.pow(1 - r / R, 1.8) + 0.25 * (r / R);
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      geo.vertex(Math.sin(a) * r, y, Math.cos(a) * r, 0.5 + (Math.sin(a) * r) / (2.3 * R), 0.5 + (Math.cos(a) * r) / (2.3 * R));
    }
  }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < segs; j++) {
      const a = o + i * (segs + 1) + j, b = a + 1, c = a + segs + 1, d = c + 1;
      geo.quad(a, b, d, c);
    }
}
