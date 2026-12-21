// Kael and the Farshore's crew on deck during the voyage (M4.5).
//
// Kael is the rigged character from the character overhaul (odysseus.glb:
// indigo sea-coat with animated tails, tied-back hair with its white streak,
// harness, brass Wayglass, buckler, curved sword, sea boots), posed every frame
// from the deck script (lib/story/voyage-deck.ts): the motion library's walk
// and idle, his head turning to the island astern and the stones, his balance
// against the roll, his right hand at the lantern's stone ring and his left
// holding the Wayglass (two-bone IK), his coat tails on the springs of
// coat-dynamics.ts in the wind across the deck. His feet are timed by the
// distance he walks, so they never slide.
//
// The crew are the sailor model: sixteen rowers sit facing aft on the benches,
// one pose per side shared by eight instanced bodies (their hands on the oar
// handles, leaning with the stroke), a helmsman on the castle and a hand at
// the mast hauling on the halyard.
//
// Everything is parented to the ship's root, so they ride her pitch and roll.

import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { MorphTarget } from "@babylonjs/core/Morph/morphTarget";
import { PoseSampler, qmul, qrot, type BoneSkeleton, type ClipData, type Layer, type Track } from "../world/character/pose-sampler.ts";
import { glbJson } from "../world/assets/asset-manager.ts";
import { COAT_BONES, COAT_CHAINS, CoatDynamics, SCABBARD_BONE, coatTurn, createCoatSample } from "../animation/coat-dynamics.ts";
import { FARSHORE } from "../../systems/ship/farshore-layout.ts";
import { STORY_ORDER } from "../../systems/ship/voyage-marks.ts";
import { benchGroup, handleAt, oarAt, oarFrame, rowerLean, rowerSeat, seatStroke, type KaelOnDeck, type OarPose } from "../../lib/story/voyage-deck.ts";
import { smooth, span } from "../../lib/story/cinema.ts";
import type { TrialId } from "../../lib/arcade/arcade.ts";
import { Geo } from "../ships/geo.ts";
import type { FarshoreShip } from "../ships/farshore-ship.ts";

type Clip = ClipData;

/** A posable character: its bone nodes in hierarchy order and a sampler over them. */
class Rig {
  readonly nodes: TransformNode[];
  readonly sampler: PoseSampler;
  readonly armature: TransformNode;
  readonly clips = new Map<string, Clip>();
  readonly meshes: AbstractMesh[];

  constructor(armature: TransformNode, meshes: AbstractMesh[]) {
    this.armature = armature;
    this.meshes = meshes;
    const nodes: TransformNode[] = [], parent: number[] = [];
    const bones = (n: TransformNode) => n.getChildren(c => c instanceof TransformNode && !(c as AbstractMesh).getTotalVertices, true) as TransformNode[];
    const visit = (node: TransformNode, p: number) => {
      const i = nodes.length;
      nodes.push(node);
      parent.push(p);
      for (const child of bones(node)) visit(child, i);
    };
    for (const child of bones(armature)) visit(child, -1);
    this.nodes = nodes;
    const n = nodes.length;
    const skeleton: BoneSkeleton = { names: nodes.map(b => b.name), parent: Int16Array.from(parent), restPos: new Float32Array(n * 3), restRot: new Float32Array(n * 4) };
    nodes.forEach((b, i) => {
      const q = b.rotationQuaternion ?? Quaternion.FromEulerVector(b.rotation);
      b.rotationQuaternion = q;
      skeleton.restRot.set([q.x, q.y, q.z, q.w], i * 4);
      skeleton.restPos.set([b.position.x, b.position.y, b.position.z], i * 3);
    });
    this.sampler = new PoseSampler(skeleton);
  }

  bone(name: string) {
    return this.sampler.index.get(name) ?? -1;
  }

  readonly fingerChains = new Map<string, [number, number, number][]>();

  fingers(side: string) {
    let chain = this.fingerChains.get(side);
    if (!chain) {
      chain = ["index", "middle", "ring", "pinky"].flatMap(finger => [1, 2, 3].map((n): [number, number, number] => [
        this.bone(`${finger}_0${n}_${side}`),
        this.bone(n === 3 ? `${finger}_04_leaf_${side}` : `${finger}_0${n + 1}_${side}`), n,
      ]));
      this.fingerChains.set(side, chain);
    }
    return chain;
  }

  /** The motion library's clips, re-pointed at this rig's bones by name. */
  readClips(motion: AssetContainer, motionBytes: Uint8Array) {
    const extras = new Map((glbJson(motionBytes).animations ?? []).map(a => [a.name ?? "", a.extras ?? {}]));
    for (const group of motion.animationGroups) {
      const tracks: Track[] = [];
      let duration = 0;
      for (const ta of group.targetedAnimations) {
        const bone = this.sampler.index.get((ta.target as { name?: string }).name ?? "");
        const property = ta.animation.targetProperty;
        if (bone === undefined || (property !== "rotationQuaternion" && property !== "position")) continue;
        const keys = ta.animation.getKeys();
        const fps = ta.animation.framePerSecond || 60;
        const rotation = property === "rotationQuaternion";
        const times = new Float32Array(keys.length);
        const values = new Float32Array(keys.length * (rotation ? 4 : 3));
        keys.forEach((k, i) => {
          times[i] = k.frame / fps;
          const v = k.value as Quaternion & Vector3;
          if (rotation) values.set([v.x, v.y, v.z, v.w], i * 4);
          else values.set([v.x, v.y, v.z], i * 3);
        });
        const start = times[0];
        for (let i = 0; i < times.length; i++) times[i] -= start;
        duration = Math.max(duration, times[times.length - 1]);
        tracks.push({ bone, rotation, times, values });
      }
      const x = extras.get(group.name) ?? {};
      this.clips.set(group.name, { name: group.name, duration, tracks, loop: !!x.loop, metresPerCycle: (x.metresPerCycle as number) ?? 0 });
    }
  }

  clip(name: string) {
    const c = this.clips.get(name);
    if (!c) throw new Error(`The motion library has no ${name} clip`);
    return c;
  }

  write() {
    const { rot, pos } = this.sampler.local;
    for (let i = 0; i < this.nodes.length; i++) {
      this.nodes[i].rotationQuaternion!.set(rot[i * 4], rot[i * 4 + 1], rot[i * 4 + 2], rot[i * 4 + 3]);
      this.nodes[i].position.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    }
  }

  private readonly _inv = new Matrix();
  private readonly _v = new Vector3();

  /** A world point in this rig's model space (the armature's frame), into out[o..o+2]. */
  toModel(world: Vector3, out: Float32Array, o = 0) {
    this.armature.computeWorldMatrix(true).invertToRef(this._inv);
    Vector3.TransformCoordinatesToRef(world, this._inv, this._v);
    out[o] = this._v.x;
    out[o + 1] = this._v.y;
    out[o + 2] = this._v.z;
  }

  /** A model-space direction from world (unit). */
  dirToModel(world: Vector3, out: Float32Array, o = 0) {
    this.armature.computeWorldMatrix(true).invertToRef(this._inv);
    Vector3.TransformNormalToRef(world, this._inv, this._v);
    this._v.normalize();
    out[o] = this._v.x;
    out[o + 1] = this._v.y;
    out[o + 2] = this._v.z;
  }
}

const _a = new Float32Array(3), _b = new Float32Array(3), _c = new Float32Array(3), _n = new Float32Array(3);
const sub3 = (out: Float32Array, p: Float32Array, i: number, q: ArrayLike<number>, j: number) => {
  out[0] = p[i * 3] - q[j];
  out[1] = p[i * 3 + 1] - q[j + 1];
  out[2] = p[i * 3 + 2] - q[j + 2];
};
const len3 = (v: Float32Array) => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
const cross3 = (out: Float32Array, a: Float32Array, b: Float32Array) => {
  const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
  out[0] = x; out[1] = y; out[2] = z;
};
const angle3 = (a: Float32Array, b: Float32Array) => Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / ((len3(a) * len3(b)) || 1))));

/**
 * Two-bone IK in model space: bend the elbow so the wrist can reach `target`,
 * swing the upper arm to it, then roll the chain about the shoulder-target line
 * so the elbow points toward `pole`. `weight` blends from the animated pose.
 */
export function twoBoneIK(S: PoseSampler, upper: number, lower: number, hand: number, target: ArrayLike<number>, pole: ArrayLike<number>, weight: number) {
  if (weight <= 1e-3 || upper < 0 || lower < 0 || hand < 0) return;
  const P = S.model.pos;
  const T = [target[0], target[1], target[2]];
  // Blend the target from the hand's animated position.
  for (let k = 0; k < 3; k++) T[k] = P[hand * 3 + k] + (T[k] - P[hand * 3 + k]) * weight;
  // Lengths.
  sub3(_a, P, lower, P, upper * 3);
  const la = len3(_a);
  sub3(_b, P, hand, P, lower * 3);
  const lb = len3(_b);
  sub3(_c, P, upper, T, 0);
  const d = Math.max(0.02, Math.min(la + lb - 1e-3, len3(_c)));
  // 1. The elbow: from its current inner angle to the one that reaches d.
  sub3(_a, P, upper, P, lower * 3);
  sub3(_b, P, hand, P, lower * 3);
  const now = angle3(_a, _b);
  const want = Math.acos(Math.max(-1, Math.min(1, (la * la + lb * lb - d * d) / (2 * la * lb))));
  cross3(_n, _a, _b);
  let nl = len3(_n);
  if (nl < 1e-5) {
    // Straight arm: bend toward the pole.
    _n[0] = pole[0]; _n[1] = pole[1]; _n[2] = pole[2];
    cross3(_n, _a, _n);
    nl = len3(_n) || 1;
  }
  S.turn(lower, _n[0] / nl, _n[1] / nl, _n[2] / nl, want - now);
  // 2. The upper arm swings the wrist onto the target.
  sub3(_a, P, hand, P, upper * 3);
  _b[0] = T[0] - P[upper * 3]; _b[1] = T[1] - P[upper * 3 + 1]; _b[2] = T[2] - P[upper * 3 + 2];
  cross3(_n, _a, _b);
  nl = len3(_n);
  if (nl > 1e-6) S.turn(upper, _n[0] / nl, _n[1] / nl, _n[2] / nl, angle3(_a, _b));
  // 3. The elbow toward the pole, about the shoulder-target axis.
  const ax = _b[0], ay = _b[1], az = _b[2], al = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
  const ux = ax / al, uy = ay / al, uz = az / al;
  const ex = P[lower * 3] - P[upper * 3], ey = P[lower * 3 + 1] - P[upper * 3 + 1], ez = P[lower * 3 + 2] - P[upper * 3 + 2];
  const px = pole[0], py = pole[1], pz = pole[2];
  const de = ex * ux + ey * uy + ez * uz, dp = px * ux + py * uy + pz * uz;
  _a[0] = ex - de * ux; _a[1] = ey - de * uy; _a[2] = ez - de * uz;
  _b[0] = px - dp * ux; _b[1] = py - dp * uy; _b[2] = pz - dp * uz;
  if (len3(_a) > 1e-4 && len3(_b) > 1e-4) {
    cross3(_n, _a, _b);
    const s = _n[0] * ux + _n[1] * uy + _n[2] * uz;
    S.turn(upper, ux, uy, uz, angle3(_a, _b) * Math.sign(s || 1) * Math.min(1, weight * 1.2));
  }
}

/** The left forearm's roll while he reads the Wayglass (radians about the forearm). */
const FOREARM_ROLL = -1.25;

const RIGHT_ARM = ["upperarm_r", "lowerarm_r", "hand_r"] as const;
const LEFT_ARM = ["upperarm_l", "lowerarm_l", "hand_l"] as const;

function curl(rig: Rig, side: "l" | "r", weight: number, contact?: ArrayLike<number>) {
  if (weight < 0.001) return;
  const S = rig.sampler;
  const fingers = rig.fingers(side), positions = S.model.pos;
  const hand = rig.bone(`hand_${side}`), middle = fingers[3][0], pinky = fingers[9][0];
  if (hand < 0 || middle < 0 || pinky < 0) return;
  sub3(_a, positions, middle, positions, hand * 3);
  if (contact) {
    sub3(_b, positions, hand, contact, 0);
    cross3(_n, _b, _a);
    const length = len3(_n);
    if (length > 1e-5) {
      _b[0] *= -1; _b[1] *= -1; _b[2] *= -1;
      S.turn(hand, _n[0] / length, _n[1] / length, _n[2] / length, Math.min(1.35, angle3(_a, _b)) * weight);
    }
    sub3(_a, positions, middle, positions, hand * 3);
  }
  sub3(_b, positions, pinky, positions, middle * 3);
  cross3(_c, _a, _b);
  for (const [joint, child, segment] of fingers) {
    if (joint < 0 || child < 0) continue;
    sub3(_a, positions, child, positions, joint * 3);
    cross3(_n, _a, _c);
    const length = len3(_n) || 1;
    S.turn(joint, _n[0] / length, _n[1] / length, _n[2] / length, (side === "r" ? 1 : -1) * weight * (segment === 1 ? 0.43 : 0.73));
  }
}

/** Rig the hierarchy of an instantiated or added model: its Armature and its skinned meshes. */
function rigOf(nodes: TransformNode[], meshes: AbstractMesh[]) {
  const armature = nodes.find(n => n.name === "Armature" || n.name.endsWith("Armature"));
  if (!armature) throw new Error("The character model has no Armature");
  return new Rig(armature, meshes);
}

// ------------------------------------------------------------ the Wayglass --

/**
 * The Wayglass in Kael's hand: a brass pocket compass with a loop on top,
 * eight socket rings round its rim, a glass dome over a little sea, and a gold
 * needle (the reference painting's). Its needle turns from the island astern
 * to the island ahead.
 */
class Wayglass {
  readonly node: TransformNode;
  readonly needle: TransformNode;
  private readonly owned: { dispose(): void }[] = [];
  /** Its meshes (shadowed with Kael's: its brass then shares the lanterns' shader). */
  readonly meshes: Mesh[] = [];

  constructor(scene: Scene, brass: PBRMaterial) {
    this.node = new TransformNode("kael-wayglass", scene);
    const body = new Geo();
    body.lathe([[0.001, -0.018], [0.05, -0.016], [0.062, -0.006], [0.064, 0.008], [0.058, 0.014], [0.05, 0.012]], 24, 0, 0, 0, 0.1);
    const loop: [number, number, number][] = [];
    for (let k = 0; k <= 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      loop.push([0, 0.004 + Math.sin(a) * 0.016, 0.075 + Math.cos(a) * 0.016]);
    }
    body.tube(loop, 0.004, 5, 0.1);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      body.lathe([[0.008, -0.004], [0.011, 0], [0.011, 0.006], [0.008, 0.008]], 8, Math.sin(a) * 0.064, 0.002, Math.cos(a) * 0.064, 0.1);
    }
    const face = new Geo();
    face.lathe([[0.05, 0.0105], [0.001, 0.0105]], 24, 0, 0, 0, 0.1);
    const dome = new Geo();
    dome.lathe([[0.05, 0.012], [0.045, 0.024], [0.03, 0.033], [0.001, 0.036]], 24, 0, 0, 0, 0.1);
    const needle = new Geo();
    needle.box(0, 0, 0.018, 0.006, 0.002, 0.036, 0, 0.1);
    needle.box(0, 0, -0.012, 0.005, 0.002, 0.024, 0, 0.1);
    needle.lathe([[0.004, -0.002], [0.004, 0.003]], 8, 0, 0, 0, 0.1);
    const sea = new PBRMaterial("wayglass-sea", scene);
    sea.albedoColor = Color3.FromHexString("#1d6a7a").toLinearSpace();
    sea.emissiveColor = Color3.FromHexString("#2a8a96").toLinearSpace();
    sea.emissiveIntensity = 0.35;
    sea.roughness = 0.2;
    sea.metallic = 0;
    const glass = new PBRMaterial("wayglass-glass", scene);
    glass.albedoColor = new Color3(0.9, 0.95, 1);
    glass.alpha = 0.25;
    glass.roughness = 0.02;
    glass.metallic = 0;
    const gold = new PBRMaterial("wayglass-needle", scene);
    gold.albedoColor = Color3.FromHexString("#e8c060").toLinearSpace();
    gold.emissiveColor = Color3.FromHexString("#ffcf6a").toLinearSpace();
    gold.emissiveIntensity = 0.6;
    gold.metallic = 1;
    gold.roughness = 0.25;
    this.owned.push(sea, glass, gold);
    this.needle = new TransformNode("kael-wayglass-needle", scene);
    this.needle.parent = this.node;
    this.needle.position.y = 0.016;
    const mk = (geo: Geo, name: string, mat: PBRMaterial, parent: TransformNode) => {
      geo.computeNormals();
      const m = new Mesh(name, scene);
      const data = new VertexData();
      data.positions = geo.positions;
      data.normals = geo.normals;
      data.uvs = geo.uvs;
      data.indices = geo.indices;
      data.applyToMesh(m, false);
      m.material = mat;
      m.parent = parent;
      m.isPickable = false;
      this.owned.push(m);
      this.meshes.push(m);
      return m;
    };
    mk(body, "kael-wayglass-body", brass, this.node);
    mk(face, "kael-wayglass-sea", sea, this.node);
    mk(dome, "kael-wayglass-dome", glass, this.node);
    mk(needle, "kael-wayglass-needle-mesh", gold, this.needle);
  }

  dispose() {
    for (const o of this.owned) o.dispose();
    this.node.dispose();
  }
}

// ------------------------------------------------------------------- Kael --

const _t = new Float32Array(3), _p = new Float32Array(3), _turn = new Float32Array(4), _cq = new Float32Array(4), _g = new Float32Array(3);
const _down = new Float32Array([0, -1, 0]);

export class KaelOnShip {
  readonly root: TransformNode;
  readonly rig: Rig;
  readonly wayglass: Wayglass;
  private readonly chestGlass: AbstractMesh[];
  private readonly coat: { dyn: CoatDynamics; chains: [number, number][]; scabbard: number } | null;
  private readonly sample = createCoatSample();
  private readonly layers: Layer[] = [];
  private readonly b: Record<string, number>;
  private readonly expressions = new Map<string, MorphTarget[]>();
  private readonly container: AssetContainer;
  private readonly windCloth: boolean;

  constructor(scene: Scene, container: AssetContainer, motion: AssetContainer, motionBytes: Uint8Array, ship: FarshoreShip, simulateCloth: boolean) {
    this.container = container;
    this.windCloth = simulateCloth;
    container.addAllToScene();
    this.root = new TransformNode("kael", scene);
    this.root.parent = ship.root;
    this.root.rotationQuaternion = null;
    const glRoot = container.meshes.find(m => m.name === "__root__") as unknown as TransformNode;
    glRoot.parent = this.root;
    const meshes = container.meshes.filter(m => m.getTotalVertices() > 0);
    for (const m of meshes) {
      m.alwaysSelectAsActiveMesh = true;
      m.receiveShadows = true;
      m.isPickable = false;
    }
    this.chestGlass = meshes.filter(m => /wayglass/i.test(m.name) || /wayglass/i.test(m.material?.name ?? ""));
    this.rig = rigOf(container.transformNodes, meshes);
    for (const mesh of meshes) {
      const morphs = mesh.morphTargetManager;
      if (morphs) {
        morphs.optimizeInfluencers = false;
        for (let i = 0; i < morphs.numTargets; i++) {
          const morph = morphs.getTarget(i);
          const targets = this.expressions.get(morph.name);
          if (targets) targets.push(morph);
          else this.expressions.set(morph.name, [morph]);
        }
      }
      if (mesh.material instanceof PBRMaterial && mesh.material.name === "MI_Eyes") {
        mesh.material.roughness = 0.23;
        mesh.material.clearCoat.isEnabled = true;
        mesh.material.clearCoat.roughness = 0.12;
        mesh.material.clearCoat.intensity = 0.6;
      }
    }
    this.rig.readClips(motion, motionBytes);
    const names = ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head", ...RIGHT_ARM, ...LEFT_ARM];
    this.b = Object.fromEntries(names.map(n => [n, this.rig.bone(n)]));
    const chains = COAT_CHAINS.map(id => COAT_BONES[id].map(n => this.rig.bone(n)) as [number, number]);
    this.coat = chains.every(([a, c]) => a >= 0 && c >= 0) ? { dyn: new CoatDynamics(simulateCloth), chains, scabbard: this.rig.bone(SCABBARD_BONE) } : null;
    this.wayglass = new Wayglass(scene, ship.materials.brass);
    this.wayglass.node.parent = ship.root;
    this.wayglass.node.setEnabled(false);
    for (const id of ["idle", "walk"]) this.rig.clip(id);
  }

  get meshes() {
    return [...this.rig.meshes, ...this.wayglass.meshes];
  }

  private readonly _w = new Vector3();

  private expression(name: string, weight: number) {
    for (const target of this.expressions.get(name) ?? []) target.influence = weight;
  }

  /**
   * Pose him for time `t` from the deck script. `stone`: the story index of
   * the stone he reaches for; `needle`: the Wayglass needle's heading in the
   * ship's frame (radians); `wind`: the apparent wind on deck (ship frame).
   */
  update(t: number, k: KaelOnDeck, ship: FarshoreShip, stone: number, needle: number, wind: readonly [number, number, number], roll: number, pitch: number) {
    this.root.position.set(k.x, k.y, k.z);
    this.root.rotation.y = k.yaw;
    const S = this.rig.sampler, R = this.rig;

    // Gait: the walk timed by distance (no sliding), blended with the idle as he starts and stops.
    const walk = R.clip("walk"), idle = R.clip("idle");
    const w = Math.max(0, Math.min(1, k.speed / 0.7));
    this.layers.length = 0;
    this.layers.push({ clip: walk, weight: w, time: (((k.phase % 1) + 1) % 1) * walk.duration });
    this.layers.push({ clip: idle, weight: 1 - w, time: t % idle.duration });
    if (k.brace > 0.01 && R.clips.has("crouch_idle")) this.layers.push({ clip: R.clip("crouch_idle"), weight: (1 - w) * k.brace * 0.35, time: t % R.clip("crouch_idle").duration });
    S.blend(this.layers);
    S.solve();
    const b = this.b;

    // Balance: the spine leans against the roll and pitch (model +Z forward, +X his left).
    S.turn(b.spine_01, 0, 0, 1, roll * 0.55 * (1 - w * 0.5));
    S.turn(b.spine_01, 1, 0, 0, -pitch * 0.4 + k.brace * 0.06);
    // Reaching for the lantern he leans in a little.
    S.turn(b.spine_02, 1, 0, 0, k.reach * 0.18 + k.hold * 0.06);
    S.turn(b.spine_03, 1, 0, 0, Math.sin(t * 1.9 + 0.4) * 0.013 * (1 - w) + k.grip * 0.05);
    let blink = 0;
    for (const at of [0.88, 3.57, 6.32, 8.77, 10.92, 13.53, 16.38]) {
      blink = Math.max(blink, smooth(span(t, at - 0.068, at)) * (1 - smooth(span(t, at + 0.025, at + 0.15))));
    }
    const glance = Math.sin(t * 2.07 + Math.sin(t * 1.61)) * 0.15 + k.lookYaw * 0.6;
    this.expression("Blink", blink);
    this.expression("LidCover", blink);
    this.expression("Squint", (0.12 + k.brace * 0.57) * (1 - blink));
    this.expression("LookLeft", Math.max(0, glance));
    this.expression("LookRight", Math.max(0, -glance));
    this.expression("LookDown", Math.max(0, -k.lookPitch * 1.8));
    this.expression("Concern", k.brace * 0.55 + k.hold * 0.28);
    this.expression("WindSet", k.grip * .65 + k.brace * .24);

    // The look: yaw about up (Babylon's +yaw is the model's turn toward -X), pitch about his left.
    if (Math.abs(k.lookYaw) > 1e-3) {
      S.turn(b.spine_03, 0, 1, 0, -k.lookYaw * 0.25);
      S.turn(b.neck_01, 0, 1, 0, -k.lookYaw * 0.35);
      S.turn(b.Head, 0, 1, 0, -k.lookYaw * 0.4);
    }
    if (Math.abs(k.lookPitch) > 1e-3) {
      S.turn(b.neck_01, 1, 0, 0, -k.lookPitch * 0.4);
      S.turn(b.Head, 1, 0, 0, -k.lookPitch * 0.6);
    }

    // Write the gait first so the armature's world matrix is current for the IK targets.
    this.root.computeWorldMatrix(true);
    // His right hand to the new stone's socket (the lantern swings on its chain: follow it).
    if (k.reach > 0.01 && stone >= 0) {
      // The wrist a hand's length short of the socket (back toward him and a little above), so the fingers rest on the stone.
      ship.socketWorld(stone, this._w);
      R.toModel(this._w, _t);
      _t[1] += 0.06;
      _t[2] -= 0.09;
      // Elbow down and out to his right (model -X).
      _p[0] = -0.6; _p[1] = -1; _p[2] = -0.2;
      twoBoneIK(S, b.upperarm_r, b.lowerarm_r, b.hand_r, _t, _p, k.reach);
    }
    // The Wayglass in his left hand, raised in front of his chest and tilted to read.
    const holding = k.hold > 0.02;
    this.wayglass.node.setEnabled(holding);
    for (const m of this.chestGlass) m.isVisible = !holding;
    if (holding) {
      // Out in front of his left side at his chest, clear of the stone ring to his right (PROW.wayglass in lib/story/voyage.ts).
      // Outboard of his left shoulder, the forearm pointing forward so the buckler on it faces port, away
      // from the camera over his right shoulder.
      const gx = k.x - 0.22 * k.hold + 0.09 * k.inspect;
      const gy = k.y + 1.08 + 0.13 * k.hold + 0.14 * k.inspect;
      const gz = k.z + 0.18 + k.hold * 0.26;
      this.wayglass.node.position.set(gx, gy, gz);
      // Face up, tipped back and in toward him, so he (and the camera over his shoulder) reads the needle.
      this.wayglass.node.rotation.set(-0.42, 0, -0.32);
      this.wayglass.needle.rotation.y = needle;
      // The wrist at the glass's port rim (behind it from the camera over his right shoulder).
      ship.world(gx - 0.098, gy - 0.044, gz - 0.105, this._w);
      R.toModel(this._w, _t);
      _p[0] = 0.8; _p[1] = -1; _p[2] = -0.3;
      twoBoneIK(S, b.upperarm_l, b.lowerarm_l, b.hand_l, _t, _p, k.hold);
      // Roll the forearm about itself, thumb up, so the buckler strapped to it faces port (out of the
      // over-the-shoulder shot) and the glass's face is clear. The wrist stays where the IK put it.
      if (b.lowerarm_l >= 0 && b.hand_l >= 0) {
        const P = S.model.pos, e3 = b.lowerarm_l * 3, h3 = b.hand_l * 3;
        const ax = P[h3] - P[e3], ay = P[h3 + 1] - P[e3 + 1], az = P[h3 + 2] - P[e3 + 2], al = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
        S.turn(b.lowerarm_l, ax / al, ay / al, az / al, FOREARM_ROLL * k.hold * (1 - 0.38 * k.inspect));
      }
      ship.world(gx - 0.039, gy - 0.022, gz - 0.023, this._w);
      R.toModel(this._w, _t);
      curl(R, "l", k.hold * 0.71, _t);
      if (k.inspect > 0.01) {
        ship.world(gx + 0.140, gy - 0.028, gz - 0.11, this._w);
        R.toModel(this._w, _t);
        _p[0] = -0.50; _p[1] = -1; _p[2] = -0.20;
        twoBoneIK(S, b.upperarm_r, b.lowerarm_r, b.hand_r, _t, _p, k.inspect);
        ship.world(gx + 0.044, gy + 0.012, gz - 0.022, this._w);
        R.toModel(this._w, _t);
        curl(R, "r", k.inspect * 0.57, _t);
      }
    }
    if (k.grip > 0.01 || k.signal > 0.01) {
      if (k.grip > 0.01) ship.bowGrip(this._w);
      else ship.world(k.x - 0.55, k.y + 1.47, k.z + 0.34, this._w);
      R.toModel(this._w, _t);
      _t[2] -= 0.05;
      _p[0] = 0.45; _p[1] = -1; _p[2] = -0.36;
      twoBoneIK(S, b.upperarm_l, b.lowerarm_l, b.hand_l, _t, _p, Math.max(k.grip, k.signal));
    }
    curl(R, "l", k.grip * 0.76);
    curl(R, "r", k.reach * 0.26);

    // The coat in the wind across the deck (ship frame) and his own walking speed.
    if (this.coat) {
      const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
      const s = this.sample;
      // Airspeed along his facing: his walk plus the wind coming at him (wind blows toward +x, +z...).
      s.forward = k.speed + (-(wind[0] * fx + wind[2] * fz)) * 7;
      // And across him: positive when the air comes at him from his left (as if he moved to his left).
      s.lateral = (wind[0] * fz - wind[2] * fx) * 7;
      s.vertical = 0;
      s.slide = -1;
      const coat = this.coat;
      const pelvis = S.skeleton.parent[coat.chains[0][0]];
      qmul(_cq, 0, S.model.rot, pelvis * 4, S.skeleton.restRot, coat.chains[0][0] * 4);
      _cq[0] = -_cq[0]; _cq[1] = -_cq[1]; _cq[2] = -_cq[2];
      qrot(_g, 0, _cq, 0, _down, 0);
      s.gx = _g[0]; s.gy = _g[1]; s.gz = _g[2];
      s.footfall = 0;
      coat.dyn.update(s, this.windCloth ? t : 0);
      const o = coat.dyn.out, rest = S.skeleton.restRot, rot = S.local.rot;
      coat.chains.forEach(([b1, b2], i) => {
        coatTurn(o.pitch1[i], o.roll1[i], _turn);
        qmul(rot, b1 * 4, rest, b1 * 4, _turn, 0);
        coatTurn(o.pitch2[i], o.roll2[i], _turn);
        qmul(rot, b2 * 4, rest, b2 * 4, _turn, 0);
      });
      if (coat.scabbard >= 0) {
        coatTurn(o.scabbardPitch, o.scabbardRoll, _turn);
        qmul(rot, coat.scabbard * 4, rest, coat.scabbard * 4, _turn, 0);
      }
    }
    R.write();
  }

  dispose() {
    this.wayglass.dispose();
    // The glTF root hangs under Kael's node, outside the container: back in it before it is removed (else Babylon warns).
    const glRoot = this.container.meshes.find(m => m.name === "__root__");
    if (glRoot) glRoot.parent = null;
    this.container.removeAllFromScene();
    this.container.dispose();
    this.root.dispose();
  }
}

// ------------------------------------------------------------------ crew --

type Body = { rig: Rig; root: TransformNode; instances: AbstractMesh[]; seed: number; materials: PBRMaterial[] };
type Rower = Body & { side: -1 | 1; seat: number };

const UNIFORMS = [
  ["#626f83", "#634639", "#f0d8be", 1.07, 1.00, 1.06],
  ["#9c785a", "#48424b", "#b89077", 0.94, 0.98, 0.93],
  ["#aab298", "#817467", "#e3c9b4", 1.11, 1.03, 1.10],
  ["#8d5850", "#49352b", "#b39887", 0.97, 1.04, 0.96],
  ["#647680", "#c2b6a3", "#ccb2a0", 1.10, 1.04, 1.08],
  ["#baa17a", "#413027", "#b89172", 0.95, 0.985, 1.02],
] as const;

/** One sailor model instantiated (its own skeleton), parented to `parent`. */
function sailor(container: AssetContainer, parent: TransformNode, name: string, motion: AssetContainer, motionBytes: Uint8Array, style: number, authored = false): Body {
  const entries = container.instantiateModelsToScene(n => `${name}-${n}`, false, { doNotInstantiate: true });
  const root = new TransformNode(name, parent.getScene());
  root.parent = parent;
  root.rotationQuaternion = null;
  const nodes: TransformNode[] = [];
  const meshes: AbstractMesh[] = [];
  for (const r of entries.rootNodes) {
    r.parent = root;
    for (const d of r.getDescendants(false)) {
      if ((d as AbstractMesh).getTotalVertices?.() > 0) meshes.push(d as AbstractMesh);
      else if (d instanceof TransformNode) nodes.push(d);
    }
  }
  for (const g of entries.animationGroups) g.dispose();
  const [cloth, hair, skin, width, height, face] = UNIFORMS[style];
  const materials = new Map<PBRMaterial, PBRMaterial>();
  for (const m of meshes) {
    if (!authored && (style === 1 || style === 5) && /beard/i.test(m.name)) {
      m.setEnabled(false);
      continue;
    }
    const source = m.material;
    if (!authored && source instanceof PBRMaterial) {
      let material = materials.get(source);
      if (!material) {
        material = source.clone(`${name}-${source.name}`);
        if (/peasant/i.test(source.name)) material.albedoColor = Color3.FromHexString(cloth).toLinearSpace().scale(2.1);
        else if (/hair/i.test(source.name)) material.albedoColor = Color3.FromHexString(hair).toLinearSpace().scale(0.65);
        else if (/male/i.test(source.name)) material.albedoColor = Color3.FromHexString(skin).toLinearSpace().scale(1.3);
        materials.set(source, material);
      }
      m.material = material;
    }
    m.isPickable = false;
    m.receiveShadows = true;
    m.alwaysSelectAsActiveMesh = true;
  }
  // instantiateModelsToScene prefixes names; the rig matches bones by their own names.
  for (const n of nodes) n.name = n.name.slice(name.length + 1);
  const rig = rigOf(nodes, meshes);
  rig.readClips(motion, motionBytes);
  root.scaling.set(width, height, 1);
  if (!authored) rig.nodes[rig.bone("Head")]?.scaling.set(face, 1 + (1 - face) * 0.46, (1 + face) * 0.5);
  return { rig, root, instances: [], seed: (style * 0.61803398875 + 0.173) % 1, materials: [...materials.values()] };
}

const _h = new Vector3(), _h2 = new Vector3();

const gripAxis = new Vector3(), gripForward = new Vector3(), gripUp = new Vector3(), gripAcross = new Vector3();
const palmDirection = new Vector3(), palmAcross = new Vector3(), palmTurn = new Vector3();
const plantedFeet = new Float32Array(6);
const kneePole = new Float32Array([0, 1, 1]);

/** Slide the hips forward on the bench at the catch while keeping the feet on their stretcher. */
function leanIntoCatch(rig: Rig, catchReach: number) {
  const root = rig.bone("root");
  const left = rig.bone("foot_l"), right = rig.bone("foot_r");
  if (root < 0 || left < 0 || right < 0 || catchReach < .001) return;
  const S = rig.sampler, positions = S.model.pos;
  for (let i = 0; i < 3; i++) {
    plantedFeet[i] = positions[left * 3 + i];
    plantedFeet[3 + i] = positions[right * 3 + i];
  }
  S.local.pos[root * 3 + 2] += .115 * catchReach;
  S.solveFrom(root);
  twoBoneIK(S, rig.bone("thigh_l"), rig.bone("calf_l"), left, plantedFeet.subarray(0, 3), kneePole, 1);
  twoBoneIK(S, rig.bone("thigh_r"), rig.bone("calf_r"), right, plantedFeet.subarray(3), kneePole, 1);
}

/** Align both axes of the palm to the loom so feathering doesn't twist the knuckles off it. */
function alignPalm(rig: Rig, hand: number, index: number, pinky: number, forward: Vector3, across: Vector3) {
  const S = rig.sampler, positions = S.model.pos;
  const w = hand * 3, a = index * 3, b = pinky * 3;
  palmDirection.set(
    (positions[a] + positions[b]) * .5 - positions[w],
    (positions[a + 1] + positions[b + 1]) * .5 - positions[w + 1],
    (positions[a + 2] + positions[b + 2]) * .5 - positions[w + 2],
  );
  const length = palmDirection.length();
  palmDirection.scaleInPlace(1 / Math.max(.001, length));
  Vector3.CrossToRef(palmDirection, forward, palmTurn);
  const cos = Vector3.Dot(palmDirection, forward), sin = palmTurn.length();
  if (sin > 1e-5) {
    palmTurn.scaleInPlace(1 / sin);
    S.turn(hand, palmTurn.x, palmTurn.y, palmTurn.z, Math.atan2(sin, cos));
  } else if (cos < 0) {
    S.turn(hand, across.x, across.y, across.z, Math.PI);
  }
  palmAcross.set(positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]);
  const parallel = Vector3.Dot(palmAcross, forward);
  palmAcross.addInPlaceFromFloats(-forward.x * parallel, -forward.y * parallel, -forward.z * parallel).normalize();
  Vector3.CrossToRef(palmAcross, across, palmTurn);
  S.turn(hand, forward.x, forward.y, forward.z, Math.atan2(Vector3.Dot(palmTurn, forward), Vector3.Dot(palmAcross, across)));
  return length;
}

function rowerGrip(rig: Rig, ship: FarshoreShip, rail: number, seat: number, pose: OarPose) {
  const { pivot, dir } = oarFrame(seat, rail, pose);
  const world = ship.root.getWorldMatrix();
  Vector3.TransformNormalFromFloatsToRef(...dir, world, _h);
  rig.dirToModel(_h, _t);
  gripAxis.set(_t[0], _t[1], _t[2]);
  Vector3.TransformNormalFromFloatsToRef(0, 0, -1, world, _h);
  rig.dirToModel(_h, _t);
  gripForward.set(_t[0], _t[1], _t[2]);
  const parallel = Vector3.Dot(gripForward, gripAxis);
  gripForward.addInPlaceFromFloats(-gripAxis.x * parallel, -gripAxis.y * parallel, -gripAxis.z * parallel).normalize();
  Vector3.TransformNormalFromFloatsToRef(0, 1, 0, world, _h);
  rig.dirToModel(_h, _t);
  gripUp.set(_t[0], _t[1], _t[2]);
  Vector3.CrossToRef(gripUp, gripForward, gripAcross);
  gripAcross.normalize();

  for (const side of ["l", "r"] as const) {
    const hand = rig.bone(`hand_${side}`), index = rig.bone(`index_01_${side}`), pinky = rig.bone(`pinky_01_${side}`);
    if (hand < 0 || index < 0 || pinky < 0) continue;
    const reach = side === (rail < 0 ? "r" : "l") ? 1.055 : 1.234;
    // The centre of the palm sits above the timber with its heel toward the rower.
    ship.world(pivot[0] - dir[0] * reach, pivot[1] - dir[1] * reach + .034, pivot[2] - dir[2] * reach, _h);
    rig.toModel(_h, _t);
    if (side === "r") gripAcross.negateInPlace();
    const length = alignPalm(rig, hand, index, pinky, gripForward, gripAcross) * .65;
    _t[0] -= gripForward.x * length;
    _t[1] -= gripForward.y * length;
    _t[2] -= gripForward.z * length;
    _p[0] = side === "r" ? -.7 : .7; _p[1] = -1; _p[2] = 0;
    twoBoneIK(rig.sampler, rig.bone(`upperarm_${side}`), rig.bone(`lowerarm_${side}`), hand, _t, _p, 1);
    alignPalm(rig, hand, index, pinky, gripForward, gripAcross);
    curl(rig, side, .89);
  }
}

export class Crew {
  private readonly rowers: Rower[] = [];
  private readonly hands: Body[];
  private readonly seats: TransformNode[] = [];
  private readonly container: AssetContainer;
  private readonly foreground: AssetContainer | null;
  private readonly gale: readonly AssetContainer[];
  private readonly layers: Layer[] = [];

  /**
   * `side`: the route's side (lib/story/voyage.ts voyageRoute). The deckhand at the halyard works the gangway on
   * that side of the mast, so the reveal's camera, which dollies up the other side, never passes through him.
   */
  constructor(scene: Scene, container: AssetContainer, foreground: AssetContainer | null, motion: AssetContainer, motionBytes: Uint8Array, ship: FarshoreShip, rowersPerSide: number, hands = true, side: 1 | -1 = -1, gale: readonly AssetContainer[] = []) {
    this.container = container;
    this.foreground = foreground;
    this.gale = gale;
    const make = (name: string, style: number, close = false, role = style) => {
      const model = gale[role];
      return sailor(model ?? (close && foreground ? foreground : container), ship.root, name, motion, motionBytes, style, !!model);
    };
    this.hands = hands ? [make("helmsman", 4, true), make("hauler", 5, true), make("deckhand", 2, false, 3)] : [];
    if (hands && gale.length) this.hands.push(make("lookout", 3, true, 2));
    // The sitting pose puts his hips behind his feet (the body's origin): set the origin forward of the
    // bench by that much, so he sits on it. Facing aft, his forward is the ship's -z.
    for (const rail of [-1, 1] as const) for (const startingBench of [0, 1]) {
      if (startingBench >= rowersPerSide) continue;
      const body: Rower = { ...make(`rower-${rail}-${startingBench}`, (rail > 0 ? 2 : 0) + startingBench, false, (startingBench + (rail > 0 ? 1 : 0)) % 2), side: rail, seat: startingBench };
      this.rowers.push(body);
      const hipsBack = this.hipsBehindFeet(body);
      const seat = rowerSeat(startingBench, rail);
      body.root.position.set(seat[0], seat[1] - 0.46 * body.root.scaling.y, seat[2] - hipsBack);
      body.root.rotation.y = Math.PI;
      body.root.computeWorldMatrix(true);
      const inv = body.root.getWorldMatrix().clone().invert();
      for (let k = startingBench + 1; k < Math.min(FARSHORE.oars.count, rowersPerSide); k++) {
        if (benchGroup(k) !== startingBench) continue;
        const s = rowerSeat(k, rail);
        const node = new TransformNode(`rower-${rail}-${k}`, scene);
        node.parent = ship.root;
        node.position.set(s[0], s[1] - 0.46 * body.root.scaling.y, s[2] - hipsBack);
        node.scaling.copyFrom(body.root.scaling);
        node.rotation.y = Math.PI;
        this.seats.push(node);
        for (const m of body.rig.meshes) {
          if (!(m instanceof Mesh) || !m.isEnabled()) continue;
          const inst = m.createInstance(`${m.name}-${k}`);
          m.computeWorldMatrix(true);
          const local = m.getWorldMatrix().multiply(inv);
          const sc = new Vector3(), q = new Quaternion(), p = new Vector3();
          local.decompose(sc, q, p);
          inst.parent = node;
          inst.position.copyFrom(p);
          inst.rotationQuaternion = q;
          inst.scaling.copyFrom(sc);
          inst.isPickable = false;
          inst.alwaysSelectAsActiveMesh = true;
          body.instances.push(inst);
        }
      }
    }
    // The helmsman on the castle, the hauler by the mast.
    const [helm, hauler, deckhand, lookout] = this.hands;
    if (helm && hauler && deckhand) {
      helm.root.position.set(0.88, FARSHORE.castle.deck, -8.58);
      helm.root.rotation.y = 2.91;
      hauler.root.position.set(side * 0.55, FARSHORE.deck, FARSHORE.mast.z - 0.75);
      hauler.root.rotation.y = -side * 0.35;
      deckhand.root.position.set(-side * 1.28, FARSHORE.castle.deck, -8.38);
      deckhand.root.rotation.y = side * 1.63;
      if (lookout) {
        deckhand.root.position.set(-side * .50, FARSHORE.castle.deck, -8.42);
        deckhand.root.rotation.y = Math.PI;
        lookout.root.position.set(side * 1.48, FARSHORE.deck, 6.95);
        lookout.root.rotation.y = side * .38;
      }
    }
  }

  /** Every crew mesh (for shadows), instances included. */
  meshes(): AbstractMesh[] {
    return [...this.rowers, ...this.hands].flatMap(b => [...b.rig.meshes.filter(mesh => mesh.isEnabled()), ...b.instances]);
  }

  /** How far behind his feet (the body's origin) the sitting pose puts his hips, metres. */
  private hipsBehindFeet(body: Body) {
    const R = body.rig, S = R.sampler;
    const sit = R.clips.get("sit") ?? R.clip("idle");
    S.blend([{ clip: sit, weight: 1, time: 0.4 }]);
    S.solve();
    const pelvis = R.bone("pelvis");
    return pelvis >= 0 ? Math.max(0, -S.model.pos[pelvis * 3 + 2]) : 0;
  }

  update(t: number, period: number, ship: FarshoreShip, brace: number) {
    // Rowers: seated, leaning with the stroke, both hands on the handle.
    this.rowers.forEach(body => {
      const { side, seat, seed } = body;
      const phase = seatStroke(t, period, seat), pose = oarAt(phase);
      const R = body.rig, S = R.sampler;
      const sit = R.clips.get("sit") ?? R.clip("idle");
      this.layers.length = 0;
      this.layers.push({ clip: sit, weight: 1, time: 0.4 });
      S.blend(this.layers);
      S.solve();
      // Facing aft: leaning toward the stern is leaning forward (model +Z forward; turning about his left bends him forward).
      const lean = rowerLean(phase);
      const catchReach = this.gale.length ? smooth(span(lean, -.07, .42)) : 0;
      leanIntoCatch(R, catchReach);
      S.turn(R.bone("spine_01"), 1, 0, 0, lean * 0.6 + brace * 0.1 + catchReach * .21);
      S.turn(R.bone("spine_02"), 1, 0, 0, lean * 0.4 + catchReach * .06);
      S.turn(R.bone("Head"), 1, 0, 0, -lean * 0.5 - catchReach * .12);
      S.turn(R.bone("Head"), 0, 1, 0, Math.sin(t * (0.71 + seed * 0.15) + seed * 13) * 0.19);
      body.root.computeWorldMatrix(true);
      if (this.gale.length) {
        rowerGrip(R, ship, side, seat, pose);
        R.write();
        return;
      }
      const h = handleAt(seat, side, pose);
      // Hands either side of the loom's end.
      const along = side * 0.13;
      ship.world(h[0] - along, h[1] + 0.03, h[2] + 0.057, _h);
      ship.world(h[0] + along * 0.2, h[1] + 0.03, h[2] + 0.057, _h2);
      // The handle is in the ship frame at bench 0; his body sits there too. Facing aft, his right hand is
      // toward port: outboard on the port benches (_h2), inboard on the starboard ones (_h).
      R.toModel(side < 0 ? _h2 : _h, _t);
      _p[0] = -0.7; _p[1] = -1; _p[2] = 0;
      twoBoneIK(S, R.bone("upperarm_r"), R.bone("lowerarm_r"), R.bone("hand_r"), _t, _p, 1);
      R.toModel(side < 0 ? _h : _h2, _t);
      _p[0] = 0.7; _p[1] = -1; _p[2] = 0;
      twoBoneIK(S, R.bone("upperarm_l"), R.bone("lowerarm_l"), R.bone("hand_l"), _t, _p, 1);
      ship.world(h[0] - along, h[1] - 0.009, h[2], _h);
      ship.world(h[0] + along * 0.2, h[1] - 0.009, h[2], _h2);
      R.toModel(side < 0 ? _h2 : _h, _t);
      curl(R, "r", 0.86, _t);
      R.toModel(side < 0 ? _h : _h2, _t);
      curl(R, "l", 0.86, _t);
      R.write();
    });
    // The helmsman stands his watch; the hauler takes up the halyard in long pulls.
    const [helm, hauler, navigator, lookout] = this.hands;
    for (const body of this.hands) {
      const R = body.rig, S = R.sampler;
      const c = R.clip("idle"), offset = body.seed * 2.7;
      this.layers.length = 0;
      this.layers.push({ clip: c, weight: 1, time: (t + offset) % c.duration });
      if (brace > 0.05 && R.clips.has("crouch_idle")) this.layers.push({ clip: R.clip("crouch_idle"), weight: brace * 0.4, time: (t + offset) % R.clip("crouch_idle").duration });
      S.blend(this.layers);
      S.solve();
      body.root.computeWorldMatrix(true);
      const glance = Math.sin(t * 0.58 + offset) * 0.29;
      S.turn(R.bone("Head"), 0, 1, 0, body === lookout ? Math.sin(t * .36 + offset) * .49 : glance);
      S.turn(R.bone("spine_01"), 0, 0, 1, Math.sin(t * 1.32 + offset) * 0.035 + brace * 0.04);
      if (body === hauler) {
        const pull = 0.5 - 0.5 * Math.cos(t * (2.13 + brace * 0.4) + offset);
        const y = FARSHORE.deck + 1.95 - pull * 0.55;
        S.turn(R.bone("spine_02"), 1, 0, 0, -0.12 + pull * 0.2);
        ship.halyardGrip(y, _h);
        R.toModel(_h, _t);
        _p[0] = -0.5; _p[1] = -1; _p[2] = 0;
        twoBoneIK(S, R.bone("upperarm_r"), R.bone("lowerarm_r"), R.bone("hand_r"), _t, _p, 1);
        ship.halyardGrip(y - 0.26, _h);
        R.toModel(_h, _t);
        _p[0] = 0.5;
        twoBoneIK(S, R.bone("upperarm_l"), R.bone("lowerarm_l"), R.bone("hand_l"), _t, _p, 1);
        curl(R, "r", 0.68);
        curl(R, "l", 0.68);
      } else {
        if (body === helm) ship.steeringGrip(_h);
        else if (body === lookout) ship.world(body.root.position.x * 1.18, FARSHORE.deck + .92, 7.38, _h);
        else if (body === navigator && this.gale.length) ship.world(body.root.position.x + .16, 4.24, -8.91 + .04 * Math.sin(t * 1.85), _h);
        else ship.world(body.root.position.x * 1.04, FARSHORE.castle.deck + 0.96, -8.99 + 0.16 * Math.sin(t * 1.85), _h);
        R.toModel(_h, _t);
        _p[0] = -0.55; _p[1] = -1; _p[2] = 0;
        twoBoneIK(S, R.bone("upperarm_r"), R.bone("lowerarm_r"), R.bone("hand_r"), _t, _p, 0.96);
        curl(R, "r", body === helm || body === lookout ? 0.73 : 0.24);
      }
      R.write();
    }
  }

  dispose() {
    for (const n of this.seats) n.dispose();
    for (const b of [...this.rowers, ...this.hands]) {
      const skeletons = new Set(b.rig.meshes.map(mesh => mesh.skeleton));
      for (const skeleton of skeletons) skeleton?.dispose();
      b.root.dispose();
      for (const material of b.materials) material.dispose();
    }
    this.container.dispose();
    this.foreground?.dispose();
  }
}

/** The stone he reaches for: the story index of the trial just cleared, or -1. */
export const stoneIndex = (id: TrialId | null) => (id ? STORY_ORDER.indexOf(id) : -1);
