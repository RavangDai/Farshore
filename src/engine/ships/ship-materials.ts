// The Farshore's materials (M4.5): weathered PBR wood, rusted iron, aged brass,
// rope and canvas from the CC0 texture sets in public/assets/voyage (Poly
// Haven, see the manifest), and a small plugin that weathers them in place:
//
//   grain     the fine grain of a single timber, cut into every plank up close
//   strakes   the shadow under each lap, a row of rivets and the rust run from them
//   paint     cream paint worn off along the grain where the wood stands proud
//   salt      a faint tidemark of dried salt just above the waterline
//   algae     green-brown growth and wet darkening below it
//   wet       a wet deck in the rain: darker, glossier, in patches
//
// Nothing here is a flat colour: every surface has an albedo, a normal and an
// occlusion/roughness/metal map, and the plugin works in the ship's own frame
// (the mesh's local position), so the waterline stays on the hull as she rolls.

import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { RegisterClass } from "@babylonjs/core/Misc/typeStore";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import type { Scene } from "@babylonjs/core/scene";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { fetchBytes, textureFromBytes } from "../world/assets/asset-manager.ts";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { EDGE_ATTRIBUTE } from "./geo.ts";
import { ropePixels } from "./cordage.ts";

export type TextureSet = { albedo: Texture; normal: Texture; arm: Texture };
export const SHIP_SETS = ["hull", "deck", "timber", "canvas", "iron"] as const;
export type ShipSet = (typeof SHIP_SETS)[number];
export type ShipTextures = Record<ShipSet, TextureSet>;

export const VOYAGE_TEXTURES = "/assets/voyage/textures";

/** Every texture file the ship needs (for preloading). */
export const shipTextureUrls = () => SHIP_SETS.flatMap(s => ["albedo", "normal", "arm"].map(k => `${VOYAGE_TEXTURES}/${s}_${k}.webp`));

/** Load the ship's five texture sets (albedo in sRGB, normal and ARM linear). */
export async function loadShipTextures(scene: Scene, signal?: AbortSignal): Promise<ShipTextures> {
  const out = {} as ShipTextures;
  await Promise.all(SHIP_SETS.map(async set => {
    const [a, n, m] = await Promise.all(["albedo", "normal", "arm"].map(k => fetchBytes(`${VOYAGE_TEXTURES}/${set}_${k}.webp`, undefined, signal)));
    const [albedo, normal, arm] = await Promise.all([
      textureFromBytes(a, `${set}_albedo.webp`, scene),
      textureFromBytes(n, `${set}_normal.webp`, scene, { srgb: false }),
      textureFromBytes(m, `${set}_arm.webp`, scene, { srgb: false }),
    ]);
    out[set] = { albedo, normal, arm };
  }));
  return out;
}

// --------------------------------------------------------------- the plugin --

const NAME = "FarshoreShipWear";

class WearDefines extends MaterialDefines {
  FS_WEAR = false;
  FS_EDGE = false;
  FS_GRAIN = false;
}

const UNIFORMS = [
  { name: "fs_paint", size: 4, type: "vec4" },
  { name: "fs_wear", size: 4, type: "vec4" },
  { name: "fs_wearDetail", size: 4, type: "vec4" },
  { name: "fs_grain", size: 4, type: "vec4" },
];

// The noise is read, not worked out: a lattice of random values in red, and the layer above it (the same lattice moved
// by NOISE_STEP) in green, so one filtered read is all eight corners of a cell. Written out as arithmetic, the two
// dozen the weathering asks for took the driver over two seconds to compile, in every one of the ship's woods.
const NOISE_SIZE = 256, NOISE_STEP = [37, 17] as const;
const NOISE = `
uniform sampler2D fs_wearNoise;
float fsWHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fsWNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  vec2 layers = texture2DLodEXT(fs_wearNoise, (i.xy + vec2(${NOISE_STEP.map(n => n.toFixed(1)).join(", ")}) * i.z + f.xy + 0.5) / ${NOISE_SIZE.toFixed(1)}, 0.0).rg;
  return mix(layers.x, layers.y, f.z);
}
float fsWFbm(vec3 p) { return fsWNoise(p) * 0.55 + fsWNoise(p * 2.13) * 0.3 + fsWNoise(p * 4.37) * 0.15; }
`;

const VERTEX_DEFS = `
#ifdef FS_WEAR
varying vec3 vFsLocal;
#endif
#ifdef FS_EDGE
attribute vec4 fsEdge;
varying vec4 vFsEdge;
#endif
`;
const VERTEX_WORLD = `
#ifdef FS_WEAR
vFsLocal = positionUpdated;
#endif
#ifdef FS_EDGE
vFsEdge = fsEdge;
#endif
`;
const FRAGMENT_DEFS = `
#ifdef FS_WEAR
varying vec3 vFsLocal;
${NOISE}
float fsWet = 0.0;
float fsRoughPaint = 0.0;
float fsCavity = 1.0;
float fsPolish = 0.0;
#endif
#ifdef FS_EDGE
varying vec4 vFsEdge;
#endif
#ifdef FS_GRAIN
uniform sampler2D fs_grainMap;
#endif
`;

// fs_paint: rgb, amount (0 bare wood). fs_wear: salt and algae (hulls: 1), the strakes' laps and rivets, the
// deck's wetness, the grime. fs_grain: the grain map's scale across and along the planks, its depth, and 1 where
// the planks run with u.
const FRAGMENT_SURFACE = `
#ifdef FS_WEAR
{
  vec3 p = vFsLocal;
  float edgeWear = 0.0;
  float edgeCavity = 0.0;
  // How proud the wood stands here: the fine grain's height.
  float proud = 0.55;
#ifdef FS_GRAIN
  vec2 grainAt = vBumpUV + uvOffset;
  bool alongU = fs_grain.w > 0.5;
  vec4 grain = texture2D(fs_grainMap, (alongU ? grainAt.yx : grainAt) * fs_grain.xy);
  proud = grain.a;
  vec2 lean = (grain.xy * 2.0 - 1.0) * fs_grain.z;
  if (alongU) lean = lean.yx;
  normalW = normalize(normalW + TBN[0] * lean.x + TBN[1] * lean.y);
  surfaceAlbedo *= mix(1.0, clamp(0.35 + proud * 1.15, 0.3, 1.35), min(1.0, fs_grain.z));
#endif
#ifdef FS_EDGE
  vec2 edge = min(vFsEdge.xy, vFsEdge.zw - vFsEdge.xy);
  float dist = min(edge.x, edge.y);
  float hasEdge = step(0.001, min(vFsEdge.z, vFsEdge.w));
  float width = mix(0.006, 0.032, fsWNoise(p * 28.0));
  edgeWear = hasEdge * (1.0 - smoothstep(width * 0.4, width, dist));
  edgeCavity = hasEdge * (1.0 - smoothstep(0.015, 0.16, dist));
#endif
  float underRail = exp(-abs(p.y - ${FARSHORE.deck.toFixed(3)}) * 8.0) * fs_wearDetail.z;
  fsCavity = 1.0 - max(edgeCavity * fs_wearDetail.x, underRail);
  fsPolish = edgeWear * fs_wearDetail.y;
  surfaceAlbedo = mix(surfaceAlbedo, surfaceAlbedo * 1.4, fsPolish);
  // Boards weather apart: broad tones that run with the planks.
  surfaceAlbedo *= 0.8 + 0.4 * fsWFbm(p * vec3(1.9, 4.6, 0.55));
  if (fs_paint.w > 0.0) {
    // The paint has gone where the wood stands proud and along the boards' edges, in long flakes that follow the
    // grain; what is left is grimy, cracked along the grain and thin over the high fibres.
    float flake = fsWFbm(p * vec3(6.0, 21.0, 1.3)) * 0.62 + fsWNoise(p * vec3(2.0, 3.0, 0.5)) * 0.38;
    float chips = smoothstep(0.59, 0.655, flake + (proud - 0.55) * 0.42 + edgeWear * 0.3);
    float cracks = 1.0 - 0.45 * (1.0 - smoothstep(0.12, 0.4, proud));
    vec3 paint = fs_paint.rgb * (0.66 + 0.34 * fsWFbm(p * vec3(3.0, 8.0, 1.0))) * cracks;
    paint = mix(paint, paint * vec3(0.78, 0.66, 0.5), smoothstep(0.45, 0.75, fsWNoise(p * vec3(4.0, 1.4, 2.6) + 7.0)) * 0.7);
    surfaceAlbedo = mix(paint, surfaceAlbedo, clamp(chips + (1.0 - fs_paint.w), 0.0, 1.0));
    fsRoughPaint = (1.0 - chips) * fs_paint.w;
  }
#ifdef FS_EDGE
  if (fs_wear.y > 0.0 && hasEdge > 0.0) {
    float s = vFsEdge.x, up = vFsEdge.y, below = vFsEdge.w - vFsEdge.y;
    // The strake above laps over this one's top edge and shades it.
    float lap = smoothstep(0.034, 0.008, below) * 0.8 + 0.3 * exp(-below / 0.07);
    surfaceAlbedo *= 1.0 - min(0.86, lap) * fs_wear.y;
    fsCavity *= 1.0 - 0.6 * exp(-below / 0.06) * fs_wear.y;
    // Its own lower edge stands proud and is rubbed pale.
    surfaceAlbedo *= 1.0 + 0.45 * smoothstep(0.02, 0.004, up) * fs_wear.y;
    // Rivets through every lap, a hand and a half apart, and the rust that has run from some of them onto the
    // strake below. Gone before they are smaller than a pixel.
    float near = (1.0 - smoothstep(0.006, 0.022, fwidth(s))) * fs_wear.y;
    if (near > 0.0) {
      float cell = floor(s / 0.24), key = fsWHash(vec3(cell, sign(p.x), 5.0));
      float at = (fract(s / 0.24) - 0.5) * 0.24 + (key - 0.5) * 0.05;
      float d = length(vec2(at, up - 0.04));
      float head = 1.0 - smoothstep(0.0085, 0.0115, d);
      float stain = exp(-d * d / 0.0009) * 0.5;
      float run = exp(-at * at / 0.00016) * exp(-below / (0.05 + 0.16 * key)) * step(0.45, fsWHash(vec3(cell, floor(p.y * 3.0), 9.0)));
      surfaceAlbedo = mix(surfaceAlbedo, surfaceAlbedo * vec3(0.62, 0.36, 0.2), clamp(stain + run * 0.8, 0.0, 1.0) * near);
      surfaceAlbedo = mix(surfaceAlbedo, vec3(0.07, 0.052, 0.042), head * near);
      normalW = normalize(normalW + (TBN[0] * at + TBN[1] * (up - 0.04)) * 60.0 * head * near);
    }
  }
#endif
  if (fs_wear.x > 0.0) {
    float n = fsWFbm(p * vec3(2.3, 7.0, 0.9));
    // Water that has run down her side from the scuppers and the rail.
    float runs = smoothstep(0.52, 0.8, fsWNoise(vec3(p.z * 5.5, p.y * 0.55, sign(p.x) * 3.0)));
    surfaceAlbedo *= 1.0 - 0.34 * runs * smoothstep(0.1, 0.7, p.y) * fs_wear.x;
    float salt = smoothstep(0.1, 0.3, p.y) * (1.0 - smoothstep(0.35 + n * 0.5, 0.6 + n * 0.6, p.y));
    salt *= smoothstep(0.42, 0.62, fsWFbm(p * vec3(5.0, 13.0, 2.1)) + (0.55 - proud) * 0.3);
    surfaceAlbedo = mix(surfaceAlbedo, vec3(0.5, 0.49, 0.45), salt * 0.3 * fs_wear.x);
    float below = 1.0 - smoothstep(-0.35, 0.12, p.y + (n - 0.5) * 0.25);
    surfaceAlbedo = mix(surfaceAlbedo, surfaceAlbedo * vec3(0.42, 0.52, 0.38), below * 0.8 * fs_wear.x);
    fsWet = max(fsWet, below * 0.85 + (1.0 - smoothstep(0.1, 0.75, p.y)) * 0.35);
  }
  if (fs_wear.z > 0.0) {
    float puddle = smoothstep(0.45, 0.7, fsWFbm(p * 0.9 + vec3(3.1, 0.0, 1.7)));
    fsWet = max(fsWet, fs_wear.z * (0.45 + 0.55 * puddle));
  }
  if (fs_wear.w > 0.0) surfaceAlbedo *= 1.0 - fs_wear.w * 0.35 * smoothstep(0.4, 0.8, fsWFbm(p * 1.7));
  surfaceAlbedo *= 1.0 - fsWet * 0.38;
}
#endif
`;

const ROUGHNESS = `
#ifdef FS_WEAR
float roughness=clamp(mix(reflectivityOut.roughness, 0.18, fsWet * 0.8) + fsRoughPaint * 0.08 - fsPolish * 0.28, 0.04, 1.0);float microSurface=1.0-roughness;
#else
float microSurface=reflectivityOut.microSurface;float roughness=reflectivityOut.roughness;
#endif
`;

const noises = new WeakMap<Scene, RawTexture>();

/** The weathering's noise (see NOISE): one to a scene, which disposes it. */
function wearNoise(scene: Scene) {
  let texture = noises.get(scene);
  if (texture) return texture;
  const n = NOISE_SIZE, pixels = new Uint8Array(n * n * 4);
  let seed = 20011;
  for (let i = 0; i < n * n; i++) pixels[i * 4] = (seed = (seed * 16807) % 2147483647) >> 12;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) pixels[(y * n + x) * 4 + 1] = pixels[(((y + NOISE_STEP[1]) % n) * n + ((x + NOISE_STEP[0]) % n)) * 4];
  texture = RawTexture.CreateRGBATexture(pixels, n, n, scene, false, false, Texture.BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  texture.name = "farshore-wear-noise";
  texture.gammaSpace = false;
  texture.wrapU = texture.wrapV = Texture.WRAP_ADDRESSMODE;
  noises.set(scene, texture);
  return texture;
}

export class WearPlugin extends MaterialPluginBase {
  paint: [number, number, number, number] = [0, 0, 0, 0];
  /** Salt and algae (hull planking: 1), laps and rivets (strakes: 1), wetness, grime. */
  wear: [number, number, number, number] = [0, 0, 0, 0];
  /** The grain over a planked surface: its map (height in alpha), scale across and along, depth, 1 with planks along u. */
  grainMap: Texture | null = null;
  grain: [number, number, number, number] = [1, 1, 0, 0];
  surface: 0 | 1 | 2 = 0;
  /** Cavity at face boundaries, polished metal, and cavity under the rails. */
  detail: [number, number, number] = [0, 0, 0];

  private readonly noise: RawTexture;

  constructor(material: PBRMaterial) {
    super(material, NAME, 240, new WearDefines(), true, true);
    this.noise = wearNoise(material.getScene());
  }
  getClassName() {
    return "ShipWearPlugin";
  }
  isCompatible(shaderLanguage: ShaderLanguage) {
    return shaderLanguage === ShaderLanguage.GLSL;
  }
  prepareDefines(defines: WearDefines, _scene: Scene, mesh: AbstractMesh) {
    defines.FS_WEAR = true;
    defines.FS_EDGE = this.surface > 0 && mesh.isVerticesDataPresent(EDGE_ATTRIBUTE);
    defines.FS_GRAIN = this.grainMap !== null;
  }
  getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh) {
    if (this.surface > 0 && mesh.isVerticesDataPresent(EDGE_ATTRIBUTE)) attributes.push(EDGE_ATTRIBUTE);
  }
  copyTo(plugin: MaterialPluginBase) {
    super.copyTo(plugin);
    if (plugin instanceof WearPlugin) {
      plugin.paint = [...this.paint];
      plugin.wear = [...this.wear];
      plugin.surface = this.surface;
      plugin.detail = [...this.detail];
      plugin.grainMap = this.grainMap;
      plugin.grain = [...this.grain];
    }
  }
  isReadyForSubMesh() {
    return this.noise.isReady() && (this.grainMap?.isReady() ?? true);
  }
  getSamplers(samplers: string[]) {
    samplers.push("fs_wearNoise", "fs_grainMap");
  }
  getUniforms() {
    const decl = UNIFORMS.map(u => `uniform ${u.type} ${u.name};`).join("\n");
    return { ubo: UNIFORMS, vertex: decl, fragment: decl };
  }
  bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat4("fs_paint", ...this.paint);
    ubo.updateFloat4("fs_wear", ...this.wear);
    ubo.updateFloat4("fs_wearDetail", ...this.detail, 0);
    ubo.updateFloat4("fs_grain", ...this.grain);
    ubo.setTexture("fs_wearNoise", this.noise);
    if (this.grainMap) ubo.setTexture("fs_grainMap", this.grainMap);
  }
  getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === "vertex") return { CUSTOM_VERTEX_DEFINITIONS: VERTEX_DEFS, CUSTOM_VERTEX_UPDATE_WORLDPOS: VERTEX_WORLD };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: FRAGMENT_DEFS,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: FRAGMENT_SURFACE,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef FS_WEAR
finalAmbient *= fsCavity;
#if defined(REFLECTION) && !defined(UNLIT)
finalIrradiance *= fsCavity;
#endif
#endif
`,
      "!float microSurface=reflectivityOut\\.microSurface;float roughness=reflectivityOut\\.roughness;": ROUGHNESS,
    };
  }
}

// A material is cloned with its plugins by class name (the voyage's bounce light clones the ship's materials
// to draw her from the sun): the plugin has to be findable under it.
RegisterClass("BABYLON.ShipWearPlugin", WearPlugin);

// ------------------------------------------------------------ the materials --

const lin = (hex: string) => Color3.FromHexString(hex).toLinearSpace();

type Linear = readonly [number, number, number];

/** A textured PBR material from a set (OpenGL normal maps, ARM = occlusion/roughness/metal), with the wear plugin. */
export function texturedMaterial(name: string, scene: Scene, set: TextureSet, options: { tint?: Linear; roughness?: number; metallic?: number } = {}) {
  const m = new PBRMaterial(name, scene);
  m.albedoTexture = set.albedo;
  m.bumpTexture = set.normal;
  m.metallicTexture = set.arm;
  m.useAmbientOcclusionFromMetallicTextureRed = true;
  m.useRoughnessFromMetallicTextureGreen = true;
  m.useMetallnessFromMetallicTextureBlue = true;
  m.metallic = options.metallic ?? 1;
  m.roughness = options.roughness ?? 1;
  // Both: the loader flips the images (v runs up them), where glTF's textures, which are not flipped, invert x only.
  // With y left alone every seam, crack and groove was lit from below.
  m.invertNormalMapX = true;
  m.invertNormalMapY = true;
  m.environmentIntensity = 0.9;
  if (options.tint) m.albedoColor = new Color3(...options.tint);
  const wear = new WearPlugin(m);
  return { material: m, wear };
}

let ropeMap: ReturnType<typeof ropePixels> | undefined;

/** Hemp: three laid strands (cordage.ts), round every rope whose Geo carries the lay. */
function ropeMaterial(scene: Scene) {
  const { size, albedo, normal } = (ropeMap ??= ropePixels());
  const raw = (pixels: Uint8Array, name: string, srgb: boolean) => {
    const t = RawTexture.CreateRGBATexture(pixels, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
    t.name = name;
    t.gammaSpace = srgb;
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 8;
    return t;
  };
  const m = new PBRMaterial("farshore-rope", scene);
  m.albedoTexture = raw(albedo, "farshore-rope-lay", true);
  m.bumpTexture = raw(normal, "farshore-rope-relief", false);
  m.invertNormalMapX = true;
  m.invertNormalMapY = true;
  m.metallic = 0;
  m.roughness = 0.94;
  m.environmentIntensity = 0.9;
  return m;
}

export type ShipMaterials = {
  hull: PBRMaterial;
  paint: PBRMaterial;
  deck: PBRMaterial;
  timber: PBRMaterial;
  dark: PBRMaterial;
  iron: PBRMaterial;
  brass: PBRMaterial;
  rope: PBRMaterial;
  canvas: PBRMaterial;
  /** Oiled canvas for covering cargo. */
  tarp: PBRMaterial;
  wear: { hull: WearPlugin; paint: WearPlugin; deck: WearPlugin; timber: WearPlugin };
  all: PBRMaterial[];
};

/** The ship's material palette. `wet` (0 - 1): the weather's rain on the deck. */
export function shipMaterials(scene: Scene, tex: ShipTextures, wet: number, surface: 0 | 1 | 2 = 0): ShipMaterials {
  // Dark weathered oak: the textures carry the colour, the tints pull the three woods together.
  const hull = texturedMaterial("farshore-hull", scene, tex.hull, { tint: [1.12, 1.02, 0.96] });
  hull.wear.wear = [1, 1, 0, 0.6];
  const paint = texturedMaterial("farshore-paint", scene, tex.hull);
  paint.wear.paint = [...lin("#d0b795").asArray(), 0.97] as [number, number, number, number];
  paint.wear.wear = [0.6, 1, 0, 0.5];
  const deck = texturedMaterial("farshore-deck", scene, tex.deck, { tint: [0.84, 1.0, 1.3] });
  deck.wear.wear = [0, 0, wet * 0.9, 0.5];
  const timber = texturedMaterial("farshore-timber", scene, tex.timber, { tint: [1.05, 0.8, 0.62] });
  timber.wear.wear = [0, 0, wet * 0.5, 0.25];
  const dark = texturedMaterial("farshore-dark-wood", scene, tex.timber, { tint: [0.6, 0.44, 0.34] });
  // The planked sets are photographed boards; up close the grain of a single timber is laid over them.
  if (surface > 0) for (const { wear } of [hull, paint, deck]) wear.grainMap = tex.timber.normal;
  hull.wear.grain = [6.5, 2.3, 0.75, 1];
  paint.wear.grain = [6.5, 2.3, 0.6, 1];
  deck.wear.grain = [2.4, 1.3, 0.5, 1];
  const ironSet = texturedMaterial("farshore-iron", scene, tex.iron, { tint: [0.195, 0.144, 0.117] });
  const iron = ironSet.material;
  // Aged brass: a warm metal, polished where hands touch it, the iron set's normal for pitting.
  const brass = new PBRMaterial("farshore-brass", scene);
  brass.albedoColor = lin("#a37d4b");
  brass.metallic = 1;
  brass.roughness = 0.42;
  brass.bumpTexture = tex.iron.normal;
  brass.invertNormalMapX = true;
  brass.invertNormalMapY = true;
  brass.environmentIntensity = 1;
  const rope = ropeMaterial(scene);
  const canvasSet = texturedMaterial("farshore-canvas", scene, tex.canvas, { tint: [0.7, 0.74, 0.8], metallic: 0 });
  const canvas = canvasSet.material;
  const tarpSet = texturedMaterial("farshore-tarp", scene, tex.canvas, { tint: [0.38, 0.36, 0.38], metallic: 0, roughness: 0.9 });
  const tarp = tarpSet.material;
  tarpSet.wear.wear = [0, 0, wet * 0.6, 0.5];
  tarp.backFaceCulling = false;
  tarp.twoSidedLighting = true;
  if (surface > 0) {
    for (const { wear } of [hull, paint, deck, timber, dark, ironSet, canvasSet]) wear.surface = surface;
    deck.wear.detail = [0.24, 0, 0];
    // Rails, benches and posts are worn pale along their arrises, where hands and ropes have rubbed them.
    timber.wear.detail = [0.14, 0.5, 0.18];
    dark.wear.detail = [0.1, 0.4, 0];
    ironSet.wear.detail = [0.08, 1, 0];
  }
  if (surface === 2) {
    for (const [material, depth] of [[hull.material, 0.021], [paint.material, 0.021], [deck.material, 0.018], [timber.material, 0.013], [dark.material, 0.013], [iron, 0.009], [canvas, 0.006]] as const) {
      material.useParallax = true;
      material.useParallaxOcclusion = true;
      material.parallaxScaleBias = depth;
    }
  }
  const all = [hull.material, paint.material, deck.material, timber.material, dark.material, iron, brass, rope, canvas, tarp];
  return {
    hull: hull.material, paint: paint.material, deck: deck.material, timber: timber.material, dark: dark.material, iron, brass, rope, canvas, tarp,
    wear: { hull: hull.wear, paint: paint.wear, deck: deck.wear, timber: timber.wear },
    all,
  };
}
