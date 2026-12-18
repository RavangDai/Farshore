// WorldManager: boots one region and runs it.
//
// The boot is a fixed sequence with real progress: engine (WebGPU, else
// WebGL 2) -> downloads (terrain and architecture textures, sky, Havok, the
// hero and his motion library, the vegetation and prop packs; bytes counted as
// they arrive) -> physics -> build (terrain, sky, sea, landmarks and groves,
// the hero) -> shader compile and a warm-up render. One engine, one scene,
// one physics world and one render loop exist at a time; `dispose()` releases
// them all, and is safe to call at any point of the boot.
//
// While playing, the simulation runs on a fixed 60 Hz clock (input, the
// character controller, physics) and the renderer interpolates between the
// last two steps, so it behaves the same at any frame rate. Around it: the
// interaction system (one prompt, the nearest thing in reach, in sight and
// in front), discoveries and checkpoints, the objective, the save, the
// island's audio, the opening film and the performance manager. React hears
// about all of it only through the WorldStore.

import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { createEngine, disposeEngine, type EngineResult, type EngineRequest } from "./engine-manager.ts";
import { FixedStep } from "./fixed-step.ts";
import type { WorldStore } from "./world-store.ts";
import { PerformanceManager } from "./performance-manager.ts";
import { DownloadPlan, loadContainer, textureFromBytes } from "../assets/asset-manager.ts";
import { mergeByMaterial, shareSkeleton } from "../assets/shared-skeleton.ts";
import { TerrainField } from "../environment/terrain-field.ts";
import { buildTerrain } from "../environment/terrain-mesh.ts";
import { Atmosphere } from "../environment/atmosphere.ts";
import { Ocean } from "../environment/ocean.ts";
import { ModelLibrary } from "../environment/model-library.ts";
import { registerWorldPlugin, shading, type TerrainTextures } from "../environment/world-material-plugin.ts";
import type { TextureSet } from "../environment/world-materials.ts";
import { PRESET_BUDGET, detectPreset, readArcadeLook, readWorldPreferences, subscribeWorldPreferences, writeWorldPreferences, type GraphicsPreset, type PresetChoice, type WorldPreferences } from "../settings/world-preferences.ts";
import { PhysicsManager, GROUP } from "../physics/physics-manager.ts";
import { PlayerController, type MoveIntent } from "../player/player-controller.ts";
import { Hero, type HeroDrive } from "../character/hero.ts";
import { ThirdPersonCamera } from "../camera/third-person-camera.ts";
import { OpeningFilm } from "../camera/opening.ts";
import { WorldInput } from "../input/world-input.ts";
import { WorldAudio } from "../audio/world-audio.ts";
import { WorldProgress, landmarkAt, pickInteractable, type WorldSave } from "../progress/progress.ts";
import { clearWorldSave, loadWorldSave, storeWorldSave } from "../progress/world-save.ts";
import type { Action, ProfileId } from "../../../systems/input/profiles.ts";
import type { Ambience, FootSurface, InteractableDef, RegionDefinition } from "../../../world/types.ts";
import type { RegionModule, RegionBuild } from "../../../world/regions/index.ts";
import type { TerrainLayers } from "../../../world/types.ts";
import type { ProfileSession } from "../progress/profile-session.ts";
import type { RegionController } from "./region-controller.ts";
import type { PanelKind } from "./world-store.ts";
import { consume, owned } from "../../../systems/economy/economy.ts";
import { item as itemDef } from "../../../systems/economy/items.ts";

export type WorldOptions = {
  backend: EngineRequest;
  /** Development: expose the runtime on window for tests and the dev overlay. */
  dev: boolean;
  /** The traveller's profile (wallet, pack, ship, flags), shared across regions. */
  session: ProfileSession;
  /** Sail to another region: the page disposes this runtime and boots that one. */
  onTravel?: (region: string) => void;
  /**
   * The Odyssey campaign runs a region under its own rules: its own input
   * profile (sword and shield), its own start (the checkpoint), and its own
   * save (the open world's region save is neither read nor written). The
   * region's controller drives the story through its `begin`, `action`,
   * `steer`, `puppet` and `filmKey` hooks.
   */
  campaign?: {
    inputProfile: ProfileId;
    start: { at: readonly [number, number, number]; yaw: number } | null;
  };
};

/** The Forgotten Shore's ground: pale sand, sun-dried meadow, worn earth, grey-gold limestone. */
export const DEFAULT_TERRAIN_LAYERS: TerrainLayers = {
  slugs: ["sand", "meadow", "trail", "limestone"],
  tile: [5, 4, 4.5, 7],
  grade: [[1.55, 1.38, 1.08, 0.7], [1.02, 1.08, 0.78, 1.05], [1.15, 1.05, 0.9, 0.8], [1.12, 1.06, 0.95, 0.45]],
};

type ManifestAsset = { id: string; url: string; bytes: number };
type Anchor = { id: string; def: InteractableDef; x: number; y: number; z: number };

const STEP = 1 / 60;
const AUTOSAVE_SECONDS = 30;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const _from = new Vector3();
const _to = new Vector3();

export class WorldRuntime {
  readonly store: WorldStore;
  readonly region: RegionDefinition;
  readonly module: RegionModule;
  private host: HTMLElement;
  private options: WorldOptions;
  private abort = new AbortController();
  private disposed = false;
  private undo: (() => void)[] = [];
  engineResult: EngineResult | null = null;
  engine: AbstractEngine | null = null;
  scene: Scene | null = null;
  field: TerrainField | null = null;
  atmosphere: Atmosphere | null = null;
  ocean: Ocean | null = null;
  physics: PhysicsManager | null = null;
  player: PlayerController | null = null;
  hero: Hero | null = null;
  cam: ThirdPersonCamera | null = null;
  input: WorldInput | null = null;
  build: RegionBuild | null = null;
  props: ModelLibrary | null = null;
  nature: ModelLibrary | null = null;
  /** The region's own model packs (RegionModule.models). */
  private libraries: ModelLibrary[] = [];
  /** Bytes of the region controller's extra assets, by manifest id (read once, then dropped). */
  extraBytes = new Map<string, Uint8Array>();
  audio: WorldAudio | null = null;
  perf: PerformanceManager | null = null;
  readonly progress: WorldProgress;
  preset: GraphicsPreset = "medium";
  /** The preset the vegetation was placed for (grass counts are fixed at load). */
  private builtPreset: GraphicsPreset = "medium";
  prefs: WorldPreferences = readWorldPreferences();
  readonly clock = new FixedStep(60, 5);
  facing = 0;
  private bootStarted = 0;
  loadMs = 0;
  private paused = false;
  /** Reading a text, looking at the map, a panel (pack, conversation, stall, shipyard): the hero stands still. */
  private overlay: "reading" | "map" | "panel" | null = null;
  /** The region's own systems (Ithaca's people, conversations, shops). */
  controller: RegionController | null = null;
  readonly session: ProfileSession;
  /** Sailing away: no more input, saves or prompts from this runtime. */
  private leaving = false;
  private film: OpeningFilm | null = null;
  readonly feet = new Vector3();
  private groundNormal = new Vector3(0, 1, 0);
  private groundY = Number.NaN;
  private intent: MoveIntent = { x: 0, z: 0, magnitude: 0, sprint: false, strafe: false, facingYaw: 0 };
  private move = { x: 0, y: 0, magnitude: 0 };
  private look = { yaw: 0, pitch: 0 };
  private drive: HeroDrive | null = null;
  private lastHeading = -999;
  private lastStamina = -1;
  private anchors: Anchor[] = [];
  private prompt: string | null = null;
  private here: string | null = null;
  private lastTitle = new Map<string, number>();
  private later: { at: number; fn: () => void }[] = [];
  private time = 0;
  private sinceSave = 0;
  private saving: Promise<void> | null = null;
  private saveAgain = false;
  private noSave = false;
  private frameCount = 0;
  private statsAt = 0;
  private lastFrame = 0;
  private shake = true;
  /** 0 outside the cave, 1 deep inside (eye adaptation, ambience). */
  inCave = 0;
  physicsMs = 0;
  /** Development: a scripted move replaces the keyboard (tests). */
  scripted: { x: number; y: number; sprint: boolean } | null = null;

  constructor(host: HTMLElement, store: WorldStore, module: RegionModule, options: WorldOptions) {
    this.host = host;
    this.store = store;
    this.module = module;
    this.region = module.definition;
    this.options = options;
    this.session = options.session;
    // The campaign keeps its own checkpoint save: the open world's is never written from here.
    this.noSave = !!options.campaign;
    this.progress = new WorldProgress(module.definition);
    this.progress.flags = flag => this.session.flags.has(flag);
  }

  /** The controller's downloads (characters, motion), fetched with the region. */
  private extraAssets(): readonly string[] {
    return this.module.controller?.assets ?? [];
  }

  /** Bytes the controller asked for (taken once: the buffer is dropped after). */
  takeAsset(id: string) {
    const bytes = this.extraBytes.get(id);
    if (!bytes) throw new Error(`Asset ${id} was not downloaded`);
    this.extraBytes.delete(id);
    return bytes;
  }

  alive() {
    if (this.disposed) throw new DOMException("The world was closed while loading", "AbortError");
  }

  /** The game's Reduced motion switch (Settings), read live; until the player sets it, the OS setting. */
  get reducedMotion() {
    return readArcadeLook().still;
  }

  async start() {
    this.bootStarted = performance.now();
    const store = this.store;
    store.set({ phase: "loading", error: null, stages: [] });
    const savePromise = this.options.campaign ? Promise.resolve(null) : loadWorldSave(this.region);

    // 1. Engine.
    store.stage("engine", "Starting the renderer", 0, 1);
    const result = await createEngine(this.host, this.options.backend, label => store.stage("engine", label, 0, 1));
    if (this.disposed) {
      disposeEngine(result);
      this.alive();
    }
    this.engineResult = result;
    this.engine = result.engine;
    store.set({ backend: result.backend, fallbackReason: result.fallbackReason });
    store.stage("engine", result.backend === "webgpu" ? "WebGPU renderer ready" : "WebGL 2 renderer ready", 1, 1);
    const scene = new Scene(result.engine);
    this.scene = scene;
    scene.skipPointerMovePicking = true;
    scene.skipPointerDownPicking = true;
    scene.skipPointerUpPicking = true;
    // The hero is posed by the motion engine, not by Babylon's animation clock.
    scene.animationsEnabled = false;
    this.undo.push(registerWorldPlugin());

    const nav = navigator as Navigator & { deviceMemory?: number };
    const detected = detectPreset({ backend: result.backend, renderer: result.renderer, cores: nav.hardwareConcurrency ?? 4, memory: nav.deviceMemory ?? 8 });
    this.preset = this.prefs.preset === "auto" ? detected : this.prefs.preset;
    this.builtPreset = this.preset;
    store.set({ preset: this.preset, presetChoice: this.prefs.preset, detectedPreset: detected });

    // 2. Downloads (sizes from the manifests, so the total is known up front).
    const signal = this.abort.signal;
    const [world, characters] = (await Promise.all(["/assets/world/world-manifest.json", "/assets/asset-manifest.json"].map(async u => (await fetch(u, { signal })).json()))) as { assets: ManifestAsset[] }[];
    this.alive();
    const byId = new Map([...world.assets, ...characters.assets].map(a => [a.id, a]));
    const asset = (id: string) => {
      const a = byId.get(id);
      if (!a) throw new Error(`No asset ${id} in the manifests`);
      return a;
    };
    const terrainLayers = this.region.terrainLayers ?? DEFAULT_TERRAIN_LAYERS;
    const layers = terrainLayers.slugs;
    const sets = this.module.textureSets;
    const setIds = sets.flatMap(n => [`texture.${n}.albedo`, `texture.${n}.normal`, `texture.${n}.arm`]);
    const packIds = this.module.models ?? [];
    const extraIds = this.extraAssets();
    const ids = [...layers.flatMap(l => [`texture.${l}.albedo`, `texture.${l}.normal`]), "sky.panorama", "sky.hdr", "runtime.havok", "character.odysseus", "animations.farshore-motion", "texture.hero.albedo", "texture.hero.orm", ...setIds, "model.props", "model.nature", ...packIds, ...extraIds];
    const plan = new DownloadPlan(ids.map(id => ({ url: asset(id).url, bytes: asset(id).bytes })), (done, total) => store.stage("download", "Downloading the island", done, total));
    store.stage("download", "Downloading the island", 0, plan.total);
    const get = (id: string) => plan.fetch(asset(id).url, signal);
    const [texBytes, panoBytes, , havokBytes, heroBytes, motionBytes, outfitBytes, setBytes, propsBytes, natureBytes, packBytes, extraBytes] = await Promise.all([
      Promise.all(layers.flatMap(l => [get(`texture.${l}.albedo`), get(`texture.${l}.normal`)])),
      get("sky.panorama"),
      get("sky.hdr"),
      get("runtime.havok"),
      get("character.odysseus"),
      get("animations.farshore-motion"),
      Promise.all([get("texture.hero.albedo"), get("texture.hero.orm")]),
      Promise.all(setIds.map(get)),
      get("model.props"),
      get("model.nature"),
      Promise.all(packIds.map(get)),
      Promise.all(extraIds.map(get)),
    ]);
    this.alive();
    this.extraBytes = new Map(extraIds.map((id, i) => [id, extraBytes[i]]));

    // 3. Build.
    const steps = this.module.controller ? 9 : 8;
    let step = 0;
    const built = (label: string) => store.stage("build", label, ++step, steps);
    store.stage("build", "Raising the island", 0, steps);
    await nextFrame();
    const physics = await PhysicsManager.create(scene, havokBytes);
    this.physics = physics;
    this.alive();
    built("Physics");
    const field = new TerrainField(this.region.terrain, 1);
    this.field = field;
    const albedo = await Promise.all(layers.map((l, i) => textureFromBytes(texBytes[i * 2], `${l}_albedo.webp`, scene)));
    const normal = await Promise.all(layers.map((l, i) => textureFromBytes(texBytes[i * 2 + 1], `${l}_normal.webp`, scene, { srgb: false })));
    this.alive();
    const terrainTextures: TerrainTextures = {
      albedo: [albedo[0], albedo[1], albedo[2], albedo[3]],
      normal: [normal[0], normal[1], normal[2], normal[3]],
      tile: [...terrainLayers.tile] as [number, number, number, number],
      grade: terrainLayers.grade.map(g => [...g] as [number, number, number, number]),
    };
    const terrain = buildTerrain(field, scene, terrainTextures);
    for (const chunk of terrain.chunks) physics.addStaticMesh(chunk, GROUP.terrain);
    store.set({ regionId: this.region.id, regionName: this.region.name, landmarks: this.region.landmarks.map(l => ({ id: l.id, name: l.name, icon: l.icon, at: [l.at[0], l.at[1]] as [number, number] })) });
    built("Terrain");

    const cam = new ThirdPersonCamera(scene, physics, field, 0);
    cam.reducedMotion = this.reducedMotion;
    cam.distance = this.prefs.distance;
    this.cam = cam;
    scene.activeCamera = cam.camera;

    const panorama = await textureFromBytes(panoBytes, "sky_upper.webp", scene, { srgb: true });
    const atmosphere = new Atmosphere(scene, cam.camera, asset("sky.hdr").url, panorama);
    this.atmosphere = atmosphere;
    atmosphere.apply(PRESET_BUDGET[this.preset]);
    for (const c of terrain.chunks) atmosphere.addCaster(c);
    built("Sky and light");

    this.ocean = new Ocean(scene, field, 0, PRESET_BUDGET[this.preset].waterStep);
    built("Sea");

    // Landmarks, vegetation and props.
    const textures: Record<string, TextureSet> = {};
    await Promise.all(
      sets.map(async (n, i) => {
        const [albedoT, normalT, armT] = await Promise.all([
          textureFromBytes(setBytes[i * 3], `${n}_albedo.webp`, scene),
          textureFromBytes(setBytes[i * 3 + 1], `${n}_normal.webp`, scene, { srgb: false }),
          textureFromBytes(setBytes[i * 3 + 2], `${n}_arm.webp`, scene, { srgb: false }),
        ]);
        textures[n] = { albedo: albedoT, normal: normalT, arm: armT };
      }),
    );
    const [propsContainer, natureContainer] = await Promise.all([loadContainer(propsBytes, scene, "props.glb"), loadContainer(natureBytes, scene, "nature.glb")]);
    this.alive();
    this.props = new ModelLibrary(propsContainer);
    this.nature = new ModelLibrary(natureContainer);
    const libraries: Record<string, ModelLibrary> = {};
    for (const [i, id] of packIds.entries()) {
      const lib = new ModelLibrary(await loadContainer(packBytes[i], scene, `${id}.glb`));
      libraries[id] = lib;
      this.libraries.push(lib);
    }
    this.alive();
    const budget = PRESET_BUDGET[this.preset];
    const build = this.module.build({ scene, field, physics, region: this.region, textures, props: this.props, nature: this.nature, rock: { albedo: albedo[3], normal: normal[3] }, grass: budget.grass, grassDistance: budget.grassDistance, particles: budget.particles, libraries });
    this.build = build;
    store.set({ mapImage: paintMap(field, build) });
    for (const m of build.casters) atmosphere.addCaster(m);
    this.anchors = this.region.interactables.flatMap(def => {
      const at = def.at ? new Vector3(def.at[0], def.at[1], def.at[2]) : build.anchors.get(def.id);
      if (!at) {
        console.warn(`[world] interactable ${def.id} has no anchor`);
        return [];
      }
      return [{ id: def.id, def, x: at.x, y: at.y, z: at.z }];
    });
    built("Landmarks and groves");

    // The hero.
    const [heroContainer, motionContainer] = await Promise.all([loadContainer(heroBytes, scene, "odysseus.glb"), loadContainer(motionBytes, scene, "farshore-motion.glb")]);
    this.alive();
    // One skeleton and one mesh per material: 13 skeletons and 13 draws become 1 and a handful.
    shareSkeleton(heroContainer);
    mergeByMaterial(heroContainer);
    const hero = new Hero(scene, heroContainer, motionContainer, motionBytes);
    this.hero = hero;
    // The outfit re-dyed bronze, gold, linen and navy (scripts/build-world-assets.mjs, "hero").
    const [outfitAlbedo, outfitOrm] = await Promise.all([
      textureFromBytes(outfitBytes[0], "hero_outfit_albedo.webp", scene, { invertY: false }),
      textureFromBytes(outfitBytes[1], "hero_outfit_orm.webp", scene, { srgb: false, invertY: false }),
    ]);
    hero.dress(outfitAlbedo, outfitOrm);
    for (const m of hero.meshes) atmosphere.addCaster(m);
    atmosphere.addCaster(hero.cape.mesh);

    // Where to begin: the save (validated), else the spawn on the beach.
    const save = await savePromise;
    this.alive();
    if (save) this.progress.restore(save);
    const start = this.startPoint(save);
    const player = new PlayerController(scene, physics, field, start.feet, { waterLevel: 0, wadeDepth: this.region.wadeDepth, killHeight: this.region.killHeight });
    this.player = player;
    player.events = {
      onLand: (_air, speed) => {
        if (this.shake) cam.jolt(Math.min(1, Math.max(0, (speed - 3) / 7)));
      },
      onRecover: reason => {
        // The controller has put him back on the last safe ground he stood on.
        this.perf?.hold(2);
        this.cam?.snap();
        this.hero?.reset(player.current, this.facing);
        this.store.toast("notice", reason === "sea" ? "The sea gives you back" : "You find your feet", "Back on firmer ground.");
      },
    };
    this.facing = start.yaw;
    cam.yaw = this.facing;
    hero.reset(start.feet, this.facing);
    this.applyProgressToWorld();
    built("The hero");

    // The region's people and their systems.
    if (this.module.controller) {
      this.controller = await this.module.controller.create(this, build, (label, done, total) => store.stage("people", label, done, total));
      this.alive();
      built("The townspeople");
    }
    // The wallet, pack and ship as the HUD and panels see them.
    let lastDrachmae = this.session.profile.economy.drachmae;
    this.undo.push(
      this.session.subscribe(p => {
        const delta = p.economy.drachmae - lastDrachmae;
        lastDrachmae = p.economy.drachmae;
        store.set({ profile: p, ...(delta ? { walletPulse: { delta, at: Date.now() } } : {}) });
      }),
    );
    store.set({ profile: this.session.profile });

    // Input, audio, performance.
    const input = new WorldInput(result.canvas, {
      onAction: a => this.onAction(a),
      onLockLost: () => this.onLockLost(),
      onLockChange: locked => store.set({ pointerLocked: locked }),
      onFilmKey: e => {
        if (this.controller?.filmKey?.(e)) return;
        if (e.code === "Escape" || e.code === "Enter" || e.code === "NumpadEnter" || e.code === "Space") {
          e.preventDefault();
          this.skipOpening();
        }
      },
    }, this.options.campaign?.inputProfile ?? "open-world");
    input.prefs = { sensitivity: this.prefs.sensitivity, invertY: this.prefs.invertY };
    input.attach();
    this.input = input;
    this.undo.push(() => input.dispose());
    this.audio = new WorldAudio(field);
    const unlock = () => this.audio?.unlock();
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    this.undo.push(() => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    });
    this.perf = new PerformanceManager(result.engine, scene, PRESET_BUDGET[this.preset]);
    this.undo.push(
      subscribeWorldPreferences(() => {
        this.prefs = readWorldPreferences();
        input.prefs = { sensitivity: this.prefs.sensitivity, invertY: this.prefs.invertY };
        cam.distance = this.prefs.distance;
        store.set({ devOverlay: this.devOverlay, presetChoice: this.prefs.preset });
        const want = this.prefs.preset === "auto" ? detected : this.prefs.preset;
        if (want !== this.preset) this.applyPreset(want);
      }),
    );
    const onVisibility = () => {
      if (document.hidden) {
        this.audio?.suspend();
        this.pause();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    this.undo.push(() => document.removeEventListener("visibilitychange", onVisibility));

    // Sun, the hero's lamp, two torches and the beacon can all reach one material.
    for (const m of scene.materials) if ("maxSimultaneousLights" in m) (m as PBRMaterial).maxSimultaneousLights = 6;

    // One physics step puts the static bodies in the broadphase before the first query.
    physics.step(STEP);
    await scene.whenReadyAsync(true);
    this.alive();
    built("Shaders compiled");
    await this.warmUp(start.feet);
    this.alive();
    built("View prepared");

    this.loadMs = performance.now() - this.bootStarted;
    this.player.interpolate(0, this.feet);
    this.shake = readArcadeLook().shake;
    store.set({ objective: this.progress.objective(), discovered: [...this.progress.discovered], lamp: this.progress.lamp, devOverlay: this.devOverlay, loadMs: Math.round(this.loadMs), completed: this.progress.completedAt !== null });
    this.runLoop();
    const resize = () => result.engine.resize();
    window.addEventListener("resize", resize);
    this.undo.push(() => window.removeEventListener("resize", resize));
    if (this.options.dev) (window as unknown as { __world?: WorldRuntime }).__world = this;
    console.info(`[world] ready in ${this.loadMs.toFixed(0)} ms on ${result.backend} (${result.renderer})${result.fallbackReason ? `; WebGPU skipped: ${result.fallbackReason}` : ""}; preset ${this.preset}${save ? "; save restored" : ""}`);
    if (this.controller?.begin) {
      // The loading screen goes; the controller decides what is seen first (a film takes the input back).
      this.play();
      this.controller.begin();
    } else if (!this.progress.openingSeen) this.playOpening();
    else this.play();
  }

  get devOverlay() {
    return this.options.dev && this.prefs.devOverlay;
  }

  /**
   * The ground under (x, z) near height `hint`: a quay, pier, deck or floor
   * (built colliders) if there is one, else the terrain. Null when there is
   * neither within reach (open water).
   */
  private groundAt(x: number, z: number, hint: number) {
    const field = this.field!;
    const terrain = field.heightAt(x, z);
    const top = Math.max(hint, terrain) + 2;
    const hit = this.physics?.raycast(new Vector3(x, top, z), new Vector3(x, Math.min(hint, terrain) - 2, z), GROUP.terrain | GROUP.solid | GROUP.prop);
    const y = hit ? Math.max(hit.hitPointWorld.y, terrain) : terrain;
    return y > 0.1 ? y : null;
  }

  /** Where play begins: the saved spot if it is sound ground, else the saved checkpoint, else the spawn. */
  private startPoint(save: WorldSave | null) {
    const field = this.field!;
    const place = (c: { at: readonly [number, number, number]; yaw: number }) => new Vector3(c.at[0], (this.groundAt(c.at[0], c.at[2], c.at[1]) ?? field.heightAt(c.at[0], c.at[2])) + 0.05, c.at[2]);
    const campaign = this.options.campaign?.start;
    if (campaign) return { feet: place(campaign), yaw: campaign.yaw };
    if (save) {
      const [x, y, z] = save.position;
      const ground = Number.isFinite(y) ? this.groundAt(x, z, y) : null;
      if (ground !== null && Math.abs(ground - y) < 0.6) return { feet: new Vector3(x, Math.max(y, ground) + 0.05, z), yaw: save.yaw };
      const cp = [this.region.spawn, ...this.region.checkpoints].find(c => c.id === save.checkpoint) ?? this.region.spawn;
      return { feet: place(cp), yaw: cp.yaw };
    }
    return { feet: place(this.region.spawn), yaw: this.region.spawn.yaw };
  }

  /** Show the world as the progress says: taken things gone, the lamp, the beacon. */
  private applyProgressToWorld() {
    const build = this.build!;
    const hero = this.hero!;
    for (const [id, meshes] of build.pickups) {
      const def = this.progress.interactable(id);
      const gone = !!def && !def.repeatable && this.progress.interacted.has(id);
      for (const m of meshes) m.setEnabled(!gone);
    }
    const lamp = this.progress.lamp;
    hero.lamp.carry(lamp !== "none");
    hero.lamp.setLit(lamp === "on");
    const beacon = build.flames.find(f => f.id === "beacon");
    if (beacon) {
      beacon.lit = this.progress.interacted.has("watchtower.survey");
      if (beacon.lit) beacon.level = 1;
    }
    for (const f of build.flames) {
      if (f.lit) f.particles?.start();
      else f.particles?.stop();
    }
    build.onProgress?.(this.progress.completedAt !== null);
  }

  /** The ground under (x, z): terrain or anything solid built on it (null in the sea). */
  groundHeight(x: number, z: number, hint = 30) {
    return this.field ? this.groundAt(x, z, hint) : null;
  }

  /** Put the hero at (x, z) on the ground, facing `yaw` (a film's cut, a checkpoint restart). */
  placeHero(x: number, z: number, yaw: number, hint = 30) {
    if (!this.field || !this.player) return;
    const y = this.groundAt(x, z, hint) ?? this.field.heightAt(x, z);
    this.placeAt(new Vector3(x, y + 0.05, z), yaw);
  }

  private placeAt(feet: Vector3, yaw: number) {
    this.perf?.hold(2);
    this.player!.teleport(feet);
    this.player!.interpolate(1, this.feet);
    this.facing = yaw;
    this.cam!.yaw = yaw;
    this.cam!.snap();
    this.hero!.reset(feet, yaw);
  }

  /**
   * WebGPU (and ANGLE) build a pipeline the first time each material, mesh layout
   * and pass meet: without this the first seconds of play run at a frame a second.
   * Behind the loading screen, render the island from every side and from above,
   * then keep rendering until a frame is quick (at most a few seconds).
   */
  private async warmUp(spawn: Vector3) {
    const cam = this.cam!;
    const camera = cam.camera;
    this.nature?.updateRanges(spawn.x, spawn.z);
    this.props?.updateRanges(spawn.x, spawn.z);
    const yaw = cam.yaw;
    for (let k = 0; k < 4; k++) {
      cam.yaw = yaw + (k * Math.PI) / 2;
      cam.snap();
      cam.update(STEP, spawn, false, false, 0);
      this.renderOnce();
      await nextFrame();
      this.alive();
    }
    // From above the island, looking down at it: everything at once in the frustum.
    cam.yaw = yaw;
    for (const [x, y, z] of [[0, 140, -150], [0, 140, 150]] as const) {
      camera.position.set(x, y, z);
      camera.setTarget(Vector3.Zero());
      this.renderOnce();
      await nextFrame();
      this.alive();
    }
    cam.snap();
    const until = performance.now() + 4000;
    let quick = 0;
    while (performance.now() < until && quick < 3) {
      const t0 = performance.now();
      cam.update(STEP, spawn, false, false, 0);
      this.renderOnce();
      await nextFrame();
      this.alive();
      quick = performance.now() - t0 < 40 ? quick + 1 : 0;
    }
  }

  /** One frame outside the render loop: WebGPU submits its uploads and passes at endFrame. */
  private renderOnce() {
    const engine = this.engine!;
    engine.beginFrame();
    this.scene!.render();
    engine.endFrame();
  }

  // ------------------------------------------------------------------ phases

  /** The opening film (also replayed from the pause menu). */
  playOpening() {
    const hero = this.hero!;
    const cam = this.cam!;
    if (!hero || !cam) return;
    cam.reducedMotion = this.reducedMotion;
    this.paused = false;
    this.overlay = null;
    this.input?.setContext("film");
    this.input?.releaseLock();
    // Where the camera will rest when play begins.
    cam.snap();
    cam.update(STEP, this.feet, false, false, 0);
    const rest = { pos: cam.camera.position.clone(), target: cam.camera.getTarget().clone() };
    const opening = this.region.opening;
    this.film = new OpeningFilm(cam.camera, this.feet.clone(), rest, this.reducedMotion, opening?.film ?? "shore", opening?.line);
    if ((opening?.pose ?? "getUp") === "getUp") hero.play("getUp", true);
    this.audio?.duck(true);
    this.store.set({ phase: "opening", reading: null, mapOpen: false, prompt: null, film: { title: false, line: null }, travel: null });
  }

  skipOpening() {
    if (!this.film) return;
    this.endOpening();
  }

  private endOpening() {
    this.film = null;
    this.hero?.release();
    this.cam?.snap();
    this.audio?.duck(false);
    if (!this.progress.openingSeen) {
      this.progress.openingSeen = true;
      this.requestSave();
    }
    this.store.set({ film: null });
    this.play();
    // The beach: the first place, and the first step of the objective.
    this.updatePlace(true);
  }

  /** Enter play: movement and look on, pointer lock on the next click. */
  play() {
    if (this.leaving) return;
    this.paused = false;
    this.input?.setContext(this.overlay === "panel" ? "pause" : "play");
    this.store.set({ phase: "playing", travel: null });
    this.clock.reset();
    this.audio?.resume();
    this.perf?.hold(3);
  }

  pause() {
    const phase = this.store.get().phase;
    if (this.paused || (phase !== "playing" && phase !== "opening")) return;
    if (this.film) this.endOpening();
    if (this.overlay === "panel") this.closeOverlay();
    this.paused = true;
    this.input?.setContext("pause");
    this.input?.releaseLock();
    this.store.set({ phase: "paused" });
    this.requestSave();
  }

  resume() {
    if (!this.paused) return;
    this.shake = readArcadeLook().shake;
    if (this.cam) this.cam.reducedMotion = this.reducedMotion;
    this.play();
    this.input?.requestLock();
  }

  /** The pointer lock went (Escape, alt-tab): close a panel if one is open, else pause. */
  private onLockLost() {
    // A panel released the pointer on purpose: Escape inside it is handled as an action.
    if (this.overlay === "panel" || this.leaving) return;
    if (this.overlay) {
      this.closeOverlay();
      return;
    }
    this.pause();
  }

  private closeOverlay() {
    if (!this.overlay) return;
    const was = this.overlay;
    if (was === "reading" || was === "panel") this.audio?.duck(false);
    this.audio?.cue("close", 0.6);
    this.overlay = null;
    const panel = this.store.get().panel;
    this.store.set({ reading: null, mapOpen: false, panel: null, dialogue: null, shop: null, shipyard: null });
    if (was === "panel") {
      if (panel && panel !== "inventory") this.controller?.closed();
      if (!this.paused && !this.leaving) {
        this.input?.setContext("play");
        this.input?.requestLock();
      }
    }
  }

  /**
   * Open a panel that takes the mouse: the pointer is released, movement
   * stops, the ambience ducks. Escape (the pause action) steps back or closes.
   */
  openPanel(kind: PanelKind, patch: Partial<ReturnType<WorldStore["get"]>> = {}) {
    if (this.leaving || this.paused || this.film) return false;
    if (this.overlay && this.overlay !== "panel") this.closeOverlay();
    const fresh = this.overlay !== "panel";
    this.overlay = "panel";
    if (fresh) {
      this.audio?.duck(true);
      this.audio?.cue("open", 0.5);
    }
    this.prompt = null;
    this.input?.setContext("pause");
    this.input?.releaseLock();
    this.store.set({ panel: kind, prompt: null, reading: null, mapOpen: false, ...patch });
    return true;
  }

  get panelOpen() {
    return this.overlay === "panel";
  }

  toggleMap() {
    if (this.overlay === "map") return this.closeOverlay();
    if (this.overlay === "reading" || this.overlay === "panel") this.closeOverlay();
    this.overlay = "map";
    this.audio?.cue("open", 0.6);
    this.store.set({ mapOpen: true, player: { x: this.feet.x, z: this.feet.z, yaw: this.facing }, discovered: [...this.progress.discovered] });
  }

  closePanel() {
    this.closeOverlay();
  }

  private onAction(action: Action) {
    const player = this.player;
    if (!player || this.film) return;
    if (this.paused) {
      if (action === "pause") this.resume();
      return;
    }
    // A panel that took the mouse: Escape steps back (a conversation's reply, the stall's tab) or closes.
    if (this.overlay === "panel") {
      if (action === "pause") {
        const panel = this.store.get().panel;
        if (panel && panel !== "inventory" && this.controller?.back()) return;
        this.closeOverlay();
      } else if (action === "inventory" && this.store.get().panel === "inventory") this.closeOverlay();
      return;
    }
    // With a panel open: its own key (or interact, or pause) closes it; nothing else moves.
    if (this.overlay) {
      if (action === "pause" || action === "interact" || (action === "map" && this.overlay === "map")) this.closeOverlay();
      else if (action === "map") this.toggleMap();
      return;
    }
    if (action !== "pause" && this.controller?.action?.(action)) return;
    switch (action) {
      case "pause":
        this.pause();
        break;
      case "jump":
        player.jump();
        break;
      case "crouch":
        player.toggleCrouch();
        break;
      case "camera":
        this.store.set({ cameraMode: this.cam!.toggleMode() });
        break;
      case "interact":
        this.interact();
        break;
      case "torch":
        this.toggleLamp();
        break;
      case "map":
        this.toggleMap();
        break;
      case "inventory":
        this.openPanel("inventory");
        break;
      default:
        break;
    }
  }

  /** Use something from the pack: food restores stamina, the lantern lights. */
  useItem(id: string) {
    const def = itemDef(id);
    if (!def?.use) return false;
    if (def.use.kind === "equip") {
      if (owned(this.session.live.economy, id) < 1) return false;
      if (this.progress.lamp === "none") this.progress.lamp = "off";
      this.closeOverlay();
      if (this.progress.lamp !== "on") this.toggleLamp();
      return true;
    }
    const player = this.player;
    if (!player) return false;
    if (player.stamina >= 0.999) {
      this.store.toast("notice", "Not hungry", "Keep it for the road.");
      return false;
    }
    const used = this.session.change(p => consume(p.economy, id));
    if (!used) return false;
    player.restoreStamina();
    this.store.toast("notice", `${def.name} eaten`, "Stamina restored.");
    return true;
  }

  private toggleLamp() {
    const hero = this.hero!;
    // A Greek lantern bought in the market is a lamp anywhere.
    if (this.progress.lamp === "none" && owned(this.session.live.economy, "greek-lantern") > 0) {
      this.progress.lamp = "off";
      hero.lamp.carry(true);
    }
    if (this.progress.lamp === "none") {
      this.store.toast("notice", "No lamp yet", "There may be one where the dark begins.");
      return;
    }
    this.progress.lamp = this.progress.lamp === "on" ? "off" : "on";
    hero.lamp.setLit(this.progress.lamp === "on");
    this.audio?.cue("lamp", 0.5);
    this.store.set({ lamp: this.progress.lamp });
  }

  // ------------------------------------------------------------------ interactions

  private interact() {
    const id = this.prompt;
    if (!id || this.leaving) return;
    if (this.controllerPrompt) {
      this.prompt = null;
      this.store.set({ prompt: null });
      this.controller?.interact(id);
      return;
    }
    const anchor = this.anchors.find(a => a.id === id);
    if (!anchor) return;
    const def = anchor.def;
    const can = this.progress.availability(id);
    if (!can.ok) {
      if (can.reason === "blocked") this.store.toast("notice", can.text ?? "Not yet");
      return;
    }
    // Face it, and act it out.
    this.facing = Math.atan2(anchor.x - this.feet.x, anchor.z - this.feet.z);
    const hero = this.hero!;
    const first = this.progress.interact(id);
    if (def.kind === "travel" && def.destination) {
      this.prompt = null;
      this.store.set({ prompt: null });
      void this.travel(def.destination);
      return;
    }
    if (this.controller?.use?.(def, first)) {
      this.prompt = null;
      this.store.set({ prompt: null });
      this.progressChanged(first);
      return;
    }
    switch (def.kind) {
      case "collect":
        hero.play("pickUp");
        this.after(0.6, () => this.takeAway(id));
        this.audio?.cue("pickup");
        if (first) this.store.toast("relic", def.title, "Added to your belongings");
        this.openReading(def);
        break;
      case "light":
        hero.play("pickUp");
        this.after(0.6, () => {
          this.takeAway(id);
          hero.lamp.carry(true);
          hero.lamp.setLit(true);
          this.store.set({ lamp: this.progress.lamp });
        });
        this.audio?.cue("pickup");
        this.openReading(def);
        break;
      case "survey": {
        hero.play("reach");
        const beacon = this.build!.flames.find(f => f.id === "beacon");
        this.after(0.7, () => {
          if (beacon) beacon.lit = true;
          this.audio?.cue("beacon");
        });
        this.openReading(def);
        break;
      }
      default:
        hero.play("reach");
        this.openReading(def);
        break;
    }
    this.prompt = null;
    this.store.set({ prompt: null });
    this.progressChanged(first);
  }

  private takeAway(id: string) {
    for (const m of this.build!.pickups.get(id) ?? []) {
      m.setEnabled(false);
      this.atmosphere?.removeCaster(m);
    }
  }

  /** A text panel from the region's systems (Leon's lesson). */
  showText(title: string, text: string) {
    if (this.overlay === "panel") this.closeOverlay();
    this.overlay = "reading";
    this.audio?.duck(true);
    this.audio?.cue("open", 0.5);
    this.store.set({ reading: { title, text }, mapOpen: false });
  }

  private openReading(def: InteractableDef) {
    this.overlay = "reading";
    this.audio?.duck(true);
    this.audio?.cue("open", 0.5);
    this.store.set({ reading: { title: def.title, text: def.text }, mapOpen: false });
  }

  /** After a discovery or an interaction: the objective, completion, the save. */
  /** A flag set by the region's systems (a conversation, a purchase): it may finish an objective step. */
  flagged() {
    this.progressChanged(true);
  }

  private progressChanged(changed: boolean) {
    if (!changed) return;
    const before = this.store.get().objective;
    const now = this.progress.objective();
    if (before) {
      for (const step of now.steps) {
        const was = before.steps.find(s => s.id === step.id);
        if (step.done && was && !was.done) this.store.toast("objective", step.label, now.title);
      }
    }
    const completed = this.progress.checkComplete();
    this.store.set({ objective: now, discovered: [...this.progress.discovered], lamp: this.progress.lamp, completed: this.progress.completedAt !== null });
    if (completed) {
      this.build?.onProgress?.(true);
      this.audio?.cue("complete");
      this.store.toast("complete", `${now.title}: complete`, this.region.id === "forgotten-shore" ? "The shore has told you everything it remembers. A boat waits on the beach." : "Saltspire knows your name now.", 8000);
    }
    this.requestSave();
  }

  private after(seconds: number, fn: () => void) {
    this.later.push({ at: this.time + seconds, fn });
  }

  /** Which landmark the hero is in; discovery, the location title and the checkpoint. */
  private updatePlace(force = false) {
    const lm = landmarkAt(this.region, this.feet.x, this.feet.z);
    const id = lm?.id ?? null;
    if (id === this.here && !force) return;
    this.here = id;
    if (!lm) {
      this.store.set({ location: null });
      return;
    }
    const discovered = this.progress.discover(lm.id);
    const last = this.lastTitle.get(lm.id) ?? -1e9;
    const fresh = discovered || this.time - last > 90;
    if (fresh) this.lastTitle.set(lm.id, this.time);
    this.store.set({ location: { id: lm.id, name: lm.name, epithet: lm.epithet }, locationFresh: fresh ? Date.now() : this.store.get().locationFresh });
    const cp = this.region.checkpoints.find(c => c.landmark === lm.id);
    let cpChanged = false;
    if (cp && this.progress.checkpoint !== cp.id) {
      this.progress.checkpoint = cp.id;
      cpChanged = true;
    }
    if (discovered) {
      this.audio?.cue("discovery", 0.8);
      this.progressChanged(true);
    } else if (cpChanged) this.requestSave();
  }

  /** The one prompt: nearest in reach, in front, in sight. */
  private updatePrompt() {
    const physics = this.physics!;
    const chestY = this.feet.y + 1.2;
    const candidates = this.anchors
      .filter(a => {
        const can = this.progress.availability(a.id);
        return can.ok || can.reason === "blocked";
      })
      .map(a => ({ id: a.id, x: a.x, y: a.y, z: a.z, radius: a.def.radius, facing: a.def.facing }));
    const visible = (id: string) => {
      const a = this.anchors.find(x => x.id === id)!;
      _from.set(this.feet.x, chestY, this.feet.z);
      _to.set(a.x, a.y, a.z);
      // Stop short of the anchor: it sits on the thing's surface.
      const len = Vector3.Distance(_from, _to);
      if (len > 0.35) _to.subtractInPlace(_from).scaleInPlace((len - 0.3) / len).addInPlace(_from);
      return !physics.raycast(_from, _to, GROUP.terrain | GROUP.solid);
    };
    const people = this.controller?.candidates() ?? [];
    for (const c of people) candidates.push({ id: c.id, x: c.x, y: c.y, z: c.z, radius: c.radius, facing: c.facing });
    const seen = (key: string) => (people.some(c => c.id === key) ? true : visible(key));
    const id = pickInteractable(candidates, { x: this.feet.x, y: chestY, z: this.feet.z, yaw: this.facing }, this.prompt, seen);
    const person = id ? people.find(c => c.id === id) : undefined;
    const label = person ? person.label : id ? this.anchors.find(x => x.id === id)!.def.label : null;
    let blocked: string | undefined;
    if (person) blocked = person.blocked;
    else if (id) {
      const can = this.progress.availability(id);
      blocked = can.ok ? undefined : can.reason === "blocked" ? can.text : undefined;
    }
    // Same thing, same words, same block: nothing to tell the HUD. (The block is compared too: it lifts
    // while the hero stands there, as when the crew catch up with him at the boat.)
    const shown = this.store.get().prompt;
    if (id === this.prompt && label === shown?.label && blocked === shown?.blocked) return;
    this.prompt = id;
    this.controllerPrompt = !!person;
    if (!id || !label) return this.store.set({ prompt: null });
    this.store.set({ prompt: { id, label, blocked } });
  }
  private controllerPrompt = false;

  /** Where the hero is looking (the prompt's thing), for the controller's camera and gestures. */
  get promptId() {
    return this.prompt;
  }

  // ------------------------------------------------------------------ save

  /** Save soon (coalesces bursts; never two writes at once). */
  requestSave() {
    if (!this.player || this.disposed || this.noSave) return;
    this.session.change(p => {
      const cp = this.progress.checkpoint;
      p.checkpoint = cp ? { region: this.region.id, id: cp } : p.checkpoint;
    }, { save: "soon" });
    if (this.saving) {
      this.saveAgain = true;
      return;
    }
    this.sinceSave = 0;
    const player = this.player;
    // A mid-air or in-sea position is not a place to wake up: use the last safe ground.
    const p = player.grounded && player.depth <= 0.05 ? this.feet : player.safe;
    const record = this.progress.toSave([p.x, p.y, p.z], this.facing);
    this.store.set({ saveState: "saving" });
    this.saving = storeWorldSave(record)
      .then(() => {
        this.store.set({ saveState: "saved" });
        window.setTimeout(() => {
          if (this.store.get().saveState === "saved") this.store.set({ saveState: "idle" });
        }, 2200);
      })
      .catch(error => {
        console.warn("[world] save failed", error);
        this.store.set({ saveState: "failed" });
      })
      .finally(() => {
        this.saving = null;
        if (this.saveAgain) {
          this.saveAgain = false;
          this.requestSave();
        }
      });
  }

  /** Wait for any save in flight, then write one more (leaving the island). */
  async saveAndWait() {
    if (this.saving) await this.saving.catch(() => undefined);
    this.requestSave();
    if (this.saving) await (this.saving as Promise<void>).catch(() => undefined);
  }

  /** Forget this island's progress (the pause menu asks first). The arcade's saves are untouched. */
  async restartIsland() {
    // No further writes from this visit: the page reloads onto a fresh island.
    this.noSave = true;
    this.store.set({ restarting: true });
    if (this.saving) await this.saving.catch(() => undefined);
    await clearWorldSave(this.region);
  }

  // ------------------------------------------------------------------ travel

  /** Sail to another region: save here, mark the destination, hand over to the page. */
  async travel(region: string) {
    if (this.leaving || !this.options.onTravel) return;
    this.leaving = true;
    this.closeOverlay();
    this.input?.setContext("film");
    this.input?.releaseLock();
    this.audio?.cue("open", 0.6);
    const names: Record<string, string> = { ithaca: "Saltspire, the Last Harbor", "forgotten-shore": "The Forgotten Shore" };
    this.store.set({ prompt: null, travel: { from: this.region.id, to: region, toName: names[region] ?? region, line: region === "ithaca" ? "A fishing boat, a fair wind, and the smoke of a town on the horizon." : "Back across the water to the shore that found you." } });
    this.leaving = false;
    await this.saveAndWait();
    this.leaving = true;
    this.session.unlock(region);
    this.session.setRegion(region);
    await this.session.flush();
    this.options.onTravel(region);
  }

  get isLeaving() {
    return this.leaving;
  }

  // ------------------------------------------------------------------ development tools

  private colliderViewer: { dispose(): void } | null = null;

  /** Development: draw every static collision shape (terrain, architecture, rocks, the hero's capsule stays hidden). */
  async showColliders(on: boolean) {
    if (!this.options.dev || !this.physics || !this.scene) return;
    this.store.set({ colliders: on });
    this.colliderViewer?.dispose();
    this.colliderViewer = null;
    if (!on) return;
    try {
      const { PhysicsViewer } = await import("@babylonjs/core/Debug/physicsViewer");
      // Switched off again, or the island closed, while the viewer loaded.
      if (this.disposed || !this.store.get().colliders || this.colliderViewer) return;
      const viewer = new PhysicsViewer(this.scene);
      for (const body of this.physics.staticBodies) viewer.showBody(body);
      this.colliderViewer = viewer;
    } catch (error) {
      console.warn("[world] collision view unavailable", error);
      this.store.set({ colliders: false });
    }
  }

  /** Development and acceptance tests: stand somewhere (on the built ground there). */
  devTeleport(x: number, z: number, yaw = this.facing, hint = 30) {
    if (!this.options.dev || !this.field) return false;
    const y = this.groundAt(x, z, hint);
    if (y === null) return false;
    this.placeAt(new Vector3(x, y + 0.05, z), yaw);
    return true;
  }

  /** Development: stamp this region's objective complete (tests the travel unlock without replaying it). */
  devComplete() {
    if (!this.options.dev || this.progress.completedAt !== null) return false;
    this.progress.completedAt = Date.now();
    this.build?.onProgress?.(true);
    this.progressChanged(true);
    this.requestSave();
    return true;
  }

  /** Development: press E (the acceptance tests use it to start a conversation). */
  devInteract() {
    if (this.options.dev) this.interact();
  }

  /** Development: back to where the island begins. */
  returnToSpawn() {
    if (!this.options.dev || !this.field) return;
    const [x, y, z] = this.region.spawn.at;
    this.placeAt(new Vector3(x, (this.groundAt(x, z, y) ?? this.field.heightAt(x, z)) + 0.05, z), this.region.spawn.yaw);
  }

  // ------------------------------------------------------------------ settings

  /** Change the graphics preset live (shadows, post-processing, resolution, grass distance). */
  applyPreset(preset: GraphicsPreset) {
    this.preset = preset;
    const budget = PRESET_BUDGET[preset];
    this.atmosphere?.apply(budget);
    this.perf?.setBudget(budget);
    for (const m of this.build?.casters ?? []) if (m.isEnabled()) this.atmosphere?.addCaster(m);
    this.store.set({ preset });
  }

  setPresetChoice(choice: PresetChoice) {
    writeWorldPreferences({ preset: choice });
  }

  // ------------------------------------------------------------------ the loop

  private runLoop() {
    const engine = this.engine!;
    const scene = this.scene!;
    this.lastFrame = performance.now();
    engine.runRenderLoop(() => {
      const now = performance.now();
      this.perf?.frame(now - this.lastFrame);
      this.lastFrame = now;
      const dt = Math.min(0.1, engine.getDeltaTime() / 1000);
      this.frame(dt);
      scene.render();
    });
  }

  private frame(dt: number) {
    const player = this.player!;
    const cam = this.cam!;
    const input = this.input!;
    const hero = this.hero!;
    const film = this.film;
    const running = !this.paused;
    if (running) {
      this.time += dt;
      if (!film) {
        input.takeLook(dt, this.look);
        if (!this.overlay) cam.look(this.look.yaw, this.look.pitch);
        const wheel = input.takeWheel();
        if (wheel && !this.overlay) cam.zoom(wheel);
        this.progress.playSeconds += dt;
        this.sinceSave += dt;
        if (this.sinceSave > AUTOSAVE_SECONDS) this.requestSave();
      }
      const t0 = performance.now();
      const alpha = this.clock.advance(dt, () => this.tick());
      this.physicsMs = performance.now() - t0;
      player.interpolate(alpha, this.feet);
      const puppet = this.controller?.puppet?.();
      if (puppet) {
        this.feet.copyFrom(puppet.feet);
        this.facing = puppet.yaw;
      }
      for (let i = this.later.length - 1; i >= 0; i--) {
        if (this.later[i].at > this.time) continue;
        const job = this.later.splice(i, 1)[0];
        job.fn();
      }
    }
    if (running) {
      this.build?.animate?.(dt, this.time);
      this.controller?.update(dt);
    }
    hero.update(this.driveFor(running ? dt : 0));
    if (film) {
      const f = film.update(dt);
      if (film.t >= film.riseAt) hero.release();
      const prev = this.store.get().film;
      if (!prev || prev.title !== f.title || prev.line !== f.line) this.store.set({ film: { title: f.title, line: f.line } });
      if (f.done) this.endOpening();
    } else if (!this.controller?.camera?.(running ? dt : 0)) cam.update(running ? dt : 0, this.feet, player.crouched, player.sprinting, Math.hypot(player.velocity.x, player.velocity.z));
    // A wall pushed the camera into his head (a narrow cella, the cave): hide him rather than fill the screen with him.
    const head = cam.camera.position;
    hero.setHidden(Math.hypot(head.x - this.feet.x, head.y - (this.feet.y + (player.crouched ? 1.1 : 1.55)), head.z - this.feet.z) < 0.62);
    this.inCave = this.caveFactor();
    this.atmosphere!.update(dt, this.inCave);
    this.updateFlames(dt);
    this.frameCount++;
    if (this.frameCount % 8 === 0) {
      const c = cam.camera.globalPosition;
      const scale = PRESET_BUDGET[this.preset].grassDistance / PRESET_BUDGET[this.builtPreset].grassDistance;
      this.nature?.updateRanges(c.x, c.z, scale);
      this.props?.updateRanges(c.x, c.z, scale);
    }
    if (running && !film && !this.leaving && !this.controller?.puppet?.()) {
      if (this.frameCount % 6 === 0) this.updatePlace();
      if (this.frameCount % 3 === 0 && !this.overlay) this.updatePrompt();
      for (const f of hero.footfalls) this.audio?.footstep(this.surfaceAt(f.position.x, f.position.z), f.intensity, f.side);
    }
    this.updateAudio(dt);
    this.publish();
  }

  /** One fixed step: input to intent, facing, the character controller, physics. */
  private tick() {
    const player = this.player!;
    const cam = this.cam!;
    const input = this.input!;
    const hero = this.hero!;
    if (this.scripted) {
      const len = Math.hypot(this.scripted.x, this.scripted.y);
      this.move.x = len ? this.scripted.x / len : 0;
      this.move.y = len ? this.scripted.y / len : 0;
      this.move.magnitude = Math.min(1, len);
    } else input.move(this.move);
    const yaw = cam.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    // Camera-relative: forward along the view, right = (cos, -sin) in Babylon's left-handed frame.
    let x = fz * this.move.x + fx * this.move.y;
    let z = -fx * this.move.x + fz * this.move.y;
    let magnitude = this.move.magnitude;
    if (hero.acting || this.film || this.overlay) x = z = magnitude = 0;
    const strafe = cam.mode === "shoulder" && !this.film;
    // Facing: toward the movement (explore), or the camera's heading (shoulder).
    if (strafe && !this.overlay) this.facing = turnToward(this.facing, yaw, 14, STEP);
    else if (magnitude > 0.05) this.facing = turnToward(this.facing, Math.atan2(x, z), player.sprinting ? 7 : 10, STEP);
    const intent = this.intent;
    intent.x = x;
    intent.z = z;
    intent.magnitude = magnitude;
    intent.sprint = this.scripted ? this.scripted.sprint : input.held("sprint") && !this.overlay;
    intent.strafe = strafe;
    intent.facingYaw = this.facing;
    this.controller?.steer?.(intent, STEP);
    intent.facingYaw = this.facing;
    if (!this.controller?.puppet?.()) player.step(STEP, intent);
    this.physics!.step(STEP);
  }

  /** What the foot lands on: the sea, a built floor, the wreck's planks, or the terrain's layer. */
  private surfaceAt(x: number, z: number): FootSurface {
    if (this.player!.depth > 0.08) return "water";
    const built = this.build?.surfaceAt?.(x, z, Number.isFinite(this.groundY) ? this.groundY : this.feet.y);
    if (built) return built;
    for (const s of this.build?.surfaces ?? []) if (Math.hypot(x - s.x, z - s.z) < s.r) return s.surface;
    const h = this.field!.heightAt(x, z);
    if (Number.isFinite(this.groundY) && this.groundY > h + 0.12) return "stone";
    const layer = this.field!.layerAt(x, z);
    return layer === "sand" ? "sand" : layer === "meadow" ? "grass" : "stone";
  }

  private updateAudio(dt: number) {
    const audio = this.audio;
    if (!audio) return;
    const weight = (id: string) => {
      const l = this.region.landmarks.find(m => m.id === id);
      if (!l) return 0;
      const d = Math.hypot(this.feet.x - l.at[0], this.feet.z - l.at[1]);
      return Math.max(0, Math.min(1, 1 - (d - l.radius) / 16));
    };
    let flame = 99;
    for (const f of this.build?.flames ?? []) if (f.lit) flame = Math.min(flame, Vector3.Distance(f.position, this.feet));
    // Every place's weight by its ambience: walking between them crossfades the beds.
    const zones: Partial<Record<Ambience, number>> = {};
    for (const l of this.region.landmarks) zones[l.ambience] = Math.max(zones[l.ambience] ?? 0, weight(l.id));
    // Indoors is a place, not a weight: only under the tavern's roof.
    zones.tavern = this.build?.indoorAt?.(this.feet.x, this.feet.z, this.feet.y) ? 1 : 0;
    audio.update(dt, { x: this.feet.x, y: this.feet.y, z: this.feet.z, grove: weight("grove"), temple: weight("temple"), cave: this.inCave, flame, zones, yaw: this.cam?.yaw });
  }

  private driveFor(dt: number): HeroDrive {
    const player = this.player!;
    let groundY = Number.NaN;
    if (player.grounded) {
      _from.set(this.feet.x, this.feet.y + 0.6, this.feet.z);
      _to.set(this.feet.x, this.feet.y - 0.6, this.feet.z);
      const hit = this.physics!.raycast(_from, _to, GROUP.terrain | GROUP.solid | GROUP.prop);
      if (hit) {
        groundY = hit.hitPointWorld.y;
        this.groundNormal.copyFrom(hit.hitNormalWorld);
      } else {
        const n = this.field!.normalAt(this.feet.x, this.feet.z, [0, 1, 0]);
        this.groundNormal.set(n[0], n[1], n[2]);
      }
    }
    this.groundY = groundY;
    if (!this.drive) {
      this.drive = { dt, feet: this.feet, velocity: player.velocity, facing: this.facing, grounded: true, airTime: 0, jumpStamp: 0, landStamp: 0, crouched: false, stamina: 1, strafe: false, lookAt: null, groundNormal: this.groundNormal, groundY, depth: 0 };
    }
    const d = this.drive;
    d.dt = dt;
    d.facing = this.facing;
    d.grounded = player.grounded || !!this.controller?.puppet?.();
    d.airTime = player.airTime;
    d.jumpStamp = player.jumpStamp;
    d.landStamp = player.landStamp;
    d.crouched = player.crouched;
    d.stamina = player.stamina;
    d.strafe = this.cam!.mode === "shoulder";
    d.groundY = groundY;
    d.depth = player.depth;
    // Look at what the prompt is about.
    const a = this.prompt ? this.anchors.find(x => x.id === this.prompt) : null;
    d.lookAt = a ? new Vector3(a.x, a.y, a.z) : null;
    return d;
  }

  /** How far inside the cave volume the hero stands (0 outside, 1 a metre past every wall). */
  private caveFactor() {
    const c = shading.cave;
    if (c.strength <= 0) return 0;
    const dx = this.feet.x - c.centre[0];
    const dz = this.feet.z - c.centre[2];
    const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    // Into the box's frame: local z along the cave's axis (yaw), x across it.
    const lz = dx * sn + dz * cs;
    const lx = dx * cs - dz * sn;
    const ly = this.feet.y + 1 - c.centre[1];
    const inside = Math.min(c.half[0] - Math.abs(lx), c.half[2] - Math.abs(lz), c.half[1] + 1 - Math.abs(ly));
    return Math.min(1, Math.max(0, inside / 2.5));
  }

  /** Torches, braziers and the beacon: ease toward lit or dark, flicker. */
  private updateFlames(dt: number) {
    const build = this.build;
    if (!build) return;
    const t = shading.time;
    for (const f of build.flames) {
      f.level += ((f.lit ? 1 : 0) - f.level) * (1 - Math.exp(-dt * 3));
      const flicker = 0.82 + 0.1 * Math.sin(t * 13.1 + f.phase) + 0.08 * Math.sin(t * 23.7 + f.phase * 2.3);
      f.light.intensity = f.intensity * f.level * flicker;
      f.core.isVisible = f.level > 0.05;
      f.core.scaling.y = f.core.scaling.x * 2 * (0.85 + 0.15 * flicker) * Math.max(0.2, f.level);
      if (f.particles) {
        if (f.lit && !f.particles.isStarted()) f.particles.start();
        else if (!f.lit && f.particles.isStarted()) f.particles.stop();
      }
    }
  }

  /** Push what the HUD shows to the store, only when it changed. */
  private publish() {
    const player = this.player!;
    const cam = this.cam!;
    // Compass: 0 = north (+Z), clockwise, rounded to 2 degrees.
    const heading = (Math.round((((((cam.yaw * 180) / Math.PI) % 360) + 360) % 360) / 2) * 2) % 360;
    const stamina = player.stamina >= 0.999 ? null : Math.round(player.stamina * 50) / 50;
    if (heading !== this.lastHeading || (stamina ?? 1) !== this.lastStamina) {
      this.lastHeading = heading;
      this.lastStamina = stamina ?? 1;
      this.store.set({ heading, stamina, staminaExhausted: player.exhausted });
    }
    if (this.overlay === "map" && this.frameCount % 10 === 0) this.store.set({ player: { x: Math.round(this.feet.x * 2) / 2, z: Math.round(this.feet.z * 2) / 2, yaw: Math.round(this.facing * 20) / 20 } });
    const now = performance.now();
    if (this.devOverlay && now - this.statsAt > 500) {
      this.statsAt = now;
      const engine = this.engine!;
      const scene = this.scene!;
      const v = player.velocity;
      this.store.set({
        stats: {
          backend: this.engineResult?.backend ?? "",
          renderer: this.engineResult?.renderer ?? "",
          fps: Math.round(engine.getFps()),
          frameMs: Math.round((this.perf?.averageMs ?? 0) * 10) / 10,
          drawCalls: this.perf?.drawCalls ?? 0,
          meshes: scene.meshes.length,
          activeMeshes: scene.getActiveMeshes().length,
          triangles: Math.round(scene.getActiveIndices() / 3),
          loadMs: Math.round(this.loadMs),
          scale: Math.round((this.perf?.scale ?? 1) * 100) / 100,
          position: [this.feet.x, this.feet.y, this.feet.z].map(n => Math.round(n * 10) / 10) as [number, number, number],
          velocity: [v.x, v.y, v.z].map(n => Math.round(n * 10) / 10) as [number, number, number],
          grounded: player.grounded,
          animation: this.hero?.state ?? "",
          physicsMs: Math.round(this.physicsMs * 100) / 100,
          preset: this.preset,
        },
      });
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.engine?.stopRenderLoop();
    for (const u of this.undo.splice(0).reverse()) {
      try {
        u();
      } catch {
        /* Keep disposing the rest. */
      }
    }
    this.colliderViewer?.dispose();
    try {
      this.controller?.dispose();
    } catch (error) {
      console.warn("[world] controller dispose", error);
    }
    this.controller = null;
    for (const lib of this.libraries) lib.dispose();
    this.libraries = [];
    this.extraBytes.clear();
    this.audio?.dispose();
    this.perf?.dispose();
    this.build?.dispose();
    this.props?.dispose();
    this.nature?.dispose();
    this.hero?.dispose();
    this.player?.dispose();
    this.cam?.dispose();
    this.atmosphere?.dispose();
    this.ocean?.dispose();
    this.physics?.dispose();
    this.scene?.dispose();
    disposeEngine(this.engineResult);
    // Drop every reference to what was built: if anything still holds this runtime
    // (a stale closure, a console entry), it holds an empty shell, not the island.
    this.engineResult = null;
    this.engine = null;
    this.scene = null;
    this.field = this.atmosphere = this.ocean = this.physics = null;
    this.player = this.hero = this.cam = this.input = null;
    this.build = this.props = this.nature = this.audio = this.perf = null;
    this.colliderViewer = null;
    this.film = null;
    this.drive = null;
    this.anchors = [];
    this.later = [];
    this.saving = null;
    if ((window as unknown as { __world?: WorldRuntime }).__world === this) delete (window as unknown as { __world?: WorldRuntime }).__world;
  }
}

/** Turn an angle toward a target at up to `rate` rad/s, easing in the last part. */
function turnToward(from: number, to: number, rate: number, dt: number) {
  const diff = wrap(to - from);
  const stepMax = rate * dt;
  const eased = diff * Math.min(1, dt * 14);
  const step = Math.abs(eased) > stepMax ? Math.sign(diff) * stepMax : eased;
  return wrap(from + step);
}

/** The island map: the terrain seen from above, shaded and coloured by its layers, as an image. */
function paintMap(field: TerrainField, build?: RegionBuild) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(size, size);
  const half = field.size / 2;
  const span = half * 0.82;
  const w = new Float32Array(4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px / (size - 1) - 0.5) * 2 * span;
      const z = (0.5 - py / (size - 1)) * 2 * span;
      const h = field.heightAt(x, z);
      let r: number, g: number, b: number;
      if (h < 0) {
        const d = Math.min(1, -h / 8);
        r = 70 - 40 * d;
        g = 150 - 60 * d;
        b = 160 - 40 * d;
      } else {
        field.weightsAt(x, z, w);
        // Sand, meadow, trail, rock.
        r = w[0] * 214 + w[1] * 150 + w[2] * 170 + w[3] * 186;
        g = w[0] * 194 + w[1] * 150 + w[2] * 140 + w[3] * 176;
        b = w[0] * 150 + w[1] * 92 + w[2] * 104 + w[3] * 156;
        // Hill shading from the north-west.
        const e = 1.5;
        const dx = field.heightAt(x + e, z) - field.heightAt(x - e, z);
        const dz = field.heightAt(x, z + e) - field.heightAt(x, z - e);
        const shade = Math.max(0.55, Math.min(1.25, 1 + (-dx * 0.7 + dz * 0.7) * 0.09));
        const lift = 0.9 + Math.min(0.25, h / 90);
        r *= shade * lift;
        g *= shade * lift;
        b *= shade * lift;
      }
      const k = (py * size + px) * 4;
      img.data[k] = Math.max(0, Math.min(255, r));
      img.data[k + 1] = Math.max(0, Math.min(255, g));
      img.data[k + 2] = Math.max(0, Math.min(255, b));
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (build?.paintMap) {
    const px = (x: number, z: number): [number, number] => [((x / span) * 0.5 + 0.5) * (size - 1), (0.5 - (z / span) * 0.5) * (size - 1)];
    build.paintMap(ctx, px, (size - 1) / (2 * span));
  }
  return { url: canvas.toDataURL("image/png"), span };
}

const nextFrame = () => new Promise<void>(r => requestAnimationFrame(() => r()));
