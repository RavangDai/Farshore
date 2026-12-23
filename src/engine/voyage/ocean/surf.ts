// Where the swell breaks on a coast: places just off the rock, picked from the
// coastline distance field (the same one the sea shader reads), each throwing
// its spray on its own beat (particles.ts draws it). Pure maths, so it can be
// checked without a browser.

import { seeded } from "../../../lib/cinema/detail-layers.ts";

/** A place on a coast where the swell breaks: where, the way out to sea, its size, and its own beat. */
export type Surf = { x: number; z: number; ox: number; oz: number; size: number; phase: number; period: number };

/** The field's metres across, and its signed distance range (build-gale-kit.py): positive over the water. */
const SPAN = 512;
const distance = (v: number) => (v / 255) * 92 - 12;

/**
 * Up to `count` breaking places on the side of the island facing `toward`, at least `spacing` metres apart.
 * `frame` is the island's placement as the sea shader takes it: its x, z, and the cosine and sine of its yaw.
 */
export function surfAnchors(
  field: Uint8Array, size: number, frame: readonly [number, number, number, number],
  toward: readonly [number, number], count: number, seed: number, spacing = 18,
): Surf[] {
  const [x0, z0, cos, sin] = frame;
  // Island frame (the field's) to world: the inverse of the shader's rotation.
  const turn = (a: number, b: number) => [cos * a + sin * b, -sin * a + cos * b] as const;
  const front = [toward[0] - x0, toward[1] - z0], length = Math.hypot(front[0], front[1]) || 1;
  const at = (i: number, j: number) => distance(field[Math.max(0, Math.min(size - 1, j)) * size + Math.max(0, Math.min(size - 1, i))]);
  const near: { x: number; z: number; ox: number; oz: number; key: number }[] = [];
  const random = seeded(seed);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const d = at(i, j);
    if (d < 0.5 || d > 4.5) continue;
    const [fx, fz] = turn(((i + 0.5) / size - 0.5) * SPAN, ((j + 0.5) / size - 0.5) * SPAN);
    // Only the coast that faces her (within about 70 degrees of the way to her).
    if ((fx * front[0] + fz * front[1]) / ((Math.hypot(fx, fz) || 1) * length) < 0.35) continue;
    const [gx, gz] = turn(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1));
    const g = Math.hypot(gx, gz);
    if (g < 1e-3) continue;
    near.push({ x: x0 + fx, z: z0 + fz, ox: gx / g, oz: gz / g, key: random() });
  }
  near.sort((a, b) => a.key - b.key);
  const out: Surf[] = [];
  for (const c of near) {
    if (out.length >= count) break;
    if (out.some(s => Math.hypot(s.x - c.x, s.z - c.z) < spacing)) continue;
    const period = 4.5 + random() * 3.5;
    out.push({ x: c.x, z: c.z, ox: c.ox, oz: c.oz, size: 0.7 + random() * 0.8, phase: random() * period, period });
  }
  return out;
}
