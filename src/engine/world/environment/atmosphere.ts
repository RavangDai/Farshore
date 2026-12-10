// EnvironmentManager's light and air: sky dome, sun, image-based light,
// shadows, fog and the post-processing pipeline, all re-configurable per
// graphics preset at run time (presets really change what is drawn).

import { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { HDRCubeTexture } from "@babylonjs/core/Materials/Textures/hdrCubeTexture";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { SSAO2RenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
import "@babylonjs/core/Rendering/prePassRendererSceneComponent";
import "@babylonjs/core/Rendering/geometryBufferRendererSceneComponent";
import "@babylonjs/core/Rendering/depthRendererSceneComponent";
// SSAO's geometry buffer draws to several targets at once: both engines need their multi-render extension.
import "@babylonjs/core/Engines/Extensions/engine.multiRender";
import "@babylonjs/core/Engines/WebGPU/Extensions/engine.multiRender";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { shading, worldPlugin } from "./world-material-plugin.ts";
import type { PresetBudget } from "../settings/world-preferences.ts";

/**
 * Where the sun is. The sky panorama's sun sits at azimuth 0.59 rad (atan2(z, x)), 48 degrees up;
 * the sky and the image-based light are turned by SKY_TURN so it lands west-north-west, behind the
 * temple as you climb from the beach. The direct light is a little lower for longer shadows.
 */
const PANORAMA_SUN = 0.59;
const SUN_AZIMUTH = 2.7;
export const SKY_TURN = SUN_AZIMUTH - PANORAMA_SUN;
const SUN_ELEVATION = (36 * Math.PI) / 180;
export const TOWARD_SUN = new Vector3(Math.cos(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION), Math.sin(SUN_ELEVATION), Math.sin(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION));

/** Linear-space colours. */
const HAZE = new Color3(0.62, 0.7, 0.78);
const SUN_COLOUR = new Color3(1.0, 0.88, 0.72);

export class Atmosphere {
  readonly sun: DirectionalLight;
  readonly sky: Mesh;
  readonly environment: HDRCubeTexture;
  shadows: CascadedShadowGenerator | null = null;
  pipeline: DefaultRenderingPipeline | null = null;
  ssao: SSAO2RenderingPipeline | null = null;
  private casters = new Set<AbstractMesh>();
  private scene: Scene;
  private camera: Camera;
  private budget: PresetBudget | null = null;
  /** 0 outside, 1 deep in the cave: the eye adapts. */
  private caveAdapt = 0;

  constructor(scene: Scene, camera: Camera, hdrUrl: string, panorama: Texture) {
    this.scene = scene;
    this.camera = camera;
    scene.clearColor = new Color4(HAZE.r, HAZE.g, HAZE.b, 1);
    scene.ambientColor = new Color3(0, 0, 0);

    // Image-based light, prefiltered on load (the filtering shaders exist in GLSL and WGSL).
    this.environment = new HDRCubeTexture(hdrUrl, scene, 256, false, true, false, true);
    this.environment.rotationY = SKY_TURN;
    scene.environmentTexture = this.environment;
    scene.environmentIntensity = 0.95;

    this.sun = new DirectionalLight("sun", TOWARD_SUN.scale(-1), scene);
    this.sun.position = TOWARD_SUN.scale(120);
    this.sun.diffuse = SUN_COLOUR;
    this.sun.specular = SUN_COLOUR;
    this.sun.intensity = 3.1;

    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogColor = HAZE.clone();
    scene.fogDensity = 0.0042;

    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.05;
    ip.contrast = 1.12;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = 1.6;
    ip.vignetteStretch = 0.4;
    ip.vignetteColor = new Color4(0.05, 0.03, 0.02, 0);

    this.sky = this.makeSky(panorama);
    shading.haze = [HAZE.r, HAZE.g, HAZE.b];
    shading.sun = [TOWARD_SUN.x, TOWARD_SUN.y, TOWARD_SUN.z];
    shading.sunGlow = [1.0, 0.78, 0.5];
  }

  /** A dome drawn from the panorama's upper half, turned to match the light. */
  private makeSky(panorama: Texture) {
    const rings = 24, segs = 64, radius = 950;
    const positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [];
    for (let i = 0; i <= rings; i++) {
      // Elevation from 8 degrees below the horizon (a skirt the sea hides) to the zenith.
      const t = i / rings;
      const e = -0.14 + t * (Math.PI / 2 + 0.14);
      const v = Math.max(0, e) / (Math.PI / 2);
      for (let j = 0; j <= segs; j++) {
        const u = j / segs;
        const theta = u * Math.PI * 2 - Math.PI + SKY_TURN;
        const x = Math.cos(theta) * Math.cos(e), y = Math.sin(e), z = Math.sin(theta) * Math.cos(e);
        positions.push(x * radius, y * radius, z * radius);
        normals.push(-x, -y, -z);
        uvs.push(u, v);
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a = i * (segs + 1) + j, b = a + 1, c = a + segs + 1, d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const mesh = new Mesh("sky", this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.indices = indices;
    vd.applyToMesh(mesh);
    const mat = new PBRMaterial("sky", this.scene);
    mat.unlit = true;
    mat.albedoTexture = panorama;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    mat.disableDepthWrite = true;
    worldPlugin(mat)?.setSurface("sky");
    mesh.material = mat;
    mesh.infiniteDistance = true;
    mesh.isPickable = false;
    mesh.applyFog = false;
    mesh.renderingGroupId = 0;
    mesh.alwaysSelectAsActiveMesh = true;
    return mesh;
  }

  addCaster(mesh: AbstractMesh) {
    this.casters.add(mesh);
    this.shadows?.addShadowCaster(mesh, false);
  }
  removeCaster(mesh: AbstractMesh) {
    this.casters.delete(mesh);
    this.shadows?.removeShadowCaster(mesh, false);
  }

  /** Rebuilds shadows and post-processing for a preset. */
  apply(budget: PresetBudget) {
    this.budget = budget;
    this.shadows?.dispose();
    this.shadows = null;
    if (budget.shadows) {
      const s = new CascadedShadowGenerator(budget.shadows.size, this.sun);
      s.numCascades = budget.shadows.cascades;
      s.shadowMaxZ = budget.shadows.distance;
      s.lambda = 0.85;
      s.stabilizeCascades = true;
      s.cascadeBlendPercentage = 0.08;
      s.bias = 0.004;
      s.normalBias = 0.018;
      s.usePercentageCloserFiltering = true;
      s.filteringQuality = budget.shadows.soft ? CascadedShadowGenerator.QUALITY_MEDIUM : CascadedShadowGenerator.QUALITY_LOW;
      s.darkness = 0.12;
      s.transparencyShadow = false;
      s.enableSoftTransparentShadow = false;
      for (const m of this.casters) s.addShadowCaster(m, false);
      // Babylon draws every caster into every cascade. Each cascade is a box in the
      // light's space: a caster whose bounding sphere lies outside it (to the sides, or
      // beyond its far end) cannot shadow anything in it, so it is left out of that pass.
      // Casters between the light and the box still draw. Same picture, far fewer draws.
      const map = s.getShadowMap();
      if (map) {
        const lists: AbstractMesh[][] = [];
        const v = new Vector3();
        map.getCustomRenderList = (layer, list, length) => {
          const view = s.getCascadeViewMatrix(layer), lo = s.getCascadeMinExtents(layer), hi = s.getCascadeMaxExtents(layer);
          if (!view || !lo || !hi || !list) return null;
          const out = (lists[layer] ??= []);
          out.length = 0;
          for (let i = 0; i < length; i++) {
            const m = list[i] as AbstractMesh;
            const sphere = m.getBoundingInfo().boundingSphere;
            Vector3.TransformCoordinatesToRef(sphere.centerWorld, view, v);
            const r = sphere.radiusWorld;
            if (v.x + r < lo.x || v.x - r > hi.x || v.y + r < lo.y || v.y - r > hi.y || v.z - r > hi.z) continue;
            out.push(m);
          }
          return out;
        };
      }
      this.shadows = s;
    }

    this.pipeline?.dispose();
    this.pipeline = new DefaultRenderingPipeline("world", true, this.scene, [this.camera]);
    const p = this.pipeline;
    p.samples = budget.msaa;
    p.fxaaEnabled = true;
    p.bloomEnabled = budget.bloom;
    if (budget.bloom) {
      p.bloomThreshold = 0.88;
      p.bloomWeight = 0.22;
      p.bloomKernel = 48;
      p.bloomScale = 0.5;
    }
    p.sharpenEnabled = budget.sharpen;
    if (budget.sharpen) {
      p.sharpen.edgeAmount = 0.18;
      p.sharpen.colorAmount = 1;
    }
    p.imageProcessingEnabled = true;
    p.grainEnabled = false;
    p.chromaticAberrationEnabled = false;

    this.ssao?.dispose();
    this.ssao = null;
    if (budget.ssao) {
      const ssao = new SSAO2RenderingPipeline("ssao", this.scene, { ssaoRatio: budget.ssao === "full" ? 1 : 0.5, blurRatio: budget.ssao === "full" ? 1 : 0.5 }, [this.camera], false);
      ssao.radius = 1.4;
      ssao.totalStrength = 0.9;
      ssao.base = 0.12;
      ssao.samples = budget.ssao === "full" ? 16 : 10;
      ssao.maxZ = 90;
      ssao.expensiveBlur = budget.ssao === "full";
      this.ssao = ssao;
    }
  }

  /** Per frame: sky time, the cave's eye adaptation. */
  update(dt: number, inCave: number) {
    shading.time += dt;
    const k = 1 - Math.exp(-dt * 1.4);
    this.caveAdapt += (inCave - this.caveAdapt) * k;
    const ip = this.pipeline?.imageProcessing ?? this.scene.imageProcessingConfiguration;
    ip.exposure = 1.05 + this.caveAdapt * 1.1;
  }

  dispose() {
    this.ssao?.dispose();
    this.pipeline?.dispose();
    this.shadows?.dispose();
    this.environment.dispose();
    this.sky.material?.dispose(true, true);
    this.sky.dispose();
    this.sun.dispose();
  }

  get preset() {
    return this.budget;
  }
}
