// The eight islands as the voyage sees them: silhouettes on the horizon,
// raised from code (lathed rock, boxes, glass) with the lights that tell them
// apart at five hundred metres. Each faces the ship along its local +z.
//
//   Somnar        terraced garden, violet lanterns
//   Grael         black basalt peaks, an ember-lit cave mouth
//   Gale Reaches  chalk sea stacks, gold beacons on the water
//   Vitrine       glass spires and a lit conservatory dome
//   Choir Narrows coral spires with glowing tips, pale masks
//   Gullet Strait twin black cliffs, Vhorrak's violet eyes in the rock
//   Still Isle    a low isle, a keeper's light, wrecked hulls adrift
//   Saltspire     a harbour town on its hill, a lighthouse

import type { Scene } from "@babylonjs/core/scene";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Material } from "@babylonjs/core/Materials/material";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Kit, type Placement } from "../world/environment/kit.ts";
import { glowMaterial, plainMaterial } from "../world/environment/world-materials.ts";
import { hullShell } from "../../world/regions/ithaca/ship-model.ts";
import type { TrialId } from "../../lib/arcade/arcade.ts";
import { seeded } from "./sky.ts";

type Profile = [number, number][];

export type Island = { meshes: Mesh[]; dispose(): void };

/** Height of a lathe profile at a radius (the profile runs from the widest base up to the peak). */
function heightAt(profile: Profile, r: number) {
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, h0] = profile[i], [r1, h1] = profile[i + 1];
    if (r <= r0 && r >= r1) return h0 + ((r0 - r) / Math.max(1e-6, r0 - r1)) * (h1 - h0);
  }
  return r > profile[0][0] ? profile[0][1] : profile[profile.length - 1][1];
}

/** A sphere-like lathe profile of radius r, centred on its base point. */
const ball = (r: number): Profile => [[0.01, -r], [r * 0.7, -r * 0.7], [r, 0], [r * 0.7, r * 0.7], [0.01, r]];

/**
 * Build `id`'s island at (x, z), turned by `facing` (radians) so its front
 * looks at the ship. Every mesh is static; one draw per material.
 */
export function buildIsland(scene: Scene, id: TrialId, x: number, z: number, facing: number, seed: number): Island {
  const kit = new Kit(scene);
  const owned: Material[] = [];
  const random = seeded(seed);
  const cos = Math.cos(facing), sin = Math.sin(facing);
  /** A point in the island's frame (+z towards the ship) in the world. */
  const at = (lx: number, ly: number, lz: number) => new Vector3(x + lx * cos + lz * sin, ly, z - lx * sin + lz * cos);
  const turn = (p: Placement = {}): Placement => ({ ...p, yaw: (p.yaw ?? 0) + facing });
  const mat = (name: string, hex: string, roughness = 0.9, metallic = 0) => {
    const m = plainMaterial(`isle-${id}-${name}`, scene, hex, roughness, metallic);
    owned.push(m);
    return m;
  };
  const glow = (name: string, hex: string, intensity: number) => {
    const m = glowMaterial(`isle-${id}-${name}`, scene, Color3.FromHexString(hex).toLinearSpace(), intensity);
    owned.push(m);
    return m;
  };
  const glass = (name: string, hex: string, emissive: string, alpha: number) => {
    const m = mat(name, hex, 0.06) as PBRMaterial;
    m.emissiveColor = Color3.FromHexString(emissive).toLinearSpace();
    m.alpha = alpha;
    return m;
  };
  const rock = (m: Material, lx: number, lz: number, profile: Profile, segs: number, p: Placement = {}) => kit.lathe(m, at(lx, 0, lz), profile, segs, turn(p));
  const light = (m: Material, lx: number, ly: number, lz: number, r: number) => kit.lathe(m, at(lx, ly, lz), ball(r), 8);

  switch (id) {
    case "lotus": {
      // Somnar: a terraced hill of dusky stone, dark foliage on the steps, violet lanterns along the terrace edges.
      const terraces: Profile = [[96, -6], [92, 4], [78, 10], [74, 18], [60, 24], [56, 32], [42, 38], [38, 46], [24, 52], [12, 58], [0.5, 60]];
      rock(mat("stone", "#3c3040"), 0, 0, terraces, 11);
      const leaf = mat("leaf", "#28332a");
      for (let i = 0; i < 16; i++) {
        const a = random() * Math.PI * 2, r = [80, 64, 47, 30][i % 4];
        kit.lathe(leaf, at(Math.cos(a) * r, heightAt(terraces, r) + 2, Math.sin(a) * r), ball(4 + random() * 3), 6);
      }
      const lantern = glow("lantern", "#d08cff", 2.2);
      for (let i = 0; i < 15; i++) {
        const a = (i / 15) * Math.PI * 2 + random() * 0.2, r = [77, 59, 41][i % 3];
        light(lantern, Math.cos(a) * r, heightAt(terraces, r) + 1.5, Math.sin(a) * r, 2.4);
      }
      break;
    }
    case "cyclops": {
      // Grael: black basalt peaks; an ember glow in the cave mouth at the foot of the tallest.
      const basalt = mat("basalt", "#1d1b1b", 0.85);
      rock(basalt, 0, 0, [[70, -6], [56, 40], [30, 90], [8, 126], [0.5, 132]], 6);
      rock(basalt, -58, -8, [[52, -6], [36, 34], [12, 80], [0.5, 88]], 5, { yaw: 0.6 });
      rock(basalt, 52, 8, [[46, -6], [30, 36], [10, 66], [0.5, 72]], 6, { yaw: 1.1 });
      rock(basalt, 18, 44, [[34, -6], [22, 18], [6, 30], [0.5, 32]], 5);
      // The cave mouth: an arch on a ledge above the sea, red-lit from deep inside, embers bright on its floor.
      const deep = glow("cave", "#4a1406", 1);
      for (const [y, w, h] of [[15, 16, 14], [23.5, 11, 4], [27, 6, 3]]) kit.box(deep, at(0, y, 57), new Vector3(w, h, 6));
      kit.box(glow("ember", "#ff7a30", 2.4), at(0, 8.6, 60.2), new Vector3(13, 2.4, 0.6));
      kit.box(basalt, at(0, 4, 62), new Vector3(30, 8, 8), turn({ yaw: 0.2 }));
      const worm = glow("glowworm", "#7fe8d0", 1.6);
      for (let i = 0; i < 9; i++) light(worm, (random() - 0.5) * 80, 30 + random() * 60, 20 + random() * 20, 1.2);
      break;
    }
    case "aeolus": {
      // The Gale Reaches: chalk sea stacks capped with grass, and the Veilkeepers' gold beacons on the water between them.
      const chalk = mat("chalk", "#e3ddd0", 0.8), grass = mat("grass", "#6f8a4c");
      for (let i = 0; i < 9; i++) {
        const r = 7 + random() * 9, h = 35 + random() * 60, lx = -130 + i * 32 + (random() - 0.5) * 14, lz = (random() - 0.5) * 120;
        rock(chalk, lx, lz, [[r, -5], [r * 0.92, h * 0.6], [r * 0.78, h * 0.97], [r * 0.6, h]], 7, { yaw: random() * 3 });
        kit.lathe(grass, at(lx, h, lz), [[r * 0.62, 0], [r * 0.5, 1.2], [0.5, 1.6]], 7);
      }
      const pillar = mat("pillar", "#bdb6a6", 0.75), beacon = glow("beacon", "#ffd27a", 2.6);
      for (let i = 0; i < 5; i++) {
        const lx = -90 + i * 45, lz = 70 + (i % 2) * 25;
        rock(pillar, lx, lz, [[2, -4], [1.6, 20], [2.4, 22]], 8);
        light(beacon, lx, 24.5, lz, 2.4);
      }
      break;
    }
    case "circe": {
      // Vitrine: a low dark island, a forest of glass spires, and the conservatory's dome lit from within.
      rock(mat("ground", "#2c2f2c"), 0, 0, [[120, -6], [110, 6], [80, 16], [40, 22], [0.5, 24]], 10);
      const spire = glass("spire", "#cdbcf2", "#4a3470", 0.7);
      for (let i = 0; i < 11; i++) {
        const a = random() * Math.PI * 2, r = 20 + random() * 60, h = 30 + random() * 50, w = 3 + random() * 4;
        rock(spire, Math.cos(a) * r, Math.sin(a) * r, [[w, 14], [w * 0.7, 14 + h * 0.6], [0.2, 14 + h]], 6, { yaw: random() * 2 });
      }
      kit.lathe(glass("dome", "#f2d6c4", "#6a3420", 0.55), at(0, 22, 14), [[24, 0], [23, 8], [18, 17], [10, 22], [0.5, 24]], 14);
      light(glow("hearth", "#ffb070", 2.2), 0, 31, 14, 7);
      break;
    }
    case "sirens": {
      // The Choir Narrows: coral spires standing out of the sea, glowing at their tips, pale masks on their flanks.
      const coral = mat("coral", "#a8576f", 0.7), tip = glow("tip", "#7fe0d6", 2.4), mask = glow("mask", "#efe6ff", 1.3);
      for (let i = 0; i < 17; i++) {
        const r = 3 + random() * 4, h = 25 + random() * 45, lx = (random() - 0.5) * 280, lz = (random() - 0.5) * 170;
        rock(coral, lx, lz, [[r, -3], [r * 0.7, h * 0.3], [r * 0.95, h * 0.55], [r * 0.45, h * 0.86], [0.3, h]], 7, { yaw: random() * 3 });
        light(tip, lx, h + 1.4, lz, 1.9);
        if (i % 3 === 0) light(mask, lx, h * 0.5, lz + r * 0.9, 1.2);
      }
      break;
    }
    case "scylla": {
      // The Gullet Strait: two black cliffs with the strait between them; Vhorrak's eyes burn violet in the left-hand rock.
      // Wet black rock (a little sheen catches the lightning), each cliff a main mass with shoulders and a leaning stack.
      const cliff = mat("cliff", "#25232c", 0.55);
      rock(cliff, -85, 0, [[66, -8], [60, 40], [54, 72], [44, 110], [30, 140], [14, 156], [0.5, 160]], 7, { yaw: 0.3 });
      rock(cliff, -138, 24, [[32, -6], [25, 40], [11, 70], [0.5, 77]], 5, { yaw: 0.9 });
      rock(cliff, -44, 34, [[22, -6], [16, 30], [6, 52], [0.5, 56]], 5, { yaw: 2.1 });
      rock(cliff, -112, -30, [[13, -4], [10, 60], [4, 118], [0.3, 126]], 5, { pitch: 0.12, roll: -0.1 });
      rock(cliff, 85, 10, [[60, -8], [55, 50], [46, 90], [30, 124], [12, 138], [0.5, 142]], 6, { yaw: 1.2 });
      rock(cliff, 136, 0, [[34, -6], [26, 45], [8, 80], [0.5, 84]], 5, { yaw: 0.4 });
      rock(cliff, 52, 42, [[20, -6], [14, 26], [0.5, 40]], 5, { yaw: 1.7 });
      rock(cliff, 118, 40, [[9, -4], [7, 40], [2.5, 78], [0.3, 82]], 5, { pitch: -0.1, roll: 0.14 });
      const eye = glow("eye", "#a070ff", 2.6);
      light(eye, -30, 55, 14, 2.6);
      light(eye, -27, 63, 8, 2.2);
      light(eye, -33, 47, 4, 2);
      break;
    }
    case "calypso": {
      // The Still Isle: a low hump, a keeper's lit hut, and the graveyard of drifting hulls before it.
      const isle: Profile = [[82, -6], [70, 8], [40, 20], [0.5, 26]];
      rock(mat("sand", "#4a4540"), 0, -30, isle, 9);
      // The hut on the near slope, its lamp facing the sea.
      const hy = heightAt(isle, Math.hypot(8, 20));
      kit.box(mat("hut", "#5a4a3c"), at(8, hy + 2.5, -10), new Vector3(8, 6, 7), turn());
      light(glow("keeper", "#ffcf8a", 2.6), 8, hy + 3, -6.3, 1.4);
      const timber = mat("timber", "#5a4a3e", 0.92);
      (timber as PBRMaterial).backFaceCulling = false;
      // The wrecks drift out towards the course, so the ship sails in among the nearest of them.
      for (let i = 0; i < 10; i++) {
        const len = 14 + random() * 10, shell = hullShell(len, 4 + random() * 1.6, 2.8, { sections: 14, ring: 5 });
        const lx = (random() - 0.5) * 280, lz = 60 + random() * 220;
        kit.raw(timber, at(lx, -0.4 - random() * 0.6, lz), turn({ yaw: random() * Math.PI * 2, pitch: (random() - 0.5) * 0.4, roll: (random() - 0.5) * 0.6 }), shell.pos, shell.nrm, shell.uv, shell.idx);
        if (i % 3 !== 2) kit.box(timber, at(lx, 5, lz), new Vector3(0.6, 12, 0.6), turn({ roll: (random() - 0.5) * 1.2, pitch: (random() - 0.5) * 0.6 }));
      }
      break;
    }
    case "bow": {
      // Saltspire: the harbour town climbing its hill, warm windows, a mole into the sea and the lighthouse on the point.
      const hill: Profile = [[110, -6], [100, 8], [70, 22], [35, 34], [0.5, 38]];
      rock(mat("hill", "#4d463f"), 0, 0, hill, 10);
      const wall = mat("wall", "#c8b597", 0.85), roof = mat("roof", "#6a4636", 0.8), lamp = glow("window", "#ffcf7a", 2);
      for (let i = 0; i < 24; i++) {
        const a = -Math.PI / 2 - 1.3 + random() * 2.6, r = 20 + random() * 66, lx = Math.cos(a) * r, lz = -Math.sin(a) * r;
        const y = heightAt(hill, r), wdt = 6 + random() * 5, h = 5 + random() * 5, yaw = random() * 0.6 - 0.3;
        kit.box(wall, at(lx, y + h / 2, lz), new Vector3(wdt, h, wdt * 0.8), turn({ yaw }));
        kit.box(roof, at(lx, y + h + 0.9, lz), new Vector3(wdt * 1.1, 1.8, wdt * 0.9), turn({ yaw }));
        if (i % 2 === 0) kit.box(lamp, at(lx, y + h * 0.55, lz + wdt * 0.41), new Vector3(1.4, 1.4, 0.3), turn({ yaw }));
      }
      kit.box(mat("mole", "#5a534b"), at(-20, 1.5, 98), new Vector3(70, 3, 6), turn({ yaw: 0.25 }));
      const tower = mat("tower", "#d8d0c0", 0.7), ty = heightAt(hill, 46);
      rock(tower, 34, 30, [[5, ty], [4, ty + 40], [3.2, ty + 46]], 10);
      light(glow("light", "#ffe2a0", 3.2), 34, ty + 48.5, 30, 3.2);
      break;
    }
  }
  const meshes = kit.build(`isle-${id}`);
  return {
    meshes,
    dispose() {
      for (const m of meshes) m.dispose();
      for (const m of owned) m.dispose();
    },
  };
}
