// What every island is built from (M4.5): the CC0 rock scans baked into
// instancing templates, glow sprites for lanterns and lights seen from far
// off, a vertex sway for things that move in the wind or the water, and the
// geometry helpers (terrain, arcades, towers) the island builders share.

import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import { ShaderLanguage } from "@babylonjs/core/Materials/shaderLanguage";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Material } from "@babylonjs/core/Materials/material";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import type { Scene } from "@babylonjs/core/scene";
import { paintedTexture } from "../../world/environment/world-materials.ts";
import { Geo } from "../../ships/geo.ts";
import { mergeParts } from "../../ships/merge.ts";
export * from "./shapes.ts";

// ------------------------------------------------------------------ meshes --

export function meshFrom(geo: Geo, name: string, scene: Scene, material: Material, parent: TransformNode | null, normals = true, updatable = false) {
  if (normals) geo.computeNormals();
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = geo.positions;
  data.normals = geo.normals;
  data.uvs = geo.uvs;
  data.indices = geo.indices;
  data.applyToMesh(mesh, updatable);
  mesh.material = material;
  mesh.parent = parent;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  return mesh;
}

// ------------------------------------------------------------------- rocks --

export const ROCK_GROUPS = ["rock-face-a", "rock-face-b", "mountainside", "coastal-cliff", "moss-rocks", "round-cliff"] as const;
export type RockGroup = (typeof ROCK_GROUPS)[number];

/** The rock scans, one baked geometry per group; instanced under any material. */
export class RockKit {
  private readonly templates = new Map<RockGroup, Mesh>();
  private readonly clones = new Map<string, Mesh>();

  constructor(container: AssetContainer) {
    container.addAllToScene();
    for (const group of ROCK_GROUPS) {
      const node = container.transformNodes.find(n => n.name === group);
      if (!node) continue;
      const parts = node.getChildMeshes(false).filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
      for (const p of parts) {
        p.computeWorldMatrix(true);
        p.setParent(null);
        p.bakeCurrentTransformIntoVertices();
      }
      const merged = mergeParts(parts);
      if (!merged) continue;
      merged.name = `rock-${group}`;
      merged.isVisible = false;
      merged.isPickable = false;
      merged.material?.dispose();
      merged.material = null;
      this.templates.set(group, merged);
    }
    for (const root of container.meshes.filter(m => m.name === "__root__")) root.dispose(false, false);
    for (const m of container.materials.slice()) m.dispose();
  }

  get count() {
    return this.templates.size;
  }

  /** An instance of a rock group in `material` (one clone of the geometry per material, hidden, instanced). */
  place(group: RockGroup, material: Material, parent: TransformNode, x: number, y: number, z: number, yaw = 0, scale = 1, tilt = 0): InstancedMesh | null {
    const t = this.templates.get(group);
    if (!t) return null;
    const key = `${group}|${material.uniqueId}`;
    let src = this.clones.get(key);
    if (!src) {
      src = t.clone(`rock-${group}-${material.name}`, null, true, false);
      src.material = material;
      src.isVisible = true;
      src.setEnabled(true);
      // The source draws nothing itself: park it far below (instances are drawn in its batch).
      src.position.y = -1e4;
      this.clones.set(key, src);
    }
    const inst = src.createInstance(`${src.name}-${src.instances.length}`);
    inst.parent = parent;
    inst.position.set(x, y, z);
    // An instance copies its source's rotationQuaternion (identity after the bake), which would make
    // `rotation` a no-op: drop it so the yaw and tilt apply.
    inst.rotationQuaternion = null;
    inst.rotation.set(tilt, yaw, 0);
    inst.scaling.setAll(scale);
    inst.isPickable = false;
    return inst;
  }

  /** Drop the clones made for an island's materials. */
  release(materials: Material[]) {
    const ids = new Set(materials.map(m => m.uniqueId));
    for (const [key, mesh] of this.clones) {
      if (!ids.has(Number(key.split("|")[1]))) continue;
      mesh.dispose();
      this.clones.delete(key);
    }
  }

  dispose() {
    for (const m of this.clones.values()) m.dispose();
    for (const m of this.templates.values()) m.dispose();
    this.clones.clear();
    this.templates.clear();
  }
}

// ------------------------------------------------------------------- glow --

export const GLOWS = { warm: "#ffb35c", pink: "#ff7ad9", green: "#7dffa8", teal: "#46f0d8", violet: "#b67bff", cyan: "#9fe8ff", white: "#f4f2ff" } as const;
export type GlowColour = keyof typeof GLOWS;

/**
 * Light seen from far off: a camera-facing soft disc added to the frame
 * (lanterns, blossoms, crystals). One template per colour, instanced.
 */
export class GlowKit {
  private readonly templates = new Map<GlowColour, Mesh>();
  private readonly owned: { dispose(): void }[] = [];
  private readonly scene: Scene;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  private template(colour: GlowColour) {
    let t = this.templates.get(colour);
    if (t) return t;
    // StandardMaterial adds its emissive texture to emissiveColor (it does not multiply), so the colour is painted in.
    const c = Color3.FromHexString(GLOWS[colour]);
    const rgb = (k: number) => `rgb(${Math.round(c.r * 255 * k)},${Math.round(c.g * 255 * k)},${Math.round(c.b * 255 * k)})`;
    const tex = paintedTexture(`voyage-glow-${colour}`, this.scene, 64, 64, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, "#ffffff");
      g.addColorStop(0.08, rgb(1));
      g.addColorStop(0.25, rgb(0.45));
      g.addColorStop(0.55, rgb(0.1));
      g.addColorStop(1, "#000000");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    tex.level = 1.6;
    const m = new StandardMaterial(`voyage-glow-${colour}`, this.scene);
    m.disableLighting = true;
    m.emissiveTexture = tex;
    m.emissiveColor = Color3.Black();
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.alphaMode = Constants.ALPHA_ADD;
    m.alpha = 0.999;
    m.disableDepthWrite = true;
    m.fogEnabled = false;
    m.backFaceCulling = false;
    const geo = new Geo();
    const o = geo.vertex(-0.5, -0.5, 0, 0, 1, 0, 0, -1);
    geo.vertex(0.5, -0.5, 0, 1, 1, 0, 0, -1);
    geo.vertex(0.5, 0.5, 0, 1, 0, 0, 0, -1);
    geo.vertex(-0.5, 0.5, 0, 0, 0, 0, 0, -1);
    geo.quad(o, o + 1, o + 2, o + 3);
    t = meshFrom(geo, `voyage-glow-${colour}`, this.scene, m, null, false);
    t.billboardMode = Mesh.BILLBOARDMODE_ALL;
    t.position.y = -1e4;
    t.alphaIndex = 10;
    this.templates.set(colour, t);
    this.owned.push(tex, m, t);
    return t;
  }

  /**
   * A glow at (x, y, z) in `parent`'s frame. A billboard takes only its parent's position and scale, never its
   * turn, so the glow hangs on a plain anchor that does turn with the parent: move `glow.parent`, not the glow.
   */
  place(colour: GlowColour, parent: TransformNode, x: number, y: number, z: number, size: number) {
    const inst = this.template(colour).createInstance(`glow-${colour}`);
    const anchor = new TransformNode(`glow-${colour}-anchor`, this.scene);
    anchor.parent = parent;
    anchor.position.set(x, y, z);
    inst.parent = anchor;
    inst.position.setAll(0); // an instance starts where its hidden template is
    inst.onDisposeObservable.addOnce(() => anchor.dispose());
    inst.scaling.setAll(size);
    inst.billboardMode = Mesh.BILLBOARDMODE_ALL;
    inst.isPickable = false;
    return inst;
  }

  dispose() {
    for (const o of this.owned) o.dispose();
    this.templates.clear();
  }
}

/** A glowing body (lantern glass, crystal, blossom): emissive PBR. */
export function emissive(name: string, scene: Scene, hex: string, intensity = 1.6, albedo = "#20140c") {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = Color3.FromHexString(albedo).toLinearSpace();
  m.emissiveColor = Color3.FromHexString(hex).toLinearSpace();
  m.emissiveIntensity = intensity;
  m.metallic = 0;
  m.roughness = 0.4;
  return m;
}

/** A plain PBR surface. */
export function plain(name: string, scene: Scene, hex: string, roughness = 0.8, metallic = 0) {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = Color3.FromHexString(hex).toLinearSpace();
  m.metallic = metallic;
  m.roughness = roughness;
  return m;
}

// ------------------------------------------------------------------- sway --

class SwayDefines extends MaterialDefines {
  FS_SWAY = false;
}

/**
 * Sways a mesh's world position by its own height: nothing at local y = 0,
 * `amp` metres at y = `height` (quadratic), each instance on its own phase
 * from where it stands. Tendrils, ribbons, canopies, banners.
 */
export class SwayPlugin extends MaterialPluginBase {
  time = 0;
  amp = 1;
  freq = 1;
  height = 10;
  constructor(material: PBRMaterial | StandardMaterial) {
    super(material, "FarshoreVoyageSway", 240, new SwayDefines(), true, true);
  }
  getClassName() {
    return "VoyageSwayPlugin";
  }
  isCompatible(lang: ShaderLanguage) {
    return lang === ShaderLanguage.GLSL;
  }
  prepareDefines(d: SwayDefines) {
    d.FS_SWAY = true;
  }
  getUniforms() {
    return { ubo: [{ name: "fs_sway", size: 4, type: "vec4" }], vertex: "uniform vec4 fs_sway;" };
  }
  bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat4("fs_sway", this.time, this.amp, this.freq, this.height);
  }
  getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== "vertex") return null;
    return {
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
#ifdef FS_SWAY
{
  float fsH = clamp(positionUpdated.y / fs_sway.w, 0.0, 1.0);
  float fsPh = finalWorld[3].x * 0.13 + finalWorld[3].z * 0.07;
  float fsT = fs_sway.x * fs_sway.z;
  worldPos.x += (sin(fsT + fsPh) + 0.35 * sin(fsT * 2.3 + fsPh * 1.7)) * fs_sway.y * fsH * fsH;
  worldPos.z += cos(fsT * 0.8 + fsPh * 1.3) * fs_sway.y * 0.6 * fsH * fsH;
  vPositionW = vec3(worldPos);
}
#endif
`,
    };
  }
}
