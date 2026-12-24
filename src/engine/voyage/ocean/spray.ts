// White water thrown into the air (M4.5): the splash of every oar blade at the
// catch and its drip as it leaves, and the bow throwing spray as she drives
// into the swell (streaked droplets, a thin mist, a burst when she plunges).
// Every droplet is a pure function of time (its birth, its seeded launch,
// ballistics since), so a seek or a dropped frame shows exactly what a smooth
// run would: nothing is simulated step by step.
//
// One mesh of camera-facing quads, rebuilt in place each frame (no allocation).

import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { Scene } from "@babylonjs/core/scene";
import type { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { paintedTexture } from "../../world/environment/world-materials.ts";
import { DRIVE, bladeAt, lastOarCatch, oarAt } from "../../../lib/story/voyage-deck.ts";
import { FARSHORE, halfWidthAt } from "../../../systems/ship/farshore-layout.ts";
import { writeVertices } from "../../ships/write-vertices.ts";

const G = -9.8;

/** A seeded unit random from integers (stable across runs). */
export function rand(a: number, b: number, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export type SprayState = {
  t: number;
  /** The stroke period (s) and oars per side. */
  period: number;
  oars: number;
  /** The ship's speed (m/s), the sea's storm level, and how hard the bow is driving down now (0 - 1). */
  speed: number;
  storm: number;
  plunge: number;
  /** Times a sea breaks over the stem (a scripted crossing). */
  bursts?: readonly number[];
  water(x: number, z: number, at: number): number;
};

export class Spray {
  readonly mesh: Mesh;
  private readonly material: StandardMaterial;
  private readonly texture: DynamicTexture;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly uv: Float32Array;
  private readonly capacity: number;
  private used = 0;
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly p = new Vector3();
  private readonly shipM = new Matrix();

  constructor(scene: Scene, capacity: number, tint: Color3) {
    this.capacity = capacity;
    const n = capacity;
    this.pos = new Float32Array(n * 12);
    this.col = new Float32Array(n * 16);
    const uv = (this.uv = new Float32Array(n * 8)), idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      uv.set([0, 0, 0.5, 0, 0.5, 1, 0, 1], i * 8);
      const o = i * 4;
      idx.set([o, o + 2, o + 1, o, o + 3, o + 2], i * 6);
    }
    this.mesh = new Mesh("voyage-spray", scene);
    const data = new VertexData();
    data.positions = this.pos;
    data.colors = this.col;
    data.uvs = uv;
    data.indices = idx;
    data.applyToMesh(this.mesh, true);
    this.mesh.hasVertexAlpha = true;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
    // Two sprites side by side: mist (a clutch of droplets, dense at the middle, over a faint bloom) and one
    // drop. A soft disc reads as a blob of smoke.
    this.texture = paintedTexture("voyage-spray", scene, 256, 128, (ctx, width, h) => {
      const w = width / 2;
      ctx.clearRect(0, 0, w, h);
      const dot = (x: number, y: number, r: number, alpha: number) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(255,255,255,${alpha})`);
        g.addColorStop(0.5, `rgba(255,255,255,${alpha * 0.55})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      };
      dot(w / 2, h / 2, w * 0.46, 0.28);
      for (let i = 0; i < 170; i++) {
        const d = Math.pow(rand(i, 41, 3), 0.7) * w * 0.42, a = rand(i, 43, 5) * Math.PI * 2;
        dot(w / 2 + Math.cos(a) * d, h / 2 + Math.sin(a) * d, 0.8 + rand(i, 47, 7) * 2.8, 0.45 + 0.55 * rand(i, 53, 9));
      }
      dot(w * 1.5, h / 2, w * 0.46, 1);
    }, true);
    this.texture.hasAlpha = true;
    const m = (this.material = new StandardMaterial("voyage-spray", scene));
    m.disableLighting = true;
    m.diffuseTexture = this.texture;
    m.useAlphaFromDiffuseTexture = true;
    m.diffuseColor = tint;
    m.emissiveColor = Color3.White();
    m.linkEmissiveWithDiffuse = true;
    m.specularColor = Color3.Black();
    m.disableDepthWrite = true;
    m.backFaceCulling = false;
    this.mesh.material = m;
    this.mesh.alphaIndex = 8;
  }

  /**
   * One sprite of spray: world position, radius, opacity; with a velocity, drawn out along its flight
   * (`blur` seconds of it), as a fast drop smears across a frame.
   */
  private drop(x: number, y: number, z: number, r: number, a: number, vx = 0, vy = 0, vz = 0, blur = 0, mist = false) {
    if (this.used >= this.capacity || a <= 0.01) return;
    const i = this.used++;
    const u0 = mist ? 0 : 0.5, u1 = u0 + 0.5, t = this.uv, o8 = i * 8;
    t[o8] = u0; t[o8 + 2] = u1; t[o8 + 4] = u1; t[o8 + 6] = u0;
    const R = this.right, U = this.up, P = this.pos, C = this.col;
    // The flight as the camera sees it: its direction on the screen's axes.
    let ux = 1, uy = 0, stretch = 0;
    if (blur > 0) {
      const sx = vx * R.x + vy * R.y + vz * R.z, sy = vx * U.x + vy * U.y + vz * U.z, speed = Math.hypot(sx, sy);
      if (speed > 0.05) {
        ux = sx / speed;
        uy = sy / speed;
        stretch = speed * blur;
      }
    }
    const along = r + stretch;
    const o = i * 12;
    for (let k = 0; k < 4; k++) {
      const sx = (k === 0 || k === 3 ? -1 : 1) * along, sy = (k < 2 ? -1 : 1) * r;
      const rx = ux * sx - uy * sy, ry = uy * sx + ux * sy;
      P[o + k * 3] = x + R.x * rx + U.x * ry;
      P[o + k * 3 + 1] = y + R.y * rx + U.y * ry;
      P[o + k * 3 + 2] = z + R.z * rx + U.z * ry;
      C[i * 16 + k * 4] = 1;
      C[i * 16 + k * 4 + 1] = 1;
      C[i * 16 + k * 4 + 2] = 1;
      C[i * 16 + k * 4 + 3] = a;
    }
  }

  /**
   * Rebuild for time `s.t`. `ship` is her world matrix now; the water a splash
   * was thrown from has since fallen astern by her speed times its age.
   */
  update(s: SprayState, ship: Matrix, camera: Camera, density = 1) {
    this.used = 0;
    const view = camera.getViewMatrix();
    // The camera's right and up in the world (rows of the view matrix).
    this.right.set(view.m[0], view.m[4], view.m[8]);
    this.up.set(view.m[1], view.m[5], view.m[9]);
    this.shipM.copyFrom(ship);
    const t = s.t;
    // A sea over the stem: a sheet of droplets thrown up and aft across the foredeck, with a few clouds of mist.
    // First, so a crowded frame drops the lesser spray rather than this.
    for (const at of s.bursts ?? []) {
      const since = t - at;
      if (since < 0 || since > 2) continue;
      const count = Math.round(300 * density);
      for (let i = 0; i < count; i++) {
        const r1 = rand(i, 61, 17), r2 = rand(i, 67, 29), r3 = rand(i, 71, 41), r4 = rand(i, 73, 53);
        const age = since - r4 * r4 * 0.32;
        if (age < 0) continue;
        const side = i % 2 ? 1 : -1;
        const vx = side * (0.25 + r1 * r1 * 3.2), vy = 1.4 + r2 * 5.4, vz = -0.5 - r3 * 3.4;
        // Over the stem's head from just ahead of her, so the sheet comes back across the foredeck.
        const y = 2.75 + vy * age + 0.5 * G * age * age;
        if (y < 0.6) continue;
        Vector3.TransformCoordinatesFromFloatsToRef(side * r3 * 0.8 + vx * age, y, FARSHORE.stem.z + 0.15 - r1 * 0.5 + vz * age, this.shipM, this.p);
        // A drop near the lens would smear across the frame: it stays small there, streaks less and fades.
        const far = Vector3.Distance(this.p, camera.globalPosition);
        const near = Math.min(1, Math.max(0, (far - 1.1) / 1.9));
        this.drop(this.p.x, this.p.y, this.p.z, Math.min(0.018 + r2 * r2 * 0.065, far * 0.011), 0.95 * near * Math.min(1, age * 14) * Math.max(0, 1 - age / 1.6), vx, vy + G * age, vz, 0.022 * near * near);
      }
      for (let i = 0; i < 10; i++) {
        const r1 = rand(i, 79, 3), r2 = rand(i, 83, 7), side = i % 2 ? 1 : -1;
        const age = since - r2 * 0.2;
        if (age < 0) continue;
        Vector3.TransformCoordinatesFromFloatsToRef(side * (0.2 + r1 * 1.2) * (1 + age), 2.85 + r2 * 0.9 + 1.7 * age - 1.2 * age * age,
          FARSHORE.stem.z + 0.1 - r1 * 0.6 - 1.3 * age, this.shipM, this.p);
        const near = Math.min(1, Vector3.Distance(this.p, camera.globalPosition) / 2.4);
        this.drop(this.p.x, this.p.y, this.p.z, 0.26 + age * 0.45 + r1 * 0.18, 0.36 * near * near * Math.min(1, age * 9) * Math.max(0, 1 - age / 1.4), 0, 0, 0, 0, true);
      }
      // The same sea breaks off both cheeks at the waterline: a sheet thrown out and up on each side of the
      // stem, falling astern, with cloud hanging where it left the planks.
      for (const side of [-1, 1]) {
        const salt = side > 0 ? 131 : 137, sheet = Math.round(130 * density);
        for (let i = 0; i < sheet; i++) {
          const r1 = rand(i, salt, 5), r2 = rand(i, salt, 11), r3 = rand(i, salt, 17), r4 = rand(i, salt, 23);
          const age = since - r4 * 0.25;
          if (age < 0) continue;
          const z = FARSHORE.stem.z - 0.5 - r1 * r1 * 3.6;
          const vx = side * (1.1 + r2 * r2 * 4.4), vy = 2.2 + r3 * (5.8 - r1 * 2.6), vz = -0.5 - r2 * 1.4;
          const y = 0.3 + vy * age + 0.5 * G * age * age;
          if (y < -0.1) continue;
          Vector3.TransformCoordinatesFromFloatsToRef(side * (halfWidthAt(z, 0.25) + 0.05) + vx * age, y, z + vz * age, this.shipM, this.p);
          const far = Vector3.Distance(this.p, camera.globalPosition);
          const near = Math.min(1, Math.max(0, (far - 1.1) / 1.9));
          this.drop(this.p.x, this.p.y, this.p.z, Math.min(0.022 + r2 * r2 * 0.085, far * 0.011), 0.9 * near * Math.min(1, age * 12) * Math.max(0, 1 - age / 1.7), vx, vy + G * age, vz, 0.028 * near * near);
        }
        for (let i = 0; i < 8; i++) {
          const r1 = rand(i, salt + 1, 3), r2 = rand(i, salt + 1, 7);
          const age = since - r2 * 0.18;
          if (age < 0) continue;
          const z = FARSHORE.stem.z - 0.8 - i * 0.42;
          Vector3.TransformCoordinatesFromFloatsToRef(side * (halfWidthAt(z, 0.25) + 0.3 + (1.2 + r1 * 1.6) * age), 0.45 + r1 * 0.5 + 1.9 * age - 1.3 * age * age,
            z - 1.1 * age, this.shipM, this.p);
          const near = Math.min(1, Vector3.Distance(this.p, camera.globalPosition) / 2.4);
          this.drop(this.p.x, this.p.y, this.p.z, 0.32 + age * 0.55 + r2 * 0.22, 0.4 * near * near * Math.min(1, age * 8) * Math.max(0, 1 - age / 1.6), 0, 0, 0, 0, true);
        }
      }
    }
    const perBlade = Math.max(2, Math.round(7 * density));
    const entry = oarAt(0.04), exit = oarAt(DRIVE - 0.01);
    for (let k = 0; k < s.oars; k++) {
      const caught = lastOarCatch(t, s.period, k), age = t - caught, seed = Math.round(caught * 100);
      const released = caught + (DRIVE - 0.05) * s.period, afterRelease = t - released;
      for (const side of [-1, 1]) {
        if (age < 1) {
          const b = bladeAt(k, side, entry);
          Vector3.TransformCoordinatesFromFloatsToRef(b[0], b[1], b[2], this.shipM, this.p);
          const x = this.p.x, z = this.p.z - s.speed * age;
          const crest = s.water(x, z, caught);
          for (let i = 0; i < perBlade; i++) {
            const lateral = rand(seed, k * 2 + (side > 0 ? 1 : 0), i);
            const lift = rand(seed + 7, k, i * 3 + 1);
            const spread = rand(seed + 13, i, k + 5);
            const life = 0.55 + lift * 0.45;
            const dy = (1.4 + lift * 2.1) * age + 0.5 * G * age * age;
            if (age > life || dy < -0.04) continue;
            this.drop(x + side * (0.4 + lateral * 1.4) * age, crest + 0.06 + dy, z + (spread - 0.65) * age, 0.014 + spread * 0.03, 0.85 * (1 - age / life),
              side * (0.4 + lateral * 1.4), 1.4 + lift * 2.1 + G * age, spread - 0.65, 0.022);
          }
        }
        if (afterRelease > 0 && afterRelease < 0.43) {
          const b = bladeAt(k, side, exit);
          Vector3.TransformCoordinatesFromFloatsToRef(b[0], b[1], b[2], this.shipM, this.p);
          const x = this.p.x, z = this.p.z - s.speed * afterRelease;
          const crest = s.water(x, z, released);
          const y = Math.max(crest + 0.18, this.p.y + 0.10) - 4.9 * afterRelease ** 2;
          if (y > crest) this.drop(x + side * 0.21 * afterRelease, y, z, 0.016, 0.7 * (1 - afterRelease / 0.43), 0, -9.8 * afterRelease, 0, 0.02);
        }
      }
    }
    // Bow spray: a feather of droplets off the stem and a thin mist behind it, heavier as she drives down
    // into a sea.
    const strength = Math.min(1.5, 0.3 + s.storm * 0.75 + s.plunge * 0.9);
    const stemZ = FARSHORE.stem.z + 0.1;
    const bow = (rate: number, life: number, salt: number, emit: (k: number, side: number, age: number) => void) => {
      const first = Math.ceil((t - life) * rate), last = Math.floor(t * rate);
      for (let k = first; k <= last; k++) {
        const age = t - k / rate;
        if (age < 0) continue;
        for (const side of [-1, 1]) emit(k * 3 + salt, side, age);
      }
    };
    const thrown = (k: number, side: number, age: number, spreadOut: number, lift: number) => {
      const r1 = rand(k, side > 0 ? 3 : 4, 1), r2 = rand(k, 9, side > 0 ? 5 : 6), r4 = rand(k, 13, side > 0 ? 7 : 8);
      const vx = side * (0.8 + r1 * spreadOut) * strength, vy = (1.4 + r2 * lift) * strength, vz = 0.3 + r4 * 1.6 - s.speed;
      // Off the crest of her own bow wave, which stands well above the flat waterline at the stem.
      const y = 0.72 + vy * age + 0.5 * G * age * age;
      return { r2, r4, vx, vy, vz, y, x: side * (0.45 + r4 * 0.5) + vx * age, z: stemZ - 0.3 - r2 * 1.2 + vz * age };
    };
    bow(70 * density, 1.15, 0, (k, side, age) => {
      // Gusty: not every droplet is thrown.
      if (rand(k, 11, 2) > 0.3 + 0.6 * Math.min(1, strength)) return;
      const d = thrown(k, side, age, 2.8, 3.4);
      if (d.y < -0.15) return;
      Vector3.TransformCoordinatesFromFloatsToRef(d.x, d.y, d.z, this.shipM, this.p);
      this.drop(this.p.x, this.p.y, this.p.z, 0.014 + d.r2 * d.r2 * 0.05, 0.92 * (1 - age / 1.15),
        d.vx, d.vy + G * age, d.vz + s.speed, 0.035);
    });
    bow(8 * density, 1.4, 1, (k, side, age) => {
      const d = thrown(k, side, age, 1.6, 2.0);
      const y = Math.max(0.55, d.y * 0.75 + 0.25);
      Vector3.TransformCoordinatesFromFloatsToRef(d.x * 0.8, y, d.z, this.shipM, this.p);
      this.drop(this.p.x, this.p.y, this.p.z, 0.28 + age * 0.7 + d.r4 * 0.2, 0.22 * Math.min(1, strength) * (1 - age / 1.4) * Math.min(1, age * 6), 0, 0, 0, 0, true);
    });
    // Clear what was not used this frame.
    this.pos.fill(0, this.used * 12);
    this.col.fill(0, this.used * 16);
    writeVertices(this.mesh, VertexBuffer.PositionKind, this.pos);
    writeVertices(this.mesh, VertexBuffer.ColorKind, this.col);
    writeVertices(this.mesh, VertexBuffer.UVKind, this.uv);
  }

  get live() {
    return this.used;
  }

  dispose() {
    this.mesh.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
