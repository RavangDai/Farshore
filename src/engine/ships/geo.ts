// A small geometry accumulator for ships and set pieces built in code: plain
// number arrays (no renderer), so shapes can be measured in tests, then
// handed to Babylon as one mesh per material.

export type V3 = readonly [number, number, number];
export const EDGE_ATTRIBUTE = "fsEdge";

export class Geo {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  /** Face-local s, t, width and height in metres. Zero dimensions mark an untracked face. */
  edges: number[] = [];
  /**
   * Timber: a texture whose grain runs up it (v) is laid along each box's length and each tube, and every piece
   * is cut from a different part of it (a texture offset from its place), so no two posts share their knots.
   */
  grain = false;
  /** Rope: a tube's v repeats once per turn of the lay, this many radii long (0: metres / `tile`). */
  lay = 0;

  get count() {
    return this.positions.length / 3;
  }

  vertex(x: number, y: number, z: number, u: number, v: number, nx = 0, ny = 1, nz = 0) {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    if (this.edges.length) this.edges.push(0, 0, 0, 0);
    return this.count - 1;
  }

  setEdge(vertex: number, s: number, t: number, width: number, height: number) {
    if (!this.edges.length) this.edges = Array(this.count * 4).fill(0);
    const i = vertex * 4;
    this.edges[i] = s;
    this.edges[i + 1] = t;
    this.edges[i + 2] = width;
    this.edges[i + 3] = height;
  }

  /** Where a timber at (x, y, z) is cut from the texture. */
  private cut(x: number, y: number, z: number): [number, number] {
    if (!this.grain) return [0, 0];
    const f = (n: number) => n - Math.floor(n);
    return [f(x * 3.71 + y * 1.93 + z * 2.37), f(x * 1.27 + y * 2.91 + z * 5.13)];
  }

  tri(a: number, b: number, c: number) {
    this.indices.push(a, b, c);
  }

  /** A quad a-b-c-d (counter-clockwise seen from its front in Babylon's left-handed frame: a b c, a c d). */
  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d);
  }

  /**
   * A grid of (rows + 1) x (cols + 1) vertices from `at(i, j)` = [x, y, z, u, v];
   * `flip` reverses the winding (the other side of a mirrored surface).
   */
  grid(rows: number, cols: number, at: (i: number, j: number) => readonly [number, number, number, number, number], flip = false) {
    const o = this.count;
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const [x, y, z, u, v] = at(i, j);
      this.vertex(x, y, z, u, v);
    }
    if (rows === 0 || cols === 0) return o;
    const stride = cols + 1;
    const midRow = o + Math.floor(rows / 2) * stride;
    const midCol = o + Math.floor(cols / 2);
    const distance = (a: number, b: number) => Math.hypot(
      this.positions[b * 3] - this.positions[a * 3],
      this.positions[b * 3 + 1] - this.positions[a * 3 + 1],
      this.positions[b * 3 + 2] - this.positions[a * 3 + 2],
    );
    const width = distance(midRow, midRow + cols), height = distance(midCol, midCol + rows * stride);
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      this.setEdge(o + i * stride + j, width * j / cols, height * i / rows, width, height);
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const a = o + i * (cols + 1) + j, b = a + 1, c = a + cols + 2, d = a + cols + 1;
      if (flip) this.quad(a, d, c, b);
      else this.quad(a, b, c, d);
    }
    return o;
  }

  /** A box centred at (cx, cy, cz), turned `yaw` about y, with UVs in metres / `tile`. */
  box(cx: number, cy: number, cz: number, w: number, h: number, d: number, yaw = 0, tile = 1) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const P = (x: number, y: number, z: number): [number, number, number] => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const [cu, cv] = this.cut(cx, cy, cz);
    const faces: [V3, V3, V3, V3, number, number][] = [
      [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd], w, h],
      [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd], w, h],
      [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd], d, h],
      [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd], d, h],
      [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd], w, d],
      [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd], w, d],
    ];
    for (const [a, b, cc, dd, fu, fv] of faces) {
      const o = this.count;
      for (const [k, p] of [a, b, cc, dd].entries()) {
        const q = P(p[0], p[1], p[2]);
        const u = k === 1 || k === 2 ? fu : 0, v = k >= 2 ? fv : 0;
        // The grain runs along the longer side of the face.
        const along = this.grain && fu > fv;
        this.setEdge(this.vertex(q[0], q[1], q[2], cu + (along ? v : u) / tile, cv + (along ? u : v) / tile), u, v, fu, fv);
      }
      this.indices.push(o, o + 2, o + 1, o, o + 3, o + 2);
    }
  }

  /**
   * A tube along a path: `radius` per point (or one for all), `sides` round,
   * UV u round the tube, v along it in metres / `tile`. Ends are left open
   * unless `caps`.
   */
  tube(path: readonly V3[], radius: number | readonly number[], sides = 6, tile = 1, caps = false) {
    const n = path.length;
    if (n < 2) return;
    const o = this.count;
    const [cu, cv] = this.cut(path[0][0], path[0][1], path[0][2]);
    if (this.lay) tile = (typeof radius === "number" ? radius : Math.max(...radius)) * this.lay;
    let len = 0;
    // A frame carried along the path (parallel transport), so the tube never twists.
    let ux = 0, uy = 1, uz = 0;
    const t0 = norm(sub(path[1], path[0]));
    if (Math.abs(t0[1]) > 0.9) [ux, uy, uz] = [1, 0, 0];
    for (let i = 0; i < n; i++) {
      const p = path[i];
      const t = norm(i === 0 ? sub(path[1], path[0]) : i === n - 1 ? sub(path[n - 1], path[n - 2]) : sub(path[i + 1], path[i - 1]));
      if (i > 0) len += Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1], p[2] - path[i - 1][2]);
      // Side vector: up minus its component along t.
      let d = ux * t[0] + uy * t[1] + uz * t[2];
      let sx = ux - d * t[0], sy = uy - d * t[1], sz = uz - d * t[2];
      const sl = Math.hypot(sx, sy, sz) || 1;
      sx /= sl; sy /= sl; sz /= sl;
      [ux, uy, uz] = [sx, sy, sz];
      const bx = t[1] * sz - t[2] * sy, by = t[2] * sx - t[0] * sz, bz = t[0] * sy - t[1] * sx;
      const r = typeof radius === "number" ? radius : radius[i];
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const nx = sx * ca + bx * sa, ny = sy * ca + by * sa, nz = sz * ca + bz * sa;
        this.vertex(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r, cu + k / sides, cv + len / tile, nx, ny, nz);
      }
      d = 0;
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
      const a = o + i * (sides + 1) + k, b = a + 1, c = a + sides + 2, dd = a + sides + 1;
      this.indices.push(a, dd, c, a, c, b);
    }
    if (caps) {
      for (const [i, sign] of [[0, -1], [n - 1, 1]] as const) {
        const p = path[i];
        const t = norm(i === 0 ? sub(path[1], path[0]) : sub(path[n - 1], path[n - 2]));
        const centre = this.vertex(p[0], p[1], p[2], 0.5, 0.5, t[0] * sign, t[1] * sign, t[2] * sign);
        const ring = o + i * (sides + 1);
        for (let k = 0; k < sides; k++) {
          if (sign > 0) this.tri(centre, ring + k, ring + k + 1);
          else this.tri(centre, ring + k + 1, ring + k);
        }
      }
    }
  }

  /**
   * A carved beam swept along a path in a vertical fore-and-aft plane (x = 0
   * throughout): an eight-sided section `halfX` wide each side and `halfPlane`
   * deep in the plane, per point, with flat faces and closed ends.
   */
  blade(path: readonly V3[], halfX: readonly number[], halfPlane: readonly number[], tile = 1) {
    const n = path.length;
    let len = 0;
    const rings: [number, number, number][][] = [], at: number[] = [];
    for (let i = 0; i < n; i++) {
      const p = path[i], a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)];
      if (i > 0) len += Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
      at.push(len / tile);
      const ty = b[1] - a[1], tz = b[2] - a[2], tl = Math.hypot(ty, tz) || 1;
      // The section's depth axis: square to the path, in the y-z plane.
      const ny = tz / tl, nz = -ty / tl, wx = halfX[i], wn = halfPlane[i];
      rings.push([[1, 0.55], [0.6, 1], [-0.6, 1], [-1, 0.55], [-1, -0.55], [-0.6, -1], [0.6, -1], [1, -0.55]]
        .map(([u, v]) => [p[0] + u * wx, p[1] + v * wn * ny, p[2] + v * wn * nz]));
    }
    // A face, wound so its front looks away from `inside`.
    const face = (corners: [number, number, number][], uvs: [number, number][], inside: V3) => {
      const o = this.count;
      corners.forEach((c, k) => this.vertex(c[0], c[1], c[2], uvs[k][0], uvs[k][1]));
      const [a, b, c] = corners;
      const u = sub(b, a), v = sub(c, a);
      const nx = v[1] * u[2] - v[2] * u[1], ny = v[2] * u[0] - v[0] * u[2], nz = v[0] * u[1] - v[1] * u[0];
      const out = (a[0] - inside[0]) * nx + (a[1] - inside[1]) * ny + (a[2] - inside[2]) * nz >= 0;
      for (let k = 1; k + 1 < corners.length; k++) out ? this.tri(o, o + k, o + k + 1) : this.tri(o, o + k + 1, o + k);
    };
    for (let i = 0; i + 1 < n; i++) {
      const inside: V3 = [0, (path[i][1] + path[i + 1][1]) / 2, (path[i][2] + path[i + 1][2]) / 2];
      for (let k = 0; k < 8; k++) {
        const j = (k + 1) % 8;
        face([rings[i][k], rings[i + 1][k], rings[i + 1][j], rings[i][j]], [[k / 8, at[i]], [k / 8, at[i + 1]], [(k + 1) / 8, at[i + 1]], [(k + 1) / 8, at[i]]], inside);
      }
    }
    for (const [i, j] of [[0, 1], [n - 1, n - 2]] as const) face([...rings[i]], rings[i].map(c => [c[0], c[1]] as [number, number]), path[j]);
  }

  /** A surface of revolution about the y axis at (cx, cy, cz): profile points [radius, height]. */
  lathe(profile: readonly (readonly [number, number])[], segments: number, cx = 0, cy = 0, cz = 0, tile = 1) {
    const o = this.count;
    let len = 0;
    for (let i = 0; i < profile.length; i++) {
      const [r, y] = profile[i];
      if (i > 0) len += Math.hypot(r - profile[i - 1][0], y - profile[i - 1][1]);
      for (let k = 0; k <= segments; k++) {
        const a = (k / segments) * Math.PI * 2;
        this.vertex(cx + Math.cos(a) * r, cy + y, cz + Math.sin(a) * r, (k / segments) * Math.max(1, (2 * Math.PI * Math.max(r, 0.05)) / tile), len / tile);
      }
    }
    for (let i = 0; i < profile.length - 1; i++) for (let k = 0; k < segments; k++) {
      const a = o + i * (segments + 1) + k, b = a + 1, c = a + segments + 2, d = a + segments + 1;
      this.indices.push(a, b, c, a, c, d);
    }
    return o;
  }

  /** Append another accumulator. */
  merge(other: Geo) {
    const o = this.count;
    this.positions.push(...other.positions);
    this.normals.push(...other.normals);
    this.uvs.push(...other.uvs);
    if (other.edges.length && !this.edges.length) this.edges = Array(o * 4).fill(0);
    if (other.edges.length || this.edges.length) {
      for (let i = 0; i < other.count * 4; i++) this.edges.push(other.edges[i] ?? 0);
    }
    for (const i of other.indices) this.indices.push(i + o);
    return this;
  }

  /** Smooth normals from the triangles (area-weighted), for shapes built without them. */
  computeNormals(from = 0) {
    const p = this.positions, n = this.normals;
    for (let i = from * 3; i < n.length; i++) n[i] = 0;
    for (let t = 0; t < this.indices.length; t += 3) {
      const a = this.indices[t], b = this.indices[t + 1], c = this.indices[t + 2];
      if (a < from || b < from || c < from) continue;
      const ax = p[b * 3] - p[a * 3], ay = p[b * 3 + 1] - p[a * 3 + 1], az = p[b * 3 + 2] - p[a * 3 + 2];
      const bx = p[c * 3] - p[a * 3], by = p[c * 3 + 1] - p[a * 3 + 1], bz = p[c * 3 + 2] - p[a * 3 + 2];
      // Left-handed: the front face winds clockwise, so the normal is b x a.
      const nx = by * az - bz * ay, ny = bz * ax - bx * az, nz = bx * ay - by * ax;
      for (const v of [a, b, c]) {
        n[v * 3] += nx;
        n[v * 3 + 1] += ny;
        n[v * 3 + 2] += nz;
      }
    }
    for (let v = from; v < this.count; v++) {
      const l = Math.hypot(n[v * 3], n[v * 3 + 1], n[v * 3 + 2]) || 1;
      n[v * 3] /= l;
      n[v * 3 + 1] /= l;
      n[v * 3 + 2] /= l;
    }
  }

  /** Bounds (min, max) of the positions. */
  bounds(): [V3, V3] {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.positions.length; i += 3) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], this.positions[i + k]);
      max[k] = Math.max(max[k], this.positions[i + k]);
    }
    return [min as unknown as V3, max as unknown as V3];
  }

  get triangles() {
    return this.indices.length / 3;
  }
}

export const sub = (a: V3, b: V3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const norm = (a: V3): [number, number, number] => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp3 = (a: V3, b: V3, t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const rings = new Map<number, Float64Array>();
/** The cosine and sine round a tube's ring, worked out once per side count. */
function ring(sides: number) {
  let r = rings.get(sides);
  if (!r) {
    rings.set(sides, (r = new Float64Array((sides + 1) * 2)));
    for (let k = 0; k <= sides; k++) r.set([Math.cos((k / sides) * Math.PI * 2), Math.sin((k / sides) * Math.PI * 2)], k * 2);
  }
  return r;
}

/**
 * Rewrite a tube made by Geo.tube (the same number of points and sides, its
 * first vertex at `at`) along a new path [x, y, z, ...], in place: the same
 * frame carried along it, so ropes that move every frame allocate nothing.
 */
export function retube(positions: Float32Array, normals: Float32Array, at: number, path: ArrayLike<number>, points: number, radius: number, sides: number) {
  const round = ring(sides);
  let ux = 0, uy = 1, uz = 0;
  for (let i = 0; i < points; i++) {
    const a = Math.max(0, i - 1) * 3, b = Math.min(points - 1, i + 1) * 3;
    let tx = path[b] - path[a], ty = path[b + 1] - path[a + 1], tz = path[b + 2] - path[a + 2];
    const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    if (i === 0 && Math.abs(ty) > 0.9) { ux = 1; uy = 0; uz = 0; }
    const d = ux * tx + uy * ty + uz * tz;
    let sx = ux - d * tx, sy = uy - d * ty, sz = uz - d * tz;
    const sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
    sx /= sl; sy /= sl; sz /= sl;
    ux = sx; uy = sy; uz = sz;
    const bx = ty * sz - tz * sy, by = tz * sx - tx * sz, bz = tx * sy - ty * sx;
    for (let k = 0; k <= sides; k++) {
      const c = round[k * 2], s = round[k * 2 + 1];
      const nx = sx * c + bx * s, ny = sy * c + by * s, nz = sz * c + bz * s;
      const v = (at + i * (sides + 1) + k) * 3;
      positions[v] = path[i * 3] + nx * radius;
      positions[v + 1] = path[i * 3 + 1] + ny * radius;
      positions[v + 2] = path[i * 3 + 2] + nz * radius;
      normals[v] = nx;
      normals[v + 1] = ny;
      normals[v + 2] = nz;
    }
  }
}

/** A rope between two points with a sag (metres at mid-span), as path points. */
export function ropePath(a: V3, b: V3, sag: number, n = 8): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = lerp3(a, b, t);
    p[1] -= sag * 4 * t * (1 - t);
    out.push(p);
  }
  return out;
}
