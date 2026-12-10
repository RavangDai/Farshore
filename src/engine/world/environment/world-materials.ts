// Materials for the open world's architecture and props, from the CC0
// texture sets in the world manifest (albedo with roughness in alpha is not
// used here: each set has an ARM map, occlusion/roughness/metallic).

import type { Scene } from "@babylonjs/core/scene";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";

export type TextureSet = { albedo: Texture; normal: Texture; arm: Texture };

/** A stone, wood or cloth material from a texture set; `tint` multiplies the albedo. */
export function setMaterial(name: string, scene: Scene, set: TextureSet, options: { tint?: Color3; bump?: number; envIntensity?: number } = {}) {
  const m = new PBRMaterial(name, scene);
  m.albedoTexture = set.albedo;
  m.bumpTexture = set.normal;
  m.bumpTexture.level = options.bump ?? 1;
  m.metallicTexture = set.arm;
  m.useAmbientOcclusionFromMetallicTextureRed = true;
  m.useRoughnessFromMetallicTextureGreen = true;
  m.useMetallnessFromMetallicTextureBlue = true;
  m.metallic = 1;
  m.roughness = 1;
  // OpenGL-convention normal maps, loaded like glTF textures (no vertical flip).
  m.invertNormalMapX = true;
  m.invertNormalMapY = false;
  if (options.tint) m.albedoColor = options.tint;
  m.environmentIntensity = options.envIntensity ?? 0.9;
  return m;
}

export function plainMaterial(name: string, scene: Scene, colour: string, roughness: number, metallic = 0) {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = Color3.FromHexString(colour).toLinearSpace();
  m.roughness = roughness;
  m.metallic = metallic;
  return m;
}

export function glowMaterial(name: string, scene: Scene, colour: Color3, intensity: number) {
  const m = new PBRMaterial(name, scene);
  m.unlit = true;
  m.albedoColor = Color3.Black();
  m.emissiveColor = colour;
  m.emissiveIntensity = intensity;
  return m;
}

/** A texture painted on a canvas (inscriptions, the ship's eye, the cave carvings). */
export function paintedTexture(name: string, scene: Scene, width: number, height: number, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, alpha = false) {
  const tex = new DynamicTexture(name, { width, height }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  paint(ctx, width, height);
  tex.hasAlpha = alpha;
  tex.update(false);
  return tex;
}
