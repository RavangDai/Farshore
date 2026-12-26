// The Glass Conservatory at the end of a wet day: the building and its beds
// (glasshouse-parts.ts), the people in it (glasshouse-cast.ts), the light, the
// fog and the rain on the glass, and the camera at Kael's shoulder. It draws
// the round's state (encounters/glasshouse.ts) and changes nothing in it.
//
// Two lights throw shadows, and the fog is lit by both of them: the low sun
// through the ironwork, which goes down as the crew are freed, and Vessaline's
// lamp. So the beam that crosses the mist is the same one that must not touch you.

import * as THREE from "three";
import { Atmosphere } from "./storm-three.ts";
import type { SceneQuality } from "./scene-kit.ts";
import { GlasshouseCast, LAMP, MINT } from "./glasshouse-cast.ts";
import { Blocks, HALL, HIGH, dice, glazing, ironwork, paintLeaves, patches, planting, roofAt, wakeroot } from "./glasshouse-parts.ts";
import { BEDS, COLUMNS, CREW_SPOTS, DOOR, FERNS, LENGTH, RULES, WIDTH, dreadOf, errandOf, kindAt, promptOf, type GlasshouseState, type Spot } from "../encounters/glasshouse.ts";

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const clamp01 = (n: number) => clamp(n, 0, 1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const toward = (now: number, want: number, rate: number, dt: number) => now + (want - now) * (1 - Math.exp(-rate * dt));

/** The evening going: how it looks with none of the crew free, one, two, and all of them. `sun` points at it. */
const EVENING = [
  { sun: [-0.74, 0.4, -0.54], light: 0xff9a5c, power: 3.8, zenith: 0x24375c, horizon: 0x94584a, sky: 0.34, air: 1 },
  { sun: [-0.78, 0.31, -0.54], light: 0xff6c3c, power: 2.6, zenith: 0x182446, horizon: 0x7c3c38, sky: 0.25, air: 0.95 },
  { sun: [-0.8, 0.24, -0.55], light: 0xb4506c, power: 1.7, zenith: 0x1a2450, horizon: 0x5c4062, sky: 0.62, air: 0.9 },
  { sun: [-0.7, 0.42, -0.57], light: 0x86a0ee, power: 2.3, zenith: 0x1c2a5c, horizon: 0x3a4c78, sky: 0.68, air: 1 },
] as const;

export type GlasshouseFrame = {
  /** Seconds since the last frame, and on the scene's clock. */
  dt: number;
  t: number;
  still: boolean;
  fx: number;
  /** 0-1 through the opening film; 1 in play. */
  intro: number;
  shake: number;
  /** How far the player has dragged the view since the last frame (radians), and whether they still are. */
  look: { yaw: number; pitch: number; held: boolean };
  onFootstep?: (surface: "stone", intensity: number, pan: number) => void;
};

/** Where something in the world falls on the screen (0-1), and whether it is in front of the camera. */
export type Mark = { x: number; y: number; ahead: boolean; far: number };

const NOISE = /* glsl */ `
float h2(vec2 p) { return fract(sin(dot(p, vec2(41.31, 289.17))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p) { return n2(p) * 0.55 + n2(p * 2.13 + 7.1) * 0.28 + n2(p * 4.31 + 3.7) * 0.17; }`;

/** Pieces of glass thrown out and left lying: a broken figure, a fallen pane. */
class Shards {
  readonly mesh: THREE.InstancedMesh;
  private readonly bits: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; size: number; life: number }[];
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();

  constructor(count: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.4, 0, 0.55, -0.25, 0, 0.05, 0.6, 0], 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xcfeef0, roughness: 0.06, metalness: 0.1, side: THREE.DoubleSide, transparent: true, opacity: 0.8, emissive: 0x9fe8dc, emissiveIntensity: 0.25, envMapIntensity: 2.4 }), count);
    this.mesh.frustumCulled = false;
    this.bits = Array.from({ length: count }, () => ({ p: new THREE.Vector3(0, -9, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), size: 0, life: 0 }));
    this.write();
  }

  /** Throw `n` pieces from a column of air `from`-`to` metres up. */
  burst(at: Spot, from: number, to: number, spread: number, n: number, big: number, down = 0) {
    for (let i = 0; i < n; i++) {
      const b = this.bits[this.next = (this.next + 1) % this.bits.length], a = Math.random() * Math.PI * 2, d = Math.random() ** 0.5;
      b.p.set(at.x + Math.sin(a) * d * 0.28 * spread, lerp(from, to, Math.random()), at.z + Math.cos(a) * d * 0.28 * spread);
      b.v.set(Math.sin(a) * (0.5 + Math.random() * 2.4) * spread, -down + (down ? 0 : Math.random() * 2.4), Math.cos(a) * (0.5 + Math.random() * 2.4) * spread);
      b.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      b.w.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
      b.size = big * (0.35 + Math.random() ** 2);
      b.life = 14 + Math.random() * 6;
    }
  }

  update(dt: number) {
    let any = false;
    for (const b of this.bits) {
      if (b.life <= 0) continue;
      any = true;
      b.life -= dt;
      if (b.p.y > 0.02 || b.v.y > 0) {
        b.v.y -= 9.8 * dt;
        b.p.addScaledVector(b.v, dt);
        b.r.x += b.w.x * dt; b.r.y += b.w.y * dt; b.r.z += b.w.z * dt;
        if (b.p.y <= 0.02) {
          b.p.y = 0.02;
          if (b.v.y < -1.6) { b.v.set(b.v.x * 0.45, -b.v.y * 0.28, b.v.z * 0.45); b.w.multiplyScalar(0.5); }
          else { b.v.set(0, 0, 0); b.r.set(-Math.PI / 2, 0, b.r.z); }
        }
      }
      if (b.life <= 0) b.size = 0;
    }
    if (any) this.write();
  }

  private write() {
    this.bits.forEach((b, i) => this.mesh.setMatrixAt(i, this.m.compose(b.p, this.q.setFromEuler(b.r), this.s.setScalar(b.size * Math.min(1, b.life / 2)))));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Color();

export class GlasshouseWorld {
  /** Which way the camera looks (a heading): what "forward" means on the stick. */
  yaw = Math.PI;
  readonly cast: GlasshouseCast;
  private readonly host: HTMLElement;
  private readonly quality: SceneQuality;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.06, 90);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  private readonly sky = new THREE.HemisphereLight(0x7f8fc8, 0x1c2216, 1);
  private readonly lamp = new THREE.SpotLight(0xffffff, 0, 17, 0.86, 0.5, 1.35);
  private readonly lampGlow = new THREE.PointLight(0xffffff, 0, 6, 1.7);
  private readonly faceLight = new THREE.PointLight(0xbfd4ff, 0, 3, 1.6);
  private readonly mints: THREE.PointLight[] = [];
  private readonly air: Atmosphere | null;
  private readonly owned: { dispose(): void }[] = [];
  private readonly glass: THREE.ShaderMaterial;
  private readonly floor = { uWet: { value: 0.5 }, uTime: { value: 0 } };
  /** What stands between the camera and him melts away; in a fern, the leaves part round the middle of the picture. */
  private readonly part = { uHeroAt: { value: new THREE.Vector3() }, uPeep: { value: 0 }, uScreen: { value: new THREE.Vector2(1, 1) } };
  private readonly breeze = { uTime: { value: 0 }, uStir: { value: 0.3 }, uSunAt: { value: new THREE.Vector3(0, 1, 0) }, uGlow: { value: new THREE.Color() } };
  private readonly sprigs: { plant: THREE.Mesh; bed: number }[] = [];
  private readonly shards: Shards;
  private readonly drips: { mesh: THREE.InstancedMesh; at: Spot[]; phase: number[] };
  private readonly motes: THREE.Points;
  private readonly ring: THREE.Mesh;
  private readonly still: { mesh: THREE.Mesh; material: THREE.MeshStandardMaterial };
  private readonly doorGlow: THREE.Mesh;
  private environment: THREE.WebGLRenderTarget | null = null;
  private envScene: THREE.Scene;
  private size = { w: 0, h: 0, ratio: 1 };
  private dusk = 0;
  private litFor = -1;
  private flash = 0;
  private flashes = 0;
  private bolt = -99;
  private boltWay = new THREE.Vector3(0.4, 0.3, -0.8).normalize();
  private pitch = 0;
  private arm = 3.4;
  private rise = 1.75;
  private lift = 0;
  private side = 1;
  private lookedAt = -99;
  private eye = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private snap = true;
  private inFern = 0;
  private scared = 0;
  private wasFreed: boolean[] = [];
  private wasPhase: GlasshouseState["phase"] = "play";
  private jolt = 0;
  private wind = new THREE.Vector3();
  private loaded = false;
  private ticks = -1;
  private disposed = false;

  constructor(host: HTMLElement, quality: SceneQuality) {
    this.host = host;
    this.quality = quality;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === "lite", powerPreference: "high-performance" });
    host.prepend(canvas);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = quality !== "lite";
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.size.ratio = Math.min(quality === "cinematic" ? 1.5 : quality === "balanced" ? 1.15 : 1, window.devicePixelRatio || 1);
    this.scene.background = new THREE.Color(0x05060a);
    this.camera.rotation.order = "YXZ";

    const full = quality === "cinematic" ? 1.35 : quality === "balanced" ? 0.85 : 0.45, shadows = quality !== "lite";
    const pictures = new THREE.TextureLoader(), waiting: Promise<unknown>[] = [];
    const picture = (name: string, colour = true) => {
      const t = this.keep(pictures.load(`/assets/voyage/textures/${name}.webp`));
      waiting.push(new Promise<void>(done => { const look = () => (t.image && (t.image as HTMLImageElement).complete !== false ? done() : this.disposed ? done() : setTimeout(look, 60)); look(); }));
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = quality === "cinematic" ? 8 : 4;
      if (colour) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };

    // The light.
    this.sun.castShadow = shadows;
    const lens = this.sun.shadow.camera, map = quality === "cinematic" ? 3072 : 2048;
    lens.left = lens.bottom = -24; lens.right = lens.top = 24; lens.near = 5; lens.far = 75;
    this.sun.shadow.mapSize.set(map, map);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.03;
    this.lamp.castShadow = shadows;
    this.lamp.shadow.mapSize.set(quality === "cinematic" ? 1024 : 768, quality === "cinematic" ? 1024 : 768);
    this.lamp.shadow.camera.near = 0.12;
    this.lamp.shadow.bias = -0.003;
    this.lamp.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target, this.sky, this.lamp, this.lamp.target, this.lampGlow, this.faceLight);
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(MINT, 0, 4.6, 1.6); this.mints.push(l); this.scene.add(l); }

    // The glass, with the evening outside it.
    this.glass = this.keep(evening());
    const glazingShape = this.keep(glazing());
    this.scene.add(new THREE.Mesh(glazingShape, this.glass));
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(glazingShape, this.glass));
    const under = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2)), this.keep(new THREE.MeshBasicMaterial({ color: 0x0b0d0c })));
    this.envScene.add(under);

    // Iron, stone, wood and earth.
    const iron = this.keep(new THREE.MeshStandardMaterial({ map: picture("iron_albedo"), normalMap: picture("iron_normal", false), color: 0x8fa39a, metalness: 0.55, roughness: 0.5 }));
    const frame = ironwork(iron);
    frame.castShadow = shadows;
    // Only the sun is above the ironwork: her lamp has no use for three thousand bars.
    const bars = frame.count;
    frame.onBeforeShadow = (_r, _s, _c, lens) => { if ((lens as THREE.PerspectiveCamera).isPerspectiveCamera) frame.count = 0; };
    frame.onAfterShadow = () => { frame.count = bars; };
    this.owned.push(frame.geometry, frame);
    this.scene.add(frame);
    const pillar = this.keep(iron.clone());
    pillar.onBeforeCompile = shader => parting(shader, this.part);
    const columns = new THREE.InstancedMesh(this.keep(new THREE.CylinderGeometry(0.11, 0.15, 1, 12)), pillar, COLUMNS.length * 3), m = new THREE.Matrix4();
    COLUMNS.forEach((p, i) => {
      const top = roofAt(p.x);
      columns.setMatrixAt(i * 3, m.makeScale(1, top, 1).setPosition(p.x, top / 2, p.z));
      columns.setMatrixAt(i * 3 + 1, m.makeScale(1.7, 0.34, 1.7).setPosition(p.x, 0.17, p.z));
      columns.setMatrixAt(i * 3 + 2, m.makeScale(1.6, 0.16, 1.6).setPosition(p.x, HALL.wall, p.z));
    });
    columns.castShadow = shadows;
    columns.receiveShadow = shadows;
    this.owned.push(columns);
    this.scene.add(columns);

    const stone = this.keep(new THREE.MeshStandardMaterial({ map: picture("masonry_albedo"), normalMap: picture("masonry_normal", false), roughness: 0.78, vertexColors: true, color: 0x9a968c }));
    const kerbs = new Blocks();
    for (const b of patches("=w")) {
      const t = 0.2, w = b.w - 0.06, d = b.d - 0.06;
      kerbs.box(b.x, b.z + d / 2 - t / 2, w, t, 0, HIGH.kerb);
      kerbs.box(b.x, b.z - d / 2 + t / 2, w, t, 0, HIGH.kerb);
      kerbs.box(b.x + w / 2 - t / 2, b.z, t, d - t * 2, 0, HIGH.kerb);
      kerbs.box(b.x - w / 2 + t / 2, b.z, t, d - t * 2, 0, HIGH.kerb);
    }
    // The wall's foot, all the way round but for the door.
    for (const s of [-1, 1]) kerbs.box(s * (HALL.half - 0.06), 0, 0.24, HALL.end * 2, 0, 0.5);
    kerbs.box(0, -HALL.end + 0.06, HALL.half * 2, 0.24, 0, 0.5);
    for (const s of [-1, 1]) kerbs.box(s * (HALL.half + HALL.door / 2) / 2, HALL.end - 0.06, HALL.half - HALL.door / 2, 0.24, 0, 0.5);
    this.add(kerbs, stone, shadows);

    const soil = new Blocks();
    for (const b of patches("=w")) soil.box(b.x, b.z, b.w - 0.4, b.d - 0.4, HIGH.kerb - 0.14, HIGH.kerb - 0.07, { tile: 0.9, tint: [0.2, 0.15, 0.11] });
    // The hedges' hearts: all but black, so the ivy over them has depth.
    for (const h of patches("#")) soil.box(h.x, h.z, h.w - 0.22, h.d - 0.22, 0, HIGH.hedge - 0.12, { tint: [0.045, 0.07, 0.035] });
    for (const f of FERNS) for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; soil.box(f.x + Math.sin(a) * 0.44, f.z + Math.cos(a) * 0.44, 0.31, 0.11, 0, 0.4, { yaw: a, tint: [0.62, 0.36, 0.25] }); }
    this.add(soil, this.keep(new THREE.MeshStandardMaterial({ map: stone.map, roughness: 1, vertexColors: true })), shadows);

    const wood = new Blocks(), r = dice(23), bench = patches("B")[0];
    wood.box(bench.x, bench.z, bench.w - 0.1, bench.d - 0.2, 0.84, 0.93, { tile: 1.6 });
    for (const x of [-1, -0.34, 0.34, 1]) for (const z of [-1, 1]) wood.box(bench.x + x * (bench.w / 2 - 0.2), bench.z + z * (bench.d / 2 - 0.24), 0.14, 0.14, 0, 0.84);
    wood.box(bench.x, bench.z, bench.w - 0.4, bench.d - 0.5, 0.22, 0.27, { tile: 1.6 });
    for (let i = 0; i < 9; i++) wood.box(bench.x + (r() - 0.5) * (bench.w - 1), bench.z + (r() - 0.5) * (bench.d - 0.9), 0.3 + r() * 0.25, 0.24 + r() * 0.2, 0.27, 0.45 + r() * 0.25, { yaw: r() * 3 });
    // The door, standing open on the storm: his way out.
    for (const s of [-1, 1]) for (const y of [0, 1.2, 2.4]) wood.box(s * (HALL.door / 2 + 0.42), HALL.end - 0.5, 0.09, 1.0, y + 0.06, y + 1.16, { yaw: s * 0.32, tint: [0.75, 0.9, 0.85] });
    this.add(wood, this.keep(new THREE.MeshStandardMaterial({ map: picture("timber_albedo"), normalMap: picture("timber_normal", false), roughness: 0.62, vertexColors: true, color: 0xa88a6a })), shadows);
    this.still = this.buildStill(bench, iron);

    const paving = this.keep(new THREE.MeshStandardMaterial({ map: picture("limestone_albedo"), normalMap: picture("limestone_normal", false), roughness: 0.62, color: 0x8f8b84 }));
    paving.onBeforeCompile = shader => wetStone(shader, this.floor);
    const ground = new THREE.PlaneGeometry(HALL.half * 2, HALL.end * 2).rotateX(-Math.PI / 2), uv = ground.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * WIDTH / 2.6, uv.getY(i) * LENGTH / 2.6);
    const paved = new THREE.Mesh(this.keep(ground), paving);
    paved.receiveShadow = shadows;
    this.scene.add(paved);

    // Everything green.
    const sheet = this.keep(paintLeaves(quality === "lite" ? 512 : 1024));
    const leaf = this.keep(new THREE.MeshStandardMaterial({ map: sheet, alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true, roughness: 0.52, envMapIntensity: 0.7 }));
    leaf.onBeforeCompile = shader => { liveLeaf(shader, this.breeze); parting(shader, this.part); };
    for (const g of planting(full).build()) {
      const mesh = new THREE.Mesh(this.keep(g), leaf);
      mesh.castShadow = mesh.receiveShadow = shadows;
      this.scene.add(mesh);
    }

    // What there is to steal.
    const root = this.keep(wakeroot()), alight = this.keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    BEDS.forEach((p, bed) => {
      const plant = new THREE.Mesh(root, alight);
      plant.position.set(p.x, HIGH.kerb - 0.04, p.z);
      plant.rotation.y = bed * 1.3;
      plant.scale.setScalar(1.5);
      this.scene.add(plant);
      this.sprigs.push({ plant, bed });
    });

    // Rain through the broken panes, dust in the sun, and the ring under what he can reach.
    this.drips = this.buildDrips(full);
    this.motes = this.buildMotes(quality === "cinematic" ? 420 : quality === "balanced" ? 220 : 90);
    this.ring = new THREE.Mesh(this.keep(new THREE.RingGeometry(0.62, 0.7, 48).rotateX(-Math.PI / 2)), this.keep(new THREE.MeshBasicMaterial({ color: MINT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })));
    this.doorGlow = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(HALL.door, HALL.doorHigh)), this.keep(doorway()));
    this.doorGlow.position.set(0, HALL.doorHigh / 2, HALL.end + 0.02);
    this.doorGlow.rotation.y = Math.PI;
    this.shards = new Shards(quality === "lite" ? 90 : 240);
    this.owned.push(this.shards);
    this.scene.add(this.ring, this.doorGlow, this.shards.mesh);

    this.cast = new GlasshouseCast(quality);
    this.scene.add(this.cast.group);
    this.air = quality === "lite" ? null : new Atmosphere(renderer, this.sun, quality, { far: 34, rain: false, grain: 9, spot: this.lamp });
    if (!this.air) this.scene.fog = new THREE.FogExp2(0x1a1c2a, 0.032);
    Promise.race([Promise.allSettled(waiting), new Promise(done => setTimeout(done, 9000))]).then(() => { this.loaded = true; });
  }

  /** Everything is in: the people, and the surfaces they stand on. */
  get ready() { return this.loaded && this.cast.ready; }
  get broken() { return this.cast.failed; }

  private keep<T extends { dispose(): void }>(thing: T) { this.owned.push(thing); return thing; }
  private add(blocks: Blocks, material: THREE.Material, shadows: boolean) {
    const mesh = new THREE.Mesh(this.keep(blocks.build()), material);
    mesh.castShadow = mesh.receiveShadow = shadows;
    this.scene.add(mesh);
    return mesh;
  }

  /** Her bench: flasks, a copper still, and something violet always on the boil. */
  private buildStill(bench: { x: number; z: number; w: number; d: number }, iron: THREE.Material) {
    const r = dice(41), y = 0.93;
    const glass = this.keep(new THREE.MeshStandardMaterial({ color: 0x9fc4c8, roughness: 0.05, transparent: true, opacity: 0.32, envMapIntensity: 2.2, side: THREE.DoubleSide, depthWrite: false }));
    const copper = this.keep(new THREE.MeshStandardMaterial({ color: 0xc27a4a, metalness: 0.9, roughness: 0.3 }));
    const brew = this.keep(new THREE.MeshStandardMaterial({ color: 0x2a0e44, emissive: 0x8a3cff, emissiveIntensity: 2.2, roughness: 0.3 }));
    const flask = this.keep(new THREE.LatheGeometry([[0.01, 0], [0.11, 0.01], [0.13, 0.09], [0.09, 0.18], [0.035, 0.24], [0.03, 0.36], [0.045, 0.37]].map(([a, b]) => new THREE.Vector2(a, b)), 16));
    const jar = this.keep(new THREE.CylinderGeometry(0.08, 0.08, 0.26, 14)), fill = this.keep(new THREE.CylinderGeometry(0.066, 0.066, 0.13, 12)), belly = this.keep(new THREE.SphereGeometry(0.34, 24, 16));
    const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, h: number, z: number, s = 1) => { const mesh = new THREE.Mesh(g, m); mesh.position.set(x, h, z); mesh.scale.setScalar(s); this.scene.add(mesh); return mesh; };
    for (let i = 0; i < 17; i++) {
      const x = bench.x + (r() - 0.5) * (bench.w - 0.8), z = bench.z + (r() - 0.5) * (bench.d - 0.7), s = 0.8 + r() * 0.7;
      if (Math.abs(x - bench.x) < 0.7) continue;
      if (r() < 0.5) put(flask, glass, x, y, z, s);
      else { put(jar, glass, x, y + 0.13 * s, z, s); if (r() < 0.6) put(fill, brew, x, y + 0.075 * s, z, s); }
    }
    const pot = put(belly, copper, bench.x, y + 0.36, bench.z);
    pot.castShadow = this.quality !== "lite";
    put(this.keep(new THREE.ConeGeometry(0.2, 0.5, 20)), copper, bench.x, y + 0.86, bench.z);
    put(this.keep(new THREE.TorusGeometry(0.42, 0.025, 8, 28, Math.PI * 1.1)), copper, bench.x + 0.4, y + 0.98, bench.z).rotation.z = 0.2;
    put(this.keep(new THREE.CylinderGeometry(0.22, 0.26, 0.1, 18)), iron, bench.x, y + 0.05, bench.z);
    const mesh = put(this.keep(new THREE.SphereGeometry(0.16, 18, 12)), brew, bench.x + 0.82, y + 0.18, bench.z);
    put(flask, glass, bench.x + 0.82, y - 0.02, bench.z, 1.75);
    return { mesh, material: brew };
  }

  private buildDrips(full: number) {
    const r = dice(91), at: Spot[] = [], phase: number[] = [];
    // Three panes are out, and a good deal of the storm comes in by each.
    for (const hole of [{ x: -5.4, z: 9.1 }, { x: 6.3, z: -1.4 }, { x: -1.2, z: -8.6 }]) for (let i = 0; i < 46 * full; i++) { at.push({ x: hole.x + (r() - 0.5) * 1.5, z: hole.z + (r() - 0.5) * 1.5 }); phase.push(r()); }
    for (let i = 0; i < 60 * full; i++) { at.push({ x: (r() - 0.5) * WIDTH * 0.95, z: (r() - 0.5) * LENGTH * 0.95 }); phase.push(r() * 40 + 2); }
    const mesh = new THREE.InstancedMesh(this.keep(new THREE.BoxGeometry(0.007, 1, 0.007)), this.keep(new THREE.MeshBasicMaterial({ color: 0xaebfd8, transparent: true, opacity: 0.4, depthWrite: false })), at.length);
    mesh.frustumCulled = false;
    this.owned.push(mesh);
    this.scene.add(mesh);
    return { mesh, at, phase };
  }

  private buildMotes(n: number) {
    const g = this.keep(new THREE.BufferGeometry()), p = new Float32Array(n * 3), r = dice(3);
    for (let i = 0; i < n; i++) p.set([(r() - 0.5) * WIDTH, 0.2 + r() * 4.5, (r() - 0.5) * LENGTH], i * 3);
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const points = new THREE.Points(g, this.keep(new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uSize: { value: 600 }, uColour: { value: new THREE.Color() } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: "uniform float uTime, uSize; varying float vSeen; void main() { vec3 p = position; float s = p.x * 7.0 + p.z * 3.0; p += vec3(sin(uTime * 0.21 + s), sin(uTime * 0.17 + s * 1.3) * 0.6, cos(uTime * 0.19 + s * 0.7)) * 0.7; vec4 v = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = clamp(uSize * 0.012 / -v.z, 1.0, 5.0); vSeen = smoothstep(0.5, 1.8, -v.z) * smoothstep(17.0, 6.0, -v.z) * (0.5 + 0.5 * sin(uTime * 0.9 + s * 5.0)); }",
      fragmentShader: "uniform vec3 uColour; varying float vSeen; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(uColour * smoothstep(0.5, 0.1, d) * vSeen, 1.0); }",
    })));
    points.frustumCulled = false;
    this.scene.add(points);
    return points;
  }

  /* ------------------------------------------------------------- a frame -- */

  render(s: GlasshouseState, f: GlasshouseFrame) {
    this.resize();
    const dt = f.dt;
    this.weather(s, f);
    this.cast.update(s, { dt, still: f.still, t: f.t, eye: this.camera.position, quality: this.quality, flash: this.flash });
    if (f.onFootstep && this.cast.footfall > 0) f.onFootstep("stone", this.cast.footfall, 0);
    this.look(s, f);
    this.part.uHeroAt.value.set(this.cast.hero.x, 1, this.cast.hero.z);
    this.part.uPeep.value = this.inFern;
    this.light(s, f);
    this.things(s, f);
    // The low sun's shadows are long and slow: every other frame is enough for them.
    this.sun.shadow.autoUpdate = false;
    if ((this.ticks = (this.ticks + 1) % (this.quality === "cinematic" ? 2 : 3)) === 0) this.sun.shadow.needsUpdate = true;
    if (this.air) this.air.render(this.scene, this.camera);
    else this.renderer.render(this.scene, this.camera);
  }

  /** Compile everything the round will need before the curtain goes up. */
  warm() { this.renderer.compile(this.scene, this.camera); }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    if (w === this.size.w && h === this.size.h) return;
    this.size.w = w;
    this.size.h = h;
    this.renderer.setPixelRatio(this.size.ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.renderer.getDrawingBufferSize(this.part.uScreen.value);
    // A tall phone keeps the same width of aisle in view.
    this.camera.userData.fov = this.camera.aspect < 1.2 ? 72 : 58;
    (this.motes.material as THREE.ShaderMaterial).uniforms.uSize.value = h * this.size.ratio;
  }

  private weather(s: GlasshouseState, f: GlasshouseFrame) {
    const w = s.storm;
    if (w.flashes !== this.flashes) {
      this.flashes = w.flashes;
      this.bolt = f.t;
      const a = Math.sin(w.flashes * 12.98) * 3.1;
      this.boltWay.set(Math.sin(a), 0.42, Math.cos(a)).normalize();
    }
    const since = f.t - this.bolt;
    // Two strokes and a long fading: with reduced motion, one soft swell instead.
    this.flash = since < 0 || since > 1.6 ? 0 : f.still ? 0.35 * Math.max(0, 1 - since) : Math.max(Math.exp(-since * 9), since > 0.14 ? 0.85 * Math.exp(-(since - 0.14) * 4.2) : 0);
    // The air before a strike: a dull flicker far off, which is the warning.
    if (w.phase === "warning" && !f.still) this.flash = Math.max(this.flash, 0.1 * clamp01(w.timer / 900) * (0.4 + 0.6 * Math.abs(Math.sin(f.t * 23) * Math.sin(f.t * 7.3))));
    this.dusk = f.still ? Math.min(3, s.freed) : toward(this.dusk, Math.min(3, s.freed), 0.25, f.dt);
  }

  private light(s: GlasshouseState, f: GlasshouseFrame) {
    const i = Math.min(2, Math.floor(this.dusk)), k = clamp01(this.dusk - i), A = EVENING[i], B = EVENING[i + 1], rain = s.storm.rain, G = this.glass.uniforms;
    const mix = (key: "power" | "sky" | "air") => lerp(A[key], B[key], k), dim = 1 - 0.3 * clamp01((rain - 0.35) / 0.65);
    _a.fromArray(A.sun as unknown as number[]).lerp(_b.fromArray(B.sun as unknown as number[]), k).normalize();
    // The sun moves in small steps: its shadow map is only drawn again when it has, or when somebody moves in it.
    if (Math.abs(this.litFor - this.dusk) > 0.02 || this.litFor < 0) { this.litFor = this.dusk; this.sun.position.copy(_a).multiplyScalar(40); this.sun.target.position.set(0, 1, 0); this.breeze.uSunAt.value.copy(_a); G.uSunAt.value.copy(_a); }
    this.sun.color.set(A.light).lerp(_c.set(B.light), k);
    this.sun.intensity = mix("power") * dim;
    this.breeze.uGlow.value.copy(this.sun.color).multiplyScalar(mix("power") * dim * 0.1);
    // With no lit air (Lite) the shade would be black: the sky fills it instead.
    this.sky.intensity = mix("sky") * (this.air ? 1.5 : 2.4) * dim + this.flash * 3.4;
    this.sky.color.set(0x86a4d8);
    G.uTime.value = f.still ? 0 : f.t;
    G.uSunColour.value.copy(this.sun.color).multiplyScalar(mix("power") * 0.42);
    G.uZenith.value.set(A.zenith).lerp(_c.set(B.zenith), k);
    G.uHorizon.value.set(A.horizon).lerp(_c.set(B.horizon), k);
    G.uRain.value = rain;
    G.uFlash.value = this.flash;
    G.uBolt.value.copy(this.boltWay);
    this.floor.uTime.value = f.still ? 0 : f.t;
    this.floor.uWet.value = toward(this.floor.uWet.value, 0.35 + 0.65 * rain, 0.3, f.dt);
    if (!this.environment || Math.abs((this.scene.userData.env ?? 0) - this.dusk) > 0.34) this.mirror();
    this.scene.environmentIntensity = mix("sky") * 1.5 + this.flash * 1.6;

    // Her lamp.
    const L = this.cast.lamp, caught = s.phase === "caught";
    this.lamp.visible = this.lampGlow.visible = this.cast.ready;
    this.lamp.position.copy(L.at);
    this.lamp.target.position.copy(L.at).addScaledVector(L.way, 5);
    this.lamp.color.copy(L.colour);
    this.lamp.intensity = 52 * L.power * (caught ? 0.35 : 1);
    this.lampGlow.position.copy(L.at);
    this.lampGlow.color.copy(L.colour);
    this.lampGlow.intensity = 3.2 * L.power;
    G.uLamp.value.copy(L.at);
    G.uLampColour.value.copy(L.colour).multiplyScalar(L.power);
    this.faceLight.intensity = 0;
    if (caught || s.hidden >= 0 && s.her.mode === "lean" && s.her.fern === s.hidden) {
      // Lit from under the chin, by the glass closing in.
      this.faceLight.position.copy(this.cast.herHead).lerp(this.camera.position, 0.55);
      this.faceLight.position.y -= 0.22;
      this.faceLight.color.set(caught ? 0xc4dcff : 0xffc890);
      this.faceLight.intensity = caught ? 1.1 : 0.4;
    }
    if (!this.air) { (this.scene.fog as THREE.FogExp2).color.copy(G.uHorizon.value).multiplyScalar(0.12 + this.flash * 0.4); return; }
    const air = this.air, look = air.look;
    // Warm wet air: a mist knee-deep on the floor, and enough above it to stand a beam up in.
    look.density = 0.068;
    look.thin = 0.62;
    look.ground = 0;
    look.drift = f.still ? 0.3 : 0.85;
    look.lobe = 0.62;
    look.far = 0.05;
    look.sun.copy(this.sun.color).multiplyScalar(mix("power") * mix("air") * dim * 0.05);
    look.sky.copy(G.uZenith.value).lerp(G.uHorizon.value, 0.12).multiplyScalar(0.42);
    look.rain = look.sheets = 0;
    air.flash.at.copy(this.camera.position).addScaledVector(this.boltWay, 20).setY(9);
    air.flash.power = this.flash * 1.1;
    air.flash.reach = 0.004;
    air.spotPower = 3.4 * L.power * (caught ? 0.15 : 1);
    air.lamps.length = 0;
    const glow = (p: THREE.Vector3 | { x: number; y: number; z: number }, strength: number, colour: THREE.Color) => air.lamps.length < 8 && air.lamps.push({ x: p.x, y: p.y, z: p.z, strength, colour });
    if (this.cast.ready) glow(L.at, 0.018 * L.power, L.colour);
    s.sprigs.forEach(p => !p.taken && glow({ x: BEDS[p.bed].x, y: HIGH.kerb + 0.42, z: BEDS[p.bed].z }, 0.012, MINT));
    s.crew.forEach(c => !c.free && glow({ x: CREW_SPOTS[c.spot].x, y: 1.25, z: CREW_SPOTS[c.spot].z }, 0.01, MINT));
    glow(this.still.mesh.position, 0.016, LAMP.calm);
    this.wind.set(0.28, 0, 0.16);
    air.update(f.still ? 0 : f.dt, this.wind, this.camera, 9);
  }

  /** What the wet things reflect: the glass overhead, as it is now. */
  private mirror() {
    const pmrem = new THREE.PMREMGenerator(this.renderer), flash = this.glass.uniforms.uFlash.value;
    this.glass.uniforms.uFlash.value = 0;
    const next = pmrem.fromScene(this.envScene, 0.02, 0.1, 80, { position: new THREE.Vector3(0, 1.7, 0) });
    this.glass.uniforms.uFlash.value = flash;
    pmrem.dispose();
    this.environment?.dispose();
    this.environment = next;
    this.scene.environment = next.texture;
    this.scene.userData.env = this.dusk;
  }

  private things(s: GlasshouseState, f: GlasshouseFrame) {
    const t = f.still ? 0 : f.t;
    this.breeze.uTime.value = t;
    this.breeze.uStir.value = 0.3 + 0.7 * s.storm.rain;
    for (const g of this.sprigs) {
      const there = s.sprigs.some(p => p.bed === g.bed && !p.taken);
      g.plant.visible = there;
      // It breathes, a little out of step with the leaves around it.
      const breath = Math.sin(t * 1.5 + g.bed);
      g.plant.scale.set(1.5, 1.5 + 0.06 * breath, 1.5);
      g.plant.rotation.z = 0.04 * Math.sin(t * 0.9 + g.bed * 2);
    }
    // Three small lights for whatever nearby is worth reaching.
    const lit = [...s.sprigs.filter(p => !p.taken).map(p => ({ ...BEDS[p.bed], y: HIGH.kerb + 0.6, power: 2.6 })), ...s.crew.filter(c => !c.free).map(c => ({ ...CREW_SPOTS[c.spot], y: 1.3, power: 1.5 }))]
      .sort((a, b) => Math.hypot(a.x - this.cast.hero.x, a.z - this.cast.hero.z) - Math.hypot(b.x - this.cast.hero.x, b.z - this.cast.hero.z));
    if (s.carrying && s.hidden < 0) lit.unshift({ x: this.cast.hero.x, z: this.cast.hero.z, y: 1.1, power: 1.3 });
    this.mints.forEach((l, i) => { const p = lit[i]; l.intensity = p ? p.power * (0.85 + 0.15 * Math.sin(t * 2.2 + i)) : 0; if (p) l.position.set(p.x, p.y, p.z); });
    this.still.material.emissiveIntensity = 1.7 + 0.5 * Math.sin(t * 3.1) * Math.sin(t * 1.3);

    const p = promptOf(s), ring = this.ring.material as THREE.MeshBasicMaterial;
    ring.opacity = toward(ring.opacity, p && p.kind !== "out" ? 0.5 + 0.2 * Math.sin(t * 5) : 0, 10, Math.max(0.016, f.dt));
    if (p) this.ring.position.set(p.x, p.kind === "take" ? HIGH.kerb + 0.05 : 0.05, p.z);
    ring.color.copy(p?.kind === "hide" ? _c.set(0x9adf6a) : MINT);
    (this.doorGlow.material as THREE.ShaderMaterial).uniforms.uOpen.value = toward((this.doorGlow.material as THREE.ShaderMaterial).uniforms.uOpen.value, s.freed >= s.crew.length ? 1 : 0, 1.5, f.dt);
    (this.doorGlow.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    (this.doorGlow.material as THREE.ShaderMaterial).uniforms.uFlash.value = this.flash;

    // Glass: a figure breaking, a pane coming down.
    s.crew.forEach((c, i) => {
      if (c.free && this.wasFreed[i] === false) { this.shards.burst(CREW_SPOTS[c.spot], 0.2, 1.85, 1, this.quality === "lite" ? 50 : 130, 0.17); this.jolt = 0.6; }
      this.wasFreed[i] = c.free;
    });
    if (s.scare && s.scare.n !== this.scared) {
      this.scared = s.scare.n;
      if (s.scare.kind === "pane") this.shards.burst(s.scare, 3.4, 4.6, 0.9, this.quality === "lite" ? 36 : 90, 0.3, 8);
      this.jolt = s.scare.kind === "caught" ? 1 : s.scare.kind === "pane" ? 0.8 : 0.45;
    } else if (!s.scare) this.scared = 0;
    this.shards.update(f.dt);

    // Drops, falling where a pane is out and here and there from the bars.
    const D = this.drips, m = _m;
    D.at.forEach((q, i) => {
      const top = Math.min(roofAt(q.x), 10), slow = D.phase[i] > 1, period = slow ? 2.4 + (D.phase[i] % 3) : 0.62, k = ((t + D.phase[i] * 7.13) % period) / 0.75;
      const y = top * (1 - k * k), show = k < 1 && (slow || (i * 0.618) % 1 < 0.25 + 0.75 * s.storm.rain);
      // One falling past the lens would be a bar across the picture.
      const close = Math.abs(q.x - this.camera.position.x) + Math.abs(q.z - this.camera.position.z) < 2.2;
      m.makeScale(1, show && !close ? 0.12 + 0.5 * k : 0, 1).setPosition(q.x, Math.max(0.05, y), q.z);
      D.mesh.setMatrixAt(i, m);
    });
    D.mesh.instanceMatrix.needsUpdate = true;
    (D.mesh.material as THREE.MeshBasicMaterial).color.copy(this.glass.uniforms.uHorizon.value).lerp(_c.set(0xbfd0f0), 0.5).multiplyScalar(0.7 + this.flash * 2);
    const M = (this.motes.material as THREE.ShaderMaterial).uniforms;
    M.uTime.value = t;
    M.uColour.value.copy(this.sun.color).multiplyScalar(0.05 * this.sun.intensity * f.fx);
  }

  /* ----------------------------------------------------------- the camera -- */

  private look(s: GlasshouseState, f: GlasshouseFrame) {
    const dt = f.dt, hero = this.cast.hero, cam = this.camera, moved = hero.jumped || this.wasPhase === "caught" && s.phase === "play";
    this.wasPhase = s.phase;
    if (moved) { this.yaw = s.hero.face; this.snap = true; }
    if (f.look.yaw || f.look.pitch) this.lookedAt = f.t;
    this.yaw = wrap(this.yaw + f.look.yaw);
    this.pitch = clamp(this.pitch + f.look.pitch, -0.55, 0.6);
    const hidden = s.hidden >= 0, caught = s.phase === "caught", free = f.look.held || f.t - this.lookedAt < 1.4;
    let fov = cam.userData.fov as number ?? 58;

    if (caught) {
      // His own eyes, and hers.
      const k = f.still ? 1 : ease(clamp01(s.timer / 160)), sink = f.still ? 0 : ease(clamp01((s.timer - 1300) / 1500));
      this.eye.lerp(_a.set(hero.x, 1.62 - sink * 0.5, hero.z), this.snap ? 1 : Math.max(k, 0.3));
      this.aim.lerp(this.cast.herHead, f.still ? 1 : 0.75);
      fov = f.still ? 50 : lerp(66, 44, k);
      cam.position.copy(this.eye);
      if (!f.still) cam.position.add(_a.set(Math.sin(f.t * 71), Math.sin(f.t * 53), Math.sin(f.t * 61)).multiplyScalar(0.013 * f.shake * clamp01(1.6 - s.timer / 900)));
      cam.lookAt(this.aim);
      if (!f.still) cam.rotateZ(sink * 0.35);
      this.inFern = 0;
    } else {
      const her = Math.atan2(s.her.x - hero.x, s.her.z - hero.z), near = Math.hypot(s.her.x - hero.x, s.her.z - hero.z);
      if (hidden) {
        // In the leaves he watches her lamp, wherever it goes, unless the player looks elsewhere.
        if (!free) { this.yaw = wrap(this.yaw + wrap((near < 16 ? her : this.yaw) - this.yaw) * (1 - Math.exp(-2.6 * dt))); this.pitch = toward(this.pitch, 0, 2, dt); }
      } else if (!free && s.hero.speed > 0.4) {
        // The view swings round behind him as he walks, but not when he is walking back toward it.
        const off = wrap(s.hero.face - this.yaw);
        this.yaw = wrap(this.yaw + Math.sin(off) * (Math.cos(off) < -0.5 ? 0.25 : 1) * (s.hero.running ? 2.3 : 1.7) * dt);
        this.pitch = toward(this.pitch, 0, 0.9, dt);
      }
      this.inFern = f.still ? (hidden ? 1 : 0) : clamp01(this.inFern + (hidden ? dt : -dt) * 3.4);
      const way = _way.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), right = _right.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
      // Behind his right shoulder, or the left one where a hedge has the right; nearer where the aisle is tight.
      const height = s.hero.running ? 1.72 : 1.5, clear = (to: number, off: number) => { let d = 0.3; while (d < to && !tall(hero.x - way.x * d + right.x * off, hero.z - way.z * d + right.z * off)) d += 0.12; return d >= to ? to : Math.max(0.55, d - 0.3); };
      const onRight = clear(3.4, 0.5), onLeft = clear(3.4, -0.5);
      if (this.side > 0 ? onRight < 1.7 && onLeft > onRight + 0.8 : onLeft < 1.7 && onRight > onLeft + 0.8) this.side = -this.side;
      const room = this.side > 0 ? onRight : onLeft;
      this.arm = this.snap ? room : room < this.arm ? toward(this.arm, room, 14, dt) : toward(this.arm, room, 2.6, dt);
      // Squeezed, it goes up instead of into the back of his head.
      this.lift = toward(this.lift, clamp01((2.1 - this.arm) / 1.5) * 0.75, 6, dt);
      this.rise = this.snap ? height : toward(this.rise, height, 5, dt);
      const off = this.snap ? 0.5 * this.side : toward(cam.userData.off ?? 0.5, 0.5 * this.side, 3, dt);
      cam.userData.off = off;
      const p = this.pitch, eye = _a.set(hero.x, this.rise + this.lift + 0.32 + Math.sin(p) * this.arm * 0.8, hero.z).addScaledVector(way, -this.arm * Math.cos(p)).addScaledVector(right, off * Math.min(1, this.arm / 1.6));
      eye.y = clamp(eye.y, 0.4, 3.8);
      eye.x = clamp(eye.x, -WIDTH / 2 + 0.2, WIDTH / 2 - 0.2);
      eye.z = clamp(eye.z, -LENGTH / 2 + 0.2, LENGTH / 2 - 0.2);
      const aim = _b.set(hero.x, this.rise - 0.55 - Math.sin(p) * 1.6, hero.z).addScaledVector(way, 3.2).addScaledVector(right, off * 0.7);
      if (this.inFern > 0) {
        const k = ease(this.inFern), fern = hidden ? FERNS[s.hidden] : hero;
        eye.lerp(_d.set(fern.x, 1.28, fern.z).addScaledVector(way, -0.12), k);
        aim.lerp(_d.set(fern.x, 1.3 - Math.sin(p) * 2.4 + (near < 2.4 ? 0.12 : 0), fern.z).addScaledVector(way, 3.2), k);
        if (hidden && s.her.mode === "lean" && s.her.fern === s.hidden) aim.lerp(this.cast.herHead, clamp01((RULES.leanMs - s.her.wait) / 600));
        fov = lerp(fov, 62, k);
      }
      if (s.hero.running && !f.still) fov += 5;
      const quick = this.snap || f.still ? 1 : 1 - Math.exp(-16 * dt);
      this.eye.lerp(eye, quick);
      this.aim.lerp(aim, quick);
      if (f.intro < 1 && !f.still) {
        // Down from the ridge to his shoulder, with her lamp going about its rounds at the far end.
        const k = ease(clamp01(f.intro)), from = _d.set(-3.2, 7.2, DOOR.z - 6);
        cam.position.copy(from).lerp(this.eye, k);
        cam.lookAt(_way.set(0, 1.6, -9).lerp(this.aim, k));
      } else {
        cam.position.copy(this.eye);
        // Breath: his, quicker as she comes.
        const fear = dreadOf(s), calm = f.still ? 0 : 0.006 + 0.012 * fear;
        cam.position.y += Math.sin(f.t * (1.6 + 2.2 * fear)) * calm;
        cam.lookAt(this.aim);
        if (this.jolt > 0 && !f.still) { cam.position.x += Math.sin(f.t * 83) * 0.03 * this.jolt * f.shake; cam.position.y += Math.sin(f.t * 97) * 0.03 * this.jolt * f.shake; }
      }
      this.snap = false;
    }
    this.jolt = Math.max(0, this.jolt - dt * 1.6);
    const now = cam.userData.now ?? fov;
    cam.userData.now = f.still || this.snap ? fov : toward(now, fov, caught ? 14 : 6, dt);
    if (cam.fov !== cam.userData.now) cam.fov = cam.userData.now;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** Where a point falls on the screen. */
  mark(x: number, y: number, z: number): Mark {
    _a.set(x, y, z);
    const far = _a.distanceTo(this.camera.position);
    _b.copy(_a).applyMatrix4(this.camera.matrixWorldInverse);
    const ahead = _b.z < -0.05;
    _a.project(this.camera);
    return { x: (_a.x + 1) / 2, y: (1 - _a.y) / 2, ahead, far };
  }

  /** Where he is meant to go next, for the marker. */
  errand(s: GlasshouseState) {
    const e = errandOf(s);
    return { ...this.mark(e.x, e.kind === "sprig" ? HIGH.kerb + 1.05 : e.kind === "crew" ? 2.25 : 2.5, e.z), kind: e.kind, far: Math.hypot(e.x - s.hero.x, e.z - s.hero.z) };
  }

  snapshot() {
    return { ...this.cast.snapshot(), yaw: +this.yaw.toFixed(3), eye: this.camera.position.toArray().map(n => +n.toFixed(2)), arm: +this.arm.toFixed(2), calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, size: this.size };
  }

  dispose() {
    this.disposed = true;
    this.cast.dispose();
    this.air?.dispose();
    this.environment?.dispose();
    this.sun.shadow.map?.dispose();
    this.lamp.shadow.map?.dispose();
    this.owned.forEach(o => o.dispose());
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
const _m = new THREE.Matrix4(), _d = new THREE.Vector3(), _way = new THREE.Vector3(), _right = new THREE.Vector3();
const tall = (x: number, z: number) => "#fX".includes(kindAt(x, z));

/* ----------------------------------------------------------- the surfaces -- */

/** The glass seen from inside: the evening beyond it, bent by the water running down, and her lamp on its face. */
function evening() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSunAt: { value: new THREE.Vector3(-0.7, 0.4, -0.5) }, uSunColour: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uRain: { value: 0.4 }, uFlash: { value: 0 }, uBolt: { value: new THREE.Vector3(0, 0.4, -1) }, uLamp: { value: new THREE.Vector3(0, -50, 0) }, uLampColour: { value: new THREE.Color() } },
    side: THREE.DoubleSide,
    vertexShader: "varying vec2 vPane; varying vec3 vAt, vFace; void main() { vPane = uv; vAt = (modelMatrix * vec4(position, 1.0)).xyz; vFace = normal; gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0); }",
    fragmentShader: /* glsl */ `
uniform float uTime, uRain, uFlash;
uniform vec3 uSunAt, uSunColour, uZenith, uHorizon, uBolt, uLamp, uLampColour;
varying vec2 vPane; varying vec3 vAt, vFace;
${NOISE}
vec3 outside(vec3 d) {
  float up = max(0.0, d.y), s = max(0.0, dot(d, uSunAt));
  vec3 c = mix(uHorizon * 0.62, uZenith * 0.55, pow(up, 0.5));
  vec2 q = d.xz / (up + 0.22);
  float cloud = fbm(q * 0.9 + uTime * 0.012), wisp = fbm(q * 2.3 - uTime * 0.02);
  c *= 0.45 + 1.0 * smoothstep(0.3, 0.75, cloud * 0.7 + wisp * 0.3);
  c += uSunColour * (pow(s, 5.0) * 0.2 + pow(s, 40.0) * 0.55 * smoothstep(0.75, 0.35, cloud));
  // Lightning: the whole sky, most of all behind the stroke, and the stroke itself.
  if (uFlash > 0.001) {
    float b = max(0.0, dot(d, uBolt));
    vec2 side = normalize(vec2(uBolt.z, -uBolt.x));
    float across = dot(d.xz, side) + (n2(vec2(d.y * 9.0, uBolt.x * 40.0)) - 0.5) * 0.16 + (n2(vec2(d.y * 31.0, uBolt.z * 40.0)) - 0.5) * 0.04;
    c += vec3(0.62, 0.72, 1.0) * uFlash * (0.5 + 1.9 * pow(b, 4.0)) * (0.35 + cloud);
    c += vec3(3.0, 3.4, 4.2) * uFlash * uFlash * smoothstep(0.012, 0.0, abs(across)) * step(0.0, dot(d, uBolt)) * step(d.y, 0.62);
  }
  // The garden outside, black against it: a hill, and cypresses.
  float a = atan(d.x, d.z), tree = 0.0;
  for (int i = 0; i < 2; i++) { float k = 9.0 + float(i) * 6.0, id = floor(a * k), x = fract(a * k) - 0.5, tallness = h2(vec2(id, float(i))) * 0.34 - 0.04; tree = max(tree, tallness * (1.0 - pow(abs(x) * 2.6, 1.6))); }
  float ridge = max(0.05 + 0.05 * n2(vec2(a * 3.0, 2.0)), tree);
  return mix(uHorizon * 0.03 + vec3(0.004, 0.006, 0.008), c, smoothstep(ridge - 0.05, ridge + 0.09, d.y));
}
void main() {
  vec3 toward = normalize(vAt - cameraPosition), face = normalize(vFace);
  bool gable = vPane.x > 90.0;
  vec2 size = gable ? vec2(1.55, 1.3) : vec2(1.033, 0.95), cell = floor(vPane / size), in1 = fract(vPane / size);
  float id = h2(cell + 3.1), far = length(vAt - cameraPosition);
  // Water: slow beads that hang, and rills that run, all of it downhill.
  float down = gable ? vPane.y : -vAt.y * 1.4, fade = smoothstep(26.0, 5.0, far);
  float lane = vPane.x * 7.0, wander = n2(vec2(floor(lane) * 3.1, down * 1.7)) * 0.6;
  float rill = smoothstep(0.32, 0.0, abs(fract(lane + wander) - 0.5)) * smoothstep(0.55 - 0.35 * uRain, 0.95, n2(vec2(floor(lane + wander) * 7.7, down * 0.8 + uTime * (0.9 + id))));
  float beads = smoothstep(0.62, 0.8, n2(vec2(vPane.x * 26.0, down * 24.0 + uTime * 0.05))) * (0.4 + 0.6 * uRain);
  vec2 bend = (vec2(n2(vPane * vec2(9.0, 3.0) + uTime * 0.2), n2(vPane.yx * vec2(8.0, 4.0))) - 0.5) * 0.07 + vec2(rill - 0.3, beads) * 0.1 * fade;
  vec3 d = normalize(toward + vec3(bend.x, bend.y * 0.8, bend.x * 0.7) + (id - 0.5) * 0.05);
  vec3 c = outside(d) * (0.72 + 0.28 * id);
  // Breath on the inside of the glass, thick low down and at each pane's foot; it holds the light instead of the view.
  float mist = smoothstep(4.5, 0.4, vAt.y) * 0.62 + smoothstep(0.4, 0.0, in1.y) * 0.22 + 0.24 * n2(vPane * 1.7);
  mist = clamp(mist * (1.0 - rill * 0.75), 0.0, 0.92);
  vec3 held = mix(uHorizon, uZenith, 0.55) * 0.15 + uSunColour * (0.05 + 0.2 * pow(max(0.0, dot(toward, uSunAt)), 3.0)) + vec3(0.5, 0.58, 0.8) * uFlash * 0.75;
  c = mix(c, held, mist);
  c *= mix(0.55, 1.0, smoothstep(0.0, 0.06, in1.x) * smoothstep(1.0, 0.94, in1.x) * smoothstep(0.0, 0.06, in1.y));
  // Her lamp, on the glass: a light where there should be only dark.
  vec3 n = normalize(face + vec3(bend.x, bend.y, bend.x) * 0.5), back = reflect(toward, dot(n, toward) > 0.0 ? -n : n), to = uLamp - vAt;
  float near = length(to), glint = max(0.0, dot(back, to / near));
  c += uLampColour * (pow(glint, 160.0) * 3.0 + pow(glint, 14.0) * 0.1) / (1.0 + near * near * 0.02);
  c += uLampColour * (0.35 + rill) * 0.5 / (1.0 + near * near * 0.8);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** Paving with water standing in it. */
function wetStone(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: { uWet: { value: number }; uTime: { value: number } }) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xyz;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\nuniform float uWet, uTime; varying vec3 vAt;\n${NOISE}`)
    .replace("#include <map_fragment>", `#include <map_fragment>
  vec2 slab = vAt.xz / vec2(1.2, 0.9); slab.x += 0.5 * mod(floor(slab.y), 2.0);
  vec2 which = floor(slab), in2 = fract(slab), edge = min(in2, 1.0 - in2) * vec2(1.2, 0.9);
  float gap = 1.0 - smoothstep(0.006, 0.026, min(edge.x, edge.y));
  float low = n2(vAt.xz * 0.62 + 4.0) * 0.64 + n2(vAt.xz * 1.9) * 0.24 + h2(which) * 0.12;
  float pool = smoothstep(0.62 - 0.16 * uWet, 0.7 - 0.12 * uWet, low);
  diffuseColor.rgb *= (0.66 + 0.4 * h2(which + 9.0)) * mix(1.0, 0.22, gap) * mix(1.0, 0.42, pool);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.085, 0.03), 0.6 * smoothstep(0.55, 0.8, n2(vAt.xz * 1.1 + 30.0)) * (1.0 - pool) * (0.5 + gap));`)
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor - 0.2 * uWet, 0.045, pool * (1.0 - gap * 0.6));")
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
  // Rings where a drop has fallen in.
  vec2 cellAt = vAt.xz * 1.5, own = floor(cellAt), into = fract(cellAt) - 0.5; float beat = fract(uTime * 0.7 + h2(own)), radius = length(into + (h2(own + floor(uTime * 0.7 + h2(own))) - 0.5) * 0.4);
  float ripple = sin((radius - beat * 0.5) * 60.0) * smoothstep(0.09, 0.0, abs(radius - beat * 0.5)) * (1.0 - beat) * pool * uWet;
  normal = normalize(mix(normal, nonPerturbedNormal, pool * 0.94) + (viewMatrix * vec4(into.x, 0.0, into.y, 0.0)).xyz * ripple * 0.6);`);
}

/** Leaves that move a little, and let the low sun through from behind. */
function liveLeaf(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: GlasshouseWorld["breeze"]) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute float sway; uniform float uTime, uStir; varying vec3 vAt;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position; float gust = sin(uTime * 1.3 + position.x * 0.8 + position.z * 0.5) * 0.6 + sin(uTime * 2.7 + position.z * 2.1 + position.x) * 0.4; transformed += vec3(gust, -abs(gust) * 0.3, gust * 0.6) * sway * uStir * 0.055;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nuniform vec3 uSunAt, uGlow; varying vec3 vAt;")
    .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * uGlow * (0.12 + 0.88 * pow(max(0.0, dot(normalize(vAt - cameraPosition), uSunAt)), 3.0)) * smoothstep(0.2, 3.2, vAt.y);");
}

/** Dissolves, in a fine grain, whatever is close in front of the camera on the line to him. */
function parting(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: GlasshouseWorld["part"]) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPlace;").replace("#include <project_vertex>", "#include <project_vertex>\nvec4 placed = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n placed = instanceMatrix * placed;\n#endif\nvPlace = (modelMatrix * placed).xyz;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nuniform vec3 uHeroAt; uniform float uPeep; uniform vec2 uScreen; varying vec3 vPlace;")
    .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
  vec3 line = uHeroAt - cameraPosition, off = vPlace - cameraPosition;
  float along = clamp(dot(off, line) / max(0.01, dot(line, line)), 0.0, 1.0), gone = (1.0 - smoothstep(0.35, 0.62, length(off - line * along))) * step(along, 0.86) * (1.0 - uPeep);
  gone = max(gone, 1.0 - smoothstep(0.25, 0.75, length(off)));
  vec2 seen = (gl_FragCoord.xy / uScreen - 0.5) * vec2(uScreen.x / uScreen.y, 1.0);
  gone = max(gone, uPeep * step(length(off), 1.75) * (1.0 - smoothstep(0.2, 0.36, length(seen * vec2(0.62, 1.0)) + 0.07 * sin(vPlace.y * 23.0 + vPlace.x * 17.0))));
  if (gone > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;`);
}

/** The way out: grey rain, and the last of the light once it is time to go. */
function doorway() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uFlash: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform float uTime, uOpen, uFlash; varying vec2 vUv;
${NOISE}
void main() {
  float land = smoothstep(0.3, 0.26, vUv.y + 0.06 * n2(vec2(vUv.x * 6.0, 1.0)));
  vec3 c = mix(vec3(0.16, 0.19, 0.27), vec3(0.42, 0.4, 0.42), vUv.y * 0.6) * (0.5 + 0.7 * fbm(vUv * 2.4 + uTime * 0.03));
  c = mix(c, vec3(0.03, 0.04, 0.045), land);
  float fall = smoothstep(0.75, 1.0, n2(vec2(vUv.x * 90.0, vUv.y * 3.0 + uTime * 9.0)));
  c += vec3(0.2, 0.24, 0.32) * fall * 0.5 + vec3(0.6, 0.7, 1.0) * uFlash;
  c += vec3(0.5, 1.0, 0.82) * uOpen * (0.35 + 0.15 * sin(uTime * 3.0)) * (1.0 - 0.6 * abs(vUv.x - 0.5) * 2.0);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}
