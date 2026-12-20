// The voyage's ocean (M4.5): a PBR material with a voyage-only plugin, on a
// radial grid that follows the camera.
//
//   vertices   the Gerstner sum (gerstner.ts), the same the ship floats on
//   normals    the waves' own normal per pixel, plus three scrolling layers of
//              a tiling ripple map (generated here from integer-frequency sines)
//   colour     deep water, shallows round the islands (turquoise over the sand),
//              light scattered through thin crests toward the sun
//   foam       crests that pinch, whitecaps with the storm, the hull's wash, a
//              Kelvin wake astern, rings where the oars bite, surf at the shore
//   hull       the sea is cut away inside her waterline, so it never shows
//              through the deck however she rolls
//
// PBR keeps Babylon's lighting, fog, image-based reflections and tone mapping;
// the plugin is GLSL only (the voyage runs on WebGL 2).

import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import type { Scene } from "@babylonjs/core/scene";
import { FARSHORE, halfWidthAt } from "../../../systems/ship/farshore-layout.ts";
import { seaUniforms, waveGLSL } from "./gerstner.ts";
import { radialGridData } from "./grid.ts";

const NAME = "FarshoreVoyageOcean";

class OceanDefines extends MaterialDefines {
  FS_OCEAN = false;
  FS_MIRROR = false;
  FS_RIPPLE_HEIGHT = false;
  FS_VERTEX_WAVES = false;
}

/** Ripple rings at most (the oars' blades: eight a side). */
export const RIPPLES = 16;

/** The hull's half-width at the waterline along her length (17 stations, stern to stem), for the shader's cut and wash. */
function waterlineGLSL() {
  const n = 16;
  const half: number[] = [];
  for (let i = 0; i <= n; i++) {
    const z = -FARSHORE.length / 2 + (i / n) * FARSHORE.length;
    half.push(halfWidthAt(z, 0.05));
  }
  const v = (x: number) => x.toFixed(4);
  return `
float fsHalfBeam(float lz) {
  float u = clamp((lz + ${v(FARSHORE.length / 2)}) / ${v(FARSHORE.length)}, 0.0, 1.0) * ${n}.0;
  float i = floor(u), f = u - i;
  float a = 0.0, b = 0.0;
${half.slice(0, n).map((h, i) => `  if (i == ${i}.0) { a = ${v(h)}; b = ${v(half[i + 1])}; }`).join("\n")}
  if (i >= ${n}.0) { a = ${v(half[n])}; b = a; }
  return mix(a, b, f);
}`;
}

const UNIFORMS = [
  { name: "fs_time", size: 4, type: "vec4" },
  { name: "fs_sea", size: 4, type: "vec4" },
  { name: "fs_ship", size: 4, type: "vec4" },
  { name: "fs_deep", size: 4, type: "vec4" },
  { name: "fs_shallow", size: 4, type: "vec4" },
  { name: "fs_scatter", size: 4, type: "vec4" },
  { name: "fs_sunDir", size: 4, type: "vec4" },
  { name: "fs_island0", size: 4, type: "vec4" },
  { name: "fs_island1", size: 4, type: "vec4" },
  { name: "fs_hole", size: 4, type: "vec4" },
  { name: "fs_ripples", size: 4, type: "vec4", arraySize: RIPPLES },
  { name: "fs_screen", size: 4, type: "vec4" },
];

const COMMON = `
${waveGLSL()}
${waterlineGLSL()}
float fsHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

const VERTEX_DEFS = `
#ifdef FS_OCEAN
varying vec4 vFsBase;
#ifdef FS_VERTEX_WAVES
varying vec4 vFsWaveNormal;
#endif
#ifdef FS_RIPPLE_HEIGHT
uniform sampler2D fs_ripple;
#endif
${COMMON}
#endif
`;

// After Babylon has its world position: displace by the waves (fading them far away, where the grid is coarse).
const VERTEX_WORLD = `
#ifdef FS_OCEAN
{
  vec2 fsP = worldPos.xz;
  float fsFar = 1.0 - smoothstep(420.0, 1500.0, length(fsP - vEyePosition.xz));
  vec3 fsNrm;
  // fs_time.z mirrors the field across the course (the CPU's seaState(storm, mirror)).
  vec4 fsD = fsWaves(vec2(fsP.x * fs_time.z, fsP.y), fs_time.x, fs_sea.x * fsFar, fs_sea.y * fsFar, fsNrm);
  fsD.x *= fs_time.z;
#ifdef FS_VERTEX_WAVES
  vFsWaveNormal = vec4(fsNrm, fsD.w);
#endif
#ifdef FS_RIPPLE_HEIGHT
  float fsDistance = length(fsP - vEyePosition.xz);
  if (fsDistance < 18.0) {
    vec2 fsWind = vec2(-0.6 * fs_time.z, 0.8);
    float fsRippleHeight = texture2D(fs_ripple, fsP / 11.0 + fsWind * fs_time.x * 0.021).b * 2.0 - 1.0;
    fsD.y += fsRippleHeight * (1.0 - smoothstep(6.0, 18.0, fsDistance)) * fs_sea.w * 0.085;
  }
#endif
  worldPos.xyz += fsD.xyz;
  vPositionW = worldPos.xyz;
  vFsBase = vec4(fsP, fsD.y, fsFar);
}
#endif
`;

const FRAGMENT_DEFS = `
#ifdef FS_OCEAN
varying vec4 vFsBase;
#ifdef FS_VERTEX_WAVES
varying vec4 vFsWaveNormal;
#endif
uniform sampler2D fs_ripple;
uniform sampler2D fs_foam;
#ifdef FS_MIRROR
uniform sampler2D fs_mirror;
#endif
${COMMON}
float fsFoamMix = 0.0;
float fsGloss = 0.0;
// The waves' own slope and the ripples' (for the mirror's distortion: smooth, not the per-pixel sparkle).
vec2 fsWaveSlope = vec2(0.0);
vec2 fsRippleSlope = vec2(0.0);
#endif
`;

const FRAGMENT_SURFACE = `
#ifdef FS_OCEAN
{
  vec2 fsP = vFsBase.xy;
  float fsFar = vFsBase.w;
  float fsDist = length(vEyePosition.xyz - vPositionW);
#ifdef FS_VERTEX_WAVES
  vec3 fsN = normalize(vFsWaveNormal.xyz);
  vec4 fsD = vec4(0.0, vFsBase.z, 0.0, vFsWaveNormal.w);
#else
  vec3 fsN;
  vec4 fsD = fsWaves(vec2(fsP.x * fs_time.z, fsP.y), fs_time.x, fs_sea.x * fsFar, fs_sea.y * fsFar, fsN);
#endif
  fsN.x *= fs_time.z;

  // Ship-local position (her heading and position on the water; roll and pitch are small).
  vec2 fsRel = vPositionW.xz - fs_ship.xy;
  float fsC = cos(fs_ship.z), fsS = sin(fs_ship.z);
  vec2 fsL = vec2(fsC * fsRel.x - fsS * fsRel.y, fsS * fsRel.x + fsC * fsRel.y);
  float fsHalf = fsHalfBeam(fsL.y);
  float fsSide = abs(fsL.x) - fsHalf;
  bool fsAlong = fsL.y > ${(-FARSHORE.length / 2 + 0.1).toFixed(2)} && fsL.y < ${(FARSHORE.length / 2 - 0.05).toFixed(2)};
  if (fsAlong && fsSide < -0.08) discard;
  // The whirlpool's funnel is its own mesh: open the sea over it, ringed with foam.
  float fsHoleD = fs_hole.w > 0.0 ? length(vPositionW.xz - fs_hole.xy) : 1e6;
  if (fsHoleD < fs_hole.z * 0.92) discard;

  // Ripples: three layers of the tiling map scrolling with the wind, faded with distance.
  vec2 fsWind = vec2(-0.6 * fs_time.z, 0.8);
  float fsDetail = 1.0 - smoothstep(30.0, 420.0, fsDist);
  vec2 fsA = texture2D(fs_ripple, vPositionW.xz / 11.0 + fsWind * fs_time.x * 0.021).xy * 2.0 - 1.0;
  vec2 fsB = texture2D(fs_ripple, vPositionW.xz / 3.7 + vec2(0.8, 0.6) * fs_time.x * 0.034).xy * 2.0 - 1.0;
  vec2 fsCx = texture2D(fs_ripple, vPositionW.xz / 41.0 - fsWind * fs_time.x * 0.008).xy * 2.0 - 1.0;
  // Gentle: a calm sea's ripples tilt a few degrees, never far enough to show the water under the horizon.
  vec2 fsSlope = (fsA * 0.26 + fsB * 0.16 * fsDetail + fsCx * 0.22) * (0.35 + 0.65 * fsDetail) * fs_sea.w * (0.7 + 0.6 * fs_sea.z);

  // Oar rings: an expanding ripple and a little white water where each blade bit.
  float fsRing = 0.0;
  if (dot(fsRel, fsRel) < 2500.0) {
    for (int i = 0; i < ${RIPPLES}; i++) {
      vec4 r = fs_ripples[i];
      if (r.w <= 0.0) continue;
      vec2 d = vPositionW.xz - r.xy;
      float radius = 0.35 + r.z * 1.25;
      float sigma = 0.16 + r.z * 0.1;
      float reach = max(1.6, radius + 3.5 * sigma);
      float d2 = dot(d, d);
      if (d2 > reach * reach) continue;
      float dist = sqrt(d2);
      float q = (dist - radius) / sigma;
      float band = exp(-q * q - r.z * 1.1) * r.w;
      fsSlope += (d / max(dist, 0.01)) * band * 0.35 * sin((dist - radius) * 18.0);
      fsRing += band * 0.55 + exp(-d2 / 0.22 - r.z * 2.4) * r.w * 0.8;
    }
  }

  normalW = normalize(vec3(fsN.x - fsSlope.x, fsN.y, fsN.z - fsSlope.y));
  fsWaveSlope = fsN.xz / max(fsN.y, 0.2);
  fsRippleSlope = fsSlope;
  // Normal LOD: far off, a pixel covers many wave faces. Their average leans up, and their spread
  // goes into roughness (fsGloss) instead of hard, aliased black backs of waves along the horizon.
  float fsSpread = smoothstep(40.0, 520.0, fsDist);
  normalW = normalize(mix(normalW, vec3(0.0, 1.0, 0.0), fsSpread * 0.72));
  fsGloss = fsSpread;

  // Foam texture at two scales (it breaks every foam band into lace), its cells warped by the ripples so
  // the tiling Worley walls never read as a grid close to the hull.
  vec2 fsWarp = (fsA * 0.6 + fsCx * 0.4) * 0.22;
  float fsLace = texture2D(fs_foam, vPositionW.xz / 6.5 + fsWarp + fsWind * fs_time.x * 0.01).r;
  float fsLace2 = texture2D(fs_foam, vPositionW.xz / 2.3 + fsWarp * 1.7 - fsWind * fs_time.x * 0.017).r;
  float fsBreak = fsLace * 0.65 + fsLace2 * 0.35;

  // Crests: where the surface pinches, more as the storm grows.
  float fsCrest = smoothstep(fs_time.y, fs_time.y - 0.35, fsD.w) * smoothstep(0.1, 0.6, fsD.y / max(0.2, fs_sea.x));
  float fsFoam = fsCrest * smoothstep(0.35, 0.85, fsBreak + fs_sea.z * 0.25);

  // Her wash: white water along the hull (most at the bow), the Kelvin arms and the churned track astern.
  float fsBowness = smoothstep(${(FARSHORE.length * 0.12).toFixed(2)}, ${(FARSHORE.length * 0.5).toFixed(2)}, fsL.y);
  if (fsAlong) fsFoam += exp(-max(fsSide, 0.0) / (0.35 + fsBowness * 0.6)) * (0.45 + 0.55 * fsBowness) * smoothstep(0.15, 0.7, fsBreak + 0.25);
  float fsBehind = -(fsL.y + ${(FARSHORE.length / 2 - 0.4).toFixed(2)});
  if (fsBehind > 0.0) {
    float arm = abs(fsL.x) - (fsBehind * 0.354 + 1.4);
    float arms = exp(-arm * arm / (0.5 + fsBehind * 0.05)) * exp(-fsBehind / 95.0);
    float width = 1.3 + fsBehind * 0.07;
    float track = exp(-fsL.x * fsL.x / (width * width)) * exp(-fsBehind / 55.0);
    fsFoam += (arms * 0.55 + track * 0.9) * smoothstep(0.2, 0.75, fsBreak + 0.15) * fs_ship.w;
  }
  // The bow wave's arms start at her stem.
  float fsAhead = ${(FARSHORE.length / 2 + 0.6).toFixed(2)} - fsL.y;
  if (fsAhead > 0.0 && fsAhead < 40.0) {
    float bowArm = abs(fsL.x) - (fsAhead * 0.36 + 0.2);
    fsFoam += exp(-bowArm * bowArm / (0.25 + fsAhead * 0.04)) * exp(-fsAhead / 14.0) * smoothstep(0.25, 0.8, fsBreak + 0.2) * fs_ship.w * 0.8;
  }
  fsFoam += fsRing * smoothstep(0.15, 0.6, fsBreak + 0.2);

  // Shallows and surf round the islands (x, z, shore radius, shelf radius).
  float fsShallow = 0.0;
  for (int i = 0; i < 2; i++) {
    vec4 isl = i == 0 ? fs_island0 : fs_island1;
    if (isl.w <= 0.0) continue;
    float d = length(vPositionW.xz - isl.xy);
    float wobble = (fsHash(floor(vPositionW.xz / 23.0)) - 0.5) * isl.z * 0.12;
    fsShallow = max(fsShallow, 1.0 - smoothstep(isl.z, isl.w, d + wobble));
    float surf = exp(-pow((d + wobble - isl.z * 1.02) / (isl.z * 0.035 + 2.0), 2.0));
    fsFoam += surf * smoothstep(0.2, 0.7, fsBreak + 0.3 * sin(d * 0.35 - fs_time.x * 1.4));
  }

  if (fs_hole.w > 0.0) {
    // Spiral streaks of foam drawn in toward the funnel.
    float ang = atan(vPositionW.z - fs_hole.y, vPositionW.x - fs_hole.x);
    float near = 1.0 - smoothstep(fs_hole.z * 0.9, fs_hole.z * 2.6, fsHoleD);
    float arms = 0.5 + 0.5 * sin(ang * 5.0 + log(max(fsHoleD, 1.0)) * 9.0 - fs_time.x * 1.7 * fs_hole.w);
    fsFoam += near * (smoothstep(0.55, 0.95, arms) * 0.8 + exp(-pow((fsHoleD - fs_hole.z * 0.95) / 3.0, 2.0)));
  }
  fsFoam = clamp(fsFoam, 0.0, 1.0) * (0.25 + 0.75 * fsFar);
  fsFoamMix = fsFoam;
  vec3 fsWater = mix(fs_deep.rgb, fs_shallow.rgb, fsShallow * 0.85);
  // Thin crests let light through: brighter, greener water near their tops.
  fsWater += fs_shallow.rgb * 0.12 * clamp(fsD.y / max(0.2, fs_sea.x * 1.6), 0.0, 1.0);
  surfaceAlbedo = mix(fsWater, vec3(0.9, 0.93, 0.95), fsFoam);
}
#endif
`;

// Foam is matte; open water is glossy (the reflections and the sun's road).
const ROUGHNESS = `
#ifdef FS_OCEAN
float roughness=mix(reflectivityOut.roughness + fsGloss * 0.16, 0.72, fsFoamMix);float microSurface=1.0-roughness;
#else
float microSurface=reflectivityOut.microSurface;float roughness=reflectivityOut.roughness;
#endif
`;

// Light scattered through the waves toward the viewer when he looks into the sun.
const BEFORE_COMPOSITION = `
#ifdef FS_OCEAN
#ifdef FS_MIRROR
{
  // The planar reflection (mirror.ts) where something stands on the water: sampled at this pixel's place on
  // the screen, pushed about by the waves' slope (less far off, where a wave is a pixel), and lit as the
  // environment would be (the same reflectance, Fresnel included). Foam does not mirror.
  float fsMDist = length(vEyePosition.xyz - vPositionW);
  vec2 fsMOff = (fsWaveSlope + fsRippleSlope * 0.3) * fs_screen.w / (1.0 + fsMDist * 0.03);
  vec4 fsM = texture2D(fs_mirror, gl_FragCoord.xy * fs_screen.xy + fsMOff);
  float fsMA = clamp(fsM.a, 0.0, 1.0) * fs_screen.z * (1.0 - fsFoamMix);
  finalRadianceScaled = mix(finalRadianceScaled, fsM.rgb * colorSpecularEnvironmentReflectance * vLightingIntensity.z, fsMA);
}
#endif
{
  vec3 fsV = normalize(vEyePosition.xyz - vPositionW);
  // A lobe round the sun's bearing only (a wide one tints the whole sea toward the shallows' colour).
  float fsBack = pow(clamp(dot(-fsV, fs_sunDir.xyz), 0.0, 1.0), 3.0);
  float fsLift = clamp(vFsBase.z / max(0.2, fs_sea.x) * 0.5 + 0.5, 0.0, 1.0);
  finalEmissive += fs_scatter.rgb * fs_sunDir.w * fsBack * fsLift * fsLift * (1.0 - fsFoamMix);
}
#endif
`;

export class OceanPlugin extends MaterialPluginBase {
  time = 0;
  /** The sea: height and chop (gerstner.seaUniforms), the storm's whitecaps, the ripples' strength. */
  height = 0.5;
  chop = 0.4;
  storm = 0;
  ripple = 1;
  /** The ship on the water: x, z, heading (radians), and how hard she pushes (wake strength). */
  ship = { x: 0, z: 0, heading: 0, wash: 1 };
  deep = new Color3(0.02, 0.05, 0.08);
  shallow = new Color3(0.1, 0.45, 0.42);
  scatter = new Color3(0.05, 0.25, 0.22);
  sun: [number, number, number, number] = [0, 1, 0, 1];
  islands: [number, number, number, number][] = [[0, 0, 0, 0], [0, 0, 0, 0]];
  /** 1, or -1 to mirror the waves and wind across the course (the route's side). */
  mirror: 1 | -1 = 1;
  /** A whirlpool: x, z, radius, strength (0 = none). The sea opens there onto the funnel mesh. */
  hole: [number, number, number, number] = [0, 0, 0, 0];
  readonly ripples = new Float32Array(RIPPLES * 4);
  rippleMap: Texture;
  foamMap: Texture;
  /** The planar reflection (mirror.ts), set once before the scene compiles; its strength and the waves' push on it. */
  mirrorTexture: BaseTexture | null = null;
  mirrorStrength = 1;
  mirrorDistortion = 0.035;

  constructor(material: PBRMaterial, rippleMap: Texture, foamMap: Texture, private readonly detail: 0 | 1 | 2) {
    super(material, NAME, 230, new OceanDefines(), true, true);
    this.rippleMap = rippleMap;
    this.foamMap = foamMap;
  }

  getClassName() {
    return "VoyageOceanPlugin";
  }

  isCompatible(shaderLanguage: ShaderLanguage) {
    return shaderLanguage === ShaderLanguage.GLSL;
  }

  prepareDefines(defines: OceanDefines) {
    defines.FS_OCEAN = true;
    defines.FS_MIRROR = !!this.mirrorTexture;
    defines.FS_RIPPLE_HEIGHT = this.detail > 0;
    defines.FS_VERTEX_WAVES = this.detail === 1;
  }

  isReadyForSubMesh() {
    return this.rippleMap.isReady() && this.foamMap.isReady();
  }

  getSamplers(samplers: string[]) {
    samplers.push("fs_ripple", "fs_foam", "fs_mirror");
  }

  getUniforms() {
    const decl = UNIFORMS.map(u => `uniform ${u.type} ${u.name}${u.arraySize ? `[${u.arraySize}]` : ""};`).join("\n");
    return { ubo: UNIFORMS, vertex: decl, fragment: decl };
  }

  bindForSubMesh(ubo: UniformBuffer) {
    // fs_time: the clock, the crest threshold (lower = more whitecaps), the mirror (1 or -1), the whirlpool's pull.
    ubo.updateFloat4("fs_time", this.time, 0.62 - this.storm * 0.28, this.mirror, this.hole[3]);
    ubo.updateFloat4("fs_hole", this.hole[0], this.hole[1], this.hole[2], this.hole[3]);
    ubo.updateFloat4("fs_sea", this.height, this.chop, this.storm, this.ripple);
    ubo.updateFloat4("fs_ship", this.ship.x, this.ship.z, this.ship.heading, this.ship.wash);
    ubo.updateFloat4("fs_deep", this.deep.r, this.deep.g, this.deep.b, 1);
    ubo.updateFloat4("fs_shallow", this.shallow.r, this.shallow.g, this.shallow.b, 1);
    ubo.updateFloat4("fs_scatter", this.scatter.r, this.scatter.g, this.scatter.b, 1);
    ubo.updateFloat4("fs_sunDir", this.sun[0], this.sun[1], this.sun[2], this.sun[3]);
    const [a, b] = this.islands;
    ubo.updateFloat4("fs_island0", a[0], a[1], a[2], a[3]);
    ubo.updateFloat4("fs_island1", b[0], b[1], b[2], b[3]);
    ubo.updateFloatArray("fs_ripples", this.ripples);
    ubo.setTexture("fs_ripple", this.rippleMap);
    ubo.setTexture("fs_foam", this.foamMap);
    if (this.mirrorTexture) {
      // The size of whatever is being drawn into (the picture, or a post-process's target at its own scale).
      const engine = this._material.getScene().getEngine();
      ubo.updateFloat4("fs_screen", 1 / engine.getRenderWidth(), 1 / engine.getRenderHeight(), this.mirrorStrength, this.mirrorDistortion);
      ubo.setTexture("fs_mirror", this.mirrorTexture);
    }
  }

  getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === "vertex") return { CUSTOM_VERTEX_DEFINITIONS: VERTEX_DEFS, CUSTOM_VERTEX_UPDATE_WORLDPOS: VERTEX_WORLD };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: FRAGMENT_DEFS,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: FRAGMENT_SURFACE,
      "!float microSurface=reflectivityOut\\.microSurface;float roughness=reflectivityOut\\.roughness;": ROUGHNESS,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: BEFORE_COMPOSITION,
    };
  }
}

// ---------------------------------------------------------- the textures --

/** A deterministic random stream (mulberry32). */
export function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A tiling ripple slope map: the sum of many small waves whose frequencies are
 * whole numbers across the tile (so it repeats seamlessly), stored as slopes
 * (r = d/dx, g = d/dz, mapped 0 - 1).
 */
export function rippleSlopes(size = 256, seed = 11) {
  const random = seededRandom(seed);
  const waves: { fx: number; fz: number; a: number; p: number }[] = [];
  for (let i = 0; i < 48; i++) {
    const r = 2 + Math.floor(random() * 14);
    const ang = random() * Math.PI * 2;
    const fx = Math.round(Math.cos(ang) * r), fz = Math.round(Math.sin(ang) * r);
    if (!fx && !fz) continue;
    waves.push({ fx, fz, a: 1 / Math.pow(Math.hypot(fx, fz), 1.35), p: random() * Math.PI * 2 });
  }
  const data = new Uint8Array(size * size * 4);
  const sx = new Float32Array(size * size), sz = new Float32Array(size * size), height = new Float32Array(size * size);
  let max = 1e-6, maxHeight = 1e-6;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0, dz = 0, h = 0;
      for (const w of waves) {
        const th = 2 * Math.PI * ((w.fx * x) / size + (w.fz * y) / size) + w.p;
        const c = Math.cos(th) * w.a * 2 * Math.PI;
        dx += c * w.fx;
        dz += c * w.fz;
        h += Math.sin(th) * w.a;
      }
      const i = y * size + x;
      sx[i] = dx;
      sz[i] = dz;
      height[i] = h;
      max = Math.max(max, Math.abs(dx), Math.abs(dz));
      maxHeight = Math.max(maxHeight, Math.abs(h));
    }
  }
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = Math.round((sx[i] / max) * 127.5 + 127.5);
    data[i * 4 + 1] = Math.round((sz[i] / max) * 127.5 + 127.5);
    data[i * 4 + 2] = Math.round((height[i] / maxHeight) * 127.5 + 127.5);
    data[i * 4 + 3] = 255;
  }
  return data;
}

/** A tiling foam lace: bright cell walls of a periodic Worley pattern, broken by soft blots. */
export function foamLace(size = 256, seed = 23) {
  const random = seededRandom(seed);
  const cells = 9;
  const pts: [number, number][] = [];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) pts.push([(i + random()) / cells, (j + random()) / cells]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      let d1 = 9, d2 = 9;
      const ci = Math.floor(u * cells), cj = Math.floor(v * cells);
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ii = (ci + di + cells) % cells, jj = (cj + dj + cells) % cells;
          const p = pts[jj * cells + ii];
          const ox = ci + di - ii, oy = cj + dj - jj;
          const qx = p[0] + ox / cells - u, qy = p[1] + oy / cells - v;
          const d = Math.hypot(qx, qy);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
      }
      const wall = 1 - Math.min(1, (d2 - d1) * cells * 3.2);
      const blot = Math.max(0, 1 - d1 * cells * 1.6);
      // Break the walls into fragments with a periodic wave mask (whole periods across the tile, so it
      // still tiles): a continuous web reads as a net laid on the water.
      const T = Math.PI * 2;
      const br = 0.5 + 0.25 * Math.sin(T * (3 * u + 2 * v) + 1.3) + 0.15 * Math.sin(T * (-2 * u + 5 * v) + 0.4) + 0.1 * Math.sin(T * (7 * u + 4 * v) + 2.1);
      const keep = Math.min(1, Math.max(0, (br - 0.32) / 0.36));
      const n = Math.min(1, Math.pow(wall, 2.2) * 0.85 * keep * keep * (3 - 2 * keep) + blot * 0.35);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.round(n * 255);
      data[i + 3] = 255;
    }
  }
  return data;
}

function mapTexture(scene: Scene, data: Uint8Array, size: number, name: string) {
  const tex = RawTexture.CreateRGBATexture(data, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  tex.name = name;
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

/**
 * The sea grid: rings round the centre, close together near it and ever wider
 * out to the horizon (the voyage moves it under the camera each frame, so the
 * detail is always where the eye is).
 */
export function radialGrid(name: string, scene: Scene, segments: number, rings: number, radius: number, first: number) {
  const { positions, normals, uvs, indices } = radialGridData(segments, rings, radius, first);
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.uvs = uvs;
  data.indices = indices;
  data.applyToMesh(mesh, false);
  return mesh;
}

export type Ocean = { mesh: Mesh; material: PBRMaterial; plugin: OceanPlugin; dispose(): void };

let ripplePixels: Uint8Array | undefined;
let foamPixels: Uint8Array | undefined;

/** The sea: its material, its textures and its grid (segments and rings by quality). */
export function buildOcean(scene: Scene, detail: { segments: number; rings: number }, storm: number, displacement: 0 | 1 | 2 = 0): Ocean {
  const rippleMap = mapTexture(scene, ripplePixels ??= rippleSlopes(), 256, "voyage-ripples");
  const foamMap = mapTexture(scene, foamPixels ??= foamLace(), 256, "voyage-foam");
  const material = new PBRMaterial("voyage-ocean", scene);
  material.metallic = 0;
  material.roughness = 0.08;
  material.albedoColor = new Color3(1, 1, 1);
  // Opaque: the rain and spray draw after it; the hull's waterline is cut in the shader instead.
  material.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
  material.environmentIntensity = 1;
  material.specularIntensity = 1;
  material.backFaceCulling = true;
  // The grid is flat and the waves live in the shader's normal: against the flat geometric normal,
  // horizon and radiance occlusion would black out every wave face turned from the camera.
  material.useHorizonOcclusion = false;
  material.useRadianceOcclusion = false;
  const plugin = new OceanPlugin(material, rippleMap, foamMap, displacement);
  const sea = seaUniforms(storm);
  plugin.height = sea.height;
  plugin.chop = sea.chop;
  plugin.storm = storm;
  const mesh = radialGrid("voyage-ocean", scene, detail.segments, detail.rings, 5200, 0.16);
  mesh.material = material;
  mesh.isPickable = false;
  // The waves move every vertex: never cull the grid by its flat bounds.
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.receiveShadows = true;
  return {
    mesh,
    material,
    plugin,
    dispose() {
      mesh.dispose();
      material.dispose();
      rippleMap.dispose();
      foamMap.dispose();
    },
  };
}
