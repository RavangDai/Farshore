// The Gale Reaches, sailed from just behind the Farshore's port quarter.
//
// The trial's rules (lib/encounters/odyssey-games.ts, aeolus-course.ts) are the
// ones the painted scene plays by; channel.ts lays their chart on the sea.
// Everything here stands where they say it does:
//
//   gates       two headlands of wet limestone, a lamp buoy riding at each tip
//   fair wind   the lane of a golden gust: light racing over the water to the gate
//               and ribbons of it in the air (green when it carries a repair)
//   crosswind   a band of black, ruffled water with violet wind tearing across it;
//               Saevra, the Sky-Ray, stoops along it as she blows
//   weather     broken cloud and shafts of sun at the start, rain and lightning
//               as the course wears on, and the sun out again at the harbour

import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { GOLD_HALF, GOLD_LANE, crosswindAt, goldenGustAt, type WindState } from "../../lib/encounters/odyssey-games.ts";
import { LOOK_COUNT, SHIP_X, gateHeadlands, type Headland } from "../../lib/encounters/aeolus-course.ts";
import type { TrialId } from "../../lib/arcade/arcade.ts";
import type { VoyageWeather } from "../../lib/story/voyage.ts";
import type { VoyageTier } from "../../lib/story/voyage-quality.ts";
import { Geo } from "../ships/geo.ts";
import type { OceanExtension } from "../voyage/ocean/ocean.ts";
import { QuadBatch } from "../voyage/particles.ts";
import { emissive, meshFrom } from "../voyage/islands/kit.ts";
import { tower } from "../voyage/islands/shapes.ts";
import { GroundPlugin, groundMaterial } from "../voyage/islands/terrain.ts";
import { skyRayBody } from "../voyage/islands/sky-ray.ts";
import { ALONG, COAST_PERIOD, SHORE_MAP, SHORE_X, across, coastMesh, headlandMesh, narrowsOf, seaX, seaZ, waterlineAt, writeShore, type Narrows, type RockMesh } from "./channel.ts";
import { Loose, bell, clamp, ease, frac, mix } from "./loose.ts";
import { SeaStage, lin, type Helm } from "./sea-stage.ts";

/** The trial's sky: a gale breaking up ahead of her, the sun low over the port bow. */
const WEATHER: VoyageWeather = {
  label: "The Gale Reaches, driving through", sky: ["#33485e", "#c2cdd0"], clouds: 0.72, cloudColour: "#8794a0", stars: false,
  haze: "#94a9b6", fog: 0, sun: { elevation: 23, azimuth: -27, colour: "#ffe6c6", intensity: 3.4 },
  ambient: { sky: "#b9cddb", ground: "#5d6267", intensity: 0.82 }, sea: "#143540", shallow: "#3c857d", storm: 0.5,
  wind: 0.96, rain: 0.4, mist: 0.3, lightning: null, exposure: 1.06,
  grade: { tint: "#eaf0f1", saturation: 0.9, contrast: 1.12 }, shafts: 0.5, birds: false,
};

const LANES = 3, BANDS = 3;
const GOLD: readonly [number, number, number] = [1, 0.6, 0.17], GREEN: readonly [number, number, number] = [0.26, 1, 0.5], VIOLET: readonly [number, number, number] = [0.6, 0.38, 1];

/** What the channel adds to the sea: its coast's surf, rain on the water, the lanes of fair wind and the crosswinds. */
class ChannelSea implements OceanExtension {
  readonly lanes = new Float32Array(LANES * 4);
  readonly laneKinds = new Float32Array(LANES * 4);
  readonly bands = new Float32Array(BANDS * 4);
  rain = 0;
  clock = 0;
  shore: RawTexture | null = null;
  readonly uniforms = [
    { name: "fsx_lane", size: 4, type: "vec4", arraySize: LANES },
    { name: "fsx_kind", size: 4, type: "vec4", arraySize: LANES },
    { name: "fsx_band", size: 4, type: "vec4", arraySize: BANDS },
    { name: "fsx_rain", size: 4, type: "vec4" },
  ];
  readonly samplers = ["fsx_shore"];
  readonly defs = `
uniform sampler2D fsx_shore;
float fsxDrops = 0.0;
float fsxBlow = 0.0;
`;
  readonly ruffle = `
  // A crosswind: a band of black water, torn into streaks that race across the channel the way it blows.
  for (int i = 0; i < ${BANDS}; i++) {
    vec4 b = fsx_band[i];
    float over = smoothstep(b.x - 1.5, b.x + 3.0, fsWorld.y) * (1.0 - smoothstep(b.y - 3.0, b.y + 1.5, fsWorld.y)) * b.w;
    vec2 runAt = vec2(fsWorld.y / 8.0, fsWorld.x / 36.0 - b.z * fs_time.x * 0.55);
    float streak = texture2D(fs_ripple, runAt).b;
    vec2 flurryAt = vec2(fsWorld.y / 2.6, fsWorld.x / 1.9 - b.z * fs_time.x * 1.6);
    vec2 flurry = texture2D(fs_ripple, flurryAt).xy * 2.0 - 1.0;
    float k = over * smoothstep(0.12, 0.6, streak + over * 0.22);
    fsSlope += vec2(b.z * flurry.y, flurry.x * 0.5) * k * 0.2 * (1.0 - smoothstep(0.1, 0.45, length(fwidth(flurryAt))));
    fsPaw = max(fsPaw, k);
    fsxBlow = max(fsxBlow, k * (0.35 + 0.65 * smoothstep(0.5, 0.75, streak)));
  }
  // Rain on the sea: rings opening where drops fall, and the white fleck each one throws up.
  if (fsx_rain.x > 0.0) {
    float close = 1.0 - smoothstep(16.0, 60.0, fsDist);
    for (int k = 0; k < 2; k++) {
      float size = k == 0 ? 0.62 : 0.94;
      vec2 at = fsWorld / size + float(k) * vec2(0.37, 0.71), id = floor(at), cell = at - id - 0.5;
      float beat = fsx_rain.y * 1.7 + fsHash(id + float(k) * 5.0) * 9.0, lap = floor(beat), age = beat - lap;
      vec2 off = (vec2(fsHash(id + lap * 1.7), fsHash(id * 1.3 + lap * 2.3)) - 0.5) * 0.5;
      float falls = step(fsHash(id * 0.7 + lap * 3.1), fsx_rain.x) * close;
      vec2 d = cell - off;
      float r = length(d), q = (r - age * 0.4) / 0.055;
      fsSlope += d / max(r, 0.02) * exp(-q * q) * (1.0 - age) * 0.55 * falls;
      fsxDrops += falls * exp(-r * r / 0.0045) * (1.0 - smoothstep(0.0, 0.3, age));
    }
  }
`;
  readonly surface = `
  {
    // The channel's own coast: the sea shoals and breaks along the very line she strikes on.
    float bottom = texture2D(fsx_shore, vec2(fsWorld.x / ${SHORE_MAP.width}.0 + 0.5, (fsWorld.y + ${(SHORE_MAP.length / SHORE_MAP.rows / 2).toFixed(3)}) / ${SHORE_MAP.length}.0)).r * ${SHORE_MAP.range}.0 - ${SHORE_MAP.offset}.0;
    bottom = abs(fsWorld.x) < ${SHORE_MAP.width / 2 - 1}.0 ? bottom : 60.0;
    fsShallow = max(fsShallow, (1.0 - smoothstep(0.0, 13.0, bottom)) * 0.85);
    float edge = bottom - fsD.y * 1.2 + fsA.x * 0.7;
    float wash = 1.0 - smoothstep(0.4, 3.4, abs(edge - 0.5));
    float swell = smoothstep(0.1, 0.8, 0.48 + 0.46 * sin(edge * 1.05 + fsA.y * 1.6 - fs_time.x * 2.0));
    float breaker = (1.0 - smoothstep(0.8, 8.0, abs(edge - 4.0))) * swell;
    fsFoam += (wash * 0.95 + breaker * 0.55) * smoothstep(0.14, 0.62, fsBreak + fsCrest * 0.2);
    fsFoam += fsxDrops * 0.5 + fsxBlow * smoothstep(0.45, 0.85, fsFine.r + fsxBlow * 0.2) * 0.35;
    // Rain roughens the skin of the sea: it mirrors less sharply.
    fsGloss += fsx_rain.x * 0.35;
  }
`;
  readonly light = `
for (int i = 0; i < ${LANES}; i++) {
  vec4 l = fsx_lane[i];
  float across = abs(vPositionW.x - l.x) / ${across(GOLD_HALF).toFixed(2)};
  float along = smoothstep(l.y - 2.0, l.y + 9.0, vPositionW.z) * (1.0 - smoothstep(l.z - 1.0, l.z + 2.0, vPositionW.z));
  float inside = along * (1.0 - smoothstep(0.62, 1.08, across)) * l.w;
  float run = texture2D(fs_spume, vec2(vPositionW.x / 2.7, vPositionW.z / 30.0 - fs_time.x * 1.1)).r;
  float arrow = fract((vPositionW.z + abs(vPositionW.x - l.x) * 0.9) / 10.5 - fs_time.x * 1.25);
  float mark = smoothstep(0.62, 0.9, arrow) * (1.0 - smoothstep(0.93, 0.98, arrow));
  vec3 tint = fsx_kind[i].rgb;
  finalEmissive += tint * inside * (0.07 + smoothstep(0.52, 0.8, run) * 0.85 + mark * 0.42) * (0.75 + 0.25 * normalW.y);
  finalEmissive += tint * along * l.w * 0.16 * (1.0 - smoothstep(0.0, 0.1, abs(across - 1.0)));
}
for (int i = 0; i < ${BANDS}; i++) {
  // Which way it will shove her: arrows of violet light running across the band.
  vec4 b = fsx_band[i];
  float over = smoothstep(b.x - 0.5, b.x + 2.0, vPositionW.z) * (1.0 - smoothstep(b.y - 2.0, b.y + 0.5, vPositionW.z)) * b.w;
  float arrow = fract((vPositionW.x * b.z + abs(vPositionW.z - (b.x + b.y) * 0.5) * 0.75) / 9.0 - fs_time.x * 1.15);
  float mark = smoothstep(0.45, 0.88, arrow) * (1.0 - smoothstep(0.92, 0.99, arrow));
  float rim = 1.0 - smoothstep(0.0, 0.55, min(abs(vPositionW.z - b.x - 1.0), abs(vPositionW.z - b.y + 1.0)));
  finalEmissive += vec3(${VIOLET.join(", ")}) * over * (0.1 + mark * 0.5 + rim * 0.4);
}
finalEmissive += vec3(${VIOLET.join(", ")}) * fsxBlow * fsxBlow * 0.4;
`;
  bind(ubo: Parameters<OceanExtension["bind"]>[0]) {
    ubo.updateFloatArray("fsx_lane", this.lanes);
    ubo.updateFloatArray("fsx_kind", this.laneKinds);
    ubo.updateFloatArray("fsx_band", this.bands);
    ubo.updateFloat4("fsx_rain", this.rain, this.clock, 0, 0);
    if (this.shore) ubo.setTexture("fsx_shore", this.shore);
  }
}

type Buoy = { mesh: InstancedMesh[]; x: number; z: number; seed: number };
type Gate = Narrows & { gate: WindState["gates"][number]; rock: InstancedMesh[]; buoys: [Buoy, Buoy]; born: number; seen: number; flash: number };

export type GaleFrame = {
  state: WindState;
  /** Seconds since the last frame; 0 while the picture stands. */
  dt: number;
  /** Stillness asked for: no motion but her course. */
  still: boolean;
  /** 0 - 1: spray, ribbons and loose water. */
  effects: number;
  /** 0 - 1: the camera's jolts. */
  shake: number;
};

export class GaleStage extends SeaStage {
  readonly ready: Promise<void>;
  /** Set by the scene that shows it: a strike, for its thunder. */
  onStrike: (() => void) | null = null;
  private readonly channel: ChannelSea;
  private readonly map = new Uint8Array(SHORE_MAP.cols * SHORE_MAP.rows);
  private mapped: [number, number] = [0, 0];
  private readonly rocks = new Map<string, Mesh>();
  private readonly coasts: InstancedMesh[][] = [[], []];
  private readonly buoyParts: Mesh[] = [];
  private gates: Gate[] = [];
  private readonly harbour: AbstractMesh[] = [];
  private ray: ReturnType<typeof skyRayBody> | null = null;
  private readonly rayAt = new Vector3(0, 60, 220);
  private readonly rayWas = new Vector3(0, 60, 220);
  private readonly rayTurn = new Vector3();
  private readonly ribbons: QuadBatch;
  private readonly soft: QuadBatch;
  private readonly loose: Loose;
  private readonly path = new Float32Array(48 * 3);
  private readonly tone = new Float32Array(48);
  private readonly helm: Helm = { x: 0, z: 0, yaw: 0, speed: 0, heel: 0, trim: 0, sail: 0.6, gust: 0 };
  private readonly wind = new Vector3(-5, 0, 9);
  private readonly eye = new Vector3(-9, 14, -25);
  private readonly aim = new Vector3(1, 2, 30);
  private seen = -1;
  private since = 0;
  private open = 0;
  private hits = -1;
  private blessings = 0;
  private passed = 0;
  private jolt = 0;
  private ended = 0;
  private slide = 0;
  private rough = 0.5;
  private wet = 0.3;
  private readonly foamLight: Color3;

  constructor(host: HTMLElement, opts: { tier: VoyageTier; cleared: readonly TrialId[] }) {
    const channel = new ChannelSea();
    super(host, { tier: opts.tier, weather: WEATHER, sea: channel, shade: { span: 124, ahead: 26 }, crew: true, cleared: opts.cleared });
    this.channel = channel;
    writeShore(this.map, [], 0, SHORE_MAP.length - 1);
    const shore = (channel.shore = RawTexture.CreateRTexture(this.map, SHORE_MAP.cols, SHORE_MAP.rows, this.scene, false, false, Texture.BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE));
    shore.wrapU = Texture.CLAMP_ADDRESSMODE;
    shore.wrapV = Texture.WRAP_ADDRESSMODE;
    this.owned.push(shore);
    const some = opts.tier === "low" ? 0.5 : opts.tier === "medium" ? 1 : 1.5;
    this.ribbons = new QuadBatch(this.scene, "gale-wind", Math.round(120 * some), "glow", 900);
    this.soft = new QuadBatch(this.scene, "gale-spray", Math.round(420 * some), "soft");
    this.loose = new Loose(Math.round(420 * some));
    this.lay(this.soft.mesh);
    this.lay(this.ribbons.mesh);
    this.owned.push(this.ribbons, this.soft);
    this.foamLight = lin("#dfe8ea");
    this.ready = this.build();
    this.ready.catch(() => undefined);
  }

  private solid(rock: RockMesh, name: string, material: PBRMaterial) {
    const mesh = new Mesh(name, this.scene), data = new VertexData();
    data.positions = rock.positions;
    data.normals = rock.normals;
    data.colors = rock.colors;
    data.uvs = rock.uvs;
    data.indices = rock.indices;
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    // The source draws nothing: only its instances stand in the channel.
    mesh.position.y = -1e4;
    this.owned.push(mesh);
    return mesh;
  }

  private async build() {
    const { scene, budget: B } = this, fine = B.islands > 0 ? 1 : 0;
    const [limestone, turf, masonry] = await Promise.all([this.library.get("limestone"), this.library.get("grass"), this.library.get("masonry"), this.loadShip()]);
    this.live();
    const rock = groundMaterial("gale-reach-rock", scene, limestone, turf, { tintA: "#8f8a80", tintB: "#5d7a45", tiles: [6.5, 5, 0.85], cover: [0.66, 0.92, 7.5, 0.85] });
    (rock.pluginManager?.getPlugin("FarshoreIslandGround") as GroundPlugin).bakedPigment = 0.86;
    const stone = groundMaterial("gale-reach-stone", scene, masonry, null, { tintA: "#8a8479", tiles: [2.6, 3, 0.9] });
    const flame = emissive("gale-reach-flame", scene, "#ffb65a", 5);
    this.owned.push(rock, stone, flame);

    // The six headlands the gates are built from, and a length of each open shore.
    for (let look = 0; look < LOOK_COUNT; look++) for (const h of Object.values(gateHeadlands(look))) {
      const key = this.keyOf(h);
      if (!this.rocks.has(key)) this.rocks.set(key, this.solid(headlandMesh(h, fine), `gale-headland-${key}`, rock));
    }
    ([-1, 1] as const).forEach((side, i) => {
      const source = this.solid(coastMesh(side, fine), `gale-coast-${i}`, rock);
      for (let k = 0; k < 3; k++) {
        const inst = source.createInstance(`gale-coast-${i}-${k}`);
        inst.position.set(side * SHORE_X, 0, 0);
        inst.isPickable = false;
        this.coasts[i].push(inst);
      }
      this.cast(this.coasts[i]);
    });

    // A lamp buoy: an oak float on an iron keel, a cage and a flame behind glass.
    const M = this.ship!.materials, oak = new Geo(), iron = new Geo(), lamp = new Geo();
    oak.lathe([[0.02, -0.7], [0.72, -0.5], [1.06, 0], [1.02, 0.34], [0.8, 0.52], [0.24, 0.62], [0.17, 0.8], [0.13, 1.95], [0.02, 2]], 14, 0, 0, 0, 0.7);
    for (const y of [-0.24, 0.26]) iron.lathe([[1.0, y - 0.05], [1.085, y - 0.05], [1.085, y + 0.05], [1.0, y + 0.05]], 14, 0, 0, 0, 1);
    iron.lathe([[0.04, 1.9], [0.36, 1.94], [0.36, 2.0], [0.04, 2.02]], 10);
    iron.lathe([[0.4, 2.72], [0.3, 2.86], [0.05, 3.1], [0.03, 3.3]], 10);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      iron.tube([[Math.cos(a) * 0.33, 1.98, Math.sin(a) * 0.33], [Math.cos(a) * 0.36, 2.36, Math.sin(a) * 0.36], [Math.cos(a) * 0.33, 2.74, Math.sin(a) * 0.33]], 0.026, 5, 1);
    }
    lamp.lathe([[0.02, 2.03], [0.23, 2.08], [0.27, 2.36], [0.18, 2.62], [0.02, 2.7]], 10);
    for (const [geo, name, material] of [[oak, "oak", M.timber], [iron, "iron", M.iron], [lamp, "lamp", flame]] as const) {
      const part = meshFrom(geo, `gale-buoy-${name}`, scene, material, null);
      part.position.y = -1e4;
      part.receiveShadows = true;
      this.owned.push(part);
      this.buoyParts.push(part);
    }

    // The harbour's two lights, on their moles past the last gate.
    const walls = new Geo(), roofs = new Geo(), lights = new Geo();
    tower(walls, roofs, lights, 2.7, 15);
    walls.lathe([[7.5, -6], [6.8, 0.6], [6.1, 1.9], [3.2, 2.1]], 16, 0, 0, 0, 0.4);
    for (const side of [-1, 1]) for (const [geo, name, material] of [[walls, "wall", stone], [roofs, "roof", M.dark], [lights, "light", flame]] as const) {
      const copy = new Geo();
      copy.merge(geo);
      const mesh = meshFrom(copy, `gale-harbour-${name}-${side}`, scene, material, null);
      mesh.position.set(side * 23, 0, 1e4);
      mesh.receiveShadows = true;
      this.harbour.push(mesh);
      this.owned.push(mesh);
    }
    this.cast(this.harbour);

    const ray = (this.ray = skyRayBody(scene));
    this.owned.push(ray.mesh, ray.painting, ray.skin);
    this.cast([ray.mesh]);

   
    // Compile it all as it will be played: gates near and far, a lane, a crosswind, rain, lightning.
    const shown = this.rehearsal();
    await this.warm([], shown);
    this.reset();
  }

  /** Two frames with everything in them, for the shaders. */
  private rehearsal() {
    const gate = (x: number, look: number, pickup: "wind" | "repair") => ({ x, center: 200, gap: 170, look, pickup, collected: false, hit: false, passed: false }) as WindState["gates"][number];
    const state = {
      y: 200, vy: 0, distance: 400, course: 4000, speed: 160, gates: [gate(420, 0, "wind"), gate(800, 3, "repair"), gate(1060, 5, "wind")],
      winds: [{ x: 600, len: 120, dir: 1, push: 200, warn: 0, id: 1 }], gust: 10, steer: 0, sail: true, boost: 200, hits: 0, blessings: 0, gatesPassed: 0,
      perfectPasses: 0, windCount: 1, mood: "blow", moodAt: 0, elapsed: 500, done: false, won: false, practice: false, ramp: true,
    } as unknown as WindState;
    const view = (dt: number) => () => {
      this.frame({ state, dt, still: false, effects: 1, shake: 0 });
      if (this.sinceStrike > 0.05) this.lightning(30, this.helm.z + 260);
    };
    return [view(0.016), view(0.03)];
  }

  private keyOf(h: Headland) {
    return `${h.shore}-${h.side}-${h.flip ? 1 : 0}`;
  }

  /** Put the channel back to its start, for a new round. */
  reset() {
    for (const g of this.gates) this.drop(g);
    this.gates = [];
    this.mapped = [0, 0];
    this.seen = -1;
    this.open = 0;
    this.hits = -1;
    this.blessings = this.passed = 0;
    this.jolt = this.ended = this.slide = 0;
    this.rayAt.set(20, 62, 230);
    this.rayWas.copyFrom(this.rayAt);
  }

  private drop(g: Gate) {
    for (const m of [...g.rock, ...g.buoys.flatMap(b => b.mesh)]) {
      this.uncast(m);
      m.dispose();
    }
  }

  private buoy(x: number, z: number): Buoy {
    const mesh = this.buoyParts.map(part => {
      const inst = part.createInstance(`${part.name}-${Math.round(z)}`);
      inst.isPickable = false;
      return inst;
    });
    this.cast(mesh.slice(0, 2));
    return { mesh, x, z, seed: z * 0.37 + x };
  }

  /** Raise the gates that have come into the rules' view, drop those left astern, and keep the shore map to match. */
  private lay_gates(s: WindState) {
    let changed: [number, number] | null = null;
    for (const gate of s.gates) {
      const n = narrowsOf(gate, s.distance);
      const known = this.gates.find(g => Math.abs(g.z - n.z) < 3);
      if (known) {
        known.gate = gate;
        known.seen = this.time;
        continue;
      }
      const rock = ([[n.far, n.left], [n.near, n.right]] as const).map(([h, x]) => {
        const inst = this.rocks.get(this.keyOf(h))!.createInstance(`gale-gate-${Math.round(n.z)}`);
        inst.position.set(x, 0, n.z);
        inst.isPickable = false;
        return inst;
      });
      this.cast(rock);
      this.gates.push({ ...n, gate, rock, buoys: [this.buoy(n.left + 1.5, n.z), this.buoy(n.right - 1.5, n.z)], born: this.time, seen: this.time, flash: 0 });
      changed = changed ? [Math.min(changed[0], n.z), Math.max(changed[1], n.z)] : [n.z, n.z];
    }
    const astern = this.helm.z - 95;
    for (const g of this.gates) if (g.z < astern) this.drop(g);
    this.gates = this.gates.filter(g => g.z >= astern);
    // The map covers from well astern to past the farthest gate; new water is written as she comes to it.
    const from = Math.floor(this.helm.z - 70), to = from + SHORE_MAP.length - 8;
    let write: [number, number] | null = null;
    if (to > this.mapped[1] || from < this.mapped[0]) {
      write = this.mapped[1] > from && this.mapped[1] < to && from >= this.mapped[0] ? [this.mapped[1], to] : [from, to];
      if (write[1] - write[0] < 10 && !changed) write = null;
    }
    if (changed) write = write ? [Math.min(write[0], changed[0] - 40), Math.max(write[1], changed[1] + 40)] : [changed[0] - 40, changed[1] + 40];
    if (write) {
      writeShore(this.map, this.gates, write[0], write[1]);
      this.mapped = [from, Math.max(this.mapped[1], to)];
      this.channel.shore!.update(this.map);
    }
  }

  frame(f: GaleFrame) {
    const { state: s } = f, dt = f.still ? 0 : Math.min(0.05, f.dt), { helm } = this;
    if (s.distance < this.seen - 1) this.reset();
    // The rules tick about 30 times a second; between ticks she carries on.
    if (s.distance !== this.seen) {
      this.seen = s.distance;
      this.since = 0;
    } else this.since += f.dt;
    const lead = s.done || f.still ? 0 : Math.min(0.05, this.since);
    let sailed = s.distance + s.speed * lead, y = s.y + s.vy * lead;
    if (s.done) {
      this.ended += f.dt;
      if (s.won) {
        const t = Math.min(this.ended, 4.5);
        sailed += s.speed * t * (1 - t / 11);
        y = mix(s.y, 200, ease(this.ended / 3.5));
      }
    }
    const first = helm.z === 0 && helm.speed === 0, z = sailed * ALONG, x = seaX(clamp(y, 0, 400));
    const snap = f.still || first || Math.abs(z - helm.z) > 30;
    const vx = across(s.done ? 0 : s.vy), vz = Math.max(4, s.speed * ALONG);
    helm.speed = snap ? vz : mix(helm.speed, vz, Math.min(1, dt * 3));
    helm.x = snap ? x : mix(helm.x, x, 1 - Math.exp(-dt / 0.055));
    helm.z = z;
    const yaw = clamp(Math.atan2(vx * 0.62, vz + 8), -0.4, 0.4);
    helm.yaw = snap ? yaw : mix(helm.yaw, yaw, 1 - Math.exp(-dt / 0.13));

    const cross = s.done ? undefined : crosswindAt(s), gold = s.done ? undefined : goldenGustAt(s), progress = clamp(s.distance / s.course, 0, 1);
    // Weather: the squall builds over the course and breaks at the harbour.
    const p = s.done && s.won ? 1 : progress;
    const k = f.still ? 1 : 1 - Math.exp(-dt / 1.6);
    this.rough = mix(this.rough, bell(p, [[0, 0.42], [0.35, 0.62], [0.8, 0.92], [0.94, 0.7], [1, 0.36]]) + (cross ? 0.06 : 0), k);
    this.wet = mix(this.wet, bell(p, [[0, 0.42], [0.25, 0.66], [0.6, 1], [0.92, 0.85], [1, 0.12]]), k);
    this.setStorm(clamp(this.rough, 0, 1));
    this.setLight(mix(1.08, 0.52, ease((this.wet - 0.25) / 0.75)), mix(1.02, 0.86, this.wet));
    this.setAir(mix(1.0, 0.42, ease((this.wet - 0.2) / 0.8)), mix(0.98, 0.8, this.wet), mix(0.0046, 0.0086, this.wet));
    const L = this.air.look;
    L.thin = 0.042;
    L.drift = f.still ? 0.35 : 0.8;
    L.sheets = this.wet * 1.7;
    L.rain = f.still ? 0 : this.wet;
    L.shine = 0.85;
    L.drop = 0.0024;
    // The next squall stands across the way, always as far off as the rules can see.
    const clear = s.done && s.won ? ease(this.ended / 3) : 0;
    L.bankAt = helm.z + 74 + clear * 260;
    L.bankFace = 62;
    L.bankDensity = mix(0.055, 0.02, clear);

    // The wind she feels, and what it does to her.
    const push = cross ? cross.dir * cross.push / 400 : 0;
    this.wind.x += ((-5 + s.gust * 0.12 + push * 30) - this.wind.x) * (f.still ? 1 : Math.min(1, dt * 3.4));
    this.wind.z += (mix(8, 13, this.wet) - this.wind.z) * (f.still ? 1 : Math.min(1, dt * 2));
    helm.sail = mix(helm.sail, s.sail ? 1 : 0.62, f.still ? 1 : Math.min(1, dt * 3));
    helm.gust = mix(helm.gust, clamp(Math.abs(push) + (gold ? 0.8 : 0) + (s.boost > 0 ? 0.4 : 0), 0, 1), f.still ? 1 : Math.min(1, dt * 4));
    // Starboard down is a negative roll: a wind to starboard lays her over that way, and she leans out of a turn.
    helm.heel = -push * 0.24 - clamp(s.gust / 40, -1, 1) * 0.035 + clamp(vx / 60, -1, 1) * 0.13 + 0.03 * helm.sail;
    helm.trim = s.boost > 0 ? -0.035 : 0.01;
    this.speed = helm.speed;

    if (this.hits < 0) this.hits = s.hits;
    if (s.hits > this.hits && !f.still) {
      this.jolt = 1;
      this.burst();
      this.hull.vRoll += (helm.x < 0 ? 1 : -1) * 0.5;
      this.hull.vHeave += 1.4;
      this.shatter(helm, f.effects);
    }
    this.hits = s.hits;
    if (s.gatesPassed > this.passed) {
      const g = this.gates.filter(q => q.z < helm.z + 4).sort((a, b) => b.z - a.z)[0];
      if (g) g.flash = 1;
    }
    this.passed = s.gatesPassed;
    this.blessings = s.blessings;

    this.lay_gates(s);
    const slammed = this.hull.slam;
    this.sail(dt, helm, f.still);
    if (this.hull.slam > slammed + 0.22 && f.effects > 0) this.burst();
    if (s.done && !s.won && this.ship) {
      // Holed: she settles by the head.
      const down = ease(this.ended / 3);
      this.ship.root.position.y -= down * 3.4;
      this.ship.root.rotation.x += down * 0.16;
      this.ship.root.rotation.z += down * 0.3;
      this.ship.root.computeWorldMatrix(true);
    }
    this.coast();
    this.marks(s, dt, f.still);
    this.fly(s, dt, f.still);
    if (!f.still && this.strikeDue(bell(p, [[0, 0], [0.12, 0], [0.25, 6], [0.7, 14], [0.95, 6], [1, 0]]))) {
      const n = Math.sin(this.time * 7.7);
      this.lightning(n * 130 + helm.x, helm.z + 170 + Math.abs(Math.cos(this.time * 3.1)) * 240);
      this.onStrike?.();
    }
    this.look(f, dt, first);
    this.blowAir(s, dt, f);
    this.draw(dt, this.wind);
  }

  private coast() {
    // Three lengths a side cover from well astern to past the squall ahead.
    const at = Math.round((this.helm.z + 42) / COAST_PERIOD);
    for (const side of this.coasts) side.forEach((m, k) => { m.position.z = (at + k - 1) * COAST_PERIOD; });
    const end = this.harbourAt;
    for (const m of this.harbour) m.position.z = end;
  }

  private harbourAt = 1e4;

  /** The gates' rock and buoys, the lamps in the fog, and the lanes and bands on the water. */
  private marks(s: WindState, dt: number, still: boolean) {
    const { channel: C, helm, time } = this;
    this.harbourAt = seaZ(SHIP_X, s.course) + 46;
    const lamps = this.air.lamps, eye = this.camera.position;
    let lit = 0;
    const lamp = (x: number, y: number, z: number, strength: number, colour: Color3) => {
      const l = lamps[lit] ?? (lamps[lit] = { x, y, z, strength, colour });
      l.x = x; l.y = y; l.z = z; l.colour = colour;
      // Passing right by the eye, a lamp's glow would fill the whole picture.
      l.strength = strength * ease((Math.hypot(x - eye.x, y - eye.y, z - eye.z) - 7) / 17);
      lit++;
    };
    if (this.ship) lamp(this.lampAt.x, this.lampAt.y, this.lampAt.z, 0.05, WARM);
    for (const g of [...this.gates].sort((a, b) => a.z - b.z)) {
      // It comes up out of the murk rather than appearing in it.
      const up = still ? 1 : ease((time - g.born) / 1.1);
      for (const r of g.rock) r.position.y = -16 * (1 - up);
      g.flash = Math.max(0, g.flash - dt * 0.9);
      const flicker = still ? 1 : 1 + 0.07 * Math.sin(time * 13 + g.z) + 0.05 * Math.sin(time * 7.1 + g.z * 2);
      const spent = g.gate.passed || g.z < helm.z;
      for (const b of g.buoys) {
        const h = this.water(b.x, b.z), e = 1.1;
        const tx = still ? 0 : (this.water(b.x, b.z + e) - this.water(b.x, b.z - e)) / (2 * e), tz = still ? 0 : (this.water(b.x + e, b.z) - this.water(b.x - e, b.z)) / (2 * e);
        for (const m of b.mesh) {
          m.position.set(b.x, (still ? 0 : h) - 0.05 - 5 * (1 - up), b.z);
          m.rotation.set(-tx * 0.9 + 0.05 * Math.sin(time * 1.7 + b.seed), b.seed, tz * 0.9 + 0.05 * Math.cos(time * 1.4 + b.seed));
          m.scaling.setAll(1.15);
        }
        if (lit < 7 && b.z > helm.z - 60) lamp(b.x, h + 2.7, b.z, (spent ? 0.1 : 0.34) * up * flicker + g.flash * 0.8, g.gate.pickup === "repair" && !g.gate.collected ? LEAF : AMBER);
      }
    }
    if (Math.abs(this.harbourAt - helm.z) < 260 && lit < 7) for (const side of [-1, 1]) lamp(side * 23, 18.3, this.harbourAt, 1.3, WARM);
    for (let i = lit; i < lamps.length; i++) lamps[i].strength = 0;

    C.lanes.fill(0);
    C.bands.fill(0);
    let n = 0;
    for (const g of s.gates) {
      if (g.passed || n >= LANES) continue;
      const z1 = seaZ(g.x, s.distance), inside = goldenGustAt(s) === g;
      C.lanes.set([seaX(g.center), z1 - GOLD_LANE * ALONG, z1, g.collected ? (inside ? 0.9 : 0.16) : 0.85], n * 4);
      C.laneKinds.set(g.pickup === "repair" ? GREEN : GOLD, n * 4);
      n++;
    }
    s.winds.slice(0, BANDS).forEach((w, i) => {
      const z0 = seaZ(w.x, s.distance), warn = w.warn > 0;
      C.bands.set([z0, z0 + w.len * ALONG, w.dir, warn ? 0.75 + 0.25 * Math.sin(time * 13) : 1], i * 4);
    });
    C.rain = still ? 0 : this.wet;
    C.clock = time % 512;
  }

  private get lampAt() {
    return this.ship!.world(0, 3.5, 9.7, this.stem);
  }
  private readonly stem = new Vector3();

  /** Saevra: she holds station in the murk ahead, draws breath over the water, and stoops along it as she blows. */
  private fly(s: WindState, dt: number, still: boolean) {
    const ray = this.ray;
    if (!ray) return;
    const { helm, time, rayAt: at } = this, wind = s.winds[s.winds.length - 1];
    const goal = this.rayGoal;
    let quick = 0.9;
    goal.set(Math.sin(time * 0.23) * 34 + 4, 33 + Math.sin(time * 0.4) * 4, helm.z + 128);
    if (wind && s.mood !== "watch" && !s.done) {
      const z = seaZ(wind.x + wind.len / 2, s.distance);
      if (wind.warn > 0) { goal.set(-wind.dir * 58, 33, z + 26); quick = 2.6; }
      else if (s.elapsed - s.moodAt < 2200) { goal.set(wind.dir * 96, 25, z + 4); quick = 2.1; }
    }
    if (still || at.z < helm.z - 40) at.copyFrom(goal);
    else {
      // She keeps her station against the ship's way, and only the difference is flown.
      at.z += helm.speed * dt;
      Vector3.LerpToRef(at, goal, 1 - Math.exp(-dt * quick), at);
    }
    if (dt > 0) {
      const vx = (at.x - this.rayWas.x) / dt, vz = (at.z - this.rayWas.z) / dt - helm.speed, r = this.rayTurn, k = 1 - Math.exp(-dt * 3.2);
      const heading = Math.hypot(vx, vz) > 9 ? Math.atan2(vx, vz) : Math.PI;
      r.y += Math.atan2(Math.sin(heading - r.y), Math.cos(heading - r.y)) * k;
      r.z += (clamp(-vx * 0.009, -0.7, 0.7) - r.z) * k;
      r.x += (clamp((this.rayWas.y - at.y) / dt * 0.02, -0.3, 0.4) - r.x) * k;
      this.rayWas.copyFrom(at);
    }
    const beat = ray.flap(time * (s.mood === "watch" ? 1 : 1.7));
    ray.mesh.position.copyFrom(at);
    ray.mesh.position.y += beat * 1.2;
    ray.mesh.rotation.copyFrom(this.rayTurn);
    ray.mesh.scaling.setAll(0.92);
  }
  private readonly rayGoal = new Vector3();

  /** The camera, off her port quarter and high enough to see the lane past the sail. */
  private look(f: GaleFrame, dt: number, first: boolean) {
    const { helm, camera, eye, aim, time } = this, still = f.still;
    this.open = still ? 1 : Math.min(1, this.open + dt / 3.4);
    const o = ease(this.open), aspect = this.engineAspect();
    camera.fov = aspect < 1 ? 1.12 : aspect < 1.4 ? 0.94 : 0.8;
    // From low on her quarter as the round opens, up and back to where the channel can be read.
    const back = mix(-15, -28.5, o), high = mix(5.2, 16.6, o), aside = mix(-15, -7.4, o) * (aspect < 1 ? 0.72 : 1);
    let x = helm.x * 0.9 + aside, y = high + this.hull.heave * 0.45 * (still ? 0 : 1);
    const z = helm.z + back;
    // Over the land, not through it.
    const [left, right] = waterlineAt(z, this.gates, this.line), inland = Math.max(left - x, x - right);
    if (inland > -5) y = Math.max(y, mix(high, 15.5 + 9 * ease((inland - 2) / 22), ease((inland + 5) / 5)));
    x = clamp(x, -58, 58);
    const k = still || first ? 1 : 1 - Math.exp(-dt / 0.16), slowly = still || first ? 1 : 1 - Math.exp(-dt / 0.4);
    eye.x += (x - eye.x) * k;
    eye.y += (y - eye.y) * slowly;
    eye.z = z;
    aim.x += (helm.x * 0.93 + mix(-1, 0.4, o) + helm.yaw * 14 - aim.x) * k;
    aim.y = mix(4.2, 1.4, o);
    aim.z = helm.z + mix(2, 34, o);
    camera.position.copyFrom(eye);
    this.jolt = Math.max(0, this.jolt - dt * 1.7);
    const j = (this.jolt * this.jolt * 0.9 + this.hull.slam * 0.13 + helm.gust * 0.03) * f.shake * (still ? 0 : 1);
    if (j > 0.001) camera.position.addInPlaceFromFloats(Math.sin(time * 41) * j * 0.5, Math.sin(time * 53 + 1) * j * 0.6, Math.sin(time * 37 + 2) * j * 0.3);
    camera.setTarget(aim);
    if (!still) camera.rotation.z += -helm.yaw * 0.07 + this.hull.roll * 0.1;
  }
  private readonly line: [number, number] = [0, 0];

  private engineAspect() {
    return Math.max(0.3, this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight()));
  }

  /** Planks and water where she has struck. */
  private shatter(helm: Helm, effects: number) {
    const side = helm.x < 0 ? -1 : 1;
    for (let i = 0; i < 90 * effects; i++) {
      const r = Math.random, a = r() * Math.PI;
      this.loose.throw(helm.x + side * 2.6, 0.8 + r() * 2, helm.z + (r() - 0.4) * 14, side * Math.cos(a) * 5 - side * 3, 4 + r() * 11, helm.speed * 0.7 + (r() - 0.5) * 9, 1.1 + r() * 0.7, 0.05 + r() * 0.12, 0, 0.95, 13);
    }
    for (let i = 0; i < 12 * effects; i++) this.loose.throw(helm.x + side * 3, 1 + Math.random() * 2, helm.z + (Math.random() - 0.4) * 12, -side * 2, 3 + Math.random() * 3, helm.speed * 0.8, 1.5, 1, 2.6, 0.4, 0);
  }

  /** The wind made visible, the spindrift, and the seas breaking on the points. */
  private blowAir(s: WindState, dt: number, f: GaleFrame) {
    const { ribbons, soft, loose, helm, time, wind, path, tone } = this, eye = this.camera.position, fx = f.effects, density = this.air.look.density * 1.4;
    ribbons.begin(this.camera);
    soft.begin(this.camera);
    if (fx > 0) {
      const N = 22;
      const dim = (x: number, y: number, z: number) => Math.exp(-Math.hypot(x - eye.x, y - eye.y, z - eye.z) * density) * ease((Math.hypot(x - eye.x, z - eye.z) - 5) / 9);
      let lanes = 0;
      for (const g of s.gates) {
        if (g.passed || lanes++ >= LANES) continue;
        const z1 = seaZ(g.x, s.distance), z0 = z1 - GOLD_LANE * ALONG, cx = seaX(g.center), c = g.pickup === "repair" ? GREEN : GOLD, power = g.collected ? 0.2 : 0.85;
        for (let strand = 0; strand < 4; strand++) {
          const turn = strand * 1.57 + g.x * 0;
          for (let i = 0; i < N; i++) {
            const u = i / (N - 1), a = u * 7.5 - time * 4.2 + turn, r = mix(3.6, 1.7, u);
            const px = cx + Math.cos(a) * r, pz = mix(z0, z1 + 5, u), py = 2.9 + Math.sin(a) * mix(1.5, 1, u);
            path.set([px, py, pz], i * 3);
            const pulse = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(u * 9 - time * 9 + strand * 2.1), 2);
            tone[i] = Math.sin(Math.PI * Math.min(1, u * 1.04)) * pulse * power * dim(px, py, pz) * 0.8 * ease((pz - helm.z - 9) / 12);
          }
          ribbons.ribbon(path, tone, N, 0.11, c[0], c[1], c[2]);
        }
      }
      for (const w of s.winds) {
        const z0 = seaZ(w.x, s.distance), deep = w.len * ALONG, warn = w.warn > 0;
        if (z0 < helm.z - 60) continue;
        for (let strand = 0; strand < 9; strand++) {
          const h1 = frac(strand * 0.618 + w.id * 0.37), h2 = frac(strand * 0.38 + w.id * 0.71), run = frac(time * (warn ? 0.32 : 1.15) * (0.8 + h1 * 0.4) + h2);
          const head = mix(-52, 60, run), long = warn ? 14 : 30;
          for (let i = 0; i < N; i++) {
            const u = i / (N - 1), px = (head - (1 - u) * long) * w.dir, pz = z0 + (0.08 + 0.84 * h1) * deep + Math.sin(u * 5 + time * 3 + strand) * 0.8, py = 1.2 + h2 * 6.5 + Math.sin(u * 4 - time * 5 + strand * 2) * 0.55;
            path.set([px, py, pz], i * 3);
            tone[i] = Math.sin(Math.PI * u) * (warn ? 0.35 : 0.8) * ease((44 - Math.abs(px)) / 10) * dim(px, py, pz);
          }
          ribbons.ribbon(path, tone, N, warn ? 0.06 : 0.13, ...VIOLET);
        }
      }
    }
    if (dt > 0 && fx > 0) {
      // Spindrift off the crests round her, racing down the wind.
      const some = dt * fx * mix(16, 64, this.storm);
      for (let i = 0; i < some + Math.random() - 0.5; i++) {
        const x = helm.x + (Math.random() - 0.5) * 60, z = helm.z + Math.random() * 78 - 6, h = this.water(x, z);
        if (h > this.sea.height * 0.32) loose.throw(x, h + 0.15, z, wind.x * 0.8, 1 + Math.random() * 1.6, wind.z * 0.8, 0.5 + Math.random() * 0.6, 0.05 + Math.random() * 0.05, 0, 0.5, 2.5);
      }
      // A sea breaking on a point: sheets of water and a cloud of it, falling back.
      for (const g of this.gates) {
        if (g.z < helm.z - 30 || g.z > helm.z + 120) continue;
        for (const side of [-1, 1] as const) {
          if (Math.random() > dt * mix(0.5, 1.7, this.storm)) continue;
          const at = g.z + (Math.random() - 0.5) * 22, [l, r] = waterlineAt(at, this.gates, this.line), x = side < 0 ? l : r, n = Math.round(26 * fx);
          for (let i = 0; i < n; i++) loose.throw(x + side * -0.4, 0.3, at + (Math.random() - 0.5) * 5, -side * Math.random() * 3.4, 4 + Math.random() * 8.5 * mix(0.7, 1.15, this.storm), (Math.random() - 0.5) * 4, 1 + Math.random() * 0.8, 0.05 + Math.random() * 0.1, 0, 0.8, 10);
          for (let i = 0; i < 5 * fx; i++) loose.throw(x, 1 + Math.random() * 2.5, at + (Math.random() - 0.5) * 6, -side, 2 + Math.random() * 3.4, 0, 1.4 + Math.random() * 0.8, 0.8, 1.7, 0.36, 0);
        }
      }
      loose.step(dt, wind);
    }
    loose.draw(soft, this.foamLight, eye, density);
    soft.end();
    ribbons.end();
  }
}

const AMBER = lin("#ffb04a"), WARM = lin("#ffc37a"), LEAF = lin("#58d98a").scale(0.4);
