// The Choir Narrows by night, from the water off the Farshore's starboard
// quarter: the passage behind the Wayharp.
//
// The song's clock (lib/encounters/sirens-rhythm.ts) carries her: she rows a
// stroke to the bar between black spires, the moon ahead of her. The harp, its
// notes and the singer at her side belong to the page (sirens-scene.tsx).
//
//   mist      low on the water, the moon falling through it between the spires
//   Choir     hooded singers on the low rocks, their faces lit on the beat and
//             threads of song running out to her masthead
//   temptation  draws her toward the singers, and the weather down on her:
//             wind, rain, a rising sea, and at its height lightning

import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { songEnd, type SongState } from "../../lib/encounters/sirens-rhythm.ts";
import { VOYAGE_WEATHER, type VoyageWeather } from "../../lib/story/voyage.ts";
import type { VoyageTier } from "../../lib/story/voyage-quality.ts";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { Geo } from "../ships/geo.ts";
import { emissive, meshFrom } from "../voyage/islands/kit.ts";
import { crystal } from "../voyage/islands/shapes.ts";
import { groundMaterial, type GroundPlugin } from "../voyage/islands/terrain.ts";
import type { OceanExtension } from "../voyage/ocean/ocean.ts";
import { QuadBatch } from "../voyage/particles.ts";
import { LOOKS, PACE, STEP, channelX, rocksAt, spireMesh, type Rock } from "./choir-rocks.ts";
import { Loose, clamp, ease, mix } from "./loose.ts";
import { SeaStage, lin, type Helm } from "./sea-stage.ts";

const WEATHER: VoyageWeather = {
  ...VOYAGE_WEATHER.sirens, label: "The Choir Narrows, moonlight and mist", sky: ["#070c1c", "#2b3b57"], clouds: 0.42, cloudColour: "#1c2438",
  haze: "#33435c", fog: 0, sun: { elevation: 17, azimuth: 9, colour: "#dbe4f7", intensity: 2.7 }, ambient: { sky: "#7f92b4", ground: "#2a3140", intensity: 0.62 },
  sea: "#0b1a2a", shallow: "#2c6072", storm: 0.14, wind: 0.35, rain: 0.4, mist: 0.6, exposure: 1.4, grade: { tint: "#dfe6f6", saturation: 0.86, contrast: 1.16 },
};
/** How far off her starboard side the eye keeps, m. */
const ASIDE = 12.5;
const SHOALS = 10, AHEAD = 175, BEHIND = 45, N = 24;
const CYAN: readonly [number, number, number] = [0.42, 0.85, 1], VIOLET: readonly [number, number, number] = [0.72, 0.36, 1];

/** What the narrows add to the sea: white water round each rock's foot, and rain. */
class NarrowsWater implements OceanExtension {
  readonly shoals = new Float32Array(SHOALS * 4);
  rain = 0;
  clock = 0;
  readonly uniforms = [{ name: "fsx_shoal", size: 4, type: "vec4", arraySize: SHOALS }, { name: "fsx_rain", size: 4, type: "vec4" }];
  readonly samplers: string[] = [];
  readonly defs = `
float fsxDrops = 0.0;
`;
  readonly ruffle = `
  if (fsx_rain.x > 0.0) {
    float close = 1.0 - smoothstep(16.0, 60.0, fsDist);
    for (int k = 0; k < 2; k++) {
      float size = k == 0 ? 0.6 : 0.9;
      vec2 at = fsWorld / size + float(k) * vec2(0.37, 0.71), id = floor(at), cell = at - id - 0.5;
      float beat = fsx_rain.y * 1.7 + fsHash(id + float(k) * 5.0) * 9.0, lap = floor(beat), age = beat - lap;
      vec2 off = (vec2(fsHash(id + lap * 1.7), fsHash(id * 1.3 + lap * 2.3)) - 0.5) * 0.5;
      float falls = step(fsHash(id * 0.7 + lap * 3.1), fsx_rain.x) * close;
      vec2 d = cell - off;
      float r = length(d), q = (r - age * 0.4) / 0.055;
      fsSlope += d / max(r, 0.02) * exp(-q * q) * (1.0 - age) * 0.5 * falls;
      fsxDrops += falls * exp(-r * r / 0.0045) * (1.0 - smoothstep(0.0, 0.3, age));
    }
  }
`;
  readonly surface = `
  {
    float bottom = 60.0;
    for (int i = 0; i < ${SHOALS}; i++) bottom = min(bottom, length(fsWorld - fsx_shoal[i].xy) - fsx_shoal[i].z);
    fsShallow = max(fsShallow, (1.0 - smoothstep(0.0, 8.0, bottom)) * 0.55);
    float edge = bottom - fsD.y * 1.1 + fsA.x * 0.7;
    float wash = 1.0 - smoothstep(0.3, 2.6, abs(edge - 0.5));
    float surge = smoothstep(0.1, 0.8, 0.48 + 0.46 * sin(edge * 1.2 + fsA.y * 1.6 - fs_time.x * 1.6));
    fsFoam += (wash * 0.8 + (1.0 - smoothstep(0.6, 5.0, abs(edge - 2.6))) * surge * 0.4) * smoothstep(0.2, 0.68, fsBreak + 0.04);
    fsFoam += fsxDrops * 0.5;
    fsGloss += fsx_rain.x * 0.3;
  }
`;
  readonly light = "";
  bind(ubo: Parameters<OceanExtension["bind"]>[0]) {
    ubo.updateFloatArray("fsx_shoal", this.shoals);
    ubo.updateFloat4("fsx_rain", this.rain, this.clock, 0, 0);
  }
}

type Standing = Rock & { mesh: InstancedMesh; singer: InstancedMesh[] };
export type ChoirFrame = { state: SongState; dt: number; still: boolean; effects: number; shake: number };

export class ChoirStage extends SeaStage {
  readonly ready: Promise<void>;
  /** Set by the scene that shows it: a strike, for its thunder. */
  onStrike: (() => void) | null = null;
  private readonly narrows: NarrowsWater;
  private readonly spires: Mesh[] = [];
  private readonly singers: Mesh[] = [];
  private readonly standing = new Map<number, Standing[]>();
  private readonly glow: QuadBatch;
  private readonly soft: QuadBatch;
  private readonly loose: Loose;
  private readonly foam: Color3;
  private readonly helm: Helm = { x: 0, z: 0, yaw: 0, speed: PACE, heel: 0, trim: 0, sail: 0.5, gust: 0 };
  private readonly wind = new Vector3(-2, 0, -4);
  private readonly aim = new Vector3();
  private readonly path = new Float32Array(N * 3);
  private readonly tone = new Float32Array(N);
  private readonly t0 = new Vector3();
  private readonly t1 = new Vector3();
  private seen = -1;
  private since = 0;
  private lure = 0;
  private wet = 0.3;
  private rough = 0.14;
  private judged = 0;
  private jolt = 0;
  private sing = 0;
  private ended = 0;
  private first = true;

  constructor(host: HTMLElement, opts: { tier: VoyageTier }) {
    const narrows = new NarrowsWater();
    super(host, { tier: opts.tier, weather: WEATHER, sea: narrows, night: true, turns: true, sharp: 0.84, shade: { span: 128, ahead: 24 }, crew: true, fill: { direction: new Vector3(-0.35, -0.5, 0.8), intensity: 1.35 } });
    this.narrows = narrows;
    const some = opts.tier === "low" ? 0.5 : opts.tier === "medium" ? 1 : 1.5;
    this.glow = new QuadBatch(this.scene, "choir-glow", Math.round(90 * some), "glow", N * 10);
    this.soft = new QuadBatch(this.scene, "choir-spray", Math.round(260 * some), "soft");
    this.loose = new Loose(Math.round(260 * some));
    this.lay(this.soft.mesh);
    this.lay(this.glow.mesh);
    this.owned.push(this.glow, this.soft);
    this.foam = lin("#b9cbe6");
    this.ready = this.build();
    this.ready.catch(() => undefined);
  }

  private async build() {
    const { scene, budget: B } = this, fine = B.islands > 0;
    const [basalt, limestone] = await Promise.all([this.library.get("basalt"), this.library.get("limestone"), this.loadShip()]);
    this.live();
    const rock = groundMaterial("choir-rock", scene, basalt, null, { tintA: "#69727f", tiles: [5, 4, 0.9] }), pale = groundMaterial("choir-robe", scene, limestone, null, { tintA: "#8b96a6", tiles: [2.2, 2, 0.8] });
    (rock.pluginManager?.getPlugin("FarshoreIslandGround") as GroundPlugin).bakedPigment = 0.9;
    this.owned.push(rock, pale);
    LOOKS.forEach((_, i) => this.spires.push(this.solid(spireMesh(i, fine), `choir-spire-${i}`, rock, true)));

    // A singer: a robe in long folds, the hood fallen forward over a lit face; pale crystals grown up round the hem.
    const robe = new Geo(), stones = new Geo(), face = new Geo();
    robe.lathe([[1.9, -0.4], [1.72, 1.1], [1.26, 3.6], [0.92, 5.6], [1.04, 6.4], [0.86, 7.2], [0.4, 7.8], [0.02, 8]], 28, 0, 0, 0, 1);
    const P = robe.positions;
    for (let i = 0; i < P.length; i += 3) {
      const y = P[i + 1], a = Math.atan2(P[i], P[i + 2]), fold = 1 + 0.1 * Math.sin(a * 9 + Math.sin(y * 0.6) * 0.8) * clamp(1 - y / 7, 0, 1);
      P[i] *= fold;
      P[i + 2] = P[i + 2] * fold - Math.pow(Math.max(0, y - 5.6) / 2.4, 2) * 0.55;
      // The opening of the hood.
      if (y > 5.9 && y < 7.6 && P[i + 2] < -0.5 && Math.abs(P[i]) < 0.62) P[i + 2] += 0.55;
    }
    face.lathe([[0.02, 6.2], [0.26, 6.42], [0.33, 6.8], [0.25, 7.14], [0.02, 7.3]], 12, 0, 0, 0, 1);
    for (let i = 0; i < face.positions.length; i += 3) face.positions[i + 2] -= 0.5;
    for (let k = 0; k < 8; k++) crystal(stones, Math.sin(k * 2.4) * (2 + (k % 3) * 0.5), -0.5, Math.cos(k * 2.4) * (2 + (k % 3) * 0.5), 1.1 + (k % 4) * 0.5, 0.2 + (k % 2) * 0.07, Math.sin(k) * 0.45, Math.cos(k * 1.7) * 0.45);
    const lit = emissive("choir-crystal", scene, "#5fb4d8", 0.32, "#16303f"), glowing = emissive("choir-face", scene, "#bfeeff", 3.4);
    this.owned.push(lit, glowing);
    for (const [geo, name, material] of [[robe, "robe", pale], [stones, "crystals", lit], [face, "face", glowing]] as const) {
      const mesh = meshFrom(geo, `choir-singer-${name}`, scene, material, null);
      mesh.position.y = -1e4;
      mesh.receiveShadows = true;
      this.owned.push(mesh);
      this.singers.push(mesh);
    }

    const show = { phase: "song", clock: 24000, beat: 500, songStart: 6000, sections: 6, section: 2, temptation: 80, chart: [], judge: null, done: false, won: false } as unknown as SongState;
    const view = () => {
      this.frame({ state: show, dt: 0.016, still: false, effects: 1, shake: 0 });
      if (this.sinceStrike > 0.05) this.lightning(-80, this.helm.z + 200);
    };
    await this.warm([], [view, view]);
    this.reset();
  }

  /** Back to the mouth of the narrows, for a new song. */
  reset() {
    for (const n of [...this.standing.keys()]) this.fell(n);
    this.seen = -1;
    this.since = this.lure = this.jolt = this.sing = this.ended = this.judged = 0;
    this.wet = 0.3;
    this.rough = 0.14;
    this.first = true;
  }

  private fell(n: number) {
    for (const r of this.standing.get(n) ?? []) for (const m of [r.mesh, ...r.singer]) {
      this.uncast(m);
      m.dispose();
    }
    this.standing.delete(n);
  }

  /** The rocks round her now: raised out of the mist ahead, let go astern. None stand past the end of the song. */
  private stand(z: number, end: number) {
    const a = Math.floor((z - BEHIND) / STEP), b = Math.min(Math.ceil((z + AHEAD) / STEP), Math.floor((end + 6) / STEP));
    for (const n of [...this.standing.keys()]) if (n < a || n > b) this.fell(n);
    for (let n = a; n <= b; n++) {
      if (this.standing.has(n)) continue;
      this.standing.set(n, rocksAt(n).map((r, i) => {
        const mesh = this.spires[r.look].createInstance(`choir-rock-${n}-${i}`);
        mesh.position.set(r.x, 0, r.z);
        mesh.rotation.y = r.turn;
        mesh.scaling.setAll(r.size);
        mesh.isPickable = false;
        const singer = !r.choir ? [] : this.singers.map(part => {
          const inst = part.createInstance(`${part.name}-${n}-${i}`);
          inst.position.set(r.x, LOOKS[3].height * 0.93, r.z);
          inst.isPickable = false;
          return inst;
        });
        mesh.freezeWorldMatrix();
        this.cast([mesh, ...singer.slice(0, 1)]);
        return { ...r, mesh, singer };
      }));
    }
    // The nearest feet, for the surf.
    const near = [...this.standing.values()].flat().sort((p, q) => Math.abs(p.z - z - 18) + Math.abs(p.x) * 0.7 - Math.abs(q.z - z - 18) - Math.abs(q.x) * 0.7);
    for (let i = 0; i < SHOALS; i++) this.narrows.shoals.set(near[i] ? [near[i].x, near[i].z, near[i].radius * 1.12, 0] : [1e5, 1e5, 1, 0], i * 4);
  }

  frame(f: ChoirFrame) {
    const { state: s, still } = f, dt = still ? 0 : Math.min(0.05, f.dt), real = Math.min(0.05, f.dt), { helm, hull } = this;
    if (s.clock < this.seen - 500) this.reset();
    if (s.clock !== this.seen) this.since = 0;
    else this.since += f.dt * 1000;
    this.seen = s.clock;
    const now = s.clock + (s.done ? 0 : Math.min(60, this.since)), end = (songEnd(s) / 1000) * PACE;
    if (s.done) this.ended += real;
    const through = clamp(now / songEnd(s), 0, 1), won = s.done && s.won ? ease(this.ended / 3) : 0, lost = s.done && !s.won ? ease(this.ended / 3) : 0;

    // Temptation: her head comes round toward the singers, and the weather closes on her.
    const k = still || this.first ? 1 : 1 - Math.exp(-dt / 1.1), want = clamp(s.temptation / 100, 0, 1);
    this.lure = mix(this.lure, want, k);
    const lure = this.lure;
    this.rough = mix(this.rough, mix(0.13 + 0.09 * through + 0.24 * lure * lure, 0.1, won), k);
    this.wet = mix(this.wet, mix(clamp(0.24 + 0.24 * through + 0.55 * lure, 0, 1), 0, won), k);
    this.setStorm(this.rough);
    this.setLight(mix(1, 0.62, lure) + 0.25 * won, 1);
    this.setAir(mix(mix(1.1, 0.85, lure), 1.15, won), mix(0.95, 1.1, lure), mix(mix(0.012, 0.0165, lure), 0.007, won));
    const L = this.air.look;
    L.thin = 0.07;
    L.drift = still ? 0.4 : 0.95;
    L.rain = still ? 0 : this.wet;
    L.sheets = this.wet;
    L.shine = 0.6;
    L.drop = 0.0026;
    this.wind.set(-2 - 4 * lure, 0, -3 - 5 * lure);
    this.narrows.rain = still ? 0 : this.wet;
    this.narrows.clock = this.time % 512;

    const along = (now / 1000) * PACE + this.ended * PACE * (1 - lost * 0.8), side = lure * lure * 5 + lost * 4;
    helm.z = along;
    helm.x = channelX(along) + side;
    helm.yaw = still ? 0 : Math.atan2(channelX(along + 3) - channelX(along - 3), 6) + lure * lure * 0.16 + Math.sin(this.time * 0.4) * 0.02;
    helm.speed = this.speed = PACE + 1;
    helm.heel = 0.02 + 0.05 * lure + Math.sin(this.time * 0.6) * 0.012;
    helm.trim = 0;
    helm.sail = 0.45 + 0.35 * lure;
    helm.gust = 0.2 + 0.6 * lure;
    // A stroke to the bar.
    const stroke = (now - s.songStart) / (s.beat * 4);
    this.oars = still ? 0.72 : stroke + 64;

    if (s.judge && s.judge.seq !== this.judged) {
      if (this.judged > 0 && s.judge.grade === "miss" && !still) {
        this.jolt = 0.4;
        hull.vRoll -= 0.12;
        hull.vPitch += 0.08;
      }
      this.judged = s.judge.seq;
    }
    this.look(f, dt);
    this.sail(dt, helm, still);
    this.stand(along, end);
    this.song(s, now, f, dt, lure);
    if (!still && lure > 0.45 && this.strikeDue(lure * 9 * (1 - won))) {
      this.lightning(helm.x + Math.sin(this.time * 7.7) * 120 - 60, helm.z + 150 + Math.abs(Math.cos(this.time * 3.1)) * 180);
      this.onStrike?.();
    }
    this.draw(dt, this.wind);
    this.first = false;
  }

  /** She lies left of the harp; the eye keeps off her quarter, low over the mist. */
  private look(f: ChoirFrame, dt: number) {
    const { camera, helm, aim, time } = this, aspect = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight()), still = f.still;
    camera.fov = 0.86;
    const x = helm.x + ASIDE, z = helm.z - 27;
    // Turned as far as puts her in the left of the picture, whatever its shape.
    const turn = Math.atan(0.7 * Math.tan(camera.fov / 2) * aspect) - Math.atan(ASIDE / 33);
    const k = still || this.first ? 1 : 1 - Math.exp(-dt / 0.7);
    this.eyeX = mix(this.eyeX, x, k);
    camera.position.set(this.eyeX, 7.4, z);
    aim.set(this.eyeX + Math.sin(turn) * 40, 8.3, z + Math.cos(turn) * 40);
    this.jolt = Math.max(0, this.jolt - dt * 1.9);
    const j = this.jolt * this.jolt * f.shake * (still ? 0 : 1);
    if (!still) camera.position.y += Math.sin(time * 0.62) * 0.3 * f.shake;
    if (j > 0.001) camera.position.addInPlaceFromFloats(Math.sin(time * 41) * j * 0.6, Math.sin(time * 53 + 1) * j * 0.6, 0);
    camera.setTarget(aim);
    if (!still) camera.rotation.z += Math.sin(time * 0.5) * 0.009 * f.shake;
  }
  private eyeX = ASIDE;

  /** The Choir's light and its threads of song, spray under the oars. */
  private song(s: SongState, now: number, f: ChoirFrame, dt: number, lure: number) {
    const { glow, soft, loose, camera, path, tone, helm, time, t0, t1 } = this, eye = camera.position, density = this.air.look.density, lamps = this.air.lamps, r = Math.random;
    const singing = s.phase === "song" && s.chart.some(n => n.section > 0 && !n.result && n.at - now < 700 && n.at - now > -100);
    this.sing = mix(this.sing, singing ? 1 : 0.25, f.still ? 1 : 1 - Math.exp(-dt * 4));
    const beat = now >= s.songStart && !f.still ? Math.exp(-(((now - s.songStart) / s.beat) % 1) * 2.6) : 0.3;
    let lit = 0;
    glow.begin(camera);
    soft.begin(camera);
    const c0 = mix(CYAN[0], VIOLET[0], lure), c1 = mix(CYAN[1], VIOLET[1], lure), c2 = mix(CYAN[2], VIOLET[2], lure);
    TINT.set(c0, c1, c2);
    const mast = this.ship?.world(0, FARSHORE.mast.height + 1.2, FARSHORE.mast.z, t1);
    for (const rocks of this.standing.values()) for (const q of rocks) {
      if (!q.choir || !q.singer.length) continue;
      // Each turns to follow her.
      const dx = helm.x - q.x, dz = helm.z + 6 - q.z, yaw = Math.atan2(-dx, -dz), sway = f.still ? 0 : Math.sin(time * 0.9 + q.z) * 0.03;
      for (const m of q.singer) m.rotation.set(sway, yaw, sway * 0.6);
      const d = Math.hypot(dx, dz) || 1, y = LOOKS[3].height * 0.93 + 6.8, x = q.x + (dx / d) * 0.9, z = q.z + (dz / d) * 0.9;
      const power = (0.35 + 0.65 * beat) * (0.55 + 0.45 * this.sing), dim = Math.exp(-Math.hypot(x - eye.x, y - eye.y, z - eye.z) * density);
      glow.quad(x, y, z, 2.6, c0, c1, c2, 0.55 * power * dim);
      glow.quad(x, y, z, 0.8, 0.9, 0.97, 1, 0.8 * power * dim);
      if (lit < 7 && z > eye.z - 8 && z < eye.z + 150) {
        const l = lamps[lit] ?? (lamps[lit] = { x, y, z, strength: 0, colour: TINT });
        l.x = x; l.y = y; l.z = z; l.colour = TINT; l.strength = (0.16 + 0.42 * power) * (1 + 0.7 * lure);
        lit++;
      }
      // The threads: drawn from her lips to the masthead, tighter as the crew give way.
      if (!mast || d > 72 || f.effects <= 0) continue;
      const near = ease((72 - d) / 24) * ease((q.z - helm.z + 26) / 14) * (0.16 + 0.34 * this.sing + 0.4 * lure) * f.effects;
      for (let n = 0; n < 2; n++) {
        for (let i = 0; i < N; i++) {
          const u = i / (N - 1), wave = f.still ? 0 : Math.sin(u * 9 - time * (2.1 + n * 0.5) + n * 2.4) * Math.sin(u * Math.PI) * (1 + lure * 1.2);
          t0.set(mix(x, mast.x, u), mix(y, mast.y, u) + Math.sin(u * Math.PI) * 3.4 + wave, mix(z, mast.z, u) + wave * 0.6);
          path.set([t0.x, t0.y, t0.z], i * 3);
          tone[i] = Math.sin(Math.PI * Math.min(1, u * 1.03)) * near * (0.5 + 0.5 * Math.sin(u * 14 - time * 6 + n)) * dim;
        }
        glow.ribbon(path, tone, N, 0.16 - n * 0.05, c0, c1, c2);
      }
    }
    for (let i = lit; i < lamps.length; i++) lamps[i].strength = 0;
    if (dt > 0 && f.effects > 0) {
      // Mist lifting off the water about her, and spray where the swell meets a rock.
      if (r() < dt * 7 * f.effects) loose.throw(eye.x + (r() - 0.5) * 60 - 14, 0.4 + r(), eye.z + 16 + r() * 60, (r() - 0.5) * 0.6, 0.12 + r() * 0.3, -0.4, 4 + r() * 3, 2.4, 0.8, 0.07, 0);
      const S = this.narrows.shoals, i = Math.floor(r() * SHOALS) * 4;
      if (S[i] < 1e4 && r() < dt * mix(1.6, 5, this.rough * 2) * f.effects) {
        const a = -Math.PI / 2 + (r() - 0.5) * 2.4, x = S[i] + Math.cos(a) * S[i + 2] * 0.92, z = S[i + 1] + Math.sin(a) * S[i + 2] * 0.92;
        for (let n = 0; n < 12; n++) loose.throw(x, 0.3, z, Math.cos(a) * r() * 2 + (r() - 0.5), 2 + r() * 4.5, Math.sin(a) * r() * 2, 0.8 + r() * 0.6, 0.08 + r() * 0.14, 0.4, 0.5, 8);
      }
      loose.step(dt, this.wind);
    }
    loose.draw(soft, this.foam, eye, density);
    glow.end();
    soft.end();
  }
}
const TINT = new Color3(1, 1, 1);
