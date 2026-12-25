// The crossing's air (graphics upgrade): what moves between the camera and the
// sea. Every particle is a pure function of the film's time (a seeded slot, its
// birth, where its life has taken it since), as the spray is (ocean/spray.ts): a
// seek or the pre-roll draws exactly the frame the film will, and nothing is
// simulated step by step.
//
//   - wind streaks: thin lines of blown spray and rain racing past the camera
//     downwind (the sense of the wind and of her speed);
//   - wisps: long threads of vapour the wind draws out round her and over the
//     swell, more and brighter as a gust strikes;
//   - spindrift: spray torn off the crests near her, streaming downwind;
//   - mist: low banks of haze lying on the water (the misty routes);
//   - the Veilstone: sparks thrown as the new stone catches, then motes rising
//     from the lantern for the rest of the film;
//   - rain splashes: rings and droplets where the rain hits the sea.
//
// Billboard batches for soft particles and sparks, and a horizontal batch for rain rings.
// All rewrite their buffers in place with writeVertices.

import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3, type Matrix } from "@babylonjs/core/Maths/math.vector";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { Scene } from "@babylonjs/core/scene";
import type { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { paintedTexture } from "../world/environment/world-materials.ts";
import { writeVertices } from "../ships/write-vertices.ts";
import { deckHeightAt, halfWidthAt } from "../../systems/ship/farshore-layout.ts";
import type { Surf } from "./ocean/surf.ts";
import { rand } from "./ocean/spray.ts";

const G = -9.8;

/** One batch of camera-facing quads (soft or additive), with an optional stretch along a velocity. */
export class QuadBatch {
  readonly mesh: Mesh;
  private readonly material: StandardMaterial;
  private readonly texture: DynamicTexture;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private used = 0;
  private stripped = 0;
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly eye = new Vector3();
  private readonly s = new Vector3();
  private readonly w = new Vector3();

  /** `strips`: room for that many lengths of ribbon after the quads, in the same draw. */
  constructor(scene: Scene, name: string, readonly capacity: number, private readonly style: "soft" | "glow" | "ring", readonly strips = 0) {
    const glow = style === "glow";
    const n = capacity + strips;
    this.pos = new Float32Array(n * 12);
    this.col = new Float32Array(n * 16);
    const uv = new Float32Array(n * 8), idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      // A ribbon takes the texture's middle line all along: soft at both edges, even down its length.
      uv.set(i < capacity ? [0, 0, 1, 0, 1, 1, 0, 1] : [0, 0.5, 1, 0.5, 1, 0.5, 0, 0.5], i * 8);
      const o = i * 4;
      idx.set([o, o + 2, o + 1, o, o + 3, o + 2], i * 6);
    }
    this.mesh = new Mesh(name, scene);
    const data = new VertexData();
    data.positions = this.pos;
    data.colors = this.col;
    data.uvs = uv;
    data.indices = idx;
    data.applyToMesh(this.mesh, true);
    this.mesh.hasVertexAlpha = true;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
    this.texture = paintedTexture(name, scene, 64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      if (style === "ring") {
        g.addColorStop(0.42, "rgba(255,255,255,0)");
        g.addColorStop(0.73, "rgba(255,255,255,1)");
      } else {
        g.addColorStop(0, "rgba(255,255,255,1)");
        g.addColorStop(glow ? 0.18 : 0.4, `rgba(255,255,255,${glow ? 0.55 : 0.6})`);
      }
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }, true);
    this.texture.hasAlpha = true;
    const m = (this.material = new StandardMaterial(name, scene));
    m.disableLighting = true;
    m.diffuseTexture = this.texture;
    m.useAlphaFromDiffuseTexture = true;
    m.diffuseColor = Color3.White();
    // Unlit StandardMaterial needs emission. Link it to the diffuse term so the vertex tint still applies.
    m.emissiveColor = Color3.White();
    m.linkEmissiveWithDiffuse = true;
    m.specularColor = Color3.Black();
    m.disableDepthWrite = true;
    m.backFaceCulling = false;
    if (glow) m.alphaMode = Constants.ALPHA_ADD;
    this.mesh.material = m;
    this.mesh.alphaIndex = glow ? 9 : style === "ring" ? 6 : 7;
  }

  /** Start a frame: the camera's right, up and position in the world. */
  begin(camera: Camera) {
    this.used = this.stripped = 0;
    const view = camera.getViewMatrix();
    this.right.set(view.m[0], view.m[4], view.m[8]);
    this.up.set(view.m[1], view.m[5], view.m[9]);
    if (this.style === "ring") {
      this.right.set(1, 0, 0);
      this.up.set(0, 0, 1);
    }
    this.eye.copyFrom(camera.globalPosition);
  }

  /**
   * One quad at (x, y, z), half-size `r`, colour (linear) and opacity. With a velocity (`vx`, `vy`, `vz`) and
   * `stretch` (s), it is drawn as a streak that long along it, `r` wide.
   */
  quad(x: number, y: number, z: number, r: number, cr: number, cg: number, cb: number, a: number, vx = 0, vy = 0, vz = 0, stretch = 0) {
    if (this.used >= this.capacity || a <= 0.004) return;
    const i = this.used++;
    const P = this.pos, C = this.col, o = i * 12;
    let Rx = this.right.x * r, Ry = this.right.y * r, Rz = this.right.z * r;
    let Ux = this.up.x * r, Uy = this.up.y * r, Uz = this.up.z * r;
    if (stretch > 0) {
      // Long along the velocity, `r` across it (across both it and the line of sight).
      const half = 0.5 * stretch;
      this.s.set(vx * half, vy * half, vz * half);
      this.w.set(x - this.eye.x, y - this.eye.y, z - this.eye.z);
      Vector3.CrossToRef(this.s, this.w, this.w);
      const len = this.w.length() || 1;
      Rx = (this.w.x / len) * r;
      Ry = (this.w.y / len) * r;
      Rz = (this.w.z / len) * r;
      Ux = this.s.x + this.up.x * r * 0.5;
      Uy = this.s.y + this.up.y * r * 0.5;
      Uz = this.s.z + this.up.z * r * 0.5;
    }
    for (let k = 0; k < 4; k++) {
      const sx = k === 0 || k === 3 ? -1 : 1, sy = k < 2 ? -1 : 1;
      P[o + k * 3] = x + Rx * sx + Ux * sy;
      P[o + k * 3 + 1] = y + Ry * sx + Uy * sy;
      P[o + k * 3 + 2] = z + Rz * sx + Uz * sy;
      const c = i * 16 + k * 4;
      C[c] = cr;
      C[c + 1] = cg;
      C[c + 2] = cb;
      C[c + 3] = a;
    }
  }

  /**
   * A ribbon along `path` (x, y, z for each of `points`), facing the camera, `r` its half-width where `shade`
   * (the opacity at each point) is greatest, thinning as it fades.
   */
  ribbon(path: Float32Array, shade: Float32Array, points: number, r: number, cr: number, cg: number, cb: number) {
    if (this.stripped + points - 1 > this.strips) return;
    const P = this.pos, C = this.col, { s, w, eye } = this;
    let peak = 1e-4;
    for (let i = 0; i < points; i++) peak = Math.max(peak, shade[i]);
    for (let i = 0; i < points; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(points - 1, i + 1) * 3, o = i * 3;
      s.set(path[b] - path[a], path[b + 1] - path[a + 1], path[b + 2] - path[a + 2]);
      w.set(path[o] - eye.x, path[o + 1] - eye.y, path[o + 2] - eye.z);
      Vector3.CrossToRef(s, w, w);
      const k = (r * (0.3 + 0.7 * (shade[i] / peak))) / (w.length() || 1);
      for (const [quad, near, far] of [[i, 0, 1], [i - 1, 3, 2]]) {
        // This point is the start of one length and the end of the one before.
        if (quad < 0 || quad >= points - 1) continue;
        const at = this.capacity + this.stripped + quad;
        for (const [corner, side] of [[near, -1], [far, 1]]) {
          const p = at * 12 + corner * 3, c = at * 16 + corner * 4;
          P[p] = path[o] + w.x * k * side;
          P[p + 1] = path[o + 1] + w.y * k * side;
          P[p + 2] = path[o + 2] + w.z * k * side;
          C[c] = cr;
          C[c + 1] = cg;
          C[c + 2] = cb;
          C[c + 3] = shade[i];
        }
      }
    }
    this.stripped += points - 1;
  }

  /** End a frame: clear what was not used, upload. */
  end() {
    this.pos.fill(0, this.used * 12, this.capacity * 12);
    this.col.fill(0, this.used * 16, this.capacity * 16);
    this.pos.fill(0, (this.capacity + this.stripped) * 12);
    this.col.fill(0, (this.capacity + this.stripped) * 16);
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

export type AirState = {
  t: number;
  /** The film's sea time (the waves'), and the water's height at a point then. */
  time: number;
  water: (x: number, z: number) => number;
  /** The wind (world, towards which it blows, 0 - 1) and the ship's speed (m/s) and position (z). */
  wind: readonly [number, number, number];
  speed: number;
  shipZ: number;
  /** The weather: storm, rain and mist (0 - 1). */
  storm: number;
  rain: number;
  mist: number;
  /** The gust on her now, 0 - 1 (voyage-motion.ts). */
  gust: number;
  /** The light on the air (linear): white water and mist take it. */
  light: Color3;
  /** Where the new stone sits (world: its socket on the ring), its colour (linear, or null), when it catches. */
  lantern: Vector3;
  stone: Color3 | null;
  ignite: number;
  /** Places on a coast ahead where the swell breaks (ocean/surf.ts). */
  surf?: readonly Surf[];
  /** Open fires (world x, y, z) whose smoke the wind takes. */
  smoke?: readonly (readonly [number, number, number])[];
};

/** Wisps in the air at full density, and the points along each. */
const WISPS = 16, WISP_POINTS = 22;

/** Puffs of smoke per fire, at full density. */
export const SMOKE_PUFFS = 14;

/** Wraps `v` into [-h, h). */
const wrap = (v: number, h: number) => ((((v + h) % (2 * h)) + 2 * h) % (2 * h)) - h;

/** The air of the crossing: the five effects above, `density` (0 - 1) the tier's share. */
export class Air {
  readonly soft: QuadBatch;
  readonly glow: QuadBatch;
  readonly rings: QuadBatch;
  private readonly deck = new Vector3();
  private readonly path = new Float32Array(WISP_POINTS * 3);
  private readonly shade = new Float32Array(WISP_POINTS);

  constructor(scene: Scene, readonly density: number, extra = 0) {
    this.soft = new QuadBatch(scene, "voyage-air", Math.round(780 * density) + 60 + extra, "soft", Math.round(WISPS * density) * (WISP_POINTS - 1));
    this.glow = new QuadBatch(scene, "voyage-sparks", Math.round(260 * density) + 40, "glow");
    this.rings = new QuadBatch(scene, "voyage-rain-rings", Math.round(260 * density), "ring");
  }

  update(s: AirState, camera: Camera, ship?: Matrix) {
    this.soft.begin(camera);
    this.glow.begin(camera);
    this.rings.begin(camera);
    const eye = camera.globalPosition;
    const L = s.light;
    const [wx, , wz] = s.wind;
    const windK = Math.hypot(wx, wz);
    // The wind as it moves past her, m/s (she sails +z at `speed`): the true wind plus her own way.
    const gust = 6 + 16 * windK;
    const ax = wx / (windK || 1) * gust, az = wz / (windK || 1) * gust - s.speed;

    // Wind streaks: seeded slots in a box round the camera, carried by the apparent wind and wrapped, so they race
    // past however the camera moves. More in wind and rain.
    const streaks = Math.round((40 + 140 * Math.max(windK - 0.4, 0) + 160 * s.rain) * this.density);
    for (let k = 0; k < streaks; k++) {
      const bx = (rand(k, 1, 7) - 0.5) * 36, by = rand(k, 2, 7) * 7 - 1.5, bz = (rand(k, 3, 7) - 0.5) * 36;
      const fall = s.rain > 0 ? -7 * s.rain : 0;
      const x = eye.x + wrap(bx + ax * s.t - eye.x, 18), z = eye.z + wrap(bz + az * s.t - eye.z, 18);
      const y = Math.max(s.water(x, z) + 0.2, eye.y + wrap(by + fall * s.t, 4.5));
      const near = Math.hypot(x - eye.x, z - eye.z, y - eye.y);
      if (near < 1.2) continue;
      const a = (0.1 + 0.18 * s.rain + 0.14 * s.gust) * Math.min(1, (near - 1.2) / 3) * (0.5 + 0.5 * rand(k, 4, 7));
      this.soft.quad(x, y, z, 0.012 + 0.01 * rand(k, 5, 7), L.r, L.g, L.b, a, ax, fall, az, 0.05 + 0.03 * windK);
    }

    // Wisps: each is drawn along its own wandering line downwind, its head running out ahead and its tail fading
    // after it. They start to weather of her, from the wave tops to above the yard.
    if (windK > 0.45) {
      const ux = ax / (Math.hypot(ax, az) || 1), uz = az / (Math.hypot(ax, az) || 1), pace = Math.hypot(ax, az);
      const wisps = Math.round(WISPS * this.density), show = Math.min(1, (windK - 0.45) / 0.35);
      for (let k = 0; k < wisps; k++) {
        const span = 2.4 + rand(k, 60, 7) * 1.4, phase = rand(k, 61, 7) * span;
        const cycle = Math.floor((s.t + phase) / span), age = s.t + phase - cycle * span, life = age / span;
        const low = k % 3 === 0, aside = (rand(k, cycle, 62) - 0.5) * 34, from = -13 - rand(k, cycle, 63) * 12;
        const height = low ? 0.9 + rand(k, cycle, 64) : 2.5 + rand(k, cycle, 64) * 11;
        const long = 8 + rand(k, cycle, 65) * 10, head = from + pace * 0.92 * age, bend = rand(k, cycle, 66) * 6.28;
        const lift = 0.2 + rand(k, cycle, 67) * 0.35, strength = show * Math.sin(Math.PI * life) * (0.06 + 0.17 * s.gust) * (0.55 + 0.45 * rand(k, cycle, 68));
        let near = 1e9;
        for (let p = 0; p < WISP_POINTS; p++) {
          const f = p / (WISP_POINTS - 1), d = head - long * (1 - f), o = p * 3;
          const off = aside + Math.sin(d * 0.17 + bend) * lift * 1.5 + Math.sin(d * 0.41 + bend * 2.1) * lift * 0.25;
          const x = ux * d - uz * off, z = s.shipZ + uz * d + ux * off;
          const y = Math.max(low ? 0.35 + s.water(x, z) : 0, height + Math.sin(d * 0.22 + bend * 1.7) * lift + Math.sin(d * 0.53 + bend) * lift * 0.18);
          this.path[o] = x;
          this.path[o + 1] = y;
          this.path[o + 2] = z;
          const away = Math.hypot(x - eye.x, y - eye.y, z - eye.z) || 1, along = ((x - eye.x) * ux + (z - eye.z) * uz) / away;
          // One that blows at the lens is drawn out into an arc up the sky, like a smear on the glass: only those that
          // cross the picture show.
          this.shade[p] = strength * Math.pow(Math.sin(Math.PI * Math.pow(f, 1.6)), 1.3) * Math.min(1, 1.5 * (1 - along * along)) * Math.min(1, Math.max(0, (away - 4) / 8));
          near = Math.min(near, away);
        }
        // None across the lens; far off they are air, not thread: broader and fainter.
        if (near < 2.5) continue;
        const far = Math.min(1, near / 30);
        for (let p = 0; p < WISP_POINTS; p++) this.shade[p] *= 1 - 0.55 * far;
        this.soft.ribbon(this.path, this.shade, WISP_POINTS, (0.08 + 0.08 * rand(k, cycle, 69)) * (1 + 1.6 * far), L.r * 1.15, L.g * 1.15, L.b * 1.15);
      }
    }

    // Spindrift: from slots round her bow and beam, a puff torn off the water where a crest stands, blowing
    // downwind and falling back.
    const drift = Math.round((60 + 260 * s.storm) * this.density);
    const life = 1.4;
    for (let k = 0; k < drift; k++) {
      const phase = rand(k, 6, 8) * life;
      const cycle = Math.floor((s.t + phase) / life), age = s.t + phase - cycle * life;
      const ang = rand(k, cycle, 9) * Math.PI * 2, dist = 6 + rand(k, cycle, 10) * 34;
      const x0 = Math.sin(ang) * dist, z0 = s.shipZ - s.speed * (s.t - age) + Math.cos(ang) * dist;
      const born = s.water(x0, z0);
      // Only off a crest (the water well above its mean), more of them in a storm.
      if (born < 0.25 + 0.5 * (1 - s.storm)) continue;
      const vy = 0.8 + rand(k, cycle, 11) * 1.8;
      const x = x0 + ax * 0.55 * age, z = z0 + az * 0.55 * age, y = born + vy * age + 0.5 * G * 0.35 * age * age;
      const near = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
      const a = (0.3 + 0.25 * s.gust) * (1 - age / life) * Math.min(1, age * 8) * Math.min(1, Math.max(0, (near - 2) / 4));
      // Torn into streaks, thin at first and spreading as it goes: never a round puff.
      this.soft.quad(x, y, z, 0.022 + age * 0.05 * (0.5 + rand(k, cycle, 12)), L.r * 1.1, L.g * 1.1, L.b * 1.1, a, ax, vy + G * 0.35 * age, az, 0.05 + 0.09 * rand(k, cycle, 13));
    }

    // Mist: big soft banks low on the water, drifting slowly, kept off the lens.
    if (s.mist > 0) {
      const banks = Math.round(70 * s.mist * this.density);
      for (let k = 0; k < banks; k++) {
        const ang = rand(k, 12, 3) * Math.PI * 2, dist = 30 + rand(k, 13, 3) * 260;
        const x = Math.sin(ang) * dist + wx * 1.5 * s.t, z = s.shipZ + Math.cos(ang) * dist + wz * 1.5 * s.t;
        const near = Math.hypot(x - eye.x, z - eye.z);
        if (near < 18) continue;
        const r = 14 + rand(k, 14, 3) * 26;
        const a = 0.09 * s.mist * Math.min(1, (near - 18) / 30) * (0.6 + 0.4 * Math.sin(s.t * 0.3 + k));
        this.soft.quad(x, s.water(x, z) + r * 0.25, z, r, L.r * 0.95, L.g * 0.97, L.b, a);
      }
    }

    // The Veilstone: a burst of sparks as it catches, then motes rising from the lantern.
    if (s.stone && s.t >= s.ignite) {
      const since = s.t - s.ignite;
      const c = s.stone;
      const burst = Math.round(23 * Math.max(0.4, this.density));
      for (let k = 0; k < burst && since < 1.6; k++) {
        const age = since - rand(k, 15, 4) * 0.25;
        if (age < 0 || age > 1.3) continue;
        const th = rand(k, 16, 4) * Math.PI * 2, up = 0.3 + rand(k, 17, 4) * 1.4, out = 0.3 + rand(k, 18, 4) * 0.9;
        const x = s.lantern.x + Math.cos(th) * out * age, z = s.lantern.z + Math.sin(th) * out * age;
        const y = s.lantern.y + up * age + 0.5 * G * 0.25 * age * age;
        const a = (1 - age / 1.3) * 0.9;
        this.glow.quad(x, y, z, 0.0035 + 0.0035 * rand(k, 19, 4), c.r * 2.8, c.g * 2.8, c.b * 2.8, a, Math.cos(th) * out, up + G * 0.25 * age, Math.sin(th) * out, 0.035);
      }
      const motes = since < 3.2 ? Math.round(8 * Math.max(0.5, this.density)) : 0;
      const moteLife = 3.2;
      for (let k = 0; k < motes; k++) {
        // The first of each slot rises soon after the catch (staggered), then one every `moteLife`.
        const first = 0.3 + rand(k, 20, 5) * moteLife * 0.6;
        if (since < first) continue;
        const age = (since - first) % moteLife;
        const sway = Math.sin(age * 2.1 + k) * 0.12;
        const x = s.lantern.x + (rand(k, 21, 5) - 0.5) * 0.25 + sway + wx * 0.2 * age;
        const z = s.lantern.z + (rand(k, 22, 5) - 0.5) * 0.25 + wz * 0.2 * age;
        const y = s.lantern.y + 0.03 + age * (0.18 + rand(k, 23, 5) * 0.2);
        const a = Math.sin((age / moteLife) * Math.PI) * 0.35 * Math.min(1, (3.2 - since) * 1.8);
        this.glow.quad(x, y, z, 0.0035 + 0.004 * rand(k, 24, 5), c.r * 2.1, c.g * 2.1, c.b * 2.1, a);
      }
    }

    // Surf on the coast ahead: on each place's beat the swell slams the rock, throwing a sheet of spray up and
    // back, and the burst hangs a moment as a white cloud that blows downwind.
    for (let n = 0; n < (s.surf?.length ?? 0); n++) {
      const q = s.surf![n];
      const cycle = Math.floor((s.t + q.phase) / q.period), age = s.t + q.phase - cycle * q.period;
      if (age > 3.2) continue;
      const big = q.size * (0.55 + 0.6 * rand(n, cycle, 40)) * (0.6 + s.storm);
      const reach = Math.sqrt(big), base = s.water(q.x, q.z);
      const drops = Math.round(26 * this.density);
      for (let k = 0; k < drops; k++) {
        const a = age - rand(n, k, 41) * 0.35;
        if (a < 0 || a > 2.6) continue;
        const up = (11 + rand(n, k + cycle, 42) * 13) * reach, out = (rand(n, k, 43) - 0.3) * 7, along = (rand(n, k, 44) - 0.5) * 16 * reach;
        const spread = along * (0.35 + a);
        const x = q.x + q.ox * out * a - q.oz * spread + wx * 1.6 * a * a, z = q.z + q.oz * out * a + q.ox * spread + wz * 1.6 * a * a;
        const y = base + up * a + 0.5 * G * a * a;
        if (y < base) continue;
        this.soft.quad(x, y, z, 0.35 + rand(n, k, 45) * 0.7, L.r * 1.35, L.g * 1.35, L.b * 1.38, 0.72 * (1 - a / 2.6),
          q.ox * out, up + G * a, q.oz * out, 0.09);
      }
      const puffs = Math.round(7 * Math.max(0.6, this.density));
      for (let k = 0; k < puffs; k++) {
        const a = age - rand(n, k, 46) * 0.3;
        if (a < 0) continue;
        const rise = (3 + rand(n, k + cycle, 47) * 12) * reach * (1 - Math.exp(-a * 2.4)) - a * a * 0.9;
        const along = (rand(n, k, 48) - 0.5) * 18 * reach;
        this.soft.quad(q.x - q.oz * along + wx * 2.5 * a, base + rise, q.z + q.ox * along + wz * 2.5 * a,
          (2.6 + rand(n, k, 49) * 3.8) * reach * (0.6 + a * 0.45), L.r * 1.2, L.g * 1.2, L.b * 1.22,
          0.42 * Math.min(1, a * 6) * Math.max(0, 1 - a / 3.2));
      }
    }

    // Smoke off the beacon fires, rising and bending away downwind.
    for (let n = 0; n < (s.smoke?.length ?? 0); n++) {
      const [sx, sy, sz] = s.smoke![n];
      const puffs = Math.round(SMOKE_PUFFS * this.density), life = 7;
      for (let k = 0; k < puffs; k++) {
        const age = (s.t + (k + rand(n, k, 50) * 0.6) * (life / puffs)) % life;
        const drift = 2.6 * age * (1 + age * 0.14);
        const x = sx + (wx / (windK || 1)) * drift + (rand(n, k, 51) - 0.5) * age, z = sz + (wz / (windK || 1)) * drift + (rand(n, k, 52) - 0.5) * age;
        this.soft.quad(x, sy + 1 + age * 2.2 - age * age * 0.09, z, 0.8 + age * 0.85, L.r * 0.2, L.g * 0.2, L.b * 0.22,
          0.5 * Math.min(1, age * 2.5) * (1 - age / life));
      }
    }

    // Rain splashes: a ring and a fleck where each drop hits the sea, round the camera.
    if (s.rain > 0) {
      const drops = Math.round(250 * s.rain * this.density);
      const dLife = 0.32;
      for (let k = 0; k < drops; k++) {
        const phase = rand(k, 25, 6) * dLife;
        const cycle = Math.floor((s.t + phase) / dLife), age = s.t + phase - cycle * dLife;
        const x = eye.x + (rand(k, cycle, 26) - 0.5) * 34, z = eye.z + (rand(k, cycle, 27) - 0.5) * 34;
        const dx = x - eye.x, dz = z - eye.z;
        if (dx * dx + dz * dz < 2.25) continue;
        const y = s.water(x, z);
        if (y > eye.y) continue;
        const a = 0.45 * (1 - age / dLife);
        this.rings.quad(x, y + 0.055, z, 0.055 + age * 0.53, L.r, L.g, L.b, a);
        this.soft.quad(x, y + 0.08 + age * 1.6 - 4 * age * age, z, 0.025, L.r * 1.2, L.g * 1.2, L.b * 1.2, a);
      }
      const deckDrops = ship ? Math.round(52 * s.rain * this.density) : 0;
      for (let k = 0; k < deckDrops; k++) {
        const ageOffset = rand(k, 29, 6) * dLife;
        const cycle = Math.floor((s.t + ageOffset) / dLife), age = s.t + ageOffset - cycle * dLife;
        const z = -10 + rand(k, cycle, 30) * 20;
        const width = halfWidthAt(z, deckHeightAt(0, z));
        const x = (rand(k, cycle, 31) - 0.5) * width * 1.85;
        const y = deckHeightAt(x, z) + 0.055 + 0.55 * age - 1.4 * age * age;
        Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, ship!, this.deck);
        this.soft.quad(this.deck.x, this.deck.y, this.deck.z, 0.024 + age * 0.05, L.r * 1.25, L.g * 1.25, L.b * 1.25, 0.6 * (1 - age / dLife));
      }
    }
    this.soft.end();
    this.glow.end();
    this.rings.end();
  }

  dispose() {
    this.soft.dispose();
    this.glow.dispose();
    this.rings.dispose();
  }
}
