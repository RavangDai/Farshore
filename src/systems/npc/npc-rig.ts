// One townsperson's body: a rigged character (the same 65-bone skeleton as
// the hero) posed every frame from the Ithaca motion library by the shared
// PoseSampler, on typed arrays. Babylon's animation clock is off; the rig
// writes the bones itself.
//
//  - Locomotion is phase-locked to ground speed: the walk cycle advances by
//    metres travelled over the clip's measured metres per cycle, so the feet
//    do not slide at any pace, and the weight blends idle -> walk with speed.
//  - Standing activities (mending, chopping, talking, sitting) cross-fade in
//    and out; one-shot gestures (a nod, a call, a shake of the head) play over
//    the standing pose and fade out.
//  - Characters whose hips sit lower than the library's source rig (the
//    women's outfits) get the pelvis track offset by the difference, so
//    nobody floats or sinks.

import type { Scene } from "@babylonjs/core/scene";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Quaternion } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Node } from "@babylonjs/core/node";
import { PoseSampler, type BoneSkeleton, type ClipData, type Layer, type Track } from "../../engine/world/character/pose-sampler.ts";

/** A clip by bone name (shared by every skeleton): converted to indices per rig. */
export type NamedClip = { name: string; duration: number; loop: boolean; metresPerCycle: number; tracks: { bone: string; rotation: boolean; times: Float32Array; values: Float32Array }[] };

export type MotionLibrary = { clips: Map<string, NamedClip>; pelvisRest: [number, number, number] };

/** Read a GLB's JSON chunk (extras the loader does not keep). */
export function glbJson(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as {
    scenes?: { extras?: { pelvisRest?: [number, number, number] } }[];
    animations?: { name?: string; extras?: { loop?: boolean; metresPerCycle?: number } }[];
  };
}

/** Pull every clip out of the motion container (then the container can go). */
export function readMotionLibrary(container: AssetContainer, bytes: Uint8Array): MotionLibrary {
  const json = glbJson(bytes);
  const extras = new Map((json.animations ?? []).map(a => [a.name ?? "", a.extras ?? {}]));
  const clips = new Map<string, NamedClip>();
  for (const group of container.animationGroups) {
    group.stop();
    const tracks: NamedClip["tracks"] = [];
    let duration = 0;
    for (const ta of group.targetedAnimations) {
      const name = (ta.target as { name?: string }).name ?? "";
      const property = ta.animation.targetProperty;
      if (!name || (property !== "rotationQuaternion" && property !== "position")) continue;
      const keys = ta.animation.getKeys();
      const fps = ta.animation.framePerSecond || 60;
      const rotation = property === "rotationQuaternion";
      const times = new Float32Array(keys.length);
      const values = new Float32Array(keys.length * (rotation ? 4 : 3));
      keys.forEach((k, i) => {
        times[i] = k.frame / fps;
        const v = k.value as { x: number; y: number; z: number; w?: number };
        if (rotation) values.set([v.x, v.y, v.z, v.w ?? 1], i * 4);
        else values.set([v.x, v.y, v.z], i * 3);
      });
      const start = times[0] ?? 0;
      for (let i = 0; i < times.length; i++) times[i] -= start;
      duration = Math.max(duration, times[times.length - 1] ?? 0);
      tracks.push({ bone: name, rotation, times, values });
    }
    const x = extras.get(group.name) ?? {};
    clips.set(group.name, { name: group.name, duration, loop: !!x.loop, metresPerCycle: x.metresPerCycle ?? 0, tracks });
  }
  const pelvisRest = json.scenes?.[0]?.extras?.pelvisRest ?? [0, 0.043, 0.949];
  return { clips, pelvisRest };
}

/** Clips re-pointed at one skeleton's bone indices (cached per skeleton layout). */
const indexed = new WeakMap<MotionLibrary, Map<string, Map<string, ClipData>>>();
function clipsFor(lib: MotionLibrary, skeleton: BoneSkeleton, index: Map<string, number>) {
  const key = skeleton.names.join("|");
  let bySkeleton = indexed.get(lib);
  if (!bySkeleton) indexed.set(lib, (bySkeleton = new Map()));
  let clips = bySkeleton.get(key);
  if (clips) return clips;
  clips = new Map();
  for (const c of lib.clips.values()) {
    const tracks: Track[] = [];
    for (const t of c.tracks) {
      const bone = index.get(t.bone);
      if (bone !== undefined) tracks.push({ bone, rotation: t.rotation, times: t.times, values: t.values });
    }
    clips.set(c.name, { name: c.name, duration: c.duration, loop: c.loop, metresPerCycle: c.metresPerCycle, tracks });
  }
  bySkeleton.set(key, clips);
  return clips;
}

const damp = (value: number, target: number, rate: number, dt: number) => target + (value - target) * Math.exp(-rate * dt);

/** Gestures play once over the standing pose. */
const ONE_SHOT = new Set(["yes", "no", "call", "interact", "pick_up", "drink", "open_chest", "throw", "jab", "sword_slash", "harvest", "water", "kneel_work", "sword_idle"]);

type Fade = { clip: ClipData; weight: number; target: number; time: number };

export class NpcRig {
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[];
  private nodes: TransformNode[];
  private sampler: PoseSampler;
  private clips: Map<string, ClipData>;
  private pelvis: number;
  private pelvisOffset: [number, number, number];
  private walk: ClipData;
  private idle: ClipData;
  private phase = 0;
  private walkW = 0;
  /** The run (a library with a jog): blended in above a brisk walk, its own phase. */
  private run: ClipData | null = null;
  private runPhase = 0;
  private runW = 0;
  /** A full-body clip someone else drives (a swing, a hit, a fall): clip time and weight. */
  private driven: { clip: ClipData; time: number; weight: number } | null = null;
  /** The upper body held in a pose over the gait (a sword ready). */
  private stance: { clip: ClipData; time: number; weight: number } | null = null;
  private upperMask: Float32Array | null = null;
  private fades: Fade[] = [];
  private gesture: { clip: ClipData; time: number; weight: number } | null = null;
  private layers: Layer[] = Array.from({ length: 10 }, () => ({ clip: null as unknown as ClipData, weight: 0, time: 0 }));
  private activity = "idle";
  private visible = true;
  /** Seconds since the pose was last written (distant people update less often). */
  private sincePose = 0;

  /**
   * `rootNodes` are the model's top nodes (from addAllToScene or an
   * instantiation). The rig parents them under its own root.
   */
  constructor(scene: Scene, name: string, rootNodes: Node[], meshes: AbstractMesh[], lib: MotionLibrary) {
    this.root = new TransformNode(`npc-${name}`, scene);
    this.root.rotationQuaternion = null;
    for (const n of rootNodes) (n as TransformNode).parent = this.root;
    this.meshes = meshes.filter(m => m.getTotalVertices() > 0);
    for (const m of this.meshes) {
      m.receiveShadows = true;
      m.isPickable = false;
    }
    const armature = this.find(rootNodes, "Armature");
    if (!armature) throw new Error(`${name} has no Armature`);
    const nodes: TransformNode[] = [];
    const parent: number[] = [];
    const isBone = (c: Node) => c instanceof TransformNode && !(c as AbstractMesh).getTotalVertices;
    const visit = (node: TransformNode, p: number) => {
      const i = nodes.length;
      nodes.push(node);
      parent.push(p);
      for (const child of node.getChildren(isBone, true) as TransformNode[]) visit(child, i);
    };
    for (const child of armature.getChildren(isBone, true) as TransformNode[]) visit(child, -1);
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
    this.clips = clipsFor(lib, skeleton, this.sampler.index);
    const pelvis = this.sampler.index.get("pelvis");
    if (pelvis === undefined) throw new Error(`${name} has no pelvis bone`);
    this.pelvis = pelvis;
    this.pelvisOffset = [skeleton.restPos[pelvis * 3] - lib.pelvisRest[0], skeleton.restPos[pelvis * 3 + 1] - lib.pelvisRest[1], skeleton.restPos[pelvis * 3 + 2] - lib.pelvisRest[2]];
    const need = (id: string) => {
      const c = this.clips.get(id);
      if (!c) throw new Error(`The motion library has no ${id}`);
      return c;
    };
    this.walk = need("walk");
    this.idle = need("idle");
    const jog = this.clips.get("jog");
    if (jog && jog.metresPerCycle > 0) this.run = jog;
  }

  /** Drive a full-body clip at a time and weight (null: let go). */
  drive(id: string | null, time = 0, weight = 0) {
    const clip = id ? this.clips.get(id) : undefined;
    this.driven = clip && weight > 1e-3 ? { clip, time: Math.max(0, Math.min(time, clip.duration)), weight: Math.min(1, weight) } : null;
  }

  /** Hold the upper body in a clip's pose (at `time`) over whatever the legs do. */
  setStance(id: string | null, time = 0, weight = 0) {
    const clip = id ? this.clips.get(id) : undefined;
    this.stance = clip && weight > 1e-3 ? { clip, time: clip.loop ? time % clip.duration : Math.min(time, clip.duration), weight: Math.min(1, weight) } : null;
  }

  clipDuration(id: string) {
    return this.clips.get(id)?.duration ?? 0;
  }

  /** A bone's node (a weapon parented to it follows the pose). */
  boneNode(name: string): TransformNode | null {
    const i = this.sampler.index.get(name);
    return i === undefined ? null : this.nodes[i];
  }

  private maskUpper() {
    if (this.upperMask) return this.upperMask;
    const S = this.sampler;
    const m = new Float32Array(S.n);
    const parent = S.skeleton.parent;
    const s1 = S.index.get("spine_01") ?? -1;
    const s2 = S.index.get("spine_02") ?? -1;
    for (let b = 0; b < S.n; b++) {
      let p = b;
      while (p >= 0 && p !== s1) p = parent[p];
      if (p === s1) m[b] = b === s1 ? 0.35 : b === s2 ? 0.7 : 1;
    }
    this.upperMask = m;
    return m;
  }

  /** The node called `name` among the model's nodes (instantiated copies keep the source names). */
  private find(nodes: Node[], name: string): TransformNode | null {
    for (const n of nodes) {
      if (n.name === name) return n as TransformNode;
      const hit = n.getDescendants(false, d => d.name === name)[0];
      if (hit) return hit as TransformNode;
    }
    return null;
  }

  /** The walk this person uses (a formal stride, carrying a load). */
  setWalk(id: string) {
    const clip = this.clips.get(id);
    if (clip && clip.metresPerCycle > 0) this.walk = clip;
  }

  has(clip: string) {
    return this.clips.has(clip);
  }

  /** The standing activity (cross-fades). Unknown clips fall back to idle. */
  setActivity(id: string) {
    const clip = this.clips.get(id) ?? this.idle;
    if (ONE_SHOT.has(clip.name) && !clip.loop) {
      // A one-shot work clip: play it as a repeated gesture over idle.
      if (this.activity !== id) {
        this.activity = id;
        this.playGesture(id);
      }
      return;
    }
    if (this.activity === clip.name) return;
    this.activity = clip.name;
    for (const f of this.fades) f.target = 0;
    const existing = this.fades.find(f => f.clip === clip);
    if (existing) existing.target = 1;
    else this.fades.push({ clip, weight: 0, target: 1, time: 0 });
  }

  /** A gesture once over the standing pose (a nod, a call). */
  playGesture(id: string) {
    const clip = this.clips.get(id);
    if (!clip) return;
    this.gesture = { clip, time: 0, weight: 0 };
  }

  setVisible(on: boolean) {
    if (on === this.visible) return;
    this.visible = on;
    this.root.setEnabled(on);
  }

  /** Eyes and eyebrows: a few pixels past conversation distance, two draws each. */
  private detail: AbstractMesh[] | null = null;
  private detailShown = true;
  /** Shows or hides the face's small parts (the manager hides them for distant people). */
  setDetail(on: boolean) {
    if (on === this.detailShown) return;
    this.detailShown = on;
    this.detail ??= this.meshes.filter(m => /^(Eyes|Eyebrows)/.test(m.name));
    for (const m of this.detail) m.isVisible = on;
  }

  get isVisible() {
    return this.visible;
  }

  /**
   * Advance the pose. `speed` is ground speed (m/s); `every` > 0 skips the
   * pose write until that many seconds passed (distant people).
   */
  update(dt: number, speed: number, every = 0) {
    // Walking: phase-locked to distance.
    const walking = Math.min(1, Math.max(0, (speed - 0.08) / 0.5));
    this.walkW = damp(this.walkW, walking, 8, dt);
    if (this.walk.metresPerCycle > 0) this.phase = (this.phase + (speed * dt) / this.walk.metresPerCycle) % 1;
    if (this.run) {
      this.runW = damp(this.runW, Math.min(1, Math.max(0, (speed - 1.9) / 1.1)), 8, dt);
      this.runPhase = (this.runPhase + (speed * dt) / this.run.metresPerCycle) % 1;
    }
    for (const f of this.fades) {
      f.weight = damp(f.weight, f.target, 5, dt);
      f.time += dt;
    }
    this.fades = this.fades.filter(f => f.target > 0 || f.weight > 0.01);
    // A one-shot work clip repeats with a pause (mending, harvesting, watering).
    if (this.gesture) {
      const g = this.gesture;
      g.time += dt;
      const end = g.clip.duration;
      g.weight = g.time < 0.25 ? g.time / 0.25 : g.time > end - 0.3 ? Math.max(0, (end - g.time) / 0.3) : 1;
      if (g.time >= end) {
        this.gesture = ONE_SHOT.has(this.activity) && this.clips.get(this.activity) === g.clip && this.walkW < 0.1 ? { clip: g.clip, time: -1.5, weight: 0 } : null;
      }
    }
    this.sincePose += dt;
    if (!this.visible || this.sincePose < every) return;
    this.sincePose = 0;
    this.writePose();
  }

  private writePose() {
    const layers = this.layers;
    let count = 0;
    const stand = 1 - this.walkW;
    const g = this.gesture && this.gesture.time >= 0 ? this.gesture : null;
    const gestureW = g ? g.weight * stand : 0;
    let faded = 0;
    for (const f of this.fades) faded += f.weight;
    const idleW = Math.max(0, stand * (1 - gestureW) * Math.max(0, 1 - faded));
    if (idleW > 0.001) this.layer(count++, this.idle, idleW, (this.fades[0]?.time ?? 0) % this.idle.duration);
    for (const f of this.fades) {
      if (count >= layers.length - 5) break;
      const w = f.weight * stand * (1 - gestureW);
      if (w > 0.001) this.layer(count++, f.clip, w, f.clip.loop ? f.time % Math.max(0.01, f.clip.duration) : Math.min(f.time, f.clip.duration));
    }
    if (g && gestureW > 0.001) this.layer(count++, g.clip, gestureW, Math.min(g.time, g.clip.duration));
    const runW = this.run ? this.runW : 0;
    if (this.walkW * (1 - runW) > 0.001) this.layer(count++, this.walk, this.walkW * (1 - runW), this.phase * this.walk.duration);
    if (this.run && this.walkW * runW > 0.001) this.layer(count++, this.run, this.walkW * runW, this.runPhase * this.run.duration);
    if (!count) this.layer(count++, this.idle, 1, 0);
    const dv = this.driven;
    if (dv) {
      for (let i = 0; i < count; i++) layers[i].weight *= 1 - dv.weight;
      this.layer(count++, dv.clip, dv.weight, dv.time);
    }
    this.sampler.blend(layers, count);
    const st = this.stance;
    if (st && (!dv || dv.weight < 0.999)) this.sampler.overlay(st.clip, st.time, st.weight * (1 - (dv?.weight ?? 0)), this.maskUpper());
    const { rot, pos } = this.sampler.local;
    const p = this.pelvis;
    pos[p * 3] += this.pelvisOffset[0];
    pos[p * 3 + 1] += this.pelvisOffset[1];
    pos[p * 3 + 2] += this.pelvisOffset[2];
    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      node.rotationQuaternion!.set(rot[i * 4], rot[i * 4 + 1], rot[i * 4 + 2], rot[i * 4 + 3]);
      node.position.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    }
  }

  private layer(i: number, clip: ClipData, weight: number, time: number) {
    const l = this.layers[i];
    l.clip = clip;
    l.weight = weight;
    l.time = time;
  }

  place(x: number, y: number, z: number, yaw: number) {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
  }

  dispose() {
    // Materials and textures are shared by everyone wearing the same model: the scene frees them.
    this.root.dispose(false, false);
  }
}
