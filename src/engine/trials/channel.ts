// The Gale Reaches' channel in three dimensions, as plain numbers.
//
// The trial's rules run on a flat chart (lib/encounters/aeolus-course.ts): the
// ship held at x 155 while gates come down on her, 400 units of water across.
// Here that chart is laid on the sea. She sails +z; the chart's north shore is
// on her left hand (-x) and its south shore on her right.
//
//   across   0.20 m a unit: the hull's reach (15 units a side) is 3 m, the
//            Farshore's own half beam and a hand's breadth
//   along    0.14 m a unit: 20 to 30 m/s through the narrows, which is as fast
//            as a gale should ever drive her
//
// The rock is raised from the same outline the hull is tested against
// (landEdge), so its waterline is where she strikes. Only this file knows the
// two scales. No renderer here, so Node can test it.

import { FIELD_H, REACH, SHIP_X, SHORE_MARGIN, gateHeadlands, gateTips, landEdge, tipOf, type Headland } from "../../lib/encounters/aeolus-course.ts";

export const ACROSS = 0.2;
export const ALONG = 0.14;

/** Chart to sea: the field's y (0 north, 400 south) as metres to starboard of the channel's middle. */
export const seaX = (y: number) => (y - FIELD_H / 2) * ACROSS;
/** A length across the channel, in metres. */
export const across = (units: number) => units * ACROSS;
/** A place on the chart (field x) as metres along the course, once she has sailed `distance`. */
export const seaZ = (x: number, distance: number) => (x - SHIP_X + distance) * ALONG;

/** The open shores' waterline, metres either side of the middle: where the hull strikes when no headland reaches out. */
export const SHORE_X = (FIELD_H / 2 - (SHORE_MARGIN - REACH)) * ACROSS;

type Gate = { x: number; center: number; gap: number; look?: number };
/** A gate laid on the sea: its narrows' middle (z), its two tips (x) and its two headlands. It never moves again. */
export type Narrows = { z: number; left: number; right: number; look: number; far: Headland; near: Headland };

export function narrowsOf(g: Gate, distance: number): Narrows {
  const tips = gateTips(g), look = g.look ?? 0;
  return { z: seaZ(g.x, distance), left: seaX(tips.far), right: seaX(tips.near), look, ...gateHeadlands(look) };
}

/** Where a headland begins and ends along the course, metres from its tip. */
export function headlandSpan(h: Headland): [number, number] {
  const tip = tipOf(h.shore, h.side), u = h.flip ? 1 - tip.u : tip.u;
  return [-u * h.width * ALONG, (1 - u) * h.width * ALONG];
}

/**
 * How far a headland's waterline lies from its tip's, `dz` metres along from the tip: metres to starboard (a left
 * headland's is 0 or less, a right one's 0 or more), or null where it holds no land.
 */
export function headlandEdge(h: Headland, dz: number): number | null {
  const y = landEdge(h, 0, dz / ALONG);
  return Number.isFinite(y) ? y * ACROSS : null;
}

/** The clear water at `z`: the left and right waterlines (x) among the narrows given. */
export function waterlineAt(z: number, narrows: readonly Narrows[], out: [number, number] = [0, 0]): [number, number] {
  out[0] = -SHORE_X;
  out[1] = SHORE_X;
  for (const n of narrows) {
    const dz = z - n.z;
    if (Math.abs(dz) > 60) continue;
    const l = headlandEdge(n.far, dz), r = headlandEdge(n.near, dz);
    if (l !== null) out[0] = Math.max(out[0], n.left + l);
    if (r !== null) out[1] = Math.min(out[1], n.right + r);
  }
  return out;
}

// ---------------------------------------------------------------- the noise --

const fract = (v: number) => v - Math.floor(v);
const lattice = (x: number, y: number, z: number, seed: number) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453);
const ease = (t: number) => t * t * (3 - 2 * t);

/** Value noise, 0 - 1. With `wrap`, it repeats every `wrap` cells along z. */
export function noise3(x: number, y: number, z: number, seed = 0, wrap = 0) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = ease(x - i), v = ease(y - j), w = ease(z - k);
  const kz = (n: number) => (wrap ? ((n % wrap) + wrap) % wrap : n);
  const k0 = kz(k), k1 = kz(k + 1);
  const row = (jj: number, kk: number) => lattice(i, jj, kk, seed) * (1 - u) + lattice(i + 1, jj, kk, seed) * u;
  return (row(j, k0) * (1 - v) + row(j + 1, k0) * v) * (1 - w) + (row(j, k1) * (1 - v) + row(j + 1, k1) * v) * w;
}

export function fbm(x: number, y: number, z: number, seed: number, octaves: number, wrap = 0) {
  let sum = 0, amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise3(x, y, z, seed + o * 7, wrap) * amp;
    total += amp;
    x *= 2; y *= 2; z *= 2; wrap *= 2; amp *= 0.5;
  }
  return sum / total;
}

const step = (a: number, b: number, v: number) => ease(Math.max(0, Math.min(1, (v - a) / (b - a))));

// ---------------------------------------------------------------- the rock --

/** A mesh as arrays (Babylon's left-handed winding), with a shade per vertex (rgba) for the wet and the clefts. */
export type RockMesh = { positions: number[]; normals: number[]; colors: number[]; uvs: number[]; indices: number[] };

/**
 * The rock's height `d` metres in from the water: it stands almost sheer out of the sea, broken by two ledges, to a
 * rough top. `top` is how high that is here.
 */
function cliff(d: number, top: number) {
  if (d <= 0) return Math.max(-5, d * 1.9);
  const wall = 0.52 * step(0, 1.5, d) + 0.3 * step(2.1, 4, d) + 0.18 * step(5, 9.5, d);
  return top * wall;
}

/** Shades a finished sheet: dark and wet to the splash line, weed at the water, darker in the clefts. */
function shade(x: number, y: number, z: number, hollow: number, seed: number, wrap = 0): [number, number, number, number] {
  const line = 1.5 + 1.6 * noise3(x * 0.16, 0, z * 0.16, seed + 3, wrap ? wrap * 0.16 : 0);
  const wet = 1 - step(line - 0.7, line + 0.9, y), weed = (1 - step(0.15, 1.15, y)) * 0.7;
  const k = (1 - 0.5 * wet) * (0.62 + 0.5 * hollow);
  return [k * (1 - 0.42 * weed), k * (1 - 0.18 * weed), k * (1 - 0.5 * weed), 1];
}

function sheet(rows: number, cols: number, at: (i: number, j: number) => { p: [number, number, number]; c: [number, number, number, number] }, flip: boolean): RockMesh {
  const m: RockMesh = { positions: [], normals: [], colors: [], uvs: [], indices: [] };
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
    const { p, c } = at(i, j);
    m.positions.push(...p);
    m.colors.push(...c);
    m.uvs.push(j / cols, i / rows);
    m.normals.push(0, 0, 0);
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
    if (flip) m.indices.push(a, b, c, b, d, c);
    else m.indices.push(a, c, b, b, c, d);
  }
  return m;
}

export function normals(m: RockMesh, seam = 0) {
  const { positions: P, normals: N, indices: I } = m;
  N.fill(0);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    // Clockwise is the front in a left-handed frame: v x u, as in Geo.computeNormals.
    const nx = vy * uz - vz * uy, ny = vz * ux - vx * uz, nz = vx * uy - vy * ux;
    for (const v of [a, b, c]) { N[v] += nx; N[v + 1] += ny; N[v + 2] += nz; }
  }
  // A strip whose two ends meet its neighbours': both ends take the same normals, so no line shows.
  if (seam) for (let i = 0; i < P.length / 3 / (seam + 1); i++) {
    const a = i * (seam + 1) * 3, b = a + seam * 3;
    for (let k = 0; k < 3; k++) N[a + k] = N[b + k] = N[a + k] + N[b + k];
  }
  for (let v = 0; v < N.length; v += 3) {
    const l = Math.hypot(N[v], N[v + 1], N[v + 2]) || 1;
    N[v] /= l; N[v + 1] /= l; N[v + 2] /= l;
  }
  return m;
}

/** How far inland a headland is built: past the open shore behind it, wherever its tip stands. */
const INLAND = 46;

/**
 * One headland, its tip's waterline at the origin and its land running away from the channel (to -x for a left
 * one). `detail` 0 or 1.
 */
export function headlandMesh(h: Headland, detail: 0 | 1 = 1): RockMesh {
  const [z0, z1] = headlandSpan(h), side = h.side === "far" ? -1 : 1;
  const cols = detail ? 92 : 48, rows = detail ? 40 : 24;
  const seed = 11 + z1 * 3.7 + (h.side === "far" ? 0 : 40);
  // The outline, a little closer than the columns, for the distance to the water in any direction.
  const line: [number, number][] = [];
  for (let i = 0; i <= 160; i++) {
    const z = z0 + ((z1 - z0) * i) / 160, e = headlandEdge(h, Math.max(z0 + 1e-6, Math.min(z1 - 1e-6, z)));
    line.push([z, e === null ? (line.at(-1)?.[1] ?? 0) : e * side]);
  }
  const edge = (z: number) => {
    const e = headlandEdge(h, Math.max(z0 + 1e-6, Math.min(z1 - 1e-6, z)));
    return e === null ? 0 : e * side;
  };
  // The two ends run off into the sea, so the sheet starts and stops under water.
  const spread = 1.6;
  const height = (inland: number, z: number) => {
    // The nearest water: straight out to the channel, or round either end.
    let d = Math.min(z - z0, z1 - z);
    if (d > -2.4) {
      let near = 1e9;
      for (let i = 0; i <= 160; i += 2) near = Math.min(near, (z - line[i][0]) ** 2 + (inland - line[i][1]) ** 2);
      const out = inland - edge(z);
      d = Math.min(d, out < 0 ? -Math.sqrt(near) : Math.sqrt(near));
    }
    const rough = (fbm(inland * 0.11, 1, z * 0.11, seed, 4) - 0.5) * 2;
    // Low at the point, then the height of the coast behind it.
    const top = 8.4 + 9.5 * step(3, 26, inland) + rough * 5.2 + 2.6 * (fbm(inland * 0.42, 7, z * 0.42, seed, 3) - 0.5);
    // The wall is cut back in buttresses and gullies: never out past the waterline the hull is tested on.
    const gully = 1.9 * fbm(z * 0.3, inland * 0.1, 3, seed + 5, 3) * step(0.4, 2.4, d);
    return cliff(d - gully, Math.max(3.4, top));
  };
  const m = sheet(rows, cols, (i, j) => {
    const z = z0 - spread + ((z1 - z0 + spread * 2) * j) / cols;
    // Rows close together on the wall, wide apart on top.
    const v = i / rows, d = -1.6 + (INLAND + 1.6) * Math.pow(v, 1.9);
    const inland = edge(z) + d, y = height(inland, z);
    const lean = y > 0.6 ? 0.9 * (fbm(inland * 0.35, y * 0.42, z * 0.35, seed + 9, 3) - 0.5) * step(0.6, 3, y) : 0;
    const about = (height(inland, z - 1.1) + height(inland, z + 1.1) + height(inland + 1.1, z) + height(inland - 1.1, z)) / 4;
    return { p: [side * (inland + Math.max(0, lean)), y, z], c: shade(inland, y, z, Math.max(0, Math.min(1, 0.6 + (y - about) * 0.5)), seed) };
  }, side < 0);
  return normals(m);
}

/** The open coast repeats after this many metres. */
export const COAST_PERIOD = 128;
/** How far the coast's rock stands clear of the line the hull is tested on, at most. */
export const COAST_SLACK = 1.4;

/** A length of the open coast, its waterline at x = 0 and its land running to -x (side -1) or +x, one period long. */
export function coastMesh(side: -1 | 1, detail: 0 | 1 = 1): RockMesh {
  const cols = detail ? 96 : 56, rows = detail ? 34 : 20, seed = side < 0 ? 71 : 137;
  const L = COAST_PERIOD, W = (cells: number) => cells;
  const line = (z: number) => COAST_SLACK * noise3(0, 5, (z / L) * W(16), seed, 16);
  const height = (d: number, z: number) => {
    const g = 2.4 * noise3(d * 0.08, 2, (z / L) * W(32), seed + 2, 32) * step(0.3, 3, d);
    const roll = noise3(d * 0.03, 9, (z / L) * W(5), seed + 4, 5), rough = noise3(d * 0.16, 4, (z / L) * W(20), seed + 6, 20), fine = noise3(d * 0.5, 1, (z / L) * W(64), seed + 8, 64);
    const top = 9 + 15 * roll + 13 * step(8, 40, d) * (0.45 + roll) + 5 * (rough - 0.5) + 2 * (fine - 0.5);
    return cliff(d - g, Math.max(5, top));
  };
  const m = sheet(rows, cols, (i, j) => {
    const z = (L * j) / cols - L / 2;
    const v = i / rows, d = -2 + 74 * Math.pow(v, 2), y = height(d, z);
    const about = (height(d, z - 1.3) + height(d, z + 1.3) + height(d + 1.3, z) + height(d - 1.3, z)) / 4;
    return { p: [side * (line(z) + d), y, z], c: shade(d, y, z / L * 100, Math.max(0, Math.min(1, 0.6 + (y - about) * 0.45)), seed) };
  }, side < 0);
  return normals(m, cols);
}

// ------------------------------------------------------- the sea by the rock --

/** The coast's distance field: `COLS` across `WIDTH` metres of channel by `ROWS` along `LENGTH`, wrapping along z. */
export const SHORE_MAP = { width: 96, length: 256, cols: 96, rows: 256, range: 92, offset: 12 } as const;

const tmp: [number, number] = [0, 0];

/**
 * Write the rows of the shore map between two places on the course: how far each patch of water lies from the rock
 * (m; under the rock, negative), packed as the ocean's shader reads it. The map wraps, so the ship carries it along.
 */
export function writeShore(map: Uint8Array, narrows: readonly Narrows[], from: number, to: number) {
  const { width, length, cols, rows, range, offset } = SHORE_MAP, cell = length / rows, reach = 14;
  const first = Math.floor(from / cell), last = Math.ceil(to / cell);
  // The two waterlines, a sample a metre, beyond both ends by the reach.
  const n = last - first + 1 + 2 * reach, left = new Float64Array(n), right = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    waterlineAt((first - reach + i) * cell, narrows, tmp);
    left[i] = tmp[0];
    right[i] = tmp[1];
  }
  for (let r = first; r <= last; r++) {
    const row = (((r % rows) + rows) % rows) * cols, at = r - first + reach;
    for (let c = 0; c < cols; c++) {
      const x = ((c + 0.5) / cols - 0.5) * width;
      let out = 1e9, inside = -1e9;
      const under = x < left[at] || x > right[at];
      for (let k = -reach; k <= reach; k++) {
        const dz = k * cell, l = left[at + k], rr = right[at + k];
        if (!under) {
          const dx = Math.max(0, Math.min(x - l, rr - x));
          out = Math.min(out, dx * dx + dz * dz);
        } else if (x >= l && x <= rr) inside = Math.max(inside, -Math.abs(dz));
      }
      const d = under ? Math.max(inside, -Math.max(left[at] - x, x - right[at])) : Math.sqrt(out);
      map[row + c] = Math.max(0, Math.min(255, Math.round(((d + offset) / range) * 255)));
    }
  }
}

/** The distance to the rock at a point of the channel, read back from the map (m). */
export function shoreDistance(map: Uint8Array, x: number, z: number) {
  const { width, length, cols, rows, range, offset } = SHORE_MAP;
  const c = Math.max(0, Math.min(cols - 1, Math.floor((x / width + 0.5) * cols))), r = Math.floor((z / length) * rows);
  return (map[(((r % rows) + rows) % rows) * cols + c] / 255) * range - offset;
}
