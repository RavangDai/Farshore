// The crossing's moving sky (graphics upgrade): a procedural cloud deck and the
// shadows it throws.
//
//   - The noise: one tiling texture, painted in code at build (no file), its four
//     channels value noise at 4, 8, 16 and 32 cells a tile: one fetch is four
//     octaves of fractal noise.
//   - The deck (SkyCloudPlugin, on the sky dome): every pixel of the sky casts its
//     view ray onto a plane of cloud `height` metres up, reads the noise there
//     (warped by itself so the shapes billow), and lights it: thin edges towards
//     the sun glow, the side away from it darkens (the cloud a little way towards
//     the sun shades it), lightning lights it from inside. It drifts with the wind.
//     Behind it hangs the sun itself (or the moon): a disc in a tight halo, which the
//     clouds pass over (`sunThrough` tells the light shafts how much of it is showing).
//   - The shadows (CloudShadePlugin, on every lit PBR material): the same deck,
//     read where the sun's ray from the surface meets it, dims the sun's light (its
//     `shadow`), so the shade of each cloud crosses the sea, the islands and the
//     ship. Only the sun: the sky's and the lantern's light are untouched.
//
// Everything is a function of the film's time (`state.time`): render(t) stays pure.
// The plugins read one shared state, so moving the clouds re-dirties no material.

import type { Scene } from "@babylonjs/core/scene";
import type { Material } from "@babylonjs/core/Materials/material";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { RegisterClass } from "@babylonjs/core/Misc/typeStore";
import { seeded } from "./sky.ts";

/** What the deck looks like and where it is, shared by every plugin of a scene. Write it each frame; nothing re-dirties. */
export type CloudState = {
  noise: Texture;
  /** The noise's own pixels (NOISE across), for what the CPU needs to know of the deck. */
  pixels: Uint8Array;
  /** World metres per noise tile. */
  scale: number;
  /** The deck's height, m. */
  height: number;
  /** How much of the sky it covers, 0 - 1 (the weather's `clouds`). */
  cover: number;
  /** The wind's drift, m/s (x, z). */
  drift: [number, number];
  /** The film's time, s. */
  time: number;
  /** The direction to the sun (normalized), and whether it is up (0 - 1). */
  sun: [number, number, number, number];
  /** The sun's disc as the sky shows it: its colour (linear, already dimmed by an overcast) and its radius (radians). */
  disc: [number, number, number, number];
  /** The lit and the shadowed cloud colours (linear), the deck's opacity. */
  lit: [number, number, number, number];
  dark: [number, number, number];
  /** How much a cloud dims the sun's light below it (0: no cloud shadows). */
  shade: number;
  /** Lightning inside the deck: the direction from the camera to the strike, and its flash (0 - 1). */
  flash: [number, number, number, number];
  /** A break torn in the deck: the direction to its middle (normalized) and how open (0 - 1). */
  break?: [number, number, number, number];
};

const STATES = new WeakMap<Scene, CloudState>();
const NOISE = 256;

/**
 * The noise tile: four channels of tiling value noise (4, 8, 16, 32 cells), smooth-stepped between lattice
 * points. Deterministic for a seed.
 */
export function noisePixels(size: number, seed: number) {
  const random = seeded(seed);
  const out = new Uint8Array(size * size * 4);
  [4, 8, 16, 32].forEach((cells, ch) => {
    const lattice = Array.from({ length: cells * cells }, () => random());
    const at = (i: number, j: number) => lattice[((j % cells) + cells) % cells * cells + (((i % cells) + cells) % cells)];
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * cells, j = Math.floor(gy), fy = gy - j, sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * cells, i = Math.floor(gx), fx = gx - i, sx = fx * fx * (3 - 2 * fx);
        const top = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
        const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
        out[(y * size + x) * 4 + ch] = Math.round((top + (bottom - top) * sy) * 255);
      }
    }
  });
  return out;
}

/** The scene's cloud state (and its noise texture), made once. */
export function cloudState(scene: Scene, seed: number, init: Omit<CloudState, "noise" | "pixels" | "time" | "flash">): CloudState {
  const size = NOISE, pixels = noisePixels(size, seed);
  const noise = RawTexture.CreateRGBATexture(pixels, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  noise.name = "voyage-cloud-noise";
  noise.wrapU = noise.wrapV = Texture.WRAP_ADDRESSMODE;
  noise.anisotropicFilteringLevel = 4;
  const state: CloudState = { ...init, noise, pixels, time: 0, flash: [0, 1, 0, 0] };
  STATES.set(scene, state);
  return state;
}

/** How far the deck has drifted (tiles, wrapped: the noise tiles, so it stays small however long the film). */
const drifted = (s: CloudState, axis: 0 | 1) => ((((-s.drift[axis] * s.time) / s.scale) % 1) + 1) % 1;

/** How much of the sun shows through the deck from (x, y, z), 0 - 1: the shader's density along the ray to it. */
export function sunThrough(s: CloudState, x: number, y: number, z: number) {
  const ox = drifted(s, 0), oz = drifted(s, 1), threshold = 0.68 - 0.32 * s.cover;
  const read = (u: number, v: number, c: number) => {
    const px = (u - Math.floor(u)) * NOISE - 0.5, py = (v - Math.floor(v)) * NOISE - 0.5, i = Math.floor(px), j = Math.floor(py), f = px - i, g = py - j;
    const at = (a: number, b: number) => s.pixels[(((b + NOISE) % NOISE) * NOISE + ((a + NOISE) % NOISE)) * 4 + c] / 255;
    return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g;
  };
  let open = 0;
  // Its middle and four points of its rim, so it dims as a cloud's edge crosses it rather than blinking out.
  for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const r = s.disc[3] * 2.2, dy = Math.max(0, s.sun[1] + b * r), reach = (s.height - y) / (dy + 0.09);
    const u = (x + (s.sun[0] + a * r) * reach) / s.scale + ox, v = (z + s.sun[2] * reach) / s.scale + oz;
    const n0 = read(u, v, 0), n1 = read(u, v, 1);
    const u2 = u * 2.71 + (n0 - 0.5) * 0.22 + 0.37 + ox * 0.35, v2 = v * 2.71 + (n1 - 0.5) * 0.22 + 0.71 + oz * 0.35;
    const f = n0 * 0.48 + n1 * 0.26 + read(u, v, 2) * 0.14 + read(u, v, 3) * 0.06 + read(u2, v2, 1) * 0.1 + read(u2, v2, 2) * 0.07 + read(u2, v2, 3) * 0.04 - 0.105;
    const k = Math.min(1, Math.max(0, (f - threshold) / 0.16));
    open += 1 - k * k * (3 - 2 * k);
  }
  return open / 5;
}

export function disposeClouds(scene: Scene) {
  STATES.get(scene)?.noise.dispose();
  STATES.delete(scene);
}

const UNIFORMS = [
  { name: "fs_cloud", size: 4, type: "vec4" },
  { name: "fs_cloudSun", size: 4, type: "vec4" },
  { name: "fs_cloudLit", size: 4, type: "vec4" },
  { name: "fs_cloudDark", size: 4, type: "vec4" },
  { name: "fs_cloudFlash", size: 4, type: "vec4" },
  { name: "fs_cloudBreak", size: 4, type: "vec4" },
  { name: "fs_sunDisc", size: 4, type: "vec4" },
];

// The deck's density at a point of its plane (world x, z): 0 clear to 1 thick.
const DENSITY = /* glsl */ `
uniform sampler2D fs_cloudNoise;
float fsCloudDensity(vec2 xz) {
  vec2 uv = xz * fs_cloud.z + fs_cloud.xy;
  vec4 n = texture2D(fs_cloudNoise, uv);
  // Warped by itself (the shapes billow and curl), and a finer layer drifting a little faster.
  vec4 m = texture2D(fs_cloudNoise, uv * 2.71 + (n.xy - 0.5) * 0.22 + vec2(0.37, 0.71) + fs_cloud.xy * 0.35);
  float f = dot(n, vec4(0.48, 0.26, 0.14, 0.06)) + dot(m, vec4(0.0, 0.1, 0.07, 0.04)) - 0.105;
  float threshold = mix(0.68, 0.36, fs_cloud.w);
  return smoothstep(threshold, threshold + 0.16, f);
}
`;

function bindState(ubo: UniformBuffer, s: CloudState) {
  ubo.updateFloat4("fs_cloud", drifted(s, 0), drifted(s, 1), 1 / s.scale, s.cover);
  ubo.updateFloat4("fs_sunDisc", s.disc[0], s.disc[1], s.disc[2], s.disc[3]);
  ubo.updateFloat4("fs_cloudSun", s.sun[0], s.sun[1], s.sun[2], s.sun[3]);
  ubo.updateFloat4("fs_cloudLit", s.lit[0], s.lit[1], s.lit[2], s.lit[3]);
  ubo.updateFloat4("fs_cloudDark", s.dark[0], s.dark[1], s.dark[2], s.height);
  ubo.updateFloat4("fs_cloudFlash", s.flash[0], s.flash[1], s.flash[2], s.flash[3]);
  const gap = s.break ?? [0, 1, 0, 0];
  ubo.updateFloat4("fs_cloudBreak", gap[0], gap[1], gap[2], gap[3]);
  ubo.setTexture("fs_cloudNoise", s.noise);
}

// ------------------------------------------------------------------ the deck --

class SkyCloudDefines extends MaterialDefines {
  FS_SKYCLOUD = false;
}

const SKY_FRAGMENT = /* glsl */ `
#ifdef FS_SKYCLOUD
{
  vec3 fsD = normalize(vPositionW - vEyePosition.xyz);
  // The sun: a hard bright disc, a halo that dies away within a hand's breadth of it, and a wide faint warmth.
  float fsOff = acos(clamp(dot(fsD, fs_cloudSun.xyz), -1.0, 1.0));
  surfaceAlbedo += fs_sunDisc.rgb * fs_cloudSun.w
    * ((1.0 - smoothstep(fs_sunDisc.w * 0.82, fs_sunDisc.w, fsOff)) * 5.0 + exp(-fsOff * 24.0) * 0.85 + exp(-fsOff * 4.5) * 0.17);
  // The view ray meets the deck, bent down a little towards the horizon (as the deck over a round sea is), so
  // the clouds there keep their shapes instead of stretching into streaks; faded into the haze below.
  float fsT = (fs_cloudDark.w - vEyePosition.y) / (max(fsD.y, 0.0) + 0.09);
  vec2 fsP = vEyePosition.xz + fsD.xz * fsT;
  float fsDen = fsCloudDensity(fsP);
  // The cloud a little way towards the sun shades this one: its sunward side is lit, the far side dark.
  vec2 fsToSun = fs_cloudSun.xz / max(length(fs_cloudSun.xz), 0.001);
  float fsShade = fsCloudDensity(fsP + fsToSun * 140.0);
  float fsLit = clamp(1.15 - fsShade * 0.95 - fsDen * 0.3, 0.0, 1.0);
  vec3 fsCol = mix(fs_cloudDark.rgb, fs_cloudLit.rgb, fsLit);
  // Thin edges near the sun glow (the silver lining).
  float fsSunDot = max(dot(fsD, fs_cloudSun.xyz), 0.0);
  fsCol += fs_cloudLit.rgb * (pow(fsSunDot, 10.0) * 1.4 + pow(fsSunDot, 60.0) * 2.0) * (1.0 - fsDen * 0.8) * fs_cloudSun.w;
  // Lightning inside the deck: the whole sheet flickers, brightest round the strike.
  float fsF = fs_cloudFlash.w * (0.3 + 2.2 * pow(max(dot(fsD, fs_cloudFlash.xyz), 0.0), 14.0));
  fsCol += vec3(0.8, 0.85, 1.0) * fsF * (0.25 + fsDen);
  float fsFade = smoothstep(-0.01, 0.1, fsD.y);
  // A break in the storm: the deck torn open round one bearing, its rim lit from behind, shafts falling from it.
  vec2 fsQ = vec2(0.0);
  float fsGap = 0.0;
  float fsAhead = step(0.0, dot(fsD, fs_cloudBreak.xyz)) * fs_cloudBreak.w;
  if (fsAhead > 0.0) {
    vec3 fsRt = normalize(cross(vec3(0.0, 1.0, 0.0), fs_cloudBreak.xyz));
    fsQ = vec2(dot(fsD, fsRt), dot(fsD, cross(fs_cloudBreak.xyz, fsRt)));
    float fsRag = texture2D(fs_cloudNoise, fsQ * 1.4 + fs_cloud.xy).g + texture2D(fs_cloudNoise, fsQ * 3.3 - fs_cloud.xy).b * 0.35 - 0.68;
    float fsR = length(fsQ * vec2(1.0, 2.1)) + fsRag * 0.2;
    fsGap = (1.0 - smoothstep(0.03, 0.17, fsR)) * fsAhead;
    fsDen *= 1.0 - fsGap * 0.85;
    fsCol += vec3(1.0, 0.93, 0.8) * exp(-fsR * fsR / 0.045) * fsAhead * (0.2 + 0.55 * fsDen * (1.0 - fsDen * 0.5));
  }
  surfaceAlbedo = mix(surfaceAlbedo, fsCol, fsDen * fsFade * fs_cloudLit.w);
  if (fsAhead > 0.0) {
    surfaceAlbedo = mix(surfaceAlbedo, vec3(1.04, 0.98, 0.87), fsGap * (1.0 - fsDen) * 0.9);
    float fsLen = length(fsQ), fsAng = atan(fsQ.x, -fsQ.y);
    float fsRay = texture2D(fs_cloudNoise, vec2(fsAng * 1.1 + fs_cloud.x * 0.6, 0.37)).g + texture2D(fs_cloudNoise, vec2(fsAng * 2.3, 0.61)).b * 0.35;
    float fsShaft = smoothstep(0.4, 1.05, fsRay) * smoothstep(0.03, 0.13, fsLen) * (1.0 - smoothstep(0.18, 0.62, fsLen)) * (1.0 - smoothstep(0.55, 1.2, abs(fsAng)));
    surfaceAlbedo += vec3(0.8, 0.78, 0.7) * fsShaft * fsAhead * 0.2;
  }
}
#endif
`;

/** The deck, on the sky dome's material (drawn before its haze, so the far clouds sink into it). */
export class SkyCloudPlugin extends MaterialPluginBase {
  private readonly state: CloudState | null;
  constructor(material: Material) {
    super(material, "FsSkyCloud", 210, new SkyCloudDefines(), true, true);
    this.state = STATES.get(material.getScene()) ?? null;
  }
  getClassName() {
    return "FsSkyCloudPlugin";
  }
  isCompatible(shaderLanguage: ShaderLanguage) {
    return shaderLanguage === ShaderLanguage.GLSL;
  }
  isReadyForSubMesh() {
    return !this.state || this.state.noise.isReady();
  }
  prepareDefines(defines: SkyCloudDefines) {
    defines.FS_SKYCLOUD = !!this.state;
  }
  getSamplers(samplers: string[]) {
    samplers.push("fs_cloudNoise");
  }
  getUniforms() {
    const decl = UNIFORMS.map(u => `uniform ${u.type} ${u.name};`).join("\n");
    return { ubo: UNIFORMS, vertex: decl, fragment: decl };
  }
  bindForSubMesh(ubo: UniformBuffer) {
    if (this.state) bindState(ubo, this.state);
  }
  getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== "fragment") return null;
    return { CUSTOM_FRAGMENT_DEFINITIONS: DENSITY, CUSTOM_FRAGMENT_UPDATE_ALPHA: SKY_FRAGMENT };
  }
}

// --------------------------------------------------------------- the shadows --

class CloudShadeDefines extends MaterialDefines {
  FS_CLOUDSHADE = false;
}

const SHADE_BEFORE_LIGHTS = /* glsl */ `
#ifdef FS_CLOUDSHADE
// Where the sun's ray from here meets the deck: how much cloud is in the way.
float fsIsSun = 0.0;
float fsCloudLight = 1.0;
{
  vec3 fsL = fs_cloudSun.xyz;
  float fsUp = max(fsL.y, 0.12);
  vec2 fsAt = vPositionW.xz + fsL.xz * ((fs_cloudDark.w - vPositionW.y) / fsUp);
  fsCloudLight = 1.0 - fs_cloudFlash.w * fsCloudDensity(fsAt);
}
#endif
`;

/** The deck's shadow, on a lit PBR material: dims the sun's light (only the directional light) under each cloud. */
export class CloudShadePlugin extends MaterialPluginBase {
  private readonly state: CloudState | null;
  constructor(material: Material) {
    super(material, "FsCloudShade", 250, new CloudShadeDefines(), true, true);
    this.state = STATES.get(material.getScene()) ?? null;
  }
  getClassName() {
    return "FsCloudShadePlugin";
  }
  isCompatible(shaderLanguage: ShaderLanguage) {
    return shaderLanguage === ShaderLanguage.GLSL;
  }
  isReadyForSubMesh() {
    return !this.state || this.state.noise.isReady();
  }
  prepareDefines(defines: CloudShadeDefines) {
    defines.FS_CLOUDSHADE = !!this.state;
  }
  getSamplers(samplers: string[]) {
    samplers.push("fs_cloudNoise");
  }
  getUniforms() {
    const decl = UNIFORMS.map(u => `uniform ${u.type} ${u.name};`).join("\n");
    return { ubo: UNIFORMS, vertex: decl, fragment: decl };
  }
  bindForSubMesh(ubo: UniformBuffer) {
    if (!this.state) return;
    bindState(ubo, this.state);
    // Here fs_cloudFlash.w carries the shadow's strength (the lightning is the deck's alone).
    ubo.updateFloat4("fs_cloudFlash", 0, 1, 0, this.state.shade);
  }
  getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: DENSITY,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: SHADE_BEFORE_LIGHTS,
      // Mark the directional light (the sun) as its lighting starts, and dim its shadow term before it is applied.
      "!preInfo=computeDirectionalPreLightingInfo\\(": "fsIsSun=1.0;preInfo=computeDirectionalPreLightingInfo(",
      "!aggShadow\\+=shadow;numLights\\+=1\\.0;": "shadow*=mix(1.0,fsCloudLight,fsIsSun);fsIsSun=0.0;aggShadow+=shadow;numLights+=1.0;",
    };
  }
}

// Materials are cloned with their plugins by class name (the bounce light draws the ship from the sun with clones).
RegisterClass("BABYLON.FsSkyCloudPlugin", SkyCloudPlugin);
RegisterClass("BABYLON.FsCloudShadePlugin", CloudShadePlugin);

/** The shadows on every lit PBR material of the scene that has none yet. */
export function shadeUnderClouds(materials: readonly Material[]) {
  const added: CloudShadePlugin[] = [];
  for (const m of materials) {
    const pbr = m as PBRMaterial;
    if (m.getClassName() !== "PBRMaterial" || pbr.unlit) continue;
    if (pbr.pluginManager?.getPlugin("FsCloudShade")) continue;
    added.push(new CloudShadePlugin(m));
  }
  return added;
}
