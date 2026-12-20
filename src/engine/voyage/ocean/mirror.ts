// The sea's planar reflection (graphics upgrade, CINEMATIC): the ship, her crew,
// Kael and the islands drawn once more each frame from below the water's mean
// plane, clipped there, into a half-resolution target the sea samples at its own
// screen position, broken up by its waves (ocean.ts, FS_MIRROR).
//
// Only what stands on the water is drawn: where the target stays clear (alpha 0)
// the sea keeps its image-based reflection of the sky and the Veil.
//
// The reflection is drawn with stand-ins: a plain lit material per original (its
// colour, its colour map, its glow), not the PBR materials themselves. The waves
// break the reflection up anyway, and every PBR material clipped at the water
// would be a shader of its own to compile before the film can start (28 of
// them, ~20 s on an integrated GPU); the stand-ins share a handful.

import type { Scene } from "@babylonjs/core/scene";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Material } from "@babylonjs/core/Materials/material";
import { MirrorTexture } from "@babylonjs/core/Materials/Textures/mirrorTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Plane } from "@babylonjs/core/Maths/math.plane";

/**
 * An unlit stand-in for a material, as the reflection shows it: its colour (and colour map) at the weather's
 * light level, plus its glow. Unlit, so no light or shadow enters its shader: they all share a few.
 */
function standIn(scene: Scene, source: Material, light: number): Material {
  const m = new StandardMaterial(`${source.name}-mirror`, scene);
  m.disableLighting = true;
  m.specularColor = Color3.Black();
  m.diffuseColor = Color3.Black();
  m.backFaceCulling = source.backFaceCulling;
  if (source instanceof PBRMaterial || source instanceof StandardMaterial) {
    const pbr = source instanceof PBRMaterial ? source : null;
    const colour = pbr ? pbr.albedoColor : (source as StandardMaterial).diffuseColor;
    const map = pbr ? pbr.albedoTexture : (source as StandardMaterial).diffuseTexture;
    const glow = pbr ? pbr.emissiveColor.scale(pbr.emissiveIntensity) : (source as StandardMaterial).emissiveColor;
    const unlit = pbr ? pbr.unlit : (source as StandardMaterial).disableLighting;
    m.emissiveColor = (unlit ? colour : colour.scale(light)).add(glow);
    if (map) m.emissiveTexture = map;
    if (pbr && pbr.needAlphaTesting() && map) {
      // The cut-out (a frayed edge, a leaf) from the map's alpha.
      m.diffuseTexture = map;
      m.alphaCutOff = pbr.alphaCutOff;
      m.transparencyMode = 1; // Material.MATERIAL_ALPHATEST
    }
  } else m.emissiveColor = new Color3(0.3, 0.3, 0.3).scale(light);
  return m;
}

/** `light`: how bright the weather lights what stands on the water (the stand-ins are unlit). */
export function seaMirror(scene: Scene, ratio: number, meshes: AbstractMesh[], light: number) {
  const mirror = new MirrorTexture("voyage-sea-mirror", { ratio }, scene, false, Constants.TEXTURETYPE_HALF_FLOAT, Texture.BILINEAR_SAMPLINGMODE, true);
  // The water's mean plane, facing up: everything below it (the hull under the waterline) is clipped away.
  mirror.mirrorPlane = new Plane(0, -1, 0, 0);
  mirror.clearColor = new Color4(0, 0, 0, 0);
  mirror.renderList = meshes;
  mirror.renderParticles = false;
  mirror.renderSprites = false;
  mirror.wrapU = mirror.wrapV = Texture.CLAMP_ADDRESSMODE;
  const made = new Map<Material, Material>();
  for (const mesh of meshes) {
    const source = mesh.material;
    if (!source) continue;
    let m = made.get(source);
    if (!m) made.set(source, (m = standIn(scene, source, light)));
    mirror.setMaterialForRendering(mesh, m);
  }
  // Drawn with the frame, before it (the sea samples what it holds).
  scene.customRenderTargets.push(mirror);
  return {
    texture: mirror,
    dispose() {
      const i = scene.customRenderTargets.indexOf(mirror);
      if (i >= 0) scene.customRenderTargets.splice(i, 1);
      mirror.dispose();
      for (const m of made.values()) m.dispose(false, false);
    },
  };
}
