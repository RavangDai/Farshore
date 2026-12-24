// The eight islands of the voyage (M4.5), as the cinematic sees them from the
// sea: silhouettes and lights at 300 - 700 m, each from its painting in
// docs/Farshore-Cinematic-Assets/environments/. Not explorable.
//
//   lotus    Hushbloom Garden: terraced garden, arcades and a stair under glowing blossom
//   cyclops  Deepshepherd's Hollow: a black crag with a sea cave lit by a forge-glow, green chains
//   aeolus   Gale Reaches: storm-dark cliffs and stacks, old beacon towers and a ruined arcade, the channel's
//            beacons (fires and smoke), the Sky-Ray (wind ribbons on the low tier's plain land)
//   circe    Glass Conservatory: an iron-ribbed glasshouse glowing violet on a stone plateau
//   sirens   Choir Narrows: two black spires and the hooded Choir among pale crystals
//   scylla   Gullet Strait: a crag with a tower, the tendrils rising from it, the whirlpool before it
//   calypso  Driftwreck Crossing: low islets, a broken arched causeway, a storm lantern, wrecks
//   bow      Saltspire: a white spire over the Hall of Twelve Rings, its arcade open to the sea
//
// No temples, domes or columns: arches, towers, lanterns, glass and iron.
// Each island's local +z faces the ship's course.

import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Material } from "@babylonjs/core/Materials/material";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { paintedTexture } from "../../world/environment/world-materials.ts";
import type { TrialId } from "../../../lib/arcade/arcade.ts";
import type { ShipMaterials } from "../../ships/ship-materials.ts";
import { Geo, type V3 } from "../../ships/geo.ts";
import { groundMaterial, groundTint, GroundPlugin, type GroundLibrary, type GroundSet } from "./terrain.ts";
import type { FoliageKit } from "./foliage.ts";
import { GlowKit, RockKit, SwayPlugin, emissive, meshFrom, plain, type GlowColour, type RockGroup } from "./kit.ts";
import { HORIZON_ATTRIBUTE, PROFILES, arcade, shoreAt, crystal, fbm, funnel, horn, lump, mark, place, portal, smoothstep, terrain, terrainHeight, tilt, tower, type TerrainRelief, type TerrainShape } from "./shapes.ts";
import { writeVertices } from "../../ships/write-vertices.ts";

export type IslandEnv = {
  scene: Scene;
  ground: GroundLibrary;
  rocks: RockKit | null;
  glow: GlowKit;
  ship: ShipMaterials;
  /** 0 low, 1 medium, 2 high: how much small dressing. */
  detail: 0 | 1 | 2;
  displace: 0 | 1 | 2;
  foliage: FoliageKit | null;
  foliageDensity: number;
  wind: number;
  galeLand?: AssetContainer;
};

export type Island = {
  id: TrialId;
  root: TransformNode;
  /** For the sea: world x, z, shore radius, shelf radius. */
  surf: [number, number, number, number];
  /** A whirlpool for the sea to open onto: world x, z, radius, strength. */
  hole: [number, number, number, number] | null;
  /** Open fires (world x, y, z), for their smoke. */
  fires: readonly (readonly [number, number, number])[];
  update(t: number, sea: (x: number, z: number) => number): void;
  meshes(): AbstractMesh[];
  /** Triangles drawn (instances counted). */
  triangles(): number;
  dispose(): void;
};

class Builder {
  readonly root: TransformNode;
  readonly env: IslandEnv;
  readonly owned: { dispose(): void }[] = [];
  readonly list: AbstractMesh[] = [];
  readonly updates: ((t: number, sea: (x: number, z: number) => number) => void)[] = [];
  readonly materials: Material[] = [];
  private readonly relief = new Map<Material, TerrainRelief>();
  private readonly horizon = new Map<Geo, number[]>();
  private readonly vegetation = new Map<Material, number>();
  private readonly land = new Map<Geo, TerrainShape>();
  hole: [number, number, number, number] | null = null;
  readonly fires: [number, number, number][] = [];

  constructor(env: IslandEnv, id: TrialId, at: readonly [number, number], facing: readonly [number, number]) {
    this.env = env;
    this.root = new TransformNode(`island-${id}`, env.scene);
    this.root.position.set(at[0], 0, at[1]);
    this.root.rotation.y = Math.atan2(facing[0] - at[0], facing[1] - at[1]);
    this.root.computeWorldMatrix(true);
  }

  mat<T extends Material>(m: T): T {
    this.owned.push(m);
    this.materials.push(m);
    return m;
  }

  tex<T extends Texture>(t: T): T {
    this.owned.push(t);
    return t;
  }

  mesh(geo: Geo, name: string, material: Material, parent: TransformNode = this.root) {
    if (!geo.indices.length) return null;
    const m = meshFrom(geo, name, this.env.scene, material, parent);
    const horizon = this.horizon.get(geo);
    if (horizon) m.setVerticesData(HORIZON_ATTRIBUTE, horizon, false, 1);
    m.freezeWorldMatrix();
    this.owned.push(m);
    this.list.push(m);
    const land = this.land.get(geo);
    const fertility = this.vegetation.get(material);
    if (land && fertility !== undefined && this.env.foliage) {
      const count = Math.round((fertility > 0.5 ? 190 : 68) * this.env.foliageDensity);
      const plants = this.env.foliage.plant(`${name}-foliage`, parent, geo, land.seed, count, fertility, this.env.wind);
      if (plants) {
        this.owned.push(plants.mesh);
        this.list.push(plants.mesh);
        this.updates.push(plants.update);
      }
    }
    return m;
  }

  async ground(name: string, a: GroundSet, b: GroundSet | null, options: Parameters<typeof groundMaterial>[4] = {}) {
    const [A, B] = await Promise.all([this.env.ground.get(a), b ? this.env.ground.get(b) : Promise.resolve(null)]);
    const material = this.mat(groundMaterial(name, this.env.scene, A, B, options));
    this.vegetation.set(material, b === "grass" ? 0.55 : b === "sand" ? 0.07 : 0.22);
    if (A.height && this.env.displace) {
      const mean = A.height.reduce((sum, h) => sum + h, 0) / A.height.length;
      this.relief.set(material, { tile: A.height, mean, detail: this.env.displace });
    }
    return material;
  }

  terrain(geo: Geo, shape: TerrainShape, material: Material) {
    if (!this.land.has(geo)) this.land.set(geo, shape);
    const relief = this.relief.get(material);
    if (!relief) return terrain(geo, shape);
    const horizon = this.horizon.get(geo) ?? [];
    this.horizon.set(geo, horizon);
    terrain(geo, shape, relief, horizon);
  }

  rock(group: RockGroup, material: Material, x: number, y: number, z: number, yaw = 0, scale = 1, tiltX = 0) {
    const r = this.env.rocks?.place(group, material, this.root, x, y, z, yaw, scale, tiltX);
    if (r) {
      r.freezeWorldMatrix();
      this.list.push(r);
      this.owned.push(r);
    }
    return r;
  }

  glow(colour: GlowColour, x: number, y: number, z: number, size: number, parent: TransformNode = this.root) {
    const g = this.env.glow.place(colour, parent, x, y, z, size);
    this.list.push(g);
    this.owned.push(g);
    return g;
  }

  /** Rocks along the shore, facing out: the scans give the coast its detail. */
  shoreRocks(shape: TerrainShape, material: Material, count: number, scale: [number, number], groups: RockGroup[], seed: number, skip?: (a: number) => boolean) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (fbm(i, seed, seed) - 0.5) * 0.3;
      if (skip?.(a)) continue;
      const [ax, az] = shape.aspect ?? [1, 1];
      const k = 0.97 + fbm(i * 3.1, seed, seed + 1) * 0.08;
      const R = shapeShore(shape, a) * k;
      const x = Math.sin(a) * R * ax, z = Math.cos(a) * R * az;
      const g = groups[i % groups.length];
      // The scale is in the small scans' terms (3 - 10 m across); the coastal cliff scan is 41 m long.
      const s = (scale[0] + (scale[1] - scale[0]) * fbm(i * 1.7, seed * 2, seed + 2)) * (g === "coastal-cliff" ? 0.2 : 1);
      // Yaw a: the scan's long side (local x) runs along the shore and its face (local +z) looks out to sea.
      this.rock(g, material, x, -2 - s * 0.15, z, a + (fbm(i, 2, seed) - 0.5) * 0.5, s);
    }
  }

  /** A lantern: a small lit body and its glow. */
  lantern(lamps: Geo, colour: GlowColour, x: number, y: number, z: number, size: number, body = 0.5) {
    lamps.box(x, y, z, body, body * 1.5, body, 0, 1);
    this.glow(colour, x, y, z, size);
  }

  finish(id: TrialId, shore: number, shelf: number): Island {
    const { root, owned, list, updates, materials } = this;
    const env = this.env;
    const hole = this.hole;
    return {
      id,
      root,
      surf: [root.position.x, root.position.z, shore, shelf],
      hole,
      fires: this.fires,
      update(t, sea) {
        for (const u of updates) u(t, sea);
      },
      meshes: () => list,
      triangles() {
        let n = 0;
        for (const m of list) if (m.isEnabled() && m.isVisible) n += (m.getTotalIndices() || 0) / 3;
        return n;
      },
      dispose() {
        env.rocks?.release(materials);
        for (const o of owned.reverse()) o.dispose();
        root.dispose();
      },
    };
  }
}

const shapeShore = (t: TerrainShape, a: number) => {
  // The terrain module's shore, via its height lookup's radius: re-derived here to stay in step.
  let lo = 0, hi = t.radius * 2;
  const [ax, az] = t.aspect ?? [1, 1];
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    const h = terrainHeight(t, Math.sin(a) * mid * ax, Math.cos(a) * mid * az);
    if (h > -0.01) lo = mid;
    else hi = mid;
  }
  return lo;
};

const ground = (t: TerrainShape, x: number, z: number) => terrainHeight(t, x, z);

// ------------------------------------------------------------- the islands --

async function hushbloom(b: Builder) {
  const shape: TerrainShape = { radius: 118, height: 54, seed: 11, profile: PROFILES.terraces(4), aspect: [1.2, 0.9], ragged: 0.18 };
  const rock = await b.ground("hushbloom-ground", "limestone", "grass", { tintA: "#b8aa9c", tintB: "#55703f", cover: [0.55, 0.8, 3, 1] });
  const stone = await b.ground("hushbloom-masonry", "masonry", "grass", { tintA: "#cbbcaa", tintB: "#4d6a3b", tiles: [3.2, 3, 0.9], cover: [0.75, 0.95, 0, 0.55] });
  const blossom = b.mat(emissive("hushbloom-blossom", b.env.scene, "#ff6fd0", 1.5, "#5a2050"));
  const leaves = await b.ground("hushbloom-leaves", "grass", null, { tintA: "#2f4a2c", tiles: [2.5, 2.5, 1] });
  const lamp = b.mat(emissive("hushbloom-lamp", b.env.scene, "#ffb35c", 2.2));
  const land = new Geo();
  b.terrain(land, shape, rock);
  b.mesh(land, "hushbloom-land", rock);
  const walls = new Geo(), petals = new Geo(), trees = new Geo(), lamps = new Geo();
  // Three arcaded terraces climbing the front slope, each standing on its terrace.
  const rows: [number, number, number, number][] = [[0.78, 70, 6, 15], [0.55, 54, 5, 14], [0.33, 36, 3, 13]];
  rows.forEach(([f, len, bays, h], k) => {
    const z = shape.radius * shape.aspect![1] * f;
    const y = Math.min(ground(shape, -len / 3, z), ground(shape, 0, z), ground(shape, len / 3, z)) - 1.5;
    const o = mark(walls);
    arcade(walls, len, bays, h, 3.2, 0.5);
    place(walls, o, (k - 1) * 9, y, z, (k - 1) * 0.08);
    // Blossom draped along the coping and spilling down the piers.
    for (let i = 0; i < bays * 3; i++) {
      const x = (k - 1) * 9 - len / 2 + (i + 0.5) * (len / (bays * 3));
      const hang = fbm(i, k, 5) * 6;
      lump(petals, x, y + h + 0.6 - hang * 0.4, z + 1.6, 1.6 + fbm(i, k * 3, 2) * 1.6, 0.8, 7, i + k * 31);
      if (i % 2 === 0) b.glow("pink", x, y + h - hang * 0.3, z + 2.4, 7 + hang);
    }
    // Lanterns hung between the arches.
    for (let i = 0; i <= bays; i++) {
      const x = (k - 1) * 9 - len / 2 + i * (len / bays);
      b.lantern(lamps, "warm", x, y + h * 0.42, z + 2.2, 5, 0.6);
    }
  });
  // The grand stair from the shore gate up to the first terrace, curving.
  const z0 = shape.radius * shape.aspect![1] * 0.98, z1 = shape.radius * shape.aspect![1] * 0.79;
  for (let i = 0; i < 26; i++) {
    const f = i / 25, x = 14 * Math.sin(f * 1.6), z = z0 + (z1 - z0) * f;
    const y = Math.max(0.8, ground(shape, x, z));
    walls.box(x, y - 1, z, 9, 3, 1.6, 0.2 * Math.cos(f * 1.6), 0.5);
  }
  // The shore gate.
  const g0 = mark(walls);
  arcade(walls, 16, 1, 19, 3, 0.45);
  place(walls, g0, 0, -0.5, z0 + 3);
  for (let i = 0; i < 9; i++) lump(petals, -8 + i * 2, 18.5 - Math.abs(i - 4) * 0.8, z0 + 4.6, 2.2, 0.8, 7, 77 + i);
  b.glow("pink", 0, 16, z0 + 6, 14);
  b.lantern(lamps, "warm", -7.6, 7, z0 + 5, 7, 0.8);
  b.lantern(lamps, "warm", 7.6, 7, z0 + 5, 7, 0.8);
  // Trees on the terraces: trunks and heavy canopies, some in flower.
  for (let i = 0; i < (b.env.detail ? 16 : 9); i++) {
    const a = -1.6 + (i / 15) * 3.2 + (fbm(i, 3, 9) - 0.5) * 0.3;
    const r = shape.radius * (0.25 + fbm(i, 9, 4) * 0.5);
    const x = Math.sin(a) * r * 1.2, z = Math.cos(a) * r * 0.9;
    const y = ground(shape, x, z);
    const h = 9 + fbm(i, 1, 1) * 8;
    horn(trees, [[x, y - 1, z], [x + 0.6, y + h * 0.6, z], [x + 1.2, y + h, z + 0.4]], 0.9, 0.4, 6);
    for (let k = 0; k < 4; k++) lump(trees, x + Math.sin(k * 1.9) * 3.5, y + h + 1 + (k % 2) * 2, z + Math.cos(k * 1.9) * 3.5, 4.2 + (k % 3), 0.7, 8, i * 9 + k);
    if (i % 3 === 0) {
      lump(petals, x, y + h + 3.5, z + 3, 2.4, 0.7, 7, i);
      b.glow("pink", x, y + h + 3.5, z + 4, 8);
    }
  }
  b.mesh(walls, "hushbloom-arcades", stone);
  b.mesh(petals, "hushbloom-blossom", blossom);
  b.mesh(trees, "hushbloom-trees", leaves);
  b.mesh(lamps, "hushbloom-lamps", lamp);
  b.shoreRocks(shape, rock, b.env.detail ? 26 : 14, [2.4, 4.2], ["rock-face-a", "rock-face-b", "moss-rocks"], 11, a => Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.18);
  return b.finish("lotus", shape.radius * 1.1, shape.radius * 1.55);
}

/** A painted gradient for a glowing cave back or the whirlpool's eye. */
function paintedGlow(b: Builder, name: string, inner: string, outer: string, radial: boolean) {
  return b.tex(
    paintedTexture(name, b.env.scene, 256, 256, (ctx, w, h) => {
      const g = radial ? ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2) : ctx.createLinearGradient(0, h, 0, 0);
      g.addColorStop(0, inner);
      g.addColorStop(0.45, inner.replace(/,[\d.]+\)$/, ",0.45)"));
      g.addColorStop(1, outer);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }),
  );
}

async function hollow(b: Builder) {
  // The inlet is as wide as the cave's face, so the crag stands either side of the mouth instead of over it.
  // The ground is cut down to the cave's floor along the tunnel and out to the sea in front of it, so the
  // tunnel and the forge at its end show through the arch and nothing stands in the mouth; the tunnel's own
  // outer shell (portal) closes the cut from every other side.
  const mouthZ = 128 * 0.46, tunnelLen = 70, tunnelEnd = mouthZ - tunnelLen;
  const carve = (x: number, z: number) => -3 + Math.max(0, Math.abs(x) - 19) * 6 + Math.max(0, tunnelEnd - z) * 6;
  const shape: TerrainShape = { radius: 128, height: 96, seed: 23, profile: PROFILES.crag(), ragged: 0.3, inlet: { at: 0, width: 0.4, depth: 0.5 }, carve };
  const rock = await b.ground("hollow-ground", "basalt", "grass", { tintA: "#6f6a66", tintB: "#4a5a34", cover: [0.72, 0.9, 30, 0.55] });
  const land = new Geo();
  b.terrain(land, shape, rock);
  b.mesh(land, "hollow-land", rock);
  // The cave: a mouth in the back of the inlet (its shore at half the radius), its tunnel running into the crag.
  const face = new Geo();
  // An arch of rock 92 m across and 62 m high round a 40 m mouth: its rounded top meets the crag's slope.
  const FW = 92, FH = 62;
  portal(face, FW, FH, 40, 48, tunnelLen, 16, true);
  place(face, 0, 0, -3, mouthZ);
  b.mesh(face, "hollow-mouth", rock);
  // Rocks seated along the arch's rim break its smooth curve.
  for (const [th, s, yaw] of [[0.12, 7, 0.3], [0.5, 6.5, -0.4], [0.95, 6, 0.1], [1.4, 7.5, 2.8], [1.85, 6.5, 1.4], [2.35, 6, 0.9], [2.95, 7, -1.1]] as const)
    b.rock(th < 1.57 ? "rock-face-a" : "rock-face-b", rock, (FW / 2) * Math.cos(th) * 0.94, -3 + FH * Math.sin(th) * 0.94, mouthZ + 2, yaw, s);
  // The forge-glow deep inside: a back wall lit from below, and its light on the water.
  const glowTex = paintedGlow(b, "hollow-glow", "rgba(255,140,40,1)", "rgba(20,8,4,1)", false);
  const back = new StandardMaterial("hollow-back", b.env.scene);
  back.disableLighting = true;
  back.emissiveTexture = glowTex;
  back.diffuseColor = Color3.Black();
  b.mat(back);
  const cap = new Geo();
  const k = 0.75;
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    cap.vertex(20 * k * Math.cos(a), -3 + 48 * k * Math.sin(a), tunnelEnd, 0.5 + 0.5 * Math.cos(a), Math.sin(a) * 0.9 + 0.05);
  }
  const c0 = cap.vertex(0, -3, tunnelEnd, 0.5, 0.02);
  for (let i = 0; i < 12; i++) cap.tri(c0, i + 1, i);
  b.mesh(cap, "hollow-forge", back);
  b.glow("warm", 0, 6, mouthZ - 40, 46);
  b.glow("warm", 0, 3, mouthZ - 10, 28);
  // Chains slung across the mouth: iron links, the Veilkeepers' green still in them.
  const chainMat = b.mat(emissive("hollow-chain", b.env.scene, "#5dff9a", 1.4, "#1a2a1e"));
  const iron = b.mat(emissive("hollow-chain-iron", b.env.scene, "#5dff9a", 0.16, "#3b423f"));
  iron.metallic = 0.6;
  iron.roughness = 0.55;
  const chains = new Geo();
  for (const [y0, sag, w] of [[40, 9, 38], [30, 6, 34], [18, 4, 30]] as const) {
    const at = (f: number): V3 => [-w / 2 + w * f, y0 - sag * Math.sin(Math.PI * f), mouthZ + 1.5];
    const links = Math.round(w * 1.08 / 1.6);
    for (let k = 0; k < links; k++) {
      const f = (k + 0.5) / links, c = at(f), ahead = at(f + 0.01);
      const tx = ahead[0] - c[0], ty = ahead[1] - c[1], tl = Math.hypot(tx, ty) || 1;
      // Each link turned a quarter from the next: one stands in the chain's plane, one across it.
      const n: V3 = k % 2 ? [0, 0, 1] : [-ty / tl, tx / tl, 0];
      const ring: V3[] = [];
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const u = 1.15 * Math.sign(ca) * Math.abs(ca) ** 0.7, v = 0.62 * sa;
        ring.push([c[0] + (tx / tl) * u + n[0] * v, c[1] + (ty / tl) * u + n[1] * v, c[2] + n[2] * v]);
      }
      chains.tube(ring, 0.2, 5, 1, false);
    }
    for (const f of [0.18, 0.5, 0.82]) {
      const p = at(f);
      b.glow("green", p[0], p[1], p[2] + 1, 3.2);
    }
  }
  b.mesh(chains, "hollow-chains", iron);
  // A watchtower on the western headland with its green lantern.
  const stone = await b.ground("hollow-masonry", "masonry", null, { tintA: "#8d857c", tiles: [3, 3, 0.9] });
  const tw = new Geo(), roof = new Geo(), lampG = new Geo();
  const tx = -62, tz = shape.radius * 0.72, ty = ground(shape, tx, tz) - 2;
  tower(tw, roof, lampG, 5, 24);
  place(tw, 0, tx, ty, tz);
  place(roof, 0, tx, ty, tz);
  place(lampG, 0, tx, ty, tz);
  b.mesh(tw, "hollow-tower", stone);
  b.mesh(roof, "hollow-tower-roof", b.env.ship.dark);
  b.mesh(lampG, "hollow-tower-lamp", chainMat);
  b.glow("green", tx, ty + 29, tz, 16);
  b.shoreRocks(shape, rock, b.env.detail ? 28 : 14, [3, 6], ["rock-face-a", "coastal-cliff", "rock-face-b"], 23, a => Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.26);
  return b.finish("cyclops", shape.radius * 1.1, shape.radius * 1.35);
}

/** The Sky-Ray: a vast eagle ray gliding round the island, its swept wings beating slow. */
function skyRay(b: Builder, centre: [number, number, number], radius: number) {
  const span = 52, chord = 22, cols = 28, rows = 8;
  // A rounded snout on a convex leading edge sweeping back to pointed tips; the trailing edge hollow.
  const lead = (u: number) => chord * 0.42 - Math.pow(Math.abs(u), 1.5) * chord * 0.55 + chord * 0.1 * Math.exp(-((u / 0.12) ** 2));
  const width = (u: number) => chord * 0.95 * Math.max(0.015, Math.pow(1 - Math.pow(Math.abs(u), 0.7), 1.15));
  // The body's hump along the middle; the wings thin.
  const thick = (u: number, v: number) => 1.9 * Math.pow(Math.max(0, 1 - Math.abs(u) * 2.4), 1.5) * Math.pow(Math.sin(Math.PI * v), 0.7) + 0.1 * (1 - Math.abs(u));
  const geo = new Geo();
  const rest: number[] = [];
  const put = (x: number, y: number, z: number, u: number, v: number) => {
    geo.vertex(x, y, z, u, v);
    rest.push(x, y, z);
  };
  // Its back, then its belly: each takes its half of the painting.
  for (const under of [false, true])
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= cols; j++) {
        const u = (j / cols) * 2 - 1, v = i / rows;
        put((u * span) / 2, under ? -0.45 * thick(u, v) - 0.06 : thick(u, v), lead(u) - v * width(u), j / cols, (under ? 0.5 : 0) + v * 0.5);
      }
  const sheet = (rows + 1) * (cols + 1);
  for (const [from, under] of [[0, false], [sheet, true]] as const)
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const a = from + i * (cols + 1) + j, bb = a + 1, c = a + cols + 2, d = a + cols + 1;
        if (under) geo.quad(a, d, c, bb);
        else geo.quad(a, bb, c, d);
      }
  const wingVerts = geo.count;
  // The head's two lobes and the long whip of a tail.
  const snout = lead(0);
  for (const s of [-1, 1]) horn(geo, [[s * 1.2, 0, snout - 1], [s * 1.9, -0.3, snout + 0.9], [s * 1.45, -0.6, snout + 2]], 0.5, 0.14, 6);
  const tail = snout - width(0) + 1;
  horn(geo, [[0, 0.3, tail], [0, 0.35, tail - chord * 0.55], [0, 0.9, tail - chord * 1.25], [0, 2.3, tail - chord * 1.85]], 0.75, 0.07, 6);
  for (let i = wingVerts * 3; i < geo.positions.length; i++) rest.push(geo.positions[i]);

  const painting = b.tex(paintedTexture("skyray-hide", b.env.scene, 512, 512, (ctx, w, h) => {
    const half = h / 2;
    const fleck = (i: number, k: number) => (((i * 374761393 + k * 668265263) >>> 0) % 1000) / 1000;
    // The back: dark slate, flecked with pale spots.
    ctx.fillStyle = "#34495b";
    ctx.fillRect(0, 0, w, half);
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle = `rgba(196,220,232,${0.35 + 0.45 * fleck(i, 3)})`;
      ctx.beginPath();
      ctx.arc(fleck(i, 1) * w, fleck(i, 2) * half, 1.5 + fleck(i, 4) * 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // The belly: pale, darkening to the wing tips and along the trailing edge.
    ctx.fillStyle = "#9db2c2";
    ctx.fillRect(0, half, w, half);
    for (const [x0, x1] of [[0, w * 0.3], [w, w * 0.7]]) {
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      g.addColorStop(0, "rgba(34,50,66,1)");
      g.addColorStop(1, "rgba(34,50,66,0)");
      ctx.fillStyle = g;
      ctx.fillRect(Math.min(x0, x1), half, Math.abs(x1 - x0), half);
    }
    const rim = ctx.createLinearGradient(0, h - half * 0.22, 0, h);
    rim.addColorStop(0, "rgba(40,58,74,0)");
    rim.addColorStop(1, "rgba(40,58,74,0.85)");
    ctx.fillStyle = rim;
    ctx.fillRect(0, h - half * 0.22, w, half * 0.22);
    // Five gill slits a side and the mouth.
    ctx.strokeStyle = "rgba(30,44,58,0.85)";
    ctx.lineCap = "round";
    ctx.lineWidth = 3;
    for (const s of [-1, 1])
      for (let k = 0; k < 5; k++) {
        const y = half + half * (0.2 + k * 0.075), x = w / 2 + s * w * (0.05 + k * 0.004);
        ctx.beginPath();
        ctx.moveTo(x - s * w * 0.016, y - 3);
        ctx.quadraticCurveTo(x, y + 3, x + s * w * 0.016, y - 1);
        ctx.stroke();
      }
    ctx.beginPath();
    ctx.moveTo(w * 0.465, half + half * 0.12);
    ctx.quadraticCurveTo(w / 2, half + half * 0.15, w * 0.535, half + half * 0.12);
    ctx.stroke();
  }));
  const skin = b.mat(plain("skyray-skin", b.env.scene, "#ffffff", 0.55));
  skin.albedoTexture = painting;
  skin.backFaceCulling = false;
  skin.twoSidedLighting = true;
  geo.computeNormals();
  const mesh = meshFrom(geo, "skyray", b.env.scene, skin, null, false, true);
  mesh.alwaysSelectAsActiveMesh = true;
  b.owned.push(mesh);
  b.list.push(mesh);
  const pos = new Float32Array(rest);
  const world = new Vector3();
  b.updates.push(t => {
    const beat = Math.sin(t * 1.25);
    for (let v = 0; v < wingVerts; v++) {
      const x = rest[v * 3], au = Math.abs(x) / (span / 2);
      pos[v * 3 + 1] = rest[v * 3 + 1] + Math.pow(au, 1.5) * 8 * Math.sin(t * 1.25 - au * 1.1);
      pos[v * 3] = rest[v * 3] * (1 - 0.05 * Math.pow(au, 2) * (1 + beat));
    }
    writeVertices(mesh, "position", pos);
    // Gliding round the island, banking into the turn.
    const a = t * 0.09 + 1.2;
    Vector3.TransformCoordinatesFromFloatsToRef(centre[0] + Math.sin(a) * radius, centre[1] + Math.sin(t * 0.3) * 6, centre[2] + Math.cos(a) * radius * 0.7, b.root.getWorldMatrix(), world);
    mesh.position.copyFrom(world);
    mesh.rotation.set(0.05 * beat, b.root.rotation.y + a + Math.PI / 2, -0.32);
  });
}

/** Wind ribbons: long pale strips streaming round the stacks, their streaks running with the wind. */
function windRibbons(b: Builder, count: number, R: number) {
  const tex = b.tex(
    paintedTexture("gale-ribbon", b.env.scene, 512, 32, (ctx, w, h) => {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 9; i++) {
        const x = (i / 9) * w, len = w * (0.06 + 0.08 * ((i * 37) % 10) / 10);
        const g = ctx.createLinearGradient(x, 0, x + len, 0);
        g.addColorStop(0, "rgba(0,0,0,1)");
        g.addColorStop(0.7, "rgba(214,238,250,1)");
        g.addColorStop(1, "rgba(0,0,0,1)");
        ctx.fillStyle = g;
        ctx.fillRect(x, h * 0.3, len, h * 0.4);
      }
    }),
  );
  tex.wrapU = 1;
  const m = new StandardMaterial("gale-ribbon", b.env.scene);
  m.disableLighting = true;
  // The streaks are painted in their colour: StandardMaterial adds an emissive texture to emissiveColor.
  m.emissiveTexture = tex;
  m.emissiveColor = Color3.Black();
  m.alphaMode = Constants.ALPHA_ADD;
  m.alpha = 0.6;
  m.disableDepthWrite = true;
  m.backFaceCulling = false;
  m.fogEnabled = false;
  b.mat(m);
  const geo = new Geo();
  for (let r = 0; r < count; r++) {
    const o = geo.count, steps = 48, h0 = 25 + r * 14, rad = R * (0.9 + r * 0.12);
    for (let i = 0; i <= steps; i++) {
      const f = i / steps, a = -1.4 + f * 2.8 + r * 0.6;
      const x = Math.sin(a) * rad, z = Math.cos(a) * rad * 0.8, y = h0 + Math.sin(f * 6 + r) * 6;
      const w = 1.6 * Math.sin(Math.PI * f);
      geo.vertex(x, y - w, z, f * 4, 0);
      geo.vertex(x, y + w, z, f * 4, 1);
    }
    for (let i = 0; i < steps; i++) geo.quad(o + i * 2, o + i * 2 + 2, o + i * 2 + 3, o + i * 2 + 1);
  }
  const mesh = b.mesh(geo, "gale-ribbons", m);
  if (mesh) mesh.alphaIndex = 9;
  b.updates.push(t => {
    // Never exactly 0: an identity texture matrix compiles a different shader (direct UVs), and the warm-up
    // at t = 0 would build that one, leaving the real one to compile when the island first comes into view.
    tex.uOffset = -0.5 - t * 0.35;
  });
}

async function legacyGaleLand(b: Builder, shape: TerrainShape, chalk: Material) {
  const land = new Geo();
  b.terrain(land, shape, chalk);
  // Sea stacks before the cliffs: slender chalk spires, four to seven times as tall as they are wide, each
  // just off the ragged shore at its bearing (radians from the face the ship sees), clear of the approach.
  const stacks: [number, number, number, number][] = [[-0.42, 18, 9, 64], [-0.68, 8, 6.5, 46], [-1.02, 14, 8, 56], [0.46, 12, 10, 76], [0.74, 22, 7, 46], [1.1, 9, 6, 40], [-0.3, 46, 5, 30]];
  for (const [bearing, gap, r, h] of stacks) {
    const out = shoreAt(shape, bearing) + r + gap;
    const x = Math.sin(bearing) * out, z = Math.cos(bearing) * out;
    const o = mark(land);
    b.terrain(land, { radius: r, height: h, seed: 31 + x, profile: PROFILES.spire(), ragged: 0.3, rings: 14, segments: 28 }, chalk);
    place(land, o, x, 0, z);
  }
  b.mesh(land, "gale-land", chalk);
  // The lantern tower on the cliff edge.
  const stone = await b.ground("gale-masonry", "masonry", null, { tintA: "#d8d2c8", tiles: [3, 3, 0.9] });
  const lampMat = b.mat(emissive("gale-lamp", b.env.scene, "#ffcf7a", 2.4));
  const tw = new Geo(), roof = new Geo(), lamp = new Geo();
  const tx = 30, tz = shape.radius * 0.78, ty = ground(shape, tx, tz) - 2;
  tower(tw, roof, lamp, 6, 30);
  for (const g of [tw, roof, lamp]) place(g, 0, tx, ty, tz);
  b.mesh(tw, "gale-tower", stone);
  b.mesh(roof, "gale-tower-roof", b.env.ship.dark);
  b.mesh(lamp, "gale-tower-lamp", lampMat);
  b.glow("warm", tx, ty + 35, tz, 18);
}

/** Open fires at island-local places [x, y, z, glow size]: flickering light, and their places for the smoke. */
function fires(b: Builder, at: readonly (readonly [number, number, number, number])[], smoke: boolean, parent: TransformNode = b.root) {
  const glows = at.map(([x, y, z, size], i) => {
    if (smoke) {
      const w = Vector3.TransformCoordinates(new Vector3(x, y, z), parent.getWorldMatrix());
      b.fires.push([w.x, w.y, w.z]);
    }
    return { glow: b.glow("warm", x, y, z, size, parent), size, phase: i * 2.1 + x * 0.37 };
  });
  b.updates.push(t => {
    for (const f of glows) f.glow.scaling.setAll(f.size * (1 + 0.16 * Math.sin(t * 13 + f.phase) + 0.1 * Math.sin(t * 7.3 + f.phase * 2.3)));
  });
}

/**
 * The line of old beacons that marks the only safe channel: a stack of rock, a stone pillar on it and a fire
 * in a bronze bowl, either side of the way in.
 */
async function channelBeacons(b: Builder, shoreRadius: number) {
  const stone = await b.ground("gale-channel", "limestone", null, { tintA: "#77736c", tiles: [3, 3, 0.9] });
  const flameMat = b.mat(emissive("gale-beacon-flame", b.env.scene, "#ffab45", 3));
  const rock = new Geo(), bowl = new Geo(), flame = new Geo();
  // A rough stack out of the sea: rings jittered so no two faces run straight.
  const rings = [[5.2, -7], [4.7, -1], [4.2, 0.9], [3.2, 2.1], [2.7, 2.7]] as const, sides = 15;
  for (let i = 0; i < rings.length; i++) for (let k = 0; k <= sides; k++) {
    const a = (k / sides) * Math.PI * 2, wobble = 1 + (fbm(k % sides, i * 1.7, 5) - 0.5) * 0.55;
    const [r, y] = rings[i];
    rock.vertex(Math.cos(a) * r * wobble, y + (fbm(k % sides, i, 9) - 0.5) * 0.9, Math.sin(a) * r * wobble, (k / sides) * 6, y / 3, Math.cos(a), 0.3, Math.sin(a));
  }
  const stride = sides + 1;
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < sides; k++) {
    const o = i * stride + k;
    rock.quad(o, o + 1, o + stride + 1, o + stride);
  }
  rock.lathe([[2.8, 2.5], [1.75, 2.9], [1.5, 3.4], [1.2, 7], [1.75, 7.3], [1.85, 7.8], [1.55, 7.9], [0.05, 7.9]], 10, 0, 0, 0, 1);
  bowl.lathe([[0.45, 7.9], [0.6, 8.3], [1.35, 8.9], [1.45, 9.15], [1.2, 9.15], [0.05, 8.8]], 12, 0, 0, 0, 1);
  for (const [dx, dz, r, h] of [[0, 0, 0.55, 2.3], [0.5, 0.2, 0.3, 1.3], [-0.4, 0.35, 0.28, 1.1], [-0.1, -0.5, 0.32, 1.5]] as const)
    flame.lathe([[r, 9], [r * 0.7, 9 + h * 0.45], [0.03, 9 + h]], 7, dx, 0, dz, 1);
  const parts = [
    meshFrom(rock, "gale-channel-rock", b.env.scene, stone, null),
    meshFrom(bowl, "gale-channel-bowl", b.env.scene, b.env.ship.dark, null),
    meshFrom(flame, "gale-channel-flame", b.env.scene, flameMat, null),
  ];
  for (const template of parts) {
    template.position.y = -1e4;
    b.owned.push(template);
  }
  const w = new Vector3(), places: [number, number, number, number][] = [];
  for (let i = 0; i < (b.env.detail ? 7 : 4); i++) {
    const lx = (i % 2 ? 1 : -1) * (36 + i * 4), lz = shoreRadius + 60 + i * 42;
    Vector3.TransformCoordinatesFromFloatsToRef(lx, 0, lz, b.root.getWorldMatrix(), w);
    for (const template of parts) {
      const inst = template.createInstance(`${template.name}-${i}`);
      inst.position.copyFrom(w);
      inst.rotation.y = i * 2.3;
      inst.freezeWorldMatrix();
      b.owned.push(inst);
      b.list.push(inst);
    }
    places.push([lx, 10.1, lz, 5.5]);
  }
  fires(b, places, true);
}

async function gale(b: Builder) {
  const shape: TerrainShape = { radius: 108, height: 72, seed: 31, profile: PROFILES.plateau(0.9), ragged: 0.34 };
  const authored = b.env.galeLand;
  const shoreRadius = authored ? 146 : shape.radius;
  if (authored) {
    authored.addAllToScene();
    const rock = authored.materials.find(material => material.name === "Gale limestone");
    if (rock instanceof PBRMaterial && b.env.detail > 0) {
      const [limestone, turf] = await Promise.all([b.env.ground.get("limestone"), b.env.ground.get("grass")]);
      const strata = new GroundPlugin(rock, limestone, turf);
      // Wet, dark rock under the storm, the turf on its ledges green against it.
      strata.tintA = Color3.FromArray(groundTint("limestone", "#86837c"));
      strata.tintB = Color3.FromArray(groundTint("grass", "#5a7843"));
      strata.tiles = [8.5, 13, .44];
      strata.cover = [.58, .91, 23, .80];
      strata.bakedPigment = .68;
    } else if (rock instanceof PBRMaterial) {
      // Without the ground textures (the low tier) the model's pale stone would read as chalk under the
      // storm: it takes the textured rock's average colour, and the vertex pigment still shades it.
      rock.albedoColor = Color3.FromHexString("#86837c").toLinearSpace();
    }
    for (const node of authored.rootNodes) node.parent = b.root;
    for (const mesh of authored.meshes) {
      if (!mesh.getTotalVertices()) continue;
      mesh.receiveShadows = true;
      mesh.isPickable = false;
      b.list.push(mesh);
    }
    // The beacons' fires (build-gale-kit.py).
    fires(b, [[46, 167, -39, 17], [-77, 122.5, 20, 13], [107, 78.5, 74, 10]], true);
  } else {
    const chalk = await b.ground("gale-ground", "limestone", "grass", { tintA: "#ebe7df", tintB: "#7b9a52", cover: [0.78, 0.92, 50, 0.9] });
    await legacyGaleLand(b, shape, chalk);
    b.shoreRocks(shape, chalk, b.env.detail ? 22 : 12, [3, 5], ["coastal-cliff", "round-cliff"], 31);
  }
  await channelBeacons(b, shoreRadius);
  skyRay(b, [0, authored ? 165 : 105, 30], 150);
  if (!authored) windRibbons(b, b.env.detail ? 5 : 3, shoreRadius);
  return b.finish("aeolus", shoreRadius * 1.1, shoreRadius * 1.4);
}

async function conservatory(b: Builder) {
  const shape: TerrainShape = { radius: 104, height: 30, seed: 41, profile: PROFILES.plateau(0.78), ragged: 0.22, aspect: [1.25, 0.9] };
  const rock = await b.ground("vitrine-ground", "cliff", "grass", { tintA: "#a2938a", tintB: "#5c6b3e", cover: [0.8, 0.95, 18, 0.8] });
  const stone = await b.ground("vitrine-masonry", "masonry", null, { tintA: "#b3a698", tiles: [3, 3, 0.9] });
  const land = new Geo();
  b.terrain(land, shape, rock);
  b.mesh(land, "vitrine-land", rock);
  const y0 = ground(shape, 0, 20) - 0.5;
  // The stone base and the hall's low walls.
  const walls = new Geo(), iron = new Geo(), glass = new Geo();
  const L = 70, W = 22, Hw = 7, R = W / 2, z0 = 22;
  walls.box(0, y0 - 2, z0, L + 8, 6, W + 8, 0, 0.5);
  for (const sz of [-1, 1]) walls.box(0, y0 + 1 + Hw / 2, z0 + (sz * W) / 2, L, Hw, 1.2, 0, 0.5);
  for (const sx of [-1, 1]) walls.box((sx * L) / 2, y0 + 1 + Hw / 2, z0, 1.2, Hw, W, 0, 0.5);
  // The glass barrel vault and its iron ribs.
  const top = y0 + 1 + Hw;
  const ribs = 17, steps = 12;
  for (let i = 0; i < ribs; i++) {
    const x = -L / 2 + (i / (ribs - 1)) * L;
    const path: V3[] = [];
    for (let k = 0; k <= steps; k++) {
      const a = (k / steps) * Math.PI;
      path.push([x, top + Math.sin(a) * R * 0.95, z0 + Math.cos(a) * R]);
    }
    iron.tube(path, 0.22, 5, 1, false);
  }
  const g0 = glass.count;
  for (let k = 0; k <= steps; k++) {
    const a = (k / steps) * Math.PI;
    for (const x of [-L / 2, L / 2]) glass.vertex(x, top + Math.sin(a) * R * 0.95, z0 + Math.cos(a) * R, x > 0 ? 1 : 0, k / steps);
  }
  for (let k = 0; k < steps; k++) {
    const q = g0 + k * 2;
    glass.quad(q, q + 1, q + 3, q + 2);
  }
  // The crossing pavilion: a square glass tower with a tall pointed roof.
  const P = 13, ph = 12, py = top - 1;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) iron.tube([[sx * P, py - Hw, z0 + sz * P], [sx * P, py + ph, z0 + sz * P], [0, py + ph + 18, z0]], 0.35, 5, 1, false);
  const p0 = glass.count;
  const corners: [number, number][] = [[-P, -P], [P, -P], [P, P], [-P, P]];
  for (const [x, z] of corners) glass.vertex(x, py, z0 + z, 0, 0);
  for (const [x, z] of corners) glass.vertex(x, py + ph, z0 + z, 0, 1);
  const apex = glass.vertex(0, py + ph + 18, z0, 0.5, 1);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    glass.quad(p0 + i, p0 + 4 + i, p0 + 4 + j, p0 + j);
    glass.tri(p0 + 4 + i, apex, p0 + 4 + j);
  }
  b.mesh(walls, "vitrine-walls", stone);
  b.mesh(iron, "vitrine-iron", b.env.ship.iron);
  const pane = new PBRMaterial("vitrine-glass", b.env.scene);
  pane.albedoColor = Color3.FromHexString("#cfdce6").toLinearSpace();
  pane.alpha = 0.32;
  pane.roughness = 0.06;
  pane.metallic = 0;
  pane.emissiveColor = Color3.FromHexString("#b16dff").toLinearSpace();
  pane.emissiveIntensity = 0.35;
  pane.backFaceCulling = false;
  pane.twoSidedLighting = true;
  pane.environmentIntensity = 1.3;
  b.mat(pane);
  const gm = b.mesh(glass, "vitrine-glass", pane);
  if (gm) gm.alphaIndex = 4;
  // Violet light inside, crystals at the door and round the plateau.
  for (let i = 0; i < 6; i++) b.glow("violet", -L / 2 + 6 + i * ((L - 12) / 5), top - 2, z0, 11);
  b.glow("violet", 0, py + 8, z0, 20);
  const crystals = new Geo();
  const violet = b.mat(emissive("vitrine-crystal", b.env.scene, "#b46bff", 1.8, "#3a1d55"));
  for (let i = 0; i < (b.env.detail ? 26 : 12); i++) {
    const a = (i / 26) * Math.PI * 2;
    const r = 30 + fbm(i, 4, 4) * 40;
    const x = Math.sin(a) * r * 1.2, z = z0 + Math.cos(a) * r * 0.7;
    const y = ground(shape, x, z) - 0.5;
    crystal(crystals, x, y, z, 3 + fbm(i, 7, 7) * 6, 0.8 + fbm(i, 2, 2) * 0.6, (fbm(i, 3, 3) - 0.5) * 0.6, (fbm(i, 5, 5) - 0.5) * 0.6);
    if (i % 3 === 0) b.glow("violet", x, y + 3, z, 6);
  }
  b.mesh(crystals, "vitrine-crystals", violet);
  const lamps = new Geo();
  b.lantern(lamps, "warm", -6, y0 + 4, z0 + W / 2 + 1.2, 5);
  b.lantern(lamps, "warm", 6, y0 + 4, z0 + W / 2 + 1.2, 5);
  b.mesh(lamps, "vitrine-lamps", b.mat(emissive("vitrine-lamp", b.env.scene, "#ffb35c", 2.2)));
  b.shoreRocks(shape, rock, b.env.detail ? 24 : 12, [3, 5], ["rock-face-a", "coastal-cliff", "moss-rocks"], 41);
  return b.finish("circe", shape.radius * 1.15, shape.radius * 1.45);
}

async function narrows(b: Builder) {
  // Gorge walls, not cones: sheer faces from the water, a broken shoulder, a crest that rises and falls along
  // the narrows (by bearing), and a strong surface noise that splits the faces into buttresses.
  const wall = (lean: number) => (s: number, a: number, n: number) =>
    smoothstep(1, 0.74, s) * (0.5 + 0.5 * Math.pow(Math.max(0, 1 - s), 0.45)) * (0.72 + 0.28 * Math.cos(a * 2 + lean)) * (0.7 + 0.55 * n);
  const left: TerrainShape = { radius: 62, height: 150, seed: 51, profile: wall(0.6), ragged: 0.38, roughness: 0.3 };
  const right: TerrainShape = { radius: 56, height: 128, seed: 57, profile: wall(-0.9), ragged: 0.4, roughness: 0.3 };
  const rock = await b.ground("choir-ground", "basalt", null, { tintA: "#59616b" });
  const pale = await b.ground("choir-stone", "limestone", null, { tintA: "#9aa6b3", tiles: [4, 4, 0.8] });
  const land = new Geo();
  let o = mark(land);
  b.terrain(land, left, rock);
  place(land, o, -78, 0, 0);
  o = mark(land);
  b.terrain(land, right, rock);
  place(land, o, 74, 0, -10);
  b.mesh(land, "choir-land", rock);
  // The Choir: tall hooded figures on the rocks at the mouth of the narrows, faces lit pale.
  const figures = new Geo(), crystals = new Geo();
  const robe: [number, number][] = [[5.8, -1], [5.2, 4], [3.8, 14], [2.8, 21], [3.1, 23.5], [2.5, 26.5], [1.1, 28.6], [0.05, 29.2]];
  const spots: [number, number, number, number][] = [[-30, 58, -0.4, 1.1], [-12, 74, -0.15, 0.95], [14, 70, 0.2, 1.05], [32, 50, 0.45, 0.9], [-46, 34, -0.7, 0.85]];
  for (const [x, z, yaw, s] of spots) {
    const f = mark(figures);
    figures.lathe(robe, 12, 0, 0, 0, 1);
    // A hood falls forward: lean the top.
    const P = figures.positions;
    for (let i = f * 3; i < P.length; i += 3) P[i + 2] += Math.pow(Math.max(0, P[i + 1] - 20) / 9, 2) * 1.6;
    figures.box(0, 1.5, 0, 9, 5, 7, 0, 1);
    place(figures, f, x, -1, z, yaw, s);
    b.glow("cyan", x + Math.sin(yaw) * 2.2 * s, 25.5 * s, z + Math.cos(yaw) * 2.2 * s, 3.6 * s);
    for (let k = 0; k < 5; k++) crystal(crystals, x + Math.sin(k * 2.4) * 6, -0.5, z + Math.cos(k * 2.4) * 6, 4 + k * 1.3, 0.9, Math.sin(k) * 0.4, Math.cos(k * 1.7) * 0.4);
    b.glow("cyan", x, 3, z + 4, 9);
  }
  b.mesh(figures, "choir-figures", pale);
  // Crystal veins along the cliff feet.
  for (let i = 0; i < (b.env.detail ? 30 : 14); i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (40 + fbm(i, 1, 2) * 20), z = -40 + i * 4;
    crystal(crystals, x, -0.5, z, 5 + fbm(i, 3, 3) * 9, 1 + fbm(i, 4, 4), (fbm(i, 5, 5) - 0.5) * 0.7, side * 0.3);
    if (i % 4 === 0) b.glow("cyan", x, 4, z, 8);
  }
  b.mesh(crystals, "choir-crystals", b.mat(emissive("choir-crystal", b.env.scene, "#8fe3ff", 1.6, "#1d3a4a")));
  // A lantern tower on the right shoulder.
  const stone = await b.ground("choir-masonry", "masonry", null, { tintA: "#7f8790", tiles: [3, 3, 0.9] });
  const tw = new Geo(), roof = new Geo(), lamp = new Geo();
  const ty = terrainHeight(right, -26, 28) - 2;
  tower(tw, roof, lamp, 4.5, 20);
  for (const g of [tw, roof, lamp]) place(g, 0, 74 - 26, ty, 18);
  b.mesh(tw, "choir-tower", stone);
  b.mesh(roof, "choir-roof", b.env.ship.dark);
  b.mesh(lamp, "choir-lamp", b.mat(emissive("choir-lamp", b.env.scene, "#ffc070", 2.2)));
  b.glow("warm", 48, ty + 24, 18, 12);
  for (let i = 0; i < (b.env.detail ? 18 : 8); i++) {
    const a = (i / 18) * Math.PI * 2;
    b.rock(i % 2 ? "rock-face-a" : "rock-face-b", rock, -78 + Math.sin(a) * 60, -3, Math.cos(a) * 60, a, 4 + (i % 3));
    b.rock(i % 2 ? "rock-face-b" : "mountainside", rock, 74 + Math.sin(a) * 54, -3, -10 + Math.cos(a) * 54, a + 1, 3 + (i % 2));
  }
  return b.finish("sirens", 150, 190);
}

async function gullet(b: Builder) {
  const shape: TerrainShape = { radius: 112, height: 88, seed: 61, profile: PROFILES.crag(), ragged: 0.34 };
  const rock = await b.ground("gullet-ground", "cliff", null, { tintA: "#58525c" });
  const land = new Geo();
  b.terrain(land, shape, rock);
  b.mesh(land, "gullet-land", rock);
  // The tower on the crag with its stair down the cliff.
  const stone = await b.ground("gullet-masonry", "masonry", null, { tintA: "#867e78", tiles: [3, 3, 0.9] });
  const tw = new Geo(), roof = new Geo(), lamp = new Geo();
  const tx = 48, tz = shape.radius * 0.62, ty = ground(shape, tx, tz) - 2;
  tower(tw, roof, lamp, 6, 26);
  for (const g of [tw, roof, lamp]) place(g, 0, tx, ty, tz);
  const a0 = mark(tw);
  arcade(tw, 30, 3, 12, 3, 0.5);
  place(tw, a0, tx - 18, ground(shape, tx - 18, tz + 18) - 3, tz + 18, 0.5);
  b.mesh(tw, "gullet-tower", stone);
  b.mesh(roof, "gullet-roof", b.env.ship.dark);
  b.mesh(lamp, "gullet-lamp", b.mat(emissive("gullet-lamp", b.env.scene, "#ffb35c", 2.4)));
  b.glow("warm", tx, ty + 31, tz, 16);
  // The tendrils: necks rising from the cliff and curling over the water, each with a violet lure.
  const skin = b.mat(plain("gullet-tendril", b.env.scene, "#2b2430", 0.45));
  skin.sheen.isEnabled = true;
  skin.sheen.color = Color3.FromHexString("#8a5cc4");
  skin.sheen.intensity = 0.5;
  const sway = new SwayPlugin(skin);
  sway.amp = 5;
  sway.freq = 0.55;
  sway.height = 90;
  b.updates.push(t => {
    sway.time = t;
  });
  const count = b.env.detail ? 6 : 4;
  const tips: { mesh: Mesh; tip: V3; glow: AbstractMesh }[] = [];
  for (let i = 0; i < count; i++) {
    const f = i / (count - 1) - 0.5;
    const bx = f * 90, bz = shape.radius * (0.62 + 0.1 * Math.cos(f * 3)), by = ground(shape, bx, bz) - 6;
    const h = 62 + fbm(i, 2, 2) * 30, reach = 30 + fbm(i, 4, 4) * 24, curl = (fbm(i, 6, 6) - 0.5) * 30;
    const path: V3[] = [];
    for (let k = 0; k <= 16; k++) {
      const u = k / 16;
      path.push([curl * Math.sin(u * 2.2) + f * 20 * u, h * Math.sin(u * 1.4) / Math.sin(1.4), reach * u * u - 10 * Math.sin(u * Math.PI) * u]);
    }
    const g = new Geo();
    horn(g, path, 4.6, 1.1, 10);
    lump(g, path[16][0], path[16][1], path[16][2] + 1.5, 3.4, 0.8, 8, i);
    const m = meshFrom(g, `gullet-tendril-${i}`, b.env.scene, skin, b.root);
    m.position.set(bx, by, bz);
    m.alwaysSelectAsActiveMesh = true;
    b.owned.push(m);
    b.list.push(m);
    const glow = b.env.glow.place("violet", b.root, 0, 0, 0, 9);
    b.owned.push(glow);
    b.list.push(glow);
    tips.push({ mesh: m, tip: [path[16][0], path[16][1] + 2, path[16][2] + 4], glow });
  }
  const w = new Vector3(), inv = b.root.getWorldMatrix().clone().invert();
  b.updates.push(t => {
    // The shader's sway, mirrored here so each lure stays at its head.
    for (const q of tips) {
      q.mesh.computeWorldMatrix(true);
      const M = q.mesh.getWorldMatrix();
      Vector3.TransformCoordinatesFromFloatsToRef(q.tip[0], q.tip[1], q.tip[2], M, w);
      const ph = M.m[12] * 0.13 + M.m[14] * 0.07, T = t * sway.freq, hh = Math.min(1, q.tip[1] / sway.height) ** 2;
      w.x += (Math.sin(T + ph) + 0.35 * Math.sin(T * 2.3 + ph * 1.7)) * sway.amp * hh;
      w.z += Math.cos(T * 0.8 + ph * 1.3) * sway.amp * 0.6 * hh;
      Vector3.TransformCoordinatesToRef(w, inv, w);
      (q.glow.parent as TransformNode).position.copyFrom(w);
    }
  });
  // The whirlpool before the crag.
  const R = 52, lx = -20, lz = shape.radius + 85;
  const spiral = b.tex(
    paintedTexture("gullet-spiral", b.env.scene, 512, 512, (ctx, wd, ht) => {
      ctx.fillStyle = "#123a3c";
      ctx.fillRect(0, 0, wd, ht);
      const cx = wd / 2, cy = ht / 2;
      for (let arm = 0; arm < 5; arm++)
        for (let k = 0; k < 220; k++) {
          const f = k / 220, a = arm * ((Math.PI * 2) / 5) + f * 9, r = f * wd * 0.5;
          ctx.fillStyle = `rgba(230,250,245,${0.08 + 0.45 * f * (1 - f)})`;
          ctx.beginPath();
          ctx.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3 + f * 10, 1.5 + f * 3, a + 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, wd * 0.18);
      g.addColorStop(0, "rgba(70,240,216,0.9)");
      g.addColorStop(1, "rgba(70,240,216,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, wd, ht);
    }),
  );
  const water = new PBRMaterial("gullet-whirl", b.env.scene);
  water.albedoTexture = spiral;
  water.emissiveTexture = paintedGlow(b, "gullet-eye", "rgba(70,240,216,1)", "rgba(0,0,0,1)", true);
  water.emissiveColor = new Color3(0.4, 1, 0.9);
  water.emissiveIntensity = 0.9;
  water.roughness = 0.12;
  water.metallic = 0;
  b.mat(water);
  const fg = new Geo();
  funnel(fg, R, 16);
  const pool = meshFrom(fg, "gullet-whirlpool", b.env.scene, water, b.root);
  pool.position.set(lx, 0, lz);
  b.owned.push(pool);
  b.list.push(pool);
  b.glow("teal", lx, -6, lz, 40);
  const pw = Vector3.TransformCoordinates(new Vector3(lx, 0, lz), b.root.getWorldMatrix());
  b.hole = [pw.x, pw.z, R, 1];
  b.updates.push(t => {
    pool.rotation.y = -t * 0.45;
  });
  b.shoreRocks(shape, rock, b.env.detail ? 24 : 12, [3.5, 6], ["coastal-cliff", "rock-face-a", "mountainside"], 61);
  return b.finish("scylla", shape.radius * 1.1, shape.radius * 1.3);
}

/** A wreck: a broken hull's ribs and keel, a few planks, a snapped mast, lying in the shallows. */
export function wreck(timber: Geo, dark: Geo, x: number, z: number, yaw: number, roll: number, len: number) {
  const o = mark(timber), od = mark(dark);
  const ribs = Math.round(len / 1.6);
  timber.tube([[0, 0, -len / 2], [0, -0.2, 0], [0, 0.6, len / 2 + 1]], 0.45, 6, 1, true);
  for (let i = 0; i < ribs; i++) {
    const f = i / (ribs - 1), zz = -len / 2 + f * len, w = 3.6 * Math.sin(Math.PI * (0.15 + 0.7 * f));
    if (i % 4 === 3) continue;
    for (const side of [-1, 1]) {
      const path: V3[] = [];
      const broken = (i * 7 + side) % 3 === 0 ? 0.55 : 1;
      for (let k = 0; k <= 6; k++) {
        const u = (k / 6) * broken;
        path.push([side * w * Math.sin(u * 1.4), 3.2 * (1 - Math.cos(u * 1.4)), zz]);
      }
      timber.tube(path, 0.2, 5, 1, false);
    }
  }
  for (let k = 0; k < 5; k++) {
    const side = k % 2 ? 1 : -1, zz = -len * 0.3 + k * len * 0.12;
    dark.box(side * 2.6, 1.2 + k * 0.3, zz, 0.12, 0.5, len * 0.35, side * 0.25, 1);
  }
  dark.tube([[0, 0, -len * 0.1], [0.8, 7, -len * 0.1 - 2], [1.4, 11, -len * 0.1 - 3.5]], [0.35, 0.3, 0.26], 6, 1, true);
  for (const g of [timber, dark]) {
    const from = g === timber ? o : od;
    tilt(g, from, 0.12, roll);
    place(g, from, x, -1.2, z, yaw);
  }
}

async function driftwreck(b: Builder) {
  const main: TerrainShape = { radius: 72, height: 15, seed: 71, profile: PROFILES.plateau(0.65), ragged: 0.42 };
  const islet: TerrainShape = { radius: 40, height: 11, seed: 77, profile: PROFILES.plateau(0.6), ragged: 0.4 };
  const rock = await b.ground("drift-ground", "limestone", "sand", { tintA: "#77746b", tintB: "#b4a78a", cover: [0.6, 0.85, 1, 0.9] });
  const stone = await b.ground("drift-masonry", "masonry", null, { tintA: "#9c968c", tiles: [3, 3, 0.9] });
  const land = new Geo();
  b.terrain(land, main, rock);
  const o = mark(land);
  b.terrain(land, islet, rock);
  place(land, o, 150, 0, 20);
  b.mesh(land, "drift-land", rock);
  // The causeway between them, arched, broken through in two places.
  const walls = new Geo();
  for (const [x0, x1] of [[40, 82], [96, 124]] as const) {
    const a0 = mark(walls);
    arcade(walls, x1 - x0, Math.round((x1 - x0) / 10), 9, 6, 0.42);
    place(walls, a0, (x0 + x1) / 2, -2.5, 30, 0.08);
  }
  // The storm lantern tower on the main islet.
  const tw = new Geo(), roof = new Geo(), lamp = new Geo();
  const ty = terrainHeight(main, -10, 34) - 2;
  tower(tw, roof, lamp, 6, 26);
  b.mesh(walls, "drift-causeway", stone);
  for (const g of [tw, roof, lamp]) place(g, 0, -10, ty, 34);
  b.mesh(tw, "drift-tower", stone);
  b.mesh(roof, "drift-roof", b.env.ship.dark);
  b.mesh(lamp, "drift-lamp", b.mat(emissive("drift-lamp", b.env.scene, "#d8ffe6", 2.6)));
  b.glow("green", -10, ty + 31, 34, 22);
  b.glow("white", -10, ty + 31, 34, 9);
  // Wrecks in the shallows.
  const timber = new Geo(), dark = new Geo();
  const wrecks: [number, number, number, number, number][] = [[-60, 86, 0.6, 0.5, 18], [40, 70, -1.2, -0.7, 15], [110, 66, 2.1, 0.9, 12], [-20, 118, 1.4, -0.4, 16]];
  for (const w of wrecks.slice(0, b.env.detail ? 4 : 2)) wreck(timber, dark, ...w);
  b.mesh(timber, "drift-wreck-ribs", b.env.ship.timber);
  b.mesh(dark, "drift-wreck-planks", b.env.ship.dark);
  // Pilings of an old pier.
  const piles = new Geo();
  for (let i = 0; i < 9; i++) piles.tube([[30 + i * 5, -3, 52 + (i % 2) * 4], [30 + i * 5 + 0.3, 2.5 + (i % 3), 52 + (i % 2) * 4]], 0.4, 6, 1, true);
  b.mesh(piles, "drift-piles", b.env.ship.timber);
  b.shoreRocks(main, rock, b.env.detail ? 16 : 8, [2, 4], ["moss-rocks", "rock-face-b"], 71);
  return b.finish("calypso", 170, 230);
}

async function saltspire(b: Builder) {
  const shape: TerrainShape = {
    radius: 132,
    height: 170,
    seed: 81,
    ragged: 0.2,
    roughness: 0.025,
    // A plateau with the spire in the middle and a shoulder behind; in front, a low shelf for the hall.
    profile: (s, a, n) => {
      const front = Math.exp(-Math.pow(Math.atan2(Math.sin(a), Math.cos(a)) / 0.55, 4)) * smoothstep(0.6, 0.78, s);
      const plateau = 0.17 * smoothstep(1, 0.82, s) * (0.85 + 0.3 * n) * (1 - 0.95 * front);
      return Math.max(plateau, Math.exp(-Math.pow(s / 0.2, 2)) * (0.92 + 0.16 * n), 0.4 * Math.exp(-Math.pow((s - 0.25) / 0.12, 2)) * Math.pow(Math.max(0, Math.cos(a - 2.6)), 2));
    },
  };
  const salt = await b.ground("salt-ground", "limestone", "grass", { tintA: "#dcd6cd", tintB: "#6f8a58", cover: [0.75, 0.92, 12, 0.6] });
  const stone = await b.ground("salt-masonry", "masonry", null, { tintA: "#d2cbc0", tiles: [3, 3, 0.9] });
  const land = new Geo();
  b.terrain(land, shape, salt);
  b.mesh(land, "salt-land", salt);
  // The Hall of Twelve Rings: an arcade of twelve bays open to the sea, roofed in slate.
  const hall = new Geo(), slate = new Geo(), rings = new Geo(), lamps = new Geo();
  const L = 132, H = 22, D = 16, hz = shape.radius * 0.97;
  let o = mark(hall);
  arcade(hall, L, 12, H, 3.2, 0.48);
  place(hall, o, 0, -1, hz);
  o = mark(hall);
  arcade(hall, L, 12, H, 3.2, 0.48);
  place(hall, o, 0, -1, hz - D);
  hall.box(0, -2.5, hz - D / 2, L + 6, 4, D + 6, 0, 0.5);
  for (const sx of [-1, 1]) hall.box((sx * (L + 2)) / 2, H / 2 - 1, hz - D / 2, 3, H + 1, D + 3, 0, 0.5);
  // The roof: a long pitched slate roof over the hall.
  const r0 = slate.count, ry = H + 0.8, rh = 10;
  for (const [x, y, z] of [[-L / 2 - 2, ry, hz + 2.5], [L / 2 + 2, ry, hz + 2.5], [L / 2 + 2, ry + rh, hz - D / 2], [-L / 2 - 2, ry + rh, hz - D / 2], [-L / 2 - 2, ry, hz - D - 2.5], [L / 2 + 2, ry, hz - D - 2.5]] as const) slate.vertex(x, y, z, 0, 0);
  slate.quad(r0, r0 + 3, r0 + 2, r0 + 1);
  slate.quad(r0 + 4, r0 + 5, r0 + 2, r0 + 3);
  slate.tri(r0, r0 + 4, r0 + 3);
  slate.tri(r0 + 1, r0 + 2, r0 + 5);
  // A ring standing in each bay, on its post; a lantern between bays.
  for (let i = 0; i < 12; i++) {
    const x = -L / 2 + (i + 0.5) * (L / 12), z = hz - D / 2;
    const path: V3[] = [];
    for (let k = 0; k <= 20; k++) {
      const a = (k / 20) * Math.PI * 2;
      path.push([x + Math.sin(a) * 3.6, 7.5 + Math.cos(a) * 3.6, z]);
    }
    rings.tube(path, 0.42, 6, 1, false);
    rings.box(x, 2, z, 0.8, 4, 0.8, 0, 1);
    if (i < 11) b.lantern(lamps, "warm", x + L / 24, H * 0.42, hz + 1.9, 5, 0.7);
  }
  b.mesh(hall, "salt-hall", stone);
  b.mesh(slate, "salt-roof", b.env.ship.dark);
  b.mesh(rings, "salt-rings", b.mat(plain("salt-ring", b.env.scene, "#6e8f80", 0.42, 0.7)));
  b.mesh(lamps, "salt-lamps", b.mat(emissive("salt-lamp", b.env.scene, "#ffb35c", 2.4)));
  // The beacon on the spire.
  const peak = terrainHeight(shape, 0, 0);
  const beacon = new Geo();
  beacon.lathe([[3, -3], [3.4, 0], [2.2, 4], [0.05, 8]], 8, 0, peak, 0, 1);
  b.mesh(beacon, "salt-beacon", b.mat(emissive("salt-beacon", b.env.scene, "#ffd38a", 2.8)));
  b.glow("warm", 0, peak + 4, 0, 26);
  b.shoreRocks(shape, salt, b.env.detail ? 26 : 14, [3, 5.5], ["coastal-cliff", "round-cliff", "rock-face-a"], 81, a => Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.55);
  return b.finish("bow", shape.radius * 1.05, shape.radius * 1.35);
}

const BUILDERS: Record<TrialId, (b: Builder) => Promise<Island>> = {
  lotus: hushbloom,
  cyclops: hollow,
  aeolus: gale,
  circe: conservatory,
  sirens: narrows,
  scylla: gullet,
  calypso: driftwreck,
  bow: saltspire,
};

/** Build an island at world (x, z), turned to face `facing` (a point on the ship's course). */
export function buildIsland(env: IslandEnv, id: TrialId, at: readonly [number, number], facing: readonly [number, number]): Promise<Island> {
  return BUILDERS[id](new Builder(env, id, at, facing));
}
