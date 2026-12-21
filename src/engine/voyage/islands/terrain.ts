// The islands' ground (M4.5): a PBR material whose plugin projects two CC0
// texture sets in world space from three sides (triplanar), so cliffs, stacks
// and boulders of any shape and scale need no UVs: the rock set everywhere, a
// second set (grass, sand, moss) on ground that faces up, broken by noise.
// Albedo comes in sRGB with roughness in its alpha (build-voyage-assets.mjs).

import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import type { Scene } from "@babylonjs/core/scene";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { fetchBytes, textureFromBytes } from "../../world/assets/asset-manager.ts";
import { HORIZON_ATTRIBUTE } from "./shapes.ts";

import { GROUND_MEAN, GROUND_SETS, groundTint, type GroundSet } from "./ground-tint.ts";

export { GROUND_MEAN, GROUND_SETS, groundTint, type GroundSet };
export type GroundTextures = { set: GroundSet; albedo: Texture; normal: Texture; height?: Uint8Array };

export const groundUrls = (set: GroundSet) => [`/assets/voyage/textures/${set}_albedo.webp`, `/assets/voyage/textures/${set}_normal.webp`];

/** Load ground sets once per scene (islands share them). */
export class GroundLibrary {
  private sets = new Map<GroundSet, Promise<GroundTextures>>();
  private loaded: GroundTextures[] = [];
  private readonly scene: Scene;
  private readonly signal?: AbortSignal;
  private readonly relief: boolean;
  constructor(scene: Scene, signal?: AbortSignal, relief = false) {
    this.scene = scene;
    this.signal = signal;
    this.relief = relief;
  }

  get(set: GroundSet): Promise<GroundTextures> {
    let p = this.sets.get(set);
    if (!p) {
      p = (async () => {
        const [albedoUrl, normalUrl] = groundUrls(set);
        const [a, n, height] = await Promise.all([
          fetchBytes(albedoUrl, undefined, this.signal),
          fetchBytes(normalUrl, undefined, this.signal),
          this.relief ? fetchBytes(`/assets/voyage/textures/${set}_height.bin`, undefined, this.signal) : Promise.resolve(undefined),
        ]);
        if (height && height.length !== 64 * 64) throw new Error(`Invalid voyage terrain height tile: ${set}`);
        const [albedo, normal] = await Promise.all([textureFromBytes(a, `${set}_albedo.webp`, this.scene), textureFromBytes(n, `${set}_normal.webp`, this.scene, { srgb: false })]);
        const t: GroundTextures = { set, albedo, normal, height };
        this.loaded.push(t);
        return t;
      })();
      this.sets.set(set, p);
    }
    return p;
  }

  dispose() {
    for (const t of this.loaded) {
      t.albedo.dispose();
      t.normal.dispose();
    }
    this.loaded = [];
    this.sets.clear();
  }
}

const NAME = "FarshoreIslandGround";
class GroundDefines extends MaterialDefines {
  FS_GROUND = false;
  FS_HORIZON = false;
}

const UNIFORMS = [
  { name: "fs_tiles", size: 4, type: "vec4" },
  { name: "fs_tintA", size: 4, type: "vec4" },
  { name: "fs_tintB", size: 4, type: "vec4" },
  { name: "fs_cover", size: 4, type: "vec4" },
];

const FRAGMENT_DEFS = `
#ifdef FS_GROUND
uniform sampler2D fs_albA;
uniform sampler2D fs_norA;
uniform sampler2D fs_albB;
uniform sampler2D fs_norB;
float fsGHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float fsGNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fsGHash(i), fsGHash(i + vec2(1, 0)), f.x), mix(fsGHash(i + vec2(0, 1)), fsGHash(i + vec2(1, 1)), f.x), f.y);
}
// Anti-tiling: a second sample, turned and scaled, blended in by a slow noise, so a cliff many tiles
// across never shows the tile's grid.
vec4 fsGAnti(vec2 uv) {
  float m = smoothstep(0.32, 0.68, fsGNoise(uv * 0.29 + 17.0));
  vec4 a = texture2D(fs_albA, uv);
  vec4 b = texture2D(fs_albA, mat2(0.8, -0.6, 0.6, 0.8) * uv * 1.31 + vec2(0.37, 0.71));
  return mix(a, b, m);
}
float fsGRough = 0.85;
#endif
`;

// Triplanar albedo and normals (whiteout blend) for set A; set B on up-facing ground.
const FRAGMENT_SURFACE = `
#ifdef FS_GROUND
{
  vec3 n = normalize(vNormalW);
  vec3 w = pow(abs(n), vec3(4.0));
  w /= (w.x + w.y + w.z);
  vec3 p = vPositionW / fs_tiles.x;
  vec4 ax = fsGAnti(p.zy), ay = fsGAnti(p.xz), az = fsGAnti(p.xy);
  // A second, larger scale breaks the tiling on big faces.
  vec3 q = vPositionW / (fs_tiles.x * 4.3);
  vec4 big = texture2D(fs_albA, q.xz + q.y * 0.37) * 0.5 + texture2D(fs_albA, q.zy) * 0.5;
  vec4 a = ax * w.x + ay * w.y + az * w.z;
  // Far off, the fine tile is sub-pixel noise that aliases into a regular hatch: let the large scale carry it.
  float fsFar = smoothstep(80.0, 420.0, length(vEyePosition.xyz - vPositionW));
  a = mix(a, big, fsFar * 0.7);
  a.rgb = mix(a.rgb, a.rgb * (0.65 + 0.7 * big.rgb), 0.5);
  // Weathering on steep faces: long vertical streaks (rain and runoff) and broad bands (the strata).
  float steep = 1.0 - smoothstep(0.35, 0.75, n.y);
  float streak = fsGNoise(vec2((vPositionW.x + vPositionW.z) / 2.6, vPositionW.y / 19.0));
  float band = fsGNoise(vec2(vPositionW.y / 3.4, (vPositionW.x - vPositionW.z) / 60.0));
  a.rgb *= mix(1.0, (0.78 + 0.36 * streak) * (0.88 + 0.22 * band), steep);
  vec3 tx = texture2D(fs_norA, p.zy).xyz * 2.0 - 1.0;
  vec3 ty = texture2D(fs_norA, p.xz).xyz * 2.0 - 1.0;
  vec3 tz = texture2D(fs_norA, p.xy).xyz * 2.0 - 1.0;
  vec3 nrm = normalize(vec3(tx.xy + n.zy, abs(tx.z) * n.x).zyx * w.x + vec3(ty.xy + n.xz, abs(ty.z) * n.y).xzy * w.y + vec3(tz.xy + n.xy, abs(tz.z) * n.z) * w.z);
  float cover = 0.0;
  vec3 albedo = toLinearSpace(a.rgb) * fs_tintA.rgb;
  float rough = a.a;
  if (fs_cover.w > 0.0) {
    vec2 pb = vPositionW.xz / fs_tiles.y;
    vec4 b = texture2D(fs_albB, pb);
    float patchy = fsGNoise(vPositionW.xz / 9.0) * 0.6 + fsGNoise(vPositionW.xz / 2.7) * 0.4;
    cover = smoothstep(fs_cover.x, fs_cover.y, n.y + (patchy - 0.5) * 0.35) * smoothstep(fs_cover.z - 2.0, fs_cover.z + 2.0, vPositionW.y) * fs_cover.w;
    albedo = mix(albedo, toLinearSpace(b.rgb) * fs_tintB.rgb, cover);
    rough = mix(rough, b.a, cover);
    vec3 nb = texture2D(fs_norB, pb).xyz * 2.0 - 1.0;
    nrm = normalize(mix(nrm, normalize(vec3(nb.x, 1.0, nb.y) + vec3(0.0, n.y, 0.0)), cover));
  }
  normalW = normalize(mix(n, nrm, fs_tiles.z * (1.0 - 0.85 * fsFar)));
  surfaceAlbedo = albedo * mix(vec3(1.0), surfaceAlbedo * 1.64, fs_tiles.w);
  fsGRough = rough;
}
#endif
`;

const ROUGHNESS = `
#ifdef FS_GROUND
float roughness=clamp(fsGRough, 0.3, 1.0);float microSurface=1.0-roughness;
#else
float microSurface=reflectivityOut.microSurface;float roughness=reflectivityOut.roughness;
#endif
`;

export class GroundPlugin extends MaterialPluginBase {
  a: GroundTextures;
  b: GroundTextures | null;
  /** Metres per tile (rock, cover), the normal maps' strength. */
  tiles: [number, number, number] = [7, 4, 0.8];
  /** Weight of the original material's baked pigment and weathering. */
  bakedPigment = 0;
  tintA = new Color3(1, 1, 1);
  tintB = new Color3(1, 1, 1);
  /** Cover on slopes facing up from `from` to `to` (normal's y), above height `above`; amount. */
  cover: [number, number, number, number] = [0.62, 0.82, 0, 0];

  constructor(material: PBRMaterial, a: GroundTextures, b: GroundTextures | null) {
    super(material, NAME, 250, new GroundDefines(), true, true);
    this.a = a;
    this.b = b;
  }
  getClassName() {
    return "VoyageGroundPlugin";
  }
  isCompatible(lang: ShaderLanguage) {
    return lang === ShaderLanguage.GLSL;
  }
  prepareDefines(d: GroundDefines, _scene: Scene, mesh: AbstractMesh) {
    d.FS_GROUND = true;
    d.FS_HORIZON = mesh.isVerticesDataPresent(HORIZON_ATTRIBUTE);
  }
  getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh) {
    if (mesh.isVerticesDataPresent(HORIZON_ATTRIBUTE)) attributes.push(HORIZON_ATTRIBUTE);
  }
  isReadyForSubMesh() {
    return this.a.albedo.isReady() && this.a.normal.isReady() && (!this.b || (this.b.albedo.isReady() && this.b.normal.isReady()));
  }
  getSamplers(samplers: string[]) {
    samplers.push("fs_albA", "fs_norA", "fs_albB", "fs_norB");
  }
  getUniforms() {
    const decl = UNIFORMS.map(u => `uniform ${u.type} ${u.name};`).join("\n");
    return { ubo: UNIFORMS, fragment: decl };
  }
  bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat4("fs_tiles", this.tiles[0], this.tiles[1], this.tiles[2], this.bakedPigment);
    ubo.updateFloat4("fs_tintA", this.tintA.r, this.tintA.g, this.tintA.b, 1);
    ubo.updateFloat4("fs_tintB", this.tintB.r, this.tintB.g, this.tintB.b, 1);
    ubo.updateFloat4("fs_cover", this.cover[0], this.cover[1], this.cover[2], this.b ? this.cover[3] : 0);
    ubo.setTexture("fs_albA", this.a.albedo);
    ubo.setTexture("fs_norA", this.a.normal);
    ubo.setTexture("fs_albB", (this.b ?? this.a).albedo);
    ubo.setTexture("fs_norB", (this.b ?? this.a).normal);
  }
  getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === "vertex") return {
      CUSTOM_VERTEX_DEFINITIONS: `
#ifdef FS_HORIZON
attribute float fsHorizon;
varying float vFsHorizon;
#endif
`,
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
#ifdef FS_HORIZON
vFsHorizon = fsHorizon;
#endif
`,
    };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: FRAGMENT_DEFS + `
#ifdef FS_HORIZON
varying float vFsHorizon;
#endif
`,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: FRAGMENT_SURFACE,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef FS_HORIZON
finalAmbient *= vFsHorizon;
#if defined(REFLECTION) && !defined(UNLIT)
finalIrradiance *= vFsHorizon;
#endif
#endif
`,
      "!float microSurface=reflectivityOut\\.microSurface;float roughness=reflectivityOut\\.roughness;": ROUGHNESS,
    };
  }
}

/** An island ground material: rock set A, optional cover set B. */
export function groundMaterial(name: string, scene: Scene, a: GroundTextures, b: GroundTextures | null, options: { tintA?: string; tintB?: string; tiles?: [number, number, number]; cover?: [number, number, number, number] } = {}) {
  const m = new PBRMaterial(name, scene);
  m.metallic = 0;
  m.roughness = 0.9;
  m.environmentIntensity = 0.7;
  const plugin = new GroundPlugin(m, a, b);
  // Tints are the colours the grounds average to (sRGB), as the paintings show them.
  if (options.tintA) plugin.tintA = Color3.FromArray(groundTint(a.set, options.tintA));
  if (options.tintB && b) plugin.tintB = Color3.FromArray(groundTint(b.set, options.tintB));
  if (options.tiles) plugin.tiles = options.tiles;
  if (options.cover) plugin.cover = options.cover;
  return m;
}
