// White water thrown into the air (M4.5): the splash of every oar blade at the
// catch and its drip as it leaves, and the bow throwing spray as she drives
// into the swell. Every droplet is a pure function of time (its birth, its
// seeded launch, ballistics since), so a seek or a dropped frame shows exactly
// what a smooth run would: nothing is simulated step by step.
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
import { DRIVE, bladeAt, catchesBetween, oarAt } from "../../../lib/story/voyage-deck.ts";
import { FARSHORE } from "../../../systems/ship/farshore-layout.ts";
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
};

export class Spray {
  readonly mesh: Mesh;
  private readonly material: StandardMaterial;
  private readonly texture: DynamicTexture;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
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
    const uv = new Float32Array(n * 8), idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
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
    this.texture = paintedTexture("voyage-spray", scene, 64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.35, "rgba(255,255,255,0.7)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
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

  /** One droplet: world position, radius, opacity. */
  private drop(x: number, y: number, z: number, r: number, a: number) {
    if (this.used >= this.capacity || a <= 0.01) return;
    const i = this.used++;
    const R = this.right, U = this.up, P = this.pos, C = this.col;
    const o = i * 12;
    for (let k = 0; k < 4; k++) {
      const sx = k === 0 || k === 3 ? -1 : 1, sy = k < 2 ? -1 : 1;
      P[o + k * 3] = x + (R.x * sx + U.x * sy) * r;
      P[o + k * 3 + 1] = y + (R.y * sx + U.y * sy) * r;
      P[o + k * 3 + 2] = z + (R.z * sx + U.z * sy) * r;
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
    const perBlade = Math.max(2, Math.round(7 * density));
    // The splash at each catch: a crown of drops flung up and outboard.
    for (const tc of catchesBetween(t - 1.0, t, s.period)) {
      const age = t - tc;
      const n = Math.round(tc * 100);
      const pose = oarAt(0.02);
      for (const side of [-1, 1])
        for (let k = 0; k < s.oars; k++) {
          const b = bladeAt(k, side, pose);
          for (let j = 0; j < perBlade; j++) {
            const r1 = rand(n, k * 2 + (side > 0 ? 1 : 0), j), r2 = rand(n + 7, k, j * 3 + 1), r3 = rand(n + 13, j, k + 5);
            const vx = side * (0.4 + r1 * 1.4), vy = 1.3 + r2 * 2.0, vz = -0.9 + r3 * 1.4;
            const life = 0.55 + r2 * 0.45;
            if (age > life) continue;
            const y = b[1] + 0.1 + vy * age + 0.5 * G * age * age;
            if (y < b[1] - 0.15) continue;
            Vector3.TransformCoordinatesFromFloatsToRef(b[0] + vx * age, y, b[2] + vz * age - s.speed * age, this.shipM, this.p);
            this.drop(this.p.x, this.p.y, this.p.z, 0.07 + r3 * 0.1, 0.85 * (1 - age / life));
          }
        }
      // And the drip as each blade leaves, a stroke's drive later.
      const out = tc + DRIVE * s.period;
      const dAge = t - out;
      if (dAge > 0 && dAge < 0.6) {
        const lift = oarAt(DRIVE - 0.01);
        for (const side of [-1, 1])
          for (let k = 0; k < s.oars; k += 1) {
            const b = bladeAt(k, side, lift);
            for (let j = 0; j < 2; j++) {
              const r1 = rand(n + 31, k, j);
              const y = b[1] + 0.35 + (0.4 + r1) * dAge + 0.5 * G * dAge * dAge;
              if (y < b[1] - 0.1) continue;
              Vector3.TransformCoordinatesFromFloatsToRef(b[0] + side * 0.3 * dAge, y, b[2] - s.speed * dAge - 0.2, this.shipM, this.p);
              this.drop(this.p.x, this.p.y, this.p.z, 0.05, 0.6 * (1 - dAge / 0.6));
            }
          }
      }
    }
    // Bow spray: a steady feather off the stem, heavier as she drives down into a sea.
    const rate = 30 * density, life = 1.25;
    const strength = Math.min(1.4, 0.25 + s.storm * 0.7 + s.plunge * 0.9);
    const first = Math.ceil((t - life) * rate), last = Math.floor(t * rate);
    const stemZ = FARSHORE.stem.z + 0.1;
    for (let k = first; k <= last; k++) {
      const born = k / rate, age = t - born;
      if (age < 0) continue;
      for (const side of [-1, 1]) {
        const r1 = rand(k, side > 0 ? 3 : 4, 1), r2 = rand(k, 9, side > 0 ? 5 : 6), r3 = rand(k, 11, 2);
        // Gusty: not every droplet is thrown.
        if (r3 > 0.35 + 0.55 * Math.min(1, strength)) continue;
        const vx = side * (1.2 + r1 * 2.6) * strength, vy = (1.0 + r2 * 2.8) * strength, vz = 0.4 + r1 * 1.2;
        const y = 0.35 + vy * age + 0.5 * G * age * age;
        if (y < -0.2) continue;
        Vector3.TransformCoordinatesFromFloatsToRef(side * (0.35 + vx * age), y, stemZ - 0.6 + vz * age - s.speed * age, this.shipM, this.p);
        this.drop(this.p.x, this.p.y, this.p.z, 0.12 + r2 * 0.22 + age * 0.2, 0.75 * (1 - age / life));
      }
    }
    // Clear what was not used this frame.
    this.pos.fill(0, this.used * 12);
    this.col.fill(0, this.used * 16);
    writeVertices(this.mesh, VertexBuffer.PositionKind, this.pos);
    writeVertices(this.mesh, VertexBuffer.ColorKind, this.col);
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
