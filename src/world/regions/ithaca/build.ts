// The Harbor of Ithaca, raised on its terraces at load time. Seeded: the same
// town every visit. Architecture is merged per material by the Kit (a whole
// district is a handful of draw calls) and leaves simple colliders behind;
// props are thin instances from the Ithaca pack (Poly Haven, CC0).
//
//  - The Grand Harbor: a sandstone quay with bollards, stairs to the water and
//    bronze lanterns; the stone mole and two wooden piers; merchant ships and
//    fishing boats; cargo, nets drying, the memorial to the missing.
//  - The Central Agora: paved square, a stoa with the voyage mural, stalls under
//    dyed awnings, the lion fountain, the broken statue, benches and olives.
//  - The Wandering Sailor: a tavern with a real interior (hearth, counter,
//    tables, amphorae, lamps) and a vine-shaded terrace.
//  - The Shipyard: a hull in frame on the slipway, scaffolding, shear-legs,
//    timber, workbenches, a pitch cauldron.
//  - The Training Grounds: sand, hurdles, a platform, gates, targets, racks.
//  - The Temple of Athena: a Doric hexastyle temple on its stepped base, the
//    goddess inside, braziers, banners, the frieze stele and a votive shrine.
//  - Terraced houses: limewashed walls, blue and green shutters, flat and
//    tiled roofs, bougainvillea, planters, washing lines.

import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Material } from "@babylonjs/core/Materials/material";
import "@babylonjs/core/Particles/particleSystemComponent";
import { Kit } from "../../../engine/world/environment/kit.ts";
import type { Instance, ModelLibrary } from "../../../engine/world/environment/model-library.ts";
import { rng, smoothstep } from "../../../engine/world/environment/terrain-field.ts";
import { setMaterial, plainMaterial, glowMaterial, paintedTexture } from "../../../engine/world/environment/world-materials.ts";
import { worldPlugin, shading } from "../../../engine/world/environment/world-material-plugin.ts";
import { GROUP, type ColliderPart } from "../../../engine/world/physics/physics-manager.ts";
import type { FootSurface } from "../../types.ts";
import { makeFlame, dotTexture, carveText, type BuildInputs, type Flame, type RegionBuild } from "../forgotten-shore/build.ts";
import { LAYOUT, QUAY_Y, AGORA_Y, TEMPLE_Y, type Flight } from "./region.ts";
import { PlayerShip, merchantShip } from "./ship-model.ts";

export const ITHACA_TEXTURE_SETS = ["marble", "ashlar", "paving", "planks", "linen", "plaster", "roof-tiles", "quay", "deck"] as const;

/** Where townspeople stand, sit and work (the NPC system reads these). */
export type Spot = { x: number; y: number; z: number; yaw: number };

export type IthacaBuild = RegionBuild & {
  ship: PlayerShip;
  spots: Map<string, Spot>;
  /** Every collider part in world space (the navigation mesh is built from these and the terrain). */
  navParts: ColliderPart[];
  /** Training ground: the marker platform top, the hurdle line, the sprint gates. */
  training: { marker: Vector3; hurdle: { a: Vector3; b: Vector3; height: number }; gates: Vector3[] };
  /** Footprints of buildings (for the map and keeping people out of walls). */
  footprints: { x: number; z: number; w: number; d: number; yaw: number; kind: "house" | "public" | "temple" | "wood" }[];
};

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);
const D = Math.PI / 180;

export function buildIthaca(input: BuildInputs): IthacaBuild {
  const { scene, field, physics, textures } = input;
  const kit = new Kit(scene);
  const anchors = new Map<string, Vector3>();
  const casters: Mesh[] = [];
  const flames: Flame[] = [];
  const pickups = new Map<string, Mesh[]>();
  const ambient: ParticleSystem[] = [];
  const owned: { dispose(): void }[] = [];
  const spots = new Map<string, Spot>();
  const footprints: IthacaBuild["footprints"] = [];
  const random = rng(input.region.terrain.seed * 13 + 5);
  const g = (x: number, z: number) => field.heightAt(x, z);
  const pack = input.libraries?.["model.ithaca-props"];
  if (!pack) throw new Error("The Saltspire prop pack was not loaded");
  // No sea cave here: the shared shading must not darken anything.
  shading.cave = { centre: [0, -100, 0], half: [1, 1, 1], yaw: 0, strength: 0 };
  const set = (name: string) => {
    const t = textures[name];
    if (!t) throw new Error(`Texture set ${name} was not loaded`);
    return t;
  };

  // ---------------------------------------------------------------- materials
  const plaster = setMaterial("plaster", scene, set("plaster"), { tint: new Color3(1.1, 1.07, 1.0), bump: 0.7 });
  const plasterWarm = setMaterial("plaster-warm", scene, set("plaster"), { tint: new Color3(1.18, 0.98, 0.74), bump: 0.7 });
  const plasterRose = setMaterial("plaster-rose", scene, set("plaster"), { tint: new Color3(1.16, 0.88, 0.78), bump: 0.7 });
  const roof = setMaterial("roof-tiles", scene, set("roof-tiles"), { tint: new Color3(1.08, 0.94, 0.86) });
  roof.backFaceCulling = false;
  const quay = setMaterial("quay", scene, set("quay"), { tint: new Color3(1.18, 1.08, 0.92) });
  const ashlar = setMaterial("ashlar", scene, set("ashlar"), { tint: new Color3(1.14, 1.04, 0.88) });
  const marble = setMaterial("marble", scene, set("marble"), { tint: new Color3(1.0, 0.97, 0.92), bump: 0.8 });
  const paving = setMaterial("paving", scene, set("paving"), { tint: new Color3(1.08, 1.02, 0.92) });
  const deck = setMaterial("deck", scene, set("deck"), { tint: new Color3(1.3, 1.15, 0.96) });
  const planks = setMaterial("planks", scene, set("planks"), { tint: new Color3(1.6, 1.42, 1.2) });
  const cloth = (name: string, tint: Color3) => {
    const m = setMaterial(name, scene, set("linen"), { tint });
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
    return m;
  };
  // The source fabric is dyed blue; per-channel gains make undyed linen and the town's dyes.
  const linen = cloth("linen", new Color3(2.3, 1.5, 0.78));
  const crimson = cloth("cloth-crimson", new Color3(2.0, 0.42, 0.32));
  const navy = cloth("cloth-navy", new Color3(0.42, 0.52, 0.95));
  const saffron = cloth("cloth-saffron", new Color3(2.6, 1.45, 0.32));
  const teal = cloth("cloth-teal", new Color3(0.4, 1.0, 0.95));
  const wood = plainMaterial("wood", scene, "#7a5a3c", 0.78);
  const darkWood = plainMaterial("dark-wood", scene, "#4a3424", 0.75);
  const hull = plainMaterial("hull-pitch", scene, "#231d18", 0.62);
  hull.backFaceCulling = false;
  hull.twoSidedLighting = true;
  const bronze = plainMaterial("bronze", scene, "#b07a3e", 0.34, 1);
  const oldBronze = plainMaterial("old-bronze", scene, "#7f8f6a", 0.55, 0.85);
  const terracotta = plainMaterial("terracotta", scene, "#a4583a", 0.82);
  const rope = plainMaterial("rope", scene, "#8c7650", 0.95);
  const iron = plainMaterial("iron", scene, "#3b3632", 0.6, 0.9);
  const shutterBlue = plainMaterial("shutter-blue", scene, "#2d5f80", 0.7);
  const shutterGreen = plainMaterial("shutter-green", scene, "#4b6b47", 0.7);
  const doorWood = plainMaterial("door-wood", scene, "#5b3b26", 0.72);
  const sandFloor = plainMaterial("training-sand", scene, "#cfb68b", 0.97);
  const straw = plainMaterial("straw", scene, "#c8a95e", 0.95);
  const ember = plainMaterial("embers", scene, "#2a201a", 0.95);
  const water = plainMaterial("fountain-water", scene, "#2f7486", 0.06);
  water.alpha = 0.82;
  const netMat = plainMaterial("net", scene, "#5a4a36", 0.95);
  netMat.backFaceCulling = false;
  const leaf = plainMaterial("vine-leaf", scene, "#4f6a2e", 0.8);
  const bloom = plainMaterial("bougainvillea", scene, "#c2306f", 0.7);
  const mats: Material[] = [plaster, plasterWarm, plasterRose, roof, quay, ashlar, marble, paving, deck, planks, linen, crimson, navy, saffron, teal, wood, darkWood, hull, bronze, oldBronze, terracotta, rope, iron, shutterBlue, shutterGreen, doorWood, sandFloor, straw, ember, water, netMat, leaf, bloom];
  for (const m of mats) owned.push(m);
  const walls = [plaster, plaster, plaster, plasterWarm, plasterRose];

  // ---------------------------------------------------------------- local helpers
  /** World point from a local offset around (cx, cz) turned by yaw. */
  const local = (cx: number, cz: number, y: number, yaw: number) => (lx: number, ly: number, lz: number) =>
    v3(cx + lx * Math.cos(yaw) + lz * Math.sin(yaw), y + ly, cz - lx * Math.sin(yaw) + lz * Math.cos(yaw));
  const propScale = (name: string, want: number) => want / Math.max(0.01, pack.get(name).height);
  const placed = new Map<string, Instance[]>();
  const prop = (name: string, x: number, y: number, z: number, yaw = random() * 6.28, height?: number, tilt?: number) => {
    const list = placed.get(name) ?? [];
    list.push({ x, y, z, yaw, scale: height ? propScale(name, height) : 1, tilt });
    placed.set(name, list);
  };
  const spot = (id: string, x: number, y: number, z: number, yaw: number) => spots.set(id, { x, y, z, yaw });
  /** A post (round): lathe, collides as a cylinder when `group`. */
  const post = (m: Material, x: number, y: number, z: number, r: number, h: number, group = 0) => kit.lathe(m, v3(x, y, z), [[r * 1.05, 0], [r, h * 0.5], [r * 0.95, h]], 8, {}, group);
  const footprint = (x: number, z: number, w: number, d: number, yaw: number, kind: IthacaBuild["footprints"][number]["kind"]) => footprints.push({ x, z, w, d, yaw, kind });

  /** A box from y0 to y1 (full extents), turned by yaw. */
  const block = (m: Material, x: number, z: number, y0: number, y1: number, w: number, d: number, yaw = 0, group = 0, uv = 0) =>
    kit.box(m, v3(x, (y0 + y1) / 2, z), v3(w, y1 - y0, d), { yaw }, group, uv);

  /** A rope between two points (a thin lathe). */
  const line = (m: Material, a: Vector3, b: Vector3, r = 0.02) => {
    const d = b.subtract(a);
    const len = d.length();
    if (len < 1e-3) return;
    kit.lathe(m, a.add(b).scale(0.5), [[r, -len / 2], [r, len / 2]], 5, { yaw: Math.atan2(d.x, d.z), pitch: Math.atan2(Math.hypot(d.x, d.z), d.y) }, 0, 0, false);
  };

  // ---------------------------------------------------------------- terraces, retaining walls, stairs
  const openings = (x: number, z: number) => LAYOUT.flights.some(f => {
    for (const end of [f.from, f.to]) if (Math.hypot(x - end[0], z - end[1]) < f.width / 2 + 1.6) return true;
    return false;
  });
  for (const t of LAYOUT.terraces) {
    if (t.id === "quay") continue;
    const [cx, cz] = t.at, [hx, hz] = t.half;
    const edges: { from: [number, number]; to: [number, number]; out: [number, number] }[] = [
      { from: [cx - hx, cz - hz], to: [cx + hx, cz - hz], out: [0, -1] },
      { from: [cx - hx, cz + hz], to: [cx + hx, cz + hz], out: [0, 1] },
      { from: [cx - hx, cz - hz], to: [cx - hx, cz + hz], out: [-1, 0] },
      { from: [cx + hx, cz - hz], to: [cx + hx, cz + hz], out: [1, 0] },
    ];
    for (const e of edges) {
      const len = Math.hypot(e.to[0] - e.from[0], e.to[1] - e.from[1]);
      const n = Math.max(1, Math.round(len / 2));
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n;
        const x = e.from[0] + (e.to[0] - e.from[0]) * k, z = e.from[1] + (e.to[1] - e.from[1]) * k;
        const below = g(x + e.out[0] * 3.5, z + e.out[1] * 3.5);
        const drop = t.y - below;
        if (drop < 0.9 || openings(x, z)) continue;
        const along = e.out[0] === 0;
        const w = along ? len / n + 0.02 : 0.9, d = along ? 0.9 : len / n + 0.02;
        const wx = x + e.out[0] * 0.45, wz = z + e.out[1] * 0.45;
        block(quay, wx, wz, below - 0.8, t.y + 0.12, w, d, 0, GROUP.solid, i * 0.7);
        // A parapet where the drop would hurt.
        if (drop > 2.2) block(ashlar, wx, wz, t.y + 0.12, t.y + 0.95, along ? w : 0.45, along ? 0.45 : d, 0, GROUP.solid, i * 0.3);
      }
    }
  }

  const stairs = (f: Flight, m: Material) => {
    const dx = f.to[0] - f.from[0], dz = f.to[1] - f.from[1];
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const rise = f.y[1] - f.y[0];
    // Overshoot a little into both terraces so the ramp collider meets the floors.
    const pad = 0.6;
    const at = local(f.from[0], f.from[1], 0, yaw);
    if (f.kind === "stair") {
      const steps = Math.max(2, Math.round(rise / 0.17));
      for (let s = 0; s < steps; s++) {
        const k0 = s / steps, k1 = (s + 1) / steps;
        const top = f.y[0] + rise * k1;
        const c = at(0, 0, len * (k0 + k1) / 2);
        kit.box(m, v3(c.x, (top + f.y[0] - 1.2) / 2, c.z), v3(f.width, top - f.y[0] + 1.2, len / steps + 0.02), { yaw }, 0, s * 0.37);
      }
      // Cheek walls along both sides.
      for (const side of [-1, 1]) {
        for (let s = 0; s < Math.ceil(len / 2); s++) {
          const k = (s + 0.5) / Math.ceil(len / 2);
          const c = at(side * (f.width / 2 + 0.25), 0, len * k);
          const top = f.y[0] + rise * k + 0.55;
          kit.box(quay, v3(c.x, (top + g(c.x, c.z) - 1.5) / 2, c.z), v3(0.5, top - g(c.x, c.z) + 1.5, len / Math.ceil(len / 2) + 0.05), { yaw }, GROUP.solid, s);
        }
      }
    } else {
      // A cobbled ramp: the terrain already climbs; lay a kerb along both sides.
      for (const side of [-1, 1]) {
        for (let s = 0; s < Math.ceil(len / 2.5); s++) {
          const k = (s + 0.5) / Math.ceil(len / 2.5);
          const c = at(side * (f.width / 2 + 0.2), 0, len * k);
          const y = g(c.x, c.z);
          kit.box(quay, v3(c.x, y + 0.05, c.z), v3(0.35, 0.4, len / Math.ceil(len / 2.5) + 0.05), { yaw, pitch: -Math.atan2(rise, len) });
        }
      }
    }
    // The walking surface: one sloped box under the steps (smooth for the player and the navigation mesh).
    const mid = at(0, 0, len / 2);
    const slopeLen = Math.hypot(len + pad * 2, rise);
    kit.collide(GROUP.solid, { kind: "box", centre: v3(mid.x, (f.y[0] + f.y[1]) / 2 - 0.16, mid.z), size: v3(f.width, 0.3, slopeLen), yaw, pitch: -Math.atan2(rise, len + pad * 2) });
  };
  for (const f of LAYOUT.flights) stairs(f, f.id === "temple-stair" ? marble : f.id === "grand-stair" ? ashlar : quay);

  // ---------------------------------------------------------------- houses
  type HouseOptions = { roof: "flat" | "gable"; wall?: Material; shutter?: Material; flowers?: boolean; stair?: boolean; storeys?: number };
  const house = (cx: number, cz: number, y: number, w: number, d: number, h: number, yaw: number, o: HouseOptions) => {
    const at = local(cx, cz, y, yaw);
    const wall = o.wall ?? walls[Math.floor(random() * walls.length)];
    const shutter = o.shutter ?? (random() < 0.6 ? shutterBlue : shutterGreen);
    const base = at(0, 0, 0);
    kit.box(wall, v3(base.x, y + (h - 1.2) / 2, base.z), v3(w, h + 1.2, d), { yaw }, GROUP.solid, random() * 5);
    footprint(cx, cz, w, d, yaw, "house");
    // A plinth of stone along the foot of the wall.
    kit.box(quay, v3(base.x, y + 0.15, base.z), v3(w + 0.1, 0.5, d + 0.1), { yaw });
    // The door on the front (+z) face, a stone lintel, a step.
    const doorX = (random() - 0.5) * (w - 2.2);
    const door = at(doorX, 1.05, d / 2 + 0.04);
    kit.box(doorWood, door, v3(1.05, 2.1, 0.1), { yaw });
    kit.box(ashlar, at(doorX, 2.22, d / 2 + 0.08), v3(1.5, 0.2, 0.2), { yaw });
    kit.box(ashlar, at(doorX, 0.08, d / 2 + 0.35), v3(1.4, 0.16, 0.6), { yaw });
    // Windows with shutters, one or two rows.
    const storeys = o.storeys ?? (h > 5 ? 2 : 1);
    for (let s = 0; s < storeys; s++) {
      const wy = s === 0 ? 1.5 : 1.5 + 2.7 * s;
      for (const wx of [-w / 2 + 1.1, w / 2 - 1.1]) {
        if (s === 0 && Math.abs(wx - doorX) < 1.4) continue;
        kit.box(darkWood, at(wx, wy, d / 2 + 0.03), v3(0.72, 0.95, 0.06), { yaw });
        kit.box(shutter, at(wx - 0.52, wy, d / 2 + 0.07), v3(0.34, 1.0, 0.05), { yaw: yaw + 0.25 });
        kit.box(shutter, at(wx + 0.52, wy, d / 2 + 0.07), v3(0.34, 1.0, 0.05), { yaw: yaw - 0.25 });
      }
      // A side window.
      kit.box(darkWood, at(w / 2 + 0.03, wy, 0), v3(0.06, 0.9, 0.7), { yaw });
    }
    if (o.roof === "flat") {
      // Cycladic: a low parapet, a water spout, sometimes a pergola.
      for (const [lx, lz, sw, sd] of [[0, d / 2 - 0.12, w, 0.25], [0, -d / 2 + 0.12, w, 0.25], [w / 2 - 0.12, 0, 0.25, d], [-w / 2 + 0.12, 0, 0.25, d]] as const) {
        kit.box(wall, at(lx, h + 0.2, lz), v3(sw, 0.4, sd), { yaw });
      }
      kit.box(terracotta, at(w / 2 - 0.8, h - 0.1, d / 2 + 0.25), v3(0.14, 0.14, 0.5), { yaw });
      if (random() < 0.35) {
        for (const [lx, lz] of [[-w / 2 + 0.6, -d / 2 + 0.6], [-w / 2 + 0.6, 0.6], [-0.6, -d / 2 + 0.6], [-0.6, 0.6]]) post(wood, at(lx, h, lz).x, y + h, at(lx, h, lz).z, 0.06, 2.1);
        for (let k = 0; k < 5; k++) kit.box(wood, at(-w / 4, h + 2.1, -d / 2 + 0.6 + k * (d / 2) / 4), v3(w / 2, 0.08, 0.1), { yaw });
        kit.box(leaf, at(-w / 4, h + 2.25, -d / 4 + 0.3), v3(w / 2 + 0.3, 0.18, d / 2 + 0.3), { yaw });
      }
    } else {
      // A tiled gable roof: ridge along the width.
      const over = 0.35, rh = Math.min(1.8, d * 0.3);
      const hw = w / 2 + over, hd = d / 2 + over;
      const pos = [-hw, 0, -hd, hw, 0, -hd, hw, rh, 0, -hw, rh, 0, -hw, 0, hd, hw, 0, hd, hw, rh, 0, -hw, rh, 0];
      const nz = rh / Math.hypot(rh, hd), ny = hd / Math.hypot(rh, hd);
      const nrm = [0, ny, -nz, 0, ny, -nz, 0, ny, -nz, 0, ny, -nz, 0, ny, nz, 0, ny, nz, 0, ny, nz, 0, ny, nz];
      const uv = [0, 0, w / 2, 0, w / 2, hd / 2, 0, hd / 2, 0, 0, w / 2, 0, w / 2, hd / 2, 0, hd / 2];
      kit.raw(roof, at(0, h, 0), { yaw }, pos, nrm, uv, [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6]);
      // Gable ends in the wall colour.
      const gpos = [-w / 2, 0, -d / 2, -w / 2, 0, d / 2, -w / 2, rh, 0, w / 2, 0, -d / 2, w / 2, 0, d / 2, w / 2, rh, 0];
      const gn = [-1, 0, 0, -1, 0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0];
      kit.raw(wall, at(0, h, 0), { yaw }, gpos, gn, [0, 0, d / 2, 0, d / 4, rh / 2, 0, 0, d / 2, 0, d / 4, rh / 2], [0, 2, 1, 3, 4, 5]);
    }
    if (o.stair) {
      // An outside stair up the side wall to the roof.
      const steps = Math.round(h / 0.32);
      for (let s = 0; s < steps; s++) kit.box(wall, at(-w / 2 - 0.55, (s + 0.5) * (h / steps) - 0.3 * 0, -d / 2 + 0.4 + s * ((d - 0.8) / steps)), v3(1.0, h / steps * (s + 1), (d - 0.8) / steps + 0.02), { yaw });
    }
    if (o.flowers) {
      // Bougainvillea climbing the front corner and spilling over the roof edge.
      const side = random() < 0.5 ? -1 : 1;
      for (let k = 0; k < 9; k++) {
        const fx = side * (w / 2 - 0.3 - random() * 1.4), fy = 0.6 + random() * (h - 0.2), fz = d / 2 + 0.2 + random() * 0.25;
        kit.lathe(random() < 0.65 ? bloom : leaf, at(fx, fy, fz), [[0.05, -0.35], [0.45, -0.1], [0.5, 0.1], [0.05, 0.35]], 6);
      }
      kit.lathe(darkWood, at(side * (w / 2 - 0.8), 0, d / 2 + 0.25), [[0.07, 0], [0.05, h]], 5);
    }
    // Planters by the door.
    if (random() < 0.7) prop("planter", door.x + Math.cos(yaw) * 0.9, y, door.z - Math.sin(yaw) * 0.9 + Math.cos(yaw) * 0.5, random() * 6, 0.55);
  };

  /** A row of houses along a terrace edge, facing `yaw`, skipping gaps (lanes) and stairs. */
  const row = (x0: number, x1: number, z: number, y: number, yaw: number, depth: number, gaps: number[] = []) => {
    let x = x0;
    let n = 0;
    while (x < x1 - 4) {
      const w = 5 + random() * 3.2;
      const cx = x + w / 2;
      if (gaps.some(gx => Math.abs(gx - cx) < w / 2 + 2.4)) {
        x += 3;
        continue;
      }
      if (cx + w / 2 > x1) break;
      const h = random() < 0.45 ? 6.2 : 3.9 + random() * 0.8;
      house(cx, z, y, w, depth, h, yaw, { roof: random() < 0.55 ? "flat" : "gable", flowers: random() < 0.45, stair: h < 5 && random() < 0.3 });
      x += w + (random() < 0.25 ? 2.4 : 0.15);
      n++;
    }
    return n;
  };

  // West terraces: houses along the uphill (north) edge, facing the sea.
  row(-73, -40, -40.5, 7, 0, 6, [-62]);
  row(-77, -42, -15.5, 10.5, 0, 6, [-48, -62]);
  row(-66, -34, 8.5, 14, 0, 6, [-48]);
  // A second row on the lower terraces, facing north onto the lane.
  row(-73, -42, -54, 7, Math.PI, 5, [-62]);
  // North row (beside the processional way) and the east row.
  row(-24, -10, -17.5, 9.5, 0, 6);
  row(-24, -10, -27.5, 9.5, Math.PI, 5);
  row(16, 32, -7.5, 12, 0, 6);
  // Warehouses along the back of the quay, against the agora's wall.
  for (const [x, w] of [[-26, 12], [8, 10], [-44.5, 0]] as const) {
    if (!w) continue;
    house(x, -80.5, QUAY_Y, w, 6.5, 3.8, 0, { roof: "flat", wall: plasterWarm, shutter: shutterGreen, storeys: 1 });
  }

  // ---------------------------------------------------------------- the Grand Harbor
  // The quay: sandstone wall from the seabed to the coping, a paved top.
  const [qx0, qx1] = [-66, 46];
  for (let x = qx0; x < qx1; x += 4) {
    block(quay, x + 2, -100.4, -4.5, QUAY_Y - 0.05, 4.02, 1.4, 0, GROUP.solid, x * 0.13);
    block(ashlar, x + 2, -100.15, QUAY_Y - 0.05, QUAY_Y + 0.12, 4.02, 1.0, 0, 0, x * 0.2);
  }
  // The quay floor slab (the terrain under it is level; this gives crisp stone).
  block(paving, -10, -92, QUAY_Y - 0.3, QUAY_Y + 0.02, 112, 15.6, 0, 0);
  // The stone mole.
  {
    const [mx0, mx1] = LAYOUT.mole.x, [mz0, mz1] = LAYOUT.mole.z;
    const cx = (mx0 + mx1) / 2, cz = (mz0 + mz1) / 2;
    block(quay, cx, cz, -6, QUAY_Y - 0.05, mx1 - mx0, Math.abs(mz1 - mz0), 0, GROUP.solid, 1.3);
    block(ashlar, cx, cz, QUAY_Y - 0.05, QUAY_Y + 0.05, mx1 - mx0 + 0.2, Math.abs(mz1 - mz0) + 0.2, 0, 0, 0.4);
    // A small light-tower at the tip.
    const tip = v3(cx, QUAY_Y, mz1 + 1.6);
    kit.lathe(quay, tip, [[1.3, 0], [1.2, 3.2], [1.0, 3.4], [1.05, 3.6]], 14, {}, GROUP.solid);
    kit.lathe(bronze, tip.add(v3(0, 3.6, 0)), [[0.55, 0], [0.5, 0.6], [0.2, 1.0]], 10);
    flames.push(makeFlame(scene, "mole-light", tip.add(v3(0, 4.25, 0)), { lit: true, intensity: 0, range: 0.1, size: 0.7, particles: input.particles }, owned));
  }
  // The wooden piers on posts.
  for (const p of LAYOUT.piers) {
    const [x0, x1] = p.x, [z0, z1] = p.z;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, len = Math.abs(z1 - z0), w = x1 - x0;
    block(deck, cx, cz, QUAY_Y - 0.22, QUAY_Y + 0.02, w, len, 0, GROUP.solid);
    for (let z = z0 - 1; z > z1; z -= 3) for (const x of [x0 + 0.2, x1 - 0.2]) post(darkWood, x, -5, z, 0.16, QUAY_Y - 0.2 + 5);
    // Bollards and a few mooring posts above the deck.
    for (let z = z0 - 4; z > z1 + 1; z -= 6) for (const x of [x0 + 0.25, x1 - 0.25]) post(darkWood, x, QUAY_Y, z, 0.13, 0.75, GROUP.prop);
  }
  // Bollards along the quay edge and the mole.
  for (let x = qx0 + 3; x < qx1; x += 6) {
    if ((x > -45 && x < -37) || (x > -14 && x < -2) || (x > 21 && x < 29)) continue;
    kit.lathe(ashlar, v3(x, QUAY_Y, -99.4), [[0.24, 0], [0.22, 0.45], [0.3, 0.55], [0.26, 0.68]], 10, {}, GROUP.prop);
  }
  for (let z = -103; z > -123; z -= 5) for (const x of [-11.5, -4.5]) kit.lathe(ashlar, v3(x, QUAY_Y, z), [[0.24, 0], [0.22, 0.45], [0.3, 0.55], [0.26, 0.68]], 10, {}, GROUP.prop);
  // Stairs down into the water from the quay (west of the mole).
  for (let s = 0; s < 9; s++) block(ashlar, -28, -101.5 - s * 0.45, -1.2, QUAY_Y - 0.25 - s * 0.32, 3.2, 0.5, 0, 0, s * 0.3);
  // Bronze lanterns on posts along the quay (glowing glass, no light of their own).
  const lanternGlow = glowMaterial("lantern-glow", scene, new Color3(1.0, 0.66, 0.3), 2.6);
  owned.push(lanternGlow);
  const glows: Mesh[] = [];
  const lantern = (x: number, y: number, z: number) => {
    post(iron, x, y, z, 0.06, 2.6, GROUP.prop);
    kit.lathe(bronze, v3(x, y + 2.6, z), [[0.16, 0], [0.2, 0.3], [0.12, 0.42], [0.03, 0.55]], 8);
    const core = new Mesh(`lantern-${glows.length}`, scene);
    const vd = (Mesh as unknown as { CreateSphere?: unknown }).CreateSphere ? null : null;
    void vd;
    kit.lathe(lanternGlow, v3(x, y + 2.62, z), [[0.12, 0], [0.13, 0.12], [0.1, 0.24]], 8);
    core.dispose();
  };
  for (let x = qx0 + 8; x < qx1; x += 13) lantern(x, QUAY_Y, -97.2);
  for (const z of [-104, -116]) lantern(-7.8, QUAY_Y, z);
  for (const z of [-106, -122]) lantern(25, QUAY_Y, z);
  void glows;

  // Merchant ships along the mole and fishing boats by the west pier.
  const shipMats = { hull, deck, wood, linen, rope };
  merchantShip(kit, shipMats, v3(-16.4, 0, -113), Math.PI, 16, 4.6, true);
  merchantShip(kit, shipMats, v3(2.6, 0, -116), Math.PI + 0.05, 14, 4.2, true);
  footprint(-16.4, -113, 4.6, 16, 0, "wood");
  footprint(2.6, -116, 4.2, 14, 0, "wood");
  // Their hulls block the camera and anyone who jumps in.
  for (const [x, z, w, l] of [[-16.4, -113, 3.6, 14.5], [2.6, -116, 3.3, 12.5]] as const) kit.collide(GROUP.solid, { kind: "box", centre: v3(x, 0.2, z), size: v3(w, 2.2, l) });
  // The passage boat at the mole's tip (it sails to the Forgotten Shore).
  merchantShip(kit, shipMats, v3(-1.2, 0, -121.2), 0.08, 9, 3.0, true);

  // Fishing boats: separate nodes so they can ride the swell.
  const bobbers: { node: TransformNode; phase: number; base: number; amp: number }[] = [];
  const rowboat = pack.get("rowboat");
  for (const [i, [x, z, yaw]] of ([[-47.5, -108, 0.1], [-47.8, -115, -0.06], [-34.5, -110, 3.1], [-34.2, -117, 3.2], [-55, -104, 1.3]] as const).entries()) {
    const node = new TransformNode(`fishing-boat-${i}`, scene);
    node.position.set(x, -0.05, z);
    node.rotation.y = yaw;
    const s = 6 / Math.max(1, Math.max(rowboat.height * 4, rowboat.radius * 2));
    for (const src of rowboat.meshes) {
      const inst = src.clone(`${src.name}-boat-${i}`, node, true) as Mesh;
      inst.isVisible = true;
      inst.thinInstanceCount = 0;
      inst.position.setAll(0);
      inst.scaling.setAll(s);
      inst.receiveShadows = true;
      casters.push(inst);
      owned.push(inst);
    }
    bobbers.push({ node, phase: i * 1.7, base: -0.05, amp: 0.05 + (i % 2) * 0.03 });
    owned.push(node);
  }
  // The damaged boat on the fishermen's beach, nets tangled over her side.
  {
    const x = -74, z = -80, y = g(x, z);
    merchantShip(kit, { hull: planks, deck: planks, wood: darkWood, linen: netMat, rope }, v3(x, y + 0.2, z), 2.2, 6.5, 2.2, false);
    kit.box(darkWood, v3(x + 0.6, y + 0.9, z + 0.2), v3(0.08, 0.6, 1.4), { yaw: 2.2, roll: 0.5 });
    const net = paintedTexture("net-tex", scene, 256, 256, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(70,58,40,0.95)";
      ctx.lineWidth = 2;
      for (let k = 0; k < w; k += 16) {
        ctx.beginPath();
        ctx.moveTo(k, 0);
        ctx.lineTo(k + 40, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(k + 40, 0);
        ctx.lineTo(k, h);
        ctx.stroke();
      }
    }, true);
    netMat.albedoTexture = net;
    netMat.useAlphaFromAlbedoTexture = true;
    netMat.transparencyMode = 1;
    owned.push(net);
    kit.box(netMat, v3(x - 0.4, y + 0.7, z - 0.4), v3(2.6, 0.02, 2.2), { yaw: 2.2, roll: 0.55 });
    anchors.set("story.damaged-boat", v3(x, y + 1.2, z));
  }
  // Net racks drying in the sun at the root of the west pier.
  for (let k = 0; k < 3; k++) {
    const x = -50 + k * 3.2, z = -93;
    post(darkWood, x - 1.2, QUAY_Y, z, 0.07, 2.2, GROUP.prop);
    post(darkWood, x + 1.2, QUAY_Y, z, 0.07, 2.2, GROUP.prop);
    kit.box(darkWood, v3(x, QUAY_Y + 2.2, z), v3(2.6, 0.08, 0.08));
    kit.box(netMat, v3(x, QUAY_Y + 1.3, z), v3(2.4, 1.8, 0.02));
  }
  // The memorial to the missing: a stone slab and a row of lamps.
  {
    const x = -17, z = -85.6;
    block(marble, x, z, QUAY_Y, QUAY_Y + 2.6, 2.4, 0.4, 0, GROUP.solid);
    const tex = paintedTexture("memorial-text", scene, 512, 512, (ctx, w, h) => carveText(ctx, w, h, ["THE SEA KEEPS", "FORTY-ONE", "OF OURS", "· · ·", "A LAMP FOR EACH"], "#e9e3d6"));
    const mat = plainMaterial("memorial", scene, "#ffffff", 0.6);
    mat.albedoTexture = tex;
    owned.push(tex, mat);
    kit.box(mat, v3(x, QUAY_Y + 1.35, z - 0.22), v3(2.0, 2.0, 0.02));
    for (let k = -2; k <= 2; k++) {
      kit.lathe(terracotta, v3(x + k * 0.45, QUAY_Y, z - 0.8), [[0.08, 0], [0.12, 0.05], [0.06, 0.1]], 8);
      kit.lathe(lanternGlow, v3(x + k * 0.45, QUAY_Y + 0.1, z - 0.8), [[0.02, 0], [0.025, 0.05], [0.0, 0.1]], 6);
    }
  }
  // Cargo on the quay: crates, amphorae, sacks, barrels (the crates for Scheria among them).
  const cargoPile = (x: number, z: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const r = random();
      const px = x + (random() - 0.5) * 3, pz = z + (random() - 0.5) * 2.4;
      if (r < 0.35) prop(random() < 0.5 ? "crate_a" : "crate_b", px, QUAY_Y, pz, random() * 6.28, 0.7 + random() * 0.25);
      else if (r < 0.6) prop("vase_" + "abcd"[Math.floor(random() * 4)], px, QUAY_Y, pz, random() * 6, 0.75 + random() * 0.2);
      else if (r < 0.8) prop("barrel", px, QUAY_Y, pz, random() * 6.28, 0.95);
      else kit.lathe(linen, v3(px, QUAY_Y, pz), [[0.05, 0], [0.32, 0.08], [0.36, 0.3], [0.28, 0.5], [0.08, 0.6]], 8);
    }
    kit.collide(GROUP.prop, { kind: "box", centre: v3(x, QUAY_Y + 0.45, z), size: v3(3.2, 0.9, 2.6) });
  };
  cargoPile(14, -91.5, 9);
  cargoPile(-22, -93, 7);
  cargoPile(36, -92, 8);
  cargoPile(-4, -94.5, 5);
  // Stacked crates addressed to Scheria (story) beside the pile.
  for (let i = 0; i < 4; i++) prop("crate_b", 13.2 + (i % 2) * 0.85, QUAY_Y + Math.floor(i / 2) * 0.8, -89.6, 0.02, 0.8);
  // Rope coils and buckets by the bollards.
  for (let k = 0; k < 10; k++) {
    const x = qx0 + 6 + k * 11 + random() * 2, z = -98.4;
    kit.lathe(rope, v3(x, QUAY_Y, z), [[0.32, 0], [0.38, 0.06], [0.32, 0.12], [0.14, 0.1]], 10);
    if (k % 3 === 0) prop("bucket", x + 0.8, QUAY_Y, z + 0.4, random() * 6, 0.4);
  }
  // A fish basket and the fishermen's charm on the west pier.
  prop("basket", -40.5, QUAY_Y, -104, 0.3, 0.45);
  prop("basket", -41.6, QUAY_Y, -105, 1.2, 0.4);
  prop("shell", -40.8, QUAY_Y + 0.42, -104, 0.5, 0.15);
  kit.box(straw, v3(-41, QUAY_Y + 0.85, -112.35), v3(0.3, 0.3, 0.02));
  // Banners by the grand stair (animated in the wind).
  const banners: { mesh: Mesh; phase: number }[] = [];
  const banner = (x: number, y: number, z: number, m: Material, height: number, yaw: number) => {
    post(darkWood, x, y, z, 0.08, height + 0.6, GROUP.prop);
    kit.box(darkWood, v3(x, y + height + 0.5, z), v3(1.3, 0.06, 0.06), { yaw });
    const mesh = new Mesh(`banner-${banners.length}`, scene);
    const bk = new Kit(scene);
    bk.box(m, v3(0, -height * 0.42, 0), v3(1.1, height * 0.84, 0.02));
    const built = bk.build("banner");
    for (const b of built) {
      b.parent = mesh;
      b.unfreezeWorldMatrix();
      owned.push(b);
      casters.push(b);
    }
    mesh.position.set(x, y + height + 0.45, z);
    mesh.rotation.y = yaw;
    owned.push(mesh);
    banners.push({ mesh, phase: x * 0.7 + z * 0.3 });
  };
  banner(-14.5, QUAY_Y, -85, crimson, 4.2, 0);
  banner(2.5, QUAY_Y, -85, navy, 4.2, 0);

  // ---------------------------------------------------------------- the Central Agora
  block(paving, -6, -58, AGORA_Y - 0.4, AGORA_Y + 0.03, 48, 36, 0, 0, 0.2);
  // A border of marble kerb.
  for (const [x, z, w, d] of [[-6, -76, 48, 0.5], [-6, -40, 48, 0.5], [-30, -58, 0.5, 36], [18, -58, 0.5, 36]] as const) block(marble, x, z, AGORA_Y - 0.2, AGORA_Y + 0.08, w, d);
  // The stoa: back wall with the voyage mural, a colonnade, a tiled lean-to roof.
  {
    const x0 = -30, x1 = -4, zWall = -48.3, zCols = -54.3, top = AGORA_Y + 4.2;
    block(plasterWarm, (x0 + x1) / 2, zWall + 0.35, AGORA_Y, top + 0.6, x1 - x0, 0.7, 0, GROUP.solid);
    footprint((x0 + x1) / 2, (zWall + zCols) / 2, x1 - x0, 6.4, 0, "public");
    const mural = paintedTexture("stoa-mural", scene, 2048, 256, (ctx, w, h) => paintMural(ctx, w, h));
    const muralMat = plainMaterial("stoa-mural", scene, "#ffffff", 0.85);
    muralMat.albedoTexture = mural;
    owned.push(mural, muralMat);
    kit.box(muralMat, v3((x0 + x1) / 2, AGORA_Y + 2.0, zWall - 0.03), v3(x1 - x0 - 1, 2.2, 0.02));
    anchors.set("story.mural", v3(-26, AGORA_Y + 2.2, zWall - 0.3));
    for (let k = 0; k <= 9; k++) {
      const x = x0 + 1 + k * ((x1 - x0 - 2) / 9);
      kit.lathe(marble, v3(x, AGORA_Y, zCols), [[0.36, 0], [0.33, 0.25], [0.3, 3.7], [0.42, 3.85], [0.42, 4.0]], 14, {}, GROUP.solid, 16);
    }
    block(marble, (x0 + x1) / 2, zCols, top - 0.2, top + 0.4, x1 - x0, 0.9);
    // The lean-to roof from the wall down over the columns.
    const rw = x1 - x0 + 0.6, rd = zWall - zCols + 1.2;
    kit.box(roof, v3((x0 + x1) / 2, top + 0.65, (zWall + zCols) / 2 - 0.3), v3(rw, 0.12, rd), { pitch: -0.16 });
    kit.collide(GROUP.solid, { kind: "box", centre: v3((x0 + x1) / 2, top + 0.6, (zWall + zCols) / 2), size: v3(rw, 0.3, rd) });
    // Stone benches along the wall.
    for (let k = 0; k < 4; k++) block(marble, x0 + 4 + k * 6, zWall - 0.8, AGORA_Y, AGORA_Y + 0.45, 3, 0.6);
    for (let k = 0; k < 4; k++) spot(`stoa-bench-${k}`, x0 + 4 + k * 6, AGORA_Y + 0.45, zWall - 0.9, Math.PI);
  }
  // Behind the stoa: shops against the north edge.
  house(10, -45, AGORA_Y, 12, 6, 4.2, Math.PI, { roof: "flat", wall: plasterWarm, storeys: 1, flowers: true });
  // The lion fountain.
  {
    const x = -6, z = -64;
    kit.lathe(marble, v3(x, AGORA_Y, z), [[2.6, 0], [2.6, 0.55], [2.4, 0.62], [2.3, 0.62], [2.3, 0.2]], 28, {}, GROUP.solid);
    kit.lathe(water, v3(x, AGORA_Y + 0.45, z), [[2.32, 0], [0, 0.0]], 24);
    kit.lathe(marble, v3(x, AGORA_Y, z), [[0.7, 0.4], [0.55, 1.4], [0.85, 1.55], [0.9, 1.7], [0.4, 1.8], [0.35, 2.6]], 16, {}, GROUP.solid);
    kit.lathe(water, v3(x, AGORA_Y + 1.62, z), [[0.82, 0], [0, 0]], 16);
    prop("lion_head", x, AGORA_Y + 2.0, z + 0.3, 0, 0.55);
    footprint(x, z, 5.2, 5.2, 0, "public");
    const spray = new ParticleSystem("fountain", Math.round(220 * Math.max(0.3, input.particles)), scene);
    spray.particleTexture = dotTexture(scene, owned);
    spray.emitter = v3(x, AGORA_Y + 2.3, z + 0.6);
    spray.minEmitBox = v3(-0.05, 0, -0.05);
    spray.maxEmitBox = v3(0.05, 0, 0.05);
    spray.color1 = new Color4(0.85, 0.95, 1, 0.5);
    spray.color2 = new Color4(0.7, 0.85, 0.95, 0.35);
    spray.colorDead = new Color4(0.7, 0.85, 0.95, 0);
    spray.minSize = 0.04;
    spray.maxSize = 0.1;
    spray.minLifeTime = 0.5;
    spray.maxLifeTime = 0.8;
    spray.emitRate = 160 * Math.max(0.3, input.particles);
    spray.gravity = v3(0, -9.8, 0);
    spray.direction1 = v3(-0.2, 0.6, 1.2);
    spray.direction2 = v3(0.2, 0.9, 1.6);
    spray.minEmitPower = 1.2;
    spray.maxEmitPower = 1.6;
    spray.updateSpeed = 1 / 60;
    spray.start();
    ambient.push(spray);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.3;
      block(marble, x + Math.cos(a) * 4.4, z + Math.sin(a) * 4.4, AGORA_Y, AGORA_Y + 0.45, 2.2, 0.55, -a + Math.PI / 2, GROUP.prop);
      spot(`fountain-bench-${k}`, x + Math.cos(a) * 4.4, AGORA_Y + 0.45, z + Math.sin(a) * 4.4, Math.atan2(-Math.cos(a), -Math.sin(a)));
    }
  }
  // Market stalls under dyed awnings.
  const stall = (id: string, x: number, z: number, yaw: number, awning: Material, goods: "general" | "herbs" | "chandler" | "fish" | "pottery" | "fruit") => {
    const at = local(x, z, AGORA_Y, yaw);
    // Counter, four posts, a sloping awning.
    kit.box(wood, at(0, 0.45, 0.4), v3(3.2, 0.9, 1.0), { yaw }, GROUP.prop);
    kit.box(planks, at(0, 0.92, 0.4), v3(3.4, 0.06, 1.15), { yaw });
    for (const [px, pz] of [[-1.6, 1.0], [1.6, 1.0], [-1.6, -1.2], [1.6, -1.2]] as const) {
      const p = at(px, 0, pz);
      post(darkWood, p.x, AGORA_Y, p.z, 0.06, pz > 0 ? 2.35 : 2.65, GROUP.prop);
    }
    kit.box(awning, at(0, 2.55, -0.1), v3(3.7, 0.03, 2.7), { yaw, pitch: 0.12 });
    // Valance stripes.
    kit.box(linen, at(0, 2.32, 1.24), v3(3.7, 0.25, 0.02), { yaw });
    footprint(x, z, 3.6, 2.6, yaw, "wood");
    spot(`stall-${id}`, at(0, 0, -0.75).x, AGORA_Y, at(0, 0, -0.75).z, yaw);
    spot(`stall-${id}-front`, at(0, 0, 2.2).x, AGORA_Y, at(0, 0, 2.2).z, yaw + Math.PI);
    const top = AGORA_Y + 0.95;
    const onCounter = (name: string, n: number, h: number) => {
      for (let i = 0; i < n; i++) {
        const p = at(-1.3 + (i / Math.max(1, n - 1)) * 2.6, 0, 0.25 + (i % 2) * 0.3);
        prop(name, p.x, top, p.z, random() * 6, h);
      }
    };
    switch (goods) {
      case "general":
        onCounter("bowl", 3, 0.12);
        onCounter("jug", 3, 0.3);
        prop("vase_a", at(1.9, 0, -0.6).x, AGORA_Y, at(1.9, 0, -0.6).z, 0, 0.8);
        prop("vase_c", at(2.1, 0, 0.1).x, AGORA_Y, at(2.1, 0, 0.1).z, 0, 0.75);
        prop("basket", at(-2.0, 0, -0.4).x, AGORA_Y, at(-2.0, 0, -0.4).z, 0, 0.45);
        break;
      case "herbs":
        onCounter("planter", 4, 0.28);
        onCounter("bowl", 2, 0.12);
        for (let k = 0; k < 6; k++) kit.box(leaf, at(-1.4 + k * 0.56, 2.05, -0.4), v3(0.14, 0.45, 0.14), { yaw });
        break;
      case "chandler":
        for (let k = 0; k < 4; k++) kit.box(planks, at(-1.2 + k * 0.4, 0.97 + k * 0.02, 0.45), v3(0.3, 0.08, 1.0), { yaw });
        onCounter("brass_pot", 2, 0.3);
        kit.lathe(rope, at(1.2, 0.95, 0.4), [[0.25, 0], [0.3, 0.06], [0.25, 0.12], [0.1, 0.1]], 10);
        prop("lantern", at(0.6, 0, 0.4).x, top, at(0.6, 0, 0.4).z, 0, 0.42);
        prop("barrel", at(2.1, 0, -0.5).x, AGORA_Y, at(2.1, 0, -0.5).z, 0, 0.9);
        break;
      case "fish":
        onCounter("basket", 3, 0.35);
        onCounter("shell", 2, 0.12);
        for (let k = 0; k < 7; k++) kit.lathe(plainMaterialCached("fish", "#8f9aa0", 0.35, 0.3), at(-1.2 + k * 0.38, 0.97, 0.55), [[0.0, -0.16], [0.05, -0.05], [0.04, 0.12], [0.0, 0.18]], 6, { yaw: yaw + Math.PI / 2, pitch: Math.PI / 2 });
        break;
      case "pottery":
        onCounter("vase_b", 3, 0.5);
        onCounter("urn", 2, 0.55);
        prop("vase_d", at(-2.0, 0, 0.2).x, AGORA_Y, at(-2.0, 0, 0.2).z, 0, 0.8);
        break;
      case "fruit":
        onCounter("pomegranate", 4, 0.09);
        onCounter("lemon", 4, 0.07);
        onCounter("apple", 3, 0.08);
        onCounter("onion", 3, 0.08);
        prop("basket", at(1.9, 0, -0.5).x, AGORA_Y, at(1.9, 0, -0.5).z, 0, 0.45);
        break;
    }
  };
  const cached = new Map<string, Material>();
  function plainMaterialCached(name: string, hex: string, rough: number, metal = 0) {
    let m = cached.get(name);
    if (!m) {
      m = plainMaterial(name, scene, hex, rough, metal);
      cached.set(name, m);
      owned.push(m);
    }
    return m;
  }
  stall("thalia", -17, -60, Math.PI, crimson, "general");
  stall("phaedra", 4, -60, Math.PI, teal, "herbs");
  stall("kastor", 12, -50, -Math.PI / 2, navy, "chandler");
  stall("fish", -22, -70, Math.PI / 2, linen, "fish");
  stall("pottery", 10, -70, -Math.PI / 2, saffron, "pottery");
  stall("fruit", -21, -50, Math.PI / 2, saffron, "fruit");
  // A hand cart and sacks; planters with olives; the broken statue.
  {
    const at = local(-12, -72, AGORA_Y, 0.4);
    kit.box(wood, at(0, 0.75, 0), v3(1.4, 0.12, 2.2), { yaw: 0.4 }, GROUP.prop);
    for (const sx of [-1, 1]) {
      kit.box(wood, at(sx * 0.7, 0.95, 0), v3(0.06, 0.4, 2.2), { yaw: 0.4 });
      kit.lathe(darkWood, at(sx * 0.8, 0.45, -0.3), [[0.45, -0.05], [0.45, 0.05]], 14, { yaw: 0.4, roll: Math.PI / 2 });
    }
    kit.box(wood, at(0, 0.6, 1.6), v3(0.08, 0.08, 1.6), { yaw: 0.4, pitch: -0.4 });
    for (let k = 0; k < 4; k++) kit.lathe(linen, at(-0.3 + (k % 2) * 0.6, 0.8, -0.6 + Math.floor(k / 2) * 0.8), [[0.05, 0], [0.3, 0.08], [0.32, 0.26], [0.22, 0.42], [0.08, 0.5]], 8);
  }
  for (const [x, z] of [[-27, -73], [15, -43], [-27, -43], [15, -64]] as const) {
    kit.lathe(terracotta, v3(x, AGORA_Y, z), [[0.6, 0], [0.75, 0.6], [0.8, 0.7], [0.75, 0.72]], 14, {}, GROUP.prop);
  }
  {
    const x = 15, z = -73.6;
    block(marble, x, z, AGORA_Y, AGORA_Y + 1.1, 1.4, 1.4, 0, GROUP.solid);
    // The cloaked figure, headless.
    kit.lathe(marble, v3(x, AGORA_Y + 1.1, z), [[0.5, 0], [0.46, 0.9], [0.4, 1.4], [0.42, 1.7], [0.3, 1.85], [0.12, 1.9]], 14);
    kit.box(marble, v3(x + 0.4, AGORA_Y + 2.4, z + 0.05), v3(0.16, 0.7, 0.16), { roll: -0.3 });
    kit.box(marble, v3(x - 0.6, AGORA_Y + 0.35, z + 0.6), v3(0.3, 0.3, 0.32), { yaw: 0.6, roll: 0.4 });
    // Flowers at its feet.
    for (let k = 0; k < 5; k++) kit.lathe(k % 2 ? bloom : saffron, v3(x - 0.4 + k * 0.2, AGORA_Y + 1.12, z - 0.62), [[0.0, 0], [0.07, 0.04], [0.0, 0.08]], 5);
    anchors.set("story.statue", v3(x, AGORA_Y + 1.6, z - 0.9));
  }

  // ---------------------------------------------------------------- the Wandering Sailor
  {
    const { at: [tx, tz], half: [hx, hz] } = LAYOUT.tavern;
    const y = 2;
    const top = y + 4.2;
    const t = 0.45;
    footprint(tx, tz, hx * 2, hz * 2, 0, "public");
    // Walls, with a doorway in the south wall and two windows.
    block(plasterWarm, tx, tz + hz - t / 2, y - 1, top, hx * 2, t, 0, GROUP.solid, 0.3); // north
    block(plasterWarm, tx - hx + t / 2, tz, y - 1, top, t, hz * 2, 0, GROUP.solid, 0.7); // west
    block(plasterWarm, tx + hx - t / 2, tz, y - 1, top, t, hz * 2, 0, GROUP.solid, 1.1); // east
    const door = 1.7;
    block(plasterWarm, tx - (hx + door / 2) / 2 - door / 4, tz - hz + t / 2, y - 1, top, hx - door / 2, t, 0, GROUP.solid, 1.4);
    block(plasterWarm, tx + (hx + door / 2) / 2 + door / 4, tz - hz + t / 2, y - 1, top, hx - door / 2, t, 0, GROUP.solid, 1.9);
    block(plasterWarm, tx, tz - hz + t / 2, y + 2.6, top, door + 0.1, t, 0, GROUP.solid);
    block(ashlar, tx, tz - hz + 0.05, y + 2.5, y + 2.75, door + 0.8, t + 0.2);
    // The floor (planks) and the ceiling beams; a roof over all.
    block(deck, tx, tz, y - 0.2, y + 0.04, hx * 2 - 0.2, hz * 2 - 0.2, 0, GROUP.solid);
    for (let k = -3; k <= 3; k++) block(darkWood, tx + k * 2.2, tz, top - 0.35, top - 0.05, 0.25, hz * 2 - 0.4);
    block(darkWood, tx, tz, top - 0.05, top + 0.1, hx * 2, hz * 2);
    kit.collide(GROUP.solid, { kind: "box", centre: v3(tx, top + 0.6, tz), size: v3(hx * 2, 1.2, hz * 2) });
    {
      const rh = 1.7, w = hx * 2 + 0.8, d2 = hz + 0.5;
      const pos = [-w / 2, 0, -d2, w / 2, 0, -d2, w / 2, rh, 0, -w / 2, rh, 0, -w / 2, 0, d2, w / 2, 0, d2, w / 2, rh, 0, -w / 2, rh, 0];
      const nz = rh / Math.hypot(rh, d2), ny = d2 / Math.hypot(rh, d2);
      kit.raw(roof, v3(tx, top + 0.1, tz), {}, pos, [0, ny, -nz, 0, ny, -nz, 0, ny, -nz, 0, ny, -nz, 0, ny, nz, 0, ny, nz, 0, ny, nz, 0, ny, nz], [0, 0, w / 2, 0, w / 2, d2 / 2, 0, d2 / 2, 0, 0, w / 2, 0, w / 2, d2 / 2, 0, d2 / 2], [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6]);
      const gpos = [-hx, 0, -hz, -hx, 0, hz, -hx, rh, 0, hx, 0, -hz, hx, 0, hz, hx, rh, 0];
      kit.raw(plasterWarm, v3(tx, top + 0.1, tz), {}, gpos, [-1, 0, 0, -1, 0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0], [0, 0, hz, 0, hz / 2, rh / 2, 0, 0, hz, 0, hz / 2, rh / 2], [0, 2, 1, 3, 4, 5]);
    }
    // A chimney over the hearth with smoke.
    block(quay, tx + 2, tz + hz - 0.6, top, top + 2.4, 0.9, 0.9);
    // The sign over the door: a painted board.
    const signTex = paintedTexture("tavern-sign", scene, 512, 160, (ctx, w, h) => {
      ctx.fillStyle = "#2a1d14";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#b08a48";
      ctx.lineWidth = 8;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = "#e8cf94";
      ctx.font = `600 ${Math.round(h * 0.28)}px "Cinzel Variable", "Cinzel", Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("THE WANDERING", w / 2, h * 0.36);
      ctx.fillText("SAILOR", w / 2, h * 0.7);
    });
    const signMat = plainMaterial("tavern-sign", scene, "#ffffff", 0.7);
    signMat.albedoTexture = signTex;
    owned.push(signTex, signMat);
    kit.box(signMat, v3(tx, y + 3.3, tz - hz - 0.05), v3(2.6, 0.8, 0.06));
    // Inside: the hearth on the north wall, the counter on the west, tables and stools.
    const hearth = v3(tx + 2, y, tz + hz - 1.0);
    block(quay, hearth.x, hearth.z, y, y + 1.2, 2.4, 1.1, 0, GROUP.solid);
    block(ember, hearth.x, hearth.z - 0.15, y + 0.4, y + 0.55, 1.4, 0.6);
    flames.push(makeFlame(scene, "tavern-hearth", v3(hearth.x, y + 0.7, hearth.z - 0.25), { lit: true, intensity: 9, range: 11, size: 0.9, particles: input.particles }, owned));
    block(wood, tx - hx + 1.4, tz + 0.5, y, y + 1.1, 0.9, 6.5, 0, GROUP.solid);
    block(planks, tx - hx + 1.4, tz + 0.5, y + 1.1, y + 1.18, 1.1, 6.7);
    spot("andros-counter", tx - hx + 2.4, y, tz + 1.5, -Math.PI / 2);
    spot("tavern-hearth", hearth.x - 0.4, y, hearth.z - 1.5, 0);
    for (let k = 0; k < 4; k++) prop("wine_barrel", tx - hx + 0.8, y, tz - hz + 1.2 + k * 1.1, Math.PI / 2, 0.85);
    for (let k = 0; k < 5; k++) prop("vase_" + "abcd"[k % 4], tx - hx + 0.6 + (k % 2) * 0.25, y + 1.18, tz + 3.4 - k * 0.6, k, 0.45);
    const tables: [number, number][] = [[tx + 1.5, tz - 2.6], [tx + 5, tz - 2.4], [tx + 5, tz + 1.4], [tx - 1, tz + 1.8]];
    tables.forEach(([x, z], i) => {
      prop("table", x, y, z, i * 0.6, 0.78);
      kit.collide(GROUP.prop, { kind: "box", centre: v3(x, y + 0.4, z), size: v3(1.3, 0.8, 0.8) });
      prop(i % 2 ? "goblets" : "jug", x - 0.2, y + 0.79, z, i, i % 2 ? 0.2 : 0.3);
      prop("plate", x + 0.3, y + 0.79, z + 0.1, i, 0.04);
      for (const [sx, sz, yaw] of [[-1.1, 0, Math.PI / 2], [1.1, 0, -Math.PI / 2]] as const) {
        prop("stool", x + sx, y, z + sz, 0, 0.5);
        spot(`tavern-seat-${i}-${sx < 0 ? "w" : "e"}`, x + sx, y + 0.48, z + sz, yaw);
      }
    });
    // An oil lamp hanging over the counter (the tavern's second light).
    prop("oil_lamp", tx - hx + 1.4, y + 1.18, tz - 1.5, 0, 0.32);
    flames.push(makeFlame(scene, "tavern-lamp", v3(tx + 2.5, top - 0.9, tz - 1), { lit: true, intensity: 4, range: 8, size: 0.25, particles: 0 }, owned));
    kit.lathe(bronze, v3(tx + 2.5, top - 1.05, tz - 1), [[0.05, 0], [0.18, 0.08], [0.12, 0.16]], 8);
    line(rope, v3(tx + 2.5, top - 0.85, tz - 1), v3(tx + 2.5, top - 0.1, tz - 1), 0.012);
    anchors.set("story.lotus", v3(tx + hx - 0.7, y + 2.0, tz + 2.8));
    // Scratched words on the east wall (a light plaster panel).
    const graffiti = paintedTexture("graffiti", scene, 512, 256, (ctx, w, h) => {
      ctx.fillStyle = "#d9c6a4";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(60,45,30,0.85)";
      ctx.fillStyle = "rgba(60,45,30,0.85)";
      ctx.font = `italic 30px Georgia, serif`;
      ctx.fillText("ate the flowers on the", 24, 60);
      ctx.fillText("south island · forgot", 24, 100);
      ctx.fillText("her name · worth it", 24, 140);
      ctx.font = `24px Georgia, serif`;
      ctx.fillText("it was not.", 300, 210);
    });
    const graffitiMat = plainMaterial("graffiti", scene, "#ffffff", 0.9);
    graffitiMat.albedoTexture = graffiti;
    owned.push(graffiti, graffitiMat);
    kit.box(graffitiMat, v3(tx + hx - t - 0.02, y + 1.9, tz + 2.8), v3(0.02, 0.9, 1.8));
    // The vine terrace in front: posts, beams, leaves, two tables.
    for (const [px, pz] of [[tx - 6, tz - hz - 4], [tx + 6, tz - hz - 4], [tx - 6, tz - hz - 0.4], [tx + 6, tz - hz - 0.4]] as const) post(darkWood, px, y, pz, 0.09, 2.8, GROUP.prop);
    for (let k = 0; k < 6; k++) block(darkWood, tx, tz - hz - 0.6 - k * 0.7, y + 2.8, y + 2.92, 12.4, 0.12);
    for (let k = 0; k < 14; k++) kit.lathe(leaf, v3(tx - 5.6 + random() * 11.2, y + 3.0, tz - hz - 0.5 - random() * 3.6), [[0.1, -0.15], [0.7, 0], [0.6, 0.14], [0.1, 0.2]], 7);
    for (const [x, z] of [[tx - 3, tz - hz - 2.2], [tx + 3, tz - hz - 2.2]] as const) {
      prop("table", x, y, z, 0, 0.78);
      kit.collide(GROUP.prop, { kind: "box", centre: v3(x, y + 0.4, z), size: v3(1.3, 0.8, 0.8) });
      prop("stool", x - 1.1, y, z, 0, 0.5);
      prop("stool", x + 1.1, y, z, 0, 0.5);
      spot(`terrace-seat-${x < tx ? "w" : "e"}`, x - 1.1, y + 0.48, z, Math.PI / 2);
    }
  }

  // ---------------------------------------------------------------- the Shipyard
  {
    const y = 1.6;
    // The yard's sea wall and the slipway into the water.
    for (let x = 40; x < 84; x += 4) {
      if (x >= 62 && x < 74) continue;
      block(quay, x + 2, -96.4, -3.5, y - 0.02, 4.02, 1.2, 0, GROUP.solid, x * 0.2);
    }
    const [sx0, sx1] = LAYOUT.slipway.x;
    const slipLen = Math.abs(LAYOUT.slipway.z[1] - LAYOUT.slipway.z[0]);
    kit.box(deck, v3((sx0 + sx1) / 2, (y - 2.2) / 2 - 0.15, (LAYOUT.slipway.z[0] + LAYOUT.slipway.z[1]) / 2), v3(sx1 - sx0, 0.3, Math.hypot(slipLen, y + 2.2)), { pitch: Math.atan2(y + 2.2, slipLen) });
    // A hull in frame on the stocks: keel, curved ribs, the first strakes.
    const keelZ0 = -74, keelZ1 = -90, kx = 68, ky = y + 0.7;
    block(darkWood, kx, (keelZ0 + keelZ1) / 2, ky - 0.25, ky, 0.3, Math.abs(keelZ1 - keelZ0));
    for (let k = 0; k <= 10; k++) {
      const u = k / 10, z = keelZ0 + (keelZ1 - keelZ0) * u;
      const half = 2.2 * Math.pow(Math.sin(Math.PI * Math.min(0.98, Math.max(0.04, u))), 0.6);
      for (let j = 0; j < 6; j++) {
        const a0 = (j / 6) * (Math.PI / 2), a1 = ((j + 1) / 6) * (Math.PI / 2);
        for (const side of [-1, 1]) {
          const p0 = v3(kx + side * half * Math.sin(a0), ky + 2.2 * (1 - Math.cos(a0)), z), p1 = v3(kx + side * half * Math.sin(a1), ky + 2.2 * (1 - Math.cos(a1)), z);
          line(wood, p0, p1, 0.07);
        }
      }
      // Trestles under the hull.
      if (k % 3 === 1) block(darkWood, kx, z, y, ky - 0.25, 1.4, 0.3);
    }
    for (let s = 0; s < 3; s++) for (const side of [-1, 1]) {
      const a = (s / 6) * (Math.PI / 2) + 0.1;
      kit.box(planks, v3(kx + side * 1.9 * Math.sin(a), ky + 2.2 * (1 - Math.cos(a)) + 0.05, (keelZ0 + keelZ1) / 2 - 1), v3(0.06, 0.25, 11), { roll: side * a });
    }
    kit.collide(GROUP.solid, { kind: "box", centre: v3(kx, y + 1.4, (keelZ0 + keelZ1) / 2), size: v3(4.6, 2.8, 16.5) });
    footprint(kx, (keelZ0 + keelZ1) / 2, 4.6, 16.5, 0, "wood");
    // Scaffolding on both sides: posts, a walkway, ladders.
    for (const side of [-1, 1]) {
      const sx = kx + side * 3.4;
      for (let z = keelZ0 - 1; z >= keelZ1 + 1; z -= 3.2) post(wood, sx, y, z, 0.08, 3.6, GROUP.prop);
      block(deck, sx, (keelZ0 + keelZ1) / 2, y + 2.15, y + 2.25, 1.0, 14);
      prop("ladder", sx + side * 0.6, y, -79, side < 0 ? Math.PI / 2 : -Math.PI / 2, 2.6, side * -0.25);
    }
    spot("shipwright-a", kx - 2.6, y, -80, Math.PI / 2);
    spot("shipwright-b", kx + 2.6, y, -86, -Math.PI / 2);
    spot("nestor-slip", kx - 4.6, y, -74.5, Math.PI * 0.75);
    // Shear-legs crane lifting a timber.
    {
      const cx = 56, cz = -88;
      line(wood, v3(cx - 1.6, y, cz), v3(cx, y + 7, cz - 0.8), 0.12);
      line(wood, v3(cx + 1.6, y, cz), v3(cx, y + 7, cz - 0.8), 0.12);
      line(rope, v3(cx, y + 7, cz - 0.8), v3(cx, y + 0.3, cz + 6), 0.025);
      line(rope, v3(cx, y + 7, cz - 0.8), v3(cx, y + 3.2, cz - 2.4), 0.02);
      kit.lathe(darkWood, v3(cx, y + 6.6, cz - 0.9), [[0.14, 0], [0.16, 0.18], [0.14, 0.36]], 8);
      kit.box(planks, v3(cx, y + 2.9, cz - 2.4), v3(0.3, 0.3, 4.2), { yaw: 0.3 });
      kit.collide(GROUP.prop, { kind: "cylinder", base: v3(cx - 1.6, y, cz), height: 2, radius: 0.2 });
      kit.collide(GROUP.prop, { kind: "cylinder", base: v3(cx + 1.6, y, cz), height: 2, radius: 0.2 });
    }
    // Timber stacks, workbenches with tools, sails on a rack, the pitch cauldron.
    for (const [x, z, yaw] of [[46, -70, 0], [79, -70, 0.1], [80, -88, 1.5]] as const) {
      for (let k = 0; k < 9; k++) kit.box(planks, v3(x + ((k % 3) - 1) * 0.5 * Math.cos(yaw), y + 0.15 + Math.floor(k / 3) * 0.28, z - ((k % 3) - 1) * 0.5 * Math.sin(yaw)), v3(0.42, 0.25, 5.2), { yaw: yaw + (k % 2) * 0.02 });
      kit.collide(GROUP.prop, { kind: "box", centre: v3(x, y + 0.45, z), size: v3(1.6, 0.9, 5.4), yaw });
      footprint(x, z, 1.6, 5.4, yaw, "wood");
    }
    for (const [x, z, yaw] of [[52, -80, 0.2], [57, -73, -0.3]] as const) {
      prop("table", x, y, z, yaw, 0.82);
      kit.collide(GROUP.prop, { kind: "box", centre: v3(x, y + 0.42, z), size: v3(1.4, 0.84, 0.9), yaw });
      kit.box(iron, v3(x - 0.3, y + 0.86, z), v3(0.45, 0.04, 0.08), { yaw: yaw + 0.4 });
      kit.box(bronze, v3(x + 0.25, y + 0.88, z + 0.1), v3(0.18, 0.08, 0.06), { yaw: yaw - 0.2 });
      kit.box(wood, v3(x + 0.1, y + 0.87, z - 0.2), v3(0.6, 0.06, 0.1), { yaw });
      spot(`workbench-${x}`, x - 0.9 * Math.sin(yaw) , y, z - 0.9 * Math.cos(yaw), yaw);
    }
    for (let k = 0; k < 3; k++) {
      post(darkWood, 43 + k * 2, y, -91, 0.07, 3.2, GROUP.prop);
    }
    block(darkWood, 45, -91, y + 3.1, y + 3.2, 5, 0.1);
    kit.box(linen, v3(44, y + 1.9, -91.05), v3(1.9, 2.4, 0.03), { roll: 0.02 });
    kit.box(crimson, v3(46, y + 1.9, -91.05), v3(1.9, 2.4, 0.03), { roll: -0.03 });
    kit.lathe(iron, v3(47, y, -76), [[0.5, 0.2], [0.62, 0.5], [0.58, 0.9], [0.5, 0.95]], 12, {}, GROUP.prop);
    block(ember, 47, -76, y, y + 0.22, 0.9, 0.9);
    flames.push(makeFlame(scene, "pitch-fire", v3(47, y + 0.25, -76), { lit: true, intensity: 0, range: 0.1, size: 0.55, particles: input.particles }, owned));
    for (let k = 0; k < 4; k++) prop("barrel", 44 + k * 0.9, y, -82, random() * 6, 0.9);
    spot("nestor-ship", 27, QUAY_Y, -110.5, Math.PI / 2);
    footprint(62, -81, 0, 0, 0, "wood");
  }

  // ---------------------------------------------------------------- the player's ship
  const shipDef = LAYOUT.ship;
  const ship = new PlayerShip(scene, { hull, deck, wood, bronze, rope, linen }, v3(shipDef.at[0], 0, shipDef.at[1]), shipDef.yaw, shipDef.length, shipDef.beam);
  // The ship's colliders in world space (static: she is moored).
  {
    const yaw = shipDef.yaw;
    const toWorld = local(shipDef.at[0], shipDef.at[1], 0, yaw);
    for (const { group, parts } of ship.fixedColliders) {
      for (const p of parts) {
        if (p.kind !== "box") continue;
        kit.collide(group, { kind: "box", centre: toWorld(p.centre.x, p.centre.y, p.centre.z), size: p.size.clone(), yaw: (p.yaw ?? 0) + yaw, pitch: p.pitch, roll: p.roll });
      }
    }
    // Rails along both sides of the deck (a gap at the gangway).
    const L = shipDef.length, B = shipDef.beam, Dk = shipDef.deck;
    const gangLocal = shipDef.at[1] - shipDef.gangwayZ; // local z of the gangway (yaw = pi flips z)
    for (const side of [-1, 1]) {
      for (let z = -L * 0.38; z < L * 0.38; z += 1.5) {
        if (side === 1 && Math.abs(z + 0.75 - gangLocal) < 1.3) continue;
        const c = toWorld(side * (B * 0.43), Dk + 0.5, z + 0.75);
        kit.collide(GROUP.prop, { kind: "box", centre: c, size: v3(0.2, 1.0, 1.5), yaw });
      }
      kit.collide(GROUP.solid, { kind: "box", centre: toWorld(side * B * 0.5, 0.2, 0), size: v3(0.3, 2.6, L * 0.9), yaw });
    }
    // The gangway from the Long Pier to the deck.
    const pierEdge = v3(LAYOUT.piers[1].x[1], QUAY_Y, shipDef.gangwayZ);
    const deckEdge = toWorld(B * 0.36, Dk, gangLocal);
    const mid = pierEdge.add(deckEdge).scale(0.5);
    const dx = deckEdge.x - pierEdge.x, dy = deckEdge.y - pierEdge.y;
    const len = Math.hypot(dx, dy) + 0.8;
    kit.box(planks, v3(mid.x, mid.y + 0.04, mid.z), v3(len, 0.08, 1.1), { roll: Math.atan2(dy, dx) });
    kit.collide(GROUP.solid, { kind: "box", centre: v3(mid.x, mid.y - 0.06, mid.z), size: v3(len, 0.2, 1.1), roll: Math.atan2(dy, dx) });
    for (const s of [-0.55, 0.55]) line(rope, v3(pierEdge.x, QUAY_Y + 0.9, pierEdge.z + s), v3(deckEdge.x, Dk + 0.9, deckEdge.z + s), 0.015);
    // Mooring lines to the pier bollards.
    for (const lz of [-L * 0.4, L * 0.42]) line(rope, toWorld(B * 0.42, Dk + 0.3, lz), v3(LAYOUT.piers[1].x[1] - 0.25, QUAY_Y + 0.7, shipDef.at[1] - lz), 0.025);
    spot("ship-helm", toWorld(0, Dk + 0.3, -L * 0.36).x, Dk + 0.3, toWorld(0, Dk + 0.3, -L * 0.36).z, 0);
    spot("ship-crew-a", toWorld(-1.2, Dk, 2.5).x, Dk, toWorld(-1.2, Dk, 2.5).z, Math.PI / 2);
    spot("ship-crew-b", toWorld(1.0, Dk, -1.5).x, Dk, toWorld(1.0, Dk, -1.5).z, -Math.PI / 2);
    footprint(shipDef.at[0], shipDef.at[1], B, L, 0, "wood");
  }

  // ---------------------------------------------------------------- the Training Grounds
  const training = (() => {
    const y = 9, cx = 53, cz = -33;
    block(sandFloor, cx, cz, y - 0.3, y + 0.03, 36, 24);
    // Low timber edging.
    for (const [x, z, w, d] of [[cx, cz - 12, 36, 0.2], [cx, cz + 12, 36, 0.2], [cx - 18, cz, 0.2, 24], [cx + 18, cz, 0.2, 24]] as const) block(wood, x, z, y, y + 0.18, w, d);
    // The marker platform: a ramp up to a raised deck.
    const px = 65, pz = -25;
    block(deck, px, pz, y, y + 1.6, 4, 4, 0, GROUP.solid);
    for (const [lx, lz] of [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]] as const) post(darkWood, px + lx, y, pz + lz, 0.1, 1.7);
    kit.box(planks, v3(px - 4.5, y + 0.8, pz), v3(5.6, 0.12, 1.6), { roll: Math.atan2(1.6, 5.2) });
    kit.collide(GROUP.solid, { kind: "box", centre: v3(px - 4.5, y + 0.74, pz), size: v3(5.6, 0.2, 1.6), roll: Math.atan2(1.6, 5.2) });
    const marker = v3(px, y + 1.6, pz);
    // The hurdle: a bar on two posts.
    const hx0 = 52, hx1 = 57, hz = -39, hh = 0.62;
    for (const x of [hx0, hx1]) post(darkWood, x, y, hz, 0.07, hh + 0.1, GROUP.prop);
    kit.lathe(wood, v3((hx0 + hx1) / 2, y + hh, hz), [[0.05, -(hx1 - hx0) / 2], [0.05, (hx1 - hx0) / 2]], 6, { roll: Math.PI / 2 });
    kit.collide(GROUP.prop, { kind: "box", centre: v3((hx0 + hx1) / 2, y + hh / 2, hz), size: v3(hx1 - hx0, hh, 0.15) });
    // Sprint gates: pairs of posts with pennants.
    const gates = [v3(40, y, -42), v3(66, y, -43), v3(68, y, -30), v3(42, y, -24)];
    for (const [i, gp] of gates.entries()) {
      for (const s of [-1.4, 1.4]) {
        post(darkWood, gp.x + s, y, gp.z, 0.07, 2.4, GROUP.prop);
        kit.box(i % 2 ? crimson : navy, v3(gp.x + s + 0.3, y + 2.1, gp.z), v3(0.6, 0.35, 0.02));
      }
    }
    // Wooden targets along the east side and racks of practice spears.
    for (let k = 0; k < 3; k++) {
      const tz = -40 + k * 5;
      post(darkWood, 70.5, y, tz, 0.08, 1.4, GROUP.prop);
      kit.lathe(straw, v3(70.5, y + 1.6, tz), [[0, -0.08], [0.55, -0.06], [0.58, 0.0], [0.55, 0.06], [0, 0.08]], 16, { roll: Math.PI / 2 });
      kit.lathe(crimson, v3(70.38, y + 1.6, tz), [[0, -0.01], [0.18, 0], [0, 0.01]], 12, { roll: Math.PI / 2 });
    }
    for (let k = 0; k < 2; k++) {
      const rx = 38 + k * 0.1, rz = -36 + k * 6;
      post(darkWood, rx, y, rz - 1, 0.06, 1.6);
      post(darkWood, rx, y, rz + 1, 0.06, 1.6);
      block(darkWood, rx, rz, y + 1.3, y + 1.4, 0.1, 2.2);
      for (let s = 0; s < 6; s++) kit.box(wood, v3(rx + 0.12, y + 1.2, rz - 0.8 + s * 0.32), v3(0.04, 2.4, 0.04), { roll: -0.12 });
      kit.collide(GROUP.prop, { kind: "box", centre: v3(rx, y + 0.8, rz), size: v3(0.4, 1.6, 2.4) });
    }
    block(wood, 48, -21.5, y, y + 0.45, 4, 0.5, 0, GROUP.prop);
    spot("leon", 45, y, -31, Math.PI / 2);
    spot("trainee-a", 60, y, -37, Math.PI / 2);
    spot("trainee-b", 68.4, y, -35, Math.PI / 2);
    footprint(px, pz, 4, 4, 0, "wood");
    return { marker, hurdle: { a: v3(hx0, y, hz), b: v3(hx1, y, hz), height: hh }, gates };
  })();

  // ---------------------------------------------------------------- the Temple of Athena
  {
    const y = TEMPLE_Y, cx = 5, cz = 34;
    const W = 14, L = 21;
    // Paved precinct.
    block(paving, 5, 33, y - 0.4, y + 0.03, 38, 26, 0, 0, 0.4);
    // The three-stepped base (krepis).
    for (let s = 0; s < 3; s++) block(marble, cx, cz, y, y + 0.4 * (s + 1), W + 3 - s * 1.0, L + 3 - s * 1.0, 0, GROUP.solid, s);
    const floor = y + 1.2;
    // A marble ramp up the middle of the front steps (as at Aphaia on Aegina): the way the
    // procession and the townspeople climb. Its top line clears every step's nosing; its foot
    // sits flush on the stair head and its head flush on the stylobate, so no end face stands
    // proud (a raised lip reads as a ledge to the navigation mesh and cuts the precinct off).
    {
      const zFoot = 19.4, yFoot = 21.77, zHead = cz - (L + 3) / 2 + 1.14, yHead = floor;
      const run = zHead - zFoot, riseR = yHead - yFoot, slope = Math.atan2(riseR, run);
      const t = 0.5, len = Math.hypot(run, riseR);
      const centre = v3(cx, (yFoot + yHead) / 2 - (t / 2) / Math.cos(slope), (zFoot + zHead) / 2);
      kit.box(marble, centre, v3(6, t, len), { pitch: -slope }, GROUP.solid, 0.6);
    }
    footprint(cx, cz, W + 3, L + 3, 0, "temple");
    // Peristyle: 6 across the front and back, 9 along the sides.
    const colR = 0.62, colH = 6.4;
    const across = 6, along = 9;
    const xs = Array.from({ length: across }, (_, i) => cx - W / 2 + 0.9 + (i * (W - 1.8)) / (across - 1));
    const zs = Array.from({ length: along }, (_, i) => cz - L / 2 + 0.9 + (i * (L - 1.8)) / (along - 1));
    const column = (x: number, z: number) => kit.lathe(marble, v3(x, floor, z), [[colR * 1.06, 0], [colR, 0.3], [colR * 0.84, colH - 0.6], [colR * 1.1, colH - 0.35], [colR * 1.25, colH - 0.15], [colR * 1.25, colH]], 18, {}, GROUP.solid, 20);
    for (const x of xs) {
      column(x, zs[0]);
      column(x, zs[along - 1]);
    }
    for (const z of zs.slice(1, -1)) {
      column(xs[0], z);
      column(xs[across - 1], z);
    }
    // Entablature: architrave with an inscription, frieze, cornice.
    const ent = floor + colH;
    const insc = paintedTexture("temple-inscription", scene, 1024, 128, (ctx, w, h) => carveText(ctx, w, h, ["TO THE KEEPERS · WHO BRING THE WANDERER HOME"], "#ece6d9"));
    const inscMat = plainMaterial("temple-inscription", scene, "#ffffff", 0.55);
    inscMat.albedoTexture = insc;
    owned.push(insc, inscMat);
    block(marble, cx, cz, ent, ent + 0.9, W, L);
    kit.box(inscMat, v3(cx, ent + 0.45, cz - L / 2 - 0.02), v3(W - 1, 0.6, 0.02));
    block(ashlar, cx, cz, ent + 0.9, ent + 1.7, W + 0.2, L + 0.2);
    // Triglyph blocks along the frieze (dark marks).
    for (let k = 0; k < 14; k++) kit.box(darkWood, v3(cx - W / 2 + 0.5 + k * ((W - 1) / 13), ent + 1.3, cz - L / 2 - 0.12), v3(0.32, 0.65, 0.04));
    block(marble, cx, cz, ent + 1.7, ent + 1.95, W + 0.6, L + 0.6);
    // Pediments and the tiled roof.
    const rh = 2.2, hw = W / 2 + 0.3, hl = L / 2 + 0.3;
    {
      const pos = [-hw, 0, -hl, 0, rh, -hl, 0, rh, hl, -hw, 0, hl, hw, 0, -hl, 0, rh, -hl, 0, rh, hl, hw, 0, hl];
      const nx = rh / Math.hypot(rh, hw), ny = hw / Math.hypot(rh, hw);
      kit.raw(roof, v3(cx, ent + 1.95, cz), {}, pos, [-nx, ny, 0, -nx, ny, 0, -nx, ny, 0, -nx, ny, 0, nx, ny, 0, nx, ny, 0, nx, ny, 0, nx, ny, 0], [0, 0, 1.5, 0, 1.5, L / 2, 0, L / 2, 0, 0, 1.5, 0, 1.5, L / 2, 0, L / 2], [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7]);
      for (const zEnd of [-hl, hl]) {
        const p = [-hw, 0, 0, hw, 0, 0, 0, rh, 0];
        kit.raw(marble, v3(cx, ent + 1.95, cz + zEnd), {}, p, [0, 0, Math.sign(zEnd), 0, 0, Math.sign(zEnd), 0, 0, Math.sign(zEnd)], [0, 0, W / 2, 0, W / 4, rh / 2], zEnd < 0 ? [0, 2, 1] : [0, 1, 2]);
      }
    }
    kit.collide(GROUP.solid, { kind: "box", centre: v3(cx, ent + 1.5, cz), size: v3(W + 0.6, 3.4, L + 0.6) });
    // The cella: walls with a wide door at the front, the goddess inside.
    const cz0 = cz - L / 2 + 3.6, cz1 = cz + L / 2 - 2.6, cw = W - 4.4;
    block(ashlar, cx - cw / 2, (cz0 + cz1) / 2, floor, ent, 0.6, cz1 - cz0, 0, GROUP.solid);
    block(ashlar, cx + cw / 2, (cz0 + cz1) / 2, floor, ent, 0.6, cz1 - cz0, 0, GROUP.solid);
    block(ashlar, cx, cz1, floor, ent, cw + 0.6, 0.6, 0, GROUP.solid);
    for (const s of [-1, 1]) block(ashlar, cx + s * (cw / 4 + 0.85), cz0, floor, ent, cw / 2 - 1.7 + 0.3, 0.6, 0, GROUP.solid);
    block(ashlar, cx, cz0, floor + 4.6, ent, 3.4, 0.6, 0, GROUP.solid);
    block(paving, cx, (cz0 + cz1) / 2, floor - 0.05, floor + 0.02, cw, cz1 - cz0);
    // Athena: on her plinth, helmeted, spear and shield, owl at her feet.
    const ax = cx, az = cz1 - 2.6;
    block(marble, ax, az, floor, floor + 1.1, 1.8, 1.6, 0, GROUP.solid);
    const sy = floor + 1.1;
    kit.lathe(marble, v3(ax, sy, az), [[0.62, 0], [0.56, 0.6], [0.48, 1.4], [0.42, 2.1], [0.48, 2.5], [0.36, 2.75], [0.16, 2.85]], 18);
    kit.lathe(marble, v3(ax, sy + 2.85, az), [[0.12, 0], [0.13, 0.15], [0.19, 0.22], [0.2, 0.38], [0.15, 0.52], [0.0, 0.56]], 12);
    kit.lathe(bronze, v3(ax, sy + 3.12, az), [[0.22, 0], [0.23, 0.14], [0.16, 0.26], [0.0, 0.3]], 12);
    kit.box(crimson, v3(ax, sy + 3.5, az - 0.05), v3(0.08, 0.32, 0.6));
    kit.lathe(bronze, v3(ax + 0.75, sy, az + 0.05), [[0.035, 0], [0.035, 3.9], [0.07, 4.0], [0.0, 4.35]], 6);
    kit.lathe(bronze, v3(ax - 0.62, sy + 0.95, az - 0.15), [[0.0, 0], [0.62, 0.03], [0.66, 0.1], [0.6, 0.14]], 22, { roll: Math.PI / 2, yaw: 0.25 });
    kit.box(marble, v3(ax + 0.42, sy + 2.0, az - 0.2), v3(0.14, 0.75, 0.14), { pitch: -0.5 });
    kit.lathe(oldBronze, v3(ax - 0.3, floor + 1.1, az - 0.55), [[0.12, 0], [0.14, 0.12], [0.11, 0.26], [0.13, 0.34], [0.0, 0.38]], 10);
    anchors.set("temple.owl", v3(ax, floor + 0.9, az - 1.05));
    spot("worshipper", ax, floor, az - 3.2, 0);
    // Braziers on tripods on the lowest step, either side of the ramp (the temple's two
    // lights). Clear of the stair head, so the precinct paving stays open on both sides.
    const by = y + 0.4;
    for (const bx of [0.2, 9.8]) {
      const b = v3(bx, by, 22.55);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        line(bronze, v3(b.x + Math.cos(a) * 0.4, by, b.z + Math.sin(a) * 0.4), v3(b.x, by + 1.25, b.z), 0.03);
      }
      kit.lathe(bronze, v3(b.x, by + 1.2, b.z), [[0.1, 0], [0.42, 0.18], [0.5, 0.3]], 14);
      kit.collide(GROUP.prop, { kind: "cylinder", base: v3(b.x, by, b.z), height: 1.5, radius: 0.45 });
      flames.push(makeFlame(scene, `brazier-${bx}`, v3(b.x, by + 1.45, b.z), { lit: true, intensity: 6, range: 12, size: 0.8, particles: input.particles }, owned));
    }
    spot("kallista", 5, y, 23.4, Math.PI);
    // Where she stands to tend each brazier: on the paving below it, facing it.
    spot("kallista-brazier-w", -0.8, y, 21.3, Math.atan2(1.0, 1.25));
    spot("kallista-brazier-e", 10.8, y, 21.3, Math.atan2(-1.0, 1.25));
    // Banners on tall poles beside the stair head.
    banner(-2, y, 20.6, crimson, 5.2, 0);
    banner(12, y, 20.6, navy, 5.2, 0);
    // The frieze stele: the contest of the gods, carved.
    {
      const fx = -8, fz = 24.2;
      block(marble, fx, fz, y, y + 3.4, 4.2, 0.5, 0, GROUP.solid);
      const relief = paintedTexture("frieze", scene, 1024, 640, (ctx, w, h) => paintFrieze(ctx, w, h));
      const reliefMat = plainMaterial("frieze", scene, "#ffffff", 0.6);
      reliefMat.albedoTexture = relief;
      owned.push(relief, reliefMat);
      kit.box(reliefMat, v3(fx, y + 1.9, fz - 0.26), v3(3.8, 2.4, 0.02));
      anchors.set("temple.frieze", v3(fx, y + 1.9, fz - 0.6));
    }
    // The votive shrine (a small naiskos) with offerings.
    {
      const sx = 18.4, sz = 30;
      block(marble, sx, sz, y, y + 0.8, 2.2, 1.6, 0, GROUP.solid);
      for (const dz of [-0.7, 0.7]) kit.lathe(marble, v3(sx - 0.8, y + 0.8, sz + dz), [[0.14, 0], [0.12, 1.6], [0.17, 1.7]], 10);
      block(marble, sx, sz, y + 2.5, y + 2.75, 2.2, 1.8);
      block(ashlar, sx + 0.9, sz, y + 0.8, y + 2.5, 0.3, 1.6);
      kit.lathe(terracotta, v3(sx - 0.2, y + 0.8, sz - 0.3), [[0.1, 0], [0.13, 0.1], [0.05, 0.22]], 8);
      kit.box(wood, v3(sx - 0.1, y + 0.88, sz + 0.25), v3(0.5, 0.12, 0.16));
      kit.lathe(oldBronze, v3(sx + 0.3, y + 0.8, sz + 0.1), [[0.07, 0], [0.08, 0.1], [0.06, 0.2], [0.0, 0.24]], 8);
      kit.lathe(lanternGlow, v3(sx - 0.35, y + 0.8, sz + 0.5), [[0.03, 0], [0.04, 0.05], [0.0, 0.1]], 6);
      anchors.set("temple.shrine", v3(sx - 1.1, y + 1.2, sz));
    }
    // Dust in the light of the cella.
    const dust = new ParticleSystem("temple-dust", Math.round(70 * Math.max(0.3, input.particles)), scene);
    dust.particleTexture = dotTexture(scene, owned);
    dust.emitter = v3(cx, floor + 2.4, (cz0 + cz1) / 2);
    dust.minEmitBox = v3(-cw / 2 + 0.6, -1.5, -(cz1 - cz0) / 2 + 0.6);
    dust.maxEmitBox = v3(cw / 2 - 0.6, 2.4, (cz1 - cz0) / 2 - 0.6);
    dust.color1 = new Color4(1, 0.92, 0.75, 0.12);
    dust.color2 = new Color4(1, 0.85, 0.6, 0.08);
    dust.colorDead = new Color4(1, 0.85, 0.6, 0);
    dust.minSize = 0.015;
    dust.maxSize = 0.04;
    dust.minLifeTime = 4;
    dust.maxLifeTime = 8;
    dust.emitRate = 9 * Math.max(0.3, input.particles);
    dust.gravity = v3(0, 0.02, 0);
    dust.direction1 = v3(-0.05, -0.02, -0.05);
    dust.direction2 = v3(0.05, 0.05, 0.05);
    dust.minEmitPower = 0.02;
    dust.maxEmitPower = 0.08;
    dust.updateSpeed = 1 / 60;
    dust.start();
    ambient.push(dust);
  }

  // Washing lines between houses on the west terraces.
  for (const [x0, z0, x1, z1, y] of [[-70, -44, -64, -44.5, 7], [-55, -19, -49, -19.5, 10.5], [-62, 2, -56, 2.4, 14]] as const) {
    const a = v3(x0, y + 2.6, z0), b = v3(x1, y + 2.6, z1);
    post(darkWood, x0, y, z0, 0.05, 2.7);
    post(darkWood, x1, y, z1, 0.05, 2.7);
    line(rope, a, b, 0.012);
    for (let k = 1; k < 5; k++) {
      const p = Vector3.Lerp(a, b, k / 5);
      kit.box([linen, crimson, teal, saffron][k % 4], v3(p.x, p.y - 0.4, p.z), v3(0.7, 0.75, 0.02), { yaw: Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2 });
    }
  }
  // Spots where townspeople stand and work around the town.
  spot("doros-pier", -41, QUAY_Y, -101.5, Math.PI);
  spot("doros-mend", -46.5, QUAY_Y, -95, 0.3);
  spot("doros-cast", -41, QUAY_Y, -116.8, Math.PI);
  spot("doros-mole", -9.2, QUAY_Y, -103.2, Math.PI * 0.85);
  spot("fishmonger", -22.8, AGORA_Y, -70, Math.PI / 2);
  spot("potter", 10.8, AGORA_Y, -70, -Math.PI / 2);
  spot("guard-harbour", -30, QUAY_Y, -90, 0);
  spot("guard-agora", -2, AGORA_Y, -45, Math.PI);
  spot("waterer", -66, 10.5, -21, 0);
  spot("watering-pots", -66, 10.5, -22.4, Math.PI);

  // ---------------------------------------------------------------- vegetation
  const nature = input.nature;
  const inBuilt = (x: number, z: number, pad = 1.2) => {
    for (const f of footprints) {
      const dx = x - f.x, dz = z - f.z;
      const c = Math.cos(-f.yaw), s = Math.sin(-f.yaw);
      const lx = dx * c + dz * s, lz = -dx * s + dz * c;
      if (Math.abs(lx) < f.w / 2 + pad && Math.abs(lz) < f.d / 2 + pad) return true;
    }
    for (const t of LAYOUT.terraces) if (Math.abs(x - t.at[0]) < t.half[0] + pad && Math.abs(z - t.at[1]) < t.half[1] + pad) return true;
    for (const f of LAYOUT.flights) {
      const dx = f.to[0] - f.from[0], dz = f.to[1] - f.from[1];
      const len2 = dx * dx + dz * dz || 1;
      const k = Math.max(0, Math.min(1, ((x - f.from[0]) * dx + (z - f.from[1]) * dz) / len2));
      if (Math.hypot(x - f.from[0] - dx * k, z - f.from[1] - dz * k) < f.width / 2 + pad + 0.6) return true;
    }
    return false;
  };
  const scatter = (count: number, accept: (x: number, z: number) => number, place: (x: number, z: number) => Instance | null, minGap = 0) => {
    const out: Instance[] = [];
    const R = 150;
    for (let tries = 0; tries < count * 40 && out.length < count; tries++) {
      const x = (random() - 0.5) * 2 * R, z = -130 + random() * 230;
      if (!field.contains(x, z, 6) || random() > accept(x, z)) continue;
      if (minGap && out.some(o => Math.hypot(o.x - x, o.z - z) < minGap)) continue;
      const inst = place(x, z);
      if (inst) out.push(inst);
    }
    return out;
  };
  const hillside = (x: number, z: number) => {
    const h = g(x, z);
    if (h < 2.4 || inBuilt(x, z) || field.pavedAt(x, z) > 0.2 || field.pathinessAt(x, z) > 0.3) return 0;
    return 1 - smoothstep(0.35, 0.6, field.slopeAt(x, z));
  };
  const olive = nature.get("TwistedTree_1");
  const pine = nature.get("Pine_5");
  for (const name of ["TwistedTree_1", "TwistedTree_3", "TwistedTree_5"]) {
    const m = nature.get(name);
    nature.scatter(name, scatter(14, (x, z) => hillside(x, z) * (z > -60 ? 1 : 0.3), (x, z) => ({ x, y: g(x, z) - 0.1, z, yaw: random() * 6.28, scale: (3.6 + random() * 1.6) / Math.max(0.1, m.height) }), 6)).forEach(mesh => casters.push(mesh));
  }
  void olive;
  // Cypresses: tall and narrow, in lines along the temple hill and the terraces.
  const cypress = scatter(26, (x, z) => hillside(x, z) * (z > -50 ? 1 : 0.2), (x, z) => ({ x, y: g(x, z) - 0.1, z, yaw: random() * 6.28, scale: (8 + random() * 3) / Math.max(0.1, pine.height) * 0.42, stretch: 2.4 }), 5);
  for (const [x, z] of [[-16, 20], [-16, 28], [-16, 36], [26, 20], [26, 28], [26, 36], [-30, -36], [20, -36]] as const) cypress.push({ x, y: g(x, z) - 0.1, z, yaw: random() * 6, scale: (9 / Math.max(0.1, pine.height)) * 0.42, stretch: 2.4 });
  nature.scatter("Pine_5", cypress).forEach(mesh => casters.push(mesh));
  for (const name of ["Bush_Common", "Bush_Common_Flowers"]) {
    const m = nature.get(name);
    nature.scatter(name, scatter(60, (x, z) => hillside(x, z), (x, z) => ({ x, y: g(x, z) - 0.05, z, yaw: random() * 6.28, scale: (0.7 + random() * 0.6) / Math.max(0.05, m.height) }))).forEach(mesh => casters.push(mesh));
  }
  const grassCount = Math.round(1400 * input.grass);
  for (const name of ["Grass_Wispy_Short", "Grass_Wispy_Tall", "Grass_Common_Short"]) {
    const m = nature.get(name);
    nature.scatter(name, scatter(Math.round(grassCount / 3), (x, z) => hillside(x, z) * (field.layerAt(x, z) === "meadow" ? 1 : 0.1), (x, z) => ({ x, y: g(x, z) - 0.03, z, yaw: random() * 6.28, scale: (0.4 + random() * 0.3) / Math.max(0.02, m.height) })), { range: input.grassDistance });
  }
  for (const name of ["Flower_3_Group", "Flower_4_Group"]) {
    const m = nature.get(name);
    nature.scatter(name, scatter(Math.round(120 * input.grass), (x, z) => hillside(x, z), (x, z) => ({ x, y: g(x, z) - 0.02, z, yaw: random() * 6.28, scale: (0.3 + random() * 0.2) / Math.max(0.02, m.height) })), { range: input.grassDistance });
  }
  // Rocks on the shoulders of the hill.
  for (const name of ["Rock_Medium_1", "Rock_Medium_2"]) {
    const m = nature.get(name);
    nature.scatter(name, scatter(16, (x, z) => (g(x, z) > 3 && !inBuilt(x, z, 2) && field.slopeAt(x, z) > 0.12 ? 1 : 0), (x, z) => ({ x, y: g(x, z) - 0.25, z, yaw: random() * 6.28, scale: (0.9 + random() * 1.2) / Math.max(0.05, m.height) }))).forEach(mesh => casters.push(mesh));
  }
  // Olives in the agora planters.
  for (const [x, z] of [[-27, -73], [15, -43], [-27, -43], [15, -64]] as const) nature.scatter("TwistedTree_3", [{ x, y: AGORA_Y + 0.6, z, yaw: random() * 6, scale: 3.4 / Math.max(0.1, nature.get("TwistedTree_3").height) }]).forEach(mesh => casters.push(mesh));

  // Tune the packs' materials once (shared with the shore when it loads again: idempotent).
  for (const lib of [nature, pack]) {
    for (const model of lib.models.values()) {
      for (const mesh of model.meshes) {
        const m = mesh.material as PBRMaterial | null;
        if (!m || (m as unknown as { _owTuned?: boolean })._owTuned) continue;
        (m as unknown as { _owTuned?: boolean })._owTuned = true;
        const n = m.name.toLowerCase();
        const plugin = worldPlugin(m);
        if (/leaves_twisted/.test(n)) {
          m.albedoColor = new Color3(0.4, 0.46, 0.3);
          plugin?.setSurface("wind");
          if (plugin) plugin.sway = 0.025;
        } else if (/leaves_pine/.test(n)) {
          // Cypress: dark, blue-green.
          m.albedoColor = new Color3(0.2, 0.3, 0.2);
          plugin?.setSurface("wind");
          if (plugin) plugin.sway = 0.03;
        } else if (/leaves|flowers|grass|fern/.test(n)) {
          plugin?.setSurface("wind");
          if (plugin) plugin.sway = /grass/.test(n) ? 0.22 : 0.15;
          if (/grass/.test(n)) m.albedoColor = new Color3(0.95, 0.88, 0.55);
          if (/flowers/.test(n)) m.albedoColor = new Color3(1.0, 0.45, 0.8);
        } else if (/bark/.test(n)) m.albedoColor = new Color3(0.78, 0.72, 0.66);
        else if (/^rocks$|pathrocks/.test(n)) m.albedoColor = new Color3(2.6, 2.0, 2.1);
        m.environmentIntensity = 0.85;
      }
    }
  }

  // ---------------------------------------------------------------- props, gulls, smoke
  for (const [name, list] of placed) pack.scatter(name, list).forEach(mesh => casters.push(mesh));

  const gullMat = plainMaterial("gull", scene, "#f2f0ea", 0.8);
  owned.push(gullMat);
  const gulls: { node: TransformNode; wings: Mesh[]; centre: Vector3; radius: number; speed: number; phase: number; height: number }[] = [];
  for (let i = 0; i < 9; i++) {
    const node = new TransformNode(`gull-${i}`, scene);
    const wings: Mesh[] = [];
    for (const side of [-1, 1]) {
      const wing = new Mesh(`gull-wing-${i}-${side}`, scene);
      const wk = new Kit(scene);
      wk.box(gullMat, v3(side * 0.32, 0, 0), v3(0.62, 0.02, 0.18));
      for (const b of wk.build("gull-wing")) {
        b.parent = wing;
        b.unfreezeWorldMatrix();
        owned.push(b);
      }
      wing.parent = node;
      wings.push(wing);
      owned.push(wing);
    }
    const body = new Kit(scene);
    body.lathe(gullMat, v3(0, 0, -0.18), [[0.0, 0], [0.07, 0.08], [0.06, 0.3], [0.0, 0.42]], 6, { pitch: Math.PI / 2 });
    for (const b of body.build("gull-body")) {
      b.parent = node;
      b.unfreezeWorldMatrix();
      owned.push(b);
    }
    owned.push(node);
    gulls.push({ node, wings, centre: v3(-20 + (i % 3) * 22, 0, -100 + Math.floor(i / 3) * 12), radius: 8 + (i % 4) * 4, speed: 0.25 + (i % 3) * 0.07, phase: i * 0.9, height: 10 + (i % 4) * 4 });
  }
  // Chimney smoke from the tavern and a house or two.
  for (const [x, y, z] of [[LAYOUT.tavern.at[0] + 2, 2 + 4.2 + 2.4, LAYOUT.tavern.at[1] + LAYOUT.tavern.half[1] - 0.6], [-56, 14 + 6.4, 8.5]] as const) {
    const smoke = new ParticleSystem("smoke", Math.round(60 * Math.max(0.3, input.particles)), scene);
    smoke.particleTexture = dotTexture(scene, owned);
    smoke.emitter = v3(x, y, z);
    smoke.color1 = new Color4(0.75, 0.73, 0.7, 0.16);
    smoke.color2 = new Color4(0.6, 0.6, 0.6, 0.12);
    smoke.colorDead = new Color4(0.7, 0.7, 0.7, 0);
    smoke.minSize = 0.4;
    smoke.maxSize = 1.1;
    smoke.minLifeTime = 3;
    smoke.maxLifeTime = 6;
    smoke.emitRate = 7 * Math.max(0.3, input.particles);
    smoke.gravity = v3(0.25, 0.3, 0.15);
    smoke.direction1 = v3(-0.1, 0.5, -0.1);
    smoke.direction2 = v3(0.1, 0.8, 0.1);
    smoke.minEmitPower = 0.3;
    smoke.maxEmitPower = 0.6;
    smoke.updateSpeed = 1 / 60;
    smoke.start();
    ambient.push(smoke);
  }

  // ---------------------------------------------------------------- finish
  const meshes = kit.build("ithaca");
  for (const m of meshes) casters.push(m);
  const navParts: ColliderPart[] = [];
  for (const [group, parts] of kit.colliders) {
    physics.addCompound(`ithaca-${group}`, parts, group);
    navParts.push(...parts);
  }
  for (const m of meshes) owned.push(m);
  for (const m of ship.meshes) casters.push(m);
  ship.onRebuilt = list => {
    for (const m of list) if (!casters.includes(m)) casters.push(m);
  };

  const onPier = (x: number, z: number) => LAYOUT.piers.some(p => x >= p.x[0] - 0.2 && x <= p.x[1] + 0.2 && z <= p.z[0] && z >= p.z[1]);
  const onDeck = (x: number, z: number) => Math.abs(x - shipDef.at[0]) < shipDef.beam / 2 && Math.abs(z - shipDef.at[1]) < shipDef.length / 2;
  const inTavern = (x: number, z: number) => Math.abs(x - LAYOUT.tavern.at[0]) < LAYOUT.tavern.half[0] && Math.abs(z - LAYOUT.tavern.at[1]) < LAYOUT.tavern.half[1];
  const surfaceAt = (x: number, z: number, y: number): FootSurface | null => {
    if (onPier(x, z) || onDeck(x, z) || inTavern(x, z)) return "wood";
    if (Math.abs(x - 53) < 18 && Math.abs(z + 33) < 12 && Math.abs(y - 9) < 0.5) return "sand";
    if (y > g(x, z) + 0.08) return "stone";
    return null;
  };

  return {
    anchors,
    casters,
    flames,
    pickups,
    cave: { centre: v3(0, -100, 0), half: v3(1, 1, 1), yaw: 0 },
    ambient,
    surfaces: [],
    surfaceAt,
    indoorAt: (x: number, z: number, y: number) => inTavern(x, z) && y < 2 + 3.5,
    ship,
    spots,
    navParts,
    training,
    footprints,
    paintMap(ctx, px, metre) {
      ctx.save();
      // Quays, piers and the mole.
      ctx.fillStyle = "rgba(226,214,188,0.9)";
      const rect = (x0: number, z0: number, x1: number, z1: number) => {
        const [a, b] = px(x0, z0), [c, d] = px(x1, z1);
        ctx.fillRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
      };
      rect(-66, -100, 46, -84);
      rect(LAYOUT.mole.x[0], LAYOUT.mole.z[0], LAYOUT.mole.x[1], LAYOUT.mole.z[1]);
      ctx.fillStyle = "rgba(140,104,70,0.95)";
      for (const p of LAYOUT.piers) rect(p.x[0], p.z[0], p.x[1], p.z[1]);
      ctx.fillStyle = "rgba(232,222,200,0.85)";
      for (const t of LAYOUT.terraces) if (t.id !== "quay") rect(t.at[0] - t.half[0], t.at[1] - t.half[1], t.at[0] + t.half[0], t.at[1] + t.half[1]);
      for (const f of footprints) {
        if (!f.w) continue;
        const [x, y] = px(f.x, f.z);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(f.yaw);
        ctx.fillStyle = f.kind === "house" ? "#f4efe4" : f.kind === "temple" ? "#efe6d2" : f.kind === "wood" ? "#8a6444" : "#e7c9a0";
        ctx.strokeStyle = "rgba(80,60,40,0.55)";
        ctx.lineWidth = 1;
        ctx.fillRect((-f.w / 2) * metre, (-f.d / 2) * metre, f.w * metre, f.d * metre);
        ctx.strokeRect((-f.w / 2) * metre, (-f.d / 2) * metre, f.w * metre, f.d * metre);
        ctx.restore();
      }
      ctx.restore();
    },
    animate(dt, time) {
      for (const b of bobbers) {
        b.node.position.y = b.base + Math.sin(time * 1.1 + b.phase) * b.amp;
        b.node.rotation.z = Math.sin(time * 0.9 + b.phase) * 0.035;
        b.node.rotation.x = Math.sin(time * 0.7 + b.phase * 1.3) * 0.02;
      }
      for (const bn of banners) {
        bn.mesh.rotation.x = Math.sin(time * 1.7 + bn.phase) * 0.12 + 0.08;
        bn.mesh.rotation.z = Math.sin(time * 2.3 + bn.phase * 0.7) * 0.05;
      }
      for (const gl of gulls) {
        const a = time * gl.speed + gl.phase;
        gl.node.position.set(gl.centre.x + Math.cos(a) * gl.radius, gl.height + Math.sin(a * 2.1) * 1.2, gl.centre.z + Math.sin(a) * gl.radius);
        gl.node.rotation.y = -a + Math.PI;
        gl.node.rotation.z = -0.25;
        const flap = Math.sin(time * 7 + gl.phase * 5) * 0.5 * (Math.sin(a * 0.6) > 0.2 ? 1 : 0.15);
        gl.wings[0].rotation.z = flap;
        gl.wings[1].rotation.z = -flap;
      }
      lanternGlow.emissiveIntensity = 2.4 + Math.sin(time * 9.1) * 0.15 + Math.sin(time * 13.7) * 0.1;
      void dt;
    },
    dispose() {
      for (const f of flames) {
        f.light.dispose();
        f.particles?.dispose();
        f.core.dispose();
      }
      for (const p of ambient) p.dispose();
      ship.dispose();
      for (const o of owned) o.dispose();
    },
  };
}

/** The voyage mural along the stoa: twelve ships, the horse, the storm, the lotus, the eye, the blank sail. */
function paintMural(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = "#d9c09a";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#b5472f";
  ctx.fillRect(0, 0, w, 12);
  ctx.fillRect(0, h - 12, w, 12);
  const panel = w / 6;
  const ink = "#2a1d16";
  for (let p = 0; p < 6; p++) {
    const x0 = p * panel;
    ctx.strokeStyle = "rgba(60,40,25,0.5)";
    ctx.lineWidth = 3;
    ctx.strokeRect(x0 + 8, 20, panel - 16, h - 40);
    ctx.fillStyle = "#4f7f8f";
    ctx.fillRect(x0 + 12, h * 0.68, panel - 24, h * 0.22);
    ctx.fillStyle = ink;
    const ship = (sx: number, sy: number, s: number, sail = true) => {
      ctx.beginPath();
      ctx.moveTo(sx - 40 * s, sy);
      ctx.quadraticCurveTo(sx, sy + 18 * s, sx + 40 * s, sy - 4 * s);
      ctx.lineTo(sx + 46 * s, sy - 14 * s);
      ctx.lineTo(sx - 46 * s, sy - 10 * s);
      ctx.fill();
      ctx.fillRect(sx - 2, sy - 60 * s, 4, 56 * s);
      if (sail) ctx.fillRect(sx - 24 * s, sy - 56 * s, 48 * s, 30 * s);
    };
    if (p === 0) for (let k = 0; k < 6; k++) ship(x0 + 50 + k * 50, h * 0.72 - (k % 2) * 14, 0.55);
    if (p === 1) {
      ctx.beginPath();
      ctx.moveTo(x0 + 120, h * 0.7);
      ctx.lineTo(x0 + 140, h * 0.3);
      ctx.lineTo(x0 + 220, h * 0.28);
      ctx.lineTo(x0 + 240, h * 0.2);
      ctx.lineTo(x0 + 250, h * 0.32);
      ctx.lineTo(x0 + 230, h * 0.7);
      ctx.fill();
    }
    if (p === 2) {
      ship(x0 + panel / 2, h * 0.72, 0.8);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4;
      for (let k = 0; k < 5; k++) {
        ctx.beginPath();
        ctx.moveTo(x0 + 40 + k * 60, 30);
        ctx.lineTo(x0 + 30 + k * 60, h * 0.55);
        ctx.stroke();
      }
    }
    if (p === 3) {
      ctx.fillStyle = "#e9e1f0";
      for (let k = 0; k < 7; k++) {
        ctx.beginPath();
        ctx.ellipse(x0 + 50 + k * 40, h * 0.58, 16, 8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = ink;
    }
    if (p === 4) {
      ctx.fillStyle = "#3a2a20";
      ctx.beginPath();
      ctx.arc(x0 + panel / 2, h * 0.5, 70, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = "#e9dcc0";
      ctx.beginPath();
      ctx.ellipse(x0 + panel / 2, h * 0.38, 26, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(x0 + panel / 2, h * 0.38, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    if (p === 5) {
      ctx.fillStyle = ink;
      ship(x0 + panel / 2, h * 0.72, 0.85, false);
      ctx.strokeStyle = "rgba(60,40,25,0.6)";
      ctx.setLineDash([6, 6]);
      ctx.strokeRect(x0 + panel / 2 - 22, h * 0.72 - 48, 44, 26);
      ctx.setLineDash([]);
    }
  }
}

/** The frieze stele: Poseidon's trident and spring, Athena's olive. */
function paintFrieze(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = "#e8e1d2";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = `rgba(110,95,80,${0.03 + (i % 5) * 0.008})`;
    ctx.fillRect((Math.sin(i * 12.9898) * 0.5 + 0.5) * w, (Math.sin(i * 78.233) * 0.5 + 0.5) * h, 3, 2);
  }
  const shade = "rgba(90,78,64,0.85)", light = "rgba(255,252,244,0.75)";
  const figure = (x: number, lean: number) => {
    for (const [c, dx] of [[light, 3], [shade, 0]] as const) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x + dx + lean * 20, h * 0.28, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x + dx - 50, h * 0.9);
      ctx.lineTo(x + dx + lean * 18 - 24, h * 0.36);
      ctx.lineTo(x + dx + lean * 18 + 24, h * 0.36);
      ctx.lineTo(x + dx + 50, h * 0.9);
      ctx.fill();
    }
  };
  figure(w * 0.28, 1);
  figure(w * 0.72, -1);
  ctx.strokeStyle = shade;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(w * 0.16, h * 0.92);
  ctx.lineTo(w * 0.36, h * 0.12);
  ctx.stroke();
  ctx.lineWidth = 7;
  for (const dx of [-26, 0, 26]) {
    ctx.beginPath();
    ctx.moveTo(w * 0.36 + dx * 0.6, h * 0.22);
    ctx.lineTo(w * 0.36 + dx, h * 0.08);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(70,110,130,0.5)";
  ctx.beginPath();
  ctx.ellipse(w * 0.42, h * 0.88, 60, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = shade;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(w * 0.58, h * 0.92);
  ctx.quadraticCurveTo(w * 0.56, h * 0.5, w * 0.6, h * 0.3);
  ctx.stroke();
  ctx.fillStyle = "rgba(90,110,70,0.85)";
  for (let k = 0; k < 16; k++) {
    ctx.beginPath();
    ctx.ellipse(w * 0.6 + Math.cos(k) * 60, h * 0.3 + Math.sin(k * 1.7) * 40, 16, 7, k, 0, Math.PI * 2);
    ctx.fill();
  }
}

export const ITHACA_D = D;
