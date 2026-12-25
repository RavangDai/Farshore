// The voyage's light (graphics upgrade, 2026-12-19): how the sun's shadows soften,
// where the sky's light cannot reach, the light the sunlit deck throws back up,
// and the sun itself through the rigging.
//
//   softShadows   one map round the ship (MEDIUM), or cascades from the deck to the
//                 islands, with contact-hardening penumbrae on CINEMATIC (PCSS: sharp
//                 where a rope meets the plank, soft a mast's height away)
//   occlusion     screen-space ambient occlusion (SSAO2, CINEMATIC)
//   bounce        global illumination from reflective shadow maps: the sun's light
//                 thrown back off the deck, the hull and the sail (CINEMATIC)
//   SunShafts     god rays through the sail, the rigging and the islands, and a lens
//                 flare on the sun (the routes that can see it)
//
// Each is built once, before the scene compiles, and never toggled during the film,
// so the pre-roll compiles every shader it needs.

import type { Scene } from "@babylonjs/core/scene";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Material } from "@babylonjs/core/Materials/material";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { SSAO2RenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline";
import "@babylonjs/core/Rendering/geometryBufferRendererSceneComponent";
import { ReflectiveShadowMap } from "@babylonjs/core/Rendering/reflectiveShadowMap";
import { GIRSM } from "@babylonjs/core/Rendering/GlobalIllumination/giRSM";
import { GIRSMManager } from "@babylonjs/core/Rendering/GlobalIllumination/giRSMManager";
import { VolumetricLightScatteringPostProcess } from "@babylonjs/core/PostProcesses/volumetricLightScatteringPostProcess";
import { LensFlareSystem } from "@babylonjs/core/LensFlares/lensFlareSystem";
import { LensFlare } from "@babylonjs/core/LensFlares/lensFlare";
import "@babylonjs/core/LensFlares/lensFlareSystemSceneComponent";
// The flare looks for the sun past its blockers with a picking ray.
import "@babylonjs/core/Culling/ray";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { paintedTexture } from "../world/environment/world-materials.ts";
import type { TierBudget } from "../../lib/story/voyage-quality.ts";

/**
 * The sun's shadows: a single filtered map, or cascades (optionally contact-hardening) out to the islands.
 * `people` are those aboard: half the triangles of a frame, and their shadows only fall in the distant
 * cascade when the camera stands well off her, so otherwise they are left out of it.
 */
export function softShadows(sun: DirectionalLight, B: TierBudget, near: AbstractMesh[], far: AbstractMesh[], people?: { meshes: Set<AbstractMesh>; distant: () => boolean }): ShadowGenerator {
  const receive = (m: AbstractMesh) => {
    // An instance receives through its source mesh.
    if (m.getClassName() !== "InstancedMesh") m.receiveShadows = true;
  };
  if (B.cascades > 0) {
    const csm = new CascadedShadowGenerator(B.shadows, sun);
    csm.numCascades = B.cascades;
    // Most of the map on the ship (a rope's shadow on the deck), the last cascade reaching the island ahead.
    csm.lambda = 0.9;
    csm.shadowMaxZ = 650;
    csm.stabilizeCascades = true;
    csm.cascadeBlendPercentage = 0.08;
    csm.depthClamp = true;
    csm.bias = 0.0012;
    csm.normalBias = 0.018;
    if (B.contactHardening) {
      csm.useContactHardeningShadow = true;
      csm.contactHardeningLightSizeUVRatio = 0.04;
      csm.penumbraDarkness = 0.92;
    } else csm.usePercentageCloserFiltering = true;
    csm.filteringQuality = B.contactHardening ? ShadowGenerator.QUALITY_LOW : ShadowGenerator.QUALITY_MEDIUM;
    const nearCasters = near.filter(m => !m.material?.disableDepthWrite);
    const farCasters = far.filter(m => !m.material?.disableDepthWrite);
    for (const m of [...nearCasters, ...farCasters]) csm.addShadowCaster(m, false);
    for (const m of [...near, ...far]) {
      receive(m);
    }
    // The islands are hundreds of metres away. Draw them in the distant cascade only. With two cascades that one
    // also begins on the ship (about 40 m out), so it keeps her, and her people only when she is seen from afar.
    const shadowMap = csm.getShadowMap();
    if (shadowMap) {
      const everyone = B.cascades === 3 ? farCasters : [...farCasters, ...nearCasters];
      const unmanned = B.cascades === 3 || !people ? everyone : everyone.filter(m => !people.meshes.has(m));
      shadowMap.getCustomRenderList = layer => {
        if (layer < B.cascades - 1) return nearCasters;
        return people?.distant() ? everyone : unmanned;
      };
    }
    return csm;
  }
  const gen = new ShadowGenerator(B.shadows, sun);
  gen.usePercentageCloserFiltering = true;
  gen.filteringQuality = ShadowGenerator.QUALITY_LOW;
  gen.bias = 0.0015;
  gen.normalBias = 0.02;
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 120;
  sun.autoCalcShadowZBounds = true;
  for (const m of near) {
    if (!m.material?.disableDepthWrite &&
        (m.material?.needAlphaTesting() || m.getBoundingInfo().boundingSphere.radiusWorld > 0.24)) {
      gen.addShadowCaster(m, false);
    }
    receive(m);
  }
  return gen;
}

/**
 * Screen-space ambient occlusion: contact darkening where Kael stands, under the benches, round the cargo.
 * From the geometry buffer (the one the bounce light fills), never the pre-pass: a pre-pass compiles a second
 * PBR shader for every material, and with the sun's cascaded shadows Direct3D (ANGLE, Windows) cannot compile
 * it ("input array signature parameter cannot be indexed dynamically"), so it never becomes ready.
 */
export function occlusion(scene: Scene, camera: Camera, samples: number) {
  const ssao = new SSAO2RenderingPipeline("voyage-ssao", scene, { ssaoRatio: 0.38, blurRatio: 0.38 }, [camera], true, Constants.TEXTURETYPE_HALF_FLOAT);
  // In metres: the scale of a bench, a coil of rope, the gap between strakes; nothing past the ship's length.
  ssao.radius = 0.85;
  ssao.totalStrength = 1.05;
  ssao.base = 0.12;
  ssao.samples = 8;
  // First in the chain, so the scene is drawn into its target: the picture's multisampling has to be set here.
  ssao.textureSamples = samples;
  ssao.maxZ = 80;
  ssao.minZAspect = 0.4;
  ssao.epsilon = 0.02;
  ssao.expensiveBlur = false;
  ssao.bilateralSamples = 8;
  ssao.bilateralSoften = 0.6;
  ssao.bilateralTolerance = 0.35;
  return ssao;
}

/**
 * Bounce light: the sun's light thrown back off what it falls on (reflective shadow maps). The map sees the
 * ship only, at the ship's scale, so its few hundred samples land on planks and canvas rather than spread over
 * an island a kilometre off.
 */
export function bounce(scene: Scene, sun: DirectionalLight, sources: AbstractMesh[], receivers: Iterable<Material>, strength: number) {
  // Babylon toggles the RSM light's shadowEnabled every draw. A separate light keeps it from
  // invalidating the real sun's shadow defines on all scene materials every frame.
  const light = new DirectionalLight("voyage-bounce-sun", sun.direction.clone(), scene);
  light.position.copyFrom(sun.position);
  light.diffuse.copyFrom(sun.diffuse);
  light.intensity = sun.intensity;
  light.shadowEnabled = false;
  light.setEnabled(false);
  const rsm = new ReflectiveShadowMap(scene, light, { width: 256, height: 256 });
  for (const m of sources) rsm.addMesh(m);
  // Its targets are the light's view of the planking only: rain and spray drawn into them write no flux or
  // normal ("active draw buffers with missing fragment shader outputs").
  const mrt = (rsm as unknown as { _mrt?: { renderParticles: boolean; renderSprites: boolean } })._mrt;
  if (mrt) {
    mrt.renderParticles = false;
    mrt.renderSprites = false;
  }
  const gi = new GIRSM(rsm);
  gi.numSamples = 64;
  gi.radius = 0.12;
  gi.intensity = 0.32 * strength;
  gi.edgeArtifactCorrection = 0.12;
  gi.rotateSample = true;
  gi.noiseFactor = 120;
  const engine = scene.getEngine();
  const size = () => ({ width: Math.max(2, Math.floor(engine.getRenderWidth() * 0.4)), height: Math.max(2, Math.floor(engine.getRenderHeight() * 0.4)) });
  const manager = new GIRSMManager(scene, size(), { width: 128, height: 72 }, 256);
  manager.addGIRSM(gi);
  for (const material of receivers) manager.addMaterial(material);
  manager.enableBlur = true;
  manager.blurKernel = 8;
  manager.enable = true;
  const resize = engine.onResizeObservable.add(() => {
    const renderList = scene.geometryBufferRenderer?.getGBuffer().renderList ?? null;
    manager.setOutputDimensions(size());
    const buffer = scene.geometryBufferRenderer?.getGBuffer();
    if (buffer) buffer.renderList = renderList;
  });
  return {
    manager,
    rsm,
    dispose() {
      engine.onResizeObservable.remove(resize);
      manager.dispose();
      gi.dispose();
      rsm.dispose();
      light.dispose();
    },
  };
}

const rgba = (c: Color3, a: number) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;

/**
 * The sun as the camera sees it, for the light shafts (the post-process radiates from this disc) and the lens
 * flare (which looks for it past the sail and the islands). It sits on the sky, `distance` along the sun's
 * direction from the camera, so it never comes nearer as she sails.
 */
export class SunShafts {
  readonly disc: Mesh;
  private readonly rays: VolumetricLightScatteringPostProcess | null;
  private readonly flare: LensFlareSystem | null;
  private readonly owned: { dispose(): void }[] = [];
  private readonly dir: Vector3;
  private readonly strength: number = 0;
  private readonly camera: Camera;

  constructor(scene: Scene, camera: Camera, opts: { dir: readonly [number, number, number]; colour: Color3; shafts: number; rays: boolean; flare: boolean; excluded: AbstractMesh[]; blockers: AbstractMesh[] }) {
    this.dir = new Vector3(...opts.dir).normalize();
    this.camera = camera;
    const disc = (this.disc = CreatePlane("voyage-sun-disc", { size: 70 }, scene));
    const tex = paintedTexture("voyage-sun-disc", scene, 128, 128, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.18, rgba(opts.colour, 1));
      g.addColorStop(0.45, rgba(opts.colour, 0.35));
      g.addColorStop(1, rgba(opts.colour, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }, true);
    const m = new StandardMaterial("voyage-sun-disc", scene);
    m.disableLighting = true;
    m.emissiveTexture = tex;
    m.opacityTexture = tex;
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.fogEnabled = false;
    m.disableDepthWrite = true;
    disc.material = m;
    disc.billboardMode = Mesh.BILLBOARDMODE_ALL;
    disc.isPickable = false;
    disc.applyFog = false;
    // Never drawn in the picture: the sky has its own sun, behind the clouds (clouds.ts), and this one would lie
    // over them. It writes colour in the shafts' own pass alone.
    m.disableColorWrite = true;
    this.owned.push(disc, m, tex);

    // The light's own pass at half size; the picture it is laid over at full size and in half floats (one ratio
    // for both, and the default bytes, sent every sunlit crossing through a half-size 8-bit copy of itself).
    this.rays = opts.rays
      ? new VolumetricLightScatteringPostProcess("voyage-sun-shafts", { postProcessRatio: 1, passRatio: 0.5 }, camera, disc, 64, Texture.BILINEAR_SAMPLINGMODE, scene.getEngine(), false, scene, Constants.TEXTURETYPE_HALF_FLOAT)
      : null;
    if (this.rays) {
      this.rays.exposure = this.strength = 0.12 + 0.22 * opts.shafts;
      this.rays.decay = 0.968;
      this.rays.weight = 0.55;
      this.rays.density = 0.94;
      this.rays.excludedMeshes = opts.excluded;
      const pass = this.rays.getPass();
      pass.onBeforeRenderObservable.add(() => { m.disableColorWrite = false; });
      pass.onAfterRenderObservable.add(() => { m.disableColorWrite = true; });
    }

    this.flare = opts.flare ? new LensFlareSystem("voyage-sun-flare", disc, scene) : null;
    if (this.flare) {
      const ghost = (name: string, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) => {
        const t = paintedTexture(name, scene, 128, 128, paint, true);
        this.owned.push(t);
        return t;
      };
      const glow = ghost("voyage-flare-glow", (ctx, w, h) => {
        const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        // A falloff close to exponential: a bright core, no visible rim.
        g.addColorStop(0, "rgba(255,255,255,0.9)");
        g.addColorStop(0.08, "rgba(255,255,255,0.42)");
        g.addColorStop(0.22, "rgba(255,255,255,0.12)");
        g.addColorStop(0.5, "rgba(255,255,255,0.025)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      });
      const ring = ghost("voyage-flare-ring", (ctx, w, h) => {
        const g = ctx.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w / 2);
        g.addColorStop(0, "rgba(255,255,255,0)");
        g.addColorStop(0.75, "rgba(255,255,255,0.22)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      });
      const hex = ghost("voyage-flare-iris", (ctx, w, h) => {
        ctx.fillStyle = "rgba(255,255,255,0.16)";
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + 0.3;
          ctx[k ? "lineTo" : "moveTo"](w / 2 + Math.cos(a) * w * 0.45, h / 2 + Math.sin(a) * h * 0.45);
        }
        ctx.fill();
      });
      const c = opts.colour;
      const tint = (k: number) => new Color3(Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k));
      const strength = 0.35 + 0.65 * opts.shafts;
      new LensFlare(0.2, 0, tint(0.5 * strength), "", this.flare).texture = glow;
      new LensFlare(0.05, 0.35, tint(0.22 * strength), "", this.flare).texture = hex;
      new LensFlare(0.09, 0.6, tint(0.14 * strength), "", this.flare).texture = ring;
      new LensFlare(0.035, 0.85, tint(0.18 * strength), "", this.flare).texture = hex;
      new LensFlare(0.14, 1.25, tint(0.1 * strength), "", this.flare).texture = ring;
      // The sail, Kael and the islands hide the sun (and its flare); nothing small is tested.
      const blockers = new Set(opts.blockers);
      this.flare.meshesSelectionPredicate = m => blockers.has(m) && m.isVisible && m.isEnabled();
    }
  }

  /** Each frame, before the render: the disc on the sky behind the camera's view of the sun, `through` (0 - 1) of it past the clouds. */
  update(camera: Camera, through = 1) {
    this.disc.position.copyFrom(camera.globalPosition).addInPlace(this.dir.scale(900));
    // Never quite whole: a mesh leaving full visibility has its shader's defines looked at again.
    this.disc.visibility = Math.min(0.98, 0.08 + 0.9 * through);
    if (this.rays) this.rays.exposure = this.strength * (0.3 + 0.7 * through);
  }

  dispose() {
    this.flare?.dispose();
    this.rays?.dispose(this.camera);
    for (const o of this.owned) o.dispose();
  }
}
