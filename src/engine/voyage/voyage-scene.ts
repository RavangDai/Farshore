// The voyage between two islands, in real time (Babylon.js, WebGL 2).
//
// The Farshore under Kael's own sail on an open sea, wearing the marks of
// every island cleared; the island just left falling astern; the Veilstone it
// gave catching light in the prow lantern; the Wayglass needle swinging to
// the next island, which rises ahead under its own weather; the Veil standing
// pale on the horizon all round.
//
// Everything is raised from code: no model, texture or sky image is fetched,
// and no physics engine is loaded, so the arcade edition (which ships none of
// the open world's assets) carries it as one lazily loaded chunk. The film's
// timing is lib/story/voyage.ts: `render(t)` draws the frame for time `t`, so
// a skipped frame or a seek never changes what is shown.

import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Material } from "@babylonjs/core/Materials/material";
import type { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture";
import { ReflectionProbe } from "@babylonjs/core/Probes/reflectionProbe";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
// The rain is a particle system: without its scene component it is never drawn.
import "@babylonjs/core/Particles/particleSystemComponent";
import { registerWorldPlugin, shading, worldPlugin, type WorldShading } from "../world/environment/world-material-plugin.ts";
import { seaGrid } from "../world/environment/ocean.ts";
import { swell } from "../world/environment/swell.ts";
import { Kit } from "../world/environment/kit.ts";
import { glowMaterial, plainMaterial } from "../world/environment/world-materials.ts";
import { PlayerShip } from "../../world/regions/ithaca/ship-model.ts";
import { STORY_SAIL, freshShip } from "../../systems/ship/ship.ts";
import { STONE_COLOURS, lanternPoint, shipMarks } from "../../systems/ship/voyage-marks.ts";
import { Rain } from "../../campaign/fx.ts";
import type { TrialId } from "../../lib/arcade/arcade.ts";
import { VOYAGE_LAYOUT, VOYAGE_SHIP, VOYAGE_WEATHER, lightningAt, sunDirection, voyageShot, type VoyageWeather } from "../../lib/story/voyage.ts";
import { buildIsland, type Island } from "./islands.ts";
import { seeded, skyDome, veilRing } from "./sky.ts";

export type VoyageQuality = "cinematic" | "balanced";

export type VoyageOptions = {
  /** The island just cleared (astern), if any. */
  from: TrialId | null;
  /** The island ahead: its weather is the voyage's. */
  to: TrialId;
  /** Every island cleared so far: the ship wears their marks and their stones. */
  cleared: readonly TrialId[];
  quality: VoyageQuality;
};

const lin = (hex: string) => Color3.FromHexString(hex).toLinearSpace();
const arr = (c: Color3): [number, number, number] => [c.r, c.g, c.b];
/** The water's depth for the shader: open sea, everywhere. */
const DEEP = () => 30;

export class VoyageScene {
  /** Resolves once every shader is compiled and the sky has been caught for the sea's reflections. */
  readonly ready: Promise<void>;
  readonly weather: VoyageWeather;
  /** The stone that lights during the voyage (the island just cleared), if it was won. */
  readonly newStone: TrialId | null;
  private readonly canvas: HTMLCanvasElement;
  private engine: Engine | null;
  private scene: Scene | null;
  private camera: FreeCamera;
  private ship: PlayerShip;
  private islands: Island[] = [];
  private owned: { dispose(): void }[] = [];
  private bolts: Mesh[] = [];
  private rain: Rain | null = null;
  private hemi: HemisphericLight;
  private lantern: PointLight;
  private skyMaterial: PBRMaterial;
  private veilMaterial: PBRMaterial;
  private veilTexture: DynamicTexture;
  private probe: ReflectionProbe;
  private pipeline: DefaultRenderingPipeline | null = null;
  private resize: ResizeObserver;
  private unregister: () => void;
  private saved: WorldShading;
  private readonly from: TrialId | null;
  private readonly to: TrialId;
  private readonly base = { hemi: 0, haze: new Color3(), veil: new Color3(), lightning: new Color3(1, 1, 1) };
  private readonly scratch = { a: new Vector3(), b: new Vector3(), c: new Vector3() };

  constructor(host: HTMLElement, opts: VoyageOptions) {
    this.from = opts.from;
    this.to = opts.to;
    const w = (this.weather = VOYAGE_WEATHER[opts.to]);
    this.newStone = opts.from && opts.cleared.includes(opts.from) ? opts.from : null;

    const canvas = (this.canvas = document.createElement("canvas"));
    canvas.className = "fs-voyage-canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);
    let engine: Engine;
    try {
      // loseContextOnDispose: Babylon keeps the context alive after dispose() unless told otherwise, and a
      // session sails seven crossings; each would leave a live context behind until the browser gave out.
      engine = new Engine(canvas, true, { stencil: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: false, premultipliedAlpha: false, failIfMajorPerformanceCaveat: false, loseContextOnDispose: true }, false);
      if (engine.webGLVersion < 2) {
        engine.dispose();
        throw new Error("The voyage needs WebGL 2.");
      }
    } catch (error) {
      canvas.remove();
      throw error;
    }
    this.engine = engine;
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, opts.quality === "cinematic" ? 1.5 : 1));
    // The world plugin's ocean and sky surfaces, with this scene's weather in the shared shading values (put back on dispose).
    this.saved = { ...shading, wind: [...shading.wind], haze: [...shading.haze], sun: [...shading.sun], sunGlow: [...shading.sunGlow], cave: { ...shading.cave } } as WorldShading;
    this.unregister = registerWorldPlugin();
    const sunDir = sunDirection(w);
    shading.haze = arr(lin(w.haze));
    shading.sun = sunDir;
    shading.sunGlow = arr(lin(w.sun.colour).scale(Math.min(1.2, w.sun.intensity / 2.4)));
    shading.storm = w.storm;
    shading.wind = [0.3, 1, 0.5 + w.wind];
    shading.waterLevel = 0;
    shading.cave = { centre: [0, -500, 0], half: [1, 1, 1], yaw: 0, strength: 0 };

    const scene = (this.scene = new Scene(engine));
    scene.skipPointerMovePicking = true;
    const haze = lin(w.haze);
    this.base.haze.copyFrom(haze);
    scene.clearColor = new Color4(haze.r, haze.g, haze.b, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogColor = haze.clone();
    scene.fogDensity = w.fog;
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = w.exposure;
    ip.contrast = 1.12;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 1.6;
    ip.vignetteColor = new Color4(0, 0, 0, 0);

    const camera = (this.camera = new FreeCamera("voyage-camera", new Vector3(0, 6, 30), scene));
    camera.minZ = 0.25;
    camera.maxZ = 5200;
    camera.inputs.clear();
    scene.activeCamera = camera;

    const sun = new DirectionalLight("voyage-sun", new Vector3(-sunDir[0], -sunDir[1], -sunDir[2]), scene);
    sun.diffuse = lin(w.sun.colour);
    sun.specular = lin(w.sun.colour);
    sun.intensity = w.sun.intensity;
    const hemi = (this.hemi = new HemisphericLight("voyage-sky-light", new Vector3(0, 1, 0), scene));
    hemi.diffuse = lin(w.ambient.sky);
    hemi.groundColor = lin(w.ambient.ground);
    hemi.intensity = this.base.hemi = w.ambient.intensity;
    if (w.lightning) this.base.lightning = lin(w.lightning.colour);

    // The sky, and the Veil standing on the horizon all round (the seed keeps each route's clouds the same every time).
    const seed = [...opts.to].reduce((n, ch) => n * 31 + ch.charCodeAt(0), 7);
    const sky = skyDome(scene, w, seed);
    this.skyMaterial = sky.material;
    this.owned.push(sky.mesh, sky.material, sky.texture);
    const night = w.stars ? 0.45 : 1;
    this.base.veil = new Color3(0.82, 0.88, 0.97).scale(0.55 * night);
    const veil = veilRing(scene, 1500, 260, this.base.veil.clone(), seed + 1);
    this.veilMaterial = veil.material;
    this.veilTexture = veil.texture;
    this.owned.push(veil.mesh, veil.material, veil.texture);

    // The sea: a dense grid round the course and a coarse plane to the horizon, sharing one material.
    const sea = new PBRMaterial("voyage-sea", scene);
    sea.metallic = 0;
    sea.roughness = 0.07;
    sea.albedoColor = new Color3(1, 1, 1);
    sea.environmentIntensity = 1.1;
    // Opaque: on open water the ocean surface is all but solid anyway, and the rain (particles draw before
    // transparent meshes) would otherwise be painted over by the sea.
    sea.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
    sea.specularIntensity = 1.2;
    const plugin = worldPlugin(sea);
    plugin?.setSurface("ocean");
    if (plugin) plugin.tint = arr(lin(w.sea));
    this.owned.push(sea);
    const near = seaGrid("voyage-sea-near", scene, 320, opts.quality === "cinematic" ? 2 : 3, DEEP);
    const far = seaGrid("voyage-sea-far", scene, 32 * 2 * 69, 32, DEEP, 160);
    for (const m of [near, far]) {
      m.material = sea;
      m.isPickable = false;
      m.freezeWorldMatrix();
      this.owned.push(m);
    }
    // The swell moves vertices: never cull the near grid by its flat bounds.
    near.alwaysSelectAsActiveMesh = true;

    // The Farshore: Kael's sail, the marks of every island cleared, the stones in the prow.
    const mats: Material[] = [];
    const m = (name: string, hex: string, roughness: number, metallic = 0) => {
      const mat = plainMaterial(`voyage-${name}`, scene, hex, roughness, metallic);
      mats.push(mat);
      return mat;
    };
    this.ship = new PlayerShip(scene, { hull: m("hull", "#211a15", 0.62), deck: m("deck", "#7a5a3c", 0.8), wood: m("wood", "#5f4630", 0.8), bronze: m("bronze", "#a87440", 0.35, 1), rope: m("rope", "#7c6848", 0.95), linen: m("linen", "#cfc3a8", 0.9) }, new Vector3(0, 0, 0), 0, VOYAGE_SHIP.length, VOYAGE_SHIP.beam);
    this.owned.push(...mats);
    const state = freshShip();
    state.condition = 92;
    this.ship.apply(state, { marks: shipMarks(opts.cleared), sail: STORY_SAIL });
    if (this.newStone) this.ship.setStoneLight(this.newStone, 0);
    this.lantern = new PointLight("voyage-lantern", new Vector3(), scene);
    this.lantern.diffuse = lin(this.newStone ? STONE_COLOURS[this.newStone] : "#5fd6c8");
    this.lantern.range = 11;
    this.lantern.intensity = 0;

    // The islands: the one just left astern, the one ahead, each facing the course.
    const [tx, tz] = VOYAGE_LAYOUT.to;
    this.islands.push(buildIsland(scene, opts.to, tx, tz, Math.atan2(0 - tx, VOYAGE_SHIP.speed * 11 - tz), seed + 2));
    if (opts.from && opts.from !== opts.to) {
      const [fx, fz] = VOYAGE_LAYOUT.from;
      this.islands.push(buildIsland(scene, opts.from, fx, fz, Math.atan2(-fx, -fz), seed + 3));
    }

    // Lightning bolts, one per strike, hidden until it falls.
    if (w.lightning) {
      const random = seeded(seed + 4);
      const boltMat = glowMaterial("voyage-bolt", scene, lin(w.lightning.colour).scale(1.4), 6);
      boltMat.backFaceCulling = false;
      this.owned.push(boltMat);
      w.lightning.at.forEach((_, i) => {
        const kit = new Kit(scene);
        // A jagged channel from the cloud base to the sea: two crossed ribbons, so it reads from any side.
        const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
        let x = tx + (random() - 0.5) * 420, z = tz - 60 - random() * 260 + (i === 0 ? 300 : 0);
        for (let k = 0; k < 12; k++) {
          const y0 = 270 - k * 23, y1 = y0 - 23, nx = x + (random() - 0.5) * 34, nz = z + (random() - 0.5) * 20, half = 1.2 - k * 0.05;
          for (const [ox, oz] of [[half, 0], [0, half]]) {
            const n = pos.length / 3;
            pos.push(x - ox, y0, z - oz, x + ox, y0, z + oz, nx - ox, y1, nz - oz, nx + ox, y1, nz + oz);
            for (let v = 0; v < 4; v++) nrm.push(oz ? 1 : 0, 0, ox ? 1 : 0);
            uv.push(0, 0, 1, 0, 0, 1, 1, 1);
            idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
          }
          x = nx;
          z = nz;
        }
        kit.raw(boltMat, Vector3.Zero(), {}, pos, nrm, uv, idx);
        const meshes = kit.build(`voyage-bolt-${i}`);
        for (const mesh of meshes) {
          mesh.isVisible = false;
          mesh.applyFog = false;
          this.owned.push(mesh);
        }
        this.bolts.push(...meshes);
      });
    }
    if (w.rain > 0) this.rain = new Rain(scene, opts.quality === "cinematic" ? 2600 : 1300);

    // The sea reflects the sky, the Veil and the islands: caught once, when everything is ready.
    const probe = (this.probe = new ReflectionProbe("voyage-sky-probe", opts.quality === "cinematic" ? 256 : 128, scene, true));
    probe.position = new Vector3(0, 4, 0);
    probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    const caught = [sky.mesh, veil.mesh, ...this.islands.flatMap(i => i.meshes)];
    probe.renderList?.push(...caught);
    // Only what the probe does not draw reflects it (the sea and the ship): a material that sampled the
    // cube while being drawn into it would be a feedback loop, which WebGL refuses.
    const own = new Set(caught.map(mesh => mesh.material));
    for (const material of scene.materials) {
      if (material instanceof PBRMaterial && !own.has(material)) {
        material.reflectionTexture = probe.cubeTexture;
        material.environmentIntensity = material === sea ? 1.1 : 0.85;
      }
    }

    if (opts.quality === "cinematic") {
      const pipeline = (this.pipeline = new DefaultRenderingPipeline("voyage-post", true, scene, [camera]));
      pipeline.samples = 4;
      pipeline.bloomEnabled = true;
      pipeline.bloomThreshold = 0.8;
      pipeline.bloomWeight = 0.3;
      pipeline.bloomKernel = 48;
      pipeline.bloomScale = 0.5;
      pipeline.fxaaEnabled = false;
    }

    this.resize = new ResizeObserver(() => this.engine?.resize());
    this.resize.observe(host);
    // The lightning is hidden until it strikes: compile it now, so the first strike does not stall the film.
    const hidden = this.bolts[0] ? [this.bolts[0].material!.forceCompilationAsync(this.bolts[0])] : [];
    this.ready = Promise.all([scene.whenReadyAsync(), ...hidden]).then(() => {
      // Catch the sky now that its shader is compiled, so the sea never reflects an empty probe.
      this.probe.cubeTexture.resetRefreshCounter();
    });
  }

  /** Draws the voyage at `t` seconds. */
  render(t: number) {
    const scene = this.scene, engine = this.engine;
    if (!scene || !engine) return;
    const w = this.weather;
    const shot = voyageShot(t, !!this.newStone);
    const time = (shading.time = 37 + t);
    const z = shot.shipZ;

    // She rides the same swell the sea draws: heave, pitch and roll from four points round her.
    const s = w.storm;
    const h = swell(0, z, time, s), bow = swell(0, z + 6, time, s), stern = swell(0, z - 6, time, s), port = swell(-2, z, time, s), star = swell(2, z, time, s);
    const root = this.ship.root;
    root.position.set(0, h * 0.9 - 0.15, z);
    const pitch = Math.max(-0.14, Math.min(0.14, Math.atan2(stern - bow, 12) * 0.9));
    root.rotation.set(pitch, 0, Math.atan2(port - star, 4) * 0.7 - w.wind * 0.05 + Math.sin(t * 0.9) * 0.02);

    // The camera: the timeline's point in the ship's frame. It follows her heave always, and her pitch and roll
    // mostly on the close shot of the lantern, so the stone stays in frame even in a storm.
    const close = Math.min(1, Math.max(0, (t - 3.3) / 0.6)) * Math.min(1, Math.max(0, (7.0 - t) / 0.6));
    const follow = 0.25 + 0.65 * close;
    const { a, b, c } = this.scratch;
    const [px, py, pz] = shot.camera.pos, [qx, qy, qz] = shot.camera.target;
    const drift = Math.sin(t * 0.7) * 0.05;
    a.set(px + drift, py + root.position.y, z + pz);
    Vector3.LerpToRef(a, this.ship.world(px + drift, py, pz), follow, a);
    b.set(qx, qy + root.position.y, z + qz);
    const far = Math.hypot(qx, qz) > 40;
    if (!far) Vector3.LerpToRef(b, this.ship.world(qx, qy, qz), follow, b);
    this.camera.position.copyFrom(a);
    this.camera.setTarget(b);
    this.camera.fov = shot.camera.fov;

    // The lantern: the new stone catches, its light spills on the bow; the needle swings to the island ahead.
    const [lx, ly, lz] = lanternPoint(VOYAGE_SHIP.length, VOYAGE_SHIP.deck);
    this.lantern.position.copyFrom(this.ship.world(lx, ly - 0.2, lz));
    const flicker = 1 + Math.sin(t * 17) * 0.04 + Math.sin(t * 7.3) * 0.03;
    if (this.newStone) this.ship.setStoneLight(this.newStone, shot.stone * flicker);
    this.lantern.intensity = (0.35 + shot.stone * 2.6) * flicker;
    if (this.ship.needle) {
      const [fx, fz] = VOYAGE_LAYOUT.from, [tx, tz] = VOYAGE_LAYOUT.to;
      const back = Math.atan2(fx, fz - z), ahead = Math.atan2(tx, tz - z);
      let turn = ahead - back;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      this.ship.needle.rotation.y = (this.from ? back : ahead) + (this.from ? turn * shot.needle : 0) + Math.sin(t * 2.3) * 0.03 * (1 - shot.needle);
    }

    // The weather: lightning lights the sky, the Veil and the fog for a moment; the rain follows the camera; the Veil drifts.
    const flash = lightningAt(w, t);
    this.hemi.intensity = this.base.hemi + flash * 2.6;
    Color3.LerpToRef(this.base.haze, this.base.lightning, flash * 0.35, scene.fogColor);
    scene.clearColor.set(scene.fogColor.r, scene.fogColor.g, scene.fogColor.b, 1);
    this.skyMaterial.albedoColor.set(1 + flash * 1.6, 1 + flash * 1.6, 1 + flash * 1.6);
    this.base.veil.scaleToRef(1 + flash * 1.5, this.veilMaterial.albedoColor);
    this.veilTexture.uOffset = t * 0.004;
    if (this.bolts.length && w.lightning) {
      const strikes = w.lightning.at;
      const perBolt = this.bolts.length / strikes.length;
      strikes.forEach((at, i) => {
        const on = (t >= at && t < at + 0.12) || (t >= at + 0.14 && t < at + 0.26);
        for (let k = 0; k < perBolt; k++) this.bolts[i * perBolt + k].isVisible = on;
      });
    }
    c.copyFrom(this.camera.position);
    this.rain?.update(c, w.rain);
    // The film's clock drives this frame, not Babylon's render loop: bracket it as the loop would, so the
    // engine measures the frame's time (the rain falls by it) and counts the frame.
    engine.beginFrame();
    scene.render();
    engine.endFrame();
  }

  /** Frees the GPU, the canvas and the shared shading values. Safe to call twice. */
  dispose() {
    if (!this.engine) return;
    this.resize.disconnect();
    this.rain?.dispose();
    this.rain = null;
    for (const island of this.islands) island.dispose();
    this.islands = [];
    this.ship.dispose();
    this.pipeline?.dispose();
    this.pipeline = null;
    for (const o of this.owned) o.dispose();
    this.owned = [];
    this.probe.dispose();
    this.scene?.dispose();
    this.scene = null;
    this.engine?.dispose();
    this.engine = null;
    this.canvas.remove();
    this.unregister();
    Object.assign(shading, this.saved);
  }
}
