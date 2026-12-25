// The Gullet Strait, seen from the water off the Farshore's starboard side.
//
// The rules (lib/encounters/scylla-boss.ts, strait-physics.ts) move her along
// one line and judge every strike; this draws her where they say she is:
//
//   whirlpool  the sea itself sinks into a throat astern of her, and she floats
//              on that slope by her own weight (buoyancy.ts), stern down
//   crag       a wall of broken rock to port, the storm light coming over it
//   tendrils   six necks out of six dens, two to a lane, rearing before they
//              strike (tendrils.ts); each strike is a bolt of violet fire
//   ward       the Wayglass's rose of light off her bow, in the lane guarded
//   oars       the bench pulls on the engine's own stroke
//
// `signs` gives the page where the lanes lie on the screen.

import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Viewport } from "@babylonjs/core/Maths/math.viewport";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { Attack, StraitState } from "../../lib/encounters/scylla-boss.ts";
import { STRAIT } from "../../lib/encounters/strait-physics.ts";
import { bladeAt, oarAt } from "../../lib/story/voyage-deck.ts";
import { VOYAGE_WEATHER, type VoyageWeather } from "../../lib/story/voyage.ts";
import type { VoyageTier } from "../../lib/story/voyage-quality.ts";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { Geo, type V3 } from "../ships/geo.ts";
import { plank, woodGeo } from "../voyage/flotsam.ts";
import { emissive, meshFrom } from "../voyage/islands/kit.ts";
import { groundMaterial, type GroundPlugin } from "../voyage/islands/terrain.ts";
import type { OceanExtension } from "../voyage/ocean/ocean.ts";
import { waterHeight } from "../voyage/ocean/gerstner.ts";
import { QuadBatch } from "../voyage/particles.ts";
import { Loose, clamp, ease, mix } from "./loose.ts";
import { SeaStage, lin, type Helm } from "./sea-stage.ts";
import { CRAG, DENS, POOL, cragMesh, shipZ, sunk } from "./strait-crag.ts";
import { Tendrils, type TendrilPose } from "./tendrils.ts";

const WEATHER: VoyageWeather = {
  ...VOYAGE_WEATHER.scylla, label: "The Gullet, under the storm", sky: ["#34324a", "#b3aabd"], clouds: 0.8, cloudColour: "#4a4560",
  haze: "#6d6886", fog: 0, sun: { elevation: 41, azimuth: -60, colour: "#ffe6d2", intensity: 4.6 },
  ambient: { sky: "#a7a4c0", ground: "#3a3844", intensity: 1.05 }, sea: "#1a3a45", shallow: "#458e90", storm: 0.3, wind: 0.8, rain: 0.7,
  lightning: null, exposure: 1.3, grade: { tint: "#ece4ff", saturation: 0.98, contrast: 1.14 },
};

/** The lanes' heights above her waterline, how far off her middle the ward stands, and how wide it is. */
export const LANE_Y = [8.7, 5.35, 2.0] as const;
const WARD_Z = 13.4, WARD_X = 0.5, WARD_R = 1.5;
/** Where each head waits, from her middle, and how thick its neck is. */
const REST: readonly { x: number; y: number; z: number; thick: number }[] = [
  { x: -6.5, y: 15.4, z: 29, thick: 1.3 }, { x: -13, y: 19, z: 40, thick: 1.45 },
  { x: -3.5, y: 9.4, z: 27, thick: 1.2 }, { x: -11, y: 11.8, z: 37.5, thick: 1.5 },
  { x: -2.5, y: 4.4, z: 30.5, thick: 1.2 }, { x: -9.5, y: 5.6, z: 41.5, thick: 1.35 },
];
const VIOLET: readonly [number, number, number] = [0.62, 0.26, 1], GOLD: readonly [number, number, number] = [1, 0.66, 0.2];
const N = 22;

/** What the strait adds to the sea: the whirlpool's slope and its spiral of foam, surf along the crag, rain. */
class StraitWater implements OceanExtension {
  spin = 0;
  strength = 1;
  rain = 0;
  clock = 0;
  readonly uniforms = [{ name: "fsx_pool", size: 4, type: "vec4" }, { name: "fsx_rain", size: 4, type: "vec4" }];
  readonly samplers: string[] = [];
  readonly defs = `
float fsxDrops = 0.0;
`;
  readonly swell = `
  {
    vec2 d = worldPos.xz;
    float r = length(d) + 0.001, q = 1.0 / (1.0 + r * r / ${(POOL.bowl ** 2).toFixed(2)});
    vec2 g = 2.0 * fsx_pool.z * q * q * d / ${(POOL.bowl ** 2).toFixed(2)};
    // Ridges winding down into the throat.
    float ph = 3.0 * atan(d.y, d.x) + 6.0 * log(r) + fsx_pool.x;
    float h = 0.4 * smoothstep(2.0, 9.0, r) * (1.0 - smoothstep(14.0, 44.0, r));
    worldPos.y += h * sin(ph) - fsx_pool.z * q - fsD.y * 0.75 * q;
    g += h * cos(ph) * (3.0 * vec2(-d.y, d.x) + 6.0 * d) / (r * r);
    vec3 n = vFsWaveNormal.xyz;
    vFsWaveNormal.xyz = normalize(vec3(n.x - g.x * n.y, n.y, n.z - g.y * n.y));
    vPositionW = worldPos.xyz;
  }
`;
  readonly ruffle = `
  if (fsx_rain.x > 0.0) {
    float close = 1.0 - smoothstep(22.0, 70.0, fsDist);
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
    float r = max(length(fsWorld), 0.4), ang = atan(fsWorld.y, fsWorld.x), lr = log(r);
    float near = 1.0 - smoothstep(10.0, 46.0, r), ph = 3.0 * ang + 6.0 * lr + fsx_pool.x;
    float ridge = 0.5 + 0.5 * sin(ph - 0.8);
    // Foam drawn out along the spiral, finer and faster toward the throat. (The angle's seam falls on whole tiles.)
    float lod = clamp(log2(fsDist / 26.0), 0.0, 4.0);
    float a = textureLod(fs_spume, vec2(ph / 3.14159, lr * 0.9 - fsx_pool.x * 0.02), lod).r;
    float b = textureLod(fs_spume, vec2(ph / 1.5708 + 0.3, lr * 2.1 + ang / 6.28318), lod).r;
    float drawn = a * 0.6 + b * 0.4;
    fsFoam += near * (smoothstep(0.5, 0.74, drawn) * 0.62 + smoothstep(0.55, 1.0, ridge) * smoothstep(0.36, 0.66, drawn) * 0.5) * fsx_pool.y;
    fsFoam += exp(-pow((r - 4.6) / 1.8, 2.0)) * smoothstep(0.3, 0.6, drawn) * 0.6;
    fsFoam *= smoothstep(0.8, 3.4, r);
    fsShallow = max(fsShallow, near * (0.18 + 0.3 * ridge) * smoothstep(3.0, 9.0, r));
    // The crag's foot: the sea breaks along it.
    float bottom = fsWorld.y < ${CRAG.turn.toFixed(1)} ? fsWorld.x - ${CRAG.x.toFixed(1)} : length(fsWorld - vec2(${(CRAG.x - CRAG.radius).toFixed(1)}, ${CRAG.turn.toFixed(1)})) - ${CRAG.radius.toFixed(1)};
    fsShallow = max(fsShallow, (1.0 - smoothstep(0.0, 9.0, bottom)) * 0.6);
    float edge = bottom - fsD.y * 1.1 + fsA.x * 0.8;
    float wash = 1.0 - smoothstep(0.4, 3.2, abs(edge - 0.6));
    float surge = smoothstep(0.1, 0.8, 0.48 + 0.46 * sin(edge * 1.05 + fsA.y * 1.6 - fs_time.x * 1.9));
    fsFoam += (wash * 0.9 + (1.0 - smoothstep(0.8, 7.0, abs(edge - 3.4))) * surge * 0.5) * smoothstep(0.16, 0.64, fsBreak + 0.05);
    fsFoam += fsxDrops * 0.5;
    fsGloss += fsx_rain.x * 0.32;
  }
`;
  readonly light = `
finalEmissive += vec3(0.03, 0.42, 0.38) * exp(-dot(vPositionW.xz, vPositionW.xz) / 26.0) * 0.6;
`;
  bind(ubo: Parameters<OceanExtension["bind"]>[0]) {
    ubo.updateFloat4("fsx_pool", this.spin, this.strength, POOL.depth, 0);
    ubo.updateFloat4("fsx_rain", this.rain, this.clock, 0, 0);
  }
}

export type StraitFrame = { state: StraitState; dt: number; still: boolean; effects: number; shake: number };
type Spot = { x: number; y: number };
/** Where things lie on the picture, in fractions of it (0 - 1 from its top left). */
export type StraitSigns = { lanes: Spot[]; ends: Spot[]; mouths: Spot[]; hull: Spot; metre: number };

export class StraitStage extends SeaStage {
  readonly ready: Promise<void>;
  /** Set by the scene that shows it: a strike, for its thunder. */
  onStrike: (() => void) | null = null;
  readonly signs: StraitSigns = {
    lanes: LANE_Y.map(() => ({ x: 0, y: 0 })), ends: LANE_Y.map(() => ({ x: 0, y: 0 })), mouths: REST.map(() => ({ x: 0, y: 0 })), hull: { x: 0, y: 0 }, metre: 0,
  };
  /** The encounter's clock as drawn (ms), for the page's own marks. */
  now = 0;
  private readonly pool: StraitWater;
  private tendrils: Tendrils | null = null;
  private ward: Mesh | null = null;
  private readonly drift12: { mesh: InstancedMesh; r: number; a: number; lie: number }[] = [];
  private readonly glow: QuadBatch;
  private readonly soft: QuadBatch;
  private readonly loose: Loose;
  private readonly foam: Color3;
  private readonly helm: Helm = { x: 0, z: 0, yaw: 0, speed: 0, heel: 0, trim: 0, sail: 0.4, gust: 0 };
  private readonly wind = new Vector3(6, 0, -7);
  private readonly eye = new Vector3(42, 11, 40);
  private readonly aim = new Vector3(-10, 5, 36);
  private readonly mouths = REST.map(() => new Vector3());
  private readonly poses: TendrilPose[] = REST.map(() => ({ x: 0, y: 0, z: 0, yaw: Math.PI, pitch: 0, roll: 0, open: 0, scale: 1 }));
  private readonly charge = new Float32Array(REST.length);
  private readonly flinch = new Float32Array(REST.length);
  private readonly path = new Float32Array(N * 3);
  private readonly tone = new Float32Array(N);
  private readonly from = new Map<number, Vector3>();
  private returns: { at: Vector3; head: number; t: number }[] = [];
  private sparks: number[][] = [];
  private seen = -1;
  private since = 0;
  private strokes = -1;
  private beat = 0.72;
  private kicked = -1;
  private judged = -1;
  private phase = 0;
  private guard = 1;
  private raise = 1;
  private lit = 0;
  private knock = 0;
  private vKnock = 0;
  private jolt = 0;
  private ended = 0;
  private rough = 0.3;
  private wet = 0.6;
  private spin = 0;
  private first = true;
  private readonly t0 = new Vector3();
  private readonly t1 = new Vector3();

  constructor(host: HTMLElement, opts: { tier: VoyageTier }) {
    const pool = new StraitWater();
    super(host, { tier: opts.tier, weather: WEATHER, sea: pool, shade: { span: 104, ahead: 14 }, crew: true, fill: { direction: new Vector3(-0.8, -0.45, 0.25), intensity: 1.9 } });
    this.pool = pool;
    // The sea she floats on is the one that is drawn: sunk toward the eye, its waves dying on the slope.
    this.water = (x, z) => this.waterAt(x, z, this.time);
    this.waterAt = (x, z, at) => {
      const q = sunk(Math.hypot(x, z));
      return waterHeight(this.sea, x, z, at) * (1 - 0.75 * q) - POOL.depth * q;
    };
    const some = opts.tier === "low" ? 0.5 : opts.tier === "medium" ? 1 : 1.5;
    this.glow = new QuadBatch(this.scene, "strait-glow", Math.round(220 * some), "glow", N * 10);
    this.soft = new QuadBatch(this.scene, "strait-spray", Math.round(460 * some), "soft");
    this.loose = new Loose(Math.round(460 * some));
    this.lay(this.soft.mesh);
    this.lay(this.glow.mesh);
    this.owned.push(this.glow, this.soft);
    this.foam = lin("#d9dfe8");
    // Kael on the foredeck, the Wayglass up.
    Object.assign(this.deck, { x: 0.1, y: FARSHORE.foredeck.deck, z: 8.5, hold: 1 });
    this.ready = this.build();
    this.ready.catch(() => undefined);
  }

  private async build() {
    const { scene, budget: B } = this;
    const [cliff, moss] = await Promise.all([this.library.get("cliff"), this.library.get("grass"), this.loadShip()]);
    this.live();
    const rock = groundMaterial("strait-rock", scene, cliff, moss, { tintA: "#7d7684", tintB: "#5a6350", tiles: [7, 5, 0.9], cover: [0.72, 0.94, 10, 0.7] });
    (rock.pluginManager?.getPlugin("FarshoreIslandGround") as GroundPlugin).bakedPigment = 1;
    this.owned.push(rock);
    const shape = cragMesh(B.islands > 0), crag = new Mesh("strait-crag", scene), data = new VertexData();
    data.positions = shape.positions;
    data.normals = shape.normals;
    data.colors = shape.colors;
    data.uvs = shape.uvs;
    data.indices = shape.indices;
    data.applyToMesh(crag);
    crag.material = rock;
    crag.isPickable = false;
    crag.receiveShadows = true;
    this.owned.push(crag);
    this.cast([crag]);

    const tendrils = (this.tendrils = new Tendrils(scene, REST.map((r, i) => ({ at: this.den(i), thick: r.thick }))));
    this.owned.push(tendrils);
    this.cast(tendrils.meshes);
    this.fillLight(tendrils.lit, new Vector3(-0.85, -0.3, 0.3), 1.8);

    // The ward: the Wayglass's eight-pointed rose, drawn in light, dished toward the strikes.
    const rose = new Geo(), dish = (r: number) => -0.42 * (r / WARD_R) ** 2;
    const hoop = (r: number, thick: number) => rose.tube(Array.from({ length: 49 }, (_, k) => [Math.cos((k / 48) * 6.2832) * r, Math.sin((k / 48) * 6.2832) * r, dish(r)] as V3), thick, 6, 1);
    hoop(WARD_R, 0.055);
    hoop(WARD_R * 0.82, 0.022);
    hoop(WARD_R * 0.34, 0.03);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 6.2832, long = k % 2 ? 0.8 : 0.98, w = k % 2 ? 0.09 : 0.14;
      for (const s of [-1, 1]) rose.tube([[Math.cos(a) * WARD_R * long, Math.sin(a) * WARD_R * long, dish(WARD_R * long)], [Math.cos(a + s * w * 2.4) * WARD_R * 0.36, Math.sin(a + s * w * 2.4) * WARD_R * 0.36, dish(WARD_R * 0.36)]], 0.02, 5, 1);
    }
    const gold = emissive("strait-ward", scene, "#ffc65e", 3.2);
    const ward = (this.ward = meshFrom(rose, "strait-ward", scene, gold, null));
    ward.isPickable = false;
    this.owned.push(ward, gold);

    // Wreckage going round.
    const M = this.ship!.materials, wood = woodGeo();
    plank(wood, 0, 0, 0, 0.5, 0.12, 3.4, 0, 5);
    plank(wood, 0.4, 0.06, 0.6, 0.34, 0.1, 2.2, 0.5, 9);
    const source = meshFrom(wood, "strait-flotsam", scene, M.timber, null);
    source.position.y = -1e4;
    source.receiveShadows = true;
    this.owned.push(source);
    for (let i = 0; i < 14; i++) {
      const mesh = source.createInstance(`strait-flotsam-${i}`), h = (k: number) => Math.abs(Math.sin(i * 12.9 + k * 7.7) * 43.5) % 1;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.scaling.setAll(0.7 + h(1) * 0.7);
      this.drift12.push({ mesh, r: 6 + h(2) * 28, a: h(3) * 6.28, lie: h(4) * 6.28 });
    }
    this.cast(this.drift12.map(d => d.mesh));

    const strike = (id: number, head: number, lane: number, at: number): Attack => ({ id, head, lane, warnAt: 100, launchAt: at, hitAt: at + 700, phase: 2, group: 1, result: "", readyAt: 0 });
    const show = {
      difficulty: "normal", practice: false, clock: 1500, elapsed: 1500, phase: 2, lull: 0, guard: 1, rowing: false, pos: 70, vel: 0, stroke: 0.2, strokes: 3, accel: 0, push: 0, flow: -1, strength: 1, escape: 35,
      attacks: [strike(1, 0, 0, 1200), strike(2, 3, 1, 2200)], judge: null, kick: { seq: 0, dv: 0 }, hits: 0, done: false, won: false, surging: false,
    } as unknown as StraitState;
    const view = () => {
      this.frame({ state: show, dt: 0.016, still: false, effects: 1, shake: 0 });
      if (this.sinceStrike > 0.05) this.lightning(-60, 170);
    };
    await this.warm([crag], [view, view]);
    this.reset();
  }

  private den(i: number): V3 {
    return [CRAG.x - 11, DENS[i].y - 0.4, DENS[i].z];
  }

  /** Back to the start, for a new round. */
  reset() {
    this.seen = this.strokes = this.kicked = this.judged = -1;
    this.phase = 0;
    this.beat = 0.72;
    this.ended = this.jolt = this.knock = this.vKnock = this.lit = this.since = 0;
    this.raise = 1;
    this.guard = 1;
    this.flinch.fill(0);
    this.from.clear();
    this.returns = [];
    this.sparks = [];
    this.first = true;
  }

  frame(f: StraitFrame) {
    const { state: s, still } = f, dt = still ? 0 : Math.min(0.05, f.dt), real = Math.min(0.05, f.dt), { helm, hull } = this;
    if (s.clock < this.seen - 500) this.reset();
    // The rules tick about 30 times a second; between ticks everything carries on.
    if (s.clock !== this.seen) this.since = 0;
    else this.since += f.dt * 1000;
    this.seen = s.clock;
    const lead = s.done ? 0 : Math.min(50, this.since), now = (this.now = s.clock + lead), pos = clamp(s.pos + (s.vel * lead) / 1000, 0, STRAIT.length);
    if (s.done) this.ended += real;
    const won = s.done && s.won ? ease(this.ended / 3) : 0, lost = s.done && !s.won ? ease(this.ended / 2.5) : 0;
    const maw = clamp(1 - pos / 46, 0, 1) ** 2, tense = s.phase <= 0 ? 0 : (s.phase - 1) / 2;

    // The storm gathers as the fight goes on, and lets go past the crag.
    const k = still || this.first ? 1 : 1 - Math.exp(-dt / 1.6);
    this.rough = mix(this.rough, mix(mix(0.24, 0.44, tense), 0.12, won), k);
    this.wet = mix(this.wet, mix(mix(0.42, 0.85, tense), 0.1, won), k);
    this.setStorm(this.rough);
    this.setLight(mix(mix(1, 0.72, tense), 1.35, won), mix(1, 0.88, tense));
    this.setAir(mix(mix(1.15, 0.8, tense), 1.4, won), 1, mix(mix(0.0055, 0.0085, tense), 0.004, won));
    const L = this.air.look;
    L.thin = 0.04;
    L.drift = still ? 0.35 : 0.85;
    L.rain = still ? 0 : this.wet;
    L.sheets = this.wet * 1.25;
    L.shine = 0.62;
    L.drop = 0.0028;
    this.wind.set(5 + 3 * tense, 0, -6 - 3 * tense);
    const P = this.pool;
    P.rain = still ? 0 : this.wet;
    P.clock = this.time % 512;
    this.spin += dt * (1.5 + 0.9 * (s.strength || 1)) * (1 - won * 0.6);
    P.spin = this.spin % 6283.1853;
    P.strength = mix(0.85, 1.15, clamp((s.strength || 1) / 1.6, 0, 1));

    // Her course, her stroke, and what throws her about.
    const through = s.vel - s.flow;
    helm.z = shipZ(pos) + won * this.ended * 4;
    helm.yaw = still ? 0 : Math.sin(this.time * 0.37) * 0.018 + Math.sin(this.spin * 0.5) * 0.05 * maw + lost * (pos < 4 ? this.ended * 0.9 : 0);
    helm.speed = Math.max(0, through);
    helm.trim = clamp(-s.accel * 0.0035, -0.05, 0.05);
    helm.heel = 0.035 + 0.03 * Math.sin(this.time * 0.8) + maw * 0.12;
    helm.sail = 0.35 + 0.2 * tense;
    helm.gust = 0.3 + 0.3 * tense;
    this.speed = helm.speed;
    this.row(s, lead, dt, f);
    if (s.kick.seq !== this.kicked) {
      if (this.kicked >= 0 && !still) {
        hull.vPitch += s.kick.dv > 0 ? -0.1 * s.kick.dv : 0.28;
        hull.vRoll += s.kick.dv > 0 ? 0 : 0.22;
        if (s.kick.dv > 1) this.burst();
      }
      this.kicked = s.kick.seq;
    }
    this.deck.hold = mix(this.deck.hold, s.rowing ? 0.35 : 1, still ? 1 : 1 - Math.exp(-real * 9));
    this.sail(dt, helm, still);
    this.look(f, dt, pos, maw);
    this.strain(s, now, f, real);
    this.shield(s, real, f);
    this.wreckage(dt, still);
    this.signsFor();
    this.spatter(s, now, dt, f, maw);

    if (s.phase !== this.phase) {
      if (s.phase >= 1 && !still) this.lightning(-70 + 20 * s.phase, helm.z + 120);
      this.phase = s.phase;
    }
    if (!still && this.strikeDue(mix(4, 11, tense) * (1 - won))) {
      const n = Math.sin(this.time * 7.7);
      this.lightning(-130 + n * 80, helm.z - 40 + Math.abs(Math.cos(this.time * 3.1)) * 260);
      this.onStrike?.();
    }
    this.draw(dt, this.wind);
    this.first = false;
  }

  /** The bench on the engine's stroke: a catch when it counts one, blades clear and waiting while they rest. */
  private row(s: StraitState, lead: number, dt: number, f: StraitFrame) {
    let count = s.strokes, stroke = s.stroke;
    if (stroke >= 0 && !s.done) {
      stroke += lead / 1000 / STRAIT.strokeSeconds;
      if (stroke >= 1 && !s.rowing) stroke = -1;
    }
    const goal = count + (stroke < 0 ? 0.72 : s.rowing ? stroke : Math.min(0.72, stroke));
    // The hands follow it, never backward and never faster than arms can move.
    if (this.first || f.still || goal < this.beat - 1 || goal > this.beat + 2) this.beat = goal;
    else this.beat = Math.max(this.beat, Math.min(goal, this.beat + dt * 5));
    this.oars = this.beat;
    if (s.strokes !== this.strokes) {
      if (this.strokes >= 0 && s.strokes > this.strokes && this.ship && !f.still) {
        const R = this.ocean.plugin.ripples, pose = oarAt(0.04), r = Math.random;
        let i = 0;
        for (const side of [-1, 1]) for (let k = 0; k < FARSHORE.oars.count; k++, i++) {
          const b = bladeAt(k, side, pose), p = this.ship.world(b[0], 0, b[2], this.t0), y = this.water(p.x, p.z);
          R.set([p.x, p.z, 0, 1], i * 4);
          for (let n = 0; n < 5 * f.effects; n++) this.loose.throw(p.x + (r() - 0.5) * 0.7, y + 0.1, p.z + (r() - 0.5) * 0.7, side * r() * 1.4, 1.6 + r() * 2.6, -0.6 - r() * 1.8, 0.45 + r() * 0.4, 0.04 + r() * 0.05, 0, 0.85, 10);
        }
      }
      count = s.strokes;
      this.strokes = count;
    }
    const R = this.ocean.plugin.ripples;
    for (let i = 0; i < R.length; i += 4) if (R[i + 3] > 0) {
      R[i + 2] += dt;
      R[i + 3] = clamp((1.5 - R[i + 2]) * 3, 0, 1);
    }
  }

  private look(f: StraitFrame, dt: number, pos: number, maw: number) {
    const { camera, eye, aim, helm, time } = this, w = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight()), tall = clamp((1.55 - w) / 0.9, 0, 1), still = f.still;
    // Near the whirlpool the eye turns astern to look down its throat; out along the strait it looks ahead.
    const out = ease((pos - 45) / 120), k = still || this.first ? 1 : 1 - Math.exp(-dt / 0.5);
    camera.fov = mix(0.78, 1.14, tall);
    eye.x = mix(eye.x, mix(42, 47, out) + 4 * maw, k);
    eye.y = mix(eye.y, mix(16, 10.5, out) + 7 * maw, k);
    eye.z = mix(eye.z, helm.z + mix(19.5, 17, out) + 5 * maw, k);
    aim.x = -10;
    aim.y = mix(aim.y, mix(3.4, 6.4, out) - 6 * maw, k);
    aim.z = mix(aim.z, helm.z + mix(5.5, 19, out) - 1.5 * maw + 3 * tall, k);
    camera.position.copyFrom(eye);
    this.jolt = Math.max(0, this.jolt - dt * 1.9);
    const j = this.jolt * this.jolt * f.shake * (still ? 0 : 1);
    if (!still) camera.position.y += Math.sin(time * 0.7) * 0.22 * f.shake;
    if (j > 0.001) camera.position.addInPlaceFromFloats(0, Math.sin(time * 53 + 1) * j * 0.6, Math.sin(time * 41) * j * 0.7);
    camera.setTarget(aim);
    if (!still) camera.rotation.z += Math.sin(time * 0.53) * 0.008 * f.shake;
    // The marks below are placed by this very view.
    camera.getViewMatrix(true);
  }

  /** Each neck: waiting, rearing back as it warns, striking, and sinking spent afterward. */
  private strain(s: StraitState, now: number, f: StraitFrame, real: number) {
    const T = this.tendrils;
    if (!T) return;
    const { helm, hull, time } = this, move = f.still ? 0 : 1, gone = s.done && s.won ? ease(this.ended / 2.5) : 0;
    for (let i = 0; i < REST.length; i++) {
      const r = REST[i], p = this.poses[i], breathe = Math.sin(time * 0.8 + i * 1.7) * move, coil = Math.cos(time * 0.55 + i * 2.3) * move;
      let x = r.x + coil * 0.8, y = r.y + breathe * 0.7, z = helm.z + r.z + Math.sin(time * 0.43 + i) * 0.8 * move, open = 0.1 + 0.08 * Math.max(0, breathe), scale = 1, charge = 0, nod = 0;
      if (s.lull > 0) {
        // Gathering: all of them drawn back to the rock, hissing.
        const g = ease(Math.min(s.lull, 2400 - s.lull) / 500);
        x -= 5 * g; y += 2 * g; z += 3 * g; open += 0.35 * g;
      }
      let mine: Attack | null = null;
      for (const a of s.attacks) if (a.head === i && now >= a.warnAt - 50 && now < a.hitAt + 1600 && (!mine || a.warnAt < mine.warnAt)) mine = a;
      const lane = mine ? mine.lane : i >> 1, ty = hull.heave + LANE_Y[lane];
      const dx = WARD_X - x, dy = ty - y, dz = helm.z + WARD_Z - z, l = Math.hypot(dx, dy, dz) || 1;
      if (mine) {
        if (now < mine.launchAt) {
          const u = clamp((now - mine.warnAt) / (mine.launchAt - mine.warnAt), 0, 1), e = ease(u);
          charge = u;
          x -= (dx / l) * 3.4 * e; y += 2.2 * e; z -= (dz / l) * 3.4 * e;
          open = mix(open, 0.75, e);
          scale = 1 + 0.06 * e;
          nod = -0.22 * e;
          if (u > 0.75) y += Math.sin(now / 22) * 0.14 * (u - 0.75) * 4 * move;
        } else if (now < mine.hitAt + 250) {
          const u = (now - mine.launchAt) / 200, lunge = u < 1 ? 1 - (1 - u) ** 2 : Math.max(0, 1 - (u - 1) / 3), back = Math.max(0, 1 - u);
          x += (dx / l) * (6 * lunge - 3.4 * back); y += (dy / l) * 6 * lunge + 2.2 * back; z += (dz / l) * (6 * lunge - 3.4 * back);
          open = 0.35 + 0.65 * Math.max(0, 1 - u * 0.4);
          scale = 1 + 0.06 * back;
          nod = 0.2 * lunge;
          charge = Math.max(0, 1 - u * 1.5);
        } else {
          const rest = Math.sin(clamp((now - mine.hitAt - 250) / 1350, 0, 1) * Math.PI);
          y -= 1.5 * rest; x -= 1.2 * rest;
          nod = 0.3 * rest;
          open = 0.1 + 0.25 * rest;
        }
      }
      const hurt = (this.flinch[i] = Math.max(0, this.flinch[i] - real * 1.6));
      if (hurt > 0) {
        const e = ease(hurt);
        x -= 5 * e; y += 3 * e; z += 5 * e;
        nod -= 0.7 * e * (0.6 + 0.4 * Math.sin(hurt * 14));
        open = Math.max(open, e);
      }
      // Past the crag they can only watch her go.
      x -= 8 * gone; z -= 16 * gone; y -= 4 * gone;
      const ax = WARD_X - x, ay = ty - y, az = helm.z + WARD_Z - z, flat = Math.hypot(ax, az);
      p.x = x; p.y = Math.max(y, this.water(x, z) + 1.7 * r.thick); p.z = z;
      p.yaw = Math.atan2(ax, az) + coil * 0.05;
      p.pitch = Math.atan2(-ay, flat) * 0.85 + nod;
      p.roll = coil * 0.07;
      p.open = open;
      p.scale = scale;
      this.charge[i] = charge;
      T.pose(i, this.den(i), p, time * move);
      T.point(i, -0.32, 2.3, this.mouths[i]);
    }
  }

  /** The ward's place: a lane's height off her bow, carried by her. */
  private spot(lane: number, out: Vector3) {
    return this.ship ? this.ship.world(WARD_X, LANE_Y[lane], WARD_Z, out) : out.set(WARD_X, LANE_Y[lane], this.helm.z + WARD_Z);
  }

  private shield(s: StraitState, real: number, f: StraitFrame) {
    const { ward, t0, t1 } = this;
    if (!ward) return;
    const quick = this.first ? 1 : 1 - Math.exp(-real * 20);
    this.guard = mix(this.guard, s.guard, quick);
    this.raise = mix(this.raise, s.rowing ? 0 : 1, this.first ? 1 : 1 - Math.exp(-real * 16));
    this.lit = Math.max(0, this.lit - real * 2.6);
    this.vKnock += (-190 * this.knock - 17 * this.vKnock) * real;
    this.knock += this.vKnock * real;
    if (s.judge && s.judge.seq !== this.judged) {
      const j = s.judge, fresh = this.judged >= 0 || s.judge.seq === 1;
      this.judged = j.seq;
      if (fresh) this.judge(j.grade, j.lane, j.head, f);
    } else if (!s.judge) this.judged = Math.max(this.judged, 0);
    // Between two lanes it slides; lowered, it folds down small to the glass in Kael's hand.
    const lane = Math.floor(clamp(this.guard, 0, 2)), part = clamp(this.guard, 0, 2) - lane;
    this.spot(lane, t0);
    if (part > 0) Vector3.LerpToRef(t0, this.spot(Math.min(2, lane + 1), t1), part, t0);
    this.ship?.world(-0.1, FARSHORE.foredeck.deck + 1.35, 9.1, t1);
    Vector3.LerpToRef(t1, t0, this.raise, ward.position);
    ward.position.z -= this.knock;
    const size = mix(0.14, 1, this.raise) * (1 + 0.12 * this.lit);
    ward.scaling.setAll(size);
    // Turned a little to the eye, so the rose reads from her beam.
    ward.rotation.set(0, 0.72, f.still ? 0 : this.time * 0.35);
    ward.setEnabled(!(s.done && !s.won));
  }

  /** What a strike came to: gold thrown back, a block, or a wound in her side. */
  private judge(grade: "perfect" | "blocked" | "hit", lane: number, head: number, f: StraitFrame) {
    const at = this.spot(lane, this.t0), r = Math.random, fx = f.still ? 0 : f.effects;
    if (grade !== "hit") {
      const perfect = grade === "perfect";
      this.lit = 1;
      this.vKnock += perfect ? 9 : 6;
      this.jolt = Math.max(this.jolt, perfect ? 0.42 : 0.3);
      for (let i = 0; i < (perfect ? 46 : 22) * fx; i++) {
        const a = r() * 6.283, v = 4 + r() * 10;
        this.sparks.push([at.x, at.y, at.z, Math.cos(a) * v * 0.8, Math.sin(a) * v, 2 + r() * 8, 0, 0.35 + r() * 0.4, 0]);
      }
      if (perfect) this.returns.push({ at: at.clone(), head, t: 0 });
    } else {
      this.jolt = 0.9;
      this.hull.vRoll += 0.3;
      this.wound = 1;
      const h = this.ship?.world(1.6, 1.6, 6.5, this.t1) ?? at;
      for (let i = 0; i < 40 * fx; i++) this.sparks.push([h.x, h.y, h.z, 1 + r() * 7, 2 + r() * 7, (r() - 0.6) * 9, 0, 0.5 + r() * 0.5, 1]);
      for (let i = 0; i < 46 * fx; i++) this.loose.throw(h.x + r(), h.y - 1, h.z + (r() - 0.5) * 4, 1 + r() * 3.5, 3 + r() * 6, (r() - 0.6) * 3, 0.8 + r() * 0.5, 0.05 + r() * 0.1, 0, 0.9, 10);
      for (let i = 0; i < 8 * fx; i++) this.loose.throw(h.x, h.y, h.z + (r() - 0.5) * 3, r() * 2, 2 + r() * 2, 0, 1.3, 0.7, 1.6, 0.35, 0);
    }
    this.sparks = this.sparks.slice(-110);
  }
  /** 1 as she is struck, dying away: the page reddens with it. */
  wound = 0;

  private wreckage(dt: number, still: boolean) {
    for (const d of this.drift12) {
      if (!still) {
        d.a -= (dt * 62) / (d.r * d.r + 60);
        d.r -= (dt * 9) / (d.r + 4);
        if (d.r < 2.6) d.r = 36;
      }
      const x = Math.cos(d.a) * d.r, z = Math.sin(d.a) * d.r, q = sunk(d.r), slope = (2 * POOL.depth * q * q * d.r) / POOL.bowl ** 2, up = ease((36 - d.r) / 5), under = (1 - up) * 1.2 + (1 - ease((d.r - 2.6) / 2)) * 1.5;
      d.mesh.position.set(x, (still ? -POOL.depth * q : this.water(x, z)) + 0.05 - under, z);
      const tilt = Math.atan(slope), yaw = d.lie - d.a;
      // Lying on the slope, its fall toward the eye.
      d.mesh.rotation.set(-Math.sin(d.a) * tilt, yaw, Math.cos(d.a) * tilt);
    }
  }

  private signsFor() {
    const { camera, scene, signs, t0, t1 } = this, w = this.engine.getRenderWidth(), h = this.engine.getRenderHeight();
    const view = camera.getViewMatrix(), M = this.toScreen;
    view.multiplyToRef(camera.getProjectionMatrix(true), M);
    this.port.width = w;
    this.port.height = h;
    const put = (v: Vector3, out: Spot) => {
      Vector3.ProjectToRef(v, IDENTITY, M, this.port, t1);
      out.x = t1.x / w;
      out.y = t1.y / h;
    };
    void scene;
    for (let lane = 0; lane < 3; lane++) {
      put(this.spot(lane, t0), signs.lanes[lane]);
      t0.set(WARD_X, t0.y, this.helm.z + 26);
      put(t0, signs.ends[lane]);
    }
    this.mouths.forEach((m, i) => put(m, signs.mouths[i]));
    this.spot(1, t0);
    t0.y += 1;
    const y = signs.lanes[1].y;
    put(t0, signs.hull);
    signs.metre = Math.abs(signs.hull.y - y);
    if (this.ship) put(this.ship.world(1.6, 3, 4.5, t0), signs.hull);
  }
  private readonly toScreen = new Matrix();
  private readonly port = new Viewport(0, 0, 1, 1);

  /** The bolt's way at `u`: out of the jaws, dropping into its lane, then flat to the ward. */
  private flight(from: Vector3, lane: number, u: number, out: Vector3) {
    const to = this.spot(lane, this.t1), v = 1 - u, cx = mix(from.x, to.x, 0.55), cy = mix(from.y, to.y, 0.92), cz = mix(from.z, to.z, 0.36);
    return out.set(v * v * from.x + 2 * v * u * cx + u * u * to.x, v * v * from.y + 2 * v * u * cy + u * u * to.y, v * v * from.z + 2 * v * u * cz + u * u * to.z);
  }

  /** Everything made of light and loose water, and the lamps the fog sees. */
  private spatter(s: StraitState, now: number, dt: number, f: StraitFrame, maw: number) {
    const { glow, soft, loose, camera, path, tone, t0, time, helm } = this, eye = camera.position, density = this.air.look.density, fx = f.effects, r = Math.random, lamps = this.air.lamps;
    let lit = 0;
    const lamp = (x: number, y: number, z: number, strength: number, colour: Color3) => {
      if (lit >= 8 || strength <= 0) return;
      const l = lamps[lit] ?? (lamps[lit] = { x, y, z, strength, colour });
      l.x = x; l.y = y; l.z = z; l.colour = colour; l.strength = strength;
      lit++;
    };
    const dim = (v: Vector3) => Math.exp(-Vector3.Distance(v, eye) * density);
    glow.begin(camera);
    soft.begin(camera);
    lamp(0, -5.5, 0, 0.5 + maw * 0.6, TEAL);
    const ward = this.ward;
    if (ward?.isEnabled()) {
      const a = (0.1 + 0.5 * this.lit) * this.raise + 0.12, at = ward.position;
      glow.quad(at.x, at.y, at.z, mix(0.5, 2.5, this.raise) * (1 + this.lit * 0.4), ...GOLD, a);
      if (this.lit > 0) glow.quad(at.x, at.y, at.z, 1.1, 1, 0.9, 0.6, this.lit * 0.8);
      lamp(at.x, at.y, at.z, 0.05 + 0.35 * this.lit, AMBER);
    }
    for (const a of s.attacks) {
      const mouth = this.mouths[a.head];
      if (!a.result && now >= a.warnAt && now < a.hitAt) {
        // The lane it will take burns violet, brighter as the moment nears, its light running at the ship.
        const u = clamp((now - a.warnAt) / (a.hitAt - a.warnAt), 0, 1), charge = this.charge[a.head];
        for (let i = 0; i < N; i++) {
          const v = i / (N - 1), run = f.still ? 1 : 0.55 + 0.45 * Math.sin(v * 26 - time * 17);
          this.flight(mouth, a.lane, v, t0);
          path.set([t0.x, t0.y, t0.z], i * 3);
          tone[i] = (0.3 + 0.7 * u) * run * dim(t0) * ease(v * 6 + 0.2);
        }
        glow.ribbon(path, tone, N, 0.42 + 0.3 * u, ...VIOLET);
        glow.ribbon(path, tone, N, 0.11, 0.92, 0.8, 1);
        const d = dim(mouth);
        glow.quad(mouth.x, mouth.y, mouth.z, 1.2 + 1.9 * charge, ...VIOLET, (0.25 + 0.7 * charge) * d);
        glow.quad(mouth.x, mouth.y, mouth.z, 0.4 + 0.6 * charge, 0.95, 0.85, 1, charge * d);
        lamp(mouth.x, mouth.y, mouth.z, 0.05 + 0.34 * charge, LILAC);
      }
      if (now < a.launchAt || (a.result && a.result !== "hit")) continue;
      const u = (now - a.launchAt) / (a.hitAt - a.launchAt);
      if (u > (a.result === "hit" ? 1.2 : 1.05)) continue;
      let from = this.from.get(a.id);
      if (!from) this.from.set(a.id, (from = mouth.clone()));
      for (let j = 0; j < 12; j++) {
        this.flight(from, a.lane, clamp(Math.min(1, u) - j * 0.028, 0, 1), t0);
        // Through a lowered guard it carries on into her side.
        if (u > 1) { t0.z -= (u - 1) * 26; t0.y -= (u - 1) * 9; }
        const d = dim(t0);
        if (j === 0) {
          glow.quad(t0.x, t0.y, t0.z, 2.5, ...VIOLET, 0.95 * d);
          glow.quad(t0.x, t0.y, t0.z, 1.05, 0.93, 0.8, 1, d);
          glow.quad(t0.x, t0.y, t0.z, 0.5, 1, 1, 1, d);
          lamp(t0.x, t0.y, t0.z, 0.5, LILAC);
        } else glow.quad(t0.x, t0.y, t0.z, 1.3 * (1 - j / 13), ...VIOLET, 0.6 * (1 - j / 12) * d);
      }
    }
    for (const id of this.from.keys()) if (!s.attacks.some(a => a.id === id)) this.from.delete(id);

    // A perfect parry sends it home as gold.
    for (const q of this.returns) {
      q.t += Math.min(0.05, f.dt);
      const u = clamp(q.t / 0.45, 0, 1), to = this.mouths[q.head];
      for (let j = 0; j < 9; j++) {
        const v = clamp(u - j * 0.035, 0, 1), e = 1 - (1 - v) ** 2;
        t0.set(mix(q.at.x, to.x, e), mix(q.at.y, to.y, e) + Math.sin(v * Math.PI) * 2.4, mix(q.at.z, to.z, e));
        const d = dim(t0);
        glow.quad(t0.x, t0.y, t0.z, j ? 1.2 * (1 - j / 10) : 2.2, ...GOLD, (j ? 0.5 * (1 - j / 9) : 0.95) * d);
        if (!j) lamp(t0.x, t0.y, t0.z, 0.42, AMBER);
      }
      if (q.t >= 0.45) {
        this.flinch[q.head] = 1;
        for (let i = 0; i < 22 * fx; i++) this.sparks.push([to.x, to.y, to.z, (r() - 0.5) * 11, (r() - 0.3) * 10, (r() - 0.3) * 11, 0, 0.5 + r() * 0.3, 0]);
      }
    }
    this.returns = this.returns.filter(q => q.t < 0.45);

    if (dt > 0 && fx > 0) {
      // Spume torn off the pool's lip and carried up the crag.
      if (r() < dt * 26 * fx) {
        const a = r() * 6.283, d = 5 + r() * 9, x = Math.cos(a) * d, z = Math.sin(a) * d;
        loose.throw(x, this.water(x, z) + 0.4, z, -Math.sin(a) * -3, 1.6 + r() * 2.4, Math.cos(a) * -3, 1.6 + r(), 0.7, 1.5, 0.13, 0);
      }
      // Seas bursting along its foot.
      if (r() < dt * mix(1.2, 3, this.rough * 2) * fx) {
        const z = helm.z + (r() - 0.25) * 90, x = CRAG.x + 0.6;
        if (z < CRAG.turn) for (let i = 0; i < 16; i++) loose.throw(x + r(), 0.4, z + (r() - 0.5) * 5, 0.6 + r() * 2.4, 3.5 + r() * 6.5, (r() - 0.5) * 2.4, 1 + r() * 0.6, 0.1 + r() * 0.2, 0.5, 0.55, 8);
      }
      loose.step(dt, this.wind);
    }
    const step = f.still ? 0 : Math.min(0.05, f.dt);
    for (const p of this.sparks) {
      p[0] += p[3] * step; p[1] += p[4] * step; p[2] += p[5] * step;
      p[4] -= 9 * step; p[6] += step;
      const a = 1 - p[6] / p[7];
      if (a > 0) glow.quad(p[0], p[1], p[2], 0.13, p[8] ? 0.8 : 1, p[8] ? 0.42 : 0.76, p[8] ? 1 : 0.32, a, p[3], p[4], p[5], 0.06);
    }
    this.sparks = this.sparks.filter(p => p[6] < p[7]);
    this.wound = Math.max(0, this.wound - Math.min(0.05, f.dt) * 1.8);
    loose.draw(soft, this.foam, eye, density);
    for (let i = lit; i < lamps.length; i++) lamps[i].strength = 0;
    glow.end();
    soft.end();
  }
}

const IDENTITY = Matrix.Identity();
const TEAL = lin("#46f0d8"), AMBER = lin("#ffc05a"), LILAC = lin("#a45cff");
