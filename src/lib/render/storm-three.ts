import * as THREE from "three";
import { LAMPS, compositeFragment, marchFragment } from "./storm-glsl.ts";

/**
 * The trials' air for the worlds three.js draws (the garden, the cave, the
 * hall): the fog, light and rain of storm-glsl.ts, over a scene drawn into a
 * high-range picture with its depth kept.
 *
 * The light in the fog is the scene's own: `light` is a directional light that
 * already throws shadows, and the march reads the very map its surfaces are
 * shaded with, so a beam stands in the air exactly where it falls on the floor.
 */

export type Lamp = { x: number; y: number; z: number; strength: number; colour: THREE.Color };

const vertexShader = "varying vec2 vUV; void main() { vUV = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const QUALITY = { cinematic: { steps: 26, rain: 6, samples: 4, fog: 0.5 }, balanced: { steps: 15, rain: 4, samples: 2, fog: 0.4 } } as const;

export class Atmosphere {
  readonly look = {
    /** Fog at `ground` (per metre), how fast it thins with height (1/m), the ground's level, how much it drifts (0 - 1). */
    density: 0.02, thin: 0.1, ground: 0, drift: 0.6,
    /** The light it scatters (linear): from the beam, and from all round. */
    sun: new THREE.Color(1, 1, 1), sky: new THREE.Color(0.1, 0.1, 0.12),
    /** How tight the glow toward the light is (0 - 0.95), and the share of it that air outside the shadow map takes. */
    lobe: 0.6, far: 0.5,
    /** Rain: its amount and its sheets (0 - 1), a streak's brightness, a drop's width (m). */
    rain: 0, sheets: 0, shine: 0.85, drop: 0.0024,
  };
  readonly lamps: Lamp[] = [];
  /** How brightly the shadowed lamp given as `options.spot` stands in the fog; its place, cone and colour are the light's own. */
  spotPower = 0;
  readonly flash = { at: new THREE.Vector3(), colour: new THREE.Color(0.7, 0.8, 1), power: 0, reach: 0.002 };
  private readonly renderer: THREE.WebGLRenderer;
  private readonly light: THREE.DirectionalLight;
  private readonly spot: THREE.SpotLight | null;
  private readonly picture: THREE.WebGLRenderTarget;
  private readonly fog: THREE.WebGLRenderTarget;
  private readonly fogScale: number;
  private readonly march: THREE.ShaderMaterial;
  private readonly composite: THREE.ShaderMaterial;
  private readonly noise: THREE.DataTexture;
  private readonly quad: THREE.Mesh;
  private readonly stage = new THREE.Scene();
  private readonly lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly blown = new THREE.Vector3();
  private readonly axis = new THREE.Vector3(0, 1, 0);
  private readonly eyeWas = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly size = new THREE.Vector2();
  private streamed = 0;

  constructor(renderer: THREE.WebGLRenderer, light: THREE.DirectionalLight, quality: keyof typeof QUALITY, options: { far: number; rain: boolean; grain: number; spot?: THREE.SpotLight }) {
    this.renderer = renderer;
    this.light = light;
    this.spot = options.spot ?? null;
    const Q = QUALITY[quality], rainLayers = options.rain ? Q.rain : 0;
    this.fogScale = Q.fog;
    this.picture = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.samples, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.fog = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.noise = driftNoise();
    const v4 = () => ({ value: new THREE.Vector4() }), shared = { depthMap: { value: this.picture.depthTexture }, invViewProjection: { value: new THREE.Matrix4() }, eye: { value: new THREE.Vector3() }, sunDir: v4(), sunColour: v4(), skyColour: v4(), flash: v4(), flashColour: v4() };
    this.march = new THREE.ShaderMaterial({
      vertexShader, fragmentShader: marchFragment({ steps: Q.steps, shadow: "compare", far: options.far, grain: options.grain, spot: !!options.spot }), depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { ...shared, noiseMap: { value: this.noise }, shadowMap: { value: null }, lightMatrix: { value: new THREE.Matrix4() }, air: v4(), bank: v4(), drift: v4(), shadowInfo: { value: new THREE.Vector4(1, 2, 0.0015, 1) }, lampAt: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, lampColour: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, ...(options.spot ? { spotMap: { value: null }, spotMatrix: { value: new THREE.Matrix4() }, spotAt: v4(), spotWay: v4(), spotColour: v4() } : {}) },
    });
    this.composite = new THREE.ShaderMaterial({
      vertexShader, depthTest: false, depthWrite: false,
      fragmentShader: compositeFragment({ rainLayers, sceneSampler: "sceneMap", fogSampler: "fogMap" }).replace("gl_FragColor = vec4(colour, 1.0);", "gl_FragColor = vec4(colour, 1.0);\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>"),
      uniforms: { ...shared, sceneMap: { value: this.picture.texture }, fogMap: { value: this.fog.texture }, rainAxis: v4(), rain: v4(), fogSize: v4(), grade: v4() },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.march);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  /** Move the air on: `wind` carries the fog and the rain, `fall` is how fast the drops come down (m/s in the scene's own units). */
  update(dt: number, wind: THREE.Vector3, camera: THREE.Camera, fall = 9) {
    if (dt <= 0) return;
    const at = this.tmp.setFromMatrixPosition(camera.matrixWorld), way = at.clone().sub(this.eyeWas).divideScalar(dt);
    if (way.length() > 60) way.set(0, 0, 0);
    this.eyeWas.copy(at);
    this.blown.x -= wind.x * dt * 0.8;
    this.blown.y += dt * 0.2;
    this.blown.z -= wind.z * dt * 0.8;
    const come = new THREE.Vector3(way.x - wind.x, fall + way.y, way.z - wind.z), speed = come.length() || 1;
    this.axis.lerp(come.divideScalar(speed), 1 - Math.exp(-dt * 7)).normalize();
    this.streamed = (this.streamed + speed * dt) % 7200;
    this.composite.uniforms.rain.value.y = Math.min(1.1, Math.max(0.2, speed / 42));
  }

  /** The scene, through the air, to the screen. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const { renderer, look, march, composite, light, flash } = this, M = march.uniforms, C = composite.uniforms;
    renderer.getDrawingBufferSize(this.size);
    const w = this.size.x, h = this.size.y, fw = Math.max(2, Math.round(w * this.fogScale)), fh = Math.max(2, Math.round(h * this.fogScale));
    if (this.picture.width !== w || this.picture.height !== h) {
      this.picture.setSize(w, h);
      this.fog.setSize(fw, fh);
    }
    renderer.setRenderTarget(this.picture);
    renderer.render(scene, camera);

    M.invViewProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    M.eye.value.setFromMatrixPosition(camera.matrixWorld);
    const sun = this.tmp.setFromMatrixPosition(light.matrixWorld).sub(new THREE.Vector3().setFromMatrixPosition(light.target.matrixWorld)).normalize();
    M.sunDir.value.set(sun.x, sun.y, sun.z, look.far);
    M.sunColour.value.set(look.sun.r, look.sun.g, look.sun.b, 1);
    M.skyColour.value.set(look.sky.r, look.sky.g, look.sky.b, 1);
    M.flash.value.set(flash.at.x, flash.at.y, flash.at.z, flash.power);
    M.flashColour.value.set(flash.colour.r, flash.colour.g, flash.colour.b, flash.reach);
    M.air.value.set(look.density, look.thin, look.ground, look.lobe);
    M.bank.value.set(1e6, 1, 0, look.sheets);
    M.drift.value.set(this.blown.x, this.blown.y, this.blown.z, look.drift);
    const eye = light.shadow.camera;
    M.lightMatrix.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
    M.shadowMap.value = light.shadow.map?.depthTexture ?? null;
    if (this.spot) {
      const lamp = this.spot, lens = lamp.shadow.camera, at = this.tmp.setFromMatrixPosition(lamp.matrixWorld), way = new THREE.Vector3().setFromMatrixPosition(lamp.target.matrixWorld).sub(at).normalize(), map = lamp.shadow.map?.depthTexture ?? null;
      M.spotAt.value.set(at.x, at.y, at.z, map ? this.spotPower : 0);
      M.spotWay.value.set(way.x, way.y, way.z, Math.cos(lamp.angle));
      M.spotColour.value.set(lamp.color.r, lamp.color.g, lamp.color.b, Math.cos(lamp.angle * (1 - lamp.penumbra)));
      M.spotMatrix.value.multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse);
      M.spotMap.value = map ?? M.shadowMap.value;
    }
    for (let i = 0; i < LAMPS; i++) {
      const lamp = this.lamps[i];
      M.lampAt.value[i].set(lamp?.x ?? 0, lamp?.y ?? 0, lamp?.z ?? 0, lamp?.strength ?? 0);
      if (lamp) M.lampColour.value[i].set(lamp.colour.r, lamp.colour.g, lamp.colour.b, 1);
    }
    this.quad.material = march;
    renderer.setRenderTarget(this.fog);
    renderer.render(this.stage, this.lens);

    C.rainAxis.value.set(this.axis.x, this.axis.y, this.axis.z, this.streamed);
    C.rain.value.set(look.rain, C.rain.value.y || 0.4, look.shine, look.drop);
    C.fogSize.value.set(fw, fh, 1 / fw, 1 / fh);
    this.quad.material = composite;
    renderer.setRenderTarget(null);
    renderer.render(this.stage, this.lens);
  }

  dispose() {
    this.picture.depthTexture?.dispose();
    this.picture.dispose();
    this.fog.dispose();
    this.noise.dispose();
    this.march.dispose();
    this.composite.dispose();
    this.quad.geometry.dispose();
  }
}

/** Three channels of cloudy noise that tile without a seam. */
function driftNoise(n = 128) {
  const data = new Uint8Array(n * n * 4), lattice = (seed: number) => {
    let s = seed;
    return Float32Array.from({ length: n * n }, () => ((s = (s * 16807) % 2147483647) / 2147483647));
  };
  for (let ch = 0; ch < 3; ch++) {
    const grid = lattice(1301 + ch * 977), out = new Float32Array(n * n);
    let lo = 9, hi = -9;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let sum = 0, weight = 1;
      for (let cells = 4 << (ch === 2 ? 1 : 0); cells <= 64; cells *= 2) {
        const fx = (x / n) * cells, fy = (y / n) * cells, ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
        const at = (i: number, j: number) => grid[((iy + j) % cells) * n + ((ix + i) % cells)];
        sum += weight * ((at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b);
        weight *= 0.52;
      }
      out[y * n + x] = sum;
      lo = Math.min(lo, sum);
      hi = Math.max(hi, sum);
    }
    for (let i = 0; i < n * n; i++) data[i * 4 + ch] = Math.round((255 * (out[i] - lo)) / (hi - lo));
  }
  for (let i = 0; i < n * n; i++) data[i * 4 + 3] = 255;
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
