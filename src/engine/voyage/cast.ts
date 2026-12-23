// The crossing's cast (scripts/cast): their costumes share one set of tiling
// materials, so eight bodies cost the textures of one. The packed models name
// those materials "cast-*" and carry only each body's own skin, eyes and brows.

import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Material } from "@babylonjs/core/Materials/material";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Scene } from "@babylonjs/core/scene";
import { fetchBytes, textureFromBytes } from "../world/assets/asset-manager.ts";
import { CAST_TEXTURES } from "../../lib/story/voyage-assets.ts";

export class CastWardrobe {
  private readonly materials = new Map<string, PBRMaterial>();
  private readonly scene: Scene;
  private readonly textures: ReadonlyMap<string, Texture>;

  private constructor(scene: Scene, textures: ReadonlyMap<string, Texture>) {
    this.scene = scene;
    this.textures = textures;
  }

  static async load(scene: Scene, signal?: AbortSignal) {
    const textures = await Promise.all(CAST_TEXTURES.map(async url => {
      const name = url.slice(url.lastIndexOf("/") + 1);
      // glTF texture coordinates: not flipped. Normal maps hold data, not colour.
      const texture = await textureFromBytes(await fetchBytes(url, undefined, signal), name, scene, { invertY: false, srgb: !/_normal\.webp$/.test(name) });
      return [name.replace(/\.webp$/, ""), texture] as const;
    }));
    return new CastWardrobe(scene, new Map(textures));
  }

  private texture(name: string) {
    const texture = this.textures.get(name);
    if (!texture) throw new Error(`The cast has no ${name} texture`);
    return texture;
  }

  private material(id: string) {
    let material = this.materials.get(id);
    if (material) return material;
    material = new PBRMaterial(id, this.scene);
    material.metallic = 0;
    material.roughness = 0.8;
    // As the glTF loader sets them in this left-handed scene.
    material.invertNormalMapX = true;
    material.invertNormalMapY = false;
    const kind = id.replace(/-wayglass$/, "");
    if (kind === "cast-cloth") {
      material.albedoTexture = this.texture("cloth_albedo");
      material.bumpTexture = this.texture("cloth_normal");
      material.roughness = 0.86;
    } else if (kind === "cast-leather") {
      material.albedoTexture = this.texture("leather_albedo");
      material.bumpTexture = this.texture("leather_normal");
      material.roughness = 0.55;
    } else if (kind === "cast-metal") {
      material.metallic = 1;
      material.roughness = 0.34;
    } else if (kind === "cast-gem") {
      material.metallic = 0.25;
      material.roughness = 0.08;
      // The Veilstone holds a little of its own light.
      material.emissiveColor = new Color3(0.02, 0.16, 0.17);
    } else if (kind === "cast-trim") {
      material.albedoTexture = this.texture("trim_albedo");
      material.roughness = 0.86;
    } else if (kind === "cast-hair") {
      const strands = this.texture("hair_strands");
      strands.hasAlpha = true;
      material.albedoTexture = strands;
      material.useAlphaFromAlbedoTexture = true;
      material.transparencyMode = Material.MATERIAL_ALPHATEST;
      material.alphaCutOff = 0.3;
      material.backFaceCulling = false;
      material.twoSidedLighting = true;
      material.roughness = 0.62;
      material.metallicF0Factor = 0.35;
      // The highlight runs across the strands (the cards' v follows them), as it does on hair.
      material.anisotropy.isEnabled = true;
      material.anisotropy.intensity = 0.55;
      material.anisotropy.direction.set(1, 0);
    } else {
      throw new Error(`The cast has no material ${id}`);
    }
    this.materials.set(id, material);
    return material;
  }

  /** Gives every "cast-*" material in the model the shared one. */
  dress(container: AssetContainer) {
    const replaced = new Set<Material>();
    for (const mesh of container.meshes) {
      const own = mesh.material;
      if (!own || !own.name.startsWith("cast-")) continue;
      replaced.add(own);
      mesh.material = this.material(own.name);
      // The trim's weave is its own colour; the vertex tint would darken it twice.
      if (own.name === "cast-trim") mesh.useVertexColors = false;
    }
    for (const material of replaced) {
      const index = container.materials.indexOf(material);
      if (index >= 0) container.materials.splice(index, 1);
      material.dispose();
    }
  }

  dispose() {
    for (const material of this.materials.values()) material.dispose();
    for (const texture of this.textures.values()) texture.dispose();
    this.materials.clear();
  }
}
