// The trials' air on Babylon: volumetric fog and light, and rain, over the
// scene the camera has drawn (the shaders are lib/render/storm-glsl.ts).
//
// The two passes are the first post-processes on the camera, so everything the
// default pipeline does (bloom, the grade, antialiasing) happens to the picture
// through the weather. The scene's own depth buffer is read back as a texture:
// nothing is drawn a second time for it.
//
// Spray, ribbons of wind and the glow of lamps are not solid and leave no depth,
// so fog laid over the finished picture would bury them under the fog of
// whatever stands far behind. They are drawn after the fog instead, straight
// into the composite's output with the scene's depth tested (`over`).

import { PostProcess } from "@babylonjs/core/PostProcesses/postProcess";
import { ShaderStore } from "@babylonjs/core/Engines/shaderStore";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import type { InternalTexture } from "@babylonjs/core/Materials/Textures/internalTexture";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Engine } from "@babylonjs/core/Engines/engine";
import type { Effect } from "@babylonjs/core/Materials/effect";
import type { Scene } from "@babylonjs/core/scene";
import { COMPOSITE_UNIFORMS, LAMPS, MARCH_UNIFORMS, compositeFragment, marchFragment } from "../../lib/render/storm-glsl.ts";

export type AirLook = {
  /** Fog at the sea's level (per metre), how fast it thins with height (1/m), how strongly it drifts (0 - 1). */
  density: number;
  thin: number;
  drift: number;
  /** The light it scatters: the sun's (linear, times its strength) and the sky's. */
  sun: Color3;
  sky: Color3;
  /** How tight the glow round the sun is (0 - 0.95). */
  lobe: number;
  /** The share of the sun's light the air past the last step takes (0 - 1). */
  far: number;
  /** A bank of weather across the way: where it starts along z, how deep its face is, its extra density; and the rain sheets in the air (0 - 3). */
  bankAt: number;
  bankFace: number;
  bankDensity: number;
  sheets: number;
  /** Rain on the glass of the eye: 0 - 1, a streak's length (m), its brightness, a drop's width (m). */
  rain: number;
  streak: number;
  shine: number;
  drop: number;
};

export type Lamp = { x: number; y: number; z: number; strength: number; colour: Color3 };

const STEPS = { low: 10, medium: 18, high: 26, cinematic: 36 } as const;
const LAYERS = { low: 3, medium: 5, high: 6, cinematic: 7 } as const;

export class StormAir {
  readonly look: AirLook = {
    density: 0.006, thin: 0.05, drift: 0.6, sun: new Color3(1, 1, 1), sky: new Color3(0.3, 0.35, 0.4), lobe: 0.72, far: 0.6,
    bankAt: 1e6, bankFace: 40, bankDensity: 0, sheets: 0, rain: 0, streak: 0.42, shine: 0.6, drop: 0.0035,
  };
  readonly lamps: Lamp[] = [];
  /** Lightning in the fog: where, its colour, how bright now (0: none). */
  readonly flash = { at: new Vector3(), colour: new Color3(1, 1, 1), power: 0, reach: 0.0009 };
  /** Meshes with no depth of their own, drawn after the fog. */
  readonly over: Mesh[] = [];
  private readonly march: PostProcess;
  private readonly composite: PostProcess;
  private readonly scene: Scene;
  private readonly camera: Camera;
  private depth: InternalTexture | null = null;
  private readonly inverse = new Matrix();
  private readonly axis = new Vector3(0, 1, 0);
  private readonly blown = new Vector3();
  private streamed = 0;
  private readonly lampAt = new Float32Array(LAMPS * 4);
  private readonly lampColour = new Float32Array(LAMPS * 4);

  constructor(scene: Scene, camera: Camera, tier: keyof typeof STEPS, private readonly light: DirectionalLight, private readonly shadows: ShadowGenerator | null, private readonly noise: BaseTexture) {
    this.scene = scene;
    this.camera = camera;
    const engine = scene.getEngine();
    const steps = STEPS[tier], rainLayers = LAYERS[tier];
    const march = `farshoreMarch${steps}${shadows ? "s" : ""}`, composite = `farshoreAir${rainLayers}`;
    ShaderStore.ShadersStore[`${march}FragmentShader`] = marchFragment({ steps, shadow: shadows ? "depth" : "none", far: 210 });
    ShaderStore.ShadersStore[`${composite}FragmentShader`] = compositeFragment({ rainLayers, sceneSampler: "sceneMap", fogSampler: "textureSampler" });
    const half = Constants.TEXTURETYPE_HALF_FLOAT;
    // A post-process's own ratio sizes what it reads: the march reads the full picture (whose depth it needs) and the
    // composite reads the half-size fog.
    this.march = new PostProcess(march, march, { uniforms: [...MARCH_UNIFORMS], samplers: ["depthMap", "noiseMap", "shadowMap"], size: 1, camera, samplingMode: Constants.TEXTURE_BILINEAR_SAMPLINGMODE, engine, reusable: false, textureType: half });
    this.composite = new PostProcess(composite, composite, { uniforms: [...COMPOSITE_UNIFORMS], samplers: ["sceneMap", "depthMap"], size: tier === "low" ? 0.4 : 0.5, camera, samplingMode: Constants.TEXTURE_BILINEAR_SAMPLINGMODE, engine, reusable: false, textureType: half });
    // Whenever the picture's target is made or resized, its depth goes into a texture the passes can read.
    this.march.onSizeChangedObservable.add(pp => {
      this.depth = pp.inputTexture.createDepthStencilTexture(0, false, false, 1, Constants.TEXTUREFORMAT_DEPTH32_FLOAT);
    });
    this.march.onApplyObservable.add(effect => this.bindMarch(effect));
    this.composite.onApplyObservable.add(effect => this.bindComposite(effect));
    this.composite.onAfterRenderObservable.add(() => this.drawOver());
  }

  /**
   * Move the air on: `wind` is what the fog and the rain are carried by (m/s), `eye` how the camera itself moves
   * (m/s). Call once a frame before the render.
   */
  update(dt: number, wind: Vector3, eye: Vector3, fall = 9) {
    this.blown.x -= wind.x * dt * 0.8;
    this.blown.y += dt * 0.35;
    this.blown.z -= wind.z * dt * 0.8;
    // The way the drops go past the eye; they come from the opposite side.
    const x = wind.x - eye.x, y = -fall - eye.y, z = wind.z - eye.z, speed = Math.hypot(x, y, z) || 1;
    // Eased: a jolt of the camera must not make the whole sky's rain leap.
    const k = 1 - Math.exp(-dt * 7);
    this.axis.x += (-x / speed - this.axis.x) * k;
    this.axis.y += (-y / speed - this.axis.y) * k;
    this.axis.z += (-z / speed - this.axis.z) * k;
    this.axis.normalize();
    this.streamed = (this.streamed + speed * dt) % 7200;
    this.look.streak = Math.min(1.1, Math.max(0.24, speed / 42));
  }

  private bindMarch(effect: Effect) {
    const { look, light, shadows, scene, camera, flash } = this;
    scene.getTransformMatrix().invertToRef(this.inverse);
    effect.setMatrix("invViewProjection", this.inverse);
    if (this.depth) effect._bindTexture("depthMap", this.depth);
    effect.setTexture("noiseMap", this.noise);
    if (shadows) {
      effect.setTexture("shadowMap", shadows.getShadowMap()!);
      effect.setMatrix("lightMatrix", shadows.getTransformMatrix());
      const near = light.getDepthMinZ(camera);
      effect.setFloat4("shadowInfo", near, near + light.getDepthMaxZ(camera), 0.004, 160);
    }
    const eye = camera.globalPosition, d = light.direction;
    effect.setVector3("eye", eye);
    const l = Math.hypot(d.x, d.y, d.z) || 1;
    effect.setFloat4("sunDir", -d.x / l, -d.y / l, -d.z / l, look.far);
    effect.setFloat4("sunColour", look.sun.r, look.sun.g, look.sun.b, 1);
    effect.setFloat4("skyColour", look.sky.r, look.sky.g, look.sky.b, 1);
    effect.setFloat4("air", look.density, look.thin, 0, look.lobe);
    effect.setFloat4("bank", look.bankAt, look.bankFace, look.bankDensity, look.sheets);
    effect.setFloat4("drift", this.blown.x, this.blown.y, this.blown.z, look.drift);
    effect.setFloat4("flash", flash.at.x, flash.at.y, flash.at.z, flash.power);
    effect.setFloat4("flashColour", flash.colour.r, flash.colour.g, flash.colour.b, flash.reach);
    for (let i = 0; i < LAMPS; i++) {
      const lamp = this.lamps[i], o = i * 4;
      this.lampAt[o + 3] = lamp ? lamp.strength : 0;
      if (!lamp) continue;
      this.lampAt[o] = lamp.x;
      this.lampAt[o + 1] = lamp.y;
      this.lampAt[o + 2] = lamp.z;
      this.lampColour[o] = lamp.colour.r;
      this.lampColour[o + 1] = lamp.colour.g;
      this.lampColour[o + 2] = lamp.colour.b;
    }
    effect.setFloatArray4("lampAt", this.lampAt);
    effect.setFloatArray4("lampColour", this.lampColour);
  }

  private bindComposite(effect: Effect) {
    const { look, light, camera, flash } = this;
    effect.setTextureFromPostProcess("sceneMap", this.march);
    if (this.depth) effect._bindTexture("depthMap", this.depth);
    effect.setMatrix("invViewProjection", this.inverse);
    effect.setVector3("eye", camera.globalPosition);
    const d = light.direction, l = Math.hypot(d.x, d.y, d.z) || 1;
    effect.setFloat4("sunDir", -d.x / l, -d.y / l, -d.z / l, 0);
    effect.setFloat4("sunColour", look.sun.r, look.sun.g, look.sun.b, 1);
    effect.setFloat4("skyColour", look.sky.r, look.sky.g, look.sky.b, 1);
    effect.setFloat4("flash", 0, 0, 0, flash.power);
    effect.setFloat4("flashColour", flash.colour.r, flash.colour.g, flash.colour.b, 0);
    effect.setFloat4("rainAxis", this.axis.x, this.axis.y, this.axis.z, this.streamed);
    effect.setFloat4("rain", look.rain, look.streak, look.shine, look.drop);
    const w = this.composite.width, h = this.composite.height;
    effect.setFloat4("fogSize", w, h, 1 / w, 1 / h);
  }

  /** The things with no depth of their own, over the fogged picture, hidden by whatever stands before them. */
  private drawOver() {
    if (!this.over.length || !this.depth) return;
    const engine = this.scene.getEngine() as Engine, gl = engine._gl as WebGL2RenderingContext;
    const depth = this.depth._hardwareTexture?.underlyingResource as WebGLTexture | undefined;
    if (!depth) return;
    // The target the composite has just filled is still bound. Nothing reads the depth while it is attached here.
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    engine.setDepthBuffer(true);
    engine.setDepthWrite(false);
    engine.depthCullingState.depthMask = false;
    for (const mesh of this.over) {
      if (!mesh.isEnabled() || !mesh.isVisible) continue;
      mesh.computeWorldMatrix();
      for (const sub of mesh.subMeshes) mesh.render(sub, true);
    }
    engine.setAlphaMode(Constants.ALPHA_DISABLE);
    engine.setDepthBuffer(false);
    engine.applyStates();
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, null, 0);
  }

  dispose() {
    this.march.dispose(this.camera);
    this.composite.dispose(this.camera);
    this.depth = null;
  }
}
