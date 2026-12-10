// The shape of an island, independent of any renderer.
//
// A TerrainSpec (a noisy island outline, gradient noise, hills, plateaus,
// ridges, cuts and paths) is evaluated once onto a 1 m grid. Everything else
// reads that grid: the Babylon mesh and its physics collider, the splat
// weights the terrain shader blends (sand, meadow, trail, rock), vegetation
// placement, footstep surfaces, the water-depth check and the map. It is
// pure TypeScript, seeded, and allocation-free after construction, so the
// same island comes out of Node tests and the browser.

import type { SurfaceLayer, TerrainFeature, TerrainPath, TerrainSpec, Vec2 } from "../../../world/types.ts";

/** A small, fast seeded PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded 2D gradient noise in [-1, 1]. */
export class Noise2 {
  private perm = new Uint8Array(512);
  private gx = new Float32Array(256);
  private gy = new Float32Array(256);
  constructor(seed: number) {
    const r = rng(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    for (let i = 0; i < 256; i++) {
      const a = r() * Math.PI * 2;
      this.gx[i] = Math.cos(a);
      this.gy[i] = Math.sin(a);
    }
  }
  sample(x: number, y: number) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const xi = x0 & 255, yi = y0 & 255, p = this.perm;
    const g = (h: number, dx: number, dy: number) => this.gx[h] * dx + this.gy[h] * dy;
    const n00 = g(p[xi + p[yi]], fx, fy);
    const n10 = g(p[xi + 1 + p[yi]], fx - 1, fy);
    const n01 = g(p[xi + p[yi + 1]], fx, fy - 1);
    const n11 = g(p[xi + 1 + p[yi + 1]], fx - 1, fy - 1);
    const a = n00 + (n10 - n00) * u, b = n01 + (n11 - n01) * u;
    return (a + (b - a) * v) * 1.41;
  }
  fbm(x: number, y: number, octaves: number) {
    let sum = 0, amp = 0.5, freq = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += this.sample(x * freq, y * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  }
}

export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Distance from (x, z) to segment a-b, and how far along it (0-1) the nearest point lies. */
export function segmentDistance(x: number, z: number, a: Vec2, b: Vec2) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz || 1e-9;
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / len2));
  const px = a[0] + dx * t - x, pz = a[1] + dz * t - z;
  return { d: Math.sqrt(px * px + pz * pz), t };
}

/** Distance from (x, z) to a polyline. */
export function polylineDistance(x: number, z: number, points: readonly Vec2[]) {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i++) best = Math.min(best, segmentDistance(x, z, points[i], points[i + 1]).d);
  return best;
}

export const LAYERS: readonly SurfaceLayer[] = ["sand", "meadow", "trail", "rock"];

/**
 * The evaluated island. Heights and layer weights live on a grid of
 * `(cells + 1)^2` samples covering [-size/2, size/2] on both axes.
 */
export class TerrainField {
  readonly spec: TerrainSpec;
  readonly size: number;
  readonly cells: number;
  readonly step: number;
  readonly half: number;
  /** Row-major heights, index = iz * (cells + 1) + ix. */
  readonly heights: Float32Array;
  /** Four weights per sample (sand, meadow, trail, rock), summing to 1. */
  readonly weights: Float32Array;
  /** Per sample: 1 on a paved path, 0 elsewhere (soft). */
  readonly paved: Float32Array;
  /** Per sample: 0-1 closeness to any path centre line. */
  readonly pathiness: Float32Array;
  readonly minHeight: number;
  readonly maxHeight: number;
  private noise: Noise2;
  private detail: Noise2;

  constructor(spec: TerrainSpec, step = 1) {
    this.spec = spec;
    this.size = spec.size;
    this.step = step;
    this.cells = Math.round(spec.size / step);
    this.half = spec.size / 2;
    this.noise = new Noise2(spec.seed);
    this.detail = new Noise2(spec.seed * 7 + 13);
    const n = this.cells + 1;
    this.heights = new Float32Array(n * n);
    this.weights = new Float32Array(n * n * 4);
    this.paved = new Float32Array(n * n);
    this.pathiness = new Float32Array(n * n);

    // 1. The raw island: outline, noise and features.
    const raw = new Float32Array(n * n);
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      raw[iz * n + ix] = this.rawHeight(ix * step - this.half, iz * step - this.half);
    }
    // 2. Paths: blend toward a blurred copy so they climb smoothly, and wear a shallow groove.
    const blurred = boxBlur(raw, n, Math.max(1, Math.round(3.5 / step)));
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const x = ix * step - this.half, z = iz * step - this.half, i = iz * n + ix;
      let influence = 0, paved = 0, near = 0;
      for (const path of spec.paths) {
        const d = polylineDistance(x, z, path.points);
        const w = 1 - smoothstep(path.width * 0.5, path.width * 0.5 + 3, d);
        if (w > influence) influence = w;
        if (path.paved) paved = Math.max(paved, 1 - smoothstep(path.width * 0.45, path.width * 0.5 + 0.4, d));
        near = Math.max(near, 1 - smoothstep(0, path.width * 0.5 + 0.6, d));
      }
      this.pathiness[i] = near;
      this.paved[i] = paved;
      this.heights[i] = lerp(raw[i], blurred[i], influence) - near * 0.06;
    }
    // 3. Surface layers from height, slope, paths and rocky features.
    let lo = Infinity, hi = -Infinity;
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix, h = this.heights[i];
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
      const x = ix * step - this.half, z = iz * step - this.half;
      const slope = this.slopeAtIndex(ix, iz);
      const jitter = this.detail.fbm(x * 0.09, z * 0.09, 3);
      let rock = smoothstep(0.42, 0.72, slope + jitter * 0.12);
      for (const f of spec.features) if (f.kind === "rocky") {
        const d = Math.hypot(x - f.at[0], z - f.at[1]);
        rock = Math.max(rock, f.strength * (1 - smoothstep(f.radius * 0.6, f.radius, d)) * smoothstep(0.18, 0.4, slope + jitter * 0.2));
      }
      const beachTop = spec.beach.top + jitter * 0.9;
      const low = 1 - smoothstep(beachTop, beachTop + spec.beach.blend, h);
      let cove = 0;
      for (const c of spec.coves) cove = Math.max(cove, 1 - smoothstep(c.radius * 0.7, c.radius, Math.hypot(x - c.at[0], z - c.at[1]) + jitter * 6));
      let sand = low * cove;
      // Outside the coves the shoreline is shingle: rock and worn earth.
      rock = Math.max(rock, low * (1 - cove) * smoothstep(-0.2, 0.25, jitter + 0.1));
      const trail = Math.max(this.pathiness[i] * (1 - this.paved[i] * 0.3), 0) * (1 - rock * 0.7);
      sand *= 1 - trail * 0.6;
      rock *= 1 - trail;
      const meadow = Math.max(0, 1 - sand - trail - rock);
      const sum = sand + meadow + trail + rock || 1;
      this.weights.set([sand / sum, meadow / sum, trail / sum, rock / sum], i * 4);
    }
    this.minHeight = lo;
    this.maxHeight = hi;
  }

  /** Metres beyond the (noisy) shoreline: negative inland, positive at sea. */
  shoreDistance(x: number, z: number) {
    const isl = this.spec.island;
    const dx = x - isl.centre[0], dz = z - isl.centre[1];
    const angle = Math.atan2(dz, dx);
    const wobble = this.noise.fbm(Math.cos(angle) * 1.7 + 11, Math.sin(angle) * 1.7 - 5, 3) * isl.shoreNoise;
    return Math.sqrt(dx * dx + dz * dz) - (isl.radius + wobble);
  }

  /** The island before paths: shore profile, noise and features. */
  private rawHeight(x: number, z: number) {
    const s = this.spec, isl = s.island;
    const d = this.shoreDistance(x, z);
    let h: number;
    if (d > 0) {
      // The shallow turquoise shelf, then the drop to the seabed.
      h = -2.4 * smoothstep(0, isl.shelf, d) + (isl.seabed + 2.4) * smoothstep(isl.shelf * 0.7, isl.shelf * 2.8, d);
    } else {
      // A gentle beach, then the climb to the island's base height.
      const inland = -d;
      h = 1.4 * smoothstep(0, 12, inland) + (isl.height - 1.4) * smoothstep(8, 40, inland);
    }
    const land = 1 - smoothstep(-6, 4, d);
    h += this.noise.fbm(x / s.noise.scale, z / s.noise.scale, s.noise.octaves) * s.noise.amplitude * (0.2 + 0.8 * land);
    const wobble = this.detail.fbm(x * 0.05 + 3, z * 0.05 - 7, 3);
    for (const f of s.features) h = applyFeature(f, x, z, h, wobble);
    return h;
  }

  private slopeAtIndex(ix: number, iz: number) {
    const n = this.cells + 1, c = (a: number) => Math.min(this.cells, Math.max(0, a));
    const hx = (this.heights[iz * n + c(ix + 1)] - this.heights[iz * n + c(ix - 1)]) / (2 * this.step);
    const hz = (this.heights[c(iz + 1) * n + ix] - this.heights[c(iz - 1) * n + ix]) / (2 * this.step);
    // 1 - normal.y: 0 flat, 0.29 at 45 degrees, approaching 1 on cliffs.
    return 1 - 1 / Math.sqrt(1 + hx * hx + hz * hz);
  }

  /** Grid coordinates (fractional) of a world point, clamped to the grid. */
  private grid(x: number, z: number) {
    const gx = Math.min(this.cells - 1e-4, Math.max(0, (x + this.half) / this.step));
    const gz = Math.min(this.cells - 1e-4, Math.max(0, (z + this.half) / this.step));
    return { ix: Math.floor(gx), iz: Math.floor(gz), fx: gx - Math.floor(gx), fz: gz - Math.floor(gz) };
  }

  /** Ground height at a world point (bilinear over the grid). */
  heightAt(x: number, z: number) {
    const { ix, iz, fx, fz } = this.grid(x, z), n = this.cells + 1, h = this.heights;
    const i = iz * n + ix;
    const a = h[i] + (h[i + 1] - h[i]) * fx;
    const b = h[i + n] + (h[i + n + 1] - h[i + n]) * fx;
    return a + (b - a) * fz;
  }

  /** Surface normal (unit) at a world point, written into `out` [x, y, z]. */
  normalAt(x: number, z: number, out: [number, number, number] = [0, 1, 0]) {
    const e = this.step;
    const hx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const hz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    const len = Math.sqrt(hx * hx + 1 + hz * hz);
    out[0] = -hx / len;
    out[1] = 1 / len;
    out[2] = -hz / len;
    return out;
  }

  /** Layer weights at a world point (nearest sample), written into `out`. */
  weightsAt(x: number, z: number, out: Float32Array | number[] = new Float32Array(4)) {
    const { ix, iz, fx, fz } = this.grid(x, z), n = this.cells + 1;
    const i = (iz + Math.round(fz)) * n + ix + Math.round(fx);
    for (let k = 0; k < 4; k++) out[k] = this.weights[i * 4 + k];
    return out;
  }

  /** The dominant layer at a point. */
  layerAt(x: number, z: number): SurfaceLayer {
    const w = this.weightsAt(x, z, scratch4);
    let best = 0;
    for (let k = 1; k < 4; k++) if (w[k] > w[best]) best = k;
    return LAYERS[best];
  }

  pavedAt(x: number, z: number) {
    const { ix, iz, fx, fz } = this.grid(x, z), n = this.cells + 1;
    return this.paved[(iz + Math.round(fz)) * n + ix + Math.round(fx)];
  }

  pathinessAt(x: number, z: number) {
    const { ix, iz, fx, fz } = this.grid(x, z), n = this.cells + 1;
    return this.pathiness[(iz + Math.round(fz)) * n + ix + Math.round(fx)];
  }

  /** Slope as 1 - normal.y (0 flat, ~0.29 at 45 degrees). */
  slopeAt(x: number, z: number) {
    const n = this.normalAt(x, z, scratchN);
    return 1 - n[1];
  }

  /** Is (x, z) inside the grid? */
  contains(x: number, z: number, margin = 0) {
    return Math.abs(x) <= this.half - margin && Math.abs(z) <= this.half - margin;
  }
}

const scratch4 = new Float32Array(4);
const scratchN: [number, number, number] = [0, 1, 0];

function rotate(x: number, z: number, angle: number): [number, number] {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [x * c - z * s, x * s + z * c];
}

/** `wobble` is low-frequency noise (-1..1) that roughens edges and crests. */
function applyFeature(f: TerrainFeature, x: number, z: number, h: number, wobble = 0) {
  switch (f.kind) {
    case "bump": {
      const d = Math.hypot(x - f.at[0], z - f.at[1]);
      const k = 1 - smoothstep(0, f.radius + (f.falloff ?? 0), d);
      return h + f.height * k * k * (3 - 2 * k);
    }
    case "plateau": {
      let dx = x - f.at[0] + wobble * 2.5, dz = z - f.at[1] - wobble * 2;
      if (f.angle) [dx, dz] = rotate(dx, dz, -f.angle);
      const sx = f.stretch?.[0] ?? 1, sz = f.stretch?.[1] ?? 1;
      const d = Math.hypot(dx / sx, dz / sz);
      const w = 1 - smoothstep(f.radius, f.radius + f.falloff, d);
      return lerp(h, f.height, w);
    }
    case "ridge": {
      const { d, t } = segmentDistance(x, z, f.from, f.to);
      // Tapered ends, a crest that rises and dips, and flanks that wander.
      const along = smoothstep(0, 0.22, t) * smoothstep(1, 0.8, t);
      const crest = f.height * (0.55 + 0.45 * along) * (1 + wobble * 0.18);
      const half = f.width * 0.5 * (1 + wobble * 0.35);
      const w = 1 - smoothstep(half, half + f.falloff * (0.8 + 0.4 * along), d);
      return Math.max(h, lerp(h, crest, w * w * (3 - 2 * w)));
    }
    case "cut": {
      const { d } = segmentDistance(x, z, f.from, f.to);
      const w = 1 - smoothstep(f.width * 0.5, f.width * 0.5 + f.falloff, d);
      return h > f.height ? lerp(h, f.height, w) : h;
    }
    case "rocky":
      return h;
    case "flat": {
      let dx = x - f.at[0], dz = z - f.at[1];
      if (f.angle) [dx, dz] = rotate(dx, dz, -f.angle);
      const ox = Math.max(0, Math.abs(dx) - f.half[0]), oz = Math.max(0, Math.abs(dz) - f.half[1]);
      const w = 1 - smoothstep(0, Math.max(1e-3, f.falloff), Math.hypot(ox, oz));
      return lerp(h, f.height, w);
    }
    case "ramp": {
      const { d, t } = segmentDistance(x, z, f.from, f.to);
      const w = 1 - smoothstep(f.width * 0.5, f.width * 0.5 + Math.max(1e-3, f.falloff), d);
      return lerp(h, lerp(f.heights[0], f.heights[1], t), w);
    }
  }
}

/** Separable box blur of a square grid (radius in samples), edges clamped. */
function boxBlur(src: Float32Array, n: number, radius: number) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const span = radius * 2 + 1;
  for (let z = 0; z < n; z++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += src[z * n + Math.min(n - 1, Math.max(0, k))];
    for (let x = 0; x < n; x++) {
      tmp[z * n + x] = sum / span;
      sum += src[z * n + Math.min(n - 1, x + radius + 1)] - src[z * n + Math.max(0, x - radius)];
    }
  }
  for (let x = 0; x < n; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += tmp[Math.min(n - 1, Math.max(0, k)) * n + x];
    for (let z = 0; z < n; z++) {
      out[z * n + x] = sum / span;
      sum += tmp[Math.min(n - 1, z + radius + 1) * n + x] - tmp[Math.max(0, z - radius) * n + x];
    }
  }
  return out;
}

/** Paths as stored (for placing paving stones and checking reachability). */
export function pathPoints(path: TerrainPath, spacing: number) {
  const out: [number, number][] = [];
  for (let i = 0; i < path.points.length - 1; i++) {
    const a = path.points[i], b = path.points[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.round(len / spacing));
    for (let s = 0; s < steps; s++) out.push([lerp(a[0], b[0], s / steps), lerp(a[1], b[1], s / steps)]);
  }
  const last = path.points[path.points.length - 1];
  out.push([last[0], last[1]]);
  return out;
}
