// Procedural PBR textures for Kael's gear and coat (scripts/build-kael.mjs):
// value-noise fBm, height fields turned into tangent-space normal maps
// (OpenGL +Y, as glTF expects), and occlusion/roughness/metallic packed the
// glTF way (R occlusion, G roughness, B metallic). Everything is seeded, so a
// rebuild gives the same bytes.

import sharp from "sharp";

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a, b, t) => a + (b - a) * t;
export const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const srgb = hex => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map(v => v / 255);

/** Integer hash to [0, 1). */
function hash3(x, y, z, seed) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in 3D, about [0, 1]. Periodic in x and y when `period` is given. */
export function noise3(x, y, z, seed = 1, period = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const wrap = (a, p) => (p ? ((a % p) + p) % p : a);
  const h = (dx, dy, dz) => hash3(wrap(xi + dx, period), wrap(yi + dy, period), zi + dz, seed);
  const x00 = mix(h(0, 0, 0), h(1, 0, 0), u), x10 = mix(h(0, 1, 0), h(1, 1, 0), u);
  const x01 = mix(h(0, 0, 1), h(1, 0, 1), u), x11 = mix(h(0, 1, 1), h(1, 1, 1), u);
  return mix(mix(x00, x10, v), mix(x01, x11, v), w);
}

export function fbm(x, y, z, octaves = 4, seed = 1, period = 0) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise3(x * f, y * f, z * f, seed + o * 17, period ? period * f : 0);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** A texture being painted: linear-ish sRGB colour 0..1, height, roughness, metal, occlusion. */
export class Canvas {
  constructor(size) {
    this.size = size;
    const n = size * size;
    this.col = new Float32Array(n * 3).fill(0.5);
    this.height = new Float32Array(n).fill(0.5);
    this.rough = new Float32Array(n).fill(0.9);
    this.metal = new Float32Array(n);
    this.ao = new Float32Array(n).fill(1);
    /** Per texel normal strength (0: flat). */
    this.bump = new Float32Array(n).fill(1);
    this.normalOverride = null;
  }
  /** Paint every texel in a UV rect [u0, v0, u1, v1] with `fn(u, v, x, y)` (u, v local 0..1) -> {c, h, r, m, ao, bump}. */
  paint(rect, fn) {
    const S = this.size;
    const x0 = Math.floor(rect[0] * S), x1 = Math.ceil(rect[2] * S), y0 = Math.floor(rect[1] * S), y1 = Math.ceil(rect[3] * S);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const u = (x + 0.5 - x0) / (x1 - x0), v = (y + 0.5 - y0) / (y1 - y0);
        const out = fn(u, v, x, y);
        if (!out) continue;
        const i = y * S + x;
        if (out.c) this.col.set(out.c, i * 3);
        if (out.h !== undefined) this.height[i] = out.h;
        if (out.r !== undefined) this.rough[i] = out.r;
        if (out.m !== undefined) this.metal[i] = out.m;
        if (out.ao !== undefined) this.ao[i] = out.ao;
        if (out.bump !== undefined) this.bump[i] = out.bump;
      }
    }
  }
  /** Tangent-space normals from the height field; `strength` in texels of slope per unit height. */
  normals(strength = 4, wrap = true) {
    const S = this.size, H = this.height, out = new Uint8Array(S * S * 3);
    const at = (x, y) => {
      if (wrap) return H[((y + S) % S) * S + ((x + S) % S)];
      return H[Math.min(S - 1, Math.max(0, y)) * S + Math.min(S - 1, Math.max(0, x))];
    };
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const k = strength * this.bump[i];
        // Sobel. Image y runs down the texture, which is +v in glTF; OpenGL normal maps want +Y up the image, so flip dy.
        const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) / 8;
        const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) / 8;
        let nx = -dx * k, ny = dy * k, nz = 1;
        const l = Math.hypot(nx, ny, nz);
        out[i * 3] = Math.round((nx / l * 0.5 + 0.5) * 255);
        out[i * 3 + 1] = Math.round((ny / l * 0.5 + 0.5) * 255);
        out[i * 3 + 2] = Math.round((nz / l * 0.5 + 0.5) * 255);
      }
    }
    return out;
  }
  async encode({ quality = 86, normalStrength = 4, wrap = true } = {}) {
    const S = this.size;
    const albedo = new Uint8Array(S * S * 3);
    const orm = new Uint8Array(S * S * 3);
    for (let i = 0; i < S * S; i++) {
      for (let c = 0; c < 3; c++) albedo[i * 3 + c] = Math.round(clamp(this.col[i * 3 + c]) * 255);
      orm[i * 3] = Math.round(clamp(this.ao[i]) * 255);
      orm[i * 3 + 1] = Math.round(clamp(this.rough[i]) * 255);
      orm[i * 3 + 2] = Math.round(clamp(this.metal[i]) * 255);
    }
    const normal = this.normalOverride ?? this.normals(normalStrength, wrap);
    const raw = { raw: { width: S, height: S, channels: 3 } };
    return {
      albedo: new Uint8Array(await sharp(albedo, raw).png().toBuffer()),
      normal: new Uint8Array(await sharp(normal, raw).png().toBuffer()),
      orm: new Uint8Array(await sharp(orm, raw).png().toBuffer()),
    };
  }
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

/** Kael's sea-coat: a deep indigo wool, salt-bleached and worn. */
export const INDIGO = srgb(0x262f4c);
export const INDIGO_DARK = srgb(0x161b2e);
export const INDIGO_WORN = srgb(0x45507a);
export const SALT = srgb(0x9aa2ab);
export const LEATHER = srgb(0x4a2f1f);
export const LEATHER_WORN = srgb(0x7a5236);
export const BRASS = srgb(0xb3893f);
export const BRASS_DARK = srgb(0x5a4220);
export const VERDIGRIS = srgb(0x4f7a64);

/**
 * Wool at a point: `p` is a 3D sample position (metres, for features that must
 * line up across UV seams) and (tu, tv) the weave coordinates in texels.
 * `salt` 0..1 is how much sea spray this part of the coat takes.
 */
export function wool(p, tu, tv, salt = 0.3, seed = 3) {
  const twill = Math.sin((tu + tv) * 1.9) * 0.5 + 0.5;
  const weave = 0.5 + 0.18 * (twill - 0.5) + 0.12 * (noise3(tu * 0.5, tv * 0.5, 0, seed) - 0.5);
  const mott = fbm(p[0] * 9, p[1] * 9, p[2] * 9, 4, seed + 5);
  const fine = fbm(p[0] * 60, p[1] * 60, p[2] * 60, 2, seed + 9);
  const stain = smooth(0.62 - salt * 0.16, 0.8 - salt * 0.12, fbm(p[0] * 7 + 3, p[1] * 7, p[2] * 7, 5, seed + 21));
  const fleck = smooth(0.82 - salt * 0.12, 0.96, fine) * salt;
  let c = mix3(INDIGO_DARK, INDIGO, smooth(0.25, 0.75, mott));
  c = mix3(c, INDIGO_WORN, 0.35 * smooth(0.55, 0.9, mott));
  c = c.map(v => v * (0.86 + 0.24 * weave));
  c = mix3(c, SALT, 0.11 * stain + 0.22 * fleck);
  return { c, h: 0.5 + 0.35 * (weave - 0.5) + 0.06 * (mott - 0.5), r: clamp(0.86 + 0.08 * fine - 0.05 * stain), m: 0 };
}

/** Oiled, scuffed leather; `along`/`across` in metres for the grain. */
export function leather(p, seed = 11, tone = 1) {
  const grain = fbm(p[0] * 140, p[1] * 140, p[2] * 140, 3, seed);
  const wear = fbm(p[0] * 7, p[1] * 7, p[2] * 7, 4, seed + 4);
  const crack = smooth(0.62, 0.7, fbm(p[0] * 45, p[1] * 45, p[2] * 45, 3, seed + 8));
  let c = mix3(LEATHER.map(v => v * tone), LEATHER_WORN, smooth(0.5, 0.85, wear) * 0.7);
  c = c.map(v => v * (0.85 + 0.25 * grain) * (1 - 0.25 * crack));
  return { c, h: 0.5 + 0.25 * grain - 0.2 * crack, r: clamp(0.55 + 0.2 * (1 - wear) + 0.1 * crack), m: 0 };
}

/** Worn brass: bright where handled, dark patina and a little verdigris in the hollows. */
export function brass(p, edge = 0, seed = 31) {
  const n = fbm(p[0] * 60, p[1] * 60, p[2] * 60, 4, seed);
  const pat = smooth(0.45, 0.75, fbm(p[0] * 18, p[1] * 18, p[2] * 18, 4, seed + 3));
  const green = smooth(0.72, 0.85, fbm(p[0] * 25 + 9, p[1] * 25, p[2] * 25, 3, seed + 7)) * (1 - edge);
  let c = mix3(BRASS, BRASS_DARK, pat * 0.65 * (1 - edge));
  c = mix3(c, VERDIGRIS, green * 0.5);
  c = c.map(v => v * (0.9 + 0.2 * n));
  return { c, h: 0.5 + 0.15 * n, r: clamp(0.3 + 0.35 * pat + 0.2 * green - 0.15 * edge), m: clamp(1 - green * 0.8) };
}

/** Weathered oak planks: grain along v. */
export function wood(u, v, seed = 51, planks = 6) {
  const plank = Math.floor(u * planks);
  const pu = u * planks - plank;
  const off = noise3(plank * 3.1, 0, 0, seed) * 10;
  const grain = fbm(pu * 3 + plank, (v + off) * 30, plank, 4, seed + 1);
  const rings = Math.sin((pu * 6 + fbm(pu * 2, v * 4 + off, plank, 3, seed + 2) * 5) * Math.PI) * 0.5 + 0.5;
  const tone = 0.85 + 0.3 * noise3(plank * 7.7, 0, 0, seed + 5);
  const gap = smooth(0.0, 0.035, pu) * smooth(0.0, 0.035, 1 - pu);
  const weather = fbm(u * 6, v * 6, 3, 4, seed + 9);
  let c = mix3(srgb(0x3b2a1d), srgb(0x6e5038), 0.5 * grain + 0.3 * rings).map(x => x * tone);
  c = mix3(c, srgb(0x8f8a80), 0.25 * smooth(0.55, 0.85, weather));
  c = c.map(x => x * (0.25 + 0.75 * gap));
  return { c, h: 0.45 + 0.2 * grain + 0.1 * rings - 0.4 * (1 - gap), r: clamp(0.62 + 0.25 * weather), m: 0 };
}

/** Hemp rope wound round a forearm: diagonal strands, u round, v along. */
export function rope(u, v, turns = 9, seed = 71) {
  const s = (u + v * turns) % 1;
  const strand = Math.sin(s * Math.PI * 2 * 3) * 0.5 + 0.5;
  const groove = Math.pow(Math.abs(Math.sin(s * Math.PI * 3)), 0.5);
  const fibre = fbm(u * 40, v * 160, 0, 3, seed, 40);
  const dirt = fbm(u * 4, v * 12, 1, 4, seed + 3, 4);
  let c = mix3(srgb(0x5d4a33), srgb(0xa58d66), 0.35 + 0.5 * groove * strand);
  c = mix3(c, srgb(0x3c3328), 0.4 * smooth(0.5, 0.8, dirt)).map(x => x * (0.85 + 0.3 * fibre));
  return { c, h: 0.3 + 0.55 * groove * (0.7 + 0.3 * strand) + 0.08 * fibre, r: 0.93, m: 0 };
}

// ---------------------------------------------------------------------------
// Rasterising UV triangles (for repainting an atlas by what lies where)
// ---------------------------------------------------------------------------

/**
 * For each texel covered by a triangle: the triangle's tag, and its bind-pose
 * position interpolated. Returns { tag: Int16Array (-1 empty), pos: Float32Array }.
 */
export function rasterise(size, meshes) {
  const tag = new Int16Array(size * size).fill(-1);
  const pos = new Float32Array(size * size * 3);
  for (const { uv, p, idx, tag: t } of meshes) {
    for (let k = 0; k < idx.length; k += 3) {
      const a = idx[k], b = idx[k + 1], c = idx[k + 2];
      const ax = uv[a * 2] * size, ay = uv[a * 2 + 1] * size;
      const bx = uv[b * 2] * size, by = uv[b * 2 + 1] * size;
      const cx = uv[c * 2] * size, cy = uv[c * 2 + 1] * size;
      const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxX = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx)));
      const minY = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxY = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)));
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-9) continue;
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const px = x + 0.5, py = y + 0.5;
          let w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area;
          let w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
          let w2 = 1 - w0 - w1;
          const e = -0.02;
          if (w0 < e || w1 < e || w2 < e) continue;
          const i = y * size + x;
          tag[i] = t;
          for (let d = 0; d < 3; d++) pos[i * 3 + d] = p[a * 3 + d] * w0 + p[b * 3 + d] * w1 + p[c * 3 + d] * w2;
        }
      }
    }
  }
  return { tag, pos };
}

/** Grow tagged texels into empty neighbours `passes` times (keeps mip-mapped seams clean). */
export function dilate(size, tag, channels, passes = 6) {
  for (let pass = 0; pass < passes; pass++) {
    const next = tag.slice();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        if (tag[i] >= 0) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
          const j = yy * size + xx;
          if (tag[j] < 0) continue;
          next[i] = tag[j];
          for (const { data, n } of channels) for (let c = 0; c < n; c++) data[i * n + c] = data[j * n + c];
          break;
        }
      }
    }
    tag.set(next);
  }
}
