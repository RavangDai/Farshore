// The Farshore's materials (M4.5): weathered PBR wood, rusted iron, aged brass,
// rope and canvas from the CC0 texture sets in public/assets/voyage (Poly
// Haven, see the manifest), and a small plugin that weathers them in place:
//
//   paint     cream paint over the planks, chipped where the wood shows through
//   salt      a crust of dried salt just above the waterline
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
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import type { Scene } from "@babylonjs/core/scene";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { fetchBytes, textureFromBytes } from "../world/assets/asset-manager.ts";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { EDGE_ATTRIBUTE } from "./geo.ts";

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
}

const UNIFORMS = [
  { name: "fs_paint", size: 4, type: "vec4" },
  { name: "fs_wear", size: 4, type: "vec4" },
  { name: "fs_wearDetail", size: 4, type: "vec4" },
];

const NOISE = `
float fsWHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fsWNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fsWHash(i), fsWHash(i + vec3(1, 0, 0)), f.x), mix(fsWHash(i + vec3(0, 1, 0)), fsWHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(fsWHash(i + vec3(0, 0, 1)), fsWHash(i + vec3(1, 0, 1)), f.x), mix(fsWHash(i + vec3(0, 1, 1)), fsWHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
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
`;

// fs_paint: rgb, amount (0 bare wood). fs_wear: salt and algae (hulls: 1), the deck's wetness, the grime.
const FRAGMENT_SURFACE = `
#ifdef FS_WEAR
{
  vec3 p = vFsLocal;
  float edgeWear = 0.0;
  float edgeCavity = 0.0;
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
  float lum = dot(surfaceAlbedo, vec3(0.299, 0.587, 0.114));
  if (fs_paint.w > 0.0) {
    // Chips where the grain is darkest and the noise says so (about a fifth of the band, so it still reads
    // as one cream stripe on the dark planks); the paint is grimy in the seams.
    float chips = smoothstep(0.45, 0.56, fsWFbm(p * vec3(5.0, 9.0, 1.6)) * 0.75 + (0.1 - lum) * 1.2 + edgeWear * 0.38);
    vec3 paint = fs_paint.rgb * (0.62 + lum * 1.6) * (0.88 + 0.12 * fsWNoise(p * 3.0));
    surfaceAlbedo = mix(paint, surfaceAlbedo, clamp(chips + (1.0 - fs_paint.w), 0.0, 1.0));
    fsRoughPaint = (1.0 - chips) * fs_paint.w;
  }
  if (fs_wear.x > 0.0) {
    float n = fsWFbm(p * vec3(2.3, 7.0, 0.9));
    float salt = smoothstep(-0.02, 0.22, p.y) * (1.0 - smoothstep(0.3 + n * 0.5, 0.9 + n * 0.6, p.y));
    salt *= smoothstep(0.35, 0.65, n + 0.1);
    surfaceAlbedo = mix(surfaceAlbedo, vec3(0.74, 0.73, 0.68), salt * 0.62 * fs_wear.x);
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

export class WearPlugin extends MaterialPluginBase {
  paint: [number, number, number, number] = [0, 0, 0, 0];
  /** Salt and algae (hull planking: 1), wetness, grime. */
  wear: [number, number, number, number] = [0, 0, 0, 0];
  surface: 0 | 1 | 2 = 0;
  /** Cavity at face boundaries, polished metal, and cavity under the rails. */
  detail: [number, number, number] = [0, 0, 0];

  constructor(material: PBRMaterial) {
    super(material, NAME, 240, new WearDefines(), true, true);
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
    }
  }
  getUniforms() {
    const decl = UNIFORMS.map(u => `uniform ${u.type} ${u.name};`).join("\n");
    return { ubo: UNIFORMS, vertex: decl, fragment: decl };
  }
  bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat4("fs_paint", ...this.paint);
    ubo.updateFloat4("fs_wear", ...this.wear);
    ubo.updateFloat4("fs_wearDetail", ...this.detail, 0);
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

/** A textured PBR material from a set (OpenGL normal maps, ARM = occlusion/roughness/metal), with the wear plugin. */
export function texturedMaterial(name: string, scene: Scene, set: TextureSet, options: { tint?: string; bump?: number; roughness?: number; metallic?: number; scale?: number } = {}) {
  const m = new PBRMaterial(name, scene);
  m.albedoTexture = set.albedo;
  m.bumpTexture = set.normal;
  m.metallicTexture = set.arm;
  m.useAmbientOcclusionFromMetallicTextureRed = true;
  m.useRoughnessFromMetallicTextureGreen = true;
  m.useMetallnessFromMetallicTextureBlue = true;
  m.metallic = options.metallic ?? 1;
  m.roughness = options.roughness ?? 1;
  m.invertNormalMapX = true;
  m.invertNormalMapY = false;
  m.environmentIntensity = 0.9;
  if (options.tint) m.albedoColor = lin(options.tint);
  const wear = new WearPlugin(m);
  return { material: m, wear };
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
  const hull = texturedMaterial("farshore-hull", scene, tex.hull, { tint: "#c8b8a6" });
  hull.wear.wear = [1, 0, 0, 0.6];
  const paint = texturedMaterial("farshore-paint", scene, tex.hull);
  paint.wear.paint = [...lin("#d3c29c").asArray(), 0.86] as [number, number, number, number];
  paint.wear.wear = [0.6, 0, 0, 0.55];
  const deck = texturedMaterial("farshore-deck", scene, tex.deck, { tint: "#d8c9b4" });
  deck.wear.wear = [0, 0, wet * 0.9, 0.4];
  const timber = texturedMaterial("farshore-timber", scene, tex.timber, { tint: "#bba48a" });
  timber.wear.wear = [0, 0, wet * 0.5, 0.25];
  const dark = texturedMaterial("farshore-dark-wood", scene, tex.timber, { tint: "#4a3a2e" });
  const ironSet = texturedMaterial("farshore-iron", scene, tex.iron, { tint: "#7a6a60" });
  const iron = ironSet.material;
  // Aged brass: a warm metal, polished where hands touch it, the iron set's normal for pitting.
  const brass = new PBRMaterial("farshore-brass", scene);
  brass.albedoColor = lin("#b48a4e");
  brass.metallic = 1;
  brass.roughness = 0.36;
  brass.bumpTexture = tex.iron.normal;
  brass.invertNormalMapX = true;
  brass.environmentIntensity = 1;
  const rope = texturedMaterial("farshore-rope", scene, tex.canvas, { tint: "#9c8458", metallic: 0, roughness: 1 }).material;
  const canvasSet = texturedMaterial("farshore-canvas", scene, tex.canvas, { tint: "#a89a80", metallic: 0 });
  const canvas = canvasSet.material;
  const tarpSet = texturedMaterial("farshore-tarp", scene, tex.canvas, { tint: "#6d5740", metallic: 0, roughness: 0.8 });
  const tarp = tarpSet.material;
  tarpSet.wear.wear = [0, 0, wet * 0.6, 0.5];
  tarp.backFaceCulling = false;
  tarp.twoSidedLighting = true;
  if (surface > 0) {
    for (const { wear } of [hull, paint, deck, timber, dark, ironSet, canvasSet]) wear.surface = surface;
    deck.wear.detail = [0.24, 0, 0];
    timber.wear.detail = [0.14, 0, 0.18];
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
