// The Gullet Strait's chart: where the whirlpool lies, how the sea sinks into
// it, and the crag Vhorrak's tendrils come out of. The ship's hull, the ocean's
// shader and the rock all read these same numbers. No renderer here.
//
// She sails up +z, out of the whirlpool at the origin toward open water. The
// crag runs along her port side (-x) and turns away where the strait ends.

import { fbm, noise3, normals, type RockMesh } from "./channel.ts";
import { clamp, ease, mix } from "./loose.ts";

/** Metres of sea to a metre of the rules' strait (strait-physics.ts): 200 of theirs are 80 here. */
export const REACH = 0.4;
export const shipZ = (pos: number) => pos * REACH;

/** The whirlpool: how deep its throat is, and how wide the bowl. */
export const POOL = { depth: 11, bowl: 7.5 } as const;

/** How far the sea has sunk `r` metres from the eye, 0 - 1 of its depth. */
export const sunk = (r: number) => 1 / (1 + (r * r) / (POOL.bowl * POOL.bowl));

/** The foot of the crag: straight along the strait, then round its end in an arc. */
export const CRAG = { x: -27, turn: 100, radius: 52 } as const;

/** Metres of open water between a place and the crag's foot (negative: under the rock). */
export function offCrag(x: number, z: number) {
  if (z <= CRAG.turn) return x - CRAG.x;
  return Math.hypot(x - (CRAG.x - CRAG.radius), z - CRAG.turn) - CRAG.radius;
}

/** The six dens: how far along the strait, how high, how wide the mouth. Two to a lane: high, middle, low. */
export const DENS = [
  { z: 50, y: 15.5, r: 3.7 }, { z: 84, y: 16.5, r: 3.8 },
  { z: 60, y: 10, r: 3.5 }, { z: 77, y: 9.6, r: 3.8 },
  { z: 69, y: 4.8, r: 3.4 }, { z: 93, y: 5.2, r: 3.6 },
] as const;

/** The crag: a sheer wall of broken rock with the dens' mouths in it, and rough ground on top. */
export function cragMesh(fine: boolean): RockMesh {
  const from = -120, straight = CRAG.turn - from, arc = (CRAG.radius * Math.PI) / 2, total = straight + arc;
  const cols = fine ? 230 : 130, rows = fine ? 46 : 28, wall = Math.round(rows * 0.72);
  const m: RockMesh = { positions: [], normals: [], colors: [], uvs: [], indices: [] };
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
    const s = (j / cols) * total, turning = Math.max(0, s - straight) / CRAG.radius;
    // The foot, and the way inland from it.
    const inX = -Math.cos(turning), inZ = -Math.sin(turning);
    const fx = CRAG.x - CRAG.radius - inX * CRAG.radius, fz = s <= straight ? from + s : CRAG.turn - inZ * CRAG.radius;
    // Peaks over the dens, a saddle where the light comes through, and the end stepping down to the sea.
    const peak = Math.exp(-(((s + from - 66) / 34) ** 2)), low = ease((s - straight - 10) / 60);
    const top = (13.5 + 11 * peak + 11 * (noise3(0, 3, s * 0.045, 31) - 0.4) + 6 * (noise3(0, 5, s * 0.16, 33) - 0.5)) * (1 - 0.62 * low);
    let y: number, d: number, dark = 1;
    if (i <= wall) {
      const u = i / wall;
      y = mix(-3, top, Math.pow(u, 1.12));
      // Leaning back a little, cut by gullies, stepped by ledges, rough all over.
      const face = clamp(y / Math.max(1, top), 0, 1);
      d = 4.5 * face * face + 5.5 * (fbm(s * 0.055, y * 0.03, 1, 41, 3) - 0.42) * ease(y / 3 + 0.4) + 2.6 * (noise3(s * 0.2, y * 0.16, 2, 43) - 0.5) + 1.1 * (noise3(s * 0.55, y * 0.5, 3, 47) - 0.5);
      d += 0.9 * Math.abs(((y + 3 * noise3(s * 0.08, 0, 0, 49)) / 5.5) % 1 - 0.5);
      for (const den of DENS) {
        const off = Math.hypot((s + from - den.z) / den.r, (y - den.y) / (den.r * 0.9)), in01 = 1 - ease((off - 0.55) / 0.75);
        d += in01 * 5.5;
        dark *= 1 - 0.93 * in01;
      }
    } else {
      const u = (i - wall) / (rows - wall), in0 = 4.5 + u * u * 46;
      d = in0;
      y = top + (fbm(s * 0.07, 1, in0 * 0.08, 51, 4) - 0.45) * 13 * ease(u * 2.2) + 7 * u;
    }
    const line = 1.7 + 1.6 * noise3(s * 0.16, 0, 0, 53), wet = 1 - ease((y - line + 0.7) / 1.8), weed = (1 - ease((y - 0.2) / 1.1)) * 0.7;
    const cleft = clamp(1.16 - 0.75 * (fbm(s * 0.24, y * 0.2, 4, 57, 3) * 1.4 - 0.2), 0.45, 1.1), k = (1 - 0.45 * wet) * cleft * dark;
    m.positions.push(fx + inX * d, y, fz + inZ * d);
    m.colors.push(k * (1 - 0.42 * weed), k * (1 - 0.18 * weed), k * (1 - 0.5 * weed), 1);
    m.uvs.push(s / 6, y / 6);
    m.normals.push(0, 0, 0);
    if (i < rows && j < cols) {
      const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, e = c + 1;
      m.indices.push(a, b, c, b, e, c);
    }
  }
  normals(m);
  // Whichever way the winding falls, the wall faces the strait.
  const mid = (Math.floor(wall / 2) * (cols + 1) + Math.floor(cols / 4)) * 3;
  if (m.normals[mid] < 0) {
    for (let t = 0; t < m.indices.length; t += 3) [m.indices[t + 1], m.indices[t + 2]] = [m.indices[t + 2], m.indices[t + 1]];
    for (let v = 0; v < m.normals.length; v++) m.normals[v] = -m.normals[v];
  }
  return m;
}
