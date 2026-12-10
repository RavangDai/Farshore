// Ships for the Harbor of Ithaca, raised from code (no model to license).
//
// `hullShell` lofts an original Greek hull: a long, low, round-bilged shell
// whose sheer sweeps up at both ends, the stern curling high into a fan
// (the aphlaston) and the bow dropping to a ram at the waterline. The
// merchant ships in the harbour and the player's ship share it.
//
// `PlayerShip` is the player's vessel, moored at the Long Pier. Its deck,
// rails and gangway never move (they are walked on and collide), and
// everything the shipyard sells is a visible part rebuilt from the saved
// ShipState: the sail's colour and painted emblem, the strake band, bronze
// bands when the hull is reinforced, collars on a heavier mast, a cargo net
// and more stowage, a bronze ram and eyes, shields on the rails, patches on a
// worn hull, and the ship's name painted on the stern.

import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Material } from "@babylonjs/core/Materials/material";
import { Kit } from "../../../engine/world/environment/kit.ts";
import { plainMaterial, paintedTexture } from "../../../engine/world/environment/world-materials.ts";
import { GROUP } from "../../../engine/world/physics/physics-manager.ts";
import { HULL_FINISHES, SAILS, type ShipState } from "../../../systems/ship/ship.ts";

export type Geometry = { pos: number[]; nrm: number[]; uv: number[]; idx: number[] };

/**
 * A hull shell in local space: +z toward the bow, +y up, the keel at y = 0,
 * the gunwale amidships at `depth`. Double-sided material expected (the
 * inside is seen from the deck).
 */
export function hullShell(length: number, beam: number, depth: number, o: { sternRise?: number; bowRise?: number; sections?: number; ring?: number } = {}): Geometry {
  const N = o.sections ?? 28;
  const M = o.ring ?? 8;
  const sternRise = o.sternRise ?? 1.6;
  const bowRise = o.bowRise ?? 0.7;
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
  const cols = M * 2 + 1;
  for (let i = 0; i <= N; i++) {
    const u = i / N; // 0 stern, 1 bow
    const z = (u - 0.5) * length;
    // Fuller aft of amidships, finer toward the bow.
    const fullness = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u * 0.96 + 0.02))), u < 0.5 ? 0.5 : 0.7);
    const half = (beam / 2) * fullness;
    const ends = Math.pow(Math.abs(u - 0.5) * 2, 3.2);
    const sheer = depth + (u < 0.5 ? sternRise : bowRise) * ends;
    // The keel line lifts at the stern and runs straight to the ram at the bow.
    const keel = u < 0.2 ? (0.2 - u) * 1.6 : 0;
    for (let j = -M; j <= M; j++) {
      const a = (j / M) * (Math.PI / 2);
      const x = half * Math.sin(a);
      const y = keel + (sheer - keel) * (1 - Math.cos(a));
      pos.push(x, y, z);
      nrm.push(Math.sin(a), -Math.cos(a) * 0.6, 0);
      uv.push((j + M) * 0.25, z * 0.5);
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j, b = a + cols;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { pos, nrm, uv, idx };
}

/** Hull width at a fraction along the length (0 stern, 1 bow), matching hullShell. */
export function hullHalfBeam(beam: number, u: number) {
  return (beam / 2) * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u * 0.96 + 0.02))), u < 0.5 ? 0.5 : 0.7);
}

type ShipMaterials = { hull: Material; deck: Material; wood: Material; bronze: Material; rope: Material; linen: Material };

/** Paint the sail cloth: the colour, a border, and the emblem (owl, eye, trident). */
function paintSail(ctx: CanvasRenderingContext2D, w: number, h: number, sail: (typeof SAILS)[keyof typeof SAILS], worn: boolean) {
  ctx.fillStyle = sail.colour;
  ctx.fillRect(0, 0, w, h);
  // Seams of the sewn cloths and a little weathering.
  ctx.strokeStyle = "rgba(0,0,0,0.12)";
  ctx.lineWidth = 2;
  for (let x = w / 8; x < w; x += w / 8) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(${worn ? "60,45,30" : "255,255,255"},${0.02 + (i % 5) * 0.008})`;
    const x = (Math.sin(i * 91.7) * 0.5 + 0.5) * w, y = (Math.sin(i * 37.3) * 0.5 + 0.5) * h;
    ctx.fillRect(x, y, 6 + (i % 7) * 3, 3 + (i % 3) * 2);
  }
  ctx.strokeStyle = sail.trim;
  ctx.lineWidth = w * 0.035;
  ctx.strokeRect(w * 0.03, h * 0.03, w * 0.94, h * 0.94);
  const cx = w / 2, cy = h * 0.52, s = Math.min(w, h) * 0.3;
  ctx.fillStyle = sail.trim;
  ctx.strokeStyle = sail.trim;
  if (sail.emblem === "owl") {
    // An owl: body, two eyes, ear tufts; an olive sprig under it.
    ctx.beginPath();
    ctx.ellipse(cx, cy + s * 0.15, s * 0.55, s * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.5, cy - s * 0.4);
    ctx.lineTo(cx - s * 0.35, cy - s * 0.85);
    ctx.lineTo(cx - s * 0.1, cy - s * 0.5);
    ctx.lineTo(cx + s * 0.1, cy - s * 0.5);
    ctx.lineTo(cx + s * 0.35, cy - s * 0.85);
    ctx.lineTo(cx + s * 0.5, cy - s * 0.4);
    ctx.fill();
    ctx.fillStyle = sail.colour;
    for (const dx of [-0.22, 0.22]) {
      ctx.beginPath();
      ctx.arc(cx + dx * s, cy - s * 0.2, s * 0.17, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = sail.trim;
    for (const dx of [-0.22, 0.22]) {
      ctx.beginPath();
      ctx.arc(cx + dx * s, cy - s * 0.2, s * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineWidth = s * 0.05;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.9, cy + s * 1.05);
    ctx.quadraticCurveTo(cx, cy + s * 0.85, cx + s * 0.9, cy + s * 1.05);
    ctx.stroke();
    for (let k = -3; k <= 3; k++) {
      ctx.beginPath();
      ctx.ellipse(cx + k * s * 0.25, cy + s * 0.98 - Math.abs(k) * s * 0.02, s * 0.09, s * 0.04, k * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (sail.emblem === "eye") {
    // The apotropaic eye, black-figure style.
    ctx.lineWidth = s * 0.1;
    ctx.beginPath();
    ctx.moveTo(cx - s, cy);
    ctx.quadraticCurveTo(cx, cy - s * 0.85, cx + s, cy);
    ctx.quadraticCurveTo(cx, cy + s * 0.85, cx - s, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = sail.colour;
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.13, 0, Math.PI * 2);
    ctx.fill();
  } else if (sail.emblem === "trident") {
    ctx.lineWidth = s * 0.09;
    ctx.beginPath();
    ctx.moveTo(cx, cy + s * 1.1);
    ctx.lineTo(cx, cy - s * 0.9);
    for (const dx of [-0.42, 0.42]) {
      ctx.moveTo(cx + dx * s, cy - s * 0.85);
      ctx.lineTo(cx + dx * s, cy - s * 0.3);
      ctx.quadraticCurveTo(cx + dx * s, cy - s * 0.05, cx, cy - s * 0.05);
    }
    ctx.stroke();
    for (const dx of [-0.42, 0, 0.42]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * s - s * 0.11, cy - s * 0.82);
      ctx.lineTo(cx + dx * s, cy - s * 1.05);
      ctx.lineTo(cx + dx * s + s * 0.11, cy - s * 0.82);
      ctx.fill();
    }
    // Running waves along the foot.
    ctx.lineWidth = s * 0.05;
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      ctx.arc(w * 0.12 + k * w * 0.15, h * 0.88, s * 0.14, Math.PI, Math.PI * 1.9);
      ctx.stroke();
    }
  }
}

/** The ship's name in painted letters on a stern board. */
function paintName(ctx: CanvasRenderingContext2D, w: number, h: number, name: string) {
  ctx.fillStyle = "#1d1712";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#a9813f";
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.fillStyle = "#e9cf8f";
  ctx.font = `600 ${Math.round(h * 0.42)}px "Cinzel Variable", "Cinzel", Georgia, serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(name.toUpperCase(), w / 2, h / 2 + 2, w * 0.9);
}

/**
 * The player's ship. Local frame: +z to the bow. `root` is placed at the
 * keel, amidships; the deck is at `deckY` above the water.
 */
export class PlayerShip {
  readonly root: TransformNode;
  readonly length: number;
  readonly beam: number;
  /** Deck height above the root (the root sits at the waterline). */
  readonly deck = 1.55;
  private scene: Scene;
  private mats: ShipMaterials;
  private fixed: Mesh[] = [];
  private parts: Mesh[] = [];
  private owned: { dispose(): void }[] = [];
  private state: ShipState | null = null;
  /** Shadow casters change when the parts are rebuilt. */
  onRebuilt: ((meshes: Mesh[]) => void) | null = null;

  constructor(scene: Scene, mats: ShipMaterials, at: Vector3, yaw: number, length: number, beam: number) {
    this.scene = scene;
    this.mats = mats;
    this.length = length;
    this.beam = beam;
    this.root = new TransformNode("player-ship", scene);
    this.root.position.copyFrom(at);
    this.root.rotation.y = yaw;
    this.buildFixed();
  }

  /** World point from ship-local coordinates. */
  world(x: number, y: number, z: number) {
    this.root.computeWorldMatrix(true);
    return Vector3.TransformCoordinates(new Vector3(x, y, z), this.root.getWorldMatrix());
  }

  /** The parts that never change: deck, rails, benches, gangway, steering oars, mast step. And their colliders. */
  private buildFixed() {
    const kit = new Kit(this.scene);
    const { deck, wood, rope } = this.mats;
    const L = this.length, B = this.beam, D = this.deck;
    // The deck: planks from stern platform to foredeck.
    kit.box(deck, new Vector3(0, D - 0.06, 0), new Vector3(B * 0.78, 0.12, L * 0.8));
    // Raised stern platform (the captain's place) and foredeck.
    kit.box(deck, new Vector3(0, D + 0.25, -L * 0.36), new Vector3(B * 0.6, 0.1, L * 0.1));
    kit.box(wood, new Vector3(0, D + 0.1, -L * 0.31), new Vector3(B * 0.6, 0.3, 0.12));
    kit.box(deck, new Vector3(0, D + 0.18, L * 0.34), new Vector3(B * 0.42, 0.1, L * 0.08));
    // Rowing benches across the waist.
    for (let k = -4; k <= 4; k++) kit.box(wood, new Vector3(0, D + 0.32, k * 1.35), new Vector3(B * 0.74, 0.08, 0.32));
    // Oars shipped along both sides, blades outboard.
    for (let k = -4; k <= 4; k++) {
      for (const side of [-1, 1]) {
        kit.box(wood, new Vector3(side * (B * 0.5 + 0.9), D + 0.35, k * 1.35 + 0.3), new Vector3(3.6, 0.06, 0.06), { yaw: side * 0.12, roll: side * -0.18 });
        kit.box(wood, new Vector3(side * (B * 0.5 + 2.55), D + 0.05, k * 1.35 + 0.1), new Vector3(0.7, 0.03, 0.22), { yaw: side * 0.12, roll: side * -0.18 });
      }
    }
    // Twin steering oars at the stern quarters.
    for (const side of [-1, 1]) {
      kit.box(wood, new Vector3(side * B * 0.42, D - 0.4, -L * 0.42), new Vector3(0.12, 3.6, 0.12), { pitch: 0.5, roll: side * 0.15 });
      kit.box(wood, new Vector3(side * B * 0.44, -0.6, -L * 0.48), new Vector3(0.08, 1.2, 0.5), { pitch: 0.5 });
    }
    // Mast step and the forestay and backstay lines.
    kit.box(wood, new Vector3(0, D + 0.15, 0.6), new Vector3(0.6, 0.3, 0.6));
    const ropeLine = (a: Vector3, b: Vector3, r = 0.025) => {
      const mid = a.add(b).scale(0.5);
      const d = b.subtract(a);
      const len = d.length();
      const yaw = Math.atan2(d.x, d.z);
      const pitch = Math.atan2(Math.hypot(d.x, d.z), d.y);
      kit.lathe(rope, mid.subtract(new Vector3(0, 0, 0)), [[r, -len / 2], [r, len / 2]], 5, { yaw, pitch }, 0, 0, false);
    };
    ropeLine(new Vector3(0, D + 8.4, 0.6), new Vector3(0, D + 0.6, L * 0.44));
    ropeLine(new Vector3(0, D + 8.4, 0.6), new Vector3(0, D + 0.9, -L * 0.4));
    for (const side of [-1, 1]) ropeLine(new Vector3(0, D + 8.2, 0.6), new Vector3(side * B * 0.46, D + 0.5, 0.2));
    // Colliders: the deck to stand on, the platform, the rails to stop a walk off the side.
    kit.collide(GROUP.solid, { kind: "box", centre: new Vector3(0, D - 0.1, 0), size: new Vector3(B * 0.8, 0.2, L * 0.82) });
    kit.collide(GROUP.solid, { kind: "box", centre: new Vector3(0, D + 0.15, -L * 0.36), size: new Vector3(B * 0.6, 0.3, L * 0.1) });
    kit.collide(GROUP.prop, { kind: "box", centre: new Vector3(0, D + 0.18, L * 0.34), size: new Vector3(B * 0.42, 0.16, L * 0.08) });
    for (let k = -4; k <= 4; k++) kit.collide(GROUP.prop, { kind: "box", centre: new Vector3(0, D + 0.18, k * 1.35), size: new Vector3(B * 0.72, 0.3, 0.32) });
    this.fixedColliders = [...kit.colliders.entries()].map(([group, parts]) => ({ group, parts }));
    this.fixed = kit.build("ship-fixed");
    for (const m of this.fixed) {
      m.parent = this.root;
      m.unfreezeWorldMatrix();
    }
  }

  /** Static collision parts in ship-local space, by group (the runtime turns them into world bodies). */
  fixedColliders: { group: number; parts: import("../../../engine/world/physics/physics-manager.ts").ColliderPart[] }[] = [];

  get meshes() {
    return [...this.fixed, ...this.parts];
  }

  /** Rebuild every part that shows the ship's state (cheap: a few thousand triangles). */
  apply(state: ShipState) {
    if (this.state && JSON.stringify(this.state) === JSON.stringify(state)) return;
    this.state = JSON.parse(JSON.stringify(state)) as ShipState;
    for (const m of this.parts) m.dispose();
    for (const o of this.owned) o.dispose();
    this.parts = [];
    this.owned = [];
    const scene = this.scene;
    const kit = new Kit(scene);
    const L = this.length, B = this.beam, D = this.deck;
    const { hull, wood, bronze, rope } = this.mats;
    const has = (id: string) => state.upgrades.includes(id);
    const worn = state.condition < 85;

    // The hull shell, its pitch colour, and the strake band in the chosen finish.
    const shell = hullShell(L, B, D + 1.4, { sternRise: 2.4, bowRise: 0.9 });
    kit.raw(hull, new Vector3(0, -0.9, 0), {}, shell.pos, shell.nrm, shell.uv, shell.idx);
    const finish = HULL_FINISHES[state.hull];
    const band = plainMaterial(`ship-band-${state.hull}`, scene, finish.band, 0.62);
    band.backFaceCulling = false;
    this.owned.push(band);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 18; i++) {
        const u = 0.08 + (i / 17) * 0.84;
        const z = (u - 0.5) * L;
        const half = (B / 2) * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u * 0.96 + 0.02))), u < 0.5 ? 0.5 : 0.7);
        kit.box(band, new Vector3(side * (half + 0.03), D + 0.18, z), new Vector3(0.05, 0.32, L / 17 + 0.05), { yaw: side * (u - 0.5) * -0.35 });
        if (has("hull-reinforcement")) {
          // Bronze-shod strakes along the waterline.
          kit.box(bronze, new Vector3(side * (half * 0.95 + 0.04), 0.05, z), new Vector3(0.05, 0.12, L / 17 + 0.05), { yaw: side * (u - 0.5) * -0.35 });
        }
        if (worn && i % 5 === 2) {
          // A pale patch of new timber over a worn plank.
          kit.box(wood, new Vector3(side * (half * 0.98 + 0.05), 0.6, z + 0.3), new Vector3(0.04, 0.38, 0.9), { yaw: side * (u - 0.5) * -0.35 });
        }
      }
    }
    if (has("hull-reinforcement")) {
      // Doubled frames visible inside the rail.
      for (let k = -5; k <= 5; k++) for (const side of [-1, 1]) kit.box(wood, new Vector3(side * B * 0.36, D + 0.3, k * 1.3 + 0.65), new Vector3(0.12, 0.5, 0.14));
    }
    // The stern fan and the stem post.
    for (let k = 0; k < 5; k++) kit.box(wood, new Vector3((k - 2) * 0.16, D + 2.3 + Math.abs(k - 2) * -0.12, -L / 2 - 0.25), new Vector3(0.08, 1.3, 0.08), { roll: (k - 2) * 0.22, pitch: -0.5 });
    kit.box(wood, new Vector3(0, D + 0.7, L / 2 + 0.15), new Vector3(0.18, 1.8, 0.18), { pitch: 0.35 });

    // The name on the stern.
    const nameTex = paintedTexture("ship-name", scene, 512, 96, (ctx, w, h) => paintName(ctx, w, h, state.name));
    const nameMat = plainMaterial("ship-name", scene, "#ffffff", 0.7);
    nameMat.albedoTexture = nameTex;
    this.owned.push(nameTex, nameMat);
    kit.box(nameMat, new Vector3(0, D + 0.55, -L / 2 + 0.25), new Vector3(B * 0.48, 0.42, 0.05));

    // The mast and yard; collars when reinforced.
    const mastR = has("reinforced-mast") ? 0.17 : 0.12;
    kit.lathe(wood, new Vector3(0, D, 0.6), [[mastR * 1.15, 0], [mastR, 4], [mastR * 0.8, 9]], 10, {}, GROUP.solid);
    if (has("reinforced-mast")) for (const y of [1.2, 3.2, 5.4, 7.2]) kit.lathe(bronze, new Vector3(0, D + y, 0.6), [[mastR * 1.35, 0], [mastR * 1.35, 0.22]], 12);
    kit.lathe(wood, new Vector3(0, D + 8.2, 0.6), [[0.09, -B * 1.15], [0.11, 0], [0.09, B * 1.15]], 8, { roll: Math.PI / 2 });

    // The sail: painted cloth hung from the yard, bellied a little.
    const sail = SAILS[state.sail];
    const sailTex = paintedTexture(`sail-${state.sail}`, scene, 512, 384, (ctx, w, h) => paintSail(ctx, w, h, sail, worn));
    const sailMat = plainMaterial(`sail-${state.sail}`, scene, "#ffffff", 0.92);
    sailMat.albedoTexture = sailTex;
    sailMat.backFaceCulling = false;
    sailMat.twoSidedLighting = true;
    this.owned.push(sailTex, sailMat);
    {
      const W = B * 2.1, H = 5.6, cols = 10, rows = 6;
      const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let r = 0; r <= rows; r++) {
        for (let c = 0; c <= cols; c++) {
          const u = c / cols, v = r / rows;
          const belly = Math.sin(Math.PI * u) * Math.sin(Math.PI * (0.15 + v * 0.85)) * 0.55;
          pos.push((u - 0.5) * W, -v * H, belly);
          nrm.push(0, 0, 1);
          uv.push(1 - u, 1 - v);
        }
      }
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c, b = a + cols + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
      kit.raw(sailMat, new Vector3(0, D + 8.05, 0.85), {}, pos, nrm, uv, idx);
    }

    // Bronze ram cap and painted eyes at the bow.
    if (has("bronze-prow")) {
      kit.lathe(bronze, new Vector3(0, -0.05, L / 2 + 0.5), [[0.02, -1.1], [0.32, -0.3], [0.36, 0], [0.3, 0.25], [0.02, 0.6]], 10, { pitch: Math.PI / 2 });
      for (const side of [-1, 1]) {
        const eye = plainMaterial("prow-eye", scene, "#f3ead6", 0.5);
        this.owned.push(eye);
        kit.lathe(eye, new Vector3(side * (B * 0.14 + 0.05), D - 0.1, L / 2 - 0.9), [[0.0, 0], [0.26, 0.01], [0.26, 0.03]], 12, { roll: -side * Math.PI / 2, yaw: side * 0.5 });
        kit.lathe(bronze, new Vector3(side * (B * 0.14 + 0.08), D - 0.1, L / 2 - 0.9), [[0.0, 0], [0.11, 0.01], [0.11, 0.04]], 10, { roll: -side * Math.PI / 2, yaw: side * 0.5 });
      }
    }
    // Shields along both rails.
    if (has("rail-shields")) {
      const faces = ["#8f2a2a", "#1f3f63", "#b5742e", "#e9dfc8"];
      faces.forEach((colour, k) => {
        const m = plainMaterial(`shield-${k}`, scene, colour, 0.5, 0.2);
        this.owned.push(m);
        for (let i = k; i < 10; i += 4) for (const side of [-1, 1]) {
          const z = (i - 4.5) * 1.25;
          const u = z / L + 0.5;
          const half = (B / 2) * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u * 0.96 + 0.02))), u < 0.5 ? 0.5 : 0.7);
          kit.lathe(m, new Vector3(side * (half + 0.12), D + 0.45, z), [[0, 0], [0.42, 0.02], [0.45, 0.07], [0.42, 0.1]], 14, { roll: side * -Math.PI / 2 });
          kit.lathe(bronze, new Vector3(side * (half + 0.22), D + 0.45, z), [[0, 0], [0.1, 0.02], [0.1, 0.05]], 8, { roll: side * -Math.PI / 2 });
        }
      });
    }
    // Cargo amidships: always some; more, under a net, with the expansion.
    const cargo = has("cargo-expansion") ? 9 : 4;
    for (let i = 0; i < cargo; i++) {
      const x = ((i % 3) - 1) * 0.7, z = -2.2 - Math.floor(i / 3) * 0.75;
      kit.lathe(this.mats.linen, new Vector3(x, D + 0.38, z), [[0.05, 0], [0.22, 0.12], [0.28, 0.4], [0.2, 0.62], [0.09, 0.72], [0.1, 0.82]], 10);
    }
    if (has("cargo-expansion")) {
      kit.box(wood, new Vector3(0, D + 0.25, -3.1), new Vector3(B * 0.62, 0.5, 0.1));
      kit.box(wood, new Vector3(0, D + 0.25, -1.5), new Vector3(B * 0.62, 0.5, 0.1));
      for (let k = 0; k < 5; k++) kit.box(rope, new Vector3(-0.9 + k * 0.45, D + 1.25, -2.3), new Vector3(0.03, 0.03, 1.8), { roll: 0.1 });
      for (let k = 0; k < 4; k++) kit.box(rope, new Vector3(0, D + 1.25, -3 + k * 0.5), new Vector3(2.0, 0.03, 0.03));
    }
    this.parts = kit.build("ship-parts");
    for (const m of this.parts) {
      m.parent = this.root;
      m.unfreezeWorldMatrix();
    }
    this.onRebuilt?.(this.meshes);
  }

  dispose() {
    for (const m of [...this.fixed, ...this.parts]) m.dispose();
    for (const o of this.owned) o.dispose();
    this.fixed = [];
    this.parts = [];
    this.owned = [];
    this.root.dispose();
  }
}

/** A merchant ship or fishing boat for the harbour: static meshes in the scene's kit (shared materials). */
export function merchantShip(kit: Kit, m: { hull: Material; deck: Material; wood: Material; linen: Material; rope: Material }, at: Vector3, yaw: number, length: number, beam: number, furled = true) {
  const depth = 1.4;
  const shell = hullShell(length, beam, depth, { sternRise: 1.4, bowRise: 0.5 });
  // Rotate the shell points about y by yaw (kit.raw places with a placement).
  kit.raw(m.hull, new Vector3(at.x, at.y - 0.45, at.z), { yaw }, shell.pos, shell.nrm, shell.uv, shell.idx);
  const off = (lx: number, ly: number, lz: number) => new Vector3(at.x + lx * Math.cos(yaw) + lz * Math.sin(yaw), at.y + ly, at.z - lx * Math.sin(yaw) + lz * Math.cos(yaw));
  kit.box(m.deck, off(0, depth - 0.5, 0), new Vector3(beam * 0.72, 0.1, length * 0.7), { yaw });
  kit.lathe(m.wood, off(0, depth - 0.45, 0.4), [[0.12, 0], [0.09, 7]], 8);
  kit.lathe(m.wood, off(0, depth + 5.6, 0.4), [[0.07, -beam * 0.9], [0.09, 0], [0.07, beam * 0.9]], 6, { roll: Math.PI / 2, yaw });
  if (furled) {
    // The sail brailed up to the yard.
    kit.lathe(m.linen, off(0, depth + 5.35, 0.45), [[0.12, -beam * 0.82], [0.24, 0], [0.12, beam * 0.82]], 8, { roll: Math.PI / 2, yaw });
  }
  // Cargo: amphorae and bales on deck.
  for (let i = 0; i < 6; i++) {
    const lz = -length * 0.18 + (i % 3) * 0.8, lx = (Math.floor(i / 3) - 0.5) * 0.9;
    kit.lathe(m.linen, off(lx, depth - 0.45, lz), [[0.05, 0], [0.2, 0.1], [0.26, 0.38], [0.18, 0.6], [0.08, 0.7]], 8);
  }
  kit.box(m.rope, off(0, depth - 0.3, -length * 0.36), new Vector3(0.5, 0.2, 0.5), { yaw });
}

export type { ShipMaterials };
export const shipTint = (hex: string) => Color3.FromHexString(hex).toLinearSpace();
export type ShipPBR = PBRMaterial;
