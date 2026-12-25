// The Farshore, built in code from her lines (systems/ship/farshore-layout.ts)
// for the voyage (M4.5), reusable wherever a scene can load the voyage's
// texture sets.
//
//   hull      twelve clinker strakes a side, each a real plank band that laps
//             the one below (the step catches the light), two of them painted
//             cream; a keel, a stem post that curls aft over the bow, a stern
//             post and a transom with lit windows
//   decks     the main deck, the stern castle with its stair and rails, the
//             foredeck Kael reads the stones from; the bulwark's inner face,
//             its frames and cap rail
//   rig       mast with iron bands, a braced yard, the cloth sail
//             (sail-cloth.ts), shrouds and ratlines, stays, lifts, braces and
//             sheets, coils of rope on deck
//   oars      eight a side through iron-ringed ports, one mesh instanced,
//             posed every frame from the deck script's stroke
//   lanterns  the prow lantern on its chain, its ring of eight Veilstones; two
//             stern lanterns
//   cargo     barrels, crates and buckets (CC0 props) under a lashed tarp
//   marks     what each island cleared left on her (petals, scars, sail
//             patches, glass, coral, a split rail, driftwood planks)
//
// All static geometry is merged into one mesh per material.

import { mergeParts } from "./merge.ts";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { Material } from "@babylonjs/core/Materials/material";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { TrialId } from "../../lib/arcade/arcade.ts";
import { FARSHORE, deckHeightAt, halfBeamAt, halfWidthAt, hullPoint, hullU, keelAt, oarPort, ringTurn, sectionAt, sheerAt, stoneSocket } from "../../systems/ship/farshore-layout.ts";
import { STONE_COLOURS, STORY_ORDER, type ShipMarks } from "../../systems/ship/voyage-marks.ts";
import { oarFrame, rowerSeat, type OarPose } from "../../lib/story/voyage-deck.ts";
import { EDGE_ATTRIBUTE, Geo, ropePath, type V3 } from "./geo.ts";
import { ROPE_LAY } from "./cordage.ts";
import { SailCloth, type SailWind } from "./sail-cloth.ts";
import { Pennant } from "./pennant.ts";
import { shipMaterials, type ShipMaterials, type ShipTextures } from "./ship-materials.ts";
import { writeVertices } from "./write-vertices.ts";

export type ShipDetail = "low" | "medium" | "high";

export type FarshoreShipOptions = {
  marks: ShipMarks;
  detail: ShipDetail;
  surface: 0 | 1 | 2;
  /** The side the wind fills her from (+1 her starboard quarter): the yard is braced to it. */
  side: 1 | -1;
  /** The weather's rain on her deck, 0 - 1. */
  wet: number;
  /** The CC0 props (barrels, crates, buckets), if loaded. */
  props: PropKit | null;
};

const lin = (hex: string) => Color3.FromHexString(hex).toLinearSpace();
const STRAKES = 12;
const PAINTED = new Set([9, 11]);
/** The hull texture's boards: how many across it, and how far below its foot the first one starts (v). */
const BOARDS = 13, BOARD_FOOT = 40 / 1024;
/** Metres of deck a texture of nine boards covers. */
const PLANKING = 1.7;

/** Timber (the grain runs along each piece) and rope (its strands laid round it). */
function timberGeo() {
  const geo = new Geo();
  geo.grain = true;
  return geo;
}
function ropeGeo(lay = ROPE_LAY) {
  const geo = new Geo();
  geo.lay = lay;
  return geo;
}

/** The yard's radius at `x` along it: it tapers to both arms. */
function yardRadius(x: number) {
  const Y = FARSHORE.yard, f = Math.abs(x) / (Y.half / 2);
  return f < 1 ? Y.radius - (Y.radius - 0.11) * f : 0.11 - 0.04 * (f - 1);
}

function toMesh(geo: Geo, name: string, scene: Scene, material: Material, parent: TransformNode, normals = true, updatable = false) {
  if (normals) geo.computeNormals();
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = geo.positions;
  data.normals = geo.normals;
  data.uvs = geo.uvs;
  data.indices = geo.indices;
  data.applyToMesh(mesh, updatable);
  if (geo.edges.length) mesh.setVerticesData(EDGE_ATTRIBUTE, geo.edges, false, 4);
  mesh.material = material;
  mesh.parent = parent;
  mesh.isPickable = false;
  return mesh;
}

/** The CC0 props as merged templates, instanced wherever they are placed. */
export class PropKit {
  private templates = new Map<string, Mesh>();
  constructor(container: AssetContainer, scene: Scene) {
    container.addAllToScene();
    for (const group of ["barrel", "crate", "bucket", "pier"]) {
      const node = container.transformNodes.find(n => n.name === group);
      if (!node) continue;
      const parts = node.getChildMeshes(false).filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
      for (const p of parts) {
        p.computeWorldMatrix(true);
        p.setParent(null);
        p.bakeCurrentTransformIntoVertices();
      }
      // Pieces sharing a material merge into one mesh; the pier keeps its planks and poles apart.
      const byMaterial = new Map<Material | null, Mesh[]>();
      for (const p of parts) byMaterial.set(p.material, [...(byMaterial.get(p.material) ?? []), p]);
      let k = 0;
      for (const list of byMaterial.values()) {
        const merged = mergeParts(list);
        if (!merged) continue;
        merged.name = `prop-${group}-${k}`;
        merged.isVisible = false;
        merged.isPickable = false;
        // The instances take this from their template: the cargo sits in the sail's shadow with the deck.
        merged.receiveShadows = true;
        this.templates.set(`${group}:${k++}`, merged);
      }
    }
    void scene;
    for (const root of container.meshes.filter(m => m.name === "__root__")) root.dispose(false, false);
  }

  has(kind: string) {
    return [...this.templates.keys()].some(k => k.startsWith(`${kind}:`));
  }

  /** Place a prop (every part of it) under `parent`. */
  place(kind: string, parent: TransformNode, x: number, y: number, z: number, yaw = 0, scale = 1, tilt = 0): InstancedMesh[] {
    const out: InstancedMesh[] = [];
    for (const [key, mesh] of this.templates) {
      if (!key.startsWith(`${kind}:`)) continue;
      const inst = mesh.createInstance(`${mesh.name}-${out.length}`);
      inst.parent = parent;
      inst.position.set(x, y, z);
      // An instance copies its source's rotationQuaternion (identity after the bake), which would make
      // `rotation` a no-op: drop it so the yaw and tilt apply.
      inst.rotationQuaternion = null;
      inst.rotation.set(tilt, yaw, 0);
      inst.scaling.setAll(scale);
      inst.isPickable = false;
      out.push(inst);
    }
    return out;
  }

  /** Every template mesh (their materials and textures go with them on dispose). */
  meshes() {
    return [...this.templates.values()];
  }

  dispose() {
    for (const m of this.templates.values()) {
      const mat = m.material;
      m.dispose(false, false);
      if (mat) {
        for (const t of mat.getActiveTextures()) t.dispose();
        mat.dispose();
      }
    }
    this.templates.clear();
  }
}

export class FarshoreShip {
  readonly root: TransformNode;
  readonly yard: TransformNode;
  readonly sail: SailCloth;
  private readonly pennant: Pennant | null;
  readonly materials: ShipMaterials;
  /** The prow lantern (its chain swings it) and the glow of its flame. */
  readonly lantern: TransformNode;
  /** The Veilstone ring under it (turnRing, socketWorld). Assigned while the lantern is built. */
  private ring!: TransformNode;
  readonly flame: PBRMaterial;
  readonly sternGlow: PBRMaterial;
  private readonly meshes: AbstractMesh[] = [];
  readonly forestay: AbstractMesh;
  private readonly owned: { dispose(): void }[] = [];
  private readonly oars: AbstractMesh[] = [];
  private readonly collars: AbstractMesh[] = [];
  private readonly steering: TransformNode;
  private readonly stoneMaterials = new Map<TrialId, PBRMaterial>();
  private readonly sheets: Mesh;
  private readonly sheetPos: Float32Array;
  private sheetFrom: [number, number, number][];
  private readonly detail: ShipDetail;
  private readonly brace: number;

  constructor(scene: Scene, textures: ShipTextures, opts: FarshoreShipOptions) {
    this.detail = opts.detail;
    this.root = new TransformNode("farshore", scene);
    this.root.rotationQuaternion = null;
    const M = (this.materials = shipMaterials(scene, textures, opts.wet, opts.surface));
    this.owned.push(...M.all);
    const stations = opts.detail === "high" ? 64 : opts.detail === "medium" ? 46 : 30;

    const G = { hull: new Geo(), paint: new Geo(), deck: new Geo(), timber: timberGeo(), dark: timberGeo(), iron: new Geo(), brass: new Geo(), rope: ropeGeo(), canvas: new Geo(), tarp: new Geo() };
    this.buildHull(G, stations);
    this.buildDecks(G);
    this.buildCastle(G);
    this.buildPosts(G);
    this.buildMast(G);
    this.buildFittings(G);
    if (opts.marks.scars) this.buildScars(G);
    if (opts.marks.driftwood) this.buildDriftwood(G);
    if (opts.marks.crackedRail) this.buildCrackedRail(G);

    // The yard, braced so the sail fills from the wind's side.
    this.brace = -opts.side * 0.36;
    this.yard = new TransformNode("farshore-yard", scene);
    this.yard.parent = this.root;
    this.yard.position.set(0, FARSHORE.yard.height, FARSHORE.mast.z + 0.3);
    this.yard.rotation.y = this.brace;
    const yardGeo = timberGeo();
    const Y = FARSHORE.yard;
    yardGeo.tube([[-Y.half, 0, 0], [-Y.half * 0.5, 0, 0], [0, 0, 0], [Y.half * 0.5, 0, 0], [Y.half, 0, 0]], [0.07, 0.11, Y.radius, 0.11, 0.07], 8, 1.5, true);
    this.meshes.push(toMesh(yardGeo, "farshore-yard-spar", scene, M.timber, this.yard));
    const yardIron = new Geo();
    // Each band shrunk on to the spar where it is, as it tapers.
    for (const x of [-Y.half + 0.25, -1.8, 1.8, Y.half - 0.25]) yardIron.tube([[x - 0.061, 0, 0], [x - 0.06, 0, 0], [x + 0.06, 0, 0], [x + 0.061, 0, 0]], [0.05, yardRadius(x) + 0.012, yardRadius(x) + 0.012, 0.05], 10, 1, false);
    this.meshes.push(toMesh(yardIron, "farshore-yard-iron", scene, M.iron, this.yard));

    // Columns come in multiples of the nine cloths, so the seams land on the grid.
    this.sail = new SailCloth(scene, this.yard, opts.detail === "high" ? { cols: 54, rows: 24 } : opts.detail === "medium" ? { cols: 36, rows: 18 } : { cols: 18, rows: 11 }, { patches: opts.marks.patches, frayed: opts.surface > 0, rope: M.rope });
    this.sail.mesh.position.z = 0.16;
    this.buildRobands(scene, M);
    this.owned.push(this.sail);
    this.pennant = opts.surface > 0 ? new Pennant(scene, this.root, opts.detail === "high") : null;
    if (this.pennant) {
      this.owned.push(this.pennant);
    }

    this.buildRigging(G);
    // The forestay to the stem's head is a mesh of its own: a scripted shot looking past the bow can leave it out.
    const stay = ropeGeo();
    stay.tube(ropePath([0, FARSHORE.mast.height - 0.25, FARSHORE.mast.z], [0, FARSHORE.stem.top - 0.2, FARSHORE.stem.z + 0.25], 0.06, 10), 0.03, 6, 1);
    this.forestay = toMesh(stay, "farshore-forestay", scene, M.rope, this.root);
    this.meshes.push(this.forestay);
    this.buildRails(G);
    // Before the meshes are made: the tarp over the cargo and its lashings are part of them.
    if (opts.props) this.placeCargo(opts.props, G);

    for (const [key, geo] of Object.entries(G)) {
      if (!geo.count) continue;
      const mat = (M as unknown as Record<string, Material>)[key];
      const mesh = toMesh(geo, `farshore-${key}`, scene, mat, this.root);
      this.meshes.push(mesh);
    }

    // The sheets run from the sail's clews to the rail; their ends move with the cloth.
    this.sheetFrom = [-1, 1].map(s => [s * (halfWidthAt(-1.6, FARSHORE.deck + FARSHORE.bulwark) - 0.05), FARSHORE.deck + FARSHORE.bulwark + 0.05, -1.6] as [number, number, number]);
    // Built a metre long and stretched to some four and a half: the lay is shortened to match.
    const sheetGeo = ropeGeo(ROPE_LAY / 4.5);
    for (let i = 0; i < 2; i++) sheetGeo.tube(ropePath([0, 0, 0], [0, 1, 0], 0, 6), 0.022, 5, 1);
    this.sheets = toMesh(sheetGeo, "farshore-sheets", scene, M.rope, this.root, false, true);
    // They follow the cloth every frame (writeVertices), beyond the bounds they were built with.
    this.sheets.alwaysSelectAsActiveMesh = true;
    this.sheetPos = new Float32Array(sheetGeo.positions);
    this.meshes.push(this.sheets);

    this.buildOars(scene, M);
    this.steering = new TransformNode("farshore-steering-oar", scene);
    this.steering.parent = this.root;
    this.steering.position.set(1.43, FARSHORE.castle.deck + 0.64, -9.36);
    const steeringLoom = timberGeo(), steeringBlade = timberGeo();
    steeringLoom.tube([[-0.47, 0.17, 0.46], [0, 0, 0], [0.37, -1.7, -0.78], [0.50, -3.3, -1.55]], [0.044, 0.063, 0.071, 0.052], 9, 1, true);
    steeringBlade.tube([[0.35, -2.55, -1.19], [0.41, -2.90, -1.45], [0.51, -3.62, -1.80], [0.54, -3.83, -1.91]], [0.055, 0.16, 0.19, 0.082], 5, 1, true);
    const collar = new Geo();
    collar.tube([[-0.13, 0.046, 0.12], [0.12, -0.05, -0.10]], 0.074, 8, 1, true);
    this.meshes.push(toMesh(steeringLoom, "farshore-steering-loom", scene, M.timber, this.steering));
    this.meshes.push(toMesh(steeringBlade, "farshore-steering-blade", scene, M.timber, this.steering));
    this.meshes.push(toMesh(collar, "farshore-steering-collar", scene, M.brass, this.steering));
    const lantern = this.buildLantern(scene, M, opts.marks);
    this.lantern = lantern.node;
    this.flame = lantern.flame;
    this.sternGlow = this.buildSternLanterns(scene, M);
    this.buildDeckLanterns(scene, M, this.sternGlow);
    if (opts.marks.petals) this.buildPetals(scene);
    if (opts.marks.glass) this.buildGlass(scene);
    if (opts.marks.coral) this.buildCoral(scene);

    for (const m of this.meshes) {
      // An instance takes its source's shadow setting (Babylon warns on every frame it is set on one).
      if (m.getClassName() !== "InstancedMesh") m.receiveShadows = true;
      m.isPickable = false;
    }
  }

  // ------------------------------------------------------------------ hull --

  private buildHull(G: Record<string, Geo>, stations: number) {
    const us: number[] = [];
    for (let m = 0; m <= stations; m++) us.push(0.5 - 0.5 * Math.cos((Math.PI * m) / stations));
    const lap = 0.028;
    // Metres along her for the planks' grain; each strake is cut from one board of the texture, never its neighbour's.
    const arc = (u: number) => -FARSHORE.length / 2 + u * FARSHORE.length;
    for (const side of [-1, 1]) {
      for (let s = 0; s < STRAKES; s++) {
        const geo = PAINTED.has(s) ? G.paint : G.hull;
        const v0 = s / STRAKES, v1 = (s + 1) / STRAKES;
        const shift = ((s * 7919) % 13) / 13, board = (s * 5 + (side > 0 ? 0 : 7)) % BOARDS;
        const o = geo.count;
        const bottom = hullPoint(0.5, v0, side), top = hullPoint(0.5, v1, side);
        const width = Math.hypot(top[0] - bottom[0], top[1] - bottom[1]);
        for (let m = 0; m <= stations; m++) {
          const u = us[m];
          for (let r = 0; r <= 2; r++) {
            const v = v0 + ((v1 - v0) * r) / 2;
            const p = hullPoint(u, v, side);
            // The lower edge laps outside the strake below it.
            const out = lap * (1 - r / 2) * Math.min(1, halfBeamAt(u) * 2);
            const dy = r === 0 ? -0.012 : 0;
            const vertex = geo.vertex(p[0] + side * out, p[1] + dy, p[2], arc(u) / 3.2 + shift, (board + 0.08 + (r / 2) * 0.84) / BOARDS - BOARD_FOOT);
            geo.setEdge(vertex, u * FARSHORE.length, width * r / 2, FARSHORE.length, width);
          }
        }
        for (let m = 0; m < stations; m++) for (let r = 0; r < 2; r++) {
          const a = o + m * 3 + r, b = a + 1, c = a + 4, d = a + 3;
          // Outward: +x on the starboard side, -x on the port side.
          if (side > 0) geo.quad(a, d, c, b);
          else geo.quad(a, b, c, d);
        }
        // Stagger the scarf joints between strakes. The recessed joint shadows
        // and paired bronze heads follow the real hull surface.
        if (this.detail !== "low") for (let joint = 1; joint <= 4; joint++) {
          const u = (joint + (s % 3 - 1) * 0.27 + side * 0.10) / 5;
          const lower = hullPoint(u - 0.0012, v0 + 0.005, side);
          const upper = hullPoint(u + 0.0012, v1 - 0.006, side);
          G.dark.tube([[lower[0] + side * 0.029, lower[1], lower[2]], [upper[0] + side * 0.007, upper[1], upper[2]]], 0.007, 4, 1);
          for (const dz of [-0.006, 0.006]) {
            const p = hullPoint(u + dz, (v0 + v1) * 0.5, side);
            G.brass.tube([[p[0] + side * 0.014, p[1], p[2]], [p[0] + side * 0.021, p[1], p[2]]], 0.017, 5, 1, true);
          }
        }
      }
      // The bulwark's inner face, from the deck to the sheer: planked like the deck (frames stand against it).
      const inner = G.deck;
      const o = inner.count;
      const zs: number[] = [];
      for (let m = 0; m <= stations; m++) zs.push(-FARSHORE.length / 2 + 0.25 + us[m] * (FARSHORE.length - 0.6));
      for (const z of zs) {
        const u = hullU(z), deck = deckHeightAt(side * 0.5, z), sheer = sheerAt(u);
        for (let r = 0; r <= 1; r++) {
          const y = r ? sheer - 0.02 : deck - 0.02;
          const x = side * Math.max(0.05, halfWidthAt(z, y) - 0.07);
          inner.setEdge(inner.vertex(x, y, z, z / PLANKING, y / PLANKING), z - zs[0], r ? sheer - deck : 0, zs[zs.length - 1] - zs[0], sheer - deck);
        }
      }
      for (let m = 0; m < zs.length - 1; m++) {
        const a = o + m * 2, b = a + 1, c = a + 3, d = a + 2;
        // Inward: -x on the starboard side.
        if (side > 0) inner.quad(a, b, c, d);
        else inner.quad(a, d, c, b);
      }
      // The cap rail along the sheer.
      const rail: V3[] = zs.filter((_, i) => i % 2 === 0).map(z => {
        const y = sheerAt(hullU(z));
        return [side * Math.max(0.02, halfWidthAt(z, y - 0.01) - 0.03), y + 0.04, z];
      });
      G.timber.tube(rail, 0.075, 6, 1.4);
    }
    // The transom: planks across the stern between the two sides.
    const geo = G.hull;
    const o = geo.count;
    for (let r = 0; r <= 8; r++) {
      const v = r / 8;
      for (const side of [-1, 1]) {
        const p = hullPoint(0, v, side);
        geo.vertex(p[0], p[1], p[2] - 0.01, p[0] / 2.3, p[1] / 2.3);
      }
    }
    for (let r = 0; r < 8; r++) geo.quad(o + r * 2, o + r * 2 + 1, o + r * 2 + 3, o + r * 2 + 2);

    // The keel, the stem and its curl, the stern post.
    const keel: V3[] = [];
    for (let m = 0; m <= 24; m++) {
      const u = 0.02 + (m / 24) * 0.96;
      keel.push([0, keelAt(u) - 0.1, -FARSHORE.length / 2 + u * FARSHORE.length + 0.02]);
    }
    G.dark.tube(keel, 0.13, 4, 1.5);
    const stem: V3[] = [];
    for (let i = 0; i <= 10; i++) {
      const p = hullPoint(1, i / 10, 0);
      stem.push([0, p[1], p[2] + 0.06]);
    }
    // Above the sheer it rises and leans forward, then curls aft into a scroll the lantern hangs from.
    const top = stem[stem.length - 1], head = stem.length;
    const cz = top[2] - 0.15, cy = FARSHORE.stem.top - 0.45;
    stem.push([0, top[1] + 0.55, top[2] + 0.12], [0, cy, top[2] + 0.15]);
    for (let i = 1; i <= 26; i++) {
      const a = (i / 26) * Math.PI * 1.8;
      const r = 0.48 * (1 - (i / 26) * 0.66);
      stem.push([0, cy + Math.sin(a) * r, cz + Math.cos(a) * r]);
    }
    this.carve(G, stem, head, 0.13, 0.2);
    const stern: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const p = hullPoint(0, i / 8, 0);
      stern.push([0, p[1], p[2] - 0.05]);
    }
    // The stern post runs up past the castle's rail and curls forward over the helmsman's deck.
    const aft = stern[stern.length - 1][2] - 0.12, rail = FARSHORE.castle.deck + FARSHORE.bulwark;
    const sternHead = stern.length;
    stern.push([0, rail + 0.3, aft - 0.04], [0, rail + 0.62, aft]);
    for (let i = 1; i <= 18; i++) {
      const a = Math.PI - (i / 18) * Math.PI * 1.5, r = 0.3 * (1 - (i / 18) * 0.55);
      stern.push([0, rail + 0.62 + Math.sin(a) * r, aft + 0.3 + Math.cos(a) * r]);
    }
    this.carve(G, stern, sternHead, 0.11, 0.16);
  }

  /**
   * A stem or stern post: a carved beam that thickens to the sheer and tapers
   * into its scroll, with two cream laminations running up it from the painted
   * strakes, brass bands and a brass boss at the tip. `head` is the first point
   * above the sheer.
   */
  private carve(G: Record<string, Geo>, path: readonly V3[], head: number, width: number, depth: number) {
    const n = path.length;
    const taper = (i: number) => (i < head ? 0.62 + 0.38 * (i / head) : Math.max(0.28, 1 - ((i - head) / (n - 1 - head)) * 0.8));
    const halfX = path.map((_, i) => width * taper(i)), halfPlane = path.map((_, i) => depth * taper(i));
    G.dark.blade(path, halfX, halfPlane, 1.2);
    // The laminations, a finger proud of each face.
    const from = Math.max(1, Math.round(head * 0.62));
    for (const side of [-1, 1]) for (const at of [0.5, -0.35]) {
      const o = G.paint.count;
      for (let i = from; i < n; i++) {
        const a = path[i - 1], b = path[Math.min(n - 1, i + 1)], ty = b[1] - a[1], tz = b[2] - a[2], tl = Math.hypot(ty, tz) || 1;
        const ny = tz / tl, nz = -ty / tl, p = path[i], w = halfPlane[i];
        for (const k of [at - 0.17, at + 0.17]) G.paint.vertex(side * (halfX[i] + 0.006), p[1] + k * w * ny, p[2] + k * w * nz, i * 0.11, k);
      }
      for (let i = 0; i < n - 1 - from; i++) {
        const q = o + i * 2;
        if (side > 0) G.paint.quad(q, q + 2, q + 3, q + 1);
        else G.paint.quad(q, q + 1, q + 3, q + 2);
      }
    }
    for (const i of [head - 1, head + 1]) {
      const band: V3[] = [path[i], [0, path[i][1] + (path[i + 1][1] - path[i][1]) * 0.35, path[i][2] + (path[i + 1][2] - path[i][2]) * 0.35]];
      G.brass.blade(band, [halfX[i] + 0.016, halfX[i] + 0.016], [halfPlane[i] + 0.016, halfPlane[i] + 0.016], 1);
    }
    const tip = path[n - 1];
    G.brass.lathe([[0.001, -0.07], [0.05, -0.05], [0.07, 0], [0.05, 0.05], [0.001, 0.07]], 10, tip[0], tip[1], tip[2], 1);
  }

  // ----------------------------------------------------------------- decks --

  private buildDecks(G: Record<string, Geo>) {
    const C = FARSHORE.castle, F = FARSHORE.foredeck;
    const deck = (z0: number, z1: number, y: number, rows: number) => {
      const cols = 8;
      G.deck.grid(rows, cols, (i, j) => {
        const z = z0 + ((z1 - z0) * i) / rows;
        const half = Math.max(0.05, halfWidthAt(z, y + 0.02) - 0.06);
        const x = -half + (2 * half * j) / cols;
        const camber = 0.05 * (1 - (x / Math.max(half, 0.1)) ** 2);
        return [x, y + camber, z, z / PLANKING, x / PLANKING];
      });
    };
    deck(C.to, F.from, FARSHORE.deck, 36);
    deck(-FARSHORE.length / 2 + 0.35, C.to, C.deck, 10);
    deck(F.from, FARSHORE.length / 2 - 0.25, F.deck, 10);
    // The castle's front bulkhead and the foredeck's face (planked, with the door and windows added by the castle).
    const face = (z: number, y0: number, y1: number, toward: number) => {
      const half = halfWidthAt(z, y1) - 0.06;
      const o = G.deck.count;
      for (const [x, y] of [[-half, y0], [half, y0], [half, y1], [-half, y1]] as const)
        G.deck.setEdge(G.deck.vertex(x, y, z, x / PLANKING, y / PLANKING), x + half, y - y0, 2 * half, y1 - y0);
      if (toward > 0) G.deck.quad(o, o + 3, o + 2, o + 1);
      else G.deck.quad(o, o + 1, o + 2, o + 3);
    };
    // The castle's front looks forward along the main deck; the foredeck's face looks aft, back down it
    // (single-sided: facing the bow, it was culled from the deck and the sea showed through under the foredeck).
    face(C.to, FARSHORE.deck, C.deck + 0.06, 1);
    face(F.from, FARSHORE.deck, F.deck + 0.05, -1);
    // Two steps up to the foredeck.
    for (let k = 0; k < 2; k++) G.timber.box(0, FARSHORE.deck + (k + 0.5) * ((F.deck - FARSHORE.deck) / 3), F.from - 0.08 - (1 - k) * 0.15, 1.5, (F.deck - FARSHORE.deck) / 3, 0.16, 0, 1.2);
    // The stair to the castle (port side) on two stringers.
    const S = FARSHORE.stairs;
    const steps = 7;
    for (let k = 0; k < steps; k++) {
      const f = (k + 0.5) / steps;
      G.timber.box(S.x, FARSHORE.deck + f * (C.deck - FARSHORE.deck), S.bottom + f * (S.top - S.bottom), S.width, 0.06, 0.3, 0, 1.2);
    }
    for (const dx of [-S.width / 2, S.width / 2]) G.dark.tube([[S.x + dx, FARSHORE.deck, S.bottom + 0.1], [S.x + dx, C.deck, S.top]], 0.05, 4, 1);
    // The hatch aft of the mast and the benches the rowers sit on.
    G.timber.box(0, FARSHORE.deck + 0.13, -2.4, 1.3, 0.26, 1.5, 0, 1.2);
    G.dark.box(0, FARSHORE.deck + 0.265, -2.4, 1.1, 0.01, 1.3, 0, 1);
    for (const side of [-1, 1]) for (let k = 0; k < FARSHORE.oars.count; k++) {
      const seat = rowerSeat(k, side), z = seat[2];
      const inner = Math.abs(seat[0]) - 0.32, outer = halfWidthAt(z, FARSHORE.deck + 0.42) - 0.1;
      G.timber.box((side * (inner + outer)) / 2, FARSHORE.deck + 0.4, z, outer - inner, 0.07, 0.32, 0, 1.2);
      G.timber.box(side * (inner + 0.12), FARSHORE.deck + 0.18, z, 0.08, 0.36, 0.08, 0, 1);
      // A stretcher for his feet.
      G.timber.box((side * (inner + outer)) / 2, FARSHORE.deck + 0.06, z - 0.72, outer - inner, 0.1, 0.08, 0, 1);
    }
  }

  private buildCastle(G: Record<string, Geo>) {
    const C = FARSHORE.castle;
    // Rails round the castle deck: posts and a top rail, open at the stair.
    const railY = C.deck + 0.95;
    const front = C.to + 0.05;
    const half = halfWidthAt(front, C.deck) - 0.1;
    const posts: V3[] = [];
    for (let x = -half; x <= half + 1e-6; x += half / 3) if (Math.abs(x - FARSHORE.stairs.x) > 0.55) posts.push([x, C.deck, front]);
    for (const [x, , z] of posts) G.timber.box(x, (C.deck + railY) / 2, z, 0.1, railY - C.deck, 0.1, 0, 1);
    G.timber.tube([[-half, railY, front], [FARSHORE.stairs.x - 0.5, railY, front]], 0.05, 6, 1.4);
    G.timber.tube([[FARSHORE.stairs.x + 0.5, railY, front], [half, railY, front]], 0.05, 6, 1.4);
    // The door and two small windows under the castle (the cabin), lit from inside.
    G.dark.box(0.55, FARSHORE.deck + 0.85, C.to + 0.015, 0.8, 1.5, 0.04, 0, 1);
    G.iron.box(0.86, FARSHORE.deck + 0.85, C.to + 0.03, 0.05, 0.1, 0.03, 0, 1);
    // The stern windows: three small panes in frames on the transom.
    for (const x of [-0.55, 0, 0.55]) G.timber.box(x, C.deck - 0.35, -FARSHORE.length / 2 - 0.02, 0.42, 0.46, 0.06, 0, 1);
  }

  /** Frames against the bulwark between the oar ports, and the knees under the castle. */
  private buildPosts(G: Record<string, Geo>) {
    // Bronze studs along the top painted strake, where it is nailed to the frames.
    if (this.detail !== "low") for (const side of [-1, 1]) for (let z = -8.6; z <= 8.4; z += 0.59) {
      const u = hullU(z), p = hullPoint(u, 11.5 / 12, side);
      G.brass.box(p[0] + side * 0.03, p[1], p[2], 0.016, 0.034, 0.034, 0, 1);
    }
    for (const side of [-1, 1]) {
      for (let z = -8.8; z <= 8.6; z += 1.18) {
        if (z > FARSHORE.castle.to - 0.2 && z < FARSHORE.castle.to + 0.25) continue;
        const deck = deckHeightAt(side, z), sheer = sheerAt(hullU(z));
        const x = side * (halfWidthAt(z, (deck + sheer) / 2) - 0.12);
        G.timber.box(x, (deck + sheer) / 2, z + FARSHORE.oars.dz / 2, 0.1, sheer - deck, 0.11, 0, 1);
      }
    }
  }

  private buildMast(G: Record<string, Geo>) {
    const { z, radius, height } = FARSHORE.mast;
    G.timber.lathe([[radius * 1.1, 0], [radius, 0.4], [radius * 0.92, 4], [radius * 0.78, 8], [radius * 0.66, height - FARSHORE.deck - 0.3], [radius * 0.66, height - FARSHORE.deck]], 12, 0, FARSHORE.deck - 0.05, z, 1.6);
    // Iron bands, the partners at the deck, and the masthead's block.
    for (const y of [2.6, 4.4, 6.2, 8.0, 9.8]) G.brass.lathe([[radius * 1.01 - (y - 2) * 0.007, -0.05], [radius * 1.04 - (y - 2) * 0.007, 0], [radius * 1.04 - (y - 2) * 0.007, 0.08], [radius * 1.01 - (y - 2) * 0.007, 0.13]], 12, 0, y, z, 1);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      G.timber.box(Math.cos(a) * (radius + 0.06), FARSHORE.deck + 0.12, z + Math.sin(a) * (radius + 0.06), 0.1, 0.24, 0.12, -a, 1);
    }
    // Rope woolding, where the mast is wrapped against splitting.
    for (const [y0, turns] of [[FARSHORE.deck + 0.98, 9], [5.0, 7]] as const) {
      const wrap: V3[] = Array.from({ length: turns * 12 + 1 }, (_, k) => {
        const a = (k / 12) * Math.PI * 2, y = y0 + (k / 12) * 0.036;
        const r = radius * (y > 4 ? 0.9 : 0.96) + 0.018;
        return [Math.cos(a) * r, y, z + Math.sin(a) * r];
      });
      G.rope.tube(wrap, 0.019, 4, 0.3);
    }
    // The masthead: cheeks bolted either side for the halyard's sheave, a turned cap, and the staff the pennant flies from.
    for (const side of [-1, 1]) {
      G.timber.box(side * 0.135, height - 0.14, z, 0.055, 0.5, 0.2, 0, 1);
      for (const dy of [-0.32, 0.04]) G.brass.lathe([[0.001, -0.012], [0.03, -0.008], [0.03, 0.008], [0.001, 0.012]], 8, side * 0.17, height + dy, z, 1);
    }
    G.brass.lathe([[0.001, -0.02], [0.085, -0.016], [0.085, 0.016], [0.001, 0.02]], 10, 0, height - 0.02, z, 1);
    G.timber.lathe([[0.125, -0.02], [0.165, 0], [0.165, 0.05], [0.1, 0.085], [0.07, 0.15], [0.085, 0.2], [0.05, 0.25], [0.03, 0.3], [0.024, FARSHORE.staff]], 12, 0, height + 0.02, z, 1);
    G.brass.lathe([[0.168, 0.012], [0.176, 0.025], [0.168, 0.04]], 12, 0, height + 0.02, z, 1);
    G.brass.lathe([[0.001, -0.05], [0.036, -0.03], [0.046, 0.005], [0.03, 0.045], [0.008, 0.075], [0.001, 0.13]], 10, 0, height + 0.04 + FARSHORE.staff, z, 1);
  }

  /** Oar ports in riveted brass plates, chain plates, belaying pins, rope coils. */
  private buildFittings(G: Record<string, Geo>) {
    for (const side of [-1, 1]) for (let k = 0; k < FARSHORE.oars.count; k++) {
      const p = oarPort(k, side);
      G.brass.box(p[0] + side * 0.085, p[1], p[2], 0.028, 0.24, 0.25, 0, 1);
      G.dark.box(p[0] + side * 0.096, p[1], p[2], 0.012, 0.14, 0.15, 0, 1);
      for (const dy of [-0.092, 0.092]) for (const dz of [-0.096, 0.096]) G.iron.box(p[0] + side * 0.104, p[1] + dy, p[2] + dz, 0.012, 0.028, 0.028, 0, 1);
    }
    // Coils of rope: flat spirals on the deck.
    const coil = (x: number, y: number, z: number, r: number) => {
      const path: V3[] = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2 * 3.2;
        const rr = r * (1 - (i / 64) * 0.55);
        path.push([x + Math.cos(a) * rr, y + 0.025 + (i % 21) * 0.0015, z + Math.sin(a) * rr]);
      }
      G.rope.tube(path, 0.024, 5, 0.5);
    };
    coil(0.62, FARSHORE.deck, 1.3, 0.32);
    coil(-0.7, FARSHORE.deck, -3.9, 0.28);
    coil(0.9, FARSHORE.castle.deck, -8.4, 0.26);
    coil(-0.45, FARSHORE.foredeck.deck, 8.1, 0.22);
    // A pin rail round the mast's foot with belaying pins.
    G.timber.box(0, FARSHORE.deck + 0.75, FARSHORE.mast.z - 0.42, 1.2, 0.08, 0.1, 0, 1);
    for (let i = 0; i < 6; i++) G.dark.box(-0.5 + i * 0.2, FARSHORE.deck + 0.82, FARSHORE.mast.z - 0.42, 0.035, 0.24, 0.035, 0, 1);
    for (const x of [-0.55, 0.55]) G.timber.box(x, FARSHORE.deck + 0.37, FARSHORE.mast.z - 0.42, 0.08, 0.75, 0.08, 0, 1);
  }

  private buildRigging(G: Record<string, Geo>) {
    const mz = FARSHORE.mast.z, head: V3 = [0, FARSHORE.mast.height - 0.25, mz];
    const rail = FARSHORE.deck + FARSHORE.bulwark;
    for (const side of [-1, 1]) {
      const feet: V3[] = [-0.9, 0, 0.9].map(dz => [side * (halfWidthAt(mz + dz, rail - 0.1) + 0.06), rail - 0.25, mz + dz]);
      for (const f of feet) {
        G.rope.tube(ropePath(head, f, 0.02, 6), 0.026, 6, 1);
        // Deadeye and chain plate.
        G.dark.lathe([[0.001, -0.06], [0.09, -0.04], [0.09, 0.04], [0.001, 0.06]], 8, f[0], f[1] + 0.05, f[2], 1);
        G.iron.tube([[f[0], f[1] - 0.05, f[2]], [f[0] + side * 0.03, f[1] - 0.55, f[2]]], 0.025, 4, 1);
      }
      // Ratlines between the shrouds, a rung every 0.38 m.
      for (let y = rail + 0.55; y < FARSHORE.mast.height - 2.2; y += 0.38) {
        const pts = feet.map(f => {
          const t = (y - f[1]) / (head[1] - f[1]);
          return [f[0] + (head[0] - f[0]) * t, y, f[2] + (head[2] - f[2]) * t] as V3;
        });
        G.rope.tube(pts, 0.011, 4, 1);
      }
      // Backstays to the castle, lifts and braces to the yard's arms.
      G.rope.tube(ropePath(head, [side * 1.1, FARSHORE.castle.deck + FARSHORE.bulwark + 0.1, -9.2], 0.05, 8), 0.024, 5, 1);
      const arm = this.yardArm(side);
      G.rope.tube(ropePath([0, FARSHORE.mast.height - 0.05, mz], arm, 0.04, 6), 0.016, 4, 1);
      G.rope.tube(ropePath(arm, [side * 1.25, FARSHORE.castle.deck + FARSHORE.bulwark, -8.3], 0.35, 10), 0.016, 4, 1);
    }
    // The line along the bow and the halyard down the mast (the forestay is its own mesh).
    G.rope.tube([[-0.85, 2.81, 8.45], [-0.76, 3.02, 8.84], [-0.69, 3.26, 9.22], [-0.40, 3.43, 9.78]], 0.033, 6, 1);
    G.rope.tube([[0.12, FARSHORE.yard.height + 0.1, mz + 0.2], [0.14, FARSHORE.mast.height, mz + 0.05], [0.25, FARSHORE.deck + 0.82, mz - 0.38]], 0.018, 4, 1);
  }

  /** The rope lashings that hold the sail's head to the yard, and the halyard's strop at its middle. */
  private buildRobands(scene: Scene, M: ShipMaterials) {
    const Y = FARSHORE.yard, S = FARSHORE.sail;
    const geo = ropeGeo();
    const loop = (x: number, r: number, thick: number) => {
      const path: V3[] = Array.from({ length: 13 }, (_, k) => {
        const a = (k / 12) * Math.PI * 2;
        return [x + (k / 12 - 0.5) * 0.02, Math.sin(a) * r, Math.cos(a) * r];
      });
      geo.tube(path, thick, 4, 0.3);
    };
    const head = S.top - Y.height;
    for (let k = 0; k <= 16; k++) {
      const x = S.halfTop * (1 - 2 * (0.028 + (k / 16) * 0.944)), r = yardRadius(x) + 0.012;
      loop(x - 0.012, r, 0.01);
      loop(x + 0.012, r, 0.01);
      geo.tube([[x, -r * 0.7, r * 0.7], [x, (head - r * 0.7) / 2 - 0.01, 0.15], [x, head, 0.16]], 0.01, 4, 0.3);
    }
    for (let k = 0; k < 9; k++) loop(-0.2 + k * 0.05, Y.radius + 0.016, 0.022);
    this.meshes.push(toMesh(geo, "farshore-robands", scene, M.rope, this.yard));
  }

  /** A yard arm's end in the ship's frame (the yard is braced). */
  private yardArm(side: number): V3 {
    const c = Math.cos(this.brace ?? 0), s = Math.sin(this.brace ?? 0);
    const x = side * FARSHORE.yard.half;
    return [x * c, FARSHORE.yard.height, FARSHORE.mast.z + 0.3 - x * s];
  }

  /** The open rail above the bulwark amidships, brass knobs on its posts, and the blocks in the rigging. */
  private buildRails(G: Record<string, Geo>) {
    for (const side of [-1, 1]) {
      const top: V3[] = [];
      for (let i = 0, z = FARSHORE.castle.to + 0.35; z <= FARSHORE.foredeck.from - 0.3; i++, z += 0.59) {
        const y = sheerAt(hullU(z)) + 0.06, x = side * (halfWidthAt(z, y - 0.07) - 0.04);
        G.timber.box(x, y + 0.14, z, 0.06, 0.3, 0.06, 0, 1);
        top.push([x, y + 0.31, z]);
        if (i % 2 === 0) G.brass.lathe([[0.001, 0.02], [0.028, 0.035], [0.04, 0.065], [0.028, 0.095], [0.001, 0.108]], 8, x, y + 0.29, z, 1);
      }
      G.timber.tube(top, 0.038, 6, 1.4, true);
    }
    // Wooden blocks with brass straps: a pair under the masthead and one at each yard arm.
    const block = (x: number, y: number, z: number) => {
      G.dark.lathe([[0.001, -0.09], [0.05, -0.065], [0.062, 0], [0.05, 0.065], [0.001, 0.09]], 8, x, y, z, 1);
      G.brass.lathe([[0.064, -0.014], [0.066, 0], [0.064, 0.014]], 8, x, y, z, 1);
    };
    for (const side of [-1, 1]) {
      const arm = this.yardArm(side), head: V3 = [0, FARSHORE.mast.height - 0.2, FARSHORE.mast.z];
      const under: V3 = [side * 0.34, FARSHORE.yard.height - 0.5, FARSHORE.mast.z - 0.05];
      block(...under);
      block(arm[0], arm[1] - 0.3, arm[2]);
      G.rope.tube([head, under], 0.012, 4, 0.5);
      G.rope.tube([arm, [arm[0], arm[1] - 0.22, arm[2]]], 0.012, 4, 0.5);
    }
  }

  /** Lanterns on iron crooks along the rails, fore and aft of the rowers' benches. */
  private buildDeckLanterns(scene: Scene, M: ShipMaterials, glow: PBRMaterial) {
    const iron = new Geo(), brass = new Geo(), light = new Geo();
    for (const side of [-1, 1]) for (const z of [-5.95, 3.45]) {
      const y = sheerAt(hullU(z)), x = side * (halfWidthAt(z, y - 0.1) - 0.1), in_ = -side;
      const crook: V3[] = [[x, y - 0.35, z], [x, y + 0.9, z], [x + in_ * 0.05, y + 1.06, z], [x + in_ * 0.17, y + 1.1, z], [x + in_ * 0.27, y + 1.02, z], [x + in_ * 0.28, y + 0.94, z]];
      iron.tube(crook, 0.025, 6, 1, true);
      const cx = x + in_ * 0.28, top = y + 0.9;
      brass.lathe([[0.001, 0.07], [0.02, 0.055], [0.11, -0.01], [0.095, -0.025]], 6, cx, top - 0.04, z, 1);
      brass.lathe([[0.085, -0.27], [0.092, -0.29], [0.06, -0.32], [0.001, -0.33]], 6, cx, top - 0.02, z, 1);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        brass.box(cx + Math.cos(a) * 0.085, top - 0.18, z + Math.sin(a) * 0.085, 0.014, 0.24, 0.014, -a, 1);
      }
      light.lathe([[0.001, -0.28], [0.07, -0.27], [0.072, -0.08], [0.001, -0.07]], 6, cx, top, z, 1);
    }
    for (const [geo, material, name] of [[iron, M.iron, "crooks"], [brass, M.brass, "cages"], [light, glow, "flames"]] as const)
      this.meshes.push(toMesh(geo, `farshore-deck-lantern-${name}`, scene, material, this.root));
  }

  // ------------------------------------------------------------------ oars --

  private buildOars(scene: Scene, M: ShipMaterials) {
    const O = FARSHORE.oars;
    const geo = timberGeo();
    // In the oar's frame: x along the loom from the handle (-inboard) to the blade's tip, the blade square to the water.
    const tip = O.length - O.inboard;
    geo.tube([[-O.inboard, 0, 0], [-O.inboard + 0.32, 0, 0], [0, 0, 0], [tip - 1.2, 0, 0], [tip - 1.05, 0, 0]], [0.028, 0.036, 0.05, 0.042, 0.036], 6, 1.5, true);
    geo.box(tip - 0.55, 0, 0, 1.05, 0.2, 0.03, 0, 1);
    geo.box(-0.1, 0, 0, 0.36, 0.115, 0.115, 0, 1);
    geo.computeNormals();
    const template = new Mesh("farshore-oar", scene);
    const data = new VertexData();
    data.positions = geo.positions;
    data.normals = geo.normals;
    data.uvs = geo.uvs;
    data.indices = geo.indices;
    data.applyToMesh(template, false);
    template.material = M.timber;
    template.parent = this.root;
    template.rotationQuaternion = new Quaternion();
    template.isPickable = false;
    this.oars.push(template);
    this.meshes.push(template);
    for (let i = 1; i < O.count * 2; i++) {
      const inst = template.createInstance(`farshore-oar-${i}`);
      inst.parent = this.root;
      inst.rotationQuaternion = new Quaternion();
      inst.isPickable = false;
      this.oars.push(inst);
      this.meshes.push(inst);
    }
    // A bronze sleeve where each loom works in its port; posed with its oar.
    const sleeve = new Geo();
    sleeve.tube([[-0.02, 0, 0], [0.0, 0, 0], [0.2, 0, 0], [0.22, 0, 0]], [0.05, 0.064, 0.062, 0.048], 8, 0.3, true);
    const collar = toMesh(sleeve, "farshore-oar-collar", scene, M.brass, this.root);
    this.meshes.push(collar);
    for (let i = 0; i < O.count * 2; i++) {
      const piece = i === 0 ? collar : collar.createInstance(`farshore-oar-collar-${i}`);
      piece.parent = this.root;
      piece.rotationQuaternion = new Quaternion();
      piece.isPickable = false;
      this.collars.push(piece);
      if (i > 0) this.meshes.push(piece);
    }
  }

  private readonly _x = new Vector3();
  private readonly _y = new Vector3();
  private readonly _z = new Vector3();

  /** Pose oar k on a side (+1 starboard). */
  setOar(k: number, side: number, pose: OarPose) {
    const oar = this.oars[(side > 0 ? 0 : FARSHORE.oars.count) + k];
    if (!oar) return;
    const { pivot, dir } = oarFrame(k, side, pose);
    oar.position.set(pivot[0], pivot[1], pivot[2]);
    const x = this._x.set(dir[0], dir[1], dir[2]);
    // y: up, made square to the loom; z completes the frame; the feather turns y and z about the loom.
    const y = this._y.set(0, 1, 0);
    y.subtractInPlace(x.scale(Vector3.Dot(x, y))).normalize();
    const z = Vector3.CrossToRef(x, y, this._z);
    const c = Math.cos(pose.feather), s = Math.sin(pose.feather);
    const yx = y.x * c + z.x * s, yy = y.y * c + z.y * s, yz = y.z * c + z.z * s;
    const zx = z.x * c - y.x * s, zy = z.y * c - y.y * s, zz = z.z * c - y.z * s;
    y.set(yx, yy, yz);
    z.set(zx, zy, zz);
    Quaternion.RotationQuaternionFromAxisToRef(x, y, z, oar.rotationQuaternion!);
    const collar = this.collars[(side > 0 ? 0 : FARSHORE.oars.count) + k];
    collar?.position.copyFrom(oar.position);
    collar?.rotationQuaternion!.copyFrom(oar.rotationQuaternion!);
  }

  // -------------------------------------------------------------- lanterns --

  /** Socket `k` in the ring's own frame (the ring unturned). */
  private socketLocal(k: number): V3 {
    const s = stoneSocket(k), L = FARSHORE.lantern, R = FARSHORE.stoneRing;
    return [s[0] - L.x, s[1] - (L.y - R.drop), s[2] - L.z];
  }

  /** Turn the stone ring so socket `k` comes to the near side, by Kael's right hand. */
  turnRing(k: number) {
    this.ring.rotation.y = ringTurn(k);
  }

  /** Socket `k` in the world, wherever the ring has turned and the lantern has swung. */
  socketWorld(k: number, out: Vector3) {
    const s = this.socketLocal(k);
    return Vector3.TransformCoordinatesFromFloatsToRef(s[0], s[1], s[2], this.ring.computeWorldMatrix(true), out);
  }

  private buildLantern(scene: Scene, M: ShipMaterials, marks: ShipMarks) {
    const L = FARSHORE.lantern;
    // The chain from the stem's curl; the lantern node swings at its top.
    const node = new TransformNode("farshore-prow-lantern", scene);
    node.parent = this.root;
    node.position.set(L.x, L.y + 0.42, L.z);
    const chain = new Geo();
    for (let i = 0; i < 5; i++) {
      const y = 0.08 + i * 0.09;
      const ring: V3[] = [];
      for (let k = 0; k <= 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        ring.push(i % 2 ? [Math.cos(a) * 0.025, y + Math.sin(a) * 0.045, 0] : [0, y + Math.sin(a) * 0.045, Math.cos(a) * 0.025]);
      }
      chain.tube(ring, 0.007, 4, 1);
    }
    const brass = new Geo();
    // The cage: a hexagonal lantern (base, six bars, a cone roof, a ring on top).
    const top = -0.06, bottom = -0.42;
    brass.lathe([[0.001, top + 0.12], [0.03, top + 0.1], [0.17, top - 0.03], [0.15, top - 0.05]], 6, 0, 0, 0, 1);
    brass.lathe([[0.15, bottom + 0.02], [0.16, bottom], [0.12, bottom - 0.05], [0.04, bottom - 0.09], [0.001, bottom - 0.1]], 6, 0, 0, 0, 1);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      brass.box(Math.cos(a) * 0.145, (top + bottom) / 2 - 0.02, Math.sin(a) * 0.145, 0.02, top - bottom - 0.04, 0.02, -a, 1);
    }
    const loop: V3[] = [];
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      loop.push([0, top + 0.16 + Math.sin(a) * 0.05, Math.cos(a) * 0.05]);
    }
    brass.tube(loop, 0.012, 5, 1);
    for (const [geo, mat, name] of [[chain, M.iron, "chain"], [brass, M.brass, "cage"]] as const) this.meshes.push(toMesh(geo, `farshore-lantern-${name}`, scene, mat, node));
    // The stone ring slung under the lantern's foot on four rods from a pivot: a brass hoop with eight cups
    // (stoneSocket() with no turn, ring-local). It turns as a whole (turnRing), so it is its own node.
    const R = FARSHORE.stoneRing;
    const ring = new TransformNode("farshore-stone-ring", scene);
    ring.parent = node;
    ring.position.set(0, -0.42 - R.drop, 0);
    const ringGeo = new Geo();
    const hoop: V3[] = [];
    for (let k = 0; k <= 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      hoop.push([Math.sin(a) * R.radius, 0, -Math.cos(a) * R.radius]);
    }
    ringGeo.tube(hoop, 0.012, 5, 1);
    const pivot = R.drop - 0.11;
    ringGeo.lathe([[0.001, pivot - 0.025], [0.022, pivot], [0.001, pivot + 0.03]], 8, 0, 0, 0, 1);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      ringGeo.tube([[0, pivot, 0], [Math.sin(a) * R.radius, 0.01, -Math.cos(a) * R.radius]], 0.006, 4, 1);
    }
    for (let k = 0; k < 8; k++) {
      const s = this.socketLocal(k);
      ringGeo.lathe([[0.001, -0.03], [0.032, -0.02], [0.036, 0.02]], 8, s[0], s[1], s[2], 1);
    }
    this.meshes.push(toMesh(ringGeo, "farshore-lantern-ring", scene, M.brass, ring));
    this.ring = ring;
    // The flame behind the glass: amber, brighter when the stones burn.
    const glassGeo = new Geo();
    glassGeo.lathe([[0.001, bottom + 0.02], [0.13, bottom + 0.03], [0.13, top - 0.06], [0.001, top - 0.05]], 6, 0, 0, 0, 1);
    const flame = new PBRMaterial("farshore-lantern-flame", scene);
    flame.albedoColor = lin("#3a2a18");
    flame.emissiveColor = lin("#ffb766");
    flame.emissiveIntensity = 1.6;
    flame.roughness = 0.15;
    flame.metallic = 0;
    flame.alpha = 0.92;
    this.owned.push(flame);
    this.meshes.push(toMesh(glassGeo, "farshore-lantern-glass", scene, flame, node));
    // The stones: every island's, dark until won; the won ones glow their island's colour.
    for (let k = 0; k < 8; k++) {
      const id = STORY_ORDER[k];
      const won = marks.stones.includes(id);
      const s = this.socketLocal(k);
      const geo = new Geo();
      // A cabochon seated in its cup: domed, not faceted to a point.
      geo.lathe([[0.001, -0.012], [0.02, -0.009], [0.026, 0.004], [0.022, 0.017], [0.012, 0.025], [0.001, 0.028]], 9, s[0], s[1] + 0.012, s[2], 1);
      const mat = new PBRMaterial(`farshore-stone-${id}`, scene);
      const colour = lin(STONE_COLOURS[id]);
      mat.albedoColor = won ? colour.scale(0.6) : new Color3(0.05, 0.05, 0.06);
      // The glow is carried by the colour, at intensity 1, so setStoneLight can change it in place.
      mat.emissiveColor = colour.scale(won ? 1.4 : 0);
      mat.emissiveIntensity = 1;
      mat.roughness = 0.12;
      mat.metallic = 0;
      this.stoneMaterials.set(id, mat);
      this.owned.push(mat);
      this.meshes.push(toMesh(geo, `farshore-stone-${id}`, scene, mat, ring));
    }
    return { node, flame };
  }

  private buildSternLanterns(scene: Scene, M: ShipMaterials) {
    const glow = new PBRMaterial("farshore-stern-glow", scene);
    glow.albedoColor = lin("#2a1c10");
    glow.emissiveColor = lin("#ffaa55");
    glow.emissiveIntensity = 2.2;
    glow.roughness = 0.3;
    this.owned.push(glow);
    const brass = new Geo(), light = new Geo();
    const y = FARSHORE.castle.deck + FARSHORE.bulwark;
    for (const side of [-1, 1]) {
      const x = side * (halfWidthAt(-9.2, y - 0.2) - 0.2), z = -9.25;
      brass.tube([[x, y - 0.6, z], [x, y + 0.55, z]], 0.035, 6, 1);
      brass.lathe([[0.001, 0.98], [0.12, 0.86], [0.1, 0.84], [0.1, 0.58], [0.12, 0.56], [0.001, 0.52]], 6, x, y, z, 1);
      light.lathe([[0.001, 0.6], [0.085, 0.61], [0.085, 0.83], [0.001, 0.84]], 6, x, y, z, 1);
    }
    // The stern windows' glow and the cabin windows.
    for (const x of [-0.55, 0, 0.55]) light.box(x, FARSHORE.castle.deck - 0.35, -FARSHORE.length / 2 - 0.06, 0.32, 0.36, 0.02, 0, 1);
    for (const x of [-0.75, -0.25]) light.box(x, FARSHORE.deck + 1.2, FARSHORE.castle.to + 0.01, 0.22, 0.22, 0.02, 0, 1);
    this.meshes.push(toMesh(brass, "farshore-stern-lantern-brass", scene, M.brass, this.root));
    this.meshes.push(toMesh(light, "farshore-stern-lights", scene, glow, this.root));
    return glow;
  }

  /** Light the stone won on `id` (0 dark - 1 burning; more flares as it catches). */
  setStoneLight(id: TrialId, k: number) {
    const m = this.stoneMaterials.get(id);
    if (!m) return;
    // In place: assigning emissiveIntensity or albedoColor goes through setters that mark the material
    // dirty, so its shader defines were rebuilt on every frame from the ignite on.
    const colour = lin(STONE_COLOURS[id]);
    colour.scaleToRef(0.2 + 3.2 * k, m.emissiveColor);
    colour.scaleToRef(0.15 + 0.5 * Math.min(1, k), m.albedoColor);
  }

  // ----------------------------------------------------------------- cargo --

  private placeCargo(props: PropKit, G: Record<string, Geo>) {
    const put = (kind: string, x: number, z: number, yaw: number, scale = 1, y = deckHeightAt(x, z), tilt = 0) => {
      for (const m of props.place(kind, this.root, x, y, z, yaw, scale, tilt)) this.meshes.push(m);
    };
    const [aft, starboard, port] = FARSHORE.cargo;
    // Aft of the hatch: a stack of crates and barrels under a lashed tarp.
    put("crate", aft.x - 0.38, aft.z, 0.1, 0.95);
    put("crate", aft.x + 0.4, aft.z + 0.05, -0.06, 0.9);
    put("crate", aft.x, aft.z - 0.02, 0.3, 0.8, FARSHORE.deck + 0.62);
    put("barrel", aft.x - 0.95, aft.z + 0.55, 0.4, 0.85);
    // Forward: barrels against the bulwark, a crate, buckets.
    put("barrel", starboard.x - 0.15, starboard.z - 0.35, 0.2, 0.85);
    put("barrel", starboard.x + 0.05, starboard.z + 0.35, 1.3, 0.85);
    put("crate", port.x + 0.05, port.z, -0.25, 0.9);
    put("bucket", port.x + 0.45, port.z - 0.6, 0.4, 0.9);
    put("bucket", 1.05, -4.5, 1.1, 0.9);
    put("barrel", -1.2, FARSHORE.castle.to - 2.65, 0.1, 0.78, FARSHORE.castle.deck);
    // The tarp over the aft stack: oiled canvas draped to the deck in folds, netted and lashed down.
    const w = aft.w + 0.3, d = aft.d + 0.25;
    const tarp = (u: number, v: number, lift = 0): V3 => {
      const su = u * 2 - 1, sv = v * 2 - 1;
      // How far out toward the edge (a rounded rectangle): flat on top, falling to the deck outside it.
      const out = Math.min(1, (su ** 8 + sv ** 8) ** (1 / 8));
      const fall = out < 0.72 ? 0 : (out - 0.72) / 0.28;
      const drop = fall * fall * (3 - 2 * fall);
      const around = Math.atan2(sv * d, su * w);
      const pleat = drop * (0.045 * Math.sin(around * 19) + 0.02 * Math.sin(around * 31 + 1.3));
      const wrinkle = (1 - drop) * (0.018 * Math.sin(u * 17 + v * 5) * Math.sin(v * 13 - u * 3) - 0.07 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v));
      const r = Math.hypot(su * w, sv * d) || 1, nx = (su * w) / r, nz = (sv * d) / r;
      return [
        aft.x + (su * w) / 2 + nx * (pleat + lift * drop),
        FARSHORE.deck + FARSHORE.tarp * (1 - drop * 0.9) + wrinkle + lift * (1 - drop * 0.5),
        aft.z + (sv * d) / 2 + nz * (pleat + lift * drop),
      ];
    };
    G.tarp.grid(28, 28, (i, j) => [...tarp(j / 28, i / 28), (j / 28) * 1.5, (i / 28) * 1.5] as const);
    for (const at of [0.2, 0.36, 0.5, 0.64, 0.8]) for (const along of [true, false]) {
      const path = Array.from({ length: 25 }, (_, k) => (along ? tarp(at, 0.04 + (k / 24) * 0.92, 0.014) : tarp(0.04 + (k / 24) * 0.92, at, 0.014)));
      G.rope.tube(path, 0.008, 4, 0.3);
    }
    // Two heavier lashings over it, hauled down to eyebolts in the deck.
    for (const u of [0.27, 0.73]) {
      const eye = (z: number): V3 => [aft.x - w / 2 + u * w, FARSHORE.deck + 0.02, z];
      const fore = aft.z + d / 2 + 0.14, rear = aft.z - d / 2 - 0.14;
      const path: V3[] = [eye(rear), ...Array.from({ length: 17 }, (_, k) => tarp(u, k / 16, 0.026)), eye(fore)];
      G.rope.tube(path, 0.018, 5, 0.5);
      for (const z of [rear, fore]) G.iron.lathe([[0.001, 0], [0.04, 0.005], [0.035, 0.035], [0.001, 0.045]], 8, ...eye(z), 1);
    }
  }

  // ----------------------------------------------------------------- marks --

  private buildScars(G: Record<string, Geo>) {
    for (const side of [-1, 1]) for (const [z, y, len, ang] of [[3.6, 1.1, 1.6, 0.25], [4.4, 0.8, 1.1, -0.15], [-2.5, 1.4, 1.3, 0.35]] as const) {
      const u = hullU(z), v = (y - keelAt(u)) / (sheerAt(u) - keelAt(u));
      const x = side * (halfBeamAt(u) * sectionAt(v) + 0.025);
      G.dark.box(x, y, z, 0.02, 0.07, len, side * ang, 1);
    }
  }

  private buildDriftwood(G: Record<string, Geo>) {
    for (const side of [-1, 1]) for (const [z, y, len, ang] of [[-4.8, 1.35, 1.9, 0.08], [-4.6, 0.95, 1.6, -0.05]] as const) {
      const u = hullU(z), v = (y - keelAt(u)) / (sheerAt(u) - keelAt(u));
      const x = side * (halfBeamAt(u) * sectionAt(v) + 0.05);
      G.timber.box(x, y, z, 0.05, 0.26, len, 0, 1);
      for (const dz of [-len / 2 + 0.1, len / 2 - 0.1]) G.iron.box(x + side * 0.03, y + ang, z + dz, 0.02, 0.04, 0.04, 0, 1);
    }
  }

  private buildCrackedRail(G: Record<string, Geo>) {
    const z = 2.2, side = 1, y = sheerAt(hullU(z)) + 0.12;
    const x = side * (halfWidthAt(z, y - 0.1) - 0.03);
    const wrap: V3[] = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2 * 6;
      wrap.push([x + Math.cos(a) * 0.1, y + Math.sin(a) * 0.1, z - 0.2 + (i / 40) * 0.4]);
    }
    G.rope.tube(wrap, 0.014, 4, 0.5);
    G.dark.box(x, y + 0.02, z, 0.03, 0.03, 0.5, 0.3, 1);
  }

  /** The Hushbloom's petals, blown into drifts along the bulwarks and against the foredeck's step. */
  private buildPetals(scene: Scene) {
    const geo = new Geo();
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // Drifts: (z, side or 0 for the step) and how many petals each holds.
    const drifts: [number, number, number][] = [[-4.6, -1, 14], [-1.2, 1, 10], [2.4, -1, 12], [5.6, 1, 16], [FARSHORE.foredeck.from - 0.15, 0, 18], [8.4, -1, 8]];
    for (const [cz, side, n] of drifts) {
      for (let i = 0; i < n; i++) {
        const z = cz + (rnd() - 0.5) * (side ? 1.4 : 0.35);
        const edge = halfWidthAt(z, FARSHORE.deck) - 0.18;
        // Against a bulwark they pile in its lee; at the step they lie across the gangway.
        const x = side ? side * (edge - Math.pow(rnd(), 2) * 0.55) : (rnd() - 0.5) * 1.4;
        const y = deckHeightAt(x, z) + 0.056 + (i % 7) * 0.0015;
        const a = rnd() * Math.PI * 2, s = 0.028 + rnd() * 0.02, curl = 0.006 + rnd() * 0.008;
        const ca = Math.cos(a), sa = Math.sin(a);
        const o = geo.count;
        // A teardrop: the base, two shoulders, the tip curled up off the planks.
        for (const [px, pz, py] of [[0, -0.6, 0], [-0.45, 0.05, 0.002], [0, 0.7, curl], [0.45, 0.05, 0.002]] as const)
          geo.vertex(x + (px * ca - pz * sa) * s, y + py, z + (px * sa + pz * ca) * s, px + 0.5, (pz + 0.6) / 1.3);
        geo.quad(o, o + 1, o + 2, o + 3);
      }
    }
    const tex = new DynamicTexture("farshore-petal", { width: 64, height: 64 }, scene, true);
    ((ctx: CanvasRenderingContext2D, w: number, h: number) => {
      const g = ctx.createLinearGradient(0, h, 0, 0);
      g.addColorStop(0, "#7a3f86");
      g.addColorStop(0.35, "#c98ad6");
      g.addColorStop(1, "#f2d6f0");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Veins from the base.
      ctx.strokeStyle = "rgba(110,50,120,0.35)";
      ctx.lineWidth = 1.2;
      for (const dx of [-0.18, 0, 0.18]) {
        ctx.beginPath();
        ctx.moveTo(w / 2, h);
        ctx.quadraticCurveTo(w / 2 + dx * w * 0.4, h * 0.5, w / 2 + dx * w, h * 0.12);
        ctx.stroke();
      }
    })(tex.getContext() as unknown as CanvasRenderingContext2D, 64, 64);
    tex.update(false);
    this.owned.push(tex);
    const mat = new PBRMaterial("farshore-petals", scene);
    mat.albedoTexture = tex;
    mat.albedoColor = new Color3(1, 1, 1);
    mat.roughness = 0.62;
    mat.metallic = 0;
    // Thin: the sky shows through them a little.
    mat.subSurface.isTranslucencyEnabled = true;
    mat.subSurface.translucencyIntensity = 0.4;
    mat.backFaceCulling = false;
    this.owned.push(mat);
    this.meshes.push(toMesh(geo, "farshore-petals", scene, mat, this.root));
  }

  private buildGlass(scene: Scene) {
    const geo = new Geo();
    let seed = 9;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const side of [-1, 1]) for (let i = 0; i < 9; i++) {
      const u = 0.86 + rnd() * 0.12, v = 0.45 + rnd() * 0.5;
      const p = hullPoint(u, v, side);
      const h = 0.085 + rnd() * 0.16, r = 0.025 + rnd() * 0.035;
      const [x, y, z] = p;
      geo.tube([[x - side * 0.025, y, z], [x + side * 0.022, y + h * 0.25, z + h * 0.12],
        [x + side * 0.047, y + h * 0.78, z + h * 0.38], [x + side * 0.059, y + h, z + h * 0.51]],
      [r * 0.71, r, r * 0.72, 0.002], 5, 1, true);
    }
    const mat = new PBRMaterial("farshore-glass-growth", scene);
    mat.albedoColor = lin("#b9a6f0");
    mat.alpha = 0.6;
    mat.roughness = 0.19;
    mat.metallic = 0;
    mat.emissiveColor = lin("#5a3a9a");
    mat.emissiveIntensity = 0.12;
    this.owned.push(mat);
    this.meshes.push(toMesh(geo, "farshore-glass", scene, mat, this.root));
  }

  private buildCoral(scene: Scene) {
    const geo = new Geo();
    let seed = 5;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const side of [-1, 1]) for (let i = 0; i < 26; i++) {
      const z = -7 + rnd() * 15;
      const u = hullU(z), y = 0.05 + rnd() * 0.35, v = (y - keelAt(u)) / (sheerAt(u) - keelAt(u));
      const x = side * (halfBeamAt(u) * sectionAt(v));
      const r = 0.05 + rnd() * 0.07;
      geo.lathe([[0.001, -r], [r, -r * 0.3], [r * 0.8, r * 0.5], [0.001, r]], 6, x + side * r * 0.5, y, z, 1);
    }
    const mat = new PBRMaterial("farshore-coral", scene);
    mat.albedoColor = lin("#d98a72");
    mat.roughness = 0.85;
    mat.metallic = 0;
    this.owned.push(mat);
    this.meshes.push(toMesh(geo, "farshore-coral", scene, mat, this.root));
  }

  // ------------------------------------------------------------- per frame --

  private readonly _clew: [number, number, number] = [0, 0, 0];
  private readonly _m = new Matrix();
  private readonly _ym = new Matrix();
  private readonly _v = new Vector3();

  /** The cloth, the sheets that hold it, and the lantern's swing on its chain. */
  update(t: number, wind: SailWind, pitch: number, roll: number) {
    this.sail.update(t, wind);
    this.pennant?.update(t, wind);
    this.steering.rotation.set(-pitch * 0.6, 0.16 * Math.sin(t * 0.72) + roll * 0.65, 0.05 * Math.sin(t * 1.1));
    // Sheets: from each clew (yard frame, through the yard's pose) to the rail.
    this.yard.computeWorldMatrix(true);
    this.root.computeWorldMatrix(true);
    const toShip = this._m;
    this.root.getWorldMatrix().invertToRef(toShip);
    const yardToShip = this._ym;
    this.yard.getWorldMatrix().multiplyToRef(toShip, yardToShip);
    const pos = this.sheetPos;
    const ring = 6;
    const per = 7 * ring;
    // A loaded sheet hangs straighter and hums.
    const load = Math.min(1.3, wind.strength + 0.5 * (wind.gust ?? 0)), sag = 0.4 * (1 - 0.62 * Math.min(1, load));
    for (let s = 0; s < 2; s++) {
      this.sail.clew(s === 0 ? 0 : 1, this._clew);
      Vector3.TransformCoordinatesFromFloatsToRef(this._clew[0], this._clew[1] + this.sail.mesh.position.y, this._clew[2] + this.sail.mesh.position.z, yardToShip, this._v);
      const a: V3 = [this._v.x, this._v.y, this._v.z];
      const b = this.sheetFrom[s === 0 ? 1 : 0];
      for (let i = 0; i <= 6; i++) {
        const f = i / 6;
        const hum = load * 0.02 * (Math.sin(Math.PI * f) * Math.sin(t * 27 + s * 2) + 0.6 * Math.sin(2 * Math.PI * f) * Math.sin(t * 41 + s));
        const cx = a[0] + (b[0] - a[0]) * f + hum, cy = a[1] + (b[1] - a[1]) * f - sag * 4 * f * (1 - f), cz = a[2] + (b[2] - a[2]) * f + hum * 0.6;
        for (let k = 0; k < ring; k++) {
          const ang = (k / (ring - 1)) * Math.PI * 2;
          const o = (s * per + i * ring + k) * 3;
          pos[o] = cx + Math.cos(ang) * 0.02;
          pos[o + 1] = cy + Math.sin(ang) * 0.02;
          pos[o + 2] = cz;
        }
      }
    }
    writeVertices(this.sheets, VertexBuffer.PositionKind, pos);
    // The prow lantern hangs plumb as she pitches and rolls, swinging a little behind; a gust carries it downwind.
    const swing = 0.03 + 0.05 * wind.strength, carried = 0.05 * wind.strength + 0.13 * (wind.gust ?? 0);
    this.lantern.rotation.set(-pitch * 0.85 + Math.sin(t * 2.3) * swing - carried * 0.8, 0, -roll * 0.85 + Math.sin(t * 1.9 + 1) * swing - carried * 0.6 * wind.side);
  }

  /** A ship-local point in the world. */
  world(x: number, y: number, z: number, out = new Vector3()) {
    this.root.computeWorldMatrix(true);
    return Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, this.root.getWorldMatrix(), out);
  }

  steeringGrip(out: Vector3) {
    return Vector3.TransformCoordinatesFromFloatsToRef(-0.44, 0.16, 0.43, this.steering.computeWorldMatrix(true), out);
  }

  halyardGrip(y: number, out: Vector3) {
    const f = (y - FARSHORE.deck - 0.82) / (FARSHORE.mast.height - FARSHORE.deck - 0.82);
    return this.world(0.25 - 0.11 * f, y, FARSHORE.mast.z - 0.38 + 0.43 * f, out);
  }

  bowGrip(out: Vector3) {
    return this.world(-0.70, 3.23, 9.18, out);
  }

  /** Every mesh (for the shadow map's casters). */
  allMeshes(): AbstractMesh[] {
    const meshes = [...this.meshes, this.sail.mesh];
    if (this.sail.lines) meshes.push(this.sail.lines);
    if (this.pennant) meshes.push(this.pennant.mesh);
    return meshes;
  }

  get triangles() {
    return this.allMeshes().reduce((n, m) => n + (m.getTotalIndices?.() ?? 0) / 3, 0);
  }

  dispose() {
    for (const m of this.meshes) m.dispose(false, false);
    for (const o of this.owned) o.dispose();
    this.root.dispose();
  }
}
