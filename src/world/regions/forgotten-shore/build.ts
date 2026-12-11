// The Forgotten Shore's landmarks, vegetation and props, built onto the
// terrain at load time. Everything is seeded (the same island every visit).
//
//  - Shipwreck Beach: a broken merchant ship on its side in the sand, the
//    painted eye still on her bow, mast and torn sail across the beach,
//    amphorae, oars, driftwood and the ashes of a fire.
//  - The Olive Grove: terraced rows of old olives behind dry-stone walls, a
//    rustic shrine stone.
//  - The Temple of Athena: a ruined Doric peristyle on its three-stepped
//    platform; broken and fallen columns, a cella, the inscribed stele and the
//    bronze owl on its pedestal, an altar, a fallen pediment.
//  - The Ancient Watchtower: a round ashlar tower on the eastern height, a stair
//    spiralling round the outside to a parapeted top and an unlit beacon.
//  - The Hidden Sea Cave: a rock roof over the cut in the western ridge,
//    torches at the mouth, the oil lamp on a ledge, carvings on the back wall
//    and a bronze token in the dark.

import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Material } from "@babylonjs/core/Materials/material";
import { Engine } from "@babylonjs/core/Engines/engine";
import "@babylonjs/core/Particles/particleSystemComponent";
import { Kit } from "../../../engine/world/environment/kit.ts";
import { ModelLibrary, type Instance } from "../../../engine/world/environment/model-library.ts";
import { rng, Noise2, smoothstep } from "../../../engine/world/environment/terrain-field.ts";
import type { TerrainField } from "../../../engine/world/environment/terrain-field.ts";
import { setMaterial, plainMaterial, glowMaterial, paintedTexture, type TextureSet } from "../../../engine/world/environment/world-materials.ts";
import { worldPlugin, shading } from "../../../engine/world/environment/world-material-plugin.ts";
import { GROUP, type PhysicsManager, type ColliderPart } from "../../../engine/world/physics/physics-manager.ts";
import type { FootSurface, RegionDefinition } from "../../types.ts";
import { merchantShip } from "../ithaca/ship-model.ts";

/** Texture sets (world manifest `texture.<name>.albedo|normal|arm`) the builder uses. */
export const SHORE_TEXTURE_SETS = ["marble", "ashlar", "paving", "planks", "linen", "cave-rock"] as const;

export type BuildInputs = {
  scene: Scene;
  field: TerrainField;
  physics: PhysicsManager;
  region: RegionDefinition;
  textures: Record<string, TextureSet>;
  props: ModelLibrary;
  nature: ModelLibrary;
  /** The terrain's rock layer (limestone), for rock the builder raises. */
  rock: { albedo: Texture; normal: Texture };
  /** Graphics preset densities. */
  grass: number;
  grassDistance: number;
  particles: number;
  /** Extra model packs a region asks for (RegionModule.models), by manifest id. */
  libraries?: Record<string, ModelLibrary>;
};

/** A flickering fire: torch, brazier or beacon. */
export type Flame = {
  id: string;
  position: Vector3;
  light: PointLight;
  particles: ParticleSystem | null;
  core: Mesh;
  /** 0-1 target brightness; the runtime eases toward it. */
  lit: boolean;
  level: number;
  intensity: number;
  phase: number;
};

export type RegionBuild = {
  /** World positions the interactables anchor to (prompt and distance), by id. */
  anchors: Map<string, Vector3>;
  /** Meshes that cast shadows. */
  casters: Mesh[];
  flames: Flame[];
  /** Objects to hide once collected, by interactable id. */
  pickups: Map<string, Mesh[]>;
  /** The cave volume (also set on the shared shading). */
  cave: { centre: Vector3; half: Vector3; yaw: number };
  /** Particle systems that run continuously (cave drips, dust), for the preset. */
  ambient: ParticleSystem[];
  /** Places whose footsteps differ from the terrain under them (the wreck's planks). */
  surfaces: { x: number; z: number; r: number; surface: FootSurface }[];
  /** Footstep surface where the builder knows better than circles (piers, decks, floors), or null for the terrain's. */
  surfaceAt?: (x: number, z: number, y: number) => FootSurface | null;
  /** Draw what was built (buildings, piers) onto the map; `px` turns world metres into map pixels. */
  paintMap?: (ctx: CanvasRenderingContext2D, px: (x: number, z: number) => [number, number], metre: number) => void;
  /** Per-frame motion the builder owns (moored boats, banners, gulls, lantern flicker). */
  animate?: (dt: number, time: number) => void;
  /** Under a roof (the tavern): the audio muffles the sea and adds a room. */
  indoorAt?: (x: number, z: number, y: number) => boolean;
  /** The region's objective was (or is) complete: show what that opens (the shore's passage boat). */
  onProgress?: (complete: boolean) => void;
  /** Static collision parts (world space), for baking a navigation mesh. */
  navParts?: ColliderPart[];
  dispose(): void;
};

const D = Math.PI / 180;
const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

export function buildForgottenShore(input: BuildInputs): RegionBuild {
  const { scene, field, physics, textures } = input;
  const kit = new Kit(scene);
  const anchors = new Map<string, Vector3>();
  const casters: Mesh[] = [];
  const flames: Flame[] = [];
  const pickups = new Map<string, Mesh[]>();
  const ambient: ParticleSystem[] = [];
  const owned: { dispose(): void }[] = [];
  const ground = (x: number, z: number) => field.heightAt(x, z);
  const random = rng(input.region.terrain.seed * 7 + 11);
  const noise = new Noise2(input.region.terrain.seed + 101);
  const set = (name: string) => {
    const t = textures[name];
    if (!t) throw new Error(`Texture set ${name} was not loaded`);
    return t;
  };

  // ---------------------------------------------------------------- materials
  const marble = setMaterial("marble", scene, set("marble"), { tint: new Color3(1.0, 0.97, 0.92), bump: 0.8 });
  const ashlar = setMaterial("ashlar", scene, set("ashlar"), { tint: new Color3(1.14, 1.03, 0.86) });
  const paving = setMaterial("paving", scene, set("paving"), { tint: new Color3(1.02, 0.98, 0.9) });
  // Sun-bleached timber (the source planks are dark and wet-looking).
  const planks = setMaterial("planks", scene, set("planks"), { tint: new Color3(1.6, 1.42, 1.2) });
  // The source fabric is dyed blue; per-channel gains turn it to undyed linen.
  const linen = setMaterial("linen", scene, set("linen"), { tint: new Color3(2.3, 1.5, 0.78) });
  linen.backFaceCulling = false;
  linen.twoSidedLighting = true;
  const caveRock = setMaterial("cave-rock", scene, set("cave-rock"), { tint: new Color3(0.82, 0.76, 0.68), bump: 1.2 });
  // The cave roof in the same limestone as the cliffs it spans (the terrain's rock layer).
  const roofRock = plainMaterial("cave-roof", scene, "#ffffff", 0.88);
  roofRock.albedoTexture = input.rock.albedo;
  roofRock.bumpTexture = input.rock.normal;
  roofRock.invertNormalMapX = true;
  roofRock.albedoColor = new Color3(1.12, 1.06, 0.95);
  roofRock.backFaceCulling = false;
  roofRock.twoSidedLighting = true;
  const darkWood = plainMaterial("dark-wood", scene, "#4a3424", 0.75);
  const bronze = plainMaterial("bronze", scene, "#b07a3e", 0.34, 1);
  const verdigris = plainMaterial("old-bronze", scene, "#7f8f6a", 0.55, 0.85);
  const terracotta = plainMaterial("terracotta", scene, "#a4583a", 0.82);
  const rope = plainMaterial("rope", scene, "#8c7650", 0.95);
  const ash = plainMaterial("ash", scene, "#3a3632", 0.98);
  const iron = plainMaterial("iron", scene, "#3b3632", 0.6, 0.9);
  const mats: Material[] = [marble, ashlar, paving, planks, linen, caveRock, roofRock, darkWood, bronze, verdigris, terracotta, rope, ash, iron];
  for (const m of mats) owned.push(m);

  const amphora = (at: Vector3, scale: number, p: { yaw?: number; pitch?: number; roll?: number } = {}, broken = false) => {
    const s = scale;
    const profile: [number, number][] = [[0.0, 0], [0.06 * s, 0.02 * s], [0.12 * s, 0.12 * s], [0.2 * s, 0.32 * s], [0.22 * s, 0.48 * s], [0.18 * s, 0.62 * s], [0.08 * s, 0.74 * s], [0.06 * s, 0.86 * s], [0.08 * s, 0.9 * s]];
    kit.lathe(terracotta, at, broken ? profile.slice(0, 6) : profile, 14, p, 0, 0, !broken);
  };

  // ============================================================ Shipwreck Beach
  {
    // The hull: lofted from stations along her length (local +Z is the bow).
    const centre = v3(4.5, 0, -77.5);
    centre.y = ground(centre.x, centre.z) - 0.35;
    const yaw = 62 * D;
    const roll = -19 * D;
    const length = 12.5;
    const stations = 14;
    const around = 9;
    const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
    const breach = (s: number, a: number) => s > 0.36 && s < 0.66 && a > 0.12 && a < 0.42; // stove-in planks on the raised port side (towards the beach)
    for (let i = 0; i <= stations; i++) {
      const s = i / stations;
      const z = (s - 0.5) * length;
      // Half-breadth and depth: full amidships, fine at bow and stern (which rise).
      const width = 1.85 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s * 0.96 + 0.02))), 0.62);
      const depth = 1.55 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s * 0.9 + 0.05))), 0.35);
      const sheer = 0.35 * Math.pow(Math.abs(s - 0.5) * 2, 2.4) * (s > 0.5 ? 1.5 : 1.1);
      for (let k = 0; k <= around; k++) {
        const a = k / around;
        const t = (a - 0.5) * Math.PI; // -90 (port gunwale) .. +90 (starboard gunwale), 0 = keel
        const x = Math.sin(t) * width;
        const y = sheer + depth * (1 - Math.cos(t)) - depth * 0.05;
        pos.push(x, y, z);
        const nx = Math.sin(t) / Math.max(0.2, width);
        const ny = -Math.cos(t) / Math.max(0.2, depth);
        const l = Math.hypot(nx, ny) || 1;
        nrm.push(nx / l, ny / l, 0);
        uv.push(a * 3.2, z / 2);
      }
    }
    for (let i = 0; i < stations; i++) {
      for (let k = 0; k < around; k++) {
        if (breach(i / stations, k / around)) continue;
        const a = i * (around + 1) + k;
        const b = a + around + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    planks.backFaceCulling = false;
    planks.twoSidedLighting = true;
    kit.raw(planks, centre, { yaw, roll }, pos, nrm, uv, idx);
    // Ribs showing through the breach, a keel and a stem post.
    const toWorld = (lx: number, ly: number, lz: number) => {
      const c = Math.cos(yaw), s = Math.sin(yaw), cr = Math.cos(roll), sr = Math.sin(roll);
      // roll about local Z, then yaw.
      const rx = lx * cr - ly * sr, ry = lx * sr + ly * cr;
      return v3(centre.x + rx * c + lz * s, centre.y + ry, centre.z - rx * s + lz * c);
    };
    // Hull shape at a station: half-breadth, depth and sheer (as lofted above).
    const hullAt = (s: number) => ({
      width: 1.85 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s * 0.96 + 0.02))), 0.62),
      depth: 1.55 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, s * 0.9 + 0.05))), 0.35),
      sheer: 0.35 * Math.pow(Math.abs(s - 0.5) * 2, 2.4) * (s > 0.5 ? 1.5 : 1.1),
    });
    // Frames (ribs) curving up the port side through the breach, one at every station.
    for (let i = 5; i <= 9; i++) {
      const s = i / stations;
      const z = (s - 0.5) * length;
      const h = hullAt(s);
      for (let k = 0; k < 4; k++) {
        const t0 = (-8 - k * 22) * D, t1 = (-8 - (k + 1) * 22) * D;
        const x0 = Math.sin(t0) * h.width * 0.97, y0 = h.sheer + h.depth * (1 - Math.cos(t0));
        const x1 = Math.sin(t1) * h.width * 0.97, y1 = h.sheer + h.depth * (1 - Math.cos(t1));
        const len = Math.hypot(x1 - x0, y1 - y0);
        kit.box(darkWood, toWorld((x0 + x1) / 2, (y0 + y1) / 2, z), v3(0.13, len + 0.06, 0.15), { yaw, roll: roll + Math.atan2(-(x1 - x0), y1 - y0) });
      }
    }
    // Gunwale rails along both sheer lines, the keel, stem and a curling stern post.
    for (const side of [-1, 1]) {
      for (let i = 1; i < stations - 1; i++) {
        const sa = i / stations, sb = (i + 1) / stations;
        const ha = hullAt(sa), hb = hullAt(sb);
        const za = (sa - 0.5) * length, zb = (sb - 0.5) * length;
        const pa = [side * ha.width, ha.sheer + ha.depth, za], pb = [side * hb.width, hb.sheer + hb.depth, zb];
        const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]);
        if (side < 0 && sa > 0.36 && sa < 0.62) continue; // broken away over the breach
        kit.box(darkWood, toWorld((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2 + 0.05, (pa[2] + pb[2]) / 2), v3(0.16, 0.14, len + 0.04), { yaw: yaw + Math.atan2(pb[0] - pa[0], pb[2] - pa[2]), roll, pitch: -Math.atan2(pb[1] - pa[1], pb[2] - pa[2]) });
      }
    }
    kit.box(darkWood, toWorld(0, -0.05, 0), v3(0.22, 0.24, length * 0.96), { yaw, roll });
    kit.box(darkWood, toWorld(0, 1.4, length * 0.5 - 0.2), v3(0.2, 1.4, 0.3), { yaw, roll, pitch: -24 * D });
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * 1.25;
      kit.box(darkWood, toWorld(0, 0.9 + Math.sin(a) * 1.1, -length * 0.5 - 0.15 - (1 - Math.cos(a)) * 0.8), v3(0.18, 0.5, 0.22), { yaw, roll, pitch: a + 0.25 });
    }
    // Colliders: a few boxes along the hull (solid: the camera stays outside).
    for (const z of [-4.5, -1.5, 1.5, 4.5]) {
      const c = toWorld(0, 0.8, z);
      kit.collide(GROUP.solid, { kind: "box", centre: c, size: v3(3.0, 1.9, 3.0), yaw, roll });
    }
    // The painted eye on each side of the bow.
    const eyeTex = paintedTexture("ship-eye", scene, 256, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "rgba(245,236,214,0.95)";
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, w * 0.44, h * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1d2c3a";
      ctx.beginPath();
      ctx.arc(w * 0.53, h / 2, h * 0.27, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0b0d10";
      ctx.beginPath();
      ctx.arc(w * 0.53, h / 2, h * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#8a1d17";
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, w * 0.45, h * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();
    }, true);
    owned.push(eyeTex);
    const eyeMat = plainMaterial("ship-eye", scene, "#ffffff", 0.7);
    eyeMat.albedoTexture = eyeTex;
    eyeMat.useAlphaFromAlbedoTexture = true;
    eyeMat.transparencyMode = 1; // ALPHATEST
    eyeMat.backFaceCulling = false;
    owned.push(eyeMat);
    for (const side of [-1, 1]) {
      const z = length * 0.36;
      const s = (z / length) + 0.5;
      const width = 1.85 * Math.pow(Math.sin(Math.PI * (s * 0.96 + 0.02)), 0.62);
      kit.raw(eyeMat, toWorld(side * (width * 0.93 + 0.02), 1.15, z), { yaw: yaw + side * 8 * D, roll }, [side * 0, -0.22, -0.45, 0, -0.22, 0.45, 0, 0.22, 0.45, 0, 0.22, -0.45], [side, 0, 0, side, 0, 0, side, 0, 0, side, 0, 0], [side > 0 ? 0 : 1, 0, side > 0 ? 1 : 0, 0, side > 0 ? 1 : 0, 1, side > 0 ? 0 : 1, 1], side > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
    }
    anchors.set("shipwreck.hull", toWorld(-1.9, 1.1, 0.5));
    // Mast and yard across the sand, the torn sail draped between them.
    const mastBase = v3(-1.5, 0, -73.5);
    mastBase.y = ground(mastBase.x, mastBase.z) + 0.16;
    kit.lathe(darkWood, mastBase, [[0.17, 0], [0.15, 7.5]], 10, { yaw: -30 * D, pitch: 90 * D - 3 * D }, GROUP.prop);
    const yardAt = v3(-4.8, 0, -70.4);
    yardAt.y = ground(yardAt.x, yardAt.z) + 0.1;
    kit.lathe(darkWood, yardAt, [[0.08, -3.4], [0.1, 0], [0.08, 3.4]], 8, { yaw: 40 * D, pitch: 90 * D }, 0);
    // Sail: a sagging cloth sheet on the sand, edges lifted by the spars.
    {
      const sail: number[] = [], sn: number[] = [], su: number[] = [], si: number[] = [];
      const W = 10, H = 8;
      for (let j = 0; j <= H; j++) {
        for (let i = 0; i <= W; i++) {
          const u = i / W, v = j / H;
          const x = (u - 0.5) * 6.2;
          const z = (v - 0.5) * 4.6;
          const torn = v > 0.82 && u > 0.6 ? (v - 0.82) * 2 : 0;
          const y = 0.06 + 0.32 * Math.pow(Math.abs(u - 0.5) * 2, 3) + 0.12 * Math.sin(u * 7.1 + v * 3.3) * (1 - v * 0.6) - torn;
          sail.push(x, y, z);
          sn.push(0, 1, 0);
          su.push(u * 3, v * 2.3);
        }
      }
      for (let j = 0; j < H; j++) {
        for (let i = 0; i < W; i++) {
          if (j >= H - 2 && i >= W - 3 && (i + j) % 2 === 0) continue; // ragged corner
          const a = j * (W + 1) + i;
          si.push(a, a + 1, a + W + 1, a + 1, a + W + 2, a + W + 1);
        }
      }
      const at = v3(-3.6, 0, -71.6);
      at.y = ground(at.x, at.z);
      // Follow the beach: raise vertices onto the ground.
      const yawS = 38 * D;
      for (let k = 0; k < sail.length; k += 3) {
        const lx = sail[k], lz = sail[k + 2];
        const wx = at.x + lx * Math.cos(yawS) + lz * Math.sin(yawS);
        const wz = at.z - lx * Math.sin(yawS) + lz * Math.cos(yawS);
        sail[k + 1] += ground(wx, wz) - at.y;
      }
      kit.raw(linen, at, { yaw: yawS }, sail, sn, su, si);
    }
    // Oars, amphorae (two broken), a coil of rope, the old fire.
    for (const [x, z, yw] of [[-6.2, -76.5, 20], [9.8, -71.2, -64], [-0.6, -64.8, 110]] as const) {
      const at = v3(x, ground(x, z) + 0.06, z);
      kit.lathe(darkWood, at, [[0.045, -1.7], [0.05, 1.0]], 6, { yaw: yw * D, pitch: 90 * D }, 0);
      const blade = at.add(v3(Math.sin(yw * D) * 1.25, 0.0, Math.cos(yw * D) * 1.25));
      kit.box(planks, blade, v3(0.26, 0.04, 0.9), { yaw: yw * D });
    }
    const amphorae: [number, number, number, number, boolean][] = [[8.6, -74.6, 0, 0, false], [9.4, -75.6, 70, 85, false], [7.9, -76.4, 20, 92, true], [-2.2, -79.2, 140, 88, true], [10.4, -73.6, 0, 0, false]];
    for (const [x, z, yw, pitch, broken] of amphorae) {
      const at = v3(x, ground(x, z) + (pitch ? 0.2 : -0.04), z);
      amphora(at, 1, { yaw: yw * D, pitch: pitch * D }, broken);
    }
    kit.lathe(rope, v3(1.2, ground(1.2, -70.2) + 0.05, -70.2), [[0.32, 0], [0.38, 0.06], [0.36, 0.12], [0.22, 0.12], [0.2, 0.04], [0.32, 0]], 16, {}, 0, 0, false);
    const fireAt = v3(-9.5, 0, -66.5);
    fireAt.y = ground(fireAt.x, fireAt.z);
    input.props.scatter("fire_pit", [{ x: fireAt.x, y: fireAt.y - 0.02, z: fireAt.z, yaw: 0.4, scale: 1.1 / Math.max(0.1, input.props.get("fire_pit").radius) }]).forEach(m => casters.push(m));
    kit.lathe(ash, fireAt.add(v3(0, 0.02, 0)), [[0.5, 0], [0.3, 0.06], [0, 0.07]], 12);
  }

  // ============================================================ The Olive Grove
  const olives: Instance[] = [];
  const terraceWalls: [Vector3, Vector3][] = [];
  {
    const c = v3(-34, ground(-34, -18), -18);
    // Shrine: a rough stepped base, a stele with a carved owl, offerings.
    const shrine = v3(-29.5, 0, -12.5);
    shrine.y = ground(shrine.x, shrine.z);
    kit.box(ashlar, shrine.add(v3(0, 0.18, 0)), v3(1.9, 0.36, 1.4), { yaw: 25 * D }, GROUP.solid, 0.4);
    kit.box(ashlar, shrine.add(v3(0, 0.5, 0)), v3(1.3, 0.3, 0.9), { yaw: 25 * D }, GROUP.solid, 1.1);
    kit.box(marble, shrine.add(v3(0, 1.25, 0)), v3(0.7, 1.2, 0.2), { yaw: 25 * D }, GROUP.solid);
    const shrineFace = paintedTexture("shrine-stone", scene, 256, 384, (ctx, w, h) => carveText(ctx, w, h, ["ΠΑΝΙ", "ΚΑΙ", "ΝΥΜΦΑΙΣ"], "#d9d0c0"), false);
    owned.push(shrineFace);
    const shrineMat = plainMaterial("shrine-face", scene, "#ffffff", 0.8);
    shrineMat.albedoTexture = shrineFace;
    owned.push(shrineMat);
    const fwd = v3(Math.sin(25 * D + Math.PI), 0, Math.cos(25 * D + Math.PI));
    kit.raw(shrineMat, shrine.add(v3(0, 1.25, 0)).add(fwd.scale(0.105)), { yaw: 25 * D + Math.PI }, [-0.32, -0.55, 0, 0.32, -0.55, 0, 0.32, 0.55, 0, -0.32, 0.55, 0], [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], [1, 0, 0, 0, 0, 1, 1, 1], [0, 1, 2, 0, 2, 3]);
    amphora(shrine.add(fwd.scale(0.9)).add(v3(0.5, -0.02, 0)), 0.55);
    kit.lathe(terracotta, shrine.add(fwd.scale(0.85)).add(v3(-0.4, 0, 0)), [[0.14, 0], [0.18, 0.06], [0.2, 0.1]], 12);
    anchors.set("grove.shrine", shrine.add(fwd.scale(1.0)).add(v3(0, 1.1, 0)));
    // Terraces: rows of olives along the contour, dry-stone walls on their lower edge.
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      const radius = 6 + r * 4.2;
      for (let a = -150; a <= 150; a += 26 - r * 2) {
        const jitter = (random() - 0.5) * 9;
        const ang = (a + jitter) * D;
        const x = c.x + Math.cos(ang) * radius + (random() - 0.5) * 1.6;
        const z = c.z + Math.sin(ang) * radius + (random() - 0.5) * 1.6;
        if (field.pathinessAt(x, z) > 0.2 || Math.hypot(x - shrine.x, z - shrine.z) < 3.5) continue;
        olives.push({ x, y: ground(x, z) - 0.1, z, yaw: random() * Math.PI * 2, scale: 0.9 + random() * 0.45 });
      }
      if (r > 0 && r < rows) {
        // A wall arc between rows, broken in places.
        const wr = radius - 2.1;
        for (let a = -140; a < 140; a += 9) {
          if (random() < 0.22) continue;
          const a0 = a * D, a1 = (a + 9) * D;
          const p0 = v3(c.x + Math.cos(a0) * wr, 0, c.z + Math.sin(a0) * wr);
          const p1 = v3(c.x + Math.cos(a1) * wr, 0, c.z + Math.sin(a1) * wr);
          if (field.pathinessAt((p0.x + p1.x) / 2, (p0.z + p1.z) / 2) > 0.15) continue;
          terraceWalls.push([p0, p1]);
        }
      }
    }
    for (const [p0, p1] of terraceWalls) {
      const mid = p0.add(p1).scale(0.5);
      mid.y = Math.min(ground(p0.x, p0.z), ground(p1.x, p1.z)) + 0.25;
      const len = Vector3.Distance(p0, p1) + 0.1;
      const yw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
      const h = 0.55 + random() * 0.25;
      kit.box(ashlar, mid, v3(0.55, h, len), { yaw: yw, roll: (random() - 0.5) * 0.05 }, GROUP.prop, random() * 3);
    }
  }

  // ============================================================ Temple of Athena
  {
    const T = v3(22, 0, 34);
    T.y = ground(T.x, T.z) - 0.05;
    const steps = 3, rise = 0.28, tread = 0.5;
    const topW = 8.6, topL = 14.6; // stylobate, x by z
    for (let s = 0; s < steps; s++) {
      const grow = (steps - s) * tread * 2;
      kit.box(ashlar, T.add(v3(0, rise * (s + 0.5) - 0.3 * (s === 0 ? 1 : 0), 0)), v3(topW + grow, rise + (s === 0 ? 0.6 : 0), topL + grow), {}, GROUP.solid, s * 0.7);
    }
    const floorY = T.y + steps * rise;
    // The stylobate's paving.
    kit.box(paving, v3(T.x, floorY - 0.02, T.z), v3(topW - 0.1, 0.06, topL - 0.1), {}, 0);
    // Peristyle: 4 x 6 Doric columns, some broken, a few fallen.
    const colH = 5.0, rBase = 0.4, rTop = 0.32;
    const xs = [-3.45, -1.15, 1.15, 3.45], zs = [-6.4, -3.84, -1.28, 1.28, 3.84, 6.4];
    const standing = new Set<string>();
    const intact = (i: number, j: number) => (j >= 3 && (i === 0 || j === 5)) || (i === 3 && j === 5);
    const fallenDrums: { at: Vector3; yaw: number }[] = [];
    xs.forEach((x, i) =>
      zs.forEach((z, j) => {
        if (i > 0 && i < 3 && j > 0 && j < 5) return; // inside the colonnade: the cella
        const base = v3(T.x + x, floorY, T.z + z);
        const keep = intact(i, j);
        const heightFrac = keep ? 1 : [0.25, 0.55, 0.78, 0.12, 0.4][(i * 7 + j * 3) % 5];
        if (!keep && (i * 5 + j) % 7 === 3) {
          // Only the base drum stands; the rest lie on the floor.
          fallenDrums.push({ at: base, yaw: (i * 41 + j * 67) * D });
        }
        const h = colH * heightFrac;
        const prof: [number, number][] = [[rBase, 0], [rBase - (rBase - rTop) * heightFrac * 0.5, h * 0.5], [rBase - (rBase - rTop) * heightFrac, h]];
        kit.lathe(marble, base, prof, 40, {}, GROUP.solid, 20, true);
        if (keep) {
          // Capital: echinus and abacus.
          kit.lathe(marble, base.add(v3(0, colH, 0)), [[rTop, 0], [rTop * 1.32, 0.16], [rTop * 1.42, 0.26]], 24, {}, 0);
          kit.box(marble, base.add(v3(0, colH + 0.33, 0)), v3(rTop * 3.0, 0.14, rTop * 3.0));
          standing.add(`${i},${j}`);
        } else {
          // A broken top: a rough cap.
          kit.lathe(marble, base.add(v3(0, h, 0)), [[rTop + 0.02, 0], [rTop * 0.6, 0.12 + 0.1 * Math.sin(i + j)], [0.05, 0.2]], 12, { yaw: i + j }, 0);
        }
      }),
    );
    // Architrave and frieze over the standing north-west run.
    const archY = floorY + colH + 0.4 + 0.35;
    kit.box(marble, v3(T.x + xs[0], archY, T.z + (zs[3] + zs[5]) / 2), v3(0.95, 0.7, zs[5] - zs[3] + 1.0), {}, 0, 0.3);
    kit.box(marble, v3(T.x + (xs[0] + xs[3]) / 2, archY, T.z + zs[5]), v3(xs[3] - xs[0] + 1.0, 0.7, 0.95), {}, 0, 0.9);
    kit.box(marble, v3(T.x + (xs[0] + xs[3]) / 2, archY + 0.62, T.z + zs[5]), v3(xs[3] - xs[0] + 1.1, 0.55, 1.05), {}, 0, 1.7);
    // Fallen drums lying on the steps and the ground.
    const lying: [number, number, number, number][] = [[T.x + 6.4, T.z - 3.2, 18, 0.95], [T.x + 7.4, T.z - 1.4, 70, 0.9], [T.x - 6.6, T.z - 6.2, 120, 1.0], [T.x + 1.2, T.z - 9.6, 95, 0.85], [T.x - 3.6, T.z + 9.3, 30, 1.0]];
    for (const [x, z, yw, len] of lying) {
      const at = v3(x, ground(x, z) + rBase * 0.92, z);
      kit.lathe(marble, at, [[rBase * 0.96, -len / 2], [rBase, len / 2]], 32, { yaw: yw * D, pitch: 90 * D }, GROUP.solid, 20);
    }
    // The fallen pediment: a triangular slab broken on the south steps.
    {
      const w = 4.2, h = 1.1, d = 0.6;
      const pts = [[-w / 2, 0], [w / 2, 0], [0, h]];
      const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
      // Front and back faces, then the three edges.
      for (const side of [1, -1]) {
        const start = pos.length / 3;
        for (const [x, y] of pts) {
          pos.push(x, y, (side * d) / 2);
          nrm.push(0, 0, side);
          uv.push(x / 2, y / 2);
        }
        if (side > 0) idx.push(start, start + 2, start + 1);
        else idx.push(start, start + 1, start + 2);
      }
      for (let e = 0; e < 3; e++) {
        const [x0, y0] = pts[e], [x1, y1] = pts[(e + 1) % 3];
        const nx = y1 - y0, ny = -(x1 - x0);
        const l = Math.hypot(nx, ny);
        const start = pos.length / 3;
        pos.push(x0, y0, d / 2, x1, y1, d / 2, x1, y1, -d / 2, x0, y0, -d / 2);
        for (let k = 0; k < 4; k++) nrm.push(nx / l, ny / l, 0);
        uv.push(0, 0, l / 2, 0, l / 2, d / 2, 0, d / 2);
        idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
      }
      const at = v3(T.x - 2.8, ground(T.x - 2.8, T.z - 10.6) + 0.25, T.z - 10.6);
      kit.raw(marble, at, { yaw: 15 * D, pitch: -78 * D }, pos, nrm, uv, idx);
      kit.collide(GROUP.solid, { kind: "box", centre: at.add(v3(0, 0.3, 0)), size: v3(4.2, 0.8, 1.2), yaw: 15 * D });
    }
    // Cella: ashlar walls (ruined to uneven heights), doorway to the south.
    const cw = 4.6, cl = 9.2, wt = 0.55;
    const cz0 = T.z - cl / 2, cz1 = T.z + cl / 2;
    const wallRun = (x0: number, z0: number, x1: number, z1: number, heights: number[]) => {
      const n = heights.length;
      for (let k = 0; k < n; k++) {
        const ax = x0 + ((x1 - x0) * k) / n, az = z0 + ((z1 - z0) * k) / n;
        const bx = x0 + ((x1 - x0) * (k + 1)) / n, bz = z0 + ((z1 - z0) * (k + 1)) / n;
        const len = Math.hypot(bx - ax, bz - az);
        const yw = Math.atan2(bx - ax, bz - az);
        const hgt = heights[k];
        if (hgt <= 0) continue;
        kit.box(ashlar, v3((ax + bx) / 2, floorY + hgt / 2, (az + bz) / 2), v3(wt, hgt, len + (k < n - 1 ? 0.01 : wt)), { yaw: yw }, GROUP.solid, k * 1.3);
      }
    };
    wallRun(T.x - cw / 2, cz0, T.x - cw / 2, cz1, [1.2, 2.6, 3.4, 3.8, 3.1, 3.9]);
    wallRun(T.x + cw / 2, cz0, T.x + cw / 2, cz1, [0.6, 0.9, 2.2, 1.4, 2.9, 3.6]);
    wallRun(T.x - cw / 2, cz1, T.x + cw / 2, cz1, [3.6, 3.9, 3.2]);
    // South wall with the doorway (1.7 m wide).
    wallRun(T.x - cw / 2, cz0, T.x - 0.85, cz0, [2.4]);
    wallRun(T.x + 0.85, cz0, T.x + cw / 2, cz0, [1.3]);
    // Cella floor in marble paving.
    kit.box(marble, v3(T.x, floorY + 0.02, T.z), v3(cw - wt, 0.05, cl - wt), {}, 0, 2.1);
    // The inscribed stele inside the door, and the bronze owl on its pedestal at the back.
    const stele = v3(T.x - 1.25, floorY, cz0 + 1.35);
    kit.box(marble, stele.add(v3(0, 0.1, 0)), v3(0.95, 0.2, 0.42), { yaw: 15 * D }, GROUP.solid);
    kit.box(marble, stele.add(v3(0, 1.05, 0)), v3(0.78, 1.7, 0.16), { yaw: 15 * D }, GROUP.solid);
    const steleFace = paintedTexture("temple-stele", scene, 256, 512, (ctx, w, h) => carveText(ctx, w, h, ["ΑΘΗΝΑΙ", "ΓΛΑΥΚΩΠΙΔΙ", "", "ΤΑΝ ΓΛΑΥΚΑ", "ΑΝΕΘΗΚΕ", "ΝΑΥΤΑΣ", "ΣΩΘΕΙΣ"], "#e8e0d2"), false);
    owned.push(steleFace);
    const steleMat = plainMaterial("stele-face", scene, "#ffffff", 0.75);
    steleMat.albedoTexture = steleFace;
    owned.push(steleMat);
    const sf = v3(Math.sin(15 * D + Math.PI), 0, Math.cos(15 * D + Math.PI));
    kit.raw(steleMat, stele.add(v3(0, 1.05, 0)).add(sf.scale(0.085)), { yaw: 15 * D + Math.PI }, [-0.36, -0.8, 0, 0.36, -0.8, 0, 0.36, 0.8, 0, -0.36, 0.8, 0], [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], [1, 0, 0, 0, 0, 1, 1, 1], [0, 1, 2, 0, 2, 3]);
    anchors.set("temple.inscription", stele.add(sf.scale(0.9)).add(v3(0, 1.1, 0)));
    const ped = v3(T.x, floorY, cz1 - 1.6);
    kit.box(marble, ped.add(v3(0, 0.55, 0)), v3(0.8, 1.1, 0.8), {}, GROUP.solid);
    kit.box(marble, ped.add(v3(0, 1.16, 0)), v3(0.95, 0.12, 0.95), {}, 0);
    // The owl: a small bronze figure (lathe body, head, ear tufts), its own mesh so it can be taken.
    const owlKit = new Kit(scene);
    const owlAt = ped.add(v3(0, 1.22, 0));
    owlKit.lathe(bronze, owlAt, [[0.0, 0], [0.11, 0.02], [0.15, 0.12], [0.14, 0.24], [0.1, 0.32], [0.0, 0.34]], 16);
    owlKit.lathe(bronze, owlAt.add(v3(0, 0.33, 0)), [[0.0, 0], [0.1, 0.02], [0.11, 0.1], [0.08, 0.16], [0.0, 0.17]], 14);
    owlKit.box(bronze, owlAt.add(v3(0.06, 0.5, 0)), v3(0.03, 0.06, 0.03), { roll: -0.3 });
    owlKit.box(bronze, owlAt.add(v3(-0.06, 0.5, 0)), v3(0.03, 0.06, 0.03), { roll: 0.3 });
    const eyeGold = glowMaterial("owl-eyes", scene, new Color3(0.9, 0.7, 0.3), 0.6);
    owned.push(eyeGold);
    for (const sx of [-0.045, 0.045]) owlKit.lathe(eyeGold, owlAt.add(v3(sx, 0.44, -0.095)), [[0.0, 0], [0.028, 0.004], [0.0, 0.008]], 10, { pitch: -90 * D });
    const owlMeshes = owlKit.build("bronze-owl");
    owlMeshes.forEach(m => casters.push(m));
    pickups.set("temple.relic", owlMeshes);
    anchors.set("temple.relic", owlAt.add(v3(0, 0.25, -0.6)));
    // The altar before the steps, and the statue's remains (a marble bust on a plinth).
    const altar = v3(T.x + 1.0, 0, T.z - topL / 2 - 4.6);
    altar.y = ground(altar.x, altar.z);
    kit.box(ashlar, altar.add(v3(0, 0.5, 0)), v3(2.4, 1.0, 1.2), {}, GROUP.solid, 0.5);
    kit.box(marble, altar.add(v3(0, 1.06, 0)), v3(2.6, 0.14, 1.35), {}, 0);
    const plinth = v3(T.x + 1.4, floorY, cz1 - 3.6);
    kit.box(marble, plinth.add(v3(0, 0.45, 0)), v3(0.6, 0.9, 0.6), {}, GROUP.solid);
    const bust = input.props.get("bust");
    input.props.scatter("bust", [{ x: plinth.x, y: plinth.y + 0.9, z: plinth.z, yaw: Math.PI + 0.3, scale: 0.75 / Math.max(0.05, bust.height) }]).forEach(m => casters.push(m));
  }

  // ============================================================ The Watchtower
  {
    const C = v3(63, 0, -9);
    C.y = ground(C.x, C.z) - 0.3;
    const R = 3.5, H = 6.6;
    // Body: a slightly battered (tapering) drum of ashlar.
    kit.lathe(ashlar, C, [[R + 0.25, 0], [R + 0.05, 1.0], [R, H]], 36, {}, 0);
    kit.collide(GROUP.solid, { kind: "cylinder", base: C.clone(), height: H, radius: R + 0.1 });
    // A course band near the top, and the roof platform.
    kit.lathe(ashlar, C.add(v3(0, H - 0.05, 0)), [[R + 0.18, 0], [R + 0.18, 0.22]], 36, {}, 0);
    // Parapet: merlons with gaps, ruined on the south-west.
    const top = C.y + H + 0.22;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      if (k === 9 || k === 10) continue;
      const h = k === 8 || k === 11 ? 0.45 : 0.95;
      const at = v3(C.x + Math.cos(a) * (R - 0.15), top + h / 2, C.z + Math.sin(a) * (R - 0.15));
      kit.box(ashlar, at, v3(0.42, h, 1.05), { yaw: Math.PI / 2 - a }, GROUP.solid, k * 0.6);
    }
    // Stair round the outside: one turn, starting at the west door side, rising to the top.
    const stepsN = 27;
    const rise = (top - 0.05 - C.y - 0.25) / stepsN;
    const start = 200 * D;
    for (let k = 0; k < stepsN; k++) {
      const a = start - (k / stepsN) * Math.PI * 2 * 0.92;
      const rr = R + 0.62;
      const y = C.y + 0.25 + rise * (k + 1);
      const at = v3(C.x + Math.cos(a) * rr, y - 0.35, C.z + Math.sin(a) * rr);
      kit.box(ashlar, at, v3(1.3, 0.7, 0.95), { yaw: Math.PI / 2 - a }, GROUP.solid, k * 0.37);
    }
    // The last step lands on the platform through the gap in the parapet.
    const gapA = (9.5 / 16) * Math.PI * 2;
    kit.box(ashlar, v3(C.x + Math.cos(gapA) * (R - 0.4), top - 0.08, C.z + Math.sin(gapA) * (R - 0.4)), v3(1.4, 0.16, 1.6), { yaw: Math.PI / 2 - gapA }, GROUP.solid);
    // The beacon: a bronze bowl on three legs in the middle of the platform.
    const beacon = v3(C.x, top, C.z);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      kit.box(iron, beacon.add(v3(Math.cos(a) * 0.35, 0.45, Math.sin(a) * 0.35)), v3(0.07, 0.95, 0.07), { yaw: -a, roll: 0.25 });
    }
    kit.lathe(verdigris, beacon.add(v3(0, 0.85, 0)), [[0.12, 0], [0.5, 0.18], [0.62, 0.34], [0.58, 0.36]], 20, {}, GROUP.prop, 0, false);
    kit.lathe(ash, beacon.add(v3(0, 1.0, 0)), [[0.5, 0], [0.2, 0.1], [0, 0.12]], 12);
    anchors.set("watchtower.survey", beacon.add(v3(0, 1.1, -1.0)));
    flames.push(makeFlame(scene, "beacon", beacon.add(v3(0, 1.15, 0)), { lit: false, intensity: 14, range: 30, size: 1.7, particles: input.particles }, owned));
  }

  // ============================================================ The Sea Cave
  let cave: RegionBuild["cave"];
  {
    // Cave axis: from the mouth into the ridge along the cut.
    const mouth = v3(-68.2, 0, 9.6);
    const dx = -11, dz = 5;
    const L = Math.hypot(dx, dz);
    const ax = dx / L, az = dz / L; // into the cave
    const lx = az, lz = -ax; // lateral (to the right looking in)
    const yawIn = Math.atan2(ax, az);
    const floor = 1.4;
    const depth = 11.5, half = 6.2;
    const at = (s: number, l: number) => [mouth.x + ax * s + lx * l, mouth.z + az * s + lz * l] as const;
    // Roof slab: a displaced grid, ceiling 3.2-4.4 m above the floor, its top level with the ridge.
    const S = 16, Lc = 12;
    const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
    const ceil = (s: number, l: number) => floor + 3.9 - 0.9 * Math.pow(Math.abs(l) / half, 2) - 0.35 * smoothstep(0, depth, s) + noise.fbm(s * 0.45, l * 0.45, 3) * 0.55;
    // The top: a 1.3 m brow over the mouth that climbs into the ridge (so it reads as a rock
    // arch with sky above it, not a slab), meeting the canyon walls at their height further in.
    const roofTop = (s: number, l: number) => {
      const edge = Math.max(ground(at(s, -half - 1)[0], at(s, -half - 1)[1]), ground(at(s, half + 1)[0], at(s, half + 1)[1]));
      const brow = ceil(s, l) + 1.3;
      const k = smoothstep(0.2, 5, s);
      return Math.max(brow, brow + (edge + 0.3 - brow) * k) + noise.fbm(s * 0.3 + 9, l * 0.3, 3) * 0.5;
    };
    const lower: number[] = [];
    // Underside (seen from inside): normals down.
    for (let i = 0; i <= S; i++) {
      for (let j = 0; j <= Lc; j++) {
        const s = -0.6 + (i / S) * (depth + 1.2);
        const l = -half + (j / Lc) * half * 2;
        const [x, z] = at(s, l);
        const y = ceil(s, l);
        lower.push(y);
        pos.push(x, y, z);
        nrm.push(0, -1, 0);
        uv.push(s / 3, l / 3);
      }
    }
    const row = Lc + 1;
    for (let i = 0; i < S; i++) for (let j = 0; j < Lc; j++) {
      const a = i * row + j;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
    // Upper surface.
    const up0 = pos.length / 3;
    for (let i = 0; i <= S; i++) {
      for (let j = 0; j <= Lc; j++) {
        const s = -0.6 + (i / S) * (depth + 1.2);
        const l = -half + (j / Lc) * half * 2;
        const [x, z] = at(s, l);
        pos.push(x, roofTop(s, l), z);
        nrm.push(0, 1, 0);
        uv.push(s / 3, l / 3);
      }
    }
    for (let i = 0; i < S; i++) for (let j = 0; j < Lc; j++) {
      const a = up0 + i * row + j;
      idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
    // The lintel face over the mouth (s = -0.6), joining underside to top.
    const face0 = pos.length / 3;
    for (let j = 0; j <= Lc; j++) {
      const l = -half + (j / Lc) * half * 2;
      const [x, z] = at(-0.6, l);
      const lo = ceil(-0.6, l), hi = roofTop(-0.6, l);
      // Lean the face back a little at the top and roughen its line.
      const lean = 0.35 + noise.fbm(l * 0.6, 3.1, 2) * 0.25;
      pos.push(x, lo, z, x + ax * lean, hi, z + az * lean);
      nrm.push(-ax, 0, -az, -ax, 0, -az);
      uv.push(l / 3, lo / 3, l / 3, hi / 3);
    }
    for (let j = 0; j < Lc; j++) {
      const a = face0 + j * 2;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    const roof = new Mesh("cave-roof", scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.uvs = uv;
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, idx, normals);
    vd.normals = normals;
    vd.applyToMesh(roof);
    roof.material = roofRock;
    roof.receiveShadows = true;
    roof.isPickable = false;
    roof.freezeWorldMatrix();
    casters.push(roof);
    owned.push(roof);
    physics.addStaticMesh(roof, GROUP.solid);
    // Boulders at the mouth and inside (from the prop pack), hiding the seams.
    const rf1 = input.props.get("rock_face_01");
    const rf2 = input.props.get("rock_face_02");
    const big: Instance[] = [];
    const bigRf2: Instance[] = [];
    for (const [s, l, h, which] of [[-1.0, -half - 0.6, 6.5, 1], [-1.2, half + 0.4, 7.2, 2], [2.5, -half - 0.2, 5.0, 2], [6, half + 0.3, 5.5, 1], [depth + 0.6, 0, 6, 1]] as const) {
      const [x, z] = at(s, l);
      const model = which === 1 ? rf1 : rf2;
      (which === 1 ? big : bigRf2).push({ x, y: floor - 0.4, z, yaw: yawIn + (s + l) * 0.7, scale: h / Math.max(0.1, model.height) });
    }
    input.props.scatter("rock_face_01", big).forEach(m => casters.push(m));
    input.props.scatter("rock_face_02", bigRf2).forEach(m => casters.push(m));
    // Torches either side of the mouth.
    for (const side of [-1, 1]) {
      const [x, z] = at(0.4, side * 3.1);
      const base = v3(x, ground(x, z), z);
      kit.lathe(darkWood, base, [[0.05, 0], [0.04, 1.5]], 6, {}, GROUP.prop);
      kit.lathe(iron, base.add(v3(0, 1.45, 0)), [[0.05, 0], [0.13, 0.12], [0.14, 0.2]], 10, {}, 0, 0, false);
      flames.push(makeFlame(scene, `torch-${side}`, base.add(v3(0, 1.72, 0)), { lit: true, intensity: 2.6, range: 9, size: 0.45, particles: input.particles }, owned));
    }
    // The oil lamp on a ledge just inside.
    {
      const [x, z] = at(1.6, -2.6);
      const base = v3(x, ground(x, z), z);
      kit.box(caveRock, base.add(v3(0, 0.45, 0)), v3(1.1, 0.9, 0.7), { yaw: yawIn + 0.3 }, GROUP.solid, 0.5);
      const lampKit = new Kit(scene);
      const lampAt = base.add(v3(0, 0.92, 0));
      lampKit.lathe(terracotta, lampAt, [[0.0, 0], [0.07, 0.005], [0.085, 0.03], [0.05, 0.045], [0.02, 0.05]], 12, { yaw: yawIn });
      const lampMesh = lampKit.build("ledge-lamp");
      pickups.set("cave.lamp", lampMesh);
      anchors.set("cave.lamp", lampAt.add(v3(0, 0.25, 0)));
    }
    // Carvings on the back wall: a painted relief on a flat panel of rock.
    {
      const [x, z] = at(depth - 0.4, 0.6);
      const base = v3(x, floor + 0.2, z);
      const carve = paintedTexture("cave-carvings", scene, 512, 384, (ctx, w, h) => carvings(ctx, w, h), false);
      owned.push(carve);
      const carveMat = plainMaterial("carvings", scene, "#ffffff", 0.92);
      carveMat.albedoTexture = carve;
      owned.push(carveMat);
      kit.box(caveRock, base.add(v3(0, 1.1, 0)).add(v3(ax * 0.35, 0, az * 0.35)), v3(3.2, 2.6, 0.7), { yaw: yawIn }, GROUP.solid, 1.3);
      kit.raw(carveMat, base.add(v3(0, 1.2, 0)).add(v3(-ax * 0.02, 0, -az * 0.02)), { yaw: yawIn + Math.PI }, [-1.3, -0.95, 0, 1.3, -0.95, 0, 1.3, 0.95, 0, -1.3, 0.95, 0], [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], [1, 0, 0, 0, 0, 1, 1, 1], [0, 1, 2, 0, 2, 3]);
      anchors.set("cave.carvings", base.add(v3(0, 1.2, 0)).add(v3(-ax * 1.3, 0, -az * 1.3)));
    }
    // The Mariner's Token: on a low ledge in the darkest corner.
    {
      const [x, z] = at(depth - 2.2, -4.3);
      const base = v3(x, ground(x, z), z);
      kit.box(caveRock, base.add(v3(0, 0.25, 0)), v3(0.9, 0.5, 0.8), { yaw: yawIn - 0.4 }, GROUP.solid, 2.2);
      const tokenKit = new Kit(scene);
      tokenKit.lathe(bronze, base.add(v3(0, 0.51, 0)), [[0.0, 0], [0.07, 0.0], [0.07, 0.012], [0.0, 0.012]], 18);
      const token = tokenKit.build("mariners-token");
      const glint = glowMaterial("token-glint", scene, new Color3(1.0, 0.8, 0.45), 0.35);
      owned.push(glint);
      pickups.set("cave.token", token);
      anchors.set("cave.token", base.add(v3(0, 0.7, 0)));
    }
    // The cave's darkness volume.
    const centre = v3(mouth.x + ax * depth * 0.52, floor + 2, mouth.z + az * depth * 0.52);
    cave = { centre, half: v3(half - 0.4, 2.6, depth * 0.52), yaw: yawIn };
    shading.cave = { centre: [centre.x, centre.y, centre.z], half: [half - 0.4, 2.6, depth * 0.52], yaw: yawIn, strength: 0.94 };
    // Drips and dust in the dark.
    if (input.particles > 0) {
      const drips = new ParticleSystem("cave-drips", Math.round(60 * input.particles), scene);
      drips.particleTexture = dotTexture(scene, owned);
      drips.emitter = centre.add(v3(0, 1.6, 0));
      drips.minEmitBox = v3(-3, 0, -3);
      drips.maxEmitBox = v3(3, 0, 3);
      drips.color1 = new Color4(0.7, 0.8, 0.85, 0.7);
      drips.color2 = new Color4(0.6, 0.7, 0.8, 0.5);
      drips.colorDead = new Color4(0.6, 0.7, 0.8, 0);
      drips.minSize = 0.02;
      drips.maxSize = 0.035;
      drips.minLifeTime = 0.7;
      drips.maxLifeTime = 0.9;
      drips.emitRate = 4 * input.particles;
      drips.gravity = v3(0, -9.8, 0);
      drips.direction1 = v3(0, -0.2, 0);
      drips.direction2 = v3(0, -0.4, 0);
      drips.minEmitPower = 0.1;
      drips.maxEmitPower = 0.2;
      drips.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      drips.start();
      ambient.push(drips);
      owned.push(drips);
    }
  }

  // ============================================================ Vegetation and rocks
  const avoid: { x: number; z: number; r: number }[] = [
    { x: 4.5, z: -77.5, r: 9 }, { x: -3, z: -72, r: 5 }, // wreck, sail
    { x: 22, z: 34, r: 13 }, { x: 23, z: 24, r: 4 }, // temple, altar
    { x: 63, z: -9, r: 7 }, // tower
    { x: -29.5, z: -12.5, r: 3 }, // shrine
    { x: -73, z: 11.8, r: 9 }, // cave
  ];
  const clear = (x: number, z: number, pad = 0) => avoid.every(a => Math.hypot(x - a.x, z - a.z) > a.r + pad);
  const sample = (count: number, accept: (x: number, z: number) => number, minGap: number, make: (x: number, z: number) => Instance | null, area = 92) => {
    const out: Instance[] = [];
    let tries = count * 30;
    while (out.length < count && tries-- > 0) {
      const x = (random() * 2 - 1) * area;
      const z = (random() * 2 - 1) * area;
      if (random() > accept(x, z)) continue;
      if (minGap > 0 && out.some(o => (o.x - x) ** 2 + (o.z - z) ** 2 < minGap * minGap)) continue;
      const inst = make(x, z);
      if (inst) out.push(inst);
    }
    return out;
  };
  const meadow = (x: number, z: number) => {
    const w = field.weightsAt(x, z);
    return w[1];
  };
  const dry = (x: number, z: number) => ground(x, z) > 0.9;
  const slope = (x: number, z: number) => field.slopeAt(x, z);

  // Olives (TwistedTree, retinted silver-green): the grove plus strays on the meadows.
  const twisted = ["TwistedTree_1", "TwistedTree_2", "TwistedTree_3", "TwistedTree_4", "TwistedTree_5"];
  const olivesWild = sample(26, (x, z) => (dry(x, z) && clear(x, z, 2) && field.pathinessAt(x, z) < 0.1 && slope(x, z) < 0.5 ? meadow(x, z) : 0), 7, (x, z) => ({ x, y: ground(x, z) - 0.1, z, yaw: random() * 6.28, scale: 0.8 + random() * 0.5 }));
  const allOlives = [...olives, ...olivesWild];
  const treeHeight = 5.2;
  twisted.forEach((name, k) => {
    const model = input.nature.get(name);
    const list = allOlives.filter((_, i) => i % twisted.length === k).map(o => ({ ...o, scale: (o.scale * treeHeight) / Math.max(0.1, model.height) }));
    input.nature.scatter(name, list).forEach(m => casters.push(m));
    for (const o of list) kit.collide(GROUP.prop, { kind: "cylinder", base: v3(o.x, o.y, o.z), height: 2.4, radius: 0.28 });
  });
  // Cypresses (Pine_5 drawn tall and narrow) beside the temple road and on the heights; pines on the ridges.
  const cypressModel = input.nature.get("Pine_5");
  const cypresses: Instance[] = [];
  for (const [x, z] of [[8, 11], [4, 15], [13, 17], [-6, 1], [-10, -3], [30, 22], [34, 28], [12, 44], [48, 14], [52, 4], [-50, -8], [-60, 18], [40, 46]] as const) {
    if (!clear(x, z, 1)) continue;
    cypresses.push({ x, y: ground(x, z) - 0.2, z, yaw: random() * 6.28, scale: 7.5 / Math.max(0.1, cypressModel.height), stretch: 1.0 });
  }
  const pineModel = input.nature.get("Pine_3");
  const pines = sample(12, (x, z) => (dry(x, z) && clear(x, z, 3) && field.pathinessAt(x, z) < 0.1 && ground(x, z) > 7 && slope(x, z) < 0.75 ? 0.7 : 0), 6, (x, z) => ({ x, y: ground(x, z) - 0.2, z, yaw: random() * 6.28, scale: (6 + random() * 3) / Math.max(0.1, pineModel.height) }));
  const narrow = (list: Instance[], model: { height: number }) => list.map(c => ({ ...c, scale: c.scale * 0.55, stretch: 1 / 0.55 }));
  input.nature.scatter("Pine_5", narrow(cypresses, cypressModel)).forEach(m => casters.push(m));
  input.nature.scatter("Pine_3", pines).forEach(m => casters.push(m));
  for (const t of [...cypresses, ...pines]) kit.collide(GROUP.prop, { kind: "cylinder", base: v3(t.x, t.y, t.z), height: 3, radius: 0.3 });
  // Bushes and shrubs.
  const bushes = sample(150, (x, z) => (dry(x, z) && clear(x, z, 1) && field.pathinessAt(x, z) < 0.2 && slope(x, z) < 0.9 ? 0.25 + meadow(x, z) * 0.6 : 0), 2.5, (x, z) => ({ x, y: ground(x, z) - 0.05, z, yaw: random() * 6.28, scale: 0.7 + random() * 0.7 }));
  const bushModel = input.nature.get("Bush_Common");
  input.nature.scatter("Bush_Common", bushes.filter((_, i) => i % 3 !== 0).map(b => ({ ...b, scale: (b.scale * 1.1) / Math.max(0.1, bushModel.height) }))).forEach(m => casters.push(m));
  input.nature.scatter("Bush_Common_Flowers", bushes.filter((_, i) => i % 3 === 0).map(b => ({ ...b, scale: (b.scale * 1.0) / Math.max(0.1, bushModel.height) }))).forEach(m => casters.push(m));
  const sorrel = input.props.get("sorrel");
  input.props.scatter("sorrel", sample(40, (x, z) => (dry(x, z) && clear(x, z) && meadow(x, z) > 0.4 ? 0.6 : 0), 3, (x, z) => ({ x, y: ground(x, z), z, yaw: random() * 6.28, scale: (0.6 + random() * 0.4) / Math.max(0.05, sorrel.height) })));
  // Ferns in the shade of the grove and at the cave mouth.
  const fern = input.nature.get("Fern_1");
  input.nature.scatter("Fern_1", sample(60, (x, z) => (dry(x, z) && clear(x, z) && (Math.hypot(x + 34, z + 18) < 24 || Math.hypot(x + 66, z - 8) < 10) ? 0.8 : 0), 1.5, (x, z) => ({ x, y: ground(x, z), z, yaw: random() * 6.28, scale: (0.5 + random() * 0.4) / Math.max(0.05, fern.height) })), { range: input.grassDistance });
  // Grass and flowers: dense, near the camera only.
  const grassCount = Math.round(5200 * input.grass);
  const grassNames = ["Grass_Wispy_Short", "Grass_Wispy_Tall", "Grass_Common_Short", "Grass_Common_Tall"];
  const grass = sample(grassCount, (x, z) => (dry(x, z) && clear(x, z) && slope(x, z) < 1.1 ? Math.max(0, meadow(x, z) - field.pathinessAt(x, z)) : 0), 0, (x, z) => ({ x, y: ground(x, z) - 0.03, z, yaw: random() * 6.28, scale: 0.7 + random() * 0.6 }));
  grassNames.forEach((name, k) => {
    const model = input.nature.get(name);
    const h = k % 2 === 0 ? 0.35 : 0.6;
    input.nature.scatter(name, grass.filter((_, i) => i % 4 === k).map(g => ({ ...g, scale: (g.scale * h) / Math.max(0.05, model.height) })), { range: input.grassDistance });
  });
  const flowers = sample(Math.round(700 * input.grass), (x, z) => (dry(x, z) && clear(x, z) ? meadow(x, z) * 0.8 : 0), 0, (x, z) => ({ x, y: ground(x, z) - 0.02, z, yaw: random() * 6.28, scale: 0.7 + random() * 0.5 }));
  ["Flower_3_Group", "Flower_4_Group", "Clover_1", "Plant_1"].forEach((name, k) => {
    const model = input.nature.get(name);
    input.nature.scatter(name, flowers.filter((_, i) => i % 4 === k).map(g => ({ ...g, scale: (g.scale * 0.35) / Math.max(0.05, model.height) })), { range: input.grassDistance });
  });
  // Rocks: boulders on the shore and the heights, pebbles on the beaches, stepping stones on the paths.
  const rockNames = ["Rock_Medium_1", "Rock_Medium_2", "Rock_Medium_3"];
  const rocks = sample(70, (x, z) => {
    const h = ground(x, z);
    if (!clear(x, z, 1) || field.pathinessAt(x, z) > 0.1) return 0;
    const shore = h > -0.4 && h < 1.6 && field.layerAt(x, z) === "rock" ? 0.9 : 0;
    const high = slope(x, z) > 0.55 && h > 3 ? 0.6 : 0;
    return Math.max(shore, high);
  }, 3, (x, z) => ({ x, y: ground(x, z) - 0.25, z, yaw: random() * 6.28, scale: 0.6 + random() * 1.4, tilt: (random() - 0.5) * 0.4 }));
  rockNames.forEach((name, k) => {
    const model = input.nature.get(name);
    const list = rocks.filter((_, i) => i % 3 === k).map(r => ({ ...r, scale: (r.scale * 1.2) / Math.max(0.05, model.height) }));
    input.nature.scatter(name, list).forEach(m => casters.push(m));
    for (const r of list) {
      const size = r.scale * model.height;
      if (size > 0.7) kit.collide(GROUP.solid, { kind: "cylinder", base: v3(r.x, r.y, r.z), height: size * 0.9, radius: size * 0.45 });
    }
  });
  const pebbles = sample(220, (x, z) => (field.layerAt(x, z) === "sand" || field.layerAt(x, z) === "rock") && ground(x, z) > -0.2 && clear(x, z) ? 0.5 : 0, 0.8, (x, z) => ({ x, y: ground(x, z) - 0.02, z, yaw: random() * 6.28, scale: 0.6 + random() * 0.9 }));
  ["Pebble_Round_1", "Pebble_Round_2", "Pebble_Round_3", "Pebble_Round_4", "Pebble_Round_5"].forEach((name, k) => {
    const model = input.nature.get(name);
    input.nature.scatter(name, pebbles.filter((_, i) => i % 5 === k).map(p => ({ ...p, scale: (p.scale * 0.18) / Math.max(0.02, model.height) })), { range: input.grassDistance * 1.4 });
  });
  // Driftwood on the beaches.
  const drift = input.props.get("driftwood");
  input.props.scatter("driftwood", sample(10, (x, z) => (field.layerAt(x, z) === "sand" && ground(x, z) > 0.3 && ground(x, z) < 1.4 && clear(x, z) ? 1 : 0), 4, (x, z) => ({ x, y: ground(x, z) - 0.05, z, yaw: random() * 6.28, scale: (0.35 + random() * 0.25) / Math.max(0.05, drift.height) }))).forEach(m => casters.push(m));
  // Larger Poly Haven rocks along the eastern ridge and the sea stacks.
  const r07 = input.props.get("rock_07");
  input.props.scatter("rock_07", sample(14, (x, z) => (ground(x, z) > 2 && slope(x, z) > 0.6 && clear(x, z, 2) && field.pathinessAt(x, z) < 0.05 ? 1 : 0), 8, (x, z) => ({ x, y: ground(x, z) - 0.5, z, yaw: random() * 6.28, scale: (2.2 + random() * 1.6) / Math.max(0.05, r07.height) }))).forEach(m => casters.push(m));

  // ---------------------------------------------------------------- materials of the packs
  // The shrubs share the olive's leaf cards: give them their own darker scrub green (mastic, myrtle).
  for (const name of ["Bush_Common", "Bush_Common_Flowers"]) {
    for (const mesh of input.nature.get(name).meshes) {
      const m = mesh.material as PBRMaterial | null;
      if (!m || !/leaves_twisted/i.test(m.name)) continue;
      const scrub = m.clone(`${m.name}-scrub`) as PBRMaterial;
      scrub.albedoColor = new Color3(0.1, 0.16, 0.055);
      (scrub as unknown as { _owTuned?: boolean })._owTuned = true;
      const plugin = worldPlugin(scrub);
      plugin?.setSurface("wind");
      if (plugin) plugin.sway = 0.2;
      mesh.material = scrub;
      owned.push(scrub);
    }
  }
  for (const lib of [input.nature, input.props]) {
    for (const model of lib.models.values()) {
      for (const mesh of model.meshes) {
        const m = mesh.material as PBRMaterial | null;
        if (!m || (m as unknown as { _owTuned?: boolean })._owTuned) continue;
        (m as unknown as { _owTuned?: boolean })._owTuned = true;
        const n = m.name.toLowerCase();
        const plugin = worldPlugin(m);
        if (/leaves_twisted/.test(n)) {
          // Olive: silvery grey-green (linear), on the leaves' grey detail map.
          m.albedoColor = new Color3(0.4, 0.46, 0.3);
          plugin?.setSurface("wind");
          if (plugin) plugin.sway = 0.025;
        } else if (/leaves_pine/.test(n)) {
          m.albedoColor = new Color3(0.42, 0.55, 0.36);
          plugin?.setSurface("wind");
          if (plugin) plugin.sway = 0.05;
        } else if (/leaves|flowers|grass|fern|sorrel/.test(n)) {
          plugin?.setSurface("wind");
          // The wind offset uses the model's own height (before the instance's scale), so small plants get small values.
          if (plugin) plugin.sway = /grass/.test(n) ? 0.22 : 0.15;
          if (/grass/.test(n)) m.albedoColor = new Color3(0.86, 0.9, 0.62);
        } else if (/bark/.test(n)) {
          m.albedoColor = new Color3(0.78, 0.72, 0.66);
        } else if (/rock_face|rock_07|rock_09/.test(n)) {
          // Poly Haven's rock scans are darker than this island's sunlit limestone.
          m.albedoColor = new Color3(1.9, 1.75, 1.5);
        } else if (/^rocks$|pathrocks/.test(n)) {
          // The kit's stylised rocks are green-grey: warm them toward the limestone.
          m.albedoColor = new Color3(2.6, 2.0, 2.1);
        }
        m.environmentIntensity = 0.85;
      }
    }
  }

  // ---------------------------------------------------------------- the passage to Ithaca
  // A fishing boat drawn up on the sand west of the wreck: it is there once the
  // shore's objective is done (the travel prompt opens with it).
  const passage: Mesh[] = [];
  {
    const boatKit = new Kit(scene);
    const x = -16, z = -85.5;
    const hullMat = plainMaterial("passage-hull", scene, "#3a2c20", 0.7);
    hullMat.backFaceCulling = false;
    const deckMat = plainMaterial("passage-deck", scene, "#8a6a48", 0.8);
    const woodMat = plainMaterial("passage-wood", scene, "#6f5236", 0.8);
    const sailMat = plainMaterial("passage-sail", scene, "#e6dcc4", 0.9);
    sailMat.backFaceCulling = false;
    const ropeMat = plainMaterial("passage-rope", scene, "#8c7650", 0.95);
    owned.push(hullMat, deckMat, woodMat, sailMat, ropeMat);
    merchantShip(boatKit, { hull: hullMat, deck: deckMat, wood: woodMat, linen: sailMat, rope: ropeMat }, new Vector3(x, field.heightAt(x, z) + 0.35, z), Math.PI - 0.25, 7.5, 2.6, true);
    // A plank down to the sand and a coil of rope.
    boatKit.box(woodMat, new Vector3(x + 1.6, field.heightAt(x + 1.6, z + 0.4) + 0.45, z + 0.4), new Vector3(1.8, 0.06, 0.5), { roll: -0.35, yaw: -0.25 });
    for (const m of boatKit.build("passage-boat")) {
      m.setEnabled(false);
      passage.push(m);
      casters.push(m);
      owned.push(m);
    }
  }

  // ---------------------------------------------------------------- finish
  const meshes = kit.build("forgotten-shore");
  for (const m of meshes) casters.push(m);
  for (const [group, parts] of kit.colliders) physics.addCompound(`shore-${group}`, parts, group);
  for (const m of meshes) owned.push(m);

  return {
    anchors,
    casters,
    flames,
    pickups,
    navParts: [...kit.colliders.values()].flat(),
    cave: cave!,
    ambient,
    surfaces: [{ x: 4.5, z: -77.5, r: 6.5, surface: "wood" }],
    onProgress(complete) {
      for (const m of passage) m.setEnabled(complete);
    },
    dispose() {
      for (const f of flames) {
        f.light.dispose();
        f.particles?.dispose();
        f.core.dispose();
      }
      for (const o of owned) o.dispose();
      for (const list of pickups.values()) for (const m of list) m.dispose();
    },
  };
}

// ---------------------------------------------------------------- helpers

let dot: Texture | null = null;
/** A soft round particle, made in memory (nothing to download). */
export function dotTexture(scene: Scene, owned: { dispose(): void }[]) {
  if (dot && dot.getScene() === scene) return dot;
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
      const a = Math.max(0, 1 - d);
      const k = (y * n + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(255 * a * a);
    }
  }
  dot = RawTexture.CreateRGBATexture(data, n, n, scene, true, false, Texture.BILINEAR_SAMPLINGMODE, Engine.TEXTURETYPE_UNSIGNED_BYTE);
  owned.push(dot);
  return dot;
}

export function makeFlame(scene: Scene, id: string, at: Vector3, o: { lit: boolean; intensity: number; range: number; size: number; particles: number }, owned: { dispose(): void }[]): Flame {
  const light = new PointLight(`${id}-light`, at.add(new Vector3(0, 0.15, 0)), scene);
  light.diffuse = new Color3(1.0, 0.62, 0.3);
  light.specular = new Color3(0.8, 0.5, 0.25);
  light.range = o.range;
  light.intensity = 0;
  const coreMat = glowMaterial(`${id}-core`, scene, new Color3(1.0, 0.58, 0.18), 5);
  coreMat.alpha = 0.85;
  owned.push(coreMat);
  const core = new Mesh(`${id}-core`, scene);
  const vd = VertexData.CreateSphere({ diameter: 1, segments: 6 });
  vd.applyToMesh(core);
  core.scaling.set(o.size * 0.35, o.size * 0.7, o.size * 0.35);
  core.position.copyFrom(at);
  core.material = coreMat;
  core.isPickable = false;
  let particles: ParticleSystem | null = null;
  if (o.particles > 0) {
    particles = new ParticleSystem(`${id}-fire`, Math.round(140 * o.particles * Math.max(0.5, o.size)), scene);
    particles.particleTexture = dotTexture(scene, owned);
    particles.emitter = at.clone();
    particles.minEmitBox = new Vector3(-0.08 * o.size, 0, -0.08 * o.size);
    particles.maxEmitBox = new Vector3(0.08 * o.size, 0, 0.08 * o.size);
    particles.color1 = new Color4(1.0, 0.7, 0.25, 0.9);
    particles.color2 = new Color4(1.0, 0.45, 0.12, 0.8);
    particles.colorDead = new Color4(0.25, 0.12, 0.06, 0);
    particles.minSize = 0.12 * o.size;
    particles.maxSize = 0.32 * o.size;
    particles.minLifeTime = 0.25;
    particles.maxLifeTime = 0.6;
    particles.emitRate = 60 * o.particles * o.size;
    particles.blendMode = ParticleSystem.BLENDMODE_ADD;
    particles.gravity = new Vector3(0, 1.8, 0);
    particles.direction1 = new Vector3(-0.15, 1, -0.15);
    particles.direction2 = new Vector3(0.15, 1.4, 0.15);
    particles.minEmitPower = 0.3;
    particles.maxEmitPower = 0.8;
    particles.updateSpeed = 1 / 60;
  }
  return { id, position: at, light, particles, core, lit: o.lit, level: o.lit ? 1 : 0, intensity: o.intensity, phase: at.x * 1.7 + at.z };
}

/** Letters cut into marble: shadowed strokes with a light lip. */
export function carveText(ctx: CanvasRenderingContext2D, w: number, h: number, lines: string[], stone: string) {
  ctx.fillStyle = stone;
  ctx.fillRect(0, 0, w, h);
  // Weathering.
  for (let i = 0; i < 900; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 12345.678) % 1;
    ctx.fillStyle = `rgba(90,80,70,${0.03 + ((i * 7) % 5) * 0.01})`;
    ctx.fillRect(Math.abs(x) * w, Math.abs(y) * h, 2 + (i % 3), 1 + (i % 2));
  }
  const size = Math.round(w / 8.4);
  ctx.font = `600 ${size}px "Cinzel Variable", "Cinzel", Georgia, serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const top = h * 0.16;
  const gap = (h * 0.72) / Math.max(1, lines.length);
  lines.forEach((line, i) => {
    const y = top + gap * (i + 0.5);
    ctx.fillStyle = "rgba(255,250,240,0.55)";
    ctx.fillText(line, w / 2 + 1.5, y + 1.5);
    ctx.fillStyle = "rgba(70,58,46,0.9)";
    ctx.fillText(line, w / 2, y);
  });
}

/** The cave relief: a ship with its eye, waves, an owl, a spiral (light scratches on transparent ground). */
function carvings(ctx: CanvasRenderingContext2D, w: number, h: number) {
  // The smoothed rock the figures are scratched into (close to the cave rock's tone).
  ctx.fillStyle = "#6e5a48";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    const x = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1) * w;
    const y = Math.abs((Math.sin(i * 78.233) * 12345.678) % 1) * h;
    const d = (i * 37) % 9;
    ctx.fillStyle = d < 4 ? `rgba(40,30,22,${0.05 + d * 0.02})` : `rgba(150,128,104,${0.04 + (d - 4) * 0.015})`;
    ctx.fillRect(x, y, 2 + (i % 4), 1 + (i % 3));
  }
  // Soften the panel's edge into the rock.
  const edge = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.62);
  edge.addColorStop(0, "rgba(0,0,0,0)");
  edge.addColorStop(1, "rgba(52,40,30,0.55)");
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const stroke = (width: number, alpha: number) => {
    ctx.strokeStyle = `rgba(232,220,196,${alpha})`;
    ctx.lineWidth = width;
  };
  // Waves.
  stroke(5, 0.75);
  for (let row = 0; row < 3; row++) {
    ctx.beginPath();
    for (let x = 30; x < w - 30; x += 6) {
      const y = h * 0.72 + row * 22 + Math.sin((x / w) * Math.PI * 8 + row) * 8;
      if (x === 30) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Ship: hull, mast, sail, oars, eye.
  stroke(6, 0.85);
  ctx.beginPath();
  ctx.moveTo(110, h * 0.6);
  ctx.quadraticCurveTo(w * 0.42, h * 0.75, w * 0.72, h * 0.6);
  ctx.lineTo(w * 0.78, h * 0.5);
  ctx.moveTo(110, h * 0.6);
  ctx.lineTo(96, h * 0.52);
  ctx.moveTo(w * 0.42, h * 0.66);
  ctx.lineTo(w * 0.42, h * 0.18);
  ctx.moveTo(w * 0.28, h * 0.22);
  ctx.lineTo(w * 0.56, h * 0.22);
  ctx.moveTo(w * 0.3, h * 0.22);
  ctx.quadraticCurveTo(w * 0.42, h * 0.42, w * 0.55, h * 0.22);
  ctx.stroke();
  stroke(3, 0.7);
  for (let k = 0; k < 6; k++) {
    ctx.beginPath();
    ctx.moveTo(w * (0.28 + k * 0.06), h * 0.66);
    ctx.lineTo(w * (0.25 + k * 0.06), h * 0.78);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(w * 0.7, h * 0.58, 8, 0, Math.PI * 2);
  ctx.stroke();
  // Owl.
  stroke(5, 0.8);
  ctx.beginPath();
  ctx.ellipse(w * 0.86, h * 0.3, 26, 36, 0, 0, Math.PI * 2);
  ctx.moveTo(w * 0.86 - 10, h * 0.25);
  ctx.arc(w * 0.86 - 10, h * 0.25, 7, 0, Math.PI * 2);
  ctx.moveTo(w * 0.86 + 17, h * 0.25);
  ctx.arc(w * 0.86 + 10, h * 0.25, 7, 0, Math.PI * 2);
  ctx.stroke();
  // Spiral (the way home).
  stroke(4, 0.7);
  ctx.beginPath();
  for (let t = 0; t < 18; t += 0.1) {
    const r = 3 + t * 2.4;
    const x = w * 0.12 + Math.cos(t) * r;
    const y = h * 0.26 + Math.sin(t) * r;
    if (t === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}
