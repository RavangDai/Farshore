// The Driftwreck Crossing, from just behind Kael on the near beach.
//
// The rules (lib/encounters/odyssey-games.ts, `RaftState`) play on a board nine
// rows deep: this beach, seven currents of drifting timber, the far shore. Here
// every timber is a raft of lashed logs that floats by its own weight on the
// crossings' sea (buoyancy.ts), drawn exactly where `onTimber` says there is
// wood. He weighs on the one he stands on: it dips and heels as he lands.
//
//   currents   foam racing past the rafts the way each row runs
//   salvage    driftwood bundled amidships, lit gold until it is taken
//   lightning  a ring of light on the marked timber, then a bolt out of the cloud
//   far shore  sand under cliffs and the old light, near enough to swim for

import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { onTimber, type RaftState } from "../../lib/encounters/odyssey-games.ts";
import { VOYAGE_WEATHER, type VoyageWeather } from "../../lib/story/voyage.ts";
import type { VoyageTier } from "../../lib/story/voyage-quality.ts";
import { Geo, type V3 } from "../ships/geo.ts";
import type { ShipMaterials } from "../ships/ship-materials.ts";
import type { KaelAfoot } from "../voyage/crew.ts";
import type { OceanExtension } from "../voyage/ocean/ocean.ts";
import { QuadBatch } from "../voyage/particles.ts";
import { plank, ropeGeo, woodGeo, wreck } from "../voyage/flotsam.ts";
import { emissive, meshFrom } from "../voyage/islands/kit.ts";
import { tower } from "../voyage/islands/shapes.ts";
import { groundMaterial } from "../voyage/islands/terrain.ts";
import { FloatingHull, type HullSpec } from "./buoyancy.ts";
import { noise3 } from "./channel.ts";
import { Loose, clamp, ease, frac, mix } from "./loose.ts";
import { SeaStage, lin } from "./sea-stage.ts";

/** Metres to a unit of the board across the water, and between rows. */
export const UNIT = 2.3, ROW = 3.9;
const ROWS = 8, PERIOD = 5.5, HALF = 1.22, REACH = 25, SLOTS = 5;
export const raftX = (x: number) => (x - 3.5) * UNIT;
export const raftZ = (row: number) => row * ROW;
const CHANNEL = raftZ(ROWS), NEAR = 1.35, FAR = CHANNEL - 1.45;
/** The raft built, and how high its deck of boards stands over its middle. */
const BUILT = 3.9 * UNIT, DECK = 0.4, HOP = 0.25;

const WEATHER: VoyageWeather = {
  ...VOYAGE_WEATHER.calypso, clouds: 0.86, sky: ["#1b2830", "#7d938f"], haze: "#5f7270", sea: "#17363a", shallow: "#3a8574",
  sun: { elevation: 27, azimuth: -34, colour: "#e2f3e4", intensity: 3 }, ambient: { sky: "#8fb0ac", ground: "#2e3b39", intensity: 0.95 },
  storm: 0.22, wind: 0.7, rain: 0.5, lightning: null, exposure: 1.3, grade: { tint: "#e6f3ec", saturation: 1, contrast: 1.12 },
};

/** What the crossing adds to the sea: two beaches' surf, the currents, foam round every raft, rain. */
class CrossingSea implements OceanExtension {
  /** Per row: where a raft starts (world x), its length, the way it runs (-1, 1), how far the current has run (m). */
  readonly rows = new Float32Array(7 * 4);
  rain = 0;
  clock = 0;
  readonly uniforms = [{ name: "fsx_row", size: 4, type: "vec4", arraySize: 7 }, { name: "fsx_rain", size: 4, type: "vec4" }];
  readonly samplers: string[] = [];
  readonly defs = `
float fsxDrops = 0.0;
`;
  readonly ruffle = `
  if (fsx_rain.x > 0.0) {
    float close = 1.0 - smoothstep(9.0, 30.0, fsDist);
    for (int k = 0; k < 2; k++) {
      float size = k == 0 ? 0.36 : 0.52;
      vec2 at = fsWorld / size + float(k) * vec2(0.37, 0.71), id = floor(at), cell = at - id - 0.5;
      float beat = fsx_rain.y * 1.7 + fsHash(id + float(k) * 5.0) * 9.0, lap = floor(beat), age = beat - lap;
      vec2 off = (vec2(fsHash(id + lap * 1.7), fsHash(id * 1.3 + lap * 2.3)) - 0.5) * 0.5;
      float falls = step(fsHash(id * 0.7 + lap * 3.1), fsx_rain.x) * close;
      vec2 d = cell - off;
      float r = length(d), q = (r - age * 0.4) / 0.055;
      fsSlope += d / max(r, 0.02) * exp(-q * q) * (1.0 - age) * 0.4 * falls;
      fsxDrops += falls * exp(-r * r / 0.0045) * (1.0 - smoothstep(0.0, 0.3, age));
    }
  }
`;
  readonly surface = `
  {
    float wander = (sin(fsWorld.x * 0.31) * 0.42 + sin(fsWorld.x * 0.13 + 1.7) * 0.55 * min(1.0, abs(fsWorld.x) / 8.0)) * 0.6;
    float near = fsWorld.y - ${NEAR.toFixed(2)} - wander, far = ${FAR.toFixed(2)} - fsWorld.y - wander;
    float bottom = min(near, far) + fsA.x * 0.5;
    fsShallow = max(fsShallow, (1.0 - smoothstep(-0.5, 5.0, bottom)) * 0.75);
    float edge = bottom - fsD.y * 0.6;
    float wash = 1.0 - smoothstep(0.15, 1.5, abs(edge - 0.1));
    float swell = smoothstep(0.25, 0.85, 0.5 + 0.46 * sin(edge * 2.3 - fs_time.x * 1.5 + fsA.y * 1.4));
    fsFoam += (wash * 0.7 + (1.0 - smoothstep(0.4, 1.9, abs(edge - 1.0))) * swell * 0.34) * smoothstep(0.24, 0.72, fsBreak + 0.05);
    float lane = floor(fsWorld.y / ${ROW.toFixed(2)} + 0.5);
    if (lane >= 1.0 && lane <= 7.0) {
      vec4 r = fsx_row[int(lane) - 1];
      float off = abs(fsWorld.y - lane * ${ROW.toFixed(2)}), along = mod(fsWorld.x - r.x, ${(PERIOD * UNIT).toFixed(2)});
      float beyond = along < r.y ? 0.0 : min(along - r.y, ${(PERIOD * UNIT).toFixed(2)} - along);
      float d = length(vec2(beyond, max(off - ${HALF.toFixed(2)}, 0.0)));
      float edges = 1.0 - smoothstep(${(REACH - 5).toFixed(1)}, ${REACH.toFixed(1)}, abs(fsWorld.x));
      // Water worried white against the logs, and drawn out astern of them.
      fsFoam += (1.0 - smoothstep(0.0, 0.4, d)) * smoothstep(0.32, 0.78, fsFine.r + 0.12) * 0.6 * edges;
      float astern = r.z > 0.0 ? ${(PERIOD * UNIT).toFixed(2)} - along : along - r.y;
      float wake = along < r.y ? 0.0 : exp(-astern / 2.4) * (1.0 - smoothstep(${(HALF * 0.5).toFixed(2)}, ${(HALF * 1.25).toFixed(2)}, off));
      fsFoam += wake * smoothstep(0.42, 0.8, fsFine.r + 0.08) * 0.5 * edges;
      // The current itself: long streaks of foam running with the row.
      float run = texture2D(fs_spume, vec2((fsWorld.x - r.w) / 13.0, fsWorld.y / 1.9 + lane * 0.37)).r;
      fsFoam += smoothstep(0.6, 0.86, run) * (1.0 - smoothstep(0.9, 1.9, off)) * 0.2 * edges;
    }
    fsFoam += fsxDrops * 0.5;
    fsGloss += fsx_rain.x * 0.3;
  }
`;
  readonly light = "";
  bind(ubo: Parameters<OceanExtension["bind"]>[0]) {
    ubo.updateFloatArray("fsx_row", this.rows);
    ubo.updateFloat4("fsx_rain", this.rain, this.clock, 0, 0);
  }
}

/** A raft on the water: its index along the row, the body that floats, and what is drawn of it. */
type Raft = { n: number; hull: FloatingHull; parts: InstancedMesh[]; bundle: InstancedMesh[]; x: number; y: number };

export type RaftFrame = { state: RaftState; dt: number; still: boolean; effects: number; shake: number };

const raftHull = (width: number): HullSpec => ({
  length: HALF * 2, beam: width, draft: 0.26, freeboard: 0.3, heave: 4.4, pitch: 4.2, roll: 2.9, damping: { heave: 0.62, pitch: 0.7, roll: 0.62 }, stations: 3,
});

/** How far the waterline wanders from the straight, metres toward the sea; the surf's shader has the same sum. */
const wander = (x: number) => Math.sin(x * 0.31) * 0.42 + Math.sin(x * 0.13 + 1.7) * 0.55 * Math.min(1, Math.abs(x) / 8);

/** The sand's height: this beach sloping in, the far one rising to cliffs. */
function sand(x: number, z: number) {
  const ripple = noise3(x * 0.35, 0, z * 0.35, 5) * 0.16 + noise3(x * 0.09, 0, z * 0.09, 9) * 0.5;
  if (z < CHANNEL / 2) {
    const inland = NEAR + wander(x) * 0.6 - z;
    return inland < 0 ? inland * 0.75 : 0.62 * ease(inland / 1.5) + Math.max(0, inland - 2) * 0.07 + ripple * ease(inland / 4) + 1.2 * ease((Math.abs(x) - 9) / 14) * ease(inland / 4);
  }
  const inland = z - FAR + wander(x) * 0.6, flat = 0.68 * ease(inland / 1.6) + Math.max(0, inland - 2) * 0.1;
  if (inland < 0) return inland * 0.75;
  // Cliffs behind the sand, notched where the old light stands.
  const start = 9 + 5 * noise3(x * 0.06, 0, 0, 3) - 5 * ease((Math.abs(x) - 14) / 16), rock = ease((inland - start) / 5.5) * 0.62 + ease((inland - start - 7) / 9) * 0.38;
  const top = 4.5 + 6.5 * noise3(x * 0.045, 0, z * 0.03, 17) + 5 * ease((Math.abs(x) - 22) / 30) ;
  const crag = (noise3(x * 0.32, inland * 0.12, z * 0.32, 21) - 0.5) * 2.8 * rock + (noise3(x * 0.9, 0, z * 0.9, 27) - 0.5) * 1.1 * rock;
  return flat + ripple * ease(inland / 4) * (1 - rock) + rock * top + crag;
}

export class RaftStage extends SeaStage {
  readonly ready: Promise<void>;
  /** Set by the scene that shows it: a strike, for its thunder. */
  onStrike: (() => void) | null = null;
  /** 0 - 1: how far the mist that hides the walk to the next crossing has closed in. */
  veil = 0;
  private readonly crossing: CrossingSea;
  private readonly parts: Mesh[][] = [];
  private readonly bundles: Mesh[] = [];
  private rafts: Raft[][] = [];
  private man: KaelAfoot | null = null;
  private readonly wrecks: { mesh: Mesh; x: number; z: number }[] = [];
  private mark: Mesh | null = null;
  private landing: Mesh | null = null;
  private refused: Mesh | null = null;
  private readonly glow: QuadBatch;
  private readonly soft: QuadBatch;
  private readonly loose: Loose;
  private readonly wind = new Vector3(4, 0, 5);
  private readonly eye = new Vector3(0, 8, -11);
  private readonly aim = new Vector3(0, 1, 10);
  private readonly foam: Color3;
  // Where the rules last had him, and what he is doing about it.
  private last = { x: 3.5, row: 0, hits: 0, progress: 0, clock: 0, elapsed: -1, wood: 0 };
  private act: { kind: "stand" | "hop" | "fall" | "cross"; t: number; fromX: number; fromRow: number; toX: number; toRow: number } = { kind: "stand", t: 9, fromX: 3.5, fromRow: 0, toX: 3.5, toRow: 0 };
  private readonly hero = new Vector3(0, 0.6, 0);
  private readonly heroWas = new Vector3();
  private yaw = 0;
  private since = 0;
  private jolt = 0;
  private struck = 0;
  private ended = 0;
  private wet = 0.5;
  private rough = 0.2;
  private side = 1;
  private first = true;

  constructor(host: HTMLElement, opts: { tier: VoyageTier }) {
    const crossing = new CrossingSea();
    super(host, { tier: opts.tier, weather: WEATHER, sea: crossing, shade: { span: 74, ahead: 24 }, crew: false });
    this.crossing = crossing;
    const some = opts.tier === "low" ? 0.5 : opts.tier === "medium" ? 1 : 1.5;
    this.glow = new QuadBatch(this.scene, "raft-glow", 160, "glow");
    this.soft = new QuadBatch(this.scene, "raft-spray", Math.round(360 * some), "soft");
    this.loose = new Loose(Math.round(360 * some));
    this.lay(this.soft.mesh);
    this.lay(this.glow.mesh);
    this.owned.push(this.glow, this.soft);
    this.foam = lin("#dcebe4");
    this.ready = this.build();
    this.ready.catch(() => undefined);
  }

  private source(mesh: Mesh) {
    // Never drawn itself: only its instances are out on the water.
    mesh.position.y = -1e4;
    mesh.receiveShadows = true;
    this.owned.push(mesh);
    return mesh;
  }

  /** Logs lashed side by side along x, boards nailed over them: `seed` varies the cut. */
  private buildRaft(seed: number, M: ShipMaterials) {
    const wood = woodGeo(), boards = woodGeo(), rope = ropeGeo(), logs = 8, gap = (HALF * 2) / logs, end = BUILT / 2;
    const r = (k: number) => frac(Math.sin(seed * 91.7 + k * 12.9898) * 43758.5453);
    for (let i = 0; i < logs; i++) {
      const z = (i + 0.5) * gap - HALF, thick = 0.155 + r(i) * 0.03, a = -end + r(i + 20) * 0.34, b = end - r(i + 40) * 0.34, bend = (r(i + 60) - 0.5) * 0.08;
      wood.tube([[a, 0, z], [a * 0.4, 0.015, z + bend], [b * 0.4, 0.02, z + bend], [b, 0, z]], [thick * 0.88, thick, thick, thick * 0.9], 9, 1.2, true);
    }
    for (const x of [-end * 0.78, -end * 0.02, end * 0.76]) {
      wood.tube([[x, 0.23, -HALF - 0.16], [x + 0.03, 0.24, 0], [x, 0.23, HALF + 0.16]], 0.085, 7, 1.2, true);
      for (let i = 0; i < logs; i++) {
        const z = (i + 0.5) * gap - HALF;
        rope.tube(Array.from({ length: 9 }, (_, k) => {
          const t = (k / 8) * Math.PI * 2;
          return [x + 0.11 * Math.cos(t * 0.5), 0.07 + Math.cos(t) * 0.26, z + Math.sin(t) * 0.185] as V3;
        }), 0.024, 5, 1);
      }
    }
    // Boards from the wreck, laid across the logs with gaps where some have gone.
    for (let k = 0, x = -end * 0.7; x < end * 0.7; k++) {
      const w = 0.27 + r(k + 80) * 0.12;
      if (r(k + 120) > 0.2) plank(boards, x + w / 2, 0.335, (r(k + 100) - 0.5) * 0.14, w, 0.05, HALF * 2 - 0.12 - r(k + 140) * 0.4, (r(k + 160) - 0.5) * 0.07, seed * 31 + k);
      x += w + 0.035 + r(k + 180) * 0.05;
    }
    rope.tube([[end * 0.76, 0.18, -HALF], [end * 0.8, 0.02, -HALF - 0.3], [end * 0.7, -0.05, -HALF - 0.8]], 0.022, 5, 1);
    return [
      this.source(meshFrom(wood, `raft-logs-${seed}`, this.scene, M.timber, null)),
      this.source(meshFrom(boards, `raft-boards-${seed}`, this.scene, M.deck, null)),
      this.source(meshFrom(rope, `raft-rope-${seed}`, this.scene, M.rope, null)),
    ];
  }

  private ground(name: string, x0: number, x1: number, z0: number, z1: number, cell: number, material: PBRMaterial) {
    const cols = Math.round((x1 - x0) / cell), rows = Math.round((z1 - z0) / cell), P: number[] = [], C: number[] = [], U: number[] = [], I: number[] = [], N: number[] = [];
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const x = x0 + (j / cols) * (x1 - x0), z = z0 + (i / rows) * (z1 - z0), y = sand(x, z), wet = 1 - ease((y - 0.25) / 0.6), k = 1 - 0.45 * wet;
      P.push(x, y, z);
      C.push(k, k, k, 1);
      U.push(x / 6, z / 6);
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
      I.push(a, b, c, b, d, c);
    }
    VertexData.ComputeNormals(P, I, N);
    const data = new VertexData(), mesh = new Mesh(name, this.scene);
    // Whichever way the winding falls, the ground faces the sky.
    if (N[1] < 0) {
      for (let t = 0; t < I.length; t += 3) [I[t + 1], I[t + 2]] = [I[t + 2], I[t + 1]];
      for (let v = 0; v < N.length; v++) N[v] = -N[v];
    }
    data.positions = P;
    data.normals = N;
    data.colors = C;
    data.uvs = U;
    data.indices = I;
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    this.owned.push(mesh);
    return mesh;
  }

  private async build() {
    const { scene } = this;
    const [beach, cliff, masonry, { kael, materials: M }] = await Promise.all([this.library.get("sand"), this.library.get("cliff"), this.library.get("masonry"), this.loadAfoot()]);
    this.live();
    this.man = kael;
    const shingle = groundMaterial("raft-beach", scene, beach, null, { tintA: "#c4a87c", tiles: [3.4, 3, 0.9] });
    const crag = groundMaterial("raft-far-shore", scene, cliff, beach, { tintA: "#7f8480", tintB: "#b7a27c", tiles: [6, 3.4, 0.9], cover: [0.87, 0.97, -5, 1] });
    const stone = groundMaterial("raft-stone", scene, masonry, null, { tintA: "#8d948c", tiles: [2.6, 3, 0.9] });
    const flame = emissive("raft-flame", scene, "#bfffe2", 5);
    this.owned.push(shingle, crag, stone, flame);
    this.ground("raft-near-beach", -42, 42, -22, NEAR + 2.4, 0.6, shingle);
    this.cast([this.ground("raft-far-beach", -90, 90, FAR - 2.4, FAR + 46, 1, crag)]);

    // The old light over the far beach, its lamp still burning.
    const walls = new Geo(), roofs = new Geo(), lights = new Geo();
    tower(walls, roofs, lights, 2.5, 13);
    for (const [geo, name, material] of [[walls, "wall", stone], [roofs, "roof", M.dark], [lights, "lamp", flame]] as const) {
      const mesh = meshFrom(geo, `raft-light-${name}`, scene, material, null);
      mesh.position.set(LIGHT.x, sand(LIGHT.x, LIGHT.z), LIGHT.z);
      mesh.scaling.setAll(LIGHT.k);
      mesh.receiveShadows = true;
      this.owned.push(mesh);
      this.cast([mesh]);
    }

    // Salt-bleached wreck timber, paler than the ship's own, so a raft reads against the sea from any row.
    const bleached = M.timber.clone("raft-timber"), boards = M.deck.clone("raft-deck");
    M.timber.albedoColor.scaleToRef(1.55, bleached.albedoColor);
    M.deck.albedoColor.scaleToRef(1.7, boards.albedoColor);
    this.owned.push(bleached, boards);
    for (const seed of [1, 2, 3]) this.parts.push(this.buildRaft(seed, { ...M, timber: bleached, deck: boards }));
    const wood = woodGeo(), tie = ropeGeo();
    for (const [x, y, yaw, long] of [[0, 0.1, 0.3, 1.5], [0.1, 0.12, -0.25, 1.35], [-0.12, 0.27, 0.05, 1.45], [0.06, 0.36, 0.5, 1.1]] as const) {
      const c = Math.cos(yaw) * long / 2, s = Math.sin(yaw) * long / 2;
      wood.tube([[x - s, y, -c], [x + 0.03, y + 0.02, 0], [x + s, y, c]], [0.085, 0.1, 0.07], 7, 1, true);
    }
    for (const z of [-0.22, 0.24]) tie.tube(Array.from({ length: 13 }, (_, k) => [Math.sin((k / 12) * 6.283) * 0.3, 0.2 + Math.cos((k / 12) * 6.283) * 0.27, z] as V3), 0.028, 5, 1);
    const gilt = emissive("raft-tie", scene, "#ffbf52", 1.5);
    this.owned.push(gilt);
    this.bundles.push(this.source(meshFrom(wood, "raft-salvage", scene, M.dark, null)), this.source(meshFrom(tie, "raft-salvage-tie", scene, gilt, null)));

    // The wrecks the timbers came from: two aground in the channel's mouths, one on each beach.
    for (const [x, z, yaw, roll, len, lift] of [[-31, 13, 0.5, 0.5, 19, -0.4], [33, 21, 2.6, -0.42, 22, -0.6], [-19, FAR + 5.5, 1.9, 0.6, 15, 0.6], [15.5, -7.5, 1.1, -0.55, 13, 1.1]] as const) {
      const timber = woodGeo(), planking = new Geo();
      wreck(timber, planking, 0, 0, yaw, roll, len);
      for (const [geo, name, material] of [[timber, "ribs", M.dark], [planking, "strakes", M.hull]] as const) {
        const mesh = meshFrom(geo, `raft-wreck-${name}-${len}`, scene, material, null);
        mesh.position.set(x, lift, z);
        mesh.receiveShadows = true;
        this.owned.push(mesh);
        this.cast([mesh]);
        if (z > 2 && z < FAR) this.wrecks.push({ mesh, x, z });
      }
    }

    const hoop = (name: string, inner: number, outer: number, hex: string, power: number) => {
      const geo = new Geo();
      geo.lathe([[inner, 0], [inner, 0.03], [outer, 0.03], [outer, 0]], 40);
      const material = emissive(name, scene, hex, power, "#000000"), mesh = meshFrom(geo, name, scene, material, null);
      this.owned.push(mesh, material);
      this.lay(mesh);
      mesh.setEnabled(false);
      return mesh;
    };
    // The strike's ring is the very circle the rules strike in.
    this.mark = hoop("raft-mark", 0.6 * UNIT - 0.2, 0.6 * UNIT, "#ff6a4c", 3.4);
    this.landing = hoop("raft-landing", 0.52, 0.6, "#ffd98a", 1.6);
    this.refused = hoop("raft-refused", 0.52, 0.6, "#ff7a62", 1.1);

    const width = 3.9;
    const show = { x: 3.5, row: 2, rows: Array.from({ length: 7 }, (_, i) => ({ offset: i % 2 ? 1.3 : 0, speed: i % 2 ? -0.3 : 0.3, width })), hits: 0, progress: 0, crossing: 1, elapsed: 100, duration: 1e5, moveClock: 0, gatheredRows: [], wood: 0, lightning: { x: 3.5, row: 2, warning: 500, age: 0 }, done: false, won: false } as unknown as RaftState;
    const view = () => {
      this.frame({ state: show, dt: 0.016, still: false, effects: 1, shake: 0 });
      this.landing?.setEnabled(true);
      this.refused?.setEnabled(true);
      if (this.sinceStrike > 0.05) this.lightning(6, raftZ(5));
    };
    await this.warm([], [view, view]);
    this.reset();
  }

  /** Back to the first crossing, for a new round. */
  reset() {
    for (const row of this.rafts) for (const raft of row) this.scrap(raft);
    this.rafts = [];
    this.last = { x: 3.5, row: 0, hits: 0, progress: 0, clock: 0, elapsed: -1, wood: 0 };
    this.act = { kind: "stand", t: 9, fromX: 3.5, fromRow: 0, toX: 3.5, toRow: 0 };
    this.jolt = this.struck = this.ended = this.veil = this.yaw = 0;
    this.first = true;
  }

  private scrap(raft: Raft) {
    for (const m of [...raft.parts, ...raft.bundle]) {
      this.uncast(m);
      m.dispose();
    }
  }

  /** The rafts of each row where the rules have them now, each floating on the sea it is in. */
  private float(s: RaftState, dt: number, lead: number, still: boolean) {
    const C = this.crossing;
    for (let row = 1; row < ROWS; row++) {
      const r = s.rows[row - 1], offset = r.offset + r.speed * lead, width = r.width * UNIT, z = raftZ(row), rafts = (this.rafts[row - 1] ??= []);
      const start = raftX(offset), run = offset * UNIT;
      C.rows.set([start, width, Math.sign(r.speed) || 1, ((run % 130) + 130) % 130], (row - 1) * 4);
      const from = Math.ceil((-REACH - width / 2 - start) / (PERIOD * UNIT));
      for (let k = 0; k < SLOTS; k++) {
        const n = from + k, slot = ((n % SLOTS) + SLOTS) % SLOTS;
        let raft = rafts[slot];
        if (!raft) {
          const kind = this.parts[(row * 2 + slot) % 3];
          const parts = kind.map(p => p.createInstance(`${p.name}-${row}-${slot}`)), bundle = this.bundles.map(p => p.createInstance(`${p.name}-${row}-${slot}`));
          for (const m of [...parts, ...bundle]) m.isPickable = false;
          this.cast([parts[0], parts[1], bundle[0]]);
          raft = rafts[slot] = { n: NaN, hull: new FloatingHull(raftHull(width)), parts, bundle, x: 0, y: 0 };
        }
        const x = start + n * PERIOD * UNIT + width / 2, sea = (px: number, pz: number) => this.water(x + px, z + pz);
        raft.x = x;
        const his = s.row === row && this.act.kind === "stand" && Math.abs(this.hero.x - x) < width / 2 ? 1 : 0;
        if (still) raft.hull.settle(() => 0);
        else if (raft.n !== n) raft.hull.settle(sea);
        // His weight presses his end of it down.
        else if (dt > 0) raft.hull.step(dt, sea, his * clamp((x - this.hero.x) / width, -0.5, 0.5) * 0.09, 0, his * 0.07);
        raft.n = n;
        // Out at the edges the surf round the wrecks rolls them under.
        const under = ease((Math.abs(x) - REACH + 3) / 5) * 1.9;
        raft.y = raft.hull.heave - under;
        const taken = s.gatheredRows.includes(row);
        for (const m of raft.parts) {
          m.position.set(x, raft.y, z);
          m.rotation.set(raft.hull.pitch, 0, raft.hull.roll);
          m.scaling.x = width / BUILT;
        }
        for (const m of raft.bundle) {
          m.setEnabled(!taken);
          m.position.set(x, raft.y + DECK - 0.04, z);
          m.rotation.set(raft.hull.pitch, 0.4 + slot, raft.hull.roll);
        }
      }
    }
  }

  /** How high the wood (or the sand) is under a place on the board. */
  private deckAt(row: number, x: number, still: boolean) {
    const wx = raftX(x), z = raftZ(row);
    if (row <= 0 || row >= ROWS) return sand(wx, z);
    const width = this.crossing.rows[(row - 1) * 4 + 1];
    for (const raft of this.rafts[row - 1] ?? []) if (Math.abs(raft.x - wx) <= width / 2 + 0.3) return raft.y + DECK + Math.sin(raft.hull.roll) * (wx - raft.x);
    return still ? 0 : this.water(wx, z);
  }

  private follow(s: RaftState, f: RaftFrame, lead: number) {
    const L = this.last, A = this.act, afloat = s.row > 0 && s.row < ROWS, x = s.x + (afloat ? s.rows[s.row - 1].speed * lead : 0);
    if (s.elapsed < L.elapsed - 1) this.reset();
    const begin = (kind: typeof A.kind, toX: number, toRow: number) => {
      this.act = { kind, t: 0, fromX: L.x, fromRow: L.row, toX, toRow };
    };
    if (s.hits > this.last.hits) {
      // Into the sea: the landing that was not there, or knocked off by the bolt.
      const from = { ...this.last }, miss = ([[0, 1], [-1, 0], [1, 0], [0, -1]] as const).map(([dx, dr]) => [from.x + dx, from.row + dr] as const).find(([mx, mr]) => mr >= 0 && mr <= ROWS && !onTimber(s, mx, mr));
      const bolt = this.struck > 0;
      begin("fall", bolt || !miss ? from.x + 0.5 : miss[0], bolt || !miss ? from.row : miss[1]);
      this.jolt = Math.max(this.jolt, 0.6);
    } else if (s.progress > this.last.progress) begin("cross", this.last.x, ROWS);
    else if (s.moveClock > L.clock + 1 && (Math.abs(s.x - L.x) > 0.3 || s.row !== L.row)) begin("hop", s.x, s.row);
    if (s.wood > L.wood) this.sparkle(f.effects);
    this.last = { x, row: s.row, hits: s.hits, progress: s.progress, clock: s.moveClock, elapsed: s.elapsed, wood: s.wood };
    return x;
  }

  frame(f: RaftFrame) {
    const { state: s } = f, dt = f.still ? 0 : Math.min(0.05, f.dt), real = Math.min(0.05, f.dt);
    // The rules tick about 30 times a second; between ticks the currents carry on.
    if (s.elapsed !== this.last.elapsed) this.since = 0;
    else this.since += f.dt;
    const lead = s.done || f.still ? 0 : Math.min(0.05, this.since);
    const x = this.follow(s, f, lead);
    if (s.done) this.ended += real;
    const crossings = s.practice ? 1 : 5, through = clamp((s.progress + s.row / ROWS) / crossings, 0, 1), clear = s.done && s.won ? ease(this.ended / 3.5) : 0;

    // Weather: heavier with each shore, and broken open at the last.
    const k = f.still || this.first ? 1 : 1 - Math.exp(-dt / 1.4);
    this.rough = mix(this.rough, mix(mix(0.1, 0.34, through), 0.06, clear), k);
    this.wet = mix(this.wet, mix(mix(0.5, 1, through), 0, clear), k);
    this.setStorm(this.rough);
    this.setLight(mix(mix(1, 0.62, through), 1.35, clear), mix(1, 0.86, through));
    this.setAir(mix(mix(1, 0.6, through), 1.2, clear), 1, mix(mix(0.0075, 0.012, through), 0.004, clear));
    const L = this.air.look;
    L.thin = 0.05;
    L.drift = f.still ? 0.35 : 0.8;
    L.rain = f.still ? 0 : this.wet;
    L.sheets = this.wet * 1.3;
    L.shine = 0.8;
    L.drop = 0.0024;
    this.wind.set(4 + 3 * through, 0, -3);
    this.crossing.rain = f.still ? 0 : this.wet;
    this.crossing.clock = this.time % 512;

    this.drift(dt, 0, this.eye.z + 16);
    this.float(s, dt, lead, f.still);
    this.pose(s, x, real, f);
    this.signs(s, f, dt);
    this.look(f, dt);
    this.spatter(s, dt, f);

    // The next crossing's wrecks lie the other way about.
    const side = s.progress % 2 ? -1 : 1;
    if (side !== this.side && this.act.kind !== "cross") {
      this.side = side;
      for (const w of this.wrecks) {
        w.mesh.position.set(w.x * side, w.mesh.position.y, side > 0 ? w.z : CHANNEL - w.z);
        w.mesh.rotation.y = side > 0 ? 0 : Math.PI;
      }
    }
    if (!f.still && !s.lightning && this.strikeDue(mix(3, 9, through) * (1 - clear))) {
      const n = Math.sin(this.time * 7.7);
      this.lightning(n * 160, 150 + Math.abs(Math.cos(this.time * 3.1)) * 200);
      this.onStrike?.();
    }
    this.draw(dt, this.wind);
    this.first = false;
  }

  /** Where he is and what his body does: the leap between rafts, the fall, the walk up the far sand. */
  private pose(s: RaftState, x: number, dt: number, f: RaftFrame) {
    const kael = this.man, A = this.act, H = this.hero, still = f.still;
    if (!kael) return;
    A.t += dt;
    if (still) A.t = 9;
    let row = s.row, bx = x, lift = 0, air = 0, sunk = 0, turn = 0;
    this.veil = 0;
    if (A.kind === "cross" && A.t > (s.done ? 1e9 : 0.95)) { A.kind = "stand"; A.t = 9; }
    if (A.kind === "fall" && A.t > 0.85) { A.kind = "stand"; A.t = 9; }
    // He may already be off again by the time a fall or a shore has played out.
    if ((A.kind === "fall" || A.kind === "cross") && s.row > 0 && !s.done && A.t > 0.3) { A.kind = "stand"; A.t = 9; }
    if (A.kind === "hop" && A.t >= HOP) { A.kind = "stand"; A.t = 0; this.land(s, f.effects); }
    if (A.kind !== "stand") {
      const u = clamp(A.t / HOP, 0, 1), fromX = A.fromX, toX = A.kind === "hop" ? x : A.toX;
      row = u < 0.5 ? A.fromRow : A.toRow;
      bx = mix(fromX, toX, u);
      const a = this.deckAt(A.fromRow, fromX, still), wet = A.kind === "fall", b = wet ? this.water(raftX(toX), raftZ(A.toRow)) - 0.4 : this.deckAt(A.toRow, toX, still);
      H.set(raftX(bx), mix(a, b, u) + Math.sin(u * Math.PI) * 1.05, mix(raftZ(A.fromRow), raftZ(A.toRow), u));
      air = u < 1 ? 1 : 0;
      lift = Math.cos(u * Math.PI) * 5;
      turn = Math.atan2(raftX(toX) - raftX(fromX), raftZ(A.toRow) - raftZ(A.fromRow));
      if (Math.abs(toX - fromX) < 0.2 && A.toRow >= A.fromRow) turn = 0;
      if (wet && u >= 1) {
        if (!this.splashed) { this.splashed = true; this.splash(H.x, H.z, f.effects, 1); }
        sunk = ease((A.t - HOP) / 0.3);
        H.y -= sunk * 2.2;
        this.veil = ease((A.t - 0.5) / 0.3);
      } else this.splashed = false;
      if (A.kind === "cross") {
        if (s.done) {
          // Home: he walks on up the sand.
          const on = Math.min(2.6, Math.max(0, A.t - 0.5) * 1.35);
          H.z += on;
          H.y = u < 1 ? H.y : sand(H.x, H.z);
        } else this.veil = ease((A.t - 0.45) / 0.35);
      }
    } else H.set(raftX(bx), this.deckAt(row, bx, still), raftZ(row));
    if (A.kind === "stand" && A.t < 0.5 && this.wasVeiled) this.veil = 1 - ease(A.t / 0.4);
    if (this.veil > 0.98) this.wasVeiled = true;
    if (A.kind === "stand" && this.wasVeiled) {
      this.clearing += dt;
      this.veil = 1 - ease(this.clearing / 0.4);
      if (this.veil <= 0) { this.wasVeiled = false; this.clearing = 0; }
    }
    if (s.done && !s.won) {
      const down = ease((this.ended - 0.4) / 1.2);
      H.y -= s.row > 0 && s.row < ROWS ? down * 2.4 : 0;
    }

    const goal = A.kind === "stand" ? 0 : turn, step = still ? 1 : 1 - Math.exp(-dt * (A.kind === "stand" ? 5 : 26));
    this.yaw += Math.atan2(Math.sin(goal - this.yaw), Math.cos(goal - this.yaw)) * step;
    kael.root.position.copyFrom(H);
    kael.root.rotation.y = this.yaw;
    const raft = row > 0 && row < ROWS ? this.rafts[row - 1]?.reduce((a, b) => (Math.abs(b.x - H.x) < Math.abs(a.x - H.x) ? b : a)) : null;
    const landed = A.kind === "stand" ? clamp(1 - (A.t - 0.05) / 0.5, 0, 1) : 0, t = this.time;
    const walking = A.kind === "cross" && s.done && A.t > 0.5 && A.t < 2.4 ? ease((A.t - 0.5) / 0.3) * ease((2.4 - A.t) / 0.3) : 0;
    const rest = (1 - air) * (1 - landed) * (1 - walking), brace = clamp(0.25 + this.rough * 1.5 + (raft ? Math.abs(raft.hull.roll) * 2 + Math.abs(raft.hull.pitch) * 2 : 0), 0, 1) * (raft ? 1 : 0.3);
    const vx = dt > 0 ? (H.x - this.heroWas.x) / dt : 0, vz = dt > 0 ? (H.z - this.heroWas.z) / dt : 0, c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    this.heroWas.copyFrom(H);
    const ax = clamp(vx, -12, 12) - this.wind.x * 0.8, az = clamp(vz, -12, 12) - this.wind.z * 0.8;
    kael.update(t, {
      clips: [
        { name: "jump_air", weight: air, time: t },
        { name: "jump_land", weight: landed, time: 0.1 + A.t },
        { name: "walk", weight: walking, time: A.t },
        { name: "idle", weight: rest * (1 - brace * 0.45), time: t },
        { name: "crouch_idle", weight: rest * brace * 0.45, time: t },
      ],
      forward: ax * sn + az * c, lateral: -(ax * c - az * sn), vertical: air ? -lift : 0,
      pitch: raft && !air ? raft.hull.pitch : 0, roll: raft && !air ? raft.hull.roll : 0, brace: air ? 0.2 : brace,
    });
    // Struck, he flickers until he can be hurt again; nobody is shown under the sea.
    const seen = sunk < 1 && !(s.invulnerable > 0 && A.kind === "stand" && !still && frac(t * 5) < 0.4);
    kael.root.setEnabled(seen);
  }
  private splashed = false;
  private wasVeiled = false;
  private clearing = 0;

  /** He comes down on the timber: it takes his weight all at once. */
  private land(s: RaftState, effects: number) {
    const row = s.row;
    if (row <= 0 || row >= ROWS) return;
    const raft = this.rafts[row - 1]?.reduce((a, b) => (Math.abs(b.x - this.hero.x) < Math.abs(a.x - this.hero.x) ? b : a));
    if (!raft) return;
    raft.hull.vHeave -= 0.9;
    raft.hull.vRoll -= clamp((this.hero.x - raft.x) / 4, -1, 1) * 0.3;
    raft.hull.vPitch += 0.16;
    for (const side of [-1, 1]) for (let i = 0; i < 9 * effects; i++) {
      const r = Math.random;
      this.loose.throw(this.hero.x + (r() - 0.5) * 3, raft.y + 0.1, raftZ(row) + side * (HALF + 0.1), (r() - 0.5) * 2, 1.4 + r() * 2.4, side * (0.6 + r() * 1.4), 0.6 + r() * 0.4, 0.03 + r() * 0.05, 0, 0.8, 9);
    }
  }

  private splash(x: number, z: number, effects: number, power: number) {
    const y = this.water(x, z), r = Math.random;
    for (let i = 0; i < 70 * effects * power; i++) {
      const a = r() * 6.283, v = 0.8 + r() * 2.6;
      this.loose.throw(x + Math.cos(a) * 0.4, y + 0.1, z + Math.sin(a) * 0.4, Math.cos(a) * v, 3 + r() * 5.5, Math.sin(a) * v, 0.9 + r() * 0.6, 0.04 + r() * 0.08, 0, 0.9, 10);
    }
    for (let i = 0; i < 7 * effects * power; i++) this.loose.throw(x, y + 0.6 + r() * 0.8, z, (r() - 0.5) * 2, 1.6 + r() * 2, (r() - 0.5) * 2, 1, 0.5, 1.3, 0.4, 0);
  }

  private sparkle(effects: number) {
    this.gleam = 1;
    for (let i = 0; i < 10 * effects; i++) this.sparks.push([this.hero.x, this.hero.y + 0.5, this.hero.z, (Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 3, 0]);
    this.sparks = this.sparks.slice(-60);
  }
  private sparks: number[][] = [];
  private gleam = 0;

  /** The strike's ring, where he would land, the lamps in the mist. */
  private signs(s: RaftState, f: RaftFrame, dt: number) {
    const { time, mark, landing, refused, hero } = this, lamps = this.air.lamps, bolt = s.lightning, warn = bolt && bolt.warning > 0;
    this.struck = Math.max(0, this.struck - f.dt);
    let lit = 0;
    const lamp = (x: number, y: number, z: number, strength: number, colour: Color3) => {
      const l = lamps[lit] ?? (lamps[lit] = { x, y, z, strength, colour });
      l.x = x; l.y = y; l.z = z; l.colour = colour; l.strength = strength;
      lit++;
    };
    lamp(LIGHT.x, sand(LIGHT.x, LIGHT.z) + LAMP, LIGHT.z, 1.5 * (f.still ? 1 : 1 + 0.06 * Math.sin(time * 9)), PALE);
    mark?.setEnabled(!!warn);
    if (bolt) {
      const x = raftX(bolt.x), z = raftZ(bolt.row), y = this.deckAt(bolt.row, bolt.x, f.still), pulse = f.still ? 1 : 0.5 + 0.5 * Math.sin(time * 16);
      mark?.position.set(x, y + 0.06, z);
      mark?.scaling.set(1 - pulse * 0.05, 1, 1 - pulse * 0.05);
      if (warn) lamp(x, y + 0.5, z, (0.035 + pulse * 0.06) * ease((Vector3.Distance(this.camera.position, mark!.position) - 4) / 10), EMBER);
      else if (this.struckId !== bolt.row + bolt.x) {
        this.struck = 0.5;
        if (!f.still) {
          this.lightning(x, z);
          this.jolt = 0.8;
          this.splash(x, z - HALF, f.effects, 0.7);
        }
        this.onStrike?.();
      }
      this.struckId = warn ? 0 : bolt.row + bolt.x;
    } else this.struckId = 0;

    // The ring of the next hop forward: gold over wood, red over water.
    const nr = s.row + 1, show = nr <= ROWS && !s.done && this.act.kind === "stand", ok = show && (nr === ROWS || onTimber(s, s.x, nr, 0));
    landing?.setEnabled(show && ok);
    refused?.setEnabled(show && !ok);
    const ring = ok ? landing : refused;
    if (ring && show) {
      ring.position.set(hero.x, (ok ? this.deckAt(nr, s.x, f.still) : (f.still ? 0 : this.water(hero.x, raftZ(nr)))) + 0.09, raftZ(nr));
      const p = f.still ? 1 : 1 + 0.06 * Math.sin(time * 6);
      ring.scaling.set(p, 1, p);
    }
    for (let i = lit; i < lamps.length; i++) lamps[i].strength = 0;
    this.gleam = Math.max(0, this.gleam - dt * 1.6);
  }
  private struckId = 0;

  private look(f: RaftFrame, dt: number) {
    const { camera, eye, aim, hero, time } = this, w = this.engine.getRenderWidth() / Math.max(1, this.engine.getRenderHeight()), tall = clamp((1.5 - w) / 0.9, 0, 1), still = f.still;
    camera.fov = mix(0.88, 1.12, tall);
    const across = clamp(this.act.kind === "stand" ? hero.x : raftX(this.act.toX), -8, 8), z = clamp(hero.z, 0, CHANNEL);
    const snap = still || this.first || Math.abs(z - this.track) > 15, k = snap ? 1 : 1 - Math.exp(-dt / 0.22);
    this.track += (z - this.track) * k;
    this.trackX += (across - this.trackX) * k;
    eye.set(this.trackX * mix(0.45, 0.7, tall), mix(6.1, 12.5, tall), this.track * 0.92 - mix(8.8, 13.5, tall));
    aim.set(this.trackX * mix(0.5, 0.75, tall), 0.4, this.track * 0.92 + mix(12.4, 8, tall));
    camera.position.copyFrom(eye);
    this.jolt = Math.max(0, this.jolt - dt * 1.9);
    const j = this.jolt * this.jolt * f.shake * (still ? 0 : 1);
    if (j > 0.001) camera.position.addInPlaceFromFloats(Math.sin(time * 41) * j * 0.32, Math.sin(time * 53 + 1) * j * 0.36, 0);
    camera.setTarget(aim);
    // The eye is a swimmer's, on the same swell.
    if (!still) camera.rotation.z += Math.sin(time * 0.6) * 0.007 * f.shake;
  }
  private track = 0;
  private trackX = 0;

  private spatter(s: RaftState, dt: number, f: RaftFrame) {
    const { soft, glow, loose, camera, time } = this, eye = camera.position, density = this.air.look.density * 1.3, fx = f.effects, r = Math.random;
    soft.begin(camera);
    glow.begin(camera);
    const dim = (x: number, y: number, z: number) => Math.exp(-Math.hypot(x - eye.x, y - eye.y, z - eye.z) * density);
    for (let row = 1; row < ROWS; row++) {
      const current = s.rows[row - 1], dir = Math.sign(current.speed) || 1, half = (current.width * UNIT) / 2, z = raftZ(row), taken = s.gatheredRows.includes(row);
      for (const raft of this.rafts[row - 1] ?? []) {
        if (Math.abs(raft.x) > REACH - 3) continue;
        if (!taken) {
          const beat = f.still ? 0.8 : 0.72 + 0.28 * Math.sin(time * 3 + row + raft.x * 0.2), a = beat * dim(raft.x, 1, z);
          glow.quad(raft.x, raft.y + 0.72, z, 1.15, 1, 0.64, 0.2, a * 0.5);
          glow.quad(raft.x, raft.y + 0.66, z, 0.36, 1, 0.8, 0.42, a * 0.8);
        }
        // Water thrown up where the current drives the logs into a sea.
        if (dt > 0 && fx > 0 && r() < dt * fx * mix(1.2, 3.4, this.rough * 2.5)) {
          for (let i = 0; i < 7; i++) loose.throw(raft.x + dir * (half + r() * 0.2), raft.y + 0.15, z + (r() - 0.5) * HALF * 2, dir * (0.4 + r() * 1.6), 1.2 + r() * 2.4, (r() - 0.5) * 1.2, 0.5 + r() * 0.5, 0.025 + r() * 0.05, 0, 0.7, 8);
        }
      }
    }
    if (dt > 0) {
      for (const p of this.sparks) { p[0] += p[3] * dt; p[1] += p[4] * dt; p[2] += p[5] * dt; p[4] -= 5 * dt; p[6] += dt; }
      this.sparks = this.sparks.filter(p => p[6] < 0.9);
      loose.step(dt, this.wind);
    }
    for (const p of this.sparks) glow.quad(p[0], p[1], p[2], 0.16, 1, 0.75, 0.3, 1 - p[6] / 0.9);
    if (this.gleam > 0) glow.quad(this.hero.x, this.hero.y + 1, this.hero.z, 2.2, 1, 0.7, 0.28, this.gleam * 0.6);
    loose.draw(soft, this.foam, eye, density);
    soft.end();
    glow.end();
  }
}

const LIGHT = { x: -11, z: CHANNEL + 31, k: 0.45 }, LAMP = 7.1;
const PALE = lin("#bfffe2"), EMBER = lin("#ff6a4c");
