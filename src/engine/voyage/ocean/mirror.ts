// The sea's planar reflection (graphics upgrade, CINEMATIC): the ship, her crew,
// Kael and the islands drawn once more each frame from below the water's mean
// plane, clipped there, into a half-resolution target the sea samples at its own
// screen position, broken up by its waves (ocean.ts, FS_MIRROR).
//
// Only what stands on the water is drawn: where the target stays clear (alpha 0)
// the sea keeps its image-based reflection of the sky and the Veil.
//
// The reflection is drawn with stand-ins: an unlit material per original (its
// colour and colour map under the weather's light, its glow), not the PBR
// materials themselves. The waves break the reflection up anyway, and every PBR
// material clipped at the water would be a shader of its own to compile before
// the film can start (28 of them, seconds more on a cold shader cache); the
// stand-ins share a handful. The crew and Kael stay out of it: every skeleton is
// a variant of its own, for a figure a few pixels tall in the water.

import type { Scene } from "@babylonjs/core/scene";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { Material } from "@babylonjs/core/Materials/material";
import { MirrorTexture } from "@babylonjs/core/Materials/Textures/mirrorTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Plane } from "@babylonjs/core/Maths/math.plane";

/**
 * An unlit stand-in for a material, as the reflection shows it: its colour (and colour map) under the
 * weather's light (`light`, the sun and sky's colour at a typical face), plus its glow. Unlit, so no light,
 * shadow or cascade enters its shader: a lit one compiles a shadowed variant per material (each as heavy as
 * the PBR shader it stands in for), and the waves would blur the shading away anyway.
 */
function standIn(scene: Scene, source: Material, light: Color3): Material {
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
    m.emissiveColor = (unlit ? colour : colour.multiply(light)).add(glow);
    if (map) m.emissiveTexture = map;
    if (pbr && pbr.needAlphaTesting() && map) {
      // The cut-out (a frayed edge, a leaf) from the map's alpha.
      m.diffuseTexture = map;
      m.alphaCutOff = pbr.alphaCutOff;
      m.transparencyMode = 1; // Material.MATERIAL_ALPHATEST
    }
  } else m.emissiveColor = light.scale(0.35);
  return m;
}

/**
 * `light`: the colour the weather lights a typical face with (the stand-ins are unlit). `ship`: her own meshes, and
 * the light on the side of her the water shows, which leans out over it.
 */
export function seaMirror(scene: Scene, ratio: number, meshes: AbstractMesh[], light: Color3, ship: { meshes: ReadonlySet<AbstractMesh>; light: Color3 }) {
  const mirror = new MirrorTexture("voyage-sea-mirror", { ratio }, scene, false, Constants.TEXTURETYPE_HALF_FLOAT, Texture.BILINEAR_SAMPLINGMODE, true);
  // The water's mean plane, facing up: everything below it (the hull under the waterline) is clipped away.
  mirror.mirrorPlane = new Plane(0, -1, 0, 0);
  mirror.clearColor = new Color4(0, 0, 0, 0);
  mirror.renderList = meshes;
  mirror.renderParticles = false;
  mirror.renderSprites = false;
  mirror.wrapU = mirror.wrapV = Texture.CLAMP_ADDRESSMODE;
  // Softened, and drawn out down the screen as a reflection on moving water is (its edge is the target's
  // alpha: unblurred, the waves' distortion breaks it into steps).
  mirror.blurRatio = 0.5;
  mirror.blurKernelX = 6;
  mirror.blurKernelY = 22;
  const made = new Map<Material, Material>();
  for (const mesh of meshes) {
    const source = mesh.material;
    if (!source) continue;
    let m = made.get(source);
    if (!m) made.set(source, (m = standIn(scene, source, ship.meshes.has(mesh) ? ship.light : light)));
    mirror.setMaterialForRendering(mesh, m);
  }
  // Ready when the stand-ins are. The default check (Mesh.isReady, complete) also asks every shadow generator for
  // its shadow-map shader, under this pass's clip plane: variants no frame ever draws, compiled before the film
  // could start.
  mirror.customIsReadyFunction = (mesh: AbstractMesh, _refreshRate, preWarm) => {
    if (!preWarm) return true;
    const source: AbstractMesh = mesh.isAnInstance ? (mesh as InstancedMesh).sourceMesh : mesh;
    const m = source.material && made.get(source.material);
    if (!m || !source.subMeshes) return true;
    const instanced = mesh.isAnInstance || (source as Mesh).instances?.length > 0 || source.hasThinInstances;
    return source.subMeshes.every(sub => m.isReadyForSubMesh(source, sub, instanced));
  };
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
