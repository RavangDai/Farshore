// The crossing's cast in three.js: their packed models name the costume
// materials they share "cast-*" and carry no maps for them (scripts/cast/pack.mjs).
// This hangs the shared weave, hide and strands on a loaded body, with the same
// settings the crossing uses (engine/voyage/cast.ts).

import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { CAST_TEXTURES } from "../../../lib/story/voyage-assets.ts";

let wardrobe: Promise<Map<string, THREE.Texture>> | null = null;

/** The costumes' shared textures, fetched once a page. */
export function loadWardrobe() {
  wardrobe ??= Promise.all(CAST_TEXTURES.map(async url => {
    const name = url.slice(url.lastIndexOf("/") + 1).replace(/\.webp$/, ""), t = await new THREE.TextureLoader().loadAsync(url);
    t.flipY = false;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (!/_normal$/.test(name)) t.colorSpace = THREE.SRGBColorSpace;
    return [name, t] as const;
  })).then(list => new Map(list));
  wardrobe.catch(() => { wardrobe = null; });
  return wardrobe;
}

export function dressCast(gltf: GLTF, textures: Map<string, THREE.Texture>) {
  gltf.scene.traverse(child => {
    const m = (child as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m?.name?.startsWith("cast-")) return;
    const hang = (map: string, normal?: string) => {
      m.map = textures.get(map) ?? null;
      if (normal) m.normalMap = textures.get(normal) ?? null;
    };
    m.metalness = 0;
    if (m.name === "cast-cloth") { hang("cloth_albedo", "cloth_normal"); m.roughness = 0.86; }
    else if (m.name === "cast-leather") { hang("leather_albedo", "leather_normal"); m.roughness = 0.55; }
    else if (m.name === "cast-trim") { hang("trim_albedo"); m.roughness = 0.86; m.vertexColors = false; }
    else if (m.name === "cast-metal") { m.metalness = 1; m.roughness = 0.34; }
    else if (m.name === "cast-gem") { m.metalness = 0.25; m.roughness = 0.08; }
    else if (m.name === "cast-hair") { hang("hair_strands"); m.alphaTest = 0.3; m.side = THREE.DoubleSide; m.roughness = 0.62; }
    m.needsUpdate = true;
  });
}
