// What the trials' stages share: loose water and wind thrown off the sea, and the small sums that ease it all.

import type { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { QuadBatch } from "../voyage/particles.ts";

export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const ease = (k: number) => { const t = clamp(k, 0, 1); return t * t * (3 - 2 * t); };
export const bell = (p: number, points: readonly (readonly [number, number])[]) => {
  for (let i = 1; i < points.length; i++) if (p <= points[i][0]) {
    const [a, va] = points[i - 1], [b, vb] = points[i];
    return mix(va, vb, ease((p - a) / Math.max(1e-6, b - a)));
  }
  return points[points.length - 1][1];
};

export const frac = (v: number) => v - Math.floor(v);

/** Loose water and wind: droplets, mist and spindrift, each simply thrown and forgotten. */
export class Loose {
  private readonly n: number;
  private readonly p: Float32Array;
  private next = 0;
  constructor(n: number) {
    this.n = n;
    // x y z, vx vy vz, age life, size grow, alpha, gravity
    this.p = new Float32Array(n * 12);
  }
  throw(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, grow: number, alpha: number, gravity: number) {
    this.p.set([x, y, z, vx, vy, vz, 0, life, size, grow, alpha, gravity], this.next * 12);
    this.next = (this.next + 1) % this.n;
  }
  step(dt: number, wind: Vector3) {
    const p = this.p;
    for (let o = 0; o < p.length; o += 12) {
      if (p[o + 7] <= 0) continue;
      p[o + 6] += dt;
      if (p[o + 6] >= p[o + 7]) { p[o + 7] = 0; continue; }
      const k = Math.min(1, dt * (p[o + 11] ? 0.7 : 2.4));
      p[o + 3] += (wind.x - p[o + 3]) * k;
      p[o + 5] += (wind.z - p[o + 5]) * k;
      p[o + 4] -= p[o + 11] * dt;
      p[o] += p[o + 3] * dt;
      p[o + 1] += p[o + 4] * dt;
      p[o + 2] += p[o + 5] * dt;
    }
  }
  draw(batch: QuadBatch, light: Color3, eye: Vector3, density: number) {
    const p = this.p;
    for (let o = 0; o < p.length; o += 12) {
      if (p[o + 7] <= 0) continue;
      const u = p[o + 6] / p[o + 7], far = Math.hypot(p[o] - eye.x, p[o + 1] - eye.y, p[o + 2] - eye.z);
      const a = p[o + 10] * Math.min(1, u * 7) * (1 - u) * Math.exp(-far * density) * Math.min(1, Math.max(0, (far - 2) / 6));
      const drop = p[o + 11] > 0;
      batch.quad(p[o], p[o + 1], p[o + 2], p[o + 8] + p[o + 9] * p[o + 6], light.r, light.g, light.b, a, p[o + 3], p[o + 4], p[o + 5], drop ? 0.05 : p[o + 9] > 0 ? 0 : 0.16);
    }
  }
}
