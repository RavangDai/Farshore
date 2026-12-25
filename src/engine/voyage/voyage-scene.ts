// The voyage between two islands, in real time (Babylon.js, WebGL 2), M4.5.
//
// The Farshore under Kael's sail on a Gerstner sea: her planked hull riding the
// same waves the water draws (pitch, roll and heave from twelve points under
// her), sixteen oars pulling with their rowers, Kael walking forward to the
// prow lantern where the new Veilstone lights, reading the Wayglass as its
// needle turns, the island just cleared falling astern and the next one rising
// ahead under its own weather.
//
// What it is built from: the ship, sail and islands are generated in code
// (src/engine/ships, ./islands) and dressed with CC0 scans and textures from
// public/assets/voyage (scripts/build-voyage-assets.mjs, all Poly Haven CC0);
// Kael and the crew are the game's own rigged characters with the motion
// library. No physics engine is loaded. The film's timing is
// lib/story/voyage.ts: `render(t)` draws the frame for time `t`, so a skipped
// frame or a seek never changes what is shown.
//
// Nothing is shown until everything has loaded and compiled (`ready`); if any
// part fails, `ready` rejects and the game shows the painted film instead:
// the ship and islands never fall back to placeholders.

import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Material } from "@babylonjs/core/Materials/material";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/instancedMesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture";
import { ReflectionProbe } from "@babylonjs/core/Probes/reflectionProbe";
import { CubeMapToSphericalPolynomialTools } from "@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial";
import "@babylonjs/core/Materials/Textures/baseTexture.polynomial";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { ColorCurves } from "@babylonjs/core/Materials/colorCurves";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { DepthOfFieldEffectBlurLevel } from "@babylonjs/core/PostProcesses/depthOfFieldEffect";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
import "@babylonjs/core/Rendering/depthRendererSceneComponent";
// The rain is a particle system: without its scene component it is never drawn.
import "@babylonjs/core/Particles/particleSystemComponent";
import { registerWorldPlugin, shading, type WorldShading } from "../world/environment/world-material-plugin.ts";
import { Kit } from "../world/environment/kit.ts";
import { glowMaterial } from "../world/environment/world-materials.ts";
import { fetchBytes, loadContainer } from "../world/assets/asset-manager.ts";
import { CastWardrobe } from "./cast.ts";
import { mergeByMaterial, shareSkeleton } from "../world/assets/shared-skeleton.ts";
import { Rain } from "../../campaign/fx.ts";
import { STONE_COLOURS, STORY_ORDER, shipMarks } from "../../systems/ship/voyage-marks.ts";
import { FARSHORE, lanternAt } from "../../systems/ship/farshore-layout.ts";
import type { TrialId } from "../../lib/arcade/arcade.ts";
import { VOYAGE_BEATS, VOYAGE_SHIP, VOYAGE_SHOTS, apparentWind, crossingScript, routeWeather, lightningAt, strokePeriod, sunDirection, voyageActionTime, voyageDuration, voyageRoute, voyageShot, voyageWarmupTimes, type VoyageEmitter, type VoyageRoute, type VoyageWeather } from "../../lib/story/voyage.ts";
import { directKael, shotIndex, trackAt, type CrossingScript, type TrackName } from "../../lib/story/director.ts";
import { SLAM_SAMPLES, SLAM_STEP, bowSlam, cameraFeel, gustAt, gustPatches, type CameraFeel } from "../../lib/story/voyage-motion.ts";
import { VOYAGE_ROOT, VOYAGE_CHARACTERS, GALE_DECK, GALE_KAEL, GALE_LAND, GALE_ROWERS, GALE_SHORE, GALE_SHORE_SIZE, galeRowers, galeHands } from "../../lib/story/voyage-assets.ts";
import { surfAnchors } from "./ocean/surf.ts";
import { bladeAt, kaelAt, lastOarCatch, oarAt, seatStroke } from "../../lib/story/voyage-deck.ts";
import { crossingDirection } from "../../lib/story/crossing-direction.ts";
import { FarshoreShip, PropKit } from "../ships/farshore-ship.ts";
import { loadShipTextures, type ShipTextures } from "../ships/ship-materials.ts";
import { buildOcean, type Ocean } from "./ocean/ocean.ts";
import { GALE_WAVES, WAVES, floatShip, pitchAt, seaState, waterHeight, type Float, type SeaState } from "./ocean/gerstner.ts";
import { Spray } from "./ocean/spray.ts";
import { Crew, KaelOnShip } from "./crew.ts";
import { buildIsland, type Island } from "./islands/islands.ts";
import { GlowKit, RockKit } from "./islands/kit.ts";
import { GroundLibrary } from "./islands/terrain.ts";
import { voyageBudget, type TierBudget, type VoyageTier } from "../../lib/story/voyage-quality.ts";
import { seeded, skyDome, veilRing } from "./sky.ts";
import { SunShafts, bounce, occlusion, softShadows } from "./effects.ts";
import { seaMirror } from "./ocean/mirror.ts";
import { SkyCloudPlugin, cloudState, disposeClouds, shadeUnderClouds, sunThrough, type CloudState } from "./clouds.ts";
import { Air, SMOKE_PUFFS, type AirState } from "./particles.ts";
import { FoliageKit } from "./islands/foliage.ts";
import { CrossingDressing } from "./crossing-dressing.ts";

export type VoyageQuality = "cinematic" | "balanced";

export type VoyageOptions = {
  /** The island just cleared (astern), if any. */
  from: TrialId | null;
  /** The island ahead: its weather is the voyage's. */
  to: TrialId;
  /** Every island cleared so far: the ship wears their marks and their stones. */
  cleared: readonly TrialId[];
  quality: VoyageQuality;
  /** The voyage's own tier (quality.ts); defaults from `quality`. */
  tier?: VoyageTier;
  /** Called as each part of the build finishes, so the film can tell a slow build from a stuck one. */
  onProgress?: () => void;
};

export type VoyageStats = { tier: VoyageTier; triangles: number; meshes: number; spray: number; loadMs: number };

const lin = (hex: string) => Color3.FromHexString(hex).toLinearSpace();
const arr = (c: Color3): [number, number, number] => [c.r, c.g, c.b];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const EMITTERS: Record<VoyageEmitter, readonly [number, number, number]> = {
  bow: [0, 3.55, 9.6],
  mast: [0, 3.4, FARSHORE.mast.z],
  stern: [0, 2.5, -8.0],
  "port-oar": [-5, 0.6, 0],
  "starboard-oar": [5, 0.6, 0],
};

export class VoyageScene {
  /** Resolves once every model, texture and shader is in and the sky has been caught for the reflections; rejects if any is missing. */
  readonly ready: Promise<void>;
  readonly weather: VoyageWeather;
  readonly tier: VoyageTier;
  readonly duration: number;
  /** The stone that lights during the voyage (the island just cleared), if it was won. */
  readonly newStone: TrialId | null;
  private readonly budget: TierBudget;
  private readonly route: VoyageRoute;
  /** This crossing's director's script, if it has one. */
  private readonly script: CrossingScript | null;
  private readonly sea: SeaState;
  private readonly canvas: HTMLCanvasElement;
  private engine: Engine | null;
  private scene: Scene | null;
  private camera: FreeCamera;
  private ocean: Ocean;
  private ship: FarshoreShip | null = null;
  private kael: KaelOnShip | null = null;
  private crew: Crew | null = null;
  private dressing: CrossingDressing | null = null;
  private spray: Spray | null = null;
  /** The air: wind streaks, spindrift, mist, the Veilstone's sparks, rain splashes (particles.ts). */
  private air: Air | null = null;
  private airState: AirState | null = null;
  private islands: Island[] = [];
  private glows: GlowKit | null = null;
  private rocks: RockKit | null = null;
  private props: PropKit | null = null;
  private ground: GroundLibrary | null = null;
  private textures: ShipTextures | null = null;
  private owned: { dispose(): void }[] = [];
  private bolts: Mesh[] = [];
  /** Where each strike leaves the cloud (its bolt's top), for the flash inside the deck. */
  private strikes: Vector3[] = [];
  private clouds: CloudState | null = null;
  /** The cloud deck's height, m: lower in a storm (where the lightning leaves it). */
  private get cloudBase() {
    return 900 - 480 * this.weather.storm;
  }
  private birds: { mesh: AbstractMesh; r: number; h: number; speed: number; phase: number }[] = [];
  private rain: Rain | null = null;
  private sun: DirectionalLight;
  private hemi: HemisphericLight;
  private lantern: PointLight;
  private faceKey: PointLight | null = null;
  private faceRim: PointLight | null = null;
  private shadows: ShadowGenerator | null = null;
  private deckFill: PointLight | null = null;
  private shafts: SunShafts | null = null;
  private ssao: { dispose(): void } | null = null;
  private gi: { dispose(): void } | null = null;
  private mirror: { dispose(): void } | null = null;
  private skyMaterial: PBRMaterial;
  private veilMaterial: PBRMaterial;
  private veilTexture: DynamicTexture;
  private probe: ReflectionProbe | null = null;
  private pipeline: DefaultRenderingPipeline | null = null;
  private resize: ResizeObserver;
  private saved: WorldShading;
  private built = false;
  private loadMs = 0;
  private readonly abort = new AbortController();
  private readonly from: TrialId | null;
  private readonly to: TrialId;
  private readonly base = { hemi: 0, sun: 0, haze: new Color3(), veil: new Color3(), lightning: new Color3(1, 1, 1), air: new Color3() };
  private readonly scratch = {
    a: new Vector3(), b: new Vector3(), c: new Vector3(), m: new Matrix(), float: { heave: 0, pitch: 0, roll: 0 } as Float,
    // The camera feel: its own frame (forward, right, up), the pitch history the bow's slam reads, the result.
    fwd: new Vector3(), right: new Vector3(), up: new Vector3(), pitches: new Array<number>(SLAM_SAMPLES).fill(0),
    feel: { right: 0, up: 0, forward: 0, yaw: 0, pitch: 0, roll: 0 } as CameraFeel,
  };

  constructor(host: HTMLElement, opts: VoyageOptions) {
    this.duration = voyageDuration(opts.to);
    this.from = opts.from;
    this.to = opts.to;
    const w = (this.weather = routeWeather(opts.to));
    this.tier = opts.tier ?? (opts.quality === "cinematic" ? "cinematic" : "medium");
    const B = (this.budget = voyageBudget(this.tier, opts.to));
    this.route = voyageRoute(opts.to);
    this.script = crossingScript(opts.to);
    // The same table the sea is drawn with (the Gale's is its own wind sea).
    this.sea = seaState(w.storm, this.route.side, opts.to === "aeolus" ? GALE_WAVES : WAVES);
    this.newStone = opts.from && opts.cleared.includes(opts.from) ? opts.from : null;

    const canvas = (this.canvas = document.createElement("canvas"));
    canvas.className = "fs-voyage-canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);
    let engine: Engine;
    try {
      // loseContextOnDispose: Babylon keeps the context alive after dispose() unless told otherwise, and a
      // session sails seven crossings; each would leave a live context behind until the browser gave out.
      // canvasTabIndex: Babylon makes its canvas a tab stop; this one takes no input, and Tab should reach Skip first.
      engine = new Engine(canvas, B.msaa > 1, { stencil: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: false, premultipliedAlpha: false, failIfMajorPerformanceCaveat: false, loseContextOnDispose: true, canvasTabIndex: -1 }, false);
      if (engine.webGLVersion < 2) {
        engine.dispose();
        throw new Error("The voyage needs WebGL 2.");
      }
    } catch (error) {
      canvas.remove();
      throw error;
    }
    this.engine = engine;
    engine.setHardwareScalingLevel(1 / (Math.min(window.devicePixelRatio || 1, B.dpr) * (B.renderScale ?? 1)));

    // The sky dome's shading comes from the world plugin (the sun's glow, the haze at the horizon), with this
    // route's weather in the shared values (put back on dispose).
    this.saved = { ...shading, wind: [...shading.wind], haze: [...shading.haze], sun: [...shading.sun], sunGlow: [...shading.sunGlow], cave: { ...shading.cave } } as WorldShading;
    const sunDir = sunDirection(w);
    shading.haze = arr(lin(w.haze));
    shading.sun = sunDir;
    // The sun's disc and halo in the sky (and so in the sea's reflection), hidden as the cloud closes over.
    // With the cloud deck the sky draws its own sun (clouds.ts), and this wide wash of light is only a trace of it.
    shading.sunGlow = arr(this.sunDisc().scale(B.clouds > 0 ? 0.22 : 1));
    shading.storm = w.storm;
    shading.wind = [0.3, 1, 0.5 + w.wind];
    shading.waterLevel = 0;
    shading.cave = { centre: [0, -500, 0], half: [1, 1, 1], yaw: 0, strength: 0 };

    const scene = (this.scene = new Scene(engine));
    scene.skipPointerMovePicking = true;
    scene.autoClear = true;
    const haze = lin(w.haze);
    this.base.haze.copyFrom(haze);
    scene.clearColor = new Color4(haze.r, haze.g, haze.b, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogColor = haze.clone();
    scene.fogDensity = w.fog;
    this.grade(scene, w);

    const camera = (this.camera = new FreeCamera("voyage-camera", new Vector3(0, 6, 30), scene));
    camera.minZ = 0.08;
    camera.maxZ = 5600;
    camera.inputs.clear();
    scene.activeCamera = camera;

    const sun = (this.sun = new DirectionalLight("voyage-sun", new Vector3(-sunDir[0], -sunDir[1], -sunDir[2]), scene));
    sun.diffuse = lin(w.sun.colour);
    sun.specular = lin(w.sun.colour);
    sun.intensity = this.base.sun = w.sun.intensity;
    const hemi = (this.hemi = new HemisphericLight("voyage-sky-light", new Vector3(0, 1, 0), scene));
    hemi.diffuse = lin(w.ambient.sky);
    hemi.groundColor = lin(w.ambient.ground);
    hemi.intensity = this.base.hemi = w.ambient.intensity;
    if (w.lightning) this.base.lightning = lin(w.lightning.colour);
    // The prow lantern: warm against the cold sea, brighter as the new stone catches.
    this.lantern = new PointLight("voyage-lantern", new Vector3(), scene);
    this.lantern.diffuse = Color3.Lerp(lin("#ffd5a0"), lin(this.newStone ? STONE_COLOURS[this.newStone] : "#ffb766"), 0.22);
    this.lantern.range = 9;
    this.lantern.intensity = 0;

    // The sky (its plugin is the only one registered: no other material carries the open world's shader).
    const seed = [...opts.to].reduce((n, ch) => n * 31 + ch.charCodeAt(0), 7);
    const unregister = registerWorldPlugin();
    const sky = skyDome(scene, w, seed);
    unregister();
    this.skyMaterial = sky.material;
    this.owned.push(sky.mesh, sky.material, sky.texture);
    const night = w.stars ? 0.45 : 1;
    this.base.veil = new Color3(0.82, 0.88, 0.97).scale((0.19 + 0.25 * w.storm) * night);
    const veil = veilRing(scene, 1500, 260, this.base.veil.clone(), seed + 1);
    this.veilMaterial = veil.material;
    this.veilTexture = veil.texture;
    this.owned.push(veil.mesh, veil.material, veil.texture);
    const below = this.seaBelow(scene, w);

    // The sea.
    const ocean = (this.ocean = buildOcean(scene, B.ocean, w.storm, B.displace, opts.to === "aeolus"));
    ocean.plugin.mirror = this.route.side;
    ocean.plugin.deep = lin(w.sea);
    ocean.plugin.shallow = lin(w.shallow);
    // The glow through backlit crests: between the shallows' colour and the sea's, warmed by the sun.
    ocean.plugin.scatter = Color3.Lerp(lin(w.shallow), lin(w.sea), 0.4).multiply(lin(w.sun.colour)).scale(0.3);
    ocean.plugin.sun = [sunDir[0], sunDir[1], sunDir[2], w.sun.intensity];
    // A strong sun would burn its road on the water to a white sheet.
    ocean.material.directIntensity = 2.6 / Math.max(2.6, w.sun.intensity);
    ocean.plugin.horizon = lin(w.sky[1]);
    ocean.plugin.zenith = lin(w.sky[0]);
    // A clear calm sea is a mirror; cloud and wind roughen it into a broad sheen.
    ocean.material.roughness = (ocean.material.roughness ?? 0.15) + 0.055 * smoothCover(w.clouds);
    // Under an overcast sky there is no sun's road: the sea shows the sky's light (its reflection, and the
    // sky light, which also carries the lightning). PBR lights its highlights with the light's diffuse
    // colour, so the only way to take the sun's glare off the water alone is to exclude it.
    if (smoothCover(w.clouds) > 0.5) sun.excludedMeshes.push(ocean.mesh);
    this.owned.push(ocean);

    this.resize = new ResizeObserver(() => this.engine?.resize());
    this.resize.observe(host);
    this.ready = this.build(opts, [sky.mesh, veil.mesh, below], seed);
    // A failed load is the caller's to handle (the painted film); never an unhandled rejection here.
    this.ready.catch(() => undefined);
  }

  /** The colour of the sun (or moon) in this sky, linear: dimmer as the cloud closes over. */
  private sunDisc() {
    const w = this.weather;
    return lin(w.sun.colour).scale(Math.min(1.2, w.sun.intensity / 2.4) * (1 - 0.85 * smoothCover(w.clouds)));
  }

  /**
   * The lower half of the world as the reflections see it: water, deep below and paler toward the horizon.
   * A steep wave face reflects a direction below the horizon; without this the probe has nothing there and
   * the face comes out black. Drawn only into the probe (hidden under the opaque sea in the picture).
   */
  private seaBelow(scene: Scene, w: VoyageWeather) {
    const rings = 6, segs = 32, R = 900;
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= rings; i++) {
      const e = -0.02 - (i / rings) * (Math.PI / 2 - 0.02);
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        pos.push(Math.cos(a) * Math.cos(e) * R, Math.sin(e) * R, Math.sin(a) * Math.cos(e) * R);
      }
    }
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < segs; j++) {
        const a = i * (segs + 1) + j, b = a + 1, c = a + segs + 1, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    const mesh = new Mesh("voyage-sea-below", scene);
    mesh.setVerticesData("position", pos);
    mesh.setIndices(idx);
    const m = new StandardMaterial("voyage-sea-below", scene);
    m.disableLighting = true;
    // The water a wave's back shows: the sea's colour, lifted toward the haze it fades into.
    m.emissiveColor = Color3.Lerp(lin(w.sea), lin(w.haze), 0.35);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.fogEnabled = false;
    mesh.material = m;
    mesh.infiniteDistance = true;
    mesh.isPickable = false;
    mesh.applyFog = false;
    // In the probe only: off the main camera's layers (a probe given a render list ignores layer masks).
    mesh.layerMask = 0x10000000;
    this.owned.push(mesh, m);
    return mesh;
  }

  /** The route's grade: filmic tone, exposure, the tint the frame leans to, its saturation and contrast. */
  private grade(scene: Scene, w: VoyageWeather) {
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = w.exposure;
    ip.contrast = w.grade.contrast;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 1.5;
    ip.vignetteColor = new Color4(0, 0, 0, 0);
    const curves = new ColorCurves();
    const tint = Color3.FromHexString(w.grade.tint);
    const hsv = tint.toHSV();
    curves.globalHue = hsv.r;
    curves.globalDensity = Math.min(60, hsv.g * 160);
    curves.globalSaturation = (w.grade.saturation - 1) * 100;
    ip.colorCurves = curves;
    ip.colorCurvesEnabled = true;
  }

  /** Loads and builds everything that comes from files, then compiles and catches the sky. */
  private async build(opts: VoyageOptions, caught: AbstractMesh[], seed: number) {
    const started = performance.now();
    const scene = this.scene!, B = this.budget, w = this.weather, signal = this.abort.signal;
    const rockFile = this.tier === "medium" ? "voyage-rocks-balanced.glb" : "voyage-rocks.glb";
    const [standardHero, sailorUrl, motionUrl, foregroundUrl] = VOYAGE_CHARACTERS;
    const isGale = opts.to === "aeolus";
    const heroUrl = isGale ? GALE_KAEL : standardHero;
    // Leaving the Gale Reaches she looks back at the same headland she sailed to (its own coast and field).
    const galeAstern = !isGale && opts.from === "aeolus";
    const galeFiles = isGale ? [GALE_LAND, GALE_DECK, ...galeRowers(this.tier), ...(B.hands ? galeHands(this.tier) : [])] : galeAstern ? [GALE_LAND] : [];
    const [textures, wardrobe, propBytes, rockBytes, heroBytes, sailorBytes, motionBytes, foregroundBytes, galeBytes, shoreField] = await Promise.all([
      loadShipTextures(scene, signal),
      isGale ? CastWardrobe.load(scene, signal) : null,
      fetchBytes(`${VOYAGE_ROOT}/voyage-props.glb`, undefined, signal),
      fetchBytes(`${VOYAGE_ROOT}/${rockFile}`, undefined, signal),
      fetchBytes(heroUrl, undefined, signal),
      isGale ? null : fetchBytes(sailorUrl, undefined, signal),
      fetchBytes(motionUrl, undefined, signal),
      !isGale && B.ship === "high" ? fetchBytes(foregroundUrl, undefined, signal) : null,
      Promise.all(galeFiles.map(url => fetchBytes(url, undefined, signal))),
      (isGale || galeAstern) && this.tier !== "low" ? fetchBytes(GALE_SHORE, undefined, signal) : null,
    ]);
    if (!this.scene) throw new Error("disposed");
    opts.onProgress?.();
    this.textures = textures;
    if (wardrobe) this.owned.push(wardrobe);
    const [propC, rockC, heroC, sailorC, motionC, foregroundC, galeContainers] = await Promise.all([
      loadContainer(propBytes, scene, "voyage-props.glb"),
      loadContainer(rockBytes, scene, rockFile),
      loadContainer(heroBytes, scene, heroUrl.split("/").pop()!),
      sailorBytes ? loadContainer(sailorBytes, scene, "sailor-lod1.glb") : null,
      loadContainer(motionBytes, scene, "farshore-motion.glb"),
      foregroundBytes ? loadContainer(foregroundBytes, scene, "sailor.glb") : null,
      Promise.all(galeBytes.map((bytes, i) => loadContainer(bytes, scene, galeFiles[i].split("/").pop()!))),
    ]);
    if (!this.scene) {
      for (const container of [propC, rockC, heroC, sailorC, motionC, foregroundC, ...galeContainers]) container?.dispose();
      throw new Error("disposed");
    }
    const [galeLand, galeDeck, ...galeCrew] = galeContainers;
    this.owned.push(...galeContainers);
    this.props = new PropKit(propC, scene);
    this.rocks = new RockKit(rockC);
    if (!this.rocks.count) throw new Error("The voyage's rock scans did not load.");

    // The Farshore, wearing the marks of every island cleared, braced to the route's wind.
    const ship = (this.ship = new FarshoreShip(scene, textures, { marks: shipMarks(opts.cleared), detail: B.ship, surface: B.surface, side: this.route.side, wet: Math.max(w.rain, w.storm * 0.6), props: this.props }));
    galeDeck?.addAllToScene();
    for (const node of galeDeck?.rootNodes ?? []) node.parent = ship.root;
    const fittings = galeDeck?.meshes.filter(mesh => mesh.getTotalVertices() > 0) ?? [];
    const kitWood = galeDeck?.materials.find(material => material.name === "Gale kit oak");
    if (kitWood instanceof PBRMaterial) {
      kitWood.albedoTexture = textures.timber.albedo;
      kitWood.albedoColor.set(.65, .57, .48);
      kitWood.bumpTexture = textures.timber.normal;
    }
    const kitRope = galeDeck?.materials.find(material => material.name === "Gale kit line");
    if (kitRope instanceof PBRMaterial) kitRope.albedoColor.set(.13, .089, .053);
    for (const mesh of fittings) {
      mesh.isPickable = false;
      mesh.receiveShadows = true;
    }
    for (const id of opts.cleared) ship.setStoneLight(id, id === this.newStone ? 0 : 1);
    // The ring has turned the new stone's socket to his hand (with no new stone, the last one won).
    const turnTo = this.newStone ?? opts.cleared[opts.cleared.length - 1];
    if (turnTo) ship.turnRing(STORY_ORDER.indexOf(turnTo));

    // Kael and the crew (one skeleton and one mesh per material each).
    wardrobe?.dress(heroC);
    shareSkeleton(heroC);
    mergeByMaterial(heroC);
    if (sailorC) {
      shareSkeleton(sailorC);
      mergeByMaterial(sailorC);
    }
    if (foregroundC) {
      shareSkeleton(foregroundC);
      mergeByMaterial(foregroundC);
    }
    for (const model of galeCrew) {
      wardrobe?.dress(model);
      shareSkeleton(model);
      mergeByMaterial(model);
    }
    this.kael = new KaelOnShip(scene, heroC, motionC, motionBytes, ship, B.coat);
    const cast = isGale ? { rowers: galeCrew.slice(0, GALE_ROWERS.length), hands: galeCrew.slice(GALE_ROWERS.length) } : null;
    this.crew = new Crew(scene, sailorC, foregroundC, motionC, motionBytes, ship, B.rowers, B.hands, this.route.side, cast);
    motionC.dispose();
    this.faceKey = this.portraitLight(scene, "warm-key", "#ffe0bb");
    this.faceRim = this.portraitLight(scene, "sky-rim", w.ambient.sky);
    if (galeCrew.length) {
      this.deckFill = this.portraitLight(scene, "gale-deck-skylight", "#b5c6d4");
      this.deckFill.range = 12;
      this.deckFill.includedOnlyMeshes = this.crew.meshes();
    }
    this.dressing = new CrossingDressing(scene, ship.materials, {
      petals: opts.from === "lotus",
      wrecks: opts.to === "calypso" || opts.from === "calypso",
      detail: B.islands,
    });
    this.owned.push(this.dressing);

    // The islands: the one just left astern, the one ahead, each facing the course.
    this.glows = new GlowKit(scene);
    this.ground = new GroundLibrary(scene, signal, B.displace > 0);
    const foliage = B.foliage > 0 ? new FoliageKit(scene) : null;
    if (foliage) this.owned.push(foliage);
    const env = { scene, ground: this.ground, rocks: this.rocks, glow: this.glows, ship: ship.materials, detail: B.islands, displace: B.displace, foliage, foliageDensity: B.foliage, wind: w.wind };
    const builds = [buildIsland({ ...env, galeLand: isGale ? galeLand : undefined }, opts.to, this.route.toIsland, [0, VOYAGE_SHIP.speed * 8])];
    if (opts.from && opts.from !== opts.to) builds.push(buildIsland({ ...env, galeLand: galeAstern ? galeLand : undefined }, opts.from, this.route.fromIsland, [0, 30]));
    this.islands = await Promise.all(builds);
    if (!this.scene) throw new Error("disposed");
    opts.onProgress?.();
    this.islands.forEach((island, i) => {
      this.ocean.plugin.islands[i] = island.surf;
      if (island.hole) this.ocean.plugin.hole = island.hole;
    });
    // The Gale's coast is drawn from its distance field, so that island gets no round ring of surf.
    const gale = isGale ? 0 : 1, galeFacing = isGale ? [0, VOYAGE_SHIP.speed * 8] as const : [0, 30] as const;
    if (shoreField) {
      const { position, rotation } = this.islands[gale].root;
      this.ocean.plugin.setShoreline(shoreField, position.x, position.z, rotation.y);
      this.ocean.plugin.islands[gale] = [position.x, position.z, 0, 0];
    }

    // White water, rain, lightning and birds.
    const tint = lin(w.ambient.sky).scale(0.6).add(lin(w.sun.colour).scale(0.35 * Math.min(1, w.sun.intensity / 2)));
    // Room for a scripted sea breaking over her, on top of the oars and the bow (the density stays the tier's).
    this.spray = new Spray(scene, Math.round(B.spray * (this.script?.bursts.length ? 1.7 : 1)), tint);
    this.owned.push(this.spray);
    if (w.rain > 0) this.rain = new Rain(scene, B.rain);
    this.lightning(scene, w, seed);
    if (w.birds) this.flock(scene, seed);

    // Shadows from the sun on the deck, the crew and the water round her; with cascades, the islands' too.
    // The moving sky: a procedural cloud deck over the painted one, and (HIGH and up) the shade it throws on the
    // sea, the islands and the ship, through the sun's light only (clouds.ts).
    if (B.clouds > 0) {
      const sunUp = w.sun.elevation > 0 ? 1 : 0;
      const cover = w.clouds;
      const [ax, , az] = apparentWind(w, this.route.side);
      const speed = 6 + 22 * w.wind, len = Math.hypot(ax, az) || 1;
      const lit = lin(w.sun.colour).scale(Math.min(1.6, 0.5 * w.sun.intensity) * (1 - 0.45 * smoothCover(cover))).add(lin(w.ambient.sky).scale(0.8 * w.ambient.intensity));
      // The Gale front is a heavier lid than a plain overcast, torn open beyond the headland she makes for.
      const dark = lin(w.cloudColour).scale((0.3 + 0.25 * w.ambient.intensity) * (isGale ? 0.68 : 1));
      const ahead = this.islands[0].root.position, far = Math.hypot(ahead.x, ahead.z) || 1, up = 0.43;
      const [sx, sy, sz] = sunDirection(w);
      this.clouds = cloudState(scene, seed + 21, {
        scale: 2600,
        height: this.cloudBase,
        cover,
        drift: [(ax / len) * speed, (az / len) * speed],
        sun: [sx, sy, sz, sunUp],
        // The sun a little larger than life, the moon larger still.
        disc: [...arr(this.sunDisc()), w.stars ? 0.016 : 0.0115],
        lit: [lit.r, lit.g, lit.b, 0.85 + 0.1 * cover],
        dark: [dark.r, dark.g, dark.b],
        shade: B.clouds > 1 ? 0.6 * sunUp * (1 - Math.min(1, Math.max(0, (cover - 0.7) / 0.25))) : 0,
        break: isGale ? [(ahead.x / far) * Math.cos(up), Math.sin(up), (ahead.z / far) * Math.cos(up), 1] : undefined,
      });
      new SkyCloudPlugin(this.skyMaterial);
      // On every route of the tier, even where the strength is 0 (an overcast sky): the same shaders on every
      // crossing, so the second crossing finds them in the browser's shader cache.
      if (B.clouds > 1) shadeUnderClouds(scene.materials);
    }
    if (B.particles > 0) {
      // The swell breaking on the Gale headland, along the coast that faces her.
      const coast = shoreField ? this.islands[gale].root : null;
      const surf = coast
        ? surfAnchors(shoreField!, GALE_SHORE_SIZE, [coast.position.x, coast.position.z, Math.cos(coast.rotation.y), Math.sin(coast.rotation.y)], galeFacing, 12, 31)
        : [];
      const smoke = this.islands.flatMap(island => island.fires);
      this.air = new Air(scene, B.particles, surf.length * (Math.round(26 * B.particles) + Math.round(7 * Math.max(0.6, B.particles))) + smoke.length * Math.round(SMOKE_PUFFS * B.particles));
      const airLight = lin(w.sun.colour).scale(0.3 * w.sun.intensity * (1 - 0.5 * smoothCover(w.clouds))).add(lin(w.ambient.sky).scale(0.6 * w.ambient.intensity));
      this.airState = {
        t: 0, time: 0, water: (x, zz) => waterHeight(this.sea, x, zz, this.airState?.time ?? 0),
        wind: apparentWind(w, this.route.side), speed: VOYAGE_SHIP.speed, shipZ: 0,
        storm: w.storm, rain: w.rain, mist: w.mist, gust: 0,
        light: airLight, lantern: new Vector3(), stone: this.newStone ? lin(STONE_COLOURS[this.newStone]) : null, ignite: VOYAGE_BEATS.ignite,
        surf,
        smoke,
      };
      this.base.air = airLight.clone();
    }
    const aboard = [...ship.allMeshes(), ...fittings, ...this.kael.meshes, ...this.crew.meshes()];
    // The Gale's overcast is a second, soft source from her other side: without it her deck and crew, in the
    // sail's shade, fall to black.
    if (isGale) {
      const fill = new DirectionalLight("voyage-gale-fill", new Vector3(-0.5 * this.route.side, -0.64, 0.58), scene);
      fill.diffuse = lin("#c6d5e4");
      fill.specular = lin("#8ea4ba");
      fill.intensity = 1.05;
      fill.includedOnlyMeshes = aboard;
      for (const m of aboard) if (m.material instanceof PBRMaterial) m.material.maxSimultaneousLights = 6;
    }
    const ashore = this.islands.flatMap(i => i.meshes());
    const crewMeshes = new Set(this.crew.meshes());
    if (B.shadows > 0) {
      // The Gale cliffs already carry baked crevice shading. Reserve distant casters for the beacon buildings.
      const farCasters = !isGale ? ashore : ashore.filter(m => /^Gale (?:beacon|dressed stone|oxide slate)/.test(m.material?.name ?? ""));
      // Eyes, brows and lashes cast nothing anyone could see.
      // The cast's hair cards, trims and fittings are too fine to read in the sun's shadow (and hair is half a
      // rower's triangles): only Kael's cast theirs.
      const casters = aboard.filter(m => {
        const name = m.material?.name ?? "";
        return !/(?:MI_Eyes|^brow-|lash)/.test(name) && !(crewMeshes.has(m) && /^cast-(?:hair|trim|metal)/.test(name));
      });
      // Her far end is 10 m past her middle: seen from under 25 m, nobody aboard reaches the second cascade.
      this.shadows = softShadows(this.sun, B, casters, B.cascades > 0 ? farCasters : [], {
        meshes: new Set<AbstractMesh>([...crewMeshes, ...this.kael.meshes]),
        distant: () => Vector3.DistanceSquared(this.camera.globalPosition, ship.root.position) > 25 * 25,
      });
      // An overcast sun throws soft shade, not black.
      if (isGale) this.shadows.setDarkness(0.28);
      // The sea takes her shadow and the islands' at every tier (with a cheaper filter: ocean.ts prepareDefines).
      this.ocean.mesh.receiveShadows = true;
    }

    // The sea's mirror: the ship, the crew, Kael and the islands standing on the water (set before anything compiles).
    if (B.mirror > 0) {
      // The stand-ins are unlit: the colour the sun (through the cloud) and the sky light a typical face with.
      const light = lin(w.sun.colour).scale(0.2 * w.sun.intensity * (1 - 0.6 * smoothCover(w.clouds))).add(lin(w.ambient.sky).scale(0.45 * w.ambient.intensity));
      const hers = lin(w.sun.colour).scale(0.09 * w.sun.intensity * (1 - 0.6 * smoothCover(w.clouds))).add(lin(w.ambient.sky).scale(0.2 * w.ambient.intensity));
      const mirror = seaMirror(scene, B.mirror, [...ship.allMeshes(), ...ashore], light, { meshes: new Set(ship.allMeshes()), light: hers });
      this.mirror = mirror;
      this.ocean.plugin.mirrorTexture = mirror.texture;
      // A storm's sea is broken water: it mirrors less, and more broken up.
      this.ocean.plugin.mirrorStrength = 0.75 * (1 - 0.8 * w.storm);
      this.ocean.plugin.mirrorDistortion = 0.02 + 0.03 * w.storm;
      this.ocean.material.markAsDirty(1);
    }

    // The sun's light thrown back off the deck, the hull and the sail onto everything aboard.
    // On every route of the tier, weak where the sun is (the same shaders on every crossing; see the clouds).
    if (B.gi) {
      const receivers = new Set<Material>();
      for (const m of aboard) if (m.material) receivers.add(m.material);
      // The light comes off her planking (hull, paint, decks, timbers). The light's map draws a clone of each
      // material; the cargo's instanced scans, the painted sail and the petal marks never become ready there
      // (their clones are never given a shader in that pass), and would hold the whole scene unready.
      const M = ship.materials, wood = new Set<Material>([M.hull, M.paint, M.deck, M.timber, M.dark]);
      const sources = ship.allMeshes().filter(m => m.getClassName() === "Mesh" && !!m.material && wood.has(m.material));
      this.gi = bounce(scene, this.sun, sources, receivers, Math.min(1.2, w.sun.intensity / 2.4) * (1 - 0.7 * smoothCover(w.clouds)));
    }

    // Post-processing runs in the order it is made: occlusion and the sun's shafts in linear light, before
    // the bloom, the depth of field and the grade.
    if (B.ssao) this.ssao = occlusion(scene, this.camera, B.msaa);
    const geometryBuffer = scene.geometryBufferRenderer?.getGBuffer();
    // Nor does the occlusion buffer need the crew's hair.
    if (geometryBuffer) geometryBuffer.renderList = aboard.filter(m => m.material && !m.material.needAlphaBlendingForMesh(m) && !(crewMeshes.has(m) && /^cast-hair/.test(m.material.name)));
    const sunInSky = smoothCover(w.clouds) < 0.5 && w.sun.elevation > -1;
    const flare = B.flares && w.sun.elevation > 25 && !w.stars && w.clouds < 0.55;
    if (sunInSky && (B.godRays || flare)) {
      const blockers = [...ship.allMeshes().filter(m => /sail|hull|castle/i.test(m.name)), ...this.kael.meshes, ...ashore.filter(m => m instanceof Mesh)];
      this.shafts = new SunShafts(scene, this.camera, {
        dir: sunDirection(w), colour: lin(w.sun.colour), shafts: w.shafts, rays: B.godRays && w.shafts > 0, flare,
        // The air's and the spray's quads are not solid: they must not hide the sun from its rays.
        excluded: [...caught, ...[this.air?.soft.mesh, this.air?.glow.mesh, this.air?.rings.mesh, this.spray?.mesh].filter((m): m is Mesh => !!m)], blockers,
      });
    }

    if (B.bloom || B.dof || B.fxaa || B.msaa > 1) {
      const pipeline = (this.pipeline = new DefaultRenderingPipeline("voyage-post", true, scene, [this.camera]));
      pipeline.samples = B.msaa;
      pipeline.fxaaEnabled = B.fxaa;
      pipeline.bloomEnabled = B.bloom;
      // Restrained: only the lantern, the stones, the lightning and the sun's glints bloom.
      pipeline.bloomThreshold = 0.9;
      pipeline.bloomWeight = 0.14;
      pipeline.bloomKernel = 36;
      pipeline.bloomScale = 0.5;
      pipeline.depthOfFieldEnabled = B.dof;
      if (B.dof) {
        pipeline.depthOfFieldBlurLevel = DepthOfFieldEffectBlurLevel.Low;
        // Only the ship and nearby water cross the focus plane. Clear depth already places the
        // distant islands and sky on the far side of it, without drawing the islands a second time.
        scene.enableDepthRenderer(this.camera).getDepthMap().renderList = [...aboard, this.ocean.mesh];
      }
      pipeline.imageProcessingEnabled = true;
    }

    // The sea and the ship reflect the sky, the Veil and the island silhouettes, caught once.
    // Half-float: the sun's disc and the lightning stay brighter than white in the reflections. Linear when the
    // post-processing applies the grade (the materials then write linear light), gamma when they grade themselves.
    const linear = scene.imageProcessingConfiguration.applyByPostProcess;
    const probe = (this.probe = new ReflectionProbe("voyage-sky-probe", B.probe, scene, true, true, linear));
    probe.position = new Vector3(0, 6, 0);
    probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    const reflected = [...caught, ...this.islands.flatMap(i => i.meshes().filter(m => m instanceof Mesh))];
    probe.renderList?.push(...reflected);
    // A material the probe draws must not sample the probe (a feedback loop WebGL refuses).
    const own = new Set(reflected.map(m => m.material));
    // Under a clear sky the sun does the work and the sky only fills; an overcast is all sky.
    const skyFill = 0.8 * (0.85 + 0.15 * smoothCover(w.clouds));
    for (const material of scene.materials) {
      if (material instanceof PBRMaterial && !own.has(material)) {
        material.reflectionTexture = probe.cubeTexture;
        if (material !== this.ocean.material) material.environmentIntensity = Math.min(material.environmentIntensity, skyFill);
      }
    }

    // Compile every shader now (lightning and hidden things included) so the film never stalls on a first use.
    // First a sweep: one frame of every shot, without waiting, so every pass (the shadow cascades, the
    // mirror, the bounce light, the occlusion buffer) asks for every variant it will need at once. The browser
    // compiles them side by side; asked for shot by shot, they would compile in turn (seconds on a cold cache).
    const preRoll = voyageWarmupTimes(opts.to);
    for (const at of preRoll) this.render(at);
    const hidden = this.bolts.map(b => b.material!.forceCompilationAsync(b));
    await Promise.all([scene.whenReadyAsync(), ...hidden]);
    if (!this.scene) throw new Error("disposed");
    opts.onProgress?.();
    // Catch the sky again now every material is ready, then take its spherical harmonics: the diffuse light
    // the sky and the sea throw on everything (a render target computes none by itself, so without this the
    // ship's shadowed sides go black).
    probe.cubeTexture.resetRefreshCounter();
    this.render(0);
    const harmonics = await CubeMapToSphericalPolynomialTools.ConvertCubeMapTextureToSphericalPolynomial(probe.cubeTexture);
    if (!this.scene) throw new Error("disposed");
    if (harmonics) probe.cubeTexture.sphericalPolynomial = harmonics;
    // The probe never renders again, so what it caught can light what it caught: the islands take the sky's
    // light too now (sampling it while it rendered would have been a feedback loop).
    for (const material of own) if (material instanceof PBRMaterial && !material.unlit) material.reflectionTexture = probe.cubeTexture;
    // That changes those materials' shaders: compile them again now, rocks out of shot included, or the first
    // frame and the reveal (when the far side of an island comes into view) would stall on it.
    await scene.whenReadyAsync();
    if (!this.scene) throw new Error("disposed");
    opts.onProgress?.();
    // Pre-roll: draw the first frames of every shot (and either side of the beats) and hold each until every
    // shader it asked for has compiled. What a camera brings into view can need a variant the frame at t = 0
    // did not (an instanced rock drawn alone or in a batch, a light reaching a mesh), and Babylon hot-swaps
    // shaders: the mesh reports ready on its old one while the new one compiles, so only the engine knows.
    // End at zero so the first frame displayed is the opening composition.
    const engine = scene.getEngine();
    for (const at of preRoll) this.render(at);
    for (const at of preRoll) {
      for (let i = 0; i < 400; i++) {
        this.render(at);
        if (engine.areAllEffectsReady() && scene.isReady()) break;
        await new Promise(resolve => setTimeout(resolve, 16));
        if (!this.scene) throw new Error("disposed");
      }
      opts.onProgress?.();
    }
    // The GPU is still behind on all those frames: the film's first ones would queue after them and stall.
    await gpuIdle(engine as Engine);
    if (!this.scene) throw new Error("disposed");
    this.built = true;
    this.loadMs = performance.now() - started;
  }

  /** Lightning bolts, one per strike, hidden until it falls. */
  private lightning(scene: Scene, w: VoyageWeather, seed: number) {
    if (!w.lightning) return;
    const random = seeded(seed + 4);
    const boltMat = glowMaterial("voyage-bolt", scene, lin(w.lightning.colour).scale(1.4), 6);
    boltMat.backFaceCulling = false;
    this.owned.push(boltMat);
    const [tx, tz] = this.route.toIsland;
    w.lightning.at.forEach((_, i) => {
      const kit = new Kit(scene);
      // A jagged channel from the cloud base to the sea, forking twice on the way down: two crossed ribbons per
      // segment, so it reads from any side. Its top is where the deck flashes from inside.
      const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
      const top = this.cloudBase, step = top / 12;
      const segment = (x: number, y0: number, z: number, nx: number, y1: number, nz: number, half: number) => {
        for (const [ox, oz] of [[half, 0], [0, half]]) {
          const n = pos.length / 3;
          pos.push(x - ox, y0, z - oz, x + ox, y0, z + oz, nx - ox, y1, nz - oz, nx + ox, y1, nz + oz);
          for (let v = 0; v < 4; v++) nrm.push(oz ? 1 : 0, 0, ox ? 1 : 0);
          uv.push(0, 0, 1, 0, 0, 1, 1, 1);
          idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
        }
      };
      let x = tx + (random() - 0.5) * 420, z = tz - 60 - random() * 260 + (i === 0 ? 300 : 0);
      this.strikes[i] = new Vector3(x, top, z);
      const forks = [2 + Math.floor(random() * 2), 5 + Math.floor(random() * 2)];
      for (let k = 0; k < 12; k++) {
        const y0 = top - k * step, y1 = y0 - step, nx = x + (random() - 0.5) * step * 1.5, nz = z + (random() - 0.5) * step * 0.9, half = 1.2 - k * 0.05;
        segment(x, y0, z, nx, y1, nz, half);
        if (forks.includes(k)) {
          // A branch: thinner, leaning away, dying out before the sea.
          let bx = nx, by = y1, bz = nz;
          const lean = (random() < 0.5 ? -1 : 1) * (0.6 + random() * 0.6);
          for (let b = 0; b < 5; b++) {
            const ex = bx + lean * step * (0.7 + random() * 0.5), ey = by - step * (0.55 + random() * 0.3), ez = bz + (random() - 0.5) * step * 0.8;
            segment(bx, by, bz, ex, ey, ez, 0.7 - b * 0.12);
            bx = ex;
            by = ey;
            bz = ez;
          }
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

  /** Seabirds wheeling over the island ahead: a few dark wings, beating. */
  private flock(scene: Scene, seed: number) {
    const random = seeded(seed + 9);
    const m = new StandardMaterial("voyage-bird", scene);
    m.diffuseColor = new Color3(0.08, 0.08, 0.09);
    m.specularColor = Color3.Black();
    m.backFaceCulling = false;
    this.owned.push(m);
    const bird = new Mesh("voyage-bird", scene);
    bird.setVerticesData("position", [-1.1, 0.3, -0.1, 0, 0, 0.25, 0, 0, -0.25, 1.1, 0.3, -0.1]);
    bird.setVerticesData("normal", [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
    bird.setIndices([0, 1, 2, 1, 3, 2]);
    bird.material = m;
    bird.position.y = -1e4;
    this.owned.push(bird);
    const n = this.budget.islands ? 9 : 5;
    for (let i = 0; i < n; i++) {
      const inst = bird.createInstance(`voyage-bird-${i}`);
      inst.scaling.setAll(0.9 + random() * 0.6);
      this.owned.push(inst);
      this.birds.push({ mesh: inst, r: 40 + random() * 90, h: 25 + random() * 45, speed: 0.15 + random() * 0.15, phase: random() * Math.PI * 2 });
    }
  }

  /** What the harness and the dev hook report: triangles drawn and meshes, the spray in the air, the load. */
  stats(): VoyageStats {
    const scene = this.scene;
    let triangles = 0;
    const active = scene?.getActiveMeshes();
    for (let i = 0; active && i < active.length; i++) {
      const m = active.data[i];
      if (!m) continue;
      const tris = (m.getTotalIndices?.() ?? 0) / 3;
      triangles += tris;
    }
    return { tier: this.tier, triangles: Math.round(triangles), meshes: scene?.getActiveMeshes().length ?? 0, spray: this.spray?.live ?? 0, loadMs: Math.round(this.loadMs) };
  }

  private portraitLight(scene: Scene, name: string, color: string) {
    const light = new PointLight(`crossing-${name}`, new Vector3(), scene);
    light.diffuse = lin(color);
    light.range = 4;
    light.radius = 0.32;
    light.intensity = 0.001;
    light.includedOnlyMeshes = this.kael!.rig.meshes;
    for (const mesh of light.includedOnlyMeshes) {
      if (mesh.material instanceof PBRMaterial) mesh.material.maxSimultaneousLights = 5;
    }
    return light;
  }

  soundPosition(emitter: VoyageEmitter) {
    if (!this.ship) return { pan: 0, distance: 0 };
    const delta = this.ship.world(...EMITTERS[emitter], this.scratch.c).subtractInPlace(this.camera.position);
    const length = delta.length();
    return {
      pan: Math.max(-0.82, Math.min(0.82, Vector3.Dot(this.scratch.right, delta) / Math.max(1.5, length))),
      distance: Math.min(1, Math.max(0, (length - 1.6) / 29)),
    };
  }

  /** Draws the voyage at `t` seconds. */
  render(t: number) {
    const scene = this.scene, engine = this.engine, ship = this.ship;
    if (!scene || !engine) return;
    const w = this.weather, route = this.route, side = route.side;
    const shot = voyageShot(t, !!this.newStone, route);
    const action = voyageActionTime(t, route.to);
    const time = 37 + t;
    const z = shot.shipZ;
    const flash = lightningAt(w, t);
    const period = strokePeriod(w);

    // She rides the sea the water draws: heave, pitch and roll from twelve points under her, and heels to the wind.
    const float = floatShip(this.sea, 0, z, time, VOYAGE_SHIP.length, VOYAGE_SHIP.beam, this.scratch.float);
    const script = this.script, cue = (name: TrackName, at = t) => (script ? trackAt(script, name, at) : 0);
    // A scripted sea drives her bow down and lets her lift clear.
    const pitch = Math.max(-0.12, Math.min(0.12, float.pitch)) + cue("wave.dip");
    // The gust that is on her: the squalls that come over the water, and a scripted one's cue.
    const blow = Math.max(cue("wind.gust"), gustAt(t, w.wind) * (script ? 0.45 : 1));
    const roll = Math.max(-0.16, Math.min(0.16, float.roll + side * (w.wind * 0.05 + blow * 0.016)));
    const wind = apparentWind(w, side), windward = Math.hypot(wind[0], wind[2]);
    gustPatches(t, w.wind, wind[0] / windward, wind[2] / windward, z, VOYAGE_SHIP.speed, this.ocean.plugin.gusts);
    this.ocean.plugin.time = time;
    this.ocean.plugin.ship.z = z;
    this.ocean.plugin.ship.heave = float.heave - 0.08;
    this.ocean.plugin.ship.pitch = pitch;
    this.ocean.plugin.ship.roll = roll;
    if (ship) {
      const root = ship.root;
      root.position.set(0, float.heave - 0.08, z);
      root.rotation.set(pitch, 0, roll);
      root.computeWorldMatrix(true);
      // The oars: all sixteen on one stroke (so every rower's hands stay on his own handle).
      for (const s of [-1, 1]) for (let k = 0; k < FARSHORE.oars.count; k++) ship.setOar(k, s, oarAt(seatStroke(t, period, k)));
      this.ripples(t, period);
      const gust = cue("wind.gust");
      ship.update(t, { strength: w.wind, side, gust: blow }, pitch, roll);
      ship.forestay.isVisible = !script?.shots[shotIndex(script, t)].clearBow;
      // The new stone catches in the lantern; its light spills on the bow and on his face.
      const [lx, ly, lz] = lanternAt();
      this.lantern.position.copyFrom(ship.world(lx, ly - 0.15, lz + 0.05, this.scratch.c));
      const flicker = 1 + Math.sin(t * 17) * 0.04 + Math.sin(t * 7.3) * 0.03;
      if (this.newStone) ship.setStoneLight(this.newStone, shot.stone * flicker);
      this.lantern.intensity = (0.58 + shot.stone * 1.45) * flicker;
      // Kael, and the needle swinging from the island astern to the one ahead.
      const [fx, fz] = route.fromIsland, [tx, tz] = route.toIsland;
      const back = Math.atan2(fx, fz - z), ahead = Math.atan2(tx, tz - z);
      const needle = (this.from ? back + wrap(ahead - back) * shot.needle : ahead) + Math.sin(t * 2.3) * 0.04 * (1 - shot.needle);
      const direction = crossingDirection(this.to);
      const walk = kaelAt(action, side, z, route.fromIsland, w.lightning?.at ?? [], w.storm, direction.action);
      const deck = script ? directKael(script, t, walk) : walk;
      const stone = this.newStone ? STORY_ORDER.indexOf(this.newStone) : -1;
      // His breath and blinks run on the film's clock, so a slowed action never freezes him.
      this.kael?.update(t, deck, ship, stone, needle, wind, roll, pitch);
      const point = cue("lookout.point");
      this.crew?.update(t, period, ship, Math.max(w.storm * 0.65, flash), script ? { point, gust, toward: [tx, 30, tz] } : undefined);
      if (this.deckFill) {
        // A scripted shot hangs its own fill; otherwise the deck's skylight stays aft.
        const fill = script?.shots[shotIndex(script, t)].fill;
        if (fill) ship.world(...fill.at, this.deckFill.position);
        else ship.world(.72, 5.5, -3.8, this.deckFill.position);
        this.deckFill.intensity = fill ? fill.intensity : shot.camera.shot === 1 ? 1.50 : .18;
      }
      const portrait = shot.camera.shot === 2 || shot.camera.shot === 3;
      if (this.faceKey && this.faceRim) {
        ship.world(deck.x - 1, deck.y + 1.78, deck.z + 0.82, this.faceKey.position);
        ship.world(deck.x + 0.84, deck.y + 1.96, deck.z - 0.74, this.faceRim.position);
        this.faceKey.intensity = (portrait ? direction.key : 0.10) * flicker + cue("light.key");
        this.faceRim.intensity = (portrait ? direction.rim : 0.12) + cue("light.rim");
      }
      for (const island of this.islands) island.update(t, (x, zz) => waterHeight(this.sea, x, zz, time));
      this.dressing?.update(t, (x, zz) => waterHeight(this.sea, x, zz, time), side);
    }

    // The camera: the timeline's point in the ship's frame. It always follows her heave and drift, and her
    // pitch and roll only as much as the shot asks (the close shots stay on his face); the horizon stays level.
    const { a, b } = this.scratch;
    // A scripted shot aims at where Kael's head is now he is posed.
    const cam = script && ship && this.kael ? voyageShot(t, !!this.newStone, route, { "kael-head": this.kael.headOnShip(ship) }).camera : shot.camera;
    scene.imageProcessingConfiguration.exposure = w.exposure * (1 + cue("light.exposure"));
    const [px, py, pz] = cam.pos, [qx, qy, qz] = cam.target;
    const heave = ship ? ship.root.position.y : 0;
    const drift = Math.sin(t * 0.7) * 0.03;
    a.set(px + drift, py + heave, z + pz);
    if (ship) Vector3.LerpToRef(a, ship.world(px + drift, py, pz, this.scratch.c), cam.follow, a);
    b.set(qx, qy + heave, z + qz);
    if (ship && Math.hypot(qx, qz) < 40) Vector3.LerpToRef(b, ship.world(qx, qy, qz, this.scratch.c), cam.follow, b);
    // Its feel (voyage-motion.ts): a handheld drift, the bow's slam and the thunder, in the camera's own frame. The
    // target moves with it, so the aim is kept, and the turns come after the aim.
    const { fwd, right, up, pitches } = this.scratch;
    for (let k = 0; k < SLAM_SAMPLES; k++) {
      const at = t - k * SLAM_STEP;
      pitches[k] = k === 0 ? pitch : Math.max(-0.12, Math.min(0.12, pitchAt(this.sea, z - k * SLAM_STEP * VOYAGE_SHIP.speed, 37 + at, VOYAGE_SHIP.length, VOYAGE_SHIP.beam))) + cue("wave.dip", at);
    }
    const slam = Math.max(bowSlam(pitches, w.storm), cue("camera.shake"));
    const feel = cameraFeel(t, VOYAGE_SHOTS[cam.shot].name, { storm: w.storm, strikes: w.lightning?.at ?? [], slam }, this.scratch.feel);
    b.subtractToRef(a, fwd).normalize();
    Vector3.CrossToRef(Vector3.UpReadOnly, fwd, right);
    right.normalize();
    Vector3.CrossToRef(fwd, right, up);
    for (const v of [a, b]) {
      v.addInPlaceFromFloats(right.x * feel.right + up.x * feel.up, right.y * feel.right + up.y * feel.up, right.z * feel.right + up.z * feel.up);
    }
    a.addInPlaceFromFloats(fwd.x * feel.forward, fwd.y * feel.forward, fwd.z * feel.forward);
    // Never below the water where the camera stands.
    const floor = waterHeight(this.sea, a.x, a.z, time) + 0.35;
    if (a.y < floor) a.y = floor;
    this.camera.position.copyFrom(a);
    this.camera.setTarget(b);
    this.camera.rotation.x += feel.pitch;
    this.camera.rotation.y += feel.yaw;
    this.camera.rotation.z = feel.roll;
    const shipMatrix = ship?.root.getWorldMatrix();
    // Face the current shot's camera even on the first frame after a seek.
    if (shipMatrix && this.spray) {
      this.spray.update({
        t, period, oars: FARSHORE.oars.count, speed: VOYAGE_SHIP.speed, storm: w.storm,
        plunge: Math.max(0, pitch * 8), bursts: script?.bursts, water: (x, zz, at) => waterHeight(this.sea, x, zz, 37 + at),
      }, shipMatrix, this.camera, this.budget.spray / 400);
    }
    // The air moves past the camera where it now stands.
    if (this.air && this.airState) {
      const st = this.airState;
      st.t = action;
      st.time = time;
      st.shipZ = z;
      st.gust = blow;
      // The sparks and motes leave the new stone in its socket on the ring (the lantern's light is inside its glass).
      if (this.newStone && ship) ship.socketWorld(STORY_ORDER.indexOf(this.newStone), st.lantern);
      else st.lantern.copyFrom(this.lantern.position);
      this.base.air.scaleToRef(1 + flash * 2.2, st.light);
      this.air.update(st, this.camera, shipMatrix);
    }
    this.camera.fov = cam.fov;
    if (this.pipeline?.depthOfFieldEnabled) {
      const dof = this.pipeline.depthOfField;
      dof.focusDistance = cam.focus * 1000;
      dof.focalLength = 50 + 85 * cam.aperture;
      dof.fStop = cam.aperture > 0.01 ? 1.6 / cam.aperture : 32;
    }

    // The cloud deck drifts; lightning lights it from inside, round the strike.
    if (this.clouds) {
      this.clouds.time = time;
      const f = this.clouds.flash;
      f[3] = flash;
      const strikes = w.lightning?.at ?? [];
      for (let i = strikes.length - 1; i >= 0; i--) {
        if (t < strikes[i] || !this.strikes[i]) continue;
        this.strikes[i].subtractToRef(this.camera.position, this.scratch.c).normalize();
        f[0] = this.scratch.c.x;
        f[1] = this.scratch.c.y;
        f[2] = this.scratch.c.z;
        break;
      }
    }
    // The weather: lightning lights the sky, the sea, the Veil and everything on deck for a moment.
    this.hemi.intensity = this.base.hemi + flash * 2.6;
    this.sun.intensity = this.base.sun + flash * 1.4;
    Color3.LerpToRef(this.base.haze, this.base.lightning, flash * 0.35, scene.fogColor);
    scene.clearColor.set(scene.fogColor.r, scene.fogColor.g, scene.fogColor.b, 1);
    this.skyMaterial.albedoColor.set(1 + flash * 1.6, 1 + flash * 1.6, 1 + flash * 1.6);
    this.base.veil.scaleToRef(1 + flash * 1.5, this.veilMaterial.albedoColor);
    // Never exactly 0 (see windRibbons in islands.ts): the warm-up must compile the shader the film uses.
    this.veilTexture.uOffset = 0.001 + t * 0.004;
    if (this.bolts.length && w.lightning) {
      const strikes = w.lightning.at;
      const perBolt = this.bolts.length / strikes.length;
      strikes.forEach((at, i) => {
        const on = (t >= at && t < at + 0.12) || (t >= at + 0.14 && t < at + 0.26);
        for (let k = 0; k < perBolt; k++) this.bolts[i * perBolt + k].isVisible = on;
      });
    }
    if (this.birds.length) {
      const [tx, tz] = route.toIsland;
      for (const q of this.birds) {
        const ang = q.phase + t * q.speed;
        q.mesh.position.set(tx + Math.sin(ang) * q.r, q.h + Math.sin(t * 0.7 + q.phase) * 4, tz + Math.cos(ang) * q.r * 0.7);
        q.mesh.rotation.set(0, ang + Math.PI / 2, Math.sin(t * 9 + q.phase) * 0.55);
      }
    }
    if (this.shadows && !this.budget.cascades) this.sun.position.set(-this.sun.direction.x * 60, -this.sun.direction.y * 60 + heave, z - this.sun.direction.z * 60);
    if (this.shafts) {
      const eye = this.camera.position;
      this.shafts.update(this.camera, this.clouds ? sunThrough(this.clouds, eye.x, eye.y, eye.z) : 1);
    }
    this.rain?.update(this.camera.position, w.rain);
    // The film's clock drives this frame, not Babylon's render loop: bracket it as the loop would, so the
    // engine measures the frame's time (the rain falls by it) and counts the frame.
    engine.beginFrame();
    scene.render();
    engine.endFrame();
  }

  /** The oar rings on the water: each blade's last catch, where the water was when it bit. */
  private ripples(t: number, period: number) {
    const ship = this.ship!;
    const R = this.ocean.plugin.ripples;
    const pose = oarAt(0.04);
    let i = 0;
    for (const s of [-1, 1])
      for (let k = 0; k < FARSHORE.oars.count; k++, i++) {
        const age = t - lastOarCatch(t, period, k);
        const b = bladeAt(k, s, pose);
        const p = ship.world(b[0], 0, b[2] - VOYAGE_SHIP.speed * age, this.scratch.c);
        R[i * 4] = p.x;
        R[i * 4 + 1] = p.z;
        R[i * 4 + 2] = age;
        R[i * 4 + 3] = Math.max(0, Math.min(1, (period - age) * 4));
      }
  }

  /** Frees the GPU, the canvas and the shared shading values. Safe to call twice. */
  dispose() {
    if (!this.engine) return;
    this.abort.abort();
    this.resize.disconnect();
    this.rain?.dispose();
    this.rain = null;
    for (const island of this.islands) island.dispose();
    this.islands = [];
    this.kael?.dispose();
    this.crew?.dispose();
    this.ship?.dispose();
    this.props?.dispose();
    this.rocks?.dispose();
    this.glows?.dispose();
    this.ground?.dispose();
    if (this.textures) for (const set of Object.values(this.textures)) for (const tex of Object.values(set)) (tex as { dispose(): void }).dispose();
    this.pipeline?.dispose();
    this.pipeline = null;
    this.shafts?.dispose();
    this.air?.dispose();
    this.air = null;
    if (this.scene) disposeClouds(this.scene);
    this.clouds = null;
    this.ssao?.dispose();
    this.gi?.dispose();
    this.mirror?.dispose();
    this.shafts = this.ssao = this.gi = this.mirror = null;
    this.shadows?.dispose();
    for (const o of this.owned) o.dispose();
    this.owned = [];
    this.probe?.dispose();
    this.scene?.dispose();
    this.scene = null;
    this.engine?.dispose();
    this.engine = null;
    this.canvas.remove();
    Object.assign(shading, this.saved);
    void this.built;
  }
}

/** Resolves once the GPU has finished everything asked of it so far (or after `limit` ms). */
function gpuIdle(engine: Engine, limit = 2000): Promise<void> {
  const gl = engine._gl as WebGL2RenderingContext;
  const fence = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return Promise.resolve();
  gl.flush();
  const deadline = performance.now() + limit;
  // A sync object's status only changes between tasks, so it is polled from timeouts.
  return new Promise(resolve => {
    const poll = () => {
      if (!gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < deadline) {
        setTimeout(poll, 4);
        return;
      }
      gl.deleteSync(fence);
      resolve();
    };
    setTimeout(poll, 0);
  });
}

/** Cloud cover that matters for the sun (0 below half cover, 1 when overcast). */
function smoothCover(clouds: number) {
  const x = Math.max(0, Math.min(1, (clouds - 0.5) / 0.45));
  return x * x * (3 - 2 * x);
}
