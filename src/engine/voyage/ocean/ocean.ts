// The voyage's ocean (M4.5): a PBR material with a voyage-only plugin, on a
// radial grid that follows the camera.
//
//   vertices   the Gerstner sum (gerstner.ts), the same the ship floats on
//              (the Gale's wind sea has its own steeper table, a bow wave and
//              stern waves, foam left behind breaking crests and spume lines)
//   normals    the waves' own normal per pixel, plus three scrolling layers of
//              a tiling ripple map (generated here from integer-frequency sines)
//   colour     deep water, shallows round the islands (turquoise over the sand),
//              light scattered through thin crests toward the sun
//   foam       crests that pinch, whitecaps with the storm, the hull's wash, a
//              Kelvin wake astern, rings where the oars bite, surf at the shore
//   gusts      cat's paws: the patches a squall darkens and ruffles as it runs
//              downwind over the water to her (voyage-motion.ts)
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
import { FARSHORE, halfWidthAt, keelAt, sheerAt } from "../../../systems/ship/farshore-layout.ts";
import { GALE_SHORE_SIZE } from "../../../lib/story/voyage-assets.ts";
import { GALE_WAVES, chopGLSL, seaUniforms, waveGLSL } from "./gerstner.ts";
import { radialGridData } from "./grid.ts";
import { noisePixels } from "../clouds.ts";
import { GUSTS } from "../../../lib/story/voyage-motion.ts";

const NAME = "FarshoreVoyageOcean";

class OceanDefines extends MaterialDefines {
  FS_OCEAN = false;
  FS_MIRROR = false;
  FS_RIPPLE_HEIGHT = false;
  FS_VERTEX_WAVES = false;
  FS_WIND_SEA = false;
  FS_AUTHORED_SHORE = false;
  FS_GUSTS = false;
}

/**
 * What a trial adds to the sea it is played on (its own coast, its rain, the lanes its wind draws), without a word of
 * it in the crossings' shader. Each hook is GLSL placed where the names it needs are in scope:
 *
 *   defs      functions, before main
 *   swell     in the vertex shader, once the waves have moved it: may move `worldPos` and turn `vFsWaveNormal`
 *   ruffle    after the ripples: may add to `fsSlope` and `fsPaw` (a cat's paw: dark, ruffled water)
 *   surface   after the foam: may add to `fsFoam` and `fsShallow`
 *   light     before the light is summed: may add to `finalEmissive`
 */
export type OceanExtension = {
  uniforms: { name: string; size: number; type: string; arraySize?: number }[];
  samplers: string[];
  defs: string;
  swell?: string;
  ruffle: string;
  surface: string;
  light: string;
  bind(ubo: UniformBuffer): void;
};

/** Ripple rings at most (the oars' blades: eight a side). */
export const RIPPLES = 16;

/** The hull's half-width at the waterline along her length (17 stations, stern to stem), for the shader's cut and wash. */
function waterlineGLSL() {
  const n = 16;
  const sections: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const z = -FARSHORE.length / 2 + (i / n) * FARSHORE.length;
    sections.push([halfWidthAt(z, 0.05), halfWidthAt(z, 0.55), keelAt(i / n), sheerAt(i / n)]);
  }
  const v = (x: number) => x.toFixed(4);
  return `
vec4 fsSection(float lz) {
  float u = clamp((lz + ${v(FARSHORE.length / 2)}) / ${v(FARSHORE.length)}, 0.0, 1.0) * ${n}.0;
  float i = floor(u), f = u - i;
  vec4 a = vec4(0.0), b = vec4(0.0);
${sections.slice(0, n).map((h, i) => `  if (i == ${i}.0) { a = vec4(${h.map(v).join(",")}); b = vec4(${sections[i + 1].map(v).join(",")}); }`).join("\n")}
  if (i >= ${n}.0) { a = vec4(${sections[n].map(v).join(",")}); b = a; }
  return mix(a, b, f);
}`;
}

const UNIFORMS = [
  { name: "fs_time", size: 4, type: "vec4" },
  { name: "fs_sea", size: 4, type: "vec4" },
  { name: "fs_ship", size: 4, type: "vec4" },
  { name: "fs_shipPose", size: 4, type: "vec4" },
  { name: "fs_deep", size: 4, type: "vec4" },
  { name: "fs_shallow", size: 4, type: "vec4" },
  { name: "fs_scatter", size: 4, type: "vec4" },
  { name: "fs_sunDir", size: 4, type: "vec4" },
  { name: "fs_horizon", size: 4, type: "vec4" },
  { name: "fs_zenith", size: 4, type: "vec4" },
  { name: "fs_island0", size: 4, type: "vec4" },
  { name: "fs_island1", size: 4, type: "vec4" },
  { name: "fs_shoreFrame", size: 4, type: "vec4" },
  { name: "fs_hole", size: 4, type: "vec4" },
  { name: "fs_ripples", size: 4, type: "vec4", arraySize: RIPPLES },
  { name: "fs_screen", size: 4, type: "vec4" },
  { name: "fs_gusts", size: 4, type: "vec4", arraySize: GUSTS },
];

const COMMON = `
#ifdef FS_WIND_SEA
${waveGLSL(GALE_WAVES, true)}
#else
${waveGLSL()}
#endif
${waterlineGLSL()}
float fsHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

const VERTEX_DEFS = `
#ifdef FS_OCEAN
varying vec4 vFsBase;
#ifdef FS_AUTHORED_SHORE
varying vec2 vFsShoreUV;
#endif
#ifdef FS_VERTEX_WAVES
varying vec4 vFsWaveNormal;
#endif
#ifdef FS_WIND_SEA
varying vec3 vFsFoam;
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
  vec2 fsM = vec2(fsP.x * fs_time.z, fsP.y);
  vec4 fsD = fsWaves(fsM, fs_time.x, fs_sea.x * fsFar, fs_sea.y * fsFar, length(fsP - vEyePosition.xz), fsNrm);
  fsD.x *= fs_time.z;
#ifdef FS_WIND_SEA
  // The pinch a moment ago and before that: where a crest broke, its foam lingers.
  vFsFoam = vec3(fsPinch(fsM, fs_time.x - 0.9, fs_sea.y * fsFar), fsPinch(fsM, fs_time.x - 2.0, fs_sea.y * fsFar), 0.0);
  // Her bow wave (a hump at the stem, two arms spreading aft) and the waves that follow her.
  vec2 fsRel = fsP - fs_ship.xy;
  float fsC = cos(fs_ship.z), fsS = sin(fs_ship.z);
  vec2 fsL = vec2(fsC * fsRel.x - fsS * fsRel.y, fsS * fsRel.x + fsC * fsRel.y);
  vec2 fsGrad = vec2(0.0);
  float fsRise = 0.0;
  float fsAhead = ${(FARSHORE.stem.z + 0.6).toFixed(2)} - fsL.y;
  if (fsAhead > 0.0 && fsAhead < 30.0) {
    float arm = abs(fsL.x) - (fsAhead * 0.36 + 0.55);
    float wide = 0.9 + fsAhead * 0.09;
    float h = 0.4 * exp(-arm * arm / wide) * exp(-fsAhead / 9.0) * smoothstep(0.0, 1.2, fsAhead);
    fsRise += h;
    fsGrad += vec2(-2.0 * arm / wide * sign(fsL.x), 2.0 * arm / wide * 0.36 + 1.0 / 9.0) * h;
  }
  vec2 fsStem = fsL - vec2(0.0, ${(FARSHORE.stem.z - 0.2).toFixed(2)});
  float fsHump = 0.32 * exp(-fsStem.x * fsStem.x / 1.6 - fsStem.y * fsStem.y / 2.4);
  fsRise += fsHump;
  fsGrad += vec2(-2.0 * fsStem.x / 1.6, -2.0 * fsStem.y / 2.4) * fsHump;
  float fsBehind = -(fsL.y + ${(FARSHORE.length / 2).toFixed(2)});
  if (fsBehind > 0.0 && fsBehind < 60.0) {
    float wake = 0.13 * exp(-fsBehind / 22.0) * exp(-fsL.x * fsL.x / (5.0 + fsBehind * 0.35)) * smoothstep(0.0, 2.0, fsBehind);
    fsRise += wake * sin(fsBehind * 1.15);
    fsGrad.y -= wake * 1.15 * cos(fsBehind * 1.15);
  }
  float fsDrive = fs_ship.w * (0.6 + 0.6 * fs_sea.z) * fsFar;
  fsD.y += fsRise * fsDrive;
  // Where she lifts the water it breaks white (the bow's hump and arms).
  vFsFoam.z = fsAhead > 0.0 ? (fsRise - fsHump * 0.4) * fsDrive : 0.0;
  fsGrad = vec2(fsC * fsGrad.x + fsS * fsGrad.y, -fsS * fsGrad.x + fsC * fsGrad.y) * fsDrive;
  fsNrm = normalize(vec3(fsNrm.x - fsGrad.x * fs_time.z * fsNrm.y, fsNrm.y, fsNrm.z - fsGrad.y * fsNrm.y));
#endif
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
  //#EXT_SWELL
#ifdef FS_AUTHORED_SHORE
  vec2 fromShore = worldPos.xz - fs_shoreFrame.xy;
  mat2 shoreRotation = mat2(fs_shoreFrame.z, fs_shoreFrame.w, -fs_shoreFrame.w, fs_shoreFrame.z);
  vFsShoreUV = shoreRotation * fromShore / 512.0 + .5;
#endif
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
#ifdef FS_AUTHORED_SHORE
uniform sampler2D fs_shore;
varying vec2 vFsShoreUV;
#endif
#ifdef FS_MIRROR
uniform sampler2D fs_mirror;
#endif
#ifdef FS_WIND_SEA
uniform sampler2D fs_spume;
varying vec3 vFsFoam;
${chopGLSL()}
#endif
${COMMON}
float fsFoamMix = 0.0;
float fsGloss = 0.0;
// How far a gust has ruffled the surface here, and how much of the sky her side hides from it.
float fsRuffle = 0.0;
float fsLee = 0.0;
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
  vec4 fsD = fsWaves(vec2(fsP.x * fs_time.z, fsP.y), fs_time.x, fs_sea.x * fsFar, fs_sea.y * fsFar, fsDist, fsN);
#endif
  fsN.x *= fs_time.z;

  // Ship-local waterline, following the hull's trim and the height of each wave.
  vec2 fsRel = vPositionW.xz - fs_ship.xy;
  float fsC = cos(fs_ship.z), fsS = sin(fs_ship.z);
  vec2 fsL = vec2(fsC * fsRel.x - fsS * fsRel.y, fsS * fsRel.x + fsC * fsRel.y);
  float fsLocalY = vPositionW.y - fs_shipPose.x + fsL.y * fs_shipPose.y - fsL.x * fs_shipPose.z;
  // Her nearest station: past an end, the distance to her waterline carries on round it, so nothing she stirs
  // starts on a straight line across the sea.
  float fsStation = clamp(fsL.y, ${(-FARSHORE.length / 2 + 0.1).toFixed(2)}, ${(FARSHORE.length / 2 - 0.05).toFixed(2)});
  bool fsNearHull = abs(fsL.x) < ${(FARSHORE.beam * 0.5 + 6).toFixed(2)} && abs(fsL.y - fsStation) < 6.0;
  float fsSide = 1e3, fsKeel = 1e3, fsNear = 1e3;
  if (fsNearHull) {
    vec4 fsSectionAt = fsSection(fsStation);
    fsKeel = fsSectionAt.z;
    float fsHullHeight = clamp(fsLocalY, fsKeel, fsSectionAt.w);
    float fsAboveKeel = clamp((fsHullHeight - fsKeel) / max(0.05, 0.05 - fsKeel), 0.0, 1.0);
    float fsHalf = fsLocalY < 0.05 ? fsSectionAt.x * sqrt(fsAboveKeel) : mix(fsSectionAt.x, fsSectionAt.y, clamp((fsLocalY - 0.05) * 2.0, 0.0, 1.0));
    fsSide = abs(fsL.x) - fsHalf;
    fsNear = length(vec2(max(fsSide, 0.0), fsL.y - fsStation));
    if (fsL.y == fsStation && fsSide < -0.07 && fsLocalY > fsKeel) discard;
  }
  // The whirlpool's funnel is its own mesh: open the sea over it, ringed with foam.
  float fsHoleD = fs_hole.w > 0.0 ? length(vPositionW.xz - fs_hole.xy) : 1e6;
  if (fsHoleD < fs_hole.z * 0.92) discard;

  // Ripples: three layers of the tiling map scrolling with the wind, faded with distance.
  vec2 fsWind = vec2(-0.6 * fs_time.z, 0.8);
  float fsDetail = 1.0 - smoothstep(30.0, 420.0, fsDist);
  mat2 fsRotation = mat2(0.805, 0.593, -0.593, 0.805);
  vec2 fsWorld = vPositionW.xz;
  vec2 fsFlow = vec2(sin(fsWorld.y * 0.092 + fs_time.x * 0.13), cos(fsWorld.x * 0.071)) * 0.11;
  vec2 fsA = texture2D(fs_ripple, fsWorld / 14.0 + fsWind * fs_time.x * 0.021 + fsFlow).xy * 2.0 - 1.0;
  vec2 fsB = fsRotation * (texture2D(fs_ripple, fsRotation * fsWorld / 4.3 + vec2(0.8, 0.6) * fs_time.x * 0.034).xy * 2.0 - 1.0);
  vec2 fsCx = texture2D(fs_ripple, fsWorld / 37.0 - fsWind * fs_time.x * 0.008 - fsFlow * 0.5).xy * 2.0 - 1.0;
  // Gentle: a calm sea's ripples tilt a few degrees, never far enough to show the water under the horizon.
  vec2 fsSlope = (fsA * 0.18 + fsB * 0.105 * fsDetail + fsCx * 0.135) * (0.26 + 0.74 * fsDetail) * fs_sea.w * (0.79 + 0.54 * fs_sea.z);
#ifdef FS_WIND_SEA
  // Capillary waves spread across the wind and are filtered when their projected period shrinks to a pixel.
  vec2 fsCrosswind = vec2(-fsWind.y, fsWind.x);
  vec2 fsUV = vec2(dot(fsWorld, fsCrosswind) * .086, dot(fsWorld, fsWind) * .26);
  vec2 fsCapillary = texture2D(fs_ripple, fsUV + vec2(fsFlow.x, fs_time.x * .18 + fsFlow.y)).xy * 2.0 - 1.0;
  float fsCap = 1.0 - smoothstep(.08, .38, length(fwidth(fsUV)));
  fsSlope = (fsA * .05 + fsB * .05 + fsCx * .022) * fsDetail
    + (fsWind * fsCapillary.y + fsCrosswind * fsCapillary.x * .32) * fsCap * .14;
  // The short waves riding the swell, mirrored with the sea.
  vec2 fsChop = fsChopSlope(vec2(fsWorld.x * fs_time.z, fsWorld.y), fs_time.x, fs_sea.x, length(fwidth(fsWorld)));
  fsSlope += vec2(fsChop.x * fs_time.z, fsChop.y);
#endif

  // Cat's paws: under a gust the surface goes to fine, steep ripples in ragged streaks. They mirror less sky, so
  // the patch reads dark, and it has a brighter, whiter edge where it is freshening.
  float fsPaw = 0.0;
#ifdef FS_GUSTS
  vec2 fsAcross = vec2(-fsWind.y, fsWind.x);
  vec2 fsPawAt = vec2(dot(fsWorld, fsAcross), dot(fsWorld, fsWind));
  for (int i = 0; i < ${GUSTS}; i++) {
    vec4 g = fs_gusts[i];
    vec2 d = fsWorld - g.xy;
    vec2 q = vec2(dot(d, fsAcross) / (g.z * 1.55), dot(d, fsWind) / g.z);
    fsPaw = max(fsPaw, g.w * exp(-dot(q, q)));
  }
  float fsRagged = texture2D(fs_ripple, vec2(fsPawAt.x / 31.0, fsPawAt.y / 88.0 - fs_time.x * 0.075) + fsFlow * 0.6).b;
  fsPaw *= smoothstep(0.30, 0.62, fsRagged + fsPaw * 0.16);
  vec2 fsPawUV = vec2(fsPawAt.x / 3.4, fsPawAt.y / 1.7 - fs_time.x * 0.9);
  vec2 fsFlurry = texture2D(fs_ripple, fsPawUV).xy * 2.0 - 1.0;
  fsSlope += (fsWind * fsFlurry.y + fsAcross * fsFlurry.x * 0.5) * fsPaw * 0.17 * (1.0 - smoothstep(0.1, 0.45, length(fwidth(fsPawUV))));
#endif

  //#EXT_RUFFLE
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
  float fsSpread = smoothstep(30.0, 310.0, fsDist);
  float fsGrazing = 1.0 - smoothstep(0.012, 0.24, abs(vEyePosition.y - vPositionW.y) / max(1.0, fsDist));
#ifdef FS_WIND_SEA
  // A rough sea keeps its shape to the horizon: flatten only as far as it must not alias.
  normalW = normalize(mix(normalW, vec3(0.0, 1.0, 0.0), max(fsSpread * 0.52, fsGrazing * 0.34)));
#else
  normalW = normalize(mix(normalW, vec3(0.0, 1.0, 0.0), max(fsSpread * 0.76, fsGrazing * 0.62)));
#endif
  fsGloss = fsSpread + fsPaw * 0.8;
  fsRuffle = fsPaw;
  if (fsNearHull) fsLee = exp(-fsNear / 1.15) * (1.0 - smoothstep(4.0, 6.0, fsNear));

  // Foam texture at two scales (it breaks every foam band into lace), its cells warped by the ripples so
  // the tiling Worley walls never read as a grid close to the hull.
  vec2 fsWarp = (fsA * 0.6 + fsCx * 0.4) * 0.22;
#ifdef FS_WIND_SEA
  // Spume: clumps (value noise) broken into bubbles, not the lace's cell walls, which read as marble veins.
  vec2 fsSpumeAt = vPositionW.xz / 11.0 + fsWarp * 0.3 + fsWind * fs_time.x * 0.012;
  vec3 fsGrain = texture2D(fs_spume, fsSpumeAt).rgb;
  vec3 fsFine = texture2D(fs_spume, fsRotation * vPositionW.xz / 2.1 + fsWarp * 0.4 - fsWind * fs_time.x * 0.03).rgb;
  float fsBreak = clamp((fsGrain.r * 0.55 + fsFine.r * 0.45 - 0.5) * 2.2 + 0.5 + (fsFine.g - 0.35) * 0.04, 0.0, 1.0);
#else
  float fsLace = texture2D(fs_foam, vPositionW.xz / 6.5 + fsWarp + fsWind * fs_time.x * 0.01).r;
  float fsLace2 = texture2D(fs_foam, vPositionW.xz / 2.3 + fsWarp * 1.7 - fsWind * fs_time.x * 0.017).r;
  float fsBreak = fsLace * 0.65 + fsLace2 * 0.35;
#endif

  // Crests: where the surface pinches, more as the storm grows.
  float fsCrest = (1.0 - smoothstep(fs_time.y - 0.35, fs_time.y, fsD.w)) * smoothstep(0.14, 0.72, fsD.y / max(0.2, fs_sea.x));
  float fsFoam = fsCrest * smoothstep(0.35, 0.85, fsBreak + fs_sea.z * 0.25);
#ifdef FS_WIND_SEA
  float fsCompression = 1.0 - fsD.w;
  float fsHigh = smoothstep(-.05, .75, fsD.y / max(.2, fs_sea.x));
  fsCrest = smoothstep(.17, .33, fsCompression) * fsHigh;
  float fsTrail = max(smoothstep(.2, .38, vFsFoam.x) * .66, smoothstep(.22, .4, vFsFoam.y) * .4);
  // A breaking crest is nearly solid white with holes; what it leaves behind thins to clumps.
  float fsCover = fsCrest * .8 + fsTrail * .45;
  fsFoam = smoothstep(.94 - fsCover, 1.2 - fsCover, fsBreak) * min(1.0, fsCover * 1.8);
  // Spume drawn out along the wind: the same clumps stretched downwind and broken into flecks, in patches.
  vec2 fsStreakUV = vec2(dot(fsWorld, vec2(-fsWind.y, fsWind.x)) / 9.0 + fsA.x * .03, dot(fsWorld, fsWind) / 70.0 - fs_time.x * .02);
  float fsStreak = texture2D(fs_spume, fsStreakUV).r * .75 + texture2D(fs_spume, fsStreakUV * vec2(2.3, 1.7)).r * .25;
  float fsPatch = texture2D(fs_spume, fsWorld / 83.0 + fsWind * fs_time.x * .004).r;
  fsFoam += smoothstep(.56, .8, fsStreak) * smoothstep(.42, .7, fsPatch + fsCompression * .5) * smoothstep(.25, .65, fsFine.g + fsFine.r * .5)
    * .42 * (1.0 - smoothstep(90.0, 420.0, fsDist));
#endif

  // Her wash: white water along the hull (most at the bow), the Kelvin arms and the churned track astern.
  float fsBowness = smoothstep(${(FARSHORE.length * 0.12).toFixed(2)}, ${(FARSHORE.length * 0.5).toFixed(2)}, fsL.y);
  float fsReach = 1.0 - smoothstep(4.0, 6.0, fsNear);
  if (fsNearHull && fsLocalY > fsKeel) {
    float rollWash = clamp(0.6 + fsLocalY * 0.65 + fs_sea.z * 0.4, 0.2, 1.2);
    float contact = exp(-fsNear / (0.22 + fsBowness * 0.6)) * fsReach;
    fsFoam += contact * (0.38 + 0.58 * fsBowness) * rollWash * smoothstep(0.05, 0.59, fsBreak + 0.24);
  }
  float fsBehind = -(fsL.y + ${(FARSHORE.length / 2 - 0.4).toFixed(2)});
  if (fsBehind > 0.0) {
    float arm = abs(fsL.x) - (fsBehind * 0.354 + 1.4 + sin(fsBehind * 0.17) * 0.48);
    float arms = exp(-arm * arm / (0.5 + fsBehind * 0.05)) * exp(-fsBehind / 95.0);
    float width = 1.3 + fsBehind * 0.07;
    float track = exp(-fsL.x * fsL.x / (width * width)) * exp(-fsBehind / 55.0);
    float wakeCrests = 0.70 + 0.30 * sin(fsBehind * 1.6 + abs(fsL.x) * 0.7);
    fsFoam += (arms * 0.67 * wakeCrests + track * 0.74) * smoothstep(0.12, 0.70, fsBreak + 0.17) * fs_ship.w * smoothstep(0.0, 1.8, fsBehind);
  }
  // The bow wave's arms start at her stem.
  float fsAhead = ${(FARSHORE.length / 2 + 0.6).toFixed(2)} - fsL.y;
  if (fsAhead > 0.0 && fsAhead < 40.0) {
    float bowArm = abs(fsL.x) - (fsAhead * 0.36 + 0.2);
    fsFoam += exp(-bowArm * bowArm / (0.25 + fsAhead * 0.04)) * exp(-fsAhead / 14.0) * smoothstep(0.25, 0.8, fsBreak + 0.2) * fs_ship.w * 0.8 * smoothstep(0.0, 1.0, fsAhead);
  }
  fsFoam += fsRing * smoothstep(0.15, 0.6, fsBreak + 0.2);
#ifdef FS_WIND_SEA
  float fsBow = smoothstep(.07, .3, vFsFoam.z);
  fsFoam += smoothstep(1.0 - fsBow, 1.25 - fsBow, fsBreak) * min(1.0, fsBow * 2.0);
  // The water she has churned: aerated green-white round the stem and down the track.
  float fsChurn = (fsNearHull ? exp(-fsNear / (0.9 + fsBowness * 1.4)) * (0.35 + 0.65 * fsBowness) * fsReach : 0.0)
    + (fsBehind > 0.0 ? exp(-fsL.x * fsL.x / (3.0 + fsBehind * 0.6)) * exp(-fsBehind / 38.0) * smoothstep(0.0, 2.5, fsBehind) : 0.0);
#endif

#ifdef FS_GUSTS
  // Flecks of foam drawn out downwind where the gust is hardest.
  fsFoam += smoothstep(0.52, 0.9, fsPaw) * smoothstep(0.55, 0.9, fsBreak) * 0.3;
#endif

  // Shallows and surf round the islands (x, z, shore radius, shelf radius).
  float fsShallow = 0.0;
#ifdef FS_AUTHORED_SHORE
  // The Gale's own coast (its island carries no ring below).
  vec2 uv = vFsShoreUV;
  if (all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
    // Match the signed distance range baked in build-gale-kit.py.
    float bottom = texture2D(fs_shore, uv).r * 92.0 - 12.0;
    fsShallow = max(fsShallow, (1.0 - smoothstep(1.5, 51.0, bottom)) * .73);
    if (bottom < 27.0) {
        float edge = bottom - fsD.y * 1.5;
        float wash = 1.0 - smoothstep(.3, 7.5, abs(edge - 1.7));
        float swell = smoothstep(.08, .72, .48 + .43 * sin(edge * .64 + fsA.x - fs_time.x * 1.87));
        float breaker = (1.0 - smoothstep(1.0, 14.0, abs(edge - 7.0))) * swell;
        fsFoam += (wash * .59 + breaker * .43) * smoothstep(.18, .69, fsBreak + fsCrest * .21);
    }
  }
#endif
  for (int i = 0; i < 2; i++) {
    vec4 isl = i == 0 ? fs_island0 : fs_island1;
    if (isl.w <= 0.0) continue;
    float d = length(vPositionW.xz - isl.xy);
    float wobble = (fsHash(floor(vPositionW.xz / 23.0)) - 0.5) * isl.z * 0.12;
    fsShallow = max(fsShallow, 1.0 - smoothstep(isl.z, isl.w, d + wobble));
    float surf = exp(-pow((d + wobble - isl.z * 1.02) / (isl.z * 0.035 + 2.0), 2.0));
    fsFoam += surf * smoothstep(0.2, 0.7, fsBreak + 0.3 * sin(d * 0.35 - fs_time.x * 1.4));
  }

  //#EXT_SURFACE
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
  fsWater *= 1.0 - 0.45 * fsPaw;
  // Thin crests let light through: brighter, greener water near their tops.
  fsWater += fs_shallow.rgb * 0.12 * clamp(fsD.y / max(0.2, fs_sea.x * 1.6), 0.0, 1.0);
#ifdef FS_WIND_SEA
  float fsLift = clamp(fsD.y / max(0.2, fs_sea.x * 1.1), -1.0, 1.0);
  fsWater *= 1.0 - 0.32 * max(-fsLift, 0.0);
  fsWater += fs_shallow.rgb * (0.16 * max(fsLift, 0.0) + 0.55 * smoothstep(.1, .3, 1.0 - fsD.w) * max(fsLift, 0.0));
  fsWater = mix(fsWater, fs_shallow.rgb * 1.15 + vec3(.04, .07, .08), clamp(fsChurn, 0.0, 1.0) * fs_ship.w * smoothstep(.1, .6, fsBreak + .2) * .75);
  // Foam is not one white: thin and grey-green where the water shows through, bright where it piles.
  vec3 fsFoamTone = mix(vec3(0.5, 0.6, 0.63), vec3(0.88, 0.91, 0.93), smoothstep(.3, .85, fsFine.r * .7 + fsGrain.r * .5 + fsFine.g * .12));
  surfaceAlbedo = mix(fsWater, fsFoamTone, fsFoam * .94);
#else
  surfaceAlbedo = mix(fsWater, vec3(0.70, 0.76, 0.80), fsFoam);
#endif
}
#endif
`;

// Foam is matte; open water is glossy (the reflections and the sun's road).
const ROUGHNESS = `
#ifdef FS_OCEAN
float roughness=mix(reflectivityOut.roughness + fsGloss * 0.19, 0.72, fsFoamMix);float microSurface=1.0-roughness;
#else
float microSurface=reflectivityOut.microSurface;float roughness=reflectivityOut.roughness;
#endif
`;

// Light scattered through the waves toward the viewer when he looks into the sun.
const BEFORE_COMPOSITION = `
#ifdef FS_OCEAN
// Her shadow, the islands' and the clouds': the sun's light is already gone from the surface, and here the water
// under it loses what the sun lit inside it. The sun is the only light with a shadow, so the mean gives it back.
float fsSunlit = clamp(aggShadow * numLights - (numLights - 1.0), 0.0, 1.0);
finalIrradiance *= mix(0.42, 1.0, fsSunlit) * (1.0 - 0.5 * fsLee);
#ifdef FS_WIND_SEA
{
  // Waves whose reflection ray points down see adjacent water, with the horizon as the limiting case.
  // A continuous lobe at y=0 avoids the hard sky/probe-floor division in steep seas.
  vec3 fsEye = normalize(vEyePosition.xyz - vPositionW);
  vec3 fsR = reflect(-fsEye, normalW);
  float fsSkyElev = smoothstep(-.1, .55, fsR.y);
  // An overcast sky: bright at the horizon, darker overhead; the probe's clouds break it up.
  vec3 fsSky = mix(fs_horizon.rgb * .66, fs_zenith.rgb * .52, fsSkyElev);
  float fsF = .0204 + .9796 * pow(1.0 - clamp(dot(fsEye, normalW), 0.0, 1.0), 5.0);
  float fsLight = pow(max(0.0, dot(fsR, fs_sunDir.xyz)), mix(24.0, 180.0, 1.0 - fsGloss));
  vec3 fsReflection = fsSky + vec3(.95, .93, .86) * fsLight * fs_sunDir.w * .55;
  finalRadianceScaled = mix(fsReflection * fsF, finalRadianceScaled, .42) * (1.0 - fsFoamMix);
  finalEmissive += fs_horizon.rgb * .1 * fsFoamMix;
}
#else
{
  vec3 fsR = reflect(-normalize(vEyePosition.xyz - vPositionW), normalW);
  finalRadianceScaled *= mix(0.55, 1.0, smoothstep(-0.42, 0.02, fsR.y));
}
#endif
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
// What the surface mirrors, sky and island alike, sinks with it into her shade and under a gust.
finalRadianceScaled *= mix(0.72, 1.0, fsSunlit) * (1.0 - 0.45 * fsLee) * (1.0 - 0.4 * fsRuffle);
{
  vec3 fsV = normalize(vEyePosition.xyz - vPositionW);
  // A lobe round the sun's bearing only (a wide one tints the whole sea toward the shallows' colour).
  float fsBack = pow(clamp(dot(-fsV, fs_sunDir.xyz), 0.0, 1.0), 3.0);
  float fsLift = clamp(vFsBase.z / max(0.2, fs_sea.x) * 0.5 + 0.5, 0.0, 1.0);
  finalEmissive += fs_scatter.rgb * fs_sunDir.w * fsBack * fsLift * fsLift * (1.0 - fsFoamMix) * mix(0.25, 1.0, fsSunlit);
}
//#EXT_LIGHT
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
  ship = { x: 0, z: 0, heading: 0, wash: 1, heave: 0, pitch: 0, roll: 0 };
  deep = new Color3(0.02, 0.05, 0.08);
  shallow = new Color3(0.1, 0.45, 0.42);
  scatter = new Color3(0.05, 0.25, 0.22);
  sun: [number, number, number, number] = [0, 1, 0, 1];
  horizon = new Color3();
  zenith = new Color3();
  islands: [number, number, number, number][] = [[0, 0, 0, 0], [0, 0, 0, 0]];
  /** 1, or -1 to mirror the waves and wind across the course (the route's side). */
  mirror: 1 | -1 = 1;
  /** A whirlpool: x, z, radius, strength (0 = none). The sea opens there onto the funnel mesh. */
  hole: [number, number, number, number] = [0, 0, 0, 0];
  readonly ripples = new Float32Array(RIPPLES * 4);
  /** The gusts on the water (voyage-motion.ts gustPatches): x, z, radius, strength. */
  readonly gusts = new Float32Array(GUSTS * 4);
  rippleMap: Texture;
  foamMap: Texture;
  /** The Gale's spume (clumps and bubbles); null on every other sea. */
  spumeMap: Texture | null = null;
  /** The planar reflection (mirror.ts), set once before the scene compiles; its strength and the waves' push on it. */
  mirrorTexture: BaseTexture | null = null;
  mirrorStrength = 1;
  mirrorDistortion = 0.035;
  shoreline: RawTexture | null = null;
  private shoreFrame: [number, number, number, number] = [0, 0, 1, 0];

  constructor(material: PBRMaterial, rippleMap: Texture, foamMap: Texture, private readonly detail: 0 | 1 | 2, private readonly windSea: boolean, private readonly extension: OceanExtension | null = null) {
    super(material, NAME, 230, new OceanDefines(), true, true);
    this.rippleMap = rippleMap;
    this.foamMap = foamMap;
  }

  getClassName() {
    return "VoyageOceanPlugin";
  }

  setShoreline(data: Uint8Array, x: number, z: number, yaw: number) {
    if (data.length !== GALE_SHORE_SIZE ** 2) throw new Error("Invalid Gale coastline field.");
    this.shoreline?.dispose();
    this.shoreline = RawTexture.CreateRTexture(data, GALE_SHORE_SIZE, GALE_SHORE_SIZE, this._material.getScene(), false, false, Texture.BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
    this.shoreline.name = "Gale coastline distance";
    this.shoreline.wrapU = this.shoreline.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.shoreFrame = [x, z, Math.cos(yaw), Math.sin(yaw)];
  }

  isCompatible(shaderLanguage: ShaderLanguage) {
    return shaderLanguage === ShaderLanguage.GLSL;
  }

  prepareDefines(defines: OceanDefines) {
    defines.FS_OCEAN = true;
    defines.FS_MIRROR = !!this.mirrorTexture;
    defines.FS_RIPPLE_HEIGHT = this.detail > 0;
    // Gale's radial grid is dense enough to carry the same slope field by interpolation.
    // Keep the independent capillary detail per fragment at every tier.
    defines.FS_VERTEX_WAVES = this.detail < 2 || this.windSea;
    defines.FS_WIND_SEA = this.windSea;
    defines.FS_AUTHORED_SHORE = this.shoreline !== null;
    defines.FS_GUSTS = this.detail > 0;
    // The sun's shadows on the water take the hardware's single filtered read, never the contact-hardening search
    // (32 reads a pixel over half the picture): the waves break the shadow's edge up well enough.
    const lights = defines as unknown as Record<string, boolean>;
    for (let i = 0; i < 4; i++) {
      if (!lights[`SHADOWPCSS${i}`]) continue;
      lights[`SHADOWPCSS${i}`] = false;
      lights[`SHADOWPCF${i}`] = lights[`SHADOWLOWQUALITY${i}`] = true;
    }
  }

  isReadyForSubMesh() {
    return this.rippleMap.isReady() && this.foamMap.isReady() && (this.spumeMap?.isReady() ?? true) && (this.shoreline?.isReady() ?? true);
  }

  getSamplers(samplers: string[]) {
    samplers.push("fs_ripple", "fs_foam", "fs_spume", "fs_mirror", "fs_shore", ...(this.extension?.samplers ?? []));
  }

  getUniforms() {
    const ubo = this.extension ? [...UNIFORMS, ...this.extension.uniforms] : UNIFORMS;
    const decl = ubo.map(u => `uniform ${u.type} ${u.name}${u.arraySize ? `[${u.arraySize}]` : ""};`).join("\n");
    return { ubo, vertex: decl, fragment: decl };
  }

  bindForSubMesh(ubo: UniformBuffer) {
    // fs_time: the clock, the crest threshold (lower = more whitecaps), the mirror (1 or -1), the whirlpool's pull.
    ubo.updateFloat4("fs_time", this.time, 0.62 - this.storm * 0.28, this.mirror, this.hole[3]);
    ubo.updateFloat4("fs_hole", this.hole[0], this.hole[1], this.hole[2], this.hole[3]);
    ubo.updateFloat4("fs_sea", this.height, this.chop, this.storm, this.ripple);
    ubo.updateFloat4("fs_ship", this.ship.x, this.ship.z, this.ship.heading, this.ship.wash);
    ubo.updateFloat4("fs_shipPose", this.ship.heave, this.ship.pitch, this.ship.roll, 0);
    ubo.updateFloat4("fs_deep", this.deep.r, this.deep.g, this.deep.b, 1);
    ubo.updateFloat4("fs_shallow", this.shallow.r, this.shallow.g, this.shallow.b, 1);
    ubo.updateFloat4("fs_scatter", this.scatter.r, this.scatter.g, this.scatter.b, 1);
    ubo.updateFloat4("fs_sunDir", this.sun[0], this.sun[1], this.sun[2], this.sun[3]);
    ubo.updateFloat4("fs_horizon", this.horizon.r, this.horizon.g, this.horizon.b, 1);
    ubo.updateFloat4("fs_zenith", this.zenith.r, this.zenith.g, this.zenith.b, 1);
    const [a, b] = this.islands;
    ubo.updateFloat4("fs_island0", a[0], a[1], a[2], a[3]);
    ubo.updateFloat4("fs_island1", b[0], b[1], b[2], b[3]);
    if (this.shoreline) {
      ubo.updateFloat4("fs_shoreFrame", ...this.shoreFrame);
      ubo.setTexture("fs_shore", this.shoreline);
    }
    ubo.updateFloatArray("fs_ripples", this.ripples);
    ubo.updateFloatArray("fs_gusts", this.gusts);
    ubo.setTexture("fs_ripple", this.rippleMap);
    ubo.setTexture("fs_foam", this.foamMap);
    if (this.spumeMap) ubo.setTexture("fs_spume", this.spumeMap);
    this.extension?.bind(ubo);
    if (this.mirrorTexture) {
      // The size of whatever is being drawn into (the picture, or a post-process's target at its own scale).
      const engine = this._material.getScene().getEngine();
      ubo.updateFloat4("fs_screen", 1 / engine.getRenderWidth(), 1 / engine.getRenderHeight(), this.mirrorStrength, this.mirrorDistortion);
      ubo.setTexture("fs_mirror", this.mirrorTexture);
    }
  }

  getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === "vertex") return { CUSTOM_VERTEX_DEFINITIONS: VERTEX_DEFS, CUSTOM_VERTEX_UPDATE_WORLDPOS: VERTEX_WORLD.replace("//#EXT_SWELL", this.extension?.swell ?? "") };
    const ext = this.extension;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: ext ? `${FRAGMENT_DEFS}\n#ifdef FS_OCEAN\n${ext.defs}\n#endif\n` : FRAGMENT_DEFS,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: FRAGMENT_SURFACE.replace("//#EXT_RUFFLE", ext?.ruffle ?? "").replace("//#EXT_SURFACE", ext?.surface ?? ""),
      "!float microSurface=reflectivityOut\\.microSurface;float roughness=reflectivityOut\\.roughness;": ROUGHNESS,
      // A wave face tilted past the horizon reflects more water, not the flat dark floor of the probe, whose hard
      // edge cut black holes in the sea: it takes the sky as far above the horizon, dimmed below (BEFORE_COMPOSITION).
      // A probe's cube is drawn upside down (INVERTCUBICMAP), so there up is -y.
      "!reflectionCoords=reflectionVector;": `
#ifdef INVERTCUBICMAP
reflectionVector.y=-abs(reflectionVector.y)-0.03;
#else
reflectionVector.y=abs(reflectionVector.y)+0.03;
#endif
reflectionCoords=reflectionVector;`,
      // The sky it mirrors is broken up by ripples finer than any the map holds: never sharper than about two degrees,
      // or every cloud and gap overhead shows as a cut-out on the face of a wave. (The sun's glitter is not from here.)
      "!float requestedReflectionLOD=reflectionLOD;": "reflectionLOD=max(reflectionLOD,log2(vReflectionMicrosurfaceInfos.x)-5.2);float requestedReflectionLOD=reflectionLOD;",
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: BEFORE_COMPOSITION.replace("//#EXT_LIGHT", ext?.light ?? ""),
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

/**
 * The Gale's spume, tiling: r clumps (four octaves of value noise), g bubbles (dots of many sizes from a
 * jittered lattice), b a finer noise.
 */
export function spumePixels(size = 256, seed = 31) {
  const coarse = noisePixels(size, seed), fine = noisePixels(size, seed + 1);
  const random = seededRandom(seed + 2);
  const cells = 22;
  const dots: [number, number, number][] = [];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) dots.push([(i + random()) / cells, (j + random()) / cells, (0.16 + 0.5 * random() * random()) / cells]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size, o = (y * size + x) * 4;
      const ci = Math.floor(u * cells), cj = Math.floor(v * cells);
      let bubble = 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ii = (ci + di + cells) % cells, jj = (cj + dj + cells) % cells;
          const p = dots[jj * cells + ii];
          const d = Math.hypot(p[0] + (ci + di - ii) / cells - u, p[1] + (cj + dj - jj) / cells - v);
          bubble = Math.max(bubble, 1 - Math.min(1, Math.max(0, (d / p[2] - 0.6) / 0.6)));
        }
      }
      data[o] = Math.round(coarse[o + 1] * 0.45 + coarse[o + 2] * 0.33 + coarse[o + 3] * 0.22);
      data[o + 1] = Math.round(bubble * 255);
      data[o + 2] = Math.round(fine[o + 2] * 0.5 + fine[o + 3] * 0.5);
      data[o + 3] = 255;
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
let spume: Uint8Array | undefined;

/** The sea: its material, its textures and its grid (segments and rings by quality). */
export function buildOcean(scene: Scene, detail: { segments: number; rings: number }, storm: number, displacement: 0 | 1 | 2 = 0, windSea = false, extension: OceanExtension | null = null): Ocean {
  const rippleMap = mapTexture(scene, ripplePixels ??= rippleSlopes(), 256, "voyage-ripples");
  const foamMap = mapTexture(scene, foamPixels ??= foamLace(), 256, "voyage-foam");
  const material = new PBRMaterial("voyage-ocean", scene);
  material.metallic = 0;
  material.roughness = (windSea ? .21 : .15) + storm * .045;
  material.albedoColor = new Color3(1, 1, 1);
  // Opaque: the rain and spray draw after it; the hull's waterline is cut in the shader instead.
  material.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
  material.environmentIntensity = 0.84;
  material.specularIntensity = 1;
  // Keep the water continuous at grazing angles across displaced grid rings.
  material.backFaceCulling = false;
  // The grid is flat and the waves live in the shader's normal: against the flat geometric normal,
  // horizon and radiance occlusion would black out every wave face turned from the camera.
  material.useHorizonOcclusion = false;
  material.useRadianceOcclusion = false;
  const plugin = new OceanPlugin(material, rippleMap, foamMap, displacement, windSea, extension);
  if (windSea) plugin.spumeMap = mapTexture(scene, spume ??= spumePixels(), 256, "voyage-spume");
  const sea = seaUniforms(storm);
  plugin.height = sea.height;
  plugin.chop = sea.chop;
  plugin.storm = storm;
  const mesh = radialGrid("voyage-ocean", scene, detail.segments, detail.rings, 5200, 0.16);
  mesh.material = material;
  mesh.isPickable = false;
  // The waves move every vertex: never cull the grid by its flat bounds.
  mesh.alwaysSelectAsActiveMesh = true;
  // Pitched waves self-shadow through their normal; shadow-map bias is
  // evaluated on the undisplaced base grid and can produce dark stripes.
  mesh.receiveShadows = false;
  return {
    mesh,
    material,
    plugin,
    dispose() {
      mesh.dispose();
      material.dispose();
      rippleMap.dispose();
      foamMap.dispose();
      plugin.spumeMap?.dispose();
      plugin.shoreline?.dispose();
    },
  };
}
