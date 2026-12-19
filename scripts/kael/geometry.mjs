// Geometry for Kael's generated gear: skinned surfaces built in the bind pose
// (metres, +Y up, +Z the way he faces, +X his left), each vertex carrying up
// to four bone weights by bone name. Used by scripts/build-kael.mjs.

export const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const norm = a => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp = (a, b, t) => a + (b - a) * t;
export const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Rotate vector `p` about unit axis `k` by `angle` (Rodrigues). */
export function rotate(p, k, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const kxp = cross(k, p), kdp = dot(k, p);
  return [p[0] * c + kxp[0] * s + k[0] * kdp * (1 - c), p[1] * c + kxp[1] * s + k[1] * kdp * (1 - c), p[2] * c + kxp[2] * s + k[2] * kdp * (1 - c)];
}

/** Two unit vectors square to `n` (for rings and discs). */
export function basis(n) {
  const up = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const a = norm(cross(up, n));
  return [a, cross(n, a)];
}

/** Normalise a weight list ([bone, weight] pairs, repeats summed) to its strongest four. */
export function weights(list) {
  const m = new Map();
  for (const [b, w] of list) if (w > 1e-4) m.set(b, (m.get(b) ?? 0) + w);
  const top = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, [, w]) => s + w, 0) || 1;
  return top.map(([b, w]) => [b, w / sum]);
}

/** Blend weight lists: [[list, amount], ...]. */
export function blend(...parts) {
  const out = [];
  for (const [list, k] of parts) for (const [b, w] of list) out.push([b, w * k]);
  return weights(out);
}

/** A mesh being built: one material, positions, normals, UVs, weights, triangles. */
export class Part {
  constructor(name, material) {
    this.name = name;
    this.material = material;
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.w = [];
    this.idx = [];
    /** Vertices whose normal was given (kept by `smoothNormals`). */
    this.fixed = [];
  }
  get count() {
    return this.pos.length;
  }
  vert(p, uv, w, n = null) {
    this.pos.push(p);
    this.uv.push(uv);
    this.w.push(weights(w));
    this.nrm.push(n ? norm(n) : [0, 0, 0]);
    this.fixed.push(!!n);
    return this.pos.length - 1;
  }
  tri(a, b, c) {
    this.idx.push(a, b, c);
  }
  quad(a, b, c, d) {
    // a-b along u, a-d along v: two triangles wound so the normal is (b-a) x (d-a).
    this.idx.push(a, b, c, a, c, d);
  }
  /** Append another part's geometry (same material). */
  merge(other) {
    const o = this.pos.length;
    this.pos.push(...other.pos);
    this.nrm.push(...other.nrm);
    this.uv.push(...other.uv);
    this.w.push(...other.w);
    this.fixed.push(...other.fixed);
    for (const i of other.idx) this.idx.push(i + o);
    return this;
  }
  /** Area-weighted vertex normals for every vertex whose normal was not given. */
  smoothNormals() {
    const acc = this.pos.map(() => [0, 0, 0]);
    for (let t = 0; t < this.idx.length; t += 3) {
      const [a, b, c] = [this.idx[t], this.idx[t + 1], this.idx[t + 2]];
      const n = cross(sub(this.pos[b], this.pos[a]), sub(this.pos[c], this.pos[a]));
      for (const i of [a, b, c]) acc[i] = add(acc[i], n);
    }
    for (let i = 0; i < acc.length; i++) if (!this.fixed[i]) this.nrm[i] = norm(acc[i]);
    return this;
  }
  triangles() {
    return this.idx.length / 3;
  }
}

/**
 * A grid surface: `fn(u, v)` (each 0..1) returns { p, uv, w } for a vertex.
 * `wrapU` closes the grid round in u. Faces point along (dP/du) x (dP/dv).
 */
export function grid(part, cols, rows, fn, { wrapU = false, flip = false } = {}) {
  const ids = [];
  const cu = wrapU ? cols : cols + 1;
  for (let j = 0; j <= rows; j++) {
    const row = [];
    for (let i = 0; i < cu; i++) {
      const { p, uv, w, n } = fn(i / cols, j / rows, i, j);
      row.push(part.vert(p, uv, w, n));
    }
    ids.push(row);
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const i1 = wrapU ? (i + 1) % cols : i + 1;
      const a = ids[j][i], b = ids[j][i1], c = ids[j + 1][i1], d = ids[j + 1][i];
      if (flip) part.quad(a, d, c, b);
      else part.quad(a, b, c, d);
    }
  }
  return ids;
}

/**
 * A tube along a polyline. `ring(t)` gives { r: [rx, ry] radii, w } at path
 * fraction t. UVs: u round the tube (uv.u0..u1), v along (uv.v0..v1).
 * Ends are capped when `caps` is set. Normals are smoothed by the caller.
 */
export function tube(part, path, sides, ring, uvRect, { caps = false, twist = null, seam = true } = {}) {
  const n = path.length;
  const frames = parallelFrames(path, twist);
  const ids = [];
  const cols = seam ? sides + 1 : sides;
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1);
    const { r, w } = ring(t, k);
    const [a, b] = frames[k].side;
    const row = [];
    for (let s = 0; s < cols; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const dir = add(scale(a, Math.cos(ang) * r[0]), scale(b, Math.sin(ang) * r[1]));
      const nrm = norm(add(scale(a, Math.cos(ang) / Math.max(1e-4, r[0])), scale(b, Math.sin(ang) / Math.max(1e-4, r[1]))));
      row.push(part.vert(add(path[k], dir), [lerp(uvRect[0], uvRect[2], s / sides), lerp(uvRect[1], uvRect[3], t)], w, nrm));
    }
    ids.push(row);
  }
  for (let k = 0; k < n - 1; k++) {
    for (let s = 0; s < sides; s++) {
      const s1 = seam ? s + 1 : (s + 1) % sides;
      part.quad(ids[k][s], ids[k + 1][s], ids[k + 1][s1], ids[k][s1]);
    }
  }
  if (caps) {
    for (const [k, dirSign] of [[0, -1], [n - 1, 1]]) {
      const { w } = ring(k / (n - 1), k);
      const c = part.vert(path[k], [(uvRect[0] + uvRect[2]) / 2, k === 0 ? uvRect[1] : uvRect[3]], w, scale(frames[k].t, dirSign));
      const rim = ids[k].slice(0, sides).map(i => part.vert(part.pos[i], part.uv[i], part.w[i].map(([bn, ww]) => [bn, ww]), scale(frames[k].t, dirSign)));
      for (let s = 0; s < sides; s++) {
        const a = rim[s], b = rim[(s + 1) % sides];
        if (dirSign > 0) part.tri(c, a, b);
        else part.tri(c, b, a);
      }
    }
  }
  return ids;
}

/** Rotation-minimising frames along a polyline: tangent t and two side vectors. */
export function parallelFrames(path, twist = null) {
  const n = path.length;
  const tangents = path.map((p, k) => norm(sub(path[Math.min(n - 1, k + 1)], path[Math.max(0, k - 1)])));
  const frames = [];
  let [a] = basis(tangents[0]);
  if (twist) a = norm(sub(twist, scale(tangents[0], dot(twist, tangents[0]))));
  for (let k = 0; k < n; k++) {
    const t = tangents[k];
    a = norm(sub(a, scale(t, dot(a, t))));
    const b = cross(t, a);
    frames.push({ t, side: [a, b] });
  }
  return frames;
}

/**
 * A surface of revolution about `axis` through `centre`: `profile` is a list of
 * [radius, height] points from the back to the front. UV: u round, v along the profile.
 */
export function lathe(part, centre, axis, profile, sides, uvRect, w, { start = 0, sweep = Math.PI * 2, ref = null } = {}) {
  const ax = norm(axis);
  let [a, b] = basis(ax);
  if (ref) {
    a = norm(sub(ref, scale(ax, dot(ref, ax))));
    b = cross(ax, a);
  }
  const closed = Math.abs(sweep - Math.PI * 2) < 1e-6;
  const cols = closed ? sides : sides + 1;
  const ids = [];
  for (let k = 0; k < profile.length; k++) {
    const [r, h] = profile[k];
    const row = [];
    for (let s = 0; s < cols; s++) {
      const ang = start + (s / sides) * sweep;
      const dir = add(scale(a, Math.cos(ang)), scale(b, Math.sin(ang)));
      const p = add(add(centre, scale(ax, h)), scale(dir, r));
      row.push(part.vert(p, [lerp(uvRect[0], uvRect[2], s / sides), lerp(uvRect[1], uvRect[3], k / (profile.length - 1))], w));
    }
    ids.push(row);
  }
  for (let k = 0; k < profile.length - 1; k++) {
    for (let s = 0; s < sides; s++) {
      const s1 = closed ? (s + 1) % sides : s + 1;
      // Outward-facing for a profile that runs back (low h) to front (high h) with radius > 0.
      part.quad(ids[k][s], ids[k][s1], ids[k + 1][s1], ids[k + 1][s]);
    }
  }
  return ids;
}

/** A box between two points (a beam), `size` = [width (along side), depth (along up)]. */
export function beam(part, from, to, up, size, uvRect, w) {
  const t = norm(sub(to, from));
  const side = norm(cross(t, up));
  const u = cross(side, t);
  const hw = size[0] / 2, hd = size[1] / 2;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const faces = [];
  for (let f = 0; f < 4; f++) {
    const [s0, d0] = corners[f], [s1, d1] = corners[(f + 1) % 4];
    const n = norm(add(scale(side, (s0 + s1) / 2), scale(u, (d0 + d1) / 2)));
    const q = [from, to].flatMap(base => [add(add(base, scale(side, s0 * hw)), scale(u, d0 * hd)), add(add(base, scale(side, s1 * hw)), scale(u, d1 * hd))]);
    const ids = [
      part.vert(q[0], [uvRect[0], uvRect[1]], w, n),
      part.vert(q[1], [uvRect[2], uvRect[1]], w, n),
      part.vert(q[3], [uvRect[2], uvRect[3]], w, n),
      part.vert(q[2], [uvRect[0], uvRect[3]], w, n),
    ];
    part.quad(ids[0], ids[3], ids[2], ids[1]);
    faces.push(ids);
  }
  for (const [base, dir] of [[from, -1], [to, 1]]) {
    const n = scale(t, dir);
    const ids = corners.map(([s, d]) => part.vert(add(add(base, scale(side, s * hw)), scale(u, d * hd)), [uvRect[0] + (s + 1) * 0.5 * (uvRect[2] - uvRect[0]), uvRect[1] + (d + 1) * 0.5 * (uvRect[3] - uvRect[1])], w, n));
    if (dir > 0) part.quad(ids[0], ids[1], ids[2], ids[3]);
    else part.quad(ids[0], ids[3], ids[2], ids[1]);
  }
  return faces;
}

// ---------------------------------------------------------------------------
// The body the gear is fitted to: triangles of the source meshes with weights.
// ---------------------------------------------------------------------------

export class Surface {
  /** `meshes`: [{ pos: Float32Array, idx: Uint32Array, w: [[bone, weight]...][] }] */
  constructor(meshes) {
    this.tris = [];
    this.verts = [];
    for (const m of meshes) {
      const base = this.verts.length;
      for (let i = 0; i < m.pos.length / 3; i++) this.verts.push({ p: [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]], w: m.w[i] });
      for (let t = 0; t < m.idx.length; t += 3) this.tris.push([base + m.idx[t], base + m.idx[t + 1], base + m.idx[t + 2]]);
    }
  }
  /** The nearest surface point to `q`: { p, n, w } (weights interpolated barycentrically). */
  nearest(q, filter = null) {
    let best = null, bestD = Infinity;
    for (const tri of this.tris) {
      const [A, B, C] = tri.map(i => this.verts[i].p);
      if (filter && !filter(A, B, C)) continue;
      const { p, bary } = closestOnTriangle(q, A, B, C);
      const d = len(sub(q, p));
      if (d < bestD) {
        bestD = d;
        best = { p, bary, tri };
      }
    }
    const [A, B, C] = best.tri.map(i => this.verts[i].p);
    let n = norm(cross(sub(B, A), sub(C, A)));
    const w = blend(...best.tri.map((i, k) => [this.verts[i].w, best.bary[k]]));
    return { p: best.p, n, w, d: bestD };
  }
  /** The farthest extent of the surface from `origin` along `dir`, within a slab `band` wide around the ray. */
  extent(origin, dir, band) {
    let far = 0;
    for (const v of this.verts) {
      const d = sub(v.p, origin);
      const along = dot(d, dir);
      if (along <= 0) continue;
      const off = len(sub(d, scale(dir, along)));
      if (off < band) far = Math.max(far, along);
    }
    return far;
  }
}

export function closestOnTriangle(p, a, b, c) {
  // Ericson, Real-Time Collision Detection 5.1.5.
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return { p: a, bary: [1, 0, 0] };
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return { p: b, bary: [0, 1, 0] };
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return { p: add(a, scale(ab, v)), bary: [1 - v, v, 0] };
  }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return { p: c, bary: [0, 0, 1] };
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return { p: add(a, scale(ac, w)), bary: [1 - w, 0, w] };
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return { p: add(b, scale(sub(c, b), w)), bary: [0, 1 - w, w] };
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  return { p: add(add(a, scale(ab, v)), scale(ac, w)), bary: [1 - v - w, v, w] };
}

/**
 * A strap lying on a surface: guide points are projected onto it, resampled
 * evenly, and a ribbon `width` wide stands `lift` off the surface with
 * `thick`ness (top face and two edges). Weights come from the surface.
 */
export function strap(part, surface, guides, { width, lift, thick, step = 0.025, uvRect, filter = null, smoothPasses = 3 }) {
  // Dense polyline through the guides (Catmull-Rom), then projected.
  const dense = catmull(guides, step);
  let pts = dense.map(q => surface.nearest(q, filter));
  // Smooth the projected path a little (projection snaps to facets).
  for (let pass = 0; pass < smoothPasses; pass++) {
    pts = pts.map((s, k) => {
      if (k === 0 || k === pts.length - 1) return s;
      const avg = scale(add(add(pts[k - 1].p, pts[k + 1].p), scale(s.p, 2)), 0.25);
      return surface.nearest(avg, filter);
    });
  }
  const n = pts.length;
  let along = 0;
  const top = [], edgeL = [], edgeR = [];
  for (let k = 0; k < n; k++) {
    if (k > 0) along += len(sub(pts[k].p, pts[k - 1].p));
    const tan = norm(sub(pts[Math.min(n - 1, k + 1)].p, pts[Math.max(0, k - 1)].p));
    // Average the surface normal with neighbours for a calm ribbon.
    let nrm = pts[k].n;
    if (k > 0) nrm = add(nrm, pts[k - 1].n);
    if (k < n - 1) nrm = add(nrm, pts[k + 1].n);
    nrm = norm(sub(nrm, scale(tan, dot(nrm, tan))));
    const side = norm(cross(nrm, tan));
    const base = add(pts[k].p, scale(nrm, lift));
    const v = lerp(uvRect[1], uvRect[3], (along / 0.5) % 1 || 0);
    const vv = uvRect[1] + (along / 0.6) * (uvRect[3] - uvRect[1]);
    const L = add(base, scale(side, width / 2)), R = add(base, scale(side, -width / 2));
    const Lt = add(L, scale(nrm, thick)), Rt = add(R, scale(nrm, thick));
    const w = pts[k].w;
    top.push([part.vert(Lt, [uvRect[0], vv], w, nrm), part.vert(Rt, [uvRect[2], vv], w, nrm)]);
    edgeL.push([part.vert(L, [uvRect[0], vv], w, side), part.vert(Lt, [uvRect[0] + 0.08 * (uvRect[2] - uvRect[0]), vv], w, side)]);
    edgeR.push([part.vert(Rt, [uvRect[2] - 0.08 * (uvRect[2] - uvRect[0]), vv], w, scale(side, -1)), part.vert(R, [uvRect[2], vv], w, scale(side, -1))]);
    void v;
  }
  for (let k = 0; k < n - 1; k++) {
    // The top face: (R - L) x (along) = -side x tan = +nrm, facing out.
    part.quad(top[k][0], top[k][1], top[k + 1][1], top[k + 1][0]);
    part.quad(edgeL[k][0], edgeL[k][1], edgeL[k + 1][1], edgeL[k + 1][0]);
    part.quad(edgeR[k][0], edgeR[k][1], edgeR[k + 1][1], edgeR[k + 1][0]);
  }
  return pts;
}

/** Catmull-Rom through the points, sampled about every `step` metres. */
export function catmull(points, step) {
  const out = [];
  const P = k => points[Math.max(0, Math.min(points.length - 1, k))];
  for (let k = 0; k < points.length - 1; k++) {
    const p0 = P(k - 1), p1 = P(k), p2 = P(k + 1), p3 = P(k + 2);
    const segs = Math.max(1, Math.ceil(len(sub(p2, p1)) / step));
    for (let s = 0; s < segs; s++) {
      const t = s / segs, t2 = t * t, t3 = t2 * t;
      out.push([0, 1, 2].map(c => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
    }
  }
  out.push(points[points.length - 1]);
  return out;
}
