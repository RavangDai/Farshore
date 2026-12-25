// The sea a trial is played on (Babylon.js, WebGL 2): the crossings' own ocean,
// sky and ship, run live instead of from a film's clock.
//
//   sea      the Gerstner sea of the crossings, as rough as the moment asks
//   ship     the Farshore with her crew, floating on it by weight (buoyancy.ts):
//            she is late on a swell, slams, heels to the wind and comes back up
//   sun      one shadow map over the water round her and ahead of her, which the
//            sea, the rock, the deck and the fog itself all read
//   air      volumetric fog and light, rain and lightning (storm-air.ts)
//
// A trial's stage (gale-stage.ts) builds its coast and its marks on top and
// moves her; this file knows nothing of any trial's rules. Nothing is shown
// until every shader has compiled (`warm`); if any part fails the trial falls
// back to its painted scene.

import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import "@babylonjs/core/Meshes/instancedMesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture";
import { ReflectionProbe } from "@babylonjs/core/Probes/reflectionProbe";
import { CubeMapToSphericalPolynomialTools } from "@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial";
import "@babylonjs/core/Materials/Textures/baseTexture.polynomial";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { ColorCurves } from "@babylonjs/core/Materials/colorCurves";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
import { registerWorldPlugin, shading, type WorldShading } from "../world/environment/world-material-plugin.ts";
import { fetchBytes, loadContainer } from "../world/assets/asset-manager.ts";
import { mergeByMaterial, shareSkeleton } from "../world/assets/shared-skeleton.ts";
import { STORY_ORDER, shipMarks } from "../../systems/ship/voyage-marks.ts";
import { FARSHORE, lanternAt } from "../../systems/ship/farshore-layout.ts";
import type { TrialId } from "../../lib/arcade/arcade.ts";
import { apparentWind, sunDirection, type VoyageWeather } from "../../lib/story/voyage.ts";
import { GALE_DECK, GALE_KAEL, KAEL_FAR, GALE_ROWERS, VOYAGE_CHARACTERS, VOYAGE_ROOT, galeHands, galeRowers } from "../../lib/story/voyage-assets.ts";
import { oarAt, seatStroke, type KaelOnDeck } from "../../lib/story/voyage-deck.ts";
import { voyageBudget, type TierBudget, type VoyageTier } from "../../lib/story/voyage-quality.ts";
import { FarshoreShip, PropKit } from "../ships/farshore-ship.ts";
import { loadShipTextures, shipMaterials, type ShipMaterials, type ShipTextures } from "../ships/ship-materials.ts";
import { CastWardrobe } from "../voyage/cast.ts";
import { Crew, KaelAfoot, KaelOnShip } from "../voyage/crew.ts";
import { SkyCloudPlugin, cloudState, disposeClouds, type CloudState } from "../voyage/clouds.ts";
import { buildOcean, type Ocean, type OceanExtension } from "../voyage/ocean/ocean.ts";
import { GALE_WAVES, seaState, seaUniforms, waterHeight, type SeaState } from "../voyage/ocean/gerstner.ts";
import { Spray } from "../voyage/ocean/spray.ts";
import { GroundLibrary } from "../voyage/islands/terrain.ts";
import { seeded, skyDome } from "../voyage/sky.ts";
import { FARSHORE_HULL, FloatingHull, type HullSpec } from "./buoyancy.ts";
import type { RockMesh } from "./channel.ts";
import { StormAir } from "./storm-air.ts";

export const lin = (hex: string) => Color3.FromHexString(hex).toLinearSpace();
const arr = (c: Color3): [number, number, number] => [c.r, c.g, c.b];
/** The oars are held clear of the water: the whole bench stopped halfway through the recovery. */
const HELD = 36000, HELD_AT = 0.38 * HELD;

export type SeaStageOptions = {
  tier: VoyageTier;
  weather: VoyageWeather;
  /** What the trial adds to the sea's shader. */
  sea?: OceanExtension;
  /** The ground the sun's shadows cover, m a side, and how far ahead of the ship its middle lies. */
  shade: { span: number; ahead: number };
  /** Aboard the Farshore with her crew; without it the trial brings its own hull. */
  crew: boolean;
  /** Islands cleared: her marks and stones. */
  cleared?: readonly TrialId[];
  hull?: HullSpec;
  /** Its sun is the moon: a broader disc, and clouds it hardly lights. */
  night?: boolean;
  /** She moves slowly and is seen from well off: the shadow map and the crew take turns, each redone every second frame. */
  turns?: boolean;
  /** The share of the picture's pixels drawn each way, where the page covers much of it (1). */
  sharp?: number;
  /** The soft second light aboard: which way it shines (away from the eye) and how strongly. */
  fill?: { direction: Vector3; intensity: number };
};

/** What moves her this frame: where she is on the chart, and what leans her. */
export type Helm = {
  x: number;
  z: number;
  /** Heading, radians from +z toward +x; speed through the water, m/s. */
  yaw: number;
  speed: number;
  /** The angle the wind and the turn would heel her to, trim her to (rad). */
  heel: number;
  trim: number;
  /** The wind in the sail, 0 - 1, and the gust on it. */
  sail: number;
  gust: number;
};

export class SeaStage {
  readonly canvas: HTMLCanvasElement;
  readonly scene: Scene;
  readonly camera: FreeCamera;
  readonly budget: TierBudget;
  readonly weather: VoyageWeather;
  readonly ocean: Ocean;
  readonly air: StormAir;
  readonly hull: FloatingHull;
  readonly sun: DirectionalLight;
  readonly shadows: ShadowGenerator | null;
  readonly library: GroundLibrary;
  ship: FarshoreShip | null = null;
  props: PropKit | null = null;
  /** The sea's clock (s): stops when the round is paused or the player wants stillness. */
  time = 40;
  /** How rough it is now, 0 - 1. */
  storm: number;
  sea: SeaState;
  /** Everything aboard, for the trial's own passes. */
  aboard: AbstractMesh[] = [];
  protected engine: Engine;
  protected readonly abort = new AbortController();
  protected readonly owned: { dispose(): void }[] = [];
  private readonly opts: SeaStageOptions;
  private readonly saved: WorldShading;
  private readonly hemi: HemisphericLight;
  private readonly lantern: PointLight;
  private readonly skyMaterial: PBRMaterial;
  private readonly clouds: CloudState;
  private readonly caught: AbstractMesh[];
  private readonly pipeline: DefaultRenderingPipeline;
  private spray: Spray | null = null;
  private kael: KaelOnShip | null = null;
  private crew: Crew | null = null;
  private textures: ShipTextures | null = null;
  private probe: ReflectionProbe | null = null;
  private bolt: Mesh | null = null;
  private readonly bursts: number[] = [];
  private strikeAt = -10;
  private nextStrike = 0;
  private readonly strike = new Vector3();
  private readonly base: { sun: number; hemi: number; haze: Color3; lightning: Color3; airSun: Color3; airSky: Color3; density: number };
  private readonly eyeWas = new Vector3();
  private readonly eyeSpeed = new Vector3();
  private readonly blow = new Vector3();
  private readonly tmp = new Vector3();
  /** Where he stands aboard and what he is doing: a trial may move him. */
  protected readonly deck: KaelOnDeck = { x: 0.95, y: FARSHORE.castle.deck, z: -7.3, yaw: 0, speed: 0, phase: 0, lookYaw: 0, lookPitch: 0, reach: 0, hold: 0, brace: 0.5, grip: 0, signal: 0, inspect: 0 } as KaelOnDeck;
  /** The bench's clock in strokes while the crew rows (a whole number is a catch); null: the oars held clear. */
  protected oars: number | null = null;
  private scaleBy = 1;
  private baseScale: number;

  constructor(host: HTMLElement, opts: SeaStageOptions) {
    this.opts = opts;
    const w = (this.weather = opts.weather), B = (this.budget = voyageBudget(opts.tier, "aeolus"));
    this.storm = w.storm;
    this.sea = seaState(w.storm, 1, GALE_WAVES);
    this.hull = new FloatingHull(opts.hull ?? FARSHORE_HULL);
    const canvas = (this.canvas = document.createElement("canvas"));
    canvas.className = "sc-canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);
    let engine: Engine;
    try {
      engine = new Engine(canvas, false, { stencil: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: false, premultipliedAlpha: false, failIfMajorPerformanceCaveat: false, loseContextOnDispose: true, canvasTabIndex: -1 }, false);
      if (engine.webGLVersion < 2 || !engine.getCaps().textureHalfFloatRender) {
        engine.dispose();
        throw new Error("The trial's sea needs WebGL 2.");
      }
    } catch (error) {
      canvas.remove();
      throw error;
    }
    this.engine = engine;
    this.baseScale = 1 / (Math.min(window.devicePixelRatio || 1, B.dpr) * (B.renderScale ?? 1) * (opts.sharp ?? 1));
    engine.setHardwareScalingLevel(this.baseScale);

    // The sky's shading comes from the world plugin's shared values, put back on dispose.
    this.saved = { ...shading, wind: [...shading.wind], haze: [...shading.haze], sun: [...shading.sun], sunGlow: [...shading.sunGlow], cave: { ...shading.cave } } as WorldShading;
    const sunDir = sunDirection(w);
    const disc = lin(w.sun.colour).scale(Math.min(1.4, w.sun.intensity / 2.4) * (1 - 0.6 * w.clouds));
    shading.haze = arr(lin(w.haze));
    shading.sun = sunDir;
    shading.sunGlow = arr(disc.scale(0.3));
    shading.storm = w.storm;
    shading.wind = [0.3, 1, 0.5 + w.wind];
    shading.waterLevel = 0;
    shading.cave = { centre: [0, -500, 0], half: [1, 1, 1], yaw: 0, strength: 0 };

    const scene = (this.scene = new Scene(engine));
    scene.skipPointerMovePicking = true;
    const haze = lin(w.haze);
    scene.clearColor = new Color4(haze.r, haze.g, haze.b, 1);
    // The fog is the air's own pass: no material fogs itself.
    scene.fogMode = Scene.FOGMODE_NONE;
    this.grade(w);

    const camera = (this.camera = new FreeCamera("trial-camera", new Vector3(-8, 13, -24), scene));
    camera.minZ = 0.6;
    camera.maxZ = 5600;
    camera.fov = 0.8;
    camera.inputs.clear();
    scene.activeCamera = camera;

    const sun = (this.sun = new DirectionalLight("trial-sun", new Vector3(-sunDir[0], -sunDir[1], -sunDir[2]), scene));
    sun.diffuse = lin(w.sun.colour);
    sun.specular = lin(w.sun.colour);
    sun.intensity = w.sun.intensity;
    const hemi = (this.hemi = new HemisphericLight("trial-sky-light", new Vector3(0, 1, 0), scene));
    hemi.diffuse = lin(w.ambient.sky);
    hemi.groundColor = lin(w.ambient.ground);
    hemi.intensity = w.ambient.intensity;
    this.lantern = new PointLight("trial-lantern", new Vector3(), scene);
    this.lantern.diffuse = lin("#ffd09a");
    this.lantern.range = 9;
    this.lantern.intensity = opts.crew ? 0.7 : 0;

    const seed = 41;
    const unregister = registerWorldPlugin();
    const sky = skyDome(scene, w, seed);
    unregister();
    this.skyMaterial = sky.material;
    this.owned.push(sky.mesh, sky.material, sky.texture);
    this.caught = [sky.mesh, this.seaBelow()];

    const ocean = (this.ocean = buildOcean(scene, B.ocean, w.storm, B.displace, true, opts.sea ?? null));
    const P = ocean.plugin;
    P.deep = lin(w.sea);
    P.shallow = lin(w.shallow);
    P.scatter = Color3.Lerp(lin(w.shallow), lin(w.sea), 0.4).multiply(lin(w.sun.colour)).scale(0.42);
    P.sun = [sunDir[0], sunDir[1], sunDir[2], w.sun.intensity];
    P.horizon = lin(w.sky[1]);
    P.zenith = lin(w.sky[0]);
    if (!opts.crew) P.ship.x = 1e5;
    ocean.material.directIntensity = 2.2 / Math.max(2.2, w.sun.intensity);
    ocean.material.roughness = (ocean.material.roughness ?? 0.2) + 0.03;
    this.owned.push(ocean);

    // The clouds, torn open toward the sun: that is where the shafts come from.
    const [ax, , az] = apparentWind(w, 1), len = Math.hypot(ax, az) || 1, speed = 8 + 26 * w.wind;
    const lit = lin(w.sun.colour).scale(Math.min(1.7, 0.55 * w.sun.intensity) * (1 - 0.4 * w.clouds)).add(lin(w.ambient.sky).scale(0.8 * w.ambient.intensity)).scale(opts.night ? 0.3 : 1);
    const dark = lin(w.cloudColour).scale((0.3 + 0.25 * w.ambient.intensity) * 0.72);
    this.clouds = cloudState(scene, seed + 21, {
      scale: 2600, height: 900 - 420 * w.storm, cover: w.clouds, drift: [(ax / len) * speed, (az / len) * speed],
      sun: [...sunDir, 1], disc: [...arr(disc), opts.night ? 0.024 : 0.0125], lit: [...arr(lit), 0.85 + 0.1 * w.clouds], dark: arr(dark), shade: 0,
      break: [...sunDir, opts.night ? 0 : 0.8],
    });
    new SkyCloudPlugin(sky.material);

    // The sun's shadows, over a fixed square of the world that travels with her.
    if (B.shadows > 0 || opts.tier === "low") {
      const size = opts.tier === "low" ? 1024 : opts.tier === "medium" ? 1536 : 2048;
      const gen = (this.shadows = new ShadowGenerator(size, sun, true));
      gen.usePercentageCloserFiltering = true;
      gen.filteringQuality = opts.tier === "low" ? ShadowGenerator.QUALITY_LOW : ShadowGenerator.QUALITY_MEDIUM;
      gen.bias = 0.0009;
      gen.normalBias = 0.03;
      gen.setDarkness(0.1);
      sun.autoUpdateExtends = false;
      sun.autoCalcShadowZBounds = false;
      const half = opts.shade.span / 2;
      sun.orthoLeft = -half;
      sun.orthoRight = half;
      sun.orthoBottom = -half;
      sun.orthoTop = half;
      sun.shadowMinZ = 1;
      sun.shadowMaxZ = 420;
      ocean.mesh.receiveShadows = true;
      if (opts.turns) gen.getShadowMap()!.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    } else this.shadows = null;

    this.air = new StormAir(scene, camera, opts.tier, sun, this.shadows, this.clouds.noise);
    const pipeline = (this.pipeline = new DefaultRenderingPipeline("trial-post", true, scene, [camera]));
    pipeline.samples = 1;
    pipeline.fxaaEnabled = true;
    pipeline.bloomEnabled = opts.tier !== "low";
    pipeline.bloomThreshold = 0.86;
    pipeline.bloomWeight = 0.22;
    pipeline.bloomKernel = 42;
    pipeline.bloomScale = 0.5;
    pipeline.imageProcessingEnabled = true;

    const airSun = lin(w.sun.colour).scale(0.5 * w.sun.intensity), airSky = Color3.Lerp(lin(w.haze), lin(w.ambient.sky), 0.3).scale(0.62);
    this.base = { sun: sun.intensity, hemi: hemi.intensity, haze, lightning: lin("#cfdcff"), airSun, airSky, density: 0.0062 };
    this.air.look.sun.copyFrom(airSun);
    this.air.look.sky.copyFrom(airSky);
    this.library = new GroundLibrary(scene, this.abort.signal, false);
    this.owned.push(this.library);
    this.setStorm(w.storm);
  }

  private grade(w: VoyageWeather) {
    const ip = this.scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = w.exposure;
    ip.contrast = w.grade.contrast;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 1.7;
    ip.vignetteColor = new Color4(0, 0, 0, 0);
    const curves = new ColorCurves(), hsv = Color3.FromHexString(w.grade.tint).toHSV();
    curves.globalHue = hsv.r;
    curves.globalDensity = Math.min(60, hsv.g * 160);
    curves.globalSaturation = (w.grade.saturation - 1) * 100;
    ip.colorCurves = curves;
    ip.colorCurvesEnabled = true;
  }

  /** What a wave's back mirrors: water. In the probe only (see voyage-scene.ts seaBelow). */
  private seaBelow() {
    const scene = this.scene, w = this.weather, rings = 6, segs = 32, R = 900, pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= rings; i++) for (let j = 0; j <= segs; j++) {
      const e = -0.02 - (i / rings) * (Math.PI / 2 - 0.02), a = (j / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * Math.cos(e) * R, Math.sin(e) * R, Math.sin(a) * Math.cos(e) * R);
    }
    for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j, b = a + 1, c = a + segs + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    const mesh = new Mesh("trial-sea-below", scene);
    mesh.setVerticesData("position", pos);
    mesh.setIndices(idx);
    const m = new StandardMaterial("trial-sea-below", scene);
    m.disableLighting = true;
    m.emissiveColor = Color3.Lerp(lin(w.sea), lin(w.haze), 0.35);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    mesh.material = m;
    mesh.infiniteDistance = true;
    mesh.isPickable = false;
    mesh.layerMask = 0x10000000;
    this.owned.push(mesh, m);
    return mesh;
  }

  /** The sea's height now at a place in the world. */
  water = (x: number, z: number) => waterHeight(this.sea, x, z, this.time);

  /** Make it rougher or calmer: the waves drawn and the waves she floats on change together. */
  setStorm(storm: number) {
    if (Math.abs(storm - this.storm) < 0.002 && this.sea.height > 0 && this.ocean.plugin.storm === this.storm) return;
    this.storm = storm;
    this.sea = seaState(storm, 1, GALE_WAVES);
    const P = this.ocean.plugin, u = seaUniforms(storm);
    P.height = u.height;
    P.chop = u.chop;
    P.storm = storm;
    shading.storm = storm;
  }

  /** The Farshore, her fittings, her crew and Kael on the stern castle. */
  async loadShip() {
    const { scene, budget: B, opts } = this, signal = this.abort.signal, w = this.weather;
    // Seen from well astern: the far-detail crew, whatever the tier.
    const crewFiles = [GALE_DECK, ...galeRowers("low"), ...(B.hands ? galeHands("low") : [])];
    const [textures, wardrobe, propBytes, heroBytes, motionBytes, crewBytes] = await Promise.all([
      loadShipTextures(scene, signal),
      CastWardrobe.load(scene, signal),
      fetchBytes(`${VOYAGE_ROOT}/voyage-props.glb`, undefined, signal),
      fetchBytes(KAEL_FAR, undefined, signal),
      fetchBytes(VOYAGE_CHARACTERS[2], undefined, signal),
      Promise.all(crewFiles.map(url => fetchBytes(url, undefined, signal))),
    ]);
    this.live();
    this.textures = textures;
    this.owned.push(wardrobe);
    const [propC, heroC, motionC, [deckC, ...people]] = await Promise.all([
      loadContainer(propBytes, scene, "voyage-props.glb"),
      loadContainer(heroBytes, scene, "kael.glb"),
      loadContainer(motionBytes, scene, "farshore-motion.glb"),
      Promise.all(crewBytes.map((bytes, i) => loadContainer(bytes, scene, crewFiles[i].split("/").pop()!))),
    ]);
    this.live();
    this.owned.push(deckC, ...people);
    this.props = new PropKit(propC, scene);
    const cleared = opts.cleared ?? [];
    const ship = (this.ship = new FarshoreShip(scene, textures, { marks: shipMarks(cleared), detail: B.ship, surface: B.surface, side: 1, wet: Math.max(w.rain, w.storm * 0.6), props: this.props }));
    deckC.addAllToScene();
    for (const node of deckC.rootNodes) node.parent = ship.root;
    const fittings = deckC.meshes.filter(mesh => mesh.getTotalVertices() > 0);
    const wood = deckC.materials.find(m => m.name === "Gale kit oak"), rope = deckC.materials.find(m => m.name === "Gale kit line");
    if (wood instanceof PBRMaterial) {
      wood.albedoTexture = textures.timber.albedo;
      wood.albedoColor.set(0.65, 0.57, 0.48);
      wood.bumpTexture = textures.timber.normal;
    }
    if (rope instanceof PBRMaterial) rope.albedoColor.set(0.13, 0.089, 0.053);
    for (const mesh of fittings) mesh.isPickable = false;
    for (const id of cleared) ship.setStoneLight(id, 1);
    if (cleared.length) ship.turnRing(STORY_ORDER.indexOf(cleared[cleared.length - 1]));
    for (const model of [heroC, ...people]) {
      wardrobe.dress(model);
      shareSkeleton(model);
      mergeByMaterial(model);
    }
    this.kael = new KaelOnShip(scene, heroC, motionC, motionBytes, ship, B.coat);
    this.crew = new Crew(scene, null, null, motionC, motionBytes, ship, B.rowers, B.hands, 1, { rowers: people.slice(0, GALE_ROWERS.length), hands: people.slice(GALE_ROWERS.length) });
    motionC.dispose();
    // The oars held clear: the bench stopped on the recovery, blades feathered and dripping.
    for (const s of [-1, 1]) for (let k = 0; k < FARSHORE.oars.count; k++) ship.setOar(k, s, oarAt(seatStroke(HELD_AT, HELD, k)));
    const tint = lin(w.ambient.sky).scale(0.7).add(lin(w.sun.colour).scale(0.4));
    this.spray = new Spray(scene, Math.round(B.spray * 2.4), tint);
    this.owned.push(this.spray);
    this.lay(this.spray.mesh);
    const crewMeshes = new Set(this.crew.meshes());
    this.aboard = [...ship.allMeshes(), ...fittings, ...this.kael.meshes, ...crewMeshes];
    // A soft second light from the open sky astern, or her own shade swallows everyone aboard.
    this.fillLight(this.aboard, this.opts.fill?.direction ?? new Vector3(0.42, -0.6, 0.68), this.opts.fill?.intensity ?? 0.95);
    // What throws a shade: her hull, spars, sail and lines, the oars, and Kael. Everyone else's falls inside hers, and
    // small brass casts nothing anyone can see; drawing it all a second time cost a third of the frame.
    this.cast(this.aboard.filter(m => !crewMeshes.has(m) && (/^farshore-(?:hull|paint|deck|timber|dark|dark-wood|sail|rope|tarp|pennant)$|^Gale kit oak$/.test(m.material?.name ?? "") && !/collar|roband/.test(m.name) || /^kael-(?:cloth|leather)/.test(m.name))));
    // Brows and buckles down the benches are smaller than a pixel from here.
    for (const m of crewMeshes) if (/^(?:brow-|cast-(?:trim|metal))/.test(m.material?.name ?? "")) m.isVisible = false;
    this.receive(this.aboard);
    if (this.kael) this.owned.push({ dispose: () => { this.kael?.dispose(); this.crew?.dispose(); this.ship?.dispose(); this.props?.dispose(); } });
  }

  /** Kael alone, and the ship's own woods and rope to build with: for a trial played off her decks. */
  async loadAfoot(): Promise<{ kael: KaelAfoot; materials: ShipMaterials }> {
    const { scene, budget: B, weather: w } = this, signal = this.abort.signal;
    const [textures, wardrobe, heroBytes, motionBytes] = await Promise.all([
      loadShipTextures(scene, signal),
      CastWardrobe.load(scene, signal),
      fetchBytes(GALE_KAEL, undefined, signal),
      fetchBytes(VOYAGE_CHARACTERS[2], undefined, signal),
    ]);
    this.live();
    this.textures = textures;
    this.owned.push(wardrobe);
    const [heroC, motionC] = await Promise.all([loadContainer(heroBytes, scene, "kael.glb"), loadContainer(motionBytes, scene, "farshore-motion.glb")]);
    this.live();
    wardrobe.dress(heroC);
    shareSkeleton(heroC);
    mergeByMaterial(heroC);
    const materials = shipMaterials(scene, textures, Math.max(w.rain, w.storm * 0.6), B.surface);
    this.owned.push(...materials.all);
    const kael = new KaelAfoot(scene, heroC, motionC, motionBytes, B.coat);
    motionC.dispose();
    this.owned.push(kael);
    this.fillLight(kael.meshes, new Vector3(0.2, -0.55, 0.8), 2.4);
    this.cast(kael.meshes);
    return { kael, materials };
  }

  /** A soft second light on these meshes alone, from the open sky behind the eye. */
  fillLight(meshes: AbstractMesh[], direction: Vector3, intensity: number) {
    const fill = new DirectionalLight("trial-fill", direction, this.scene);
    fill.diffuse = lin("#c6d5e4");
    fill.specular = lin("#8ea4ba");
    fill.intensity = intensity;
    fill.includedOnlyMeshes = [...meshes];
    for (const m of meshes) if (m.material instanceof PBRMaterial) m.material.maxSimultaneousLights = 5;
    return fill;
  }

  /** Throws once the stage has been closed, so a load that finishes late stops there. */
  live() {
    if (this.abort.signal.aborted) throw new Error("disposed");
  }

  /** Rock from its arrays. `source`: never drawn itself, only its instances. */
  protected solid(rock: RockMesh, name: string, material: PBRMaterial, source = false) {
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
    if (source) mesh.position.y = -1e4;
    this.owned.push(mesh);
    return mesh;
  }

  /** Meshes that throw the sun's shadow (on the sea, the rock, the deck, and through the fog). */
  cast(meshes: readonly AbstractMesh[]) {
    if (!this.shadows) return;
    for (const m of meshes) if (!m.material?.disableDepthWrite) this.shadows.addShadowCaster(m, false);
  }

  uncast(mesh: AbstractMesh) {
    this.shadows?.removeShadowCaster(mesh, false);
  }

  receive(meshes: readonly AbstractMesh[]) {
    for (const m of meshes) if (m.getClassName() !== "InstancedMesh") m.receiveShadows = true;
  }

  /** Spray, ribbons and flames: no depth of their own, so they are drawn after the fog. */
  lay(mesh: Mesh) {
    mesh.layerMask = 0;
    this.air.over.push(mesh);
  }

  /** A burst of water over her bow (a sea she has driven into, a rock she has struck). */
  burst() {
    this.bursts.push(this.time);
    if (this.bursts.length > 3) this.bursts.shift();
  }

  /** A lightning strike in the storm ahead, `z` metres on and `x` to starboard. */
  lightning(x: number, z: number) {
    this.strikeAt = this.time;
    this.strike.set(x, this.clouds.height, z);
    const bolt = this.bolt ?? (this.bolt = this.buildBolt());
    bolt.position.set(x, 0, z);
    bolt.rotation.y = (x * 0.37 + z * 0.11) % 6.28;
    bolt.scaling.x = Math.sin(x) > 0 ? 1 : -1;
  }

  private buildBolt() {
    const scene = this.scene, random = seeded(5), pos: number[] = [], idx: number[] = [], top = this.clouds.height, step = top / 14;
    const segment = (x: number, y: number, z: number, nx: number, ny: number, nz: number, half: number) => {
      for (const [ox, oz] of [[half, 0], [0, half]]) {
        const n = pos.length / 3;
        pos.push(x - ox, y, z - oz, x + ox, y, z + oz, nx - ox, ny, nz - oz, nx + ox, ny, nz + oz);
        idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
      }
    };
    let x = 0, z = 0;
    for (let k = 13; k >= 0; k--) {
      const nx = x * 0.8 + (random() - 0.5) * step * 1.4, nz = z * 0.8 + (random() - 0.5) * step;
      segment(x, (k + 1) * step, z, nx, k * step, nz, 0.5 + k * 0.05);
      if (k === 10 || k === 6 || k === 4) {
        let bx = nx, by = k * step, bz = nz;
        const lean = random() < 0.5 ? -1 : 1;
        for (let b = 0; b < 5; b++) {
          const ex = bx + lean * step * (0.6 + random() * 0.6), ey = by - step * (0.5 + random() * 0.3), ez = bz + (random() - 0.5) * step;
          segment(bx, by, bz, ex, ey, ez, 0.42 - b * 0.07);
          bx = ex; by = ey; bz = ez;
        }
      }
      x = nx; z = nz;
    }
    const mesh = new Mesh("trial-bolt", scene), m = new StandardMaterial("trial-bolt", scene);
    mesh.setVerticesData("position", pos);
    mesh.setIndices(idx);
    m.disableLighting = true;
    m.emissiveColor = lin("#dfe6ff").scale(9);
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.backFaceCulling = false;
    mesh.material = m;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.setEnabled(false);
    this.owned.push(mesh, m);
    return mesh;
  }

  /** The lightning's light now: a double flash, the second weaker. */
  private flashNow() {
    const since = this.time - this.strikeAt;
    let f = since >= 0 ? Math.exp(-since * 11) : 0;
    if (since >= 0.13) f = Math.max(f, 0.75 * Math.exp(-(since - 0.13) * 10));
    if (since >= 0.31) f = Math.max(f, 0.3 * Math.exp(-(since - 0.31) * 7));
    return f;
  }

  /** Seconds since the last strike (the thunder follows it). */
  get sinceStrike() {
    return this.time - this.strikeAt;
  }

  /** True when a new strike is due at this pace (strikes a minute). */
  strikeDue(perMinute: number) {
    if (perMinute <= 0 || this.time < this.nextStrike) return false;
    const due = this.nextStrike > 0;
    this.nextStrike = this.time + (60 / perMinute) * (0.5 + Math.abs(Math.sin(this.time * 12.9898)) * 1);
    return due;
  }

  /**
   * Move her and the sea on by `dt` seconds (0: a still picture). The camera must stand where it will be drawn from
   * before `draw`.
   */
  sail(dt: number, helm: Helm, calm: boolean) {
    this.time += dt;
    this.turn++;
    const { hull, ocean, ship, time } = this, c = Math.cos(helm.yaw), s = Math.sin(helm.yaw), P = ocean.plugin;
    if (calm) {
      // Stillness asked for: she lies level on her mean waterline and only her heading shows.
      hull.settle(() => 0);
    } else if (dt > 0) hull.step(dt, (x, z) => this.water(helm.x + c * x + s * z, helm.z - s * x + c * z), helm.heel, helm.trim);
    P.time = time;
    P.ship.x = helm.x;
    P.ship.z = helm.z;
    P.ship.heading = helm.yaw;
    P.ship.wash = Math.min(1.5, 0.35 + helm.speed / 24);
    P.ship.heave = hull.heave - 0.08;
    P.ship.pitch = hull.pitch;
    P.ship.roll = hull.roll;
    // The grid's fine rings travel under the eye's middle distance.
    ocean.mesh.position.set(this.camera.position.x * 0.5 + helm.x * 0.5, 0, helm.z + 6);
    if (ship) {
      ship.root.position.set(helm.x, hull.heave - 0.08, helm.z);
      ship.root.rotation.set(hull.pitch, helm.yaw, hull.roll);
      ship.root.computeWorldMatrix(true);
      ship.update(time, { strength: helm.sail, side: 1, gust: helm.gust }, hull.pitch, hull.roll);
      const wind = apparentWind(this.weather, 1);
      if (this.oars !== null) for (const s of [-1, 1]) for (let k = 0; k < FARSHORE.oars.count; k++) ship.setOar(k, s, oarAt(seatStroke(this.oars, 1, k)));
      if (calm || !this.opts.turns || this.turn % 2 === 1) this.crew?.update(this.oars ?? time + HELD_AT, this.oars === null ? HELD : 1, ship, Math.min(1, 0.25 + this.storm * 0.5 + hull.slam * 0.5));
      this.deck.brace = Math.min(1, 0.35 + this.storm * 0.5 + hull.slam);
      this.deck.lookYaw = helm.yaw * 0.6;
      this.kael?.update(time, this.deck, ship, -1, 0, wind, hull.roll, hull.pitch);
      const [lx, ly, lz] = lanternAt();
      this.lantern.position.copyFrom(ship.world(lx, ly - 0.15, lz + 0.05, this.tmp));
    }
  }

  private turn = 0;
  private readonly shaded = { x: 0, z: 0 };

  /** Move the sea alone on by `dt` seconds, its fine water round `x`, `z`: for a trial with no ship of its own. */
  drift(dt: number, x: number, z: number) {
    this.time += dt;
    this.ocean.plugin.time = this.time;
    this.ocean.mesh.position.set(x, 0, z);
  }

  /** Draw the frame. `wind` is what carries the rain and the fog (m/s). */
  draw(dt: number, wind: Vector3) {
    const { scene, engine, camera, sun, hull, base, air, clouds, opts } = this;
    // Where her shadow map lies: over her and the water ahead, moved by whole texels so its edges hold still.
    if (this.shadows && opts.turns && dt > 0 && this.turn % 2 === 1) {
      // Not its turn: the last map, carried along with her so that her own shadows stay put on her.
      const P = this.ocean.plugin.ship;
      sun.position.addInPlaceFromFloats(P.x - this.shaded.x, 0, P.z - this.shaded.z);
      this.shaded.x = P.x;
      this.shaded.z = P.z;
    } else if (this.shadows) {
      if (opts.turns) {
        this.shadows.getShadowMap()?.resetRefreshCounter();
        this.shaded.x = this.ocean.plugin.ship.x;
        this.shaded.z = this.ocean.plugin.ship.z;
      }
      const d = sun.direction, texel = opts.shade.span / this.shadows.mapSize, l = this.tmp.copyFrom(d).normalize();
      const P = this.ocean.plugin.ship, x = opts.crew ? P.x * 0.6 : 0, z = (opts.crew ? P.z : camera.position.z) + opts.shade.ahead;
      const rx = l.z, rz = -l.x, rl = Math.hypot(rx, rz) || 1;
      const across = (x * rx + z * rz) / rl, along = (x * l.x + z * l.z) / rl, step = texel / Math.max(0.12, Math.abs(l.y));
      const a = Math.round(across / texel) * texel, b = Math.round(along / step) * step;
      const px = (a * rx) / rl + (b * l.x) / rl, pz = (a * rz) / rl + (b * l.z) / rl;
      sun.position.set(px - l.x * 230, -l.y * 230, pz - l.z * 230);
    }
    const flash = this.flashNow();
    this.hemi.intensity = base.hemi + flash * 3;
    sun.intensity = base.sun + flash * 0.8;
    clouds.time = this.time;
    clouds.flash[3] = flash;
    if (flash > 0) {
      this.strike.subtractToRef(camera.position, this.tmp).normalize();
      clouds.flash[0] = this.tmp.x;
      clouds.flash[1] = this.tmp.y;
      clouds.flash[2] = this.tmp.z;
      air.flash.at.set(this.strike.x, 90, this.strike.z);
      air.flash.colour.copyFrom(base.lightning);
    }
    air.flash.power = flash * 5;
    const since = this.time - this.strikeAt;
    this.bolt?.setEnabled((since >= 0 && since < 0.1) || (since >= 0.13 && since < 0.26));
    this.skyMaterial.albedoColor.set(1 + flash * 1.8, 1 + flash * 1.8, 1 + flash * 1.8);
    if (dt > 0) {
      camera.position.subtractToRef(this.eyeWas, this.eyeSpeed).scaleInPlace(1 / dt);
      if (this.eyeSpeed.lengthSquared() > 90 * 90) this.eyeSpeed.setAll(0);
    } else this.eyeSpeed.setAll(0);
    this.eyeWas.copyFrom(camera.position);
    this.blow.copyFrom(wind);
    air.update(dt, this.blow, this.eyeSpeed);
    if (this.spray && this.ship) {
      this.spray.update({ t: this.time, period: 1, oars: 0, speed: this.speed, storm: this.storm, plunge: Math.max(hull.slam, hull.pitch * 5), bursts: this.bursts, water: this.waterAt },
        this.ship.root.getWorldMatrix(), camera, this.budget.spray / 300);
    }
    engine.beginFrame();
    scene.render();
    engine.endFrame();
  }

  /** Her speed through the water, for the spray (m/s). */
  speed = 0;
  protected waterAt = (x: number, z: number, at: number) => waterHeight(this.sea, x, z, at);

  /** The base light of the air, brighter or darker as the storm changes. */
  setAir(sunK: number, skyK: number, density: number) {
    this.base.airSun.scaleToRef(sunK, this.air.look.sun);
    this.base.airSky.scaleToRef(skyK, this.air.look.sky);
    this.air.look.density = density;
  }

  /** The sun and the sky on everything, against the weather's own strength. */
  setLight(sunK: number, skyK: number) {
    this.base.sun = this.weather.sun.intensity * sunK;
    this.base.hemi = this.weather.ambient.intensity * skyK;
  }

  resize() {
    this.engine.resize();
  }

  /**
   * Keep the round playable on a slow device: draw fewer pixels when frames run long. A step that buys nothing (the
   * time was going on geometry or script) is taken back, and no more are tried.
   */
  pace(ms: number) {
    if (ms <= 0 || ms > 120 || this.settled) return;
    this.window += ms;
    if (++this.counted < 60) return;
    const mean = this.window / this.counted;
    this.window = this.counted = 0;
    if (this.before > 0) {
      const helped = mean < this.before * 0.92;
      this.before = 0;
      if (!helped) {
        this.scale(this.scaleBy / 1.15);
        this.settled = true;
        return;
      }
    }
    if (mean < 19) return;
    if (this.scaleBy > 1.45) {
      this.settled = true;
      return;
    }
    this.before = mean;
    this.scale(this.scaleBy * 1.15);
  }
  private window = 0;
  private counted = 0;
  private before = 0;
  private settled = false;

  private scale(by: number) {
    this.scaleBy = by;
    this.engine.setHardwareScalingLevel(this.baseScale * by);
  }

  /**
   * Compile everything and catch the sky. `frames` draws the stage as it will be seen; it is called until every
   * shader any of them asks for is ready.
   */
  async warm(reflected: readonly AbstractMesh[], frames: readonly (() => void)[]) {
    const { scene, engine } = this;
    const probe = (this.probe = new ReflectionProbe("trial-sky-probe", this.budget.probe, scene, true, true, scene.imageProcessingConfiguration.applyByPostProcess));
    probe.position = new Vector3(0, 6, 0);
    probe.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    const seen = [...this.caught, ...reflected];
    probe.renderList?.push(...seen);
    const own = new Set(seen.map(m => m.material));
    for (const material of scene.materials) {
      if (!(material instanceof PBRMaterial) || own.has(material)) continue;
      material.reflectionTexture = probe.cubeTexture;
      if (material !== this.ocean.material) material.environmentIntensity = Math.min(material.environmentIntensity, 0.8);
    }
    for (const frame of frames) frame();
    await scene.whenReadyAsync();
    this.live();
    probe.cubeTexture.resetRefreshCounter();
    frames[0]?.();
    const harmonics = await CubeMapToSphericalPolynomialTools.ConvertCubeMapTextureToSphericalPolynomial(probe.cubeTexture);
    this.live();
    if (harmonics) probe.cubeTexture.sphericalPolynomial = harmonics;
    for (const material of own) if (material instanceof PBRMaterial && !material.unlit) material.reflectionTexture = probe.cubeTexture;
    await scene.whenReadyAsync();
    this.live();
    for (const frame of frames) {
      for (let i = 0; i < 500; i++) {
        frame();
        if (engine.areAllEffectsReady() && scene.isReady()) break;
        await new Promise(resolve => setTimeout(resolve, 16));
        this.live();
      }
    }
    // The rehearsal's lightning is over: in a round played without motion its flash would never fade.
    this.strikeAt = this.time - 100;
  }

  stats() {
    const active = this.scene.getActiveMeshes();
    let triangles = 0;
    for (let i = 0; i < active.length; i++) triangles += (active.data[i]?.getTotalIndices?.() ?? 0) / 3;
    return { triangles: Math.round(triangles), meshes: active.length, scale: Math.round((100 * this.engine.getRenderWidth()) / Math.max(1, this.canvas.clientWidth)) / 100, size: [this.engine.getRenderWidth(), this.engine.getRenderHeight()] };
  }

  dispose() {
    if (this.abort.signal.aborted) return;
    this.abort.abort();
    for (const o of this.owned.reverse()) o.dispose();
    if (this.textures) for (const set of Object.values(this.textures)) for (const tex of Object.values(set)) (tex as { dispose(): void }).dispose();
    this.air.dispose();
    this.pipeline.dispose();
    disposeClouds(this.scene);
    this.shadows?.dispose();
    this.probe?.dispose();
    this.scene.dispose();
    this.engine.dispose();
    this.canvas.remove();
    Object.assign(shading, this.saved);
  }
}
