// The Choir Narrows' chart: black spires either side of a crooked channel, the
// low rocks the Choir stands on, and how the ship threads them. The passage has
// no fixed length (a song is as long as its verses), so every place along it is
// worked out from its number. No renderer here.

import { fbm, noise3, normals, type RockMesh } from "./channel.ts";
import { clamp, ease, frac, mix } from "./loose.ts";

/** How fast she is carried through, m/s, and how far apart the rocks are numbered. */
export const PACE = 4.4;
export const STEP = 15;

const pick = (n: number, k: number) => frac(Math.sin(n * 127.1 + k * 311.7) * 43758.5453);

/** The middle of the channel, `z` metres along it. */
export const channelX = (z: number) => 5.5 * Math.sin(z * 0.021) + 2.5 * Math.sin(z * 0.047 + 1.3);

export type Rock = { x: number; z: number; look: number; size: number; turn: number; radius: number; choir: boolean };

/** How many spires, and how wide each is at the water for a size of 1. */
export const LOOKS = [
  { radius: 8, height: 34, seed: 3 }, { radius: 6.2, height: 25, seed: 11 }, { radius: 10.5, height: 46, seed: 23 }, { radius: 5.4, height: 5.2, seed: 37 },
] as const;

/** How much further off the rocks stand on her starboard hand, where the eye goes. */
const OPEN = 13;

/** The rocks numbered `n`: one near the channel on each side, one great spire behind each. */
export function rocksAt(n: number): Rock[] {
  const out: Rock[] = [];
  for (const side of [-1, 1]) {
    const k = n * 2 + (side > 0 ? 1 : 0), r = (i: number) => pick(k, i);
    // Every fourth on each side is a low one with a singer on it.
    const choir = ((n + (side > 0 ? 2 : 0)) % 4 + 4) % 4 === 1, look = choir ? 3 : Math.floor(r(1) * 2.99), size = choir ? 1 : mix(0.75, 1.15, r(2));
    const z = n * STEP + (r(3) - 0.5) * 7, radius = LOOKS[look].radius * size, clear = (choir ? 8 : mix(10, 18, r(4))) + (side > 0 ? OPEN : 0);
    out.push({ x: channelX(z) + side * (clear + radius), z, look, size, turn: r(5) * 6.283, radius, choir });
    if (n % 2 === 0) {
      const zz = z + (r(6) - 0.5) * 12, big = mix(1.35, 2.1, r(7));
      out.push({ x: channelX(zz) + side * (mix(46, 74, r(8)) + 8 * big), z: zz, look: 2, size: big, turn: r(9) * 6.283, radius: LOOKS[2].radius * big, choir: false });
    }
  }
  return out;
}

/** A spire of columned basalt standing in the sea, split and leaning, its top broken off. A low one is nearly flat. */
export function spireMesh(look: number, fine: boolean): RockMesh {
  const { radius: R, height: H, seed } = LOOKS[look], low = H < R * 1.5;
  const cols = fine ? 56 : 32, rows = fine ? 40 : 22, m: RockMesh = { positions: [], normals: [], colors: [], uvs: [], indices: [] };
  const lean = (noise3(seed, 1, 1, 5) - 0.5) * H * 0.28, leanZ = (noise3(seed, 2, 1, 5) - 0.5) * H * 0.2;
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
    const a = (j / cols) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), v = i / rows;
    // Up the side, then in over the top.
    const wall = clamp(v / 0.82, 0, 1), over = clamp((v - 0.82) / 0.18, 0, 1);
    const crest = H * (low ? 0.86 + 0.24 * noise3(ca * 1.6 + 5, 0, sa * 1.6 + 5, seed) : 0.62 + 0.62 * noise3(ca * 1.1 + 5, 0, sa * 1.1 + 5, seed));
    const u = wall * crest / H, y = mix(-3.5, crest, Math.pow(wall, 0.96));
    const taper = low ? 1 - 0.32 * ease(u) : 1 - 0.68 * Math.pow(u, 0.85) + 0.24 * Math.exp(-u * 9);
    // Columns: upright flutes, each broken off at its own ledges.
    const flute = Math.abs(((a * 9.5) / Math.PI + noise3(ca * 2 + 9, y * 0.05, sa * 2 + 9, seed) * 1.6) % 1 - 0.5) * 2;
    const ledge = Math.floor(y / 4.4 + noise3(ca * 3 + 4, 0, sa * 3 + 4, seed + 3) * 5) * 0.37 % 1;
    const rough = (fbm(ca * R * 0.17 + 7, y * 0.14, sa * R * 0.17 + 7, seed + 7, 3) - 0.48) * 0.62 + (flute - 0.5) * 0.09 + (Math.abs(ledge) - 0.5) * 0.12;
    const r = R * Math.max(0.05, taper * (1 + rough)) * (1 - over) + 0.001;
    const bend = Math.pow(clamp(y / H, 0, 1.2), 1.7);
    const x = ca * r + lean * bend, z = sa * r + leanZ * bend, top = over * (noise3(ca * r * 0.5 + 3, 7, sa * r * 0.5 + 3, seed) - 0.5) * H * 0.09;
    m.positions.push(x, y + top, z);
    const wet = 1 - ease((y - 1.4 - 1.2 * noise3(ca * 4 + 3, 0, sa * 4 + 3, seed)) / 1.8), k = (1 - 0.5 * wet) * clamp(0.66 + 0.42 * flute + rough * 0.7, 0.4, 1.15);
    m.colors.push(k, k, k, 1);
    m.uvs.push(j / cols, v);
    m.normals.push(0, 0, 0);
    if (i < rows && j < cols) {
      const p = i * (cols + 1) + j, q = p + 1, s = p + cols + 1, t = s + 1;
      m.indices.push(p, q, s, q, t, s);
    }
  }
  normals(m, cols);
  // Whichever way the winding falls, the rock faces out.
  const mid = Math.floor(rows * 0.4) * (cols + 1) * 3;
  if (m.normals[mid] * (m.positions[mid] - lean * 0.2) < 0) {
    for (let t = 0; t < m.indices.length; t += 3) [m.indices[t + 1], m.indices[t + 2]] = [m.indices[t + 2], m.indices[t + 1]];
    for (let i = 0; i < m.normals.length; i++) m.normals[i] = -m.normals[i];
  }
  return m;
}
