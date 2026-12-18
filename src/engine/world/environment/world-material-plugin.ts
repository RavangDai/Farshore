// One PBR material plugin for every custom surface in the open world, written
// for both shader languages (GLSL for WebGL 2, WGSL for WebGPU), so custom
// surfaces keep Babylon's lighting, shadows, fog, image-based light and tone
// mapping instead of re-implementing them in a bare ShaderMaterial.
//
//   OW_TERRAIN  four-layer splat (sand, meadow, trail, rock) with tiled PBR
//               textures, triplanar rock on steep ground, wet sand at the tide line
//   OW_WIND     vegetation sway (grass, shrubs, olive canopies); dissolves within ~1.9 m of the camera
//   OW_OCEAN    Gerstner swell, depth colour, shoreline foam, shallow transparency
//   OW_SKY      the sky dome's horizon haze (matches the fog) and sun glow
//   OW_CAVE     every lit material: image-based light fades inside the sea cave,
//               which a heightfield and a roof cannot shut out by themselves
//
// The plugin is registered for every PBR material in the scene (OW_CAVE is on
// everywhere); the other features are switched on per material.

import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import { RegisterMaterialPlugin, UnregisterMaterialPlugin } from "@babylonjs/core/Materials/materialPluginManager";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Material } from "@babylonjs/core/Materials/material";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";

export const OW_PLUGIN = "FarshoreWorld";

/** Values every plugin instance reads (one object shared by the whole scene). */
export type WorldShading = {
  time: number;
  /** Wind direction (x, z) and strength. */
  wind: [number, number, number];
  waterLevel: number;
  /** Cave volume: centre, half extents, yaw (radians) and how dark the inside gets (0-1). */
  cave: { centre: [number, number, number]; half: [number, number, number]; yaw: number; strength: number };
  /** Sky: haze colour (linear), sun direction (towards the sun). */
  haze: [number, number, number];
  sun: [number, number, number];
  sunGlow: [number, number, number];
  /** 0 calm - 1 a full storm: the swell grows (the campaign's opening). */
  storm: number;
};

export const shading: WorldShading = {
  time: 0,
  wind: [0.8, 0.6, 1],
  waterLevel: 0,
  cave: { centre: [0, -100, 0], half: [1, 1, 1], yaw: 0, strength: 0 },
  haze: [0.75, 0.8, 0.85],
  sun: [0, 1, 0],
  sunGlow: [1, 0.85, 0.6],
  storm: 0,
};

export type TerrainTextures = {
  albedo: [BaseTexture, BaseTexture, BaseTexture, BaseTexture];
  normal: [BaseTexture, BaseTexture, BaseTexture, BaseTexture];
  /** Metres per texture tile for each layer. */
  tile: [number, number, number, number];
  /** Per layer: colour multiplier (r, g, b) and saturation (0 grey - 1 as painted). */
  grade: [number, number, number, number][];
};

class WorldDefines extends MaterialDefines {
  OW_TERRAIN = false;
  OW_WIND = false;
  OW_OCEAN = false;
  OW_SKY = false;
  OW_CAVE = false;
}

const SAMPLERS = ["owAlb0", "owAlb1", "owAlb2", "owAlb3", "owNor0", "owNor1", "owNor2", "owNor3"] as const;

// ------------------------------------------------------------------ GLSL
const GLSL = {
  vertexDefs: `
#ifdef OW_TERRAIN
attribute vec4 ow_splat;
varying vec4 vOwSplat;
#endif
#ifdef OW_OCEAN
attribute float ow_depth;
varying float vOwDepth;
#endif
#if defined(OW_WIND) || defined(OW_OCEAN)
float owSwell(vec2 p, float t) {
  return sin(dot(p, vec2(0.11, 0.07)) + t * 0.9) * 0.22 + sin(dot(p, vec2(-0.05, 0.16)) + t * 1.3) * 0.13 + sin(dot(p, vec2(0.27, -0.19)) + t * 2.1) * 0.05;
}
#endif
`,
  vertexWorld: `
#ifdef OW_TERRAIN
vOwSplat = ow_splat;
#endif
#ifdef OW_WIND
{
  float owH = max(positionUpdated.y, 0.0) * ow_wind.w;
  vec3 owBase = finalWorld[3].xyz;
  float owPhase = dot(owBase.xz, vec2(0.37, 0.21));
  float owS = sin(ow_time * 1.7 + owPhase) * 0.6 + sin(ow_time * 3.9 + owPhase * 2.3) * 0.25 + 0.35;
  worldPos.xz += ow_wind.xy * ow_wind.z * owS * owH * owH;
  vPositionW = worldPos.xyz;
}
#endif
#ifdef OW_OCEAN
{
  vOwDepth = ow_depth;
  float owAmp = clamp(ow_depth / 3.0, 0.08, 1.0);
  worldPos.y += owSwell(worldPos.xz, ow_time) * owAmp * (1.0 + ow_misc.z * 3.2);
  vPositionW = worldPos.xyz;
}
#endif
`,
  fragmentDefs: `
#ifdef OW_TERRAIN
varying vec4 vOwSplat;
uniform sampler2D owAlb0; uniform sampler2D owAlb1; uniform sampler2D owAlb2; uniform sampler2D owAlb3;
uniform sampler2D owNor0; uniform sampler2D owNor1; uniform sampler2D owNor2; uniform sampler2D owNor3;
#endif
#ifdef OW_OCEAN
varying float vOwDepth;
#endif
float owHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float owNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(owHash(i), owHash(i + vec2(1.0, 0.0)), u.x), mix(owHash(i + vec2(0.0, 1.0)), owHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 owGrade(vec3 c, vec4 g) { float l = dot(c, vec3(0.299, 0.587, 0.114)); return mix(vec3(l), c, g.w) * g.rgb; }
float owCaveShade(vec3 p) {
  vec3 d = p - ow_caveCentre.xyz;
  float c = cos(ow_caveCentre.w); float s = sin(ow_caveCentre.w);
  vec3 l = vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
  vec3 q = abs(l) / max(ow_caveHalf.xyz, vec3(0.01));
  float inside = 1.0 - smoothstep(0.55, 1.0, max(max(q.x, q.y), q.z));
  return 1.0 - inside * ow_caveHalf.w;
}
`,
  fragmentAlbedo: `
#ifdef OW_WIND
// Foliage the camera has pushed into (an olive canopy, a bush) dissolves instead of filling the view.
if (fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) > smoothstep(0.7, 1.9, distance(vPositionW, vEyePosition.xyz))) discard;
#endif
#ifdef OW_TERRAIN
{
  vec3 owP = vPositionW;
  vec3 owN = normalize(normalW);
  vec4 sp = vOwSplat;
  vec2 uv0 = owP.xz / ow_tile.x; vec2 uv1 = owP.xz / ow_tile.y; vec2 uv2 = owP.xz / ow_tile.z;
  vec4 a0 = texture2D(owAlb0, uv0); vec4 a1 = texture2D(owAlb1, uv1); vec4 a2 = texture2D(owAlb2, uv2);
  // Macro variation breaks the meadow's tiling.
  vec4 a1f = texture2D(owAlb1, owP.xz / (ow_tile.y * 5.3));
  a1.rgb = mix(a1.rgb, a1f.rgb, 0.45) * (0.82 + 0.36 * owNoise(owP.xz * 0.045));
  // Triplanar rock.
  vec3 tw = pow(abs(owN), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
  vec4 rx = texture2D(owAlb3, owP.zy / ow_tile.w); vec4 ry = texture2D(owAlb3, owP.xz / ow_tile.w); vec4 rz = texture2D(owAlb3, owP.xy / ow_tile.w);
  vec4 a3 = rx * tw.x + ry * tw.y + rz * tw.z;
  // Height-aware blend: brighter texels win at the borders, so layers meet in crisp, natural edges.
  vec4 hgt = vec4(dot(a0.rgb, vec3(0.33)), dot(a1.rgb, vec3(0.33)) * 0.7, dot(a2.rgb, vec3(0.33)), dot(a3.rgb, vec3(0.33)) * 1.2);
  vec4 w = sp + hgt * 0.45;
  float mx = max(max(w.x, w.y), max(w.z, w.w)) - 0.28;
  w = max(w - vec4(mx), vec4(0.0)) * step(vec4(0.001), sp);
  w /= max(w.x + w.y + w.z + w.w, 0.0001);
  vec3 alb = owGrade(a0.rgb, ow_layer0) * w.x + owGrade(a1.rgb, ow_layer1) * w.y + owGrade(a2.rgb, ow_layer2) * w.z + owGrade(a3.rgb, ow_layer3) * w.w;
  // Wet sand at the tide line.
  float wet = (1.0 - smoothstep(0.05, 0.4, owP.y - ow_misc.x)) * w.x;
  alb *= mix(1.0, 0.58, wet);
  surfaceAlbedo = pow(alb, vec3(2.2)) * ow_tint.rgb;
  // Normals: planar for the ground layers, triplanar for rock.
  vec3 n0 = texture2D(owNor0, uv0).xyz * 2.0 - 1.0; vec3 n1 = texture2D(owNor1, uv1).xyz * 2.0 - 1.0; vec3 n2 = texture2D(owNor2, uv2).xyz * 2.0 - 1.0;
  vec3 nRx = texture2D(owNor3, owP.zy / ow_tile.w).xyz * 2.0 - 1.0; vec3 nRy = texture2D(owNor3, owP.xz / ow_tile.w).xyz * 2.0 - 1.0; vec3 nRz = texture2D(owNor3, owP.xy / ow_tile.w).xyz * 2.0 - 1.0;
  vec2 flat2 = n0.xy * w.x * 0.8 + n1.xy * w.y * 0.7 + n2.xy * w.z;
  vec3 owT = normalize(vec3(1.0, 0.0, 0.0) - owN * owN.x); vec3 owB = cross(owT, owN);
  vec3 nGround = owT * flat2.x + owB * flat2.y;
  vec3 nRock = (vec3(0.0, nRx.y, nRx.x) * tw.x + vec3(nRy.x, 0.0, nRy.y) * tw.y + vec3(nRz.x, nRz.y, 0.0) * tw.z) * w.w;
  normalW = normalize(owN + (nGround + nRock) * ow_misc.y);
}
#endif
#ifdef OW_OCEAN
{
  vec3 owP = vPositionW;
  float d = max(vOwDepth, 0.0);
  float t = ow_time;
  // Ripple normals from two scrolling noise layers.
  float e = 0.35;
  vec2 q1 = owP.xz * 0.21 + vec2(t * 0.05, t * 0.03); vec2 q2 = owP.xz * 0.47 - vec2(t * 0.04, -t * 0.06);
  float hC = owNoise(q1) + owNoise(q2) * 0.5;
  float hX = owNoise(q1 + vec2(e * 0.21, 0.0)) + owNoise(q2 + vec2(e * 0.47, 0.0)) * 0.5;
  float hZ = owNoise(q1 + vec2(0.0, e * 0.21)) + owNoise(q2 + vec2(0.0, e * 0.47)) * 0.5;
  vec3 rip = vec3(hC - hX, 0.0, hC - hZ) * 1.6;
  normalW = normalize(vec3(0.0, 1.0, 0.0) + rip);
  vec3 shallow = vec3(0.30, 0.80, 0.74); vec3 mid = vec3(0.05, 0.47, 0.58); vec3 deep = vec3(0.02, 0.17, 0.32);
  vec3 col = mix(shallow, mid, smoothstep(0.2, 3.5, d));
  col = mix(col, deep, smoothstep(3.0, 9.0, d));
  // Foam: a band that breaks on the sand and pulses with the swell.
  float band = smoothstep(0.75, 0.0, d);
  float wave = 0.5 + 0.5 * sin(d * 7.0 - t * 1.6 + owNoise(owP.xz * 0.3) * 3.0);
  float foamN = owNoise(owP.xz * 1.7 + vec2(t * 0.2, 0.0));
  float foam = clamp(band * (0.35 + wave * 0.65) * smoothstep(0.35, 0.75, foamN + band * 0.4), 0.0, 1.0);
  col = mix(col, vec3(0.95, 0.97, 0.96), foam);
  surfaceAlbedo = pow(col, vec3(2.2)) * ow_tint.rgb;
  alpha = mix(0.42, 0.96, smoothstep(0.0, 2.6, d));
  alpha = max(alpha, foam * 0.95);
}
#endif
#ifdef OW_SKY
{
  vec3 dir = normalize(vPositionW - vEyePosition.xyz);
  float hz = 1.0 - smoothstep(0.0, 0.34, max(dir.y, 0.0));
  float sunDot = max(dot(dir, normalize(ow_sun.xyz)), 0.0);
  vec3 sky = surfaceAlbedo;
  sky += ow_sunGlow.rgb * (pow(sunDot, 8.0) * 0.35 + pow(sunDot, 120.0) * 1.2);
  surfaceAlbedo = mix(sky, ow_haze.rgb, hz * hz * ow_haze.w);
}
#endif
`,
  beforeComposition: `
#ifdef OW_CAVE
#ifndef UNLIT
#ifdef REFLECTION
{
  float owShade = owCaveShade(vPositionW);
  finalIrradiance *= owShade;
  finalRadianceScaled *= owShade * owShade;
}
#endif
#endif
#endif
`,
};

// ------------------------------------------------------------------ WGSL
const WGSL = {
  vertexDefs: `
#ifdef OW_TERRAIN
attribute ow_splat: vec4f;
varying vOwSplat: vec4f;
#endif
#ifdef OW_OCEAN
attribute ow_depth: f32;
varying vOwDepth: f32;
#endif
#if defined(OW_WIND) || defined(OW_OCEAN)
fn owSwell(p: vec2f, t: f32) -> f32 {
  return sin(dot(p, vec2f(0.11, 0.07)) + t * 0.9) * 0.22 + sin(dot(p, vec2f(-0.05, 0.16)) + t * 1.3) * 0.13 + sin(dot(p, vec2f(0.27, -0.19)) + t * 2.1) * 0.05;
}
#endif
`,
  vertexWorld: `
#ifdef OW_TERRAIN
vertexOutputs.vOwSplat = vertexInputs.ow_splat;
#endif
#ifdef OW_WIND
{
  let owH: f32 = max(positionUpdated.y, 0.0) * uniforms.ow_wind.w;
  let owBase: vec3f = finalWorld[3].xyz;
  let owPhase: f32 = dot(owBase.xz, vec2f(0.37, 0.21));
  let owS: f32 = sin(uniforms.ow_time * 1.7 + owPhase) * 0.6 + sin(uniforms.ow_time * 3.9 + owPhase * 2.3) * 0.25 + 0.35;
  let owOff: vec2f = uniforms.ow_wind.xy * uniforms.ow_wind.z * owS * owH * owH;
  worldPos = vec4f(worldPos.x + owOff.x, worldPos.y, worldPos.z + owOff.y, worldPos.w);
  vertexOutputs.vPositionW = worldPos.xyz;
}
#endif
#ifdef OW_OCEAN
{
  vertexOutputs.vOwDepth = vertexInputs.ow_depth;
  let owAmp: f32 = clamp(vertexInputs.ow_depth / 3.0, 0.08, 1.0);
  worldPos = vec4f(worldPos.x, worldPos.y + owSwell(worldPos.xz, uniforms.ow_time) * owAmp * (1.0 + uniforms.ow_misc.z * 3.2), worldPos.z, worldPos.w);
  vertexOutputs.vPositionW = worldPos.xyz;
}
#endif
`,
  fragmentDefs: `
#ifdef OW_TERRAIN
varying vOwSplat: vec4f;
var owAlb0Sampler: sampler; var owAlb0: texture_2d<f32>;
var owAlb1Sampler: sampler; var owAlb1: texture_2d<f32>;
var owAlb2Sampler: sampler; var owAlb2: texture_2d<f32>;
var owAlb3Sampler: sampler; var owAlb3: texture_2d<f32>;
var owNor0Sampler: sampler; var owNor0: texture_2d<f32>;
var owNor1Sampler: sampler; var owNor1: texture_2d<f32>;
var owNor2Sampler: sampler; var owNor2: texture_2d<f32>;
var owNor3Sampler: sampler; var owNor3: texture_2d<f32>;
#endif
#ifdef OW_OCEAN
varying vOwDepth: f32;
#endif
fn owHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn owNoise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(owHash(i), owHash(i + vec2f(1.0, 0.0)), u.x), mix(owHash(i + vec2f(0.0, 1.0)), owHash(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn owGrade(c: vec3f, g: vec4f) -> vec3f { let l = dot(c, vec3f(0.299, 0.587, 0.114)); return mix(vec3f(l), c, g.w) * g.rgb; }
fn owCaveShade(p: vec3f) -> f32 {
  let d = p - uniforms.ow_caveCentre.xyz;
  let c = cos(uniforms.ow_caveCentre.w); let s = sin(uniforms.ow_caveCentre.w);
  let l = vec3f(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
  let q = abs(l) / max(uniforms.ow_caveHalf.xyz, vec3f(0.01));
  let inside = 1.0 - smoothstep(0.55, 1.0, max(max(q.x, q.y), q.z));
  return 1.0 - inside * uniforms.ow_caveHalf.w;
}
`,
  fragmentAlbedo: `
#ifdef OW_WIND
if (fract(52.9829189 * fract(dot(floor(fragmentInputs.position.xy), vec2f(0.06711056, 0.00583715)))) > smoothstep(0.7, 1.9, distance(fragmentInputs.vPositionW, scene.vEyePosition.xyz))) { discard; }
#endif
#ifdef OW_TERRAIN
{
  let owP: vec3f = fragmentInputs.vPositionW;
  let owN: vec3f = normalize(normalW);
  let sp: vec4f = fragmentInputs.vOwSplat;
  let tl: vec4f = uniforms.ow_tile;
  let uv0 = owP.xz / tl.x; let uv1 = owP.xz / tl.y; let uv2 = owP.xz / tl.z;
  let a0 = textureSample(owAlb0, owAlb0Sampler, uv0);
  var a1 = textureSample(owAlb1, owAlb1Sampler, uv1);
  let a2 = textureSample(owAlb2, owAlb2Sampler, uv2);
  let a1f = textureSample(owAlb1, owAlb1Sampler, owP.xz / (tl.y * 5.3));
  a1 = vec4f(mix(a1.rgb, a1f.rgb, 0.45) * (0.82 + 0.36 * owNoise(owP.xz * 0.045)), a1.a);
  var tw: vec3f = pow(abs(owN), vec3f(4.0)); tw = tw / (tw.x + tw.y + tw.z);
  let rx = textureSample(owAlb3, owAlb3Sampler, owP.zy / tl.w); let ry = textureSample(owAlb3, owAlb3Sampler, owP.xz / tl.w); let rz = textureSample(owAlb3, owAlb3Sampler, owP.xy / tl.w);
  let a3 = rx * tw.x + ry * tw.y + rz * tw.z;
  let hgt = vec4f(dot(a0.rgb, vec3f(0.33)), dot(a1.rgb, vec3f(0.33)) * 0.7, dot(a2.rgb, vec3f(0.33)), dot(a3.rgb, vec3f(0.33)) * 1.2);
  var w: vec4f = sp + hgt * 0.45;
  let mx = max(max(w.x, w.y), max(w.z, w.w)) - 0.28;
  w = max(w - vec4f(mx), vec4f(0.0)) * step(vec4f(0.001), sp);
  w = w / max(w.x + w.y + w.z + w.w, 0.0001);
  var alb: vec3f = owGrade(a0.rgb, uniforms.ow_layer0) * w.x + owGrade(a1.rgb, uniforms.ow_layer1) * w.y + owGrade(a2.rgb, uniforms.ow_layer2) * w.z + owGrade(a3.rgb, uniforms.ow_layer3) * w.w;
  let wet = (1.0 - smoothstep(0.05, 0.4, owP.y - uniforms.ow_misc.x)) * w.x;
  alb = alb * mix(1.0, 0.58, wet);
  surfaceAlbedo = pow(alb, vec3f(2.2)) * uniforms.ow_tint.rgb;
  let n0 = textureSample(owNor0, owNor0Sampler, uv0).xyz * 2.0 - 1.0;
  let n1 = textureSample(owNor1, owNor1Sampler, uv1).xyz * 2.0 - 1.0;
  let n2 = textureSample(owNor2, owNor2Sampler, uv2).xyz * 2.0 - 1.0;
  let nRx = textureSample(owNor3, owNor3Sampler, owP.zy / tl.w).xyz * 2.0 - 1.0;
  let nRy = textureSample(owNor3, owNor3Sampler, owP.xz / tl.w).xyz * 2.0 - 1.0;
  let nRz = textureSample(owNor3, owNor3Sampler, owP.xy / tl.w).xyz * 2.0 - 1.0;
  let flat2 = n0.xy * w.x * 0.8 + n1.xy * w.y * 0.7 + n2.xy * w.z;
  let owT = normalize(vec3f(1.0, 0.0, 0.0) - owN * owN.x); let owB = cross(owT, owN);
  let nGround = owT * flat2.x + owB * flat2.y;
  let nRock = (vec3f(0.0, nRx.y, nRx.x) * tw.x + vec3f(nRy.x, 0.0, nRy.y) * tw.y + vec3f(nRz.x, nRz.y, 0.0) * tw.z) * w.w;
  normalW = normalize(owN + (nGround + nRock) * uniforms.ow_misc.y);
}
#endif
#ifdef OW_OCEAN
{
  let owP: vec3f = fragmentInputs.vPositionW;
  let d = max(fragmentInputs.vOwDepth, 0.0);
  let t = uniforms.ow_time;
  let e = 0.35;
  let q1 = owP.xz * 0.21 + vec2f(t * 0.05, t * 0.03); let q2 = owP.xz * 0.47 - vec2f(t * 0.04, -t * 0.06);
  let hC = owNoise(q1) + owNoise(q2) * 0.5;
  let hX = owNoise(q1 + vec2f(e * 0.21, 0.0)) + owNoise(q2 + vec2f(e * 0.47, 0.0)) * 0.5;
  let hZ = owNoise(q1 + vec2f(0.0, e * 0.21)) + owNoise(q2 + vec2f(0.0, e * 0.47)) * 0.5;
  let rip = vec3f(hC - hX, 0.0, hC - hZ) * 1.6;
  normalW = normalize(vec3f(0.0, 1.0, 0.0) + rip);
  let shallow = vec3f(0.30, 0.80, 0.74); let mid = vec3f(0.05, 0.47, 0.58); let deep = vec3f(0.02, 0.17, 0.32);
  var col = mix(shallow, mid, smoothstep(0.2, 3.5, d));
  col = mix(col, deep, smoothstep(3.0, 9.0, d));
  let band = smoothstep(0.75, 0.0, d);
  let wave = 0.5 + 0.5 * sin(d * 7.0 - t * 1.6 + owNoise(owP.xz * 0.3) * 3.0);
  let foamN = owNoise(owP.xz * 1.7 + vec2f(t * 0.2, 0.0));
  let foam = clamp(band * (0.35 + wave * 0.65) * smoothstep(0.35, 0.75, foamN + band * 0.4), 0.0, 1.0);
  col = mix(col, vec3f(0.95, 0.97, 0.96), foam);
  surfaceAlbedo = pow(col, vec3f(2.2)) * uniforms.ow_tint.rgb;
  alpha = mix(0.42, 0.96, smoothstep(0.0, 2.6, d));
  alpha = max(alpha, foam * 0.95);
}
#endif
#ifdef OW_SKY
{
  let dir = normalize(fragmentInputs.vPositionW - scene.vEyePosition.xyz);
  let hz = 1.0 - smoothstep(0.0, 0.34, max(dir.y, 0.0));
  let sunDot = max(dot(dir, normalize(uniforms.ow_sun.xyz)), 0.0);
  var sky: vec3f = surfaceAlbedo;
  sky = sky + uniforms.ow_sunGlow.rgb * (pow(sunDot, 8.0) * 0.35 + pow(sunDot, 120.0) * 1.2);
  surfaceAlbedo = mix(sky, uniforms.ow_haze.rgb, hz * hz * uniforms.ow_haze.w);
}
#endif
`,
  beforeComposition: `
#ifdef OW_CAVE
#ifndef UNLIT
#ifdef REFLECTION
{
  let owShade = owCaveShade(fragmentInputs.vPositionW);
  finalIrradiance = finalIrradiance * owShade;
  finalRadianceScaled = finalRadianceScaled * owShade * owShade;
}
#endif
#endif
#endif
`,
};

const UNIFORMS = [
  { name: "ow_time", size: 1, type: "float" },
  { name: "ow_wind", size: 4, type: "vec4" },
  { name: "ow_tile", size: 4, type: "vec4" },
  { name: "ow_misc", size: 4, type: "vec4" },
  { name: "ow_tint", size: 4, type: "vec4" },
  { name: "ow_layer0", size: 4, type: "vec4" },
  { name: "ow_layer1", size: 4, type: "vec4" },
  { name: "ow_layer2", size: 4, type: "vec4" },
  { name: "ow_layer3", size: 4, type: "vec4" },
  { name: "ow_caveCentre", size: 4, type: "vec4" },
  { name: "ow_caveHalf", size: 4, type: "vec4" },
  { name: "ow_haze", size: 4, type: "vec4" },
  { name: "ow_sun", size: 4, type: "vec4" },
  { name: "ow_sunGlow", size: 4, type: "vec4" },
];

export type WorldSurface = "plain" | "terrain" | "wind" | "ocean" | "sky";

export class WorldMaterialPlugin extends MaterialPluginBase {
  surface: WorldSurface = "plain";
  terrain: TerrainTextures | null = null;
  /** Sway strength for OW_WIND (0 = rigid), scaled by the vertex's height above the model's origin. */
  sway = 1;
  /** Bump strength (terrain) and tint (terrain; the ocean's colour, which the voyages shade per weather). */
  bump = 1;
  tint: [number, number, number] = [1, 1, 1];

  constructor(material: Material) {
    super(material, OW_PLUGIN, 220, new WorldDefines(), true, true);
  }

  getClassName() {
    return "WorldMaterialPlugin";
  }

  isCompatible(shaderLanguage: ShaderLanguage) {
    return shaderLanguage === ShaderLanguage.GLSL || shaderLanguage === ShaderLanguage.WGSL;
  }

  /** Switch this material's surface kind (rebuilds its shader once). */
  setSurface(surface: WorldSurface, terrain?: TerrainTextures) {
    this.surface = surface;
    if (terrain) this.terrain = terrain;
    this.markAllDefinesAsDirty();
  }

  prepareDefines(defines: WorldDefines) {
    defines.OW_TERRAIN = this.surface === "terrain" && !!this.terrain;
    defines.OW_WIND = this.surface === "wind";
    defines.OW_OCEAN = this.surface === "ocean";
    defines.OW_SKY = this.surface === "sky";
    defines.OW_CAVE = true;
  }

  isReadyForSubMesh() {
    if (this.surface !== "terrain" || !this.terrain) return true;
    return [...this.terrain.albedo, ...this.terrain.normal].every(t => t.isReady());
  }

  getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh) {
    if (this.surface === "terrain" && mesh.isVerticesDataPresent("ow_splat")) attributes.push("ow_splat");
    if (this.surface === "ocean" && mesh.isVerticesDataPresent("ow_depth")) attributes.push("ow_depth");
  }

  getSamplers(samplers: string[]) {
    if (this.surface === "terrain") samplers.push(...SAMPLERS);
  }

  getUniforms(shaderLanguage: ShaderLanguage = ShaderLanguage.GLSL) {
    // WGSL always reads the material's uniform buffer (declared from `ubo`); the plain
    // declarations are GLSL's fallback for engines without uniform buffers.
    if (shaderLanguage === ShaderLanguage.WGSL) return { ubo: UNIFORMS };
    const decl = UNIFORMS.map(u => `uniform ${u.type} ${u.name};`).join("\n");
    return { ubo: UNIFORMS, vertex: decl, fragment: decl };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer) {
    const s = shading;
    uniformBuffer.updateFloat("ow_time", s.time);
    uniformBuffer.updateFloat4("ow_wind", s.wind[0], s.wind[1], s.wind[2], this.sway);
    const t = this.terrain?.tile ?? [4, 4, 4, 4];
    uniformBuffer.updateFloat4("ow_tile", t[0], t[1], t[2], t[3]);
    uniformBuffer.updateFloat4("ow_misc", s.waterLevel, this.bump, s.storm, 0);
    uniformBuffer.updateFloat4("ow_tint", this.tint[0], this.tint[1], this.tint[2], 1);
    for (let i = 0; i < 4; i++) {
      const g = this.terrain?.grade[i] ?? [1, 1, 1, 1];
      uniformBuffer.updateFloat4(`ow_layer${i}`, g[0], g[1], g[2], g[3]);
    }
    const c = s.cave;
    uniformBuffer.updateFloat4("ow_caveCentre", c.centre[0], c.centre[1], c.centre[2], c.yaw);
    uniformBuffer.updateFloat4("ow_caveHalf", c.half[0], c.half[1], c.half[2], c.strength);
    uniformBuffer.updateFloat4("ow_haze", s.haze[0], s.haze[1], s.haze[2], 1);
    uniformBuffer.updateFloat4("ow_sun", s.sun[0], s.sun[1], s.sun[2], 0);
    uniformBuffer.updateFloat4("ow_sunGlow", s.sunGlow[0], s.sunGlow[1], s.sunGlow[2], 0);
    if (this.surface === "terrain" && this.terrain) {
      for (let i = 0; i < 4; i++) {
        uniformBuffer.setTexture(SAMPLERS[i], this.terrain.albedo[i]);
        uniformBuffer.setTexture(SAMPLERS[i + 4], this.terrain.normal[i]);
      }
    }
  }

  getCustomCode(shaderType: string, shaderLanguage: ShaderLanguage = ShaderLanguage.GLSL): Record<string, string> {
    const src = shaderLanguage === ShaderLanguage.WGSL ? WGSL : GLSL;
    if (shaderType === "vertex") {
      return { CUSTOM_VERTEX_DEFINITIONS: src.vertexDefs, CUSTOM_VERTEX_UPDATE_WORLDPOS: src.vertexWorld };
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: src.fragmentDefs,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: src.fragmentAlbedo,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: src.beforeComposition,
    };
  }
}

/** Adds the plugin to every PBR material created from now on. Returns the undo. */
export function registerWorldPlugin() {
  RegisterMaterialPlugin(OW_PLUGIN, material => (material instanceof PBRMaterial ? new WorldMaterialPlugin(material) : null));
  return () => UnregisterMaterialPlugin(OW_PLUGIN);
}

export function worldPlugin(material: Material): WorldMaterialPlugin | null {
  return (material.pluginManager?.getPlugin(OW_PLUGIN) as WorldMaterialPlugin | null) ?? null;
}
