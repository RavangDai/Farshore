// CharacterAnimationController for the open world (Babylon.js).
//
// The Phase 1 hero (Odysseus, a Quaternius outfit) and the shared motion
// library drive one skeleton. The Farshore Motion Engine's MotionMachine picks
// the locomotion and jump states exactly as it does in the trials; this
// adapter adds what only the open world needs:
//   - crouch idle / crouch walk, blended in over the machine's pose;
//   - full-body actions (reaching for a relic, picking up a token, getting up
//     on the beach), faded in and out over everything else;
//   - the procedural layer: turning lean, slope posture, shoulder-camera hip
//     turn (strafing and backing up), head look, breathing that deepens after
//     a sprint, and a steadied head;
//   - footfalls from the gait (each foot's plant, measured per clip), so the
//     feet never slide and footsteps land when the foot does;
//   - a simulated crimson cape with a gold hem, and the oil lamp.
// Sampling, blending and kinematics run in pose-sampler.ts on typed arrays.

import type { Scene } from "@babylonjs/core/scene";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import type { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { MotionMachine, type MotionProfile } from "../../animation/motion-machine.ts";
import { createMotionInput, type ClipTable, type MotionInput } from "../../animation/types.ts";
import { PoseSampler, measurePlants, type BoneSkeleton, type ClipData, type Layer, type Track } from "./pose-sampler.ts";

/** The open world's hero profile for the shared motion machine. */
export const OPEN_WORLD_HERO: MotionProfile = {
  name: "open-world-hero",
  states: ["idle", "walk", "run", "sprint", "jump", "fall", "land"],
  locomotion: ["walk", "jog", "sprint"],
  // 4.5 m/s plays the jog as authored (5.55 m/s natural); 6.5 m/s is mostly sprint.
  speedScale: 0.81,
  maxCadence: 2.6,
  fade: 0.16,
  steady: 0.3,
  leanPerLateral: 0,
  maxLean: 0,
  twistPerLateral: 0,
  sprintPitch: 0.09,
  reactions: {},
  jump: { start: "jump_start", air: "jump_air", land: "jump_land", landSeconds: 0.22 },
};

/** Full-body actions the world can ask for. */
export const ACTIONS = {
  /** Reaching out to touch or take something at chest height. */
  reach: { clip: "interact", from: 0.1, to: 1.35, rate: 1.1, fadeIn: 0.16, fadeOut: 0.3 },
  /** Kneeling to pick something up. */
  pickUp: { clip: "pick_up", from: 0.05, to: 1.5, rate: 1.15, fadeIn: 0.14, fadeOut: 0.3 },
  /** Getting up from the sand (the opening). */
  getUp: { clip: "get_up", from: 0, to: 99, rate: 1, fadeIn: 0.01, fadeOut: 0.4 },
} as const;
export type ActionId = keyof typeof ACTIONS;

/** What the hero does this frame, as the player controller and camera decided it. */
export type HeroDrive = {
  dt: number;
  /** Feet position (interpolated). */
  feet: Vector3;
  velocity: Vector3;
  facing: number;
  grounded: boolean;
  /** Seconds airborne (0 on the ground). */
  airTime: number;
  jumpStamp: number;
  landStamp: number;
  crouched: boolean;
  /** 0-1 stamina (breathing deepens as it drops). */
  stamina: number;
  /** Shoulder camera: the legs turn toward the movement while the chest faces the camera. */
  strafe: boolean;
  /** Where to look, world space (null: ahead). */
  lookAt: Vector3 | null;
  /** Terrain normal under the feet. */
  groundNormal: Vector3;
  /** Height of the ground under the feet (to settle the feet on slopes), or NaN. */
  groundY: number;
  depth: number;
};

export type Footfall = { side: "left" | "right"; position: Vector3; intensity: number };

const BONES = ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head", "upperarm_l", "upperarm_r", "clavicle_l", "clavicle_r", "hand_r", "hand_l", "ball_l", "ball_r", "foot_l", "foot_r"] as const;

type Clip = ClipData & { leftPlant: number; rightPlant: number };

const _m = new Matrix();
const _inv = new Matrix();
const _p = new Vector3();
const _q = new Quaternion();

/** Read a GLB's JSON chunk (for animation extras the loader does not keep). */
function glbJson(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as { animations?: { name?: string; extras?: { loop?: boolean; metresPerCycle?: number } }[] };
}

const approach = (value: number, target: number, rate: number, dt: number) => (value < target ? Math.min(target, value + rate * dt) : Math.max(target, value - rate * dt));
const damp = (value: number, target: number, halfLife: number, dt: number) => target + (value - target) * Math.pow(0.5, dt / Math.max(1e-4, halfLife));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Hero {
  readonly root: TransformNode;
  readonly body: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly machine: MotionMachine;
  readonly input: MotionInput = createMotionInput();
  readonly sampler: PoseSampler;
  private container: AssetContainer;
  private glRoot: TransformNode;
  private armature: TransformNode;
  private nodes: TransformNode[];
  private clips = new Map<string, Clip>();
  private bone: Record<(typeof BONES)[number], number>;
  private layers: Layer[] = Array.from({ length: 40 }, () => ({ clip: null as unknown as ClipData, weight: 0, time: 0 }));
  private crouchW = 0;
  private crouchPhase = 0;
  private crouchFalls = 0;
  private action: { id: ActionId; t: number; hold: boolean } | null = null;
  private actionW = 0;
  private legYaw = 0;
  private lean = 0;
  private slope = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private breath = 0;
  private fatigue = 0;
  private clock = 0;
  private lastFacing = 0;
  private yawRate = 0;
  private groundOffset = 0;
  private air = -1;
  private lastJump = 0;
  private speed = 0;
  readonly cape: Cape;
  readonly lamp: OilLamp;
  /** Footfalls this frame. */
  readonly footfalls: Footfall[] = [];
  private fallPool: Footfall[] = [{ side: "left", position: new Vector3(), intensity: 0 }, { side: "right", position: new Vector3(), intensity: 0 }];
  /** Height of the character's eyes above its feet (the rest pose's head). */
  readonly eyeHeight: number;
  disposed = false;

  constructor(scene: Scene, hero: AssetContainer, motion: AssetContainer, motionBytes: Uint8Array) {
    this.container = hero;
    hero.addAllToScene();
    this.root = new TransformNode("hero", scene);
    this.body = new TransformNode("hero-body", scene);
    this.body.parent = this.root;
    this.root.rotationQuaternion = null;
    this.glRoot = hero.meshes.find(m => m.name === "__root__") as unknown as TransformNode;
    this.glRoot.parent = this.body;
    this.meshes = hero.meshes.filter(m => m.getTotalVertices() > 0);
    for (const m of this.meshes) {
      // Skinned meshes move outside their bind-pose bounds; the hero is always in view anyway.
      m.alwaysSelectAsActiveMesh = true;
      m.receiveShadows = true;
      m.isPickable = false;
    }
    const armature = hero.transformNodes.find(n => n.name === "Armature");
    if (!armature) throw new Error("The hero model has no Armature");
    this.armature = armature;

    // Bones in hierarchy order (parents first).
    const nodes: TransformNode[] = [];
    const parent: number[] = [];
    const visit = (node: TransformNode, p: number) => {
      const i = nodes.length;
      nodes.push(node);
      parent.push(p);
      for (const child of node.getChildren(c => c instanceof TransformNode && !(c as AbstractMesh).getTotalVertices, true) as TransformNode[]) visit(child, i);
    };
    for (const child of armature.getChildren(c => c instanceof TransformNode && !(c as AbstractMesh).getTotalVertices, true) as TransformNode[]) visit(child, -1);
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
    this.bone = Object.fromEntries(BONES.map(name => {
      const i = this.sampler.index.get(name);
      if (i === undefined) throw new Error(`The hero skeleton has no ${name}`);
      return [name, i];
    })) as Hero["bone"];

    // Clips: the library's keys, re-pointed at the hero's bones by name.
    this.readClips(motion, motionBytes, true);
    motion.dispose();
    const table: ClipTable = {};
    for (const clip of this.clips.values()) {
      if (clip.loop && clip.metresPerCycle > 0) Object.assign(clip, measurePlants(this.sampler, clip, this.bone.ball_l, this.bone.ball_r));
      table[clip.name] = { duration: clip.duration, metresPerCycle: clip.metresPerCycle, leftPlant: clip.leftPlant, rightPlant: clip.rightPlant, loop: clip.loop };
    }
    for (const id of ["idle", "walk", "jog", "sprint", "jump_start", "jump_air", "jump_land", "crouch_idle", "crouch_walk", "interact", "pick_up", "get_up"]) {
      if (!this.clips.has(id)) throw new Error(`The motion library has no ${id} clip`);
    }
    this.machine = new MotionMachine(OPEN_WORLD_HERO, table);

    // The rest pose's head height, in world units (the model may be scaled).
    this.sampler.rest();
    this.sampler.solve();
    this.updateMatrices();
    Vector3.TransformCoordinatesFromFloatsToRef(...this.modelPos(this.bone.Head), this.armature.getWorldMatrix(), _p);
    this.eyeHeight = _p.y - this.root.position.y;

    this.cape = new Cape(scene, this);
    this.lamp = new OilLamp(scene);
  }

  /** Read a motion library's clips onto the hero's bones (by name). `replace`: a name already loaded is overwritten. */
  private readClips(motion: AssetContainer, motionBytes: Uint8Array, replace: boolean) {
    const extras = new Map((glbJson(motionBytes).animations ?? []).map(a => [a.name ?? "", a.extras ?? {}]));
    for (const group of motion.animationGroups) {
      group.stop();
      const tracks: Track[] = [];
      let duration = 0;
      for (const ta of group.targetedAnimations) {
        const target = ta.target as { name?: string };
        const bone = this.sampler.index.get(target.name ?? "");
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
        // Keys start at the group's first frame.
        const start = times[0];
        for (let i = 0; i < times.length; i++) times[i] -= start;
        duration = Math.max(duration, times[times.length - 1]);
        tracks.push({ bone, rotation, times, values });
      }
      const x = extras.get(group.name) ?? {};
      if (!replace && this.clips.has(group.name)) continue;
      this.clips.set(group.name, { name: group.name, duration, tracks, loop: !!x.loop, metresPerCycle: x.metresPerCycle ?? 0, leftPlant: 0, rightPlant: 0.5 });
    }
  }

  /**
   * A second library (the campaign's sword, shield and reactions). Clips the
   * hero already has (his own walk, idle, get-up) are kept.
   */
  addClips(motion: AssetContainer, motionBytes: Uint8Array) {
    this.readClips(motion, motionBytes, false);
    motion.dispose();
  }

  hasClip(name: string) {
    return this.clips.has(name);
  }

  clipDuration(name: string) {
    return this.clips.get(name)?.duration ?? 0;
  }

  /** The bone's node (to carry a weapon: parented meshes follow the pose). */
  boneNode(name: string): TransformNode | null {
    const i = this.sampler.index.get(name);
    return i === undefined ? null : this.nodes[i];
  }

  private combatPose: { clip: Clip; time: number; weight: number } | null = null;
  private stance: { clip: Clip; time: number; weight: number } | null = null;
  private upperMask: Float32Array | null = null;

  /** A full-body pose the combat system drives frame by frame (a swing, a roll, a hit): clip time and weight. */
  setCombatPose(clip: string | null, time = 0, weight = 0) {
    const c = clip ? this.clips.get(clip) : undefined;
    this.combatPose = c && weight > 1e-3 ? { clip: c, time: Math.min(time, c.duration), weight: Math.min(1, weight) } : null;
  }

  /** An upper-body pose over the gait (the sword ready, the shield raised). */
  setStance(clip: string | null, time = 0, weight = 0) {
    const c = clip ? this.clips.get(clip) : undefined;
    this.stance = c && weight > 1e-3 ? { clip: c, time: c.loop ? time % c.duration : Math.min(time, c.duration), weight: Math.min(1, weight) } : null;
  }

  /** Spine and everything above it: 0.35 at the lowest vertebra, full from the chest up. */
  private maskUpper() {
    if (this.upperMask) return this.upperMask;
    const S = this.sampler;
    const n = S.n;
    const m = new Float32Array(n);
    const parent = S.skeleton.parent;
    const s1 = S.index.get("spine_01") ?? -1;
    const s2 = S.index.get("spine_02") ?? -1;
    for (let b = 0; b < n; b++) {
      let p = b;
      while (p >= 0 && p !== s1) p = parent[p];
      if (p === s1) m[b] = b === s1 ? 0.35 : b === s2 ? 0.7 : 1;
    }
    this.upperMask = m;
    return m;
  }

  /** Swap the outfit's textures (bronze armour, linen, navy wool) onto its material. */
  dress(albedo: BaseTexture, orm: BaseTexture) {
    for (const mesh of this.meshes) {
      const m = mesh.material as PBRMaterial | null;
      if (!m || m.name !== "MI_Ranger") continue;
      const old = [m.albedoTexture, m.metallicTexture];
      albedo.coordinatesIndex = (m.albedoTexture as Texture | null)?.coordinatesIndex ?? 0;
      orm.coordinatesIndex = albedo.coordinatesIndex;
      m.albedoTexture = albedo;
      m.metallicTexture = orm;
      m.metallic = 1;
      m.roughness = 1;
      for (const t of old) if (t && t !== albedo && t !== orm) t.dispose();
      break;
    }
  }

  private modelPos(b: number): [number, number, number] {
    const p = this.sampler.model.pos;
    return [p[b * 3], p[b * 3 + 1], p[b * 3 + 2]];
  }

  private updateMatrices() {
    this.root.computeWorldMatrix(true);
    this.body.computeWorldMatrix(true);
    this.glRoot.computeWorldMatrix(true);
    this.armature.computeWorldMatrix(true);
  }

  /** World position of a bone (after `update`). */
  boneWorld(name: (typeof BONES)[number], out: Vector3) {
    const b = this.bone[name];
    const p = this.sampler.model.pos;
    return Vector3.TransformCoordinatesFromFloatsToRef(p[b * 3], p[b * 3 + 1], p[b * 3 + 2], this.armature.getWorldMatrix(), out);
  }

  /** Start a full-body action. `hold` keeps it on its first frame until `release()` (the opening's lying pose). */
  play(id: ActionId, hold = false) {
    this.action = { id, t: 0, hold };
    if (hold) this.actionW = 1;
  }

  release() {
    if (this.action) this.action.hold = false;
  }

  /** Seconds an action takes to play through (for locking movement while it plays). */
  actionSeconds(id: ActionId) {
    const a = ACTIONS[id];
    const clip = this.clips.get(a.clip)!;
    return (Math.min(a.to, clip.duration) - a.from) / a.rate;
  }

  get acting() {
    return !!this.action;
  }

  private hidden = false;
  /** Hide the body (not the lamp's light) while the camera is pressed against him in a tight space. */
  setHidden(on: boolean) {
    if (on === this.hidden) return;
    this.hidden = on;
    for (const m of this.meshes) m.isVisible = !on;
    this.cape.mesh.isVisible = !on;
  }

  /** The motion state (dev overlay): idle, walk, run, sprint, jump, fall, land, or the action playing. */
  get state() {
    return this.action ? this.action.id : this.machine.pose.state;
  }

  /** Snap the gait and cloth (after a teleport). */
  reset(feet: Vector3, facing: number) {
    this.root.position.copyFrom(feet);
    this.root.rotation.y = facing;
    this.lastFacing = facing;
    this.machine.reset();
    this.updateMatrices();
    this.cape.reset();
  }

  update(d: HeroDrive) {
    if (this.disposed) return;
    const dt = d.dt;
    this.clock += dt;
    this.footfalls.length = 0;

    // --- Placement ------------------------------------------------------------
    const planar = Math.hypot(d.velocity.x, d.velocity.z);
    this.speed = damp(this.speed, planar, 0.06, dt);
    this.yawRate = dt > 0 ? damp(this.yawRate, wrap(d.facing - this.lastFacing) / dt, 0.08, dt) : this.yawRate;
    this.lastFacing = d.facing;
    // Settle the feet on the ground under them (the capsule's round bottom rides a little high on slopes).
    const target = d.grounded && Number.isFinite(d.groundY) ? Math.max(-0.22, Math.min(0.02, d.groundY - d.feet.y)) : 0;
    this.groundOffset = damp(this.groundOffset, target, 0.05, dt);
    this.root.position.set(d.feet.x, d.feet.y + this.groundOffset, d.feet.z);
    this.root.rotation.y = d.facing;
    // Bank into turns at speed.
    const bank = Math.max(-0.16, Math.min(0.16, this.yawRate * this.speed * 0.022));
    this.lean = damp(this.lean, d.grounded ? bank : bank * 0.4, 0.09, dt);
    this.body.rotation.z = -this.lean;

    // --- The motion machine ---------------------------------------------------
    const input = this.input;
    input.dt = dt;
    // Turning on the spot shuffles the feet.
    const shuffle = d.grounded ? Math.min(1.1, Math.abs(this.yawRate) * 0.45) : 0;
    input.speed = Math.max(this.speed, shuffle) / (d.depth > 0.35 ? 1.15 : 1);
    input.lateral = 0;
    if (d.jumpStamp !== this.lastJump) {
      this.lastJump = d.jumpStamp;
      this.air = 0;
    }
    const v0 = 4.65;
    if (!d.grounded && (this.air >= 0 || d.airTime > 0.16)) this.air = Math.min(1, Math.max(this.air < 0 ? 0.5 : 0, 0.5 - d.velocity.y / (2 * v0)));
    else if (d.grounded) this.air = -1;
    input.air = this.air;
    input.landStamp = d.landStamp;
    const pose = this.machine.update(input);

    // --- Layers ---------------------------------------------------------------
    this.crouchW = approach(this.crouchW, d.crouched && d.grounded ? 1 : 0, 1 / 0.22, dt);
    let actionTime = 0;
    let actionClip: Clip | null = null;
    if (this.action) {
      const a = ACTIONS[this.action.id];
      actionClip = this.clips.get(a.clip)!;
      const end = Math.min(a.to, actionClip.duration);
      const span = (end - a.from) / a.rate;
      if (!this.action.hold) this.action.t += dt;
      actionTime = Math.min(end, a.from + this.action.t * a.rate);
      const out = this.action.t > span - a.fadeOut;
      this.actionW = out ? approach(this.actionW, 0, 1 / a.fadeOut, dt) : approach(this.actionW, 1, 1 / a.fadeIn, dt);
      if (out && this.actionW <= 0) this.action = null;
    } else this.actionW = 0;
    const base = (1 - this.crouchW) * (1 - this.actionW);
    let count = 0;
    for (const slot of pose.layers) {
      if (slot.weight <= 1e-4) continue;
      const clip = this.clips.get(slot.clip);
      if (!clip) continue;
      const L = this.layers[count++];
      L.clip = clip;
      L.weight = slot.weight * base;
      L.time = slot.time;
      L.reverse = false;
    }
    // Shoulder camera: walking backwards plays the gait in reverse with the hips turned to match.
    let moveYaw = 0;
    if (d.strafe && this.speed > 0.3) moveYaw = wrap(Math.atan2(d.velocity.x, d.velocity.z) - d.facing);
    const backwards = Math.abs(moveYaw) > 1.9;
    if (backwards) for (let i = 0; i < count; i++) if (this.layers[i].clip.loop && this.layers[i].clip.metresPerCycle > 0) this.layers[i].reverse = true;
    const legTarget = d.strafe && this.speed > 0.3 ? (backwards ? wrap(moveYaw - Math.PI) : moveYaw) : 0;
    this.legYaw = damp(this.legYaw, Math.max(-1.25, Math.min(1.25, legTarget)), 0.08, dt);

    if (this.crouchW > 0) {
      const walk = this.clips.get("crouch_walk")!;
      const idle = this.clips.get("crouch_idle")!;
      const moving = Math.min(1, this.speed / 0.6);
      const before = this.crouchPhase;
      if (this.speed > 0.05) this.crouchPhase = (this.crouchPhase + (this.speed / walk.metresPerCycle) * dt) % 1;
      const w = this.crouchW * (1 - this.actionW);
      const L1 = this.layers[count++];
      L1.clip = idle;
      L1.weight = w * (1 - moving);
      L1.time = this.clock % idle.duration;
      L1.reverse = false;
      const L2 = this.layers[count++];
      L2.clip = walk;
      L2.weight = w * moving;
      L2.time = ((this.crouchPhase + walk.leftPlant) % 1) * walk.duration;
      L2.reverse = backwards;
      // Crouched footfalls, when the phase passes each foot's plant.
      if (moving > 0.3 && d.crouched) {
        const right = (((walk.rightPlant - walk.leftPlant) % 1) + 1) % 1;
        const crossed = (mark: number) => (before <= mark && this.crouchPhase > mark) || (before > this.crouchPhase && (mark >= before || mark < this.crouchPhase));
        this.crouchFalls = (crossed(0.0001) ? 1 : 0) | (crossed(right) ? 2 : 0);
      } else this.crouchFalls = 0;
    } else this.crouchFalls = 0;
    if (actionClip && this.actionW > 0) {
      const L = this.layers[count++];
      L.clip = actionClip;
      L.weight = this.actionW;
      L.time = actionTime;
      L.reverse = false;
    }
    // Combat: a swing, roll or hit takes the whole body; the stance rides on the gait above the hips.
    const cp = this.combatPose;
    const combatW = cp ? cp.weight : 0;
    if (cp) {
      for (let i = 0; i < count; i++) this.layers[i].weight *= 1 - combatW;
      const L = this.layers[count++];
      L.clip = cp.clip;
      L.weight = combatW;
      L.time = cp.time;
      L.reverse = false;
    }
    const busy = Math.max(this.actionW, combatW);
    const S = this.sampler;
    S.blend(this.layers, count);
    if (this.stance && combatW < 0.999) S.overlay(this.stance.clip, this.stance.time, this.stance.weight * (1 - combatW) * (1 - this.actionW), this.maskUpper());
    S.solve();

    // --- Procedural layer (model space: +Y up, +Z forward, +X the hero's left) ---
    const b = this.bone;
    if (Math.abs(this.legYaw) > 1e-3) {
      S.turn(b.pelvis, 0, 1, 0, this.legYaw);
      S.turn(b.spine_01, 0, 1, 0, -this.legYaw * 0.35);
      S.turn(b.spine_02, 0, 1, 0, -this.legYaw * 0.35);
      S.turn(b.spine_03, 0, 1, 0, -this.legYaw * 0.3);
    }
    // Uphill leans into the climb, downhill sits back a little.
    const n = d.groundNormal;
    const fx = Math.sin(d.facing);
    const fz = Math.cos(d.facing);
    const grade = d.grounded ? -(n.x * fx + n.z * fz) : 0;
    this.slope = damp(this.slope, Math.max(-0.5, Math.min(0.7, grade)) * Math.min(1, this.speed / 2), 0.15, dt);
    const pitch = pose.pitch + this.slope * 0.28;
    if (Math.abs(pitch) > 1e-4 && busy < 0.99) {
      const k = 1 - busy;
      S.turn(b.spine_01, 1, 0, 0, pitch * 0.5 * k);
      S.turn(b.spine_02, 1, 0, 0, pitch * 0.3 * k);
      S.turn(b.spine_03, 1, 0, 0, pitch * 0.2 * k);
    }
    // Breathing: deeper and faster as stamina runs down, settling slowly.
    this.fatigue = damp(this.fatigue, 1 - d.stamina, d.stamina < 0.98 ? 0.4 : 2.5, dt);
    const rate = 0.28 + this.fatigue * 0.55;
    this.breath = (this.breath + rate * dt) % 1;
    const depth = (0.018 + this.fatigue * 0.05) * (1 - Math.min(1, this.speed / 5)) * (1 - busy);
    const swell = Math.sin(this.breath * Math.PI * 2);
    if (depth > 1e-4) {
      S.turn(b.spine_03, 1, 0, 0, -swell * depth);
      S.turn(b.clavicle_l, 0, 0, 1, -swell * depth * 0.6);
      S.turn(b.clavicle_r, 0, 0, 1, swell * depth * 0.6);
    }
    // Head look: toward something interesting, within a comfortable range.
    let yaw = 0;
    let tilt = 0;
    if (d.lookAt && busy < 0.5) {
      this.updateMatrices();
      this.boneWorld("Head", _p);
      const dx = d.lookAt.x - _p.x;
      const dy = d.lookAt.y - _p.y;
      const dz = d.lookAt.z - _p.z;
      const flat = Math.hypot(dx, dz);
      yaw = wrap(Math.atan2(dx, dz) - d.facing);
      tilt = Math.atan2(dy, flat);
      if (Math.abs(yaw) > 1.45) yaw = 0;
      yaw = Math.max(-1.05, Math.min(1.05, yaw));
      tilt = Math.max(-0.45, Math.min(0.35, tilt));
    }
    this.lookYaw = damp(this.lookYaw, yaw, 0.14, dt);
    this.lookPitch = damp(this.lookPitch, tilt, 0.14, dt);
    // Yaw about the model's up; Babylon's yaw (toward +X right) is the model's turn toward -X.
    if (Math.abs(this.lookYaw) > 1e-3) {
      S.turn(b.neck_01, 0, 1, 0, -this.lookYaw * 0.4);
      S.turn(b.Head, 0, 1, 0, -this.lookYaw * 0.6);
    }
    if (Math.abs(this.lookPitch) > 1e-3) S.turn(b.Head, 1, 0, 0, -this.lookPitch * 0.7);

    // --- Write the pose -------------------------------------------------------
    const rot = S.local.rot;
    const pos = S.local.pos;
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      node.rotationQuaternion!.set(rot[i * 4], rot[i * 4 + 1], rot[i * 4 + 2], rot[i * 4 + 3]);
      node.position.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    }
    this.updateMatrices();

    // --- Footfalls ------------------------------------------------------------
    const falls = pose.footfalls * (1 - this.crouchW > 0.5 ? 1 : 0) | this.crouchFalls;
    if (falls && d.grounded && busy < 0.5) {
      const intensity = this.crouchFalls ? 0.25 : pose.footfallIntensity;
      if (falls & 1) this.pushFall("left", "ball_l", intensity);
      if (falls & 2) this.pushFall("right", "ball_r", intensity);
    }

    this.cape.update(dt, this.speed, d.velocity);
    this.boneWorld("hand_r", _p);
    this.lamp.update(dt, _p, d.facing);
  }

  private pushFall(side: "left" | "right", bone: "ball_l" | "ball_r", intensity: number) {
    const f = this.fallPool[side === "left" ? 0 : 1];
    this.boneWorld(bone, f.position);
    f.intensity = intensity;
    this.footfalls.push(f);
  }

  /** Model-to-hero-local matrix pieces for the cape. */
  armatureToLocal(out: Matrix) {
    this.root.getWorldMatrix().invertToRef(_inv);
    this.armature.getWorldMatrix().multiplyToRef(_inv, out);
    return out;
  }

  boneModel(name: (typeof BONES)[number]) {
    return this.modelPos(this.bone[name]);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cape.dispose();
    this.lamp.dispose();
    this.container.removeAllFromScene();
    this.container.dispose();
    this.body.dispose();
    this.root.dispose();
  }
}

// ---------------------------------------------------------------------------
// The cape: a Verlet grid hung between the shoulder blades, simulated in the
// hero's own frame (wind from his speed, swing from his acceleration), kept
// behind his back. Ported from the Phase 1 three.js cape.
// ---------------------------------------------------------------------------

const COLS = 6;
const ROWS = 9;
const N = COLS * ROWS;
const _l = new Vector3();
const _r = new Vector3();
const _n = new Vector3();
const _s = new Vector3();
const _back = new Vector3();
const _centre = new Vector3();
const _hip = new Vector3();
const _acc = new Vector3();
const _lastVel = new Vector3();
const _cm = new Matrix();

class Cape {
  readonly mesh: Mesh;
  private hero: Hero;
  private pos = new Float32Array(N * 3);
  private prev = new Float32Array(N * 3);
  private normals = new Float32Array(N * 3);
  private rest: { h: number; v: number };
  private primed = false;
  private clock = 0;
  private material: PBRMaterial;
  private lastVel = new Vector3();

  constructor(scene: Scene, hero: Hero) {
    this.hero = hero;
    const width = 0.5;
    const length = 1.02;
    this.rest = { h: width / (COLS - 1), v: length / (ROWS - 1) };
    const colours = new Float32Array(N * 4);
    // Crimson wool with a woven gold band at the hem.
    const main = Color3.FromHexString("#7d1612").toLinearSpace();
    const trim = Color3.FromHexString("#b88a3a").toLinearSpace();
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const c = j === ROWS - 1 ? trim : main;
        const shade = j === 0 ? 0.78 : 1;
        colours.set([c.r * shade, c.g * shade, c.b * shade, 1], (j * COLS + i) * 4);
      }
    }
    const indices: number[] = [];
    for (let j = 0; j < ROWS - 1; j++) {
      for (let i = 0; i < COLS - 1; i++) {
        const a = j * COLS + i;
        indices.push(a, a + 1, a + COLS, a + 1, a + COLS + 1, a + COLS);
      }
    }
    const uvs = new Float32Array(N * 2);
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) uvs.set([i / (COLS - 1), j / (ROWS - 1)], (j * COLS + i) * 2);
    this.mesh = new Mesh("cape", scene);
    const vd = new VertexData();
    vd.positions = this.pos;
    vd.normals = this.normals;
    vd.colors = colours;
    vd.indices = indices;
    vd.uvs = uvs;
    vd.applyToMesh(this.mesh, true);
    this.mesh.parent = hero.root;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = true;
    const m = new PBRMaterial("cape", scene);
    m.albedoColor = Color3.White();
    m.metallic = 0;
    m.roughness = 0.88;
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
    m.sheen.isEnabled = true;
    m.sheen.intensity = 0.35;
    m.sheen.color = Color3.FromHexString("#d06a4a");
    this.material = m;
    this.mesh.material = m;
    this.mesh.useVertexColors = true;
    this.reset();
  }

  /** Model space bone positions into the hero's frame. */
  private local(name: Parameters<Hero["boneModel"]>[0], out: Vector3) {
    const [x, y, z] = this.hero.boneModel(name);
    return Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, _cm, out);
  }

  private pin() {
    this.hero.armatureToLocal(_cm);
    this.local("upperarm_l", _l);
    this.local("upperarm_r", _r);
    this.local("spine_03", _centre);
    this.local("neck_01", _n);
    this.local("pelvis", _hip);
    // Back: across-the-shoulders x spine-up, away from the face (hero local -Z).
    _l.subtractToRef(_r, _s);
    const half = _s.length() * 0.42;
    _n.subtractInPlace(_centre);
    Vector3.CrossToRef(_s, _n, _back);
    _back.normalize();
    if (_back.z > 0) _back.scaleInPlace(-1);
    _back.addInPlace(new Vector3(0, 0, -1)).normalize();
    _centre.addInPlace(_n.scale(0.55)).addInPlace(_back.scale(0.1));
    _centre.y -= 0.03;
    for (let i = 0; i < COLS; i++) {
      const t = i / (COLS - 1);
      const k = i * 3;
      const along = (t - 0.5) * 2 * half;
      const round = Math.sin(t * Math.PI) * 0.03;
      this.pos[k] = _centre.x + along + _back.x * round;
      this.pos[k + 1] = _centre.y + Math.sin(t * Math.PI) * 0.015;
      this.pos[k + 2] = _centre.z + _back.z * round;
      this.prev[k] = this.pos[k];
      this.prev[k + 1] = this.pos[k + 1];
      this.prev[k + 2] = this.pos[k + 2];
    }
  }

  private drape(angle: number) {
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    for (let j = 1; j < ROWS; j++) {
      const d = j * this.rest.v;
      for (let i = 0; i < COLS; i++) {
        const k = (j * COLS + i) * 3;
        const top = i * 3;
        const flare = (i / (COLS - 1) - 0.5) * 0.06 * j * this.rest.v;
        this.pos[k] = this.pos[top] + flare;
        this.pos[k + 1] = this.pos[top + 1] - d * c;
        this.pos[k + 2] = this.pos[top + 2] + _back.z * d * sn + _back.z * 0.02 * j;
      }
    }
  }

  reset() {
    this.primed = false;
    this.pin();
    this.drape(0.05);
    this.prev.set(this.pos);
    this.flush();
  }

  update(dt: number, speed: number, velocity: Vector3) {
    this.pin();
    if (dt <= 0) return this.flush();
    if (!this.primed) {
      this.primed = true;
      this.lastVel.copyFrom(velocity);
    }
    const steps = Math.min(3, Math.max(1, Math.ceil(dt / (1 / 60))));
    const h = dt / steps;
    // Acceleration in the hero's frame: the swing.
    velocity.subtractToRef(this.lastVel, _acc).scaleInPlace(1 / dt);
    this.lastVel.copyFrom(velocity);
    if (_acc.lengthSquared() > 2500) _acc.setAll(0);
    const yaw = this.hero.root.rotation.y;
    const c = Math.cos(-yaw);
    const s = Math.sin(-yaw);
    // World to hero-local yaw (Babylon's RotationY maps local +Z to (sin, cos)).
    const lx = _acc.x * c + _acc.z * s;
    const lz = -_acc.x * s + _acc.z * c;
    _lastVel.set(lx * 0.45, _acc.y * 0.45, lz * 0.45);
    const lim = _lastVel.length();
    if (lim > 25) _lastVel.scaleInPlace(25 / lim);
    this.clock += dt;
    const wind = Math.min(1, speed / 8);
    const flutter = Math.sin(this.clock * 13) * 0.6 + Math.sin(this.clock * 29) * 0.4;
    // A light sea breeze even when standing.
    const breeze = 0.35 + Math.sin(this.clock * 0.9) * 0.2;
    const ax = -_lastVel.x + Math.sin(this.clock * 0.7) * breeze * 0.6;
    const ay = -9.8 - _lastVel.y + wind * 1.6;
    const az = -_lastVel.z - wind * 9 - breeze * 0.5;
    const dampK = 0.965;
    for (let step = 0; step < steps; step++) {
      const h2 = h * h;
      for (let p = COLS; p < N; p++) {
        const k = p * 3;
        const row = (p / COLS) | 0;
        const loose = row / (ROWS - 1);
        const x = this.pos[k];
        const y = this.pos[k + 1];
        const z = this.pos[k + 2];
        this.pos[k] += (x - this.prev[k]) * dampK * 0.88 + ax * h2 + flutter * wind * 2.5 * loose * h2 * ((p % COLS) - 2.5);
        this.pos[k + 1] += (y - this.prev[k + 1]) * dampK + ay * h2 + flutter * wind * 2 * loose * h2;
        this.pos[k + 2] += (z - this.prev[k + 2]) * dampK + az * h2;
        this.prev[k] = x;
        this.prev[k + 1] = y;
        this.prev[k + 2] = z;
      }
      for (let it = 0; it < 4; it++) {
        for (let j = 0; j < ROWS; j++) {
          for (let i = 0; i < COLS; i++) {
            const p = j * COLS + i;
            if (i < COLS - 1) this.link(p, p + 1, this.rest.h);
            if (j < ROWS - 1) this.link(p, p + COLS, this.rest.v);
          }
        }
        this.keepBehind();
      }
    }
    this.flush();
  }

  private link(a: number, b: number, rest: number) {
    const ka = a * 3;
    const kb = b * 3;
    const dx = this.pos[kb] - this.pos[ka];
    const dy = this.pos[kb + 1] - this.pos[ka + 1];
    const dz = this.pos[kb + 2] - this.pos[ka + 2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    const diff = (d - rest) / d;
    const wa = a < COLS ? 0 : 0.5;
    const wb = b < COLS ? 0 : 0.5;
    const total = wa + wb;
    if (total === 0) return;
    const fa = (diff * wa) / total;
    const fb = (diff * wb) / total;
    this.pos[ka] += dx * fa;
    this.pos[ka + 1] += dy * fa;
    this.pos[ka + 2] += dz * fa;
    this.pos[kb] -= dx * fb;
    this.pos[kb + 1] -= dy * fb;
    this.pos[kb + 2] -= dz * fb;
  }

  private keepBehind() {
    const margin = 0.02;
    const hipBack = _hip.z - 0.15;
    const span = Math.max(0.05, _centre.y - _hip.y);
    for (let p = COLS; p < N; p++) {
      const k = p * 3;
      const d = (this.pos[k] - _centre.x) * _back.x + (this.pos[k + 1] - _centre.y) * _back.y + (this.pos[k + 2] - _centre.z) * _back.z;
      if (d < margin) {
        const push = margin - d;
        this.pos[k] += _back.x * push;
        this.pos[k + 1] += _back.y * push;
        this.pos[k + 2] += _back.z * push;
      }
      const y = this.pos[k + 1];
      if (y < _centre.y) {
        const t = Math.min(1, (_centre.y - y) / span);
        const limit = _centre.z + (hipBack - _centre.z) * t;
        if (this.pos[k + 2] > limit) this.pos[k + 2] = limit;
      }
    }
  }

  private flush() {
    const P = this.pos;
    const nrm = this.normals;
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const p = j * COLS + i;
        const l = (j * COLS + Math.max(0, i - 1)) * 3;
        const r = (j * COLS + Math.min(COLS - 1, i + 1)) * 3;
        const u = (Math.max(0, j - 1) * COLS + i) * 3;
        const dn = (Math.min(ROWS - 1, j + 1) * COLS + i) * 3;
        const ax = P[r] - P[l], ay = P[r + 1] - P[l + 1], az = P[r + 2] - P[l + 2];
        const bx = P[dn] - P[u], by = P[dn + 1] - P[u + 1], bz = P[dn + 2] - P[u + 2];
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        // Face away from the back (outward), in Babylon's left-handed frame.
        nrm[p * 3] = -nx;
        nrm[p * 3 + 1] = -ny;
        nrm[p * 3 + 2] = -nz;
      }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.pos, false, false);
    this.mesh.updateVerticesData(VertexBuffer.NormalKind, this.normals, false, false);
  }

  dispose() {
    this.mesh.dispose();
    this.material.dispose();
  }
}

// ---------------------------------------------------------------------------
// The oil lamp (lychnos): a small terracotta lamp carried in the right hand,
// with a living flame and a warm point light. Off until the player takes it
// from the cave mouth; F lights or snuffs it.
// ---------------------------------------------------------------------------

class OilLamp {
  readonly node: TransformNode;
  readonly light: PointLight;
  private flame: Mesh;
  private meshes: Mesh[];
  private materials: PBRMaterial[];
  private lit = false;
  private carried = false;
  private t = 0;
  private glow = 0;

  constructor(scene: Scene) {
    this.node = new TransformNode("oil-lamp", scene);
    const clay = new PBRMaterial("lamp-clay", scene);
    clay.albedoColor = Color3.FromHexString("#8a4a2b").toLinearSpace();
    clay.roughness = 0.82;
    clay.metallic = 0;
    const body = CreateSphere("lamp-body", { diameter: 1, segments: 10 }, scene);
    body.scaling.set(0.085, 0.035, 0.065);
    const nozzle = CreateCylinder("lamp-nozzle", { height: 0.06, diameterTop: 0.022, diameterBottom: 0.03, tessellation: 8 }, scene);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(0, 0.006, 0.05);
    const handle = CreateCylinder("lamp-handle", { height: 0.03, diameter: 0.014, tessellation: 6 }, scene);
    handle.rotation.x = Math.PI / 2;
    handle.position.set(0, 0.012, -0.045);
    const flameMat = new PBRMaterial("lamp-flame", scene);
    flameMat.unlit = true;
    flameMat.albedoColor = Color3.Black();
    flameMat.emissiveColor = new Color3(1.0, 0.62, 0.22);
    flameMat.emissiveIntensity = 6;
    flameMat.alpha = 0.92;
    this.flame = CreateSphere("lamp-flame", { diameter: 1, segments: 8 }, scene);
    this.flame.scaling.set(0.018, 0.05, 0.018);
    this.flame.position.set(0, 0.04, 0.072);
    this.flame.material = flameMat;
    this.meshes = [body, nozzle, handle, this.flame];
    for (const m of [body, nozzle, handle]) m.material = clay;
    for (const m of this.meshes) {
      m.parent = this.node;
      m.isPickable = false;
    }
    this.materials = [clay, flameMat];
    this.light = new PointLight("lamp-light", new Vector3(0, 0.12, 0.07), scene);
    this.light.parent = this.node;
    this.light.diffuse = new Color3(1.0, 0.66, 0.34);
    this.light.specular = new Color3(0.9, 0.6, 0.3);
    this.light.range = 11;
    this.light.intensity = 0;
    this.node.setEnabled(false);
  }

  get isLit() {
    return this.lit && this.carried;
  }

  carry(on: boolean) {
    this.carried = on;
    this.node.setEnabled(on);
  }

  setLit(on: boolean) {
    this.lit = on;
  }

  update(dt: number, hand: Vector3, facing: number) {
    if (!this.carried) return;
    this.t += dt;
    // Held level in the right hand, a little in front of it.
    this.node.position.set(hand.x + Math.sin(facing) * 0.05, hand.y - 0.04, hand.z + Math.cos(facing) * 0.05);
    this.node.rotation.y = facing;
    this.glow = damp(this.glow, this.lit ? 1 : 0, 0.12, dt);
    const flicker = 0.86 + Math.sin(this.t * 17.3) * 0.06 + Math.sin(this.t * 7.1 + 1.3) * 0.05 + Math.sin(this.t * 31.7) * 0.03;
    this.light.intensity = this.glow * 3.2 * flicker;
    this.flame.isVisible = this.glow > 0.05;
    this.flame.scaling.y = 0.05 * (0.9 + (flicker - 0.86) * 2.5);
  }

  dispose() {
    for (const m of this.meshes) m.dispose();
    for (const m of this.materials) m.dispose();
    this.light.dispose();
    this.node.dispose();
  }
}
