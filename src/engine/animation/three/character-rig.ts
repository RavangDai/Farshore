// A rigged character driven by the Farshore Motion Engine (three.js adapter).
//
// Each frame: the game fills `rig.input`, calls `rig.update()`, and the rig
// (1) asks its MotionMachine for a pose, (2) writes the pose's clip weights
// and times into an AnimationMixer it never lets run on its own clock,
// (3) layers procedural touches over the sampled skeleton: bank and pitch,
// hip/shoulder counter-twist, a steadied head, a searching head sweep, arms
// raised in triumph, and swings the coat tails and sword where the model has
// them (coat-dynamics.ts), and (4) reports footfalls with their world
// positions for dust and footstep sounds.

import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { MotionMachine, type MotionProfile } from "../motion-machine.ts";
import { createMotionInput, type MotionInput, type MotionPose } from "../types.ts";
import { additiveClip, hipHeight, instantiate, type MotionLibrary } from "./character-library.ts";
import { COAT_BONES, COAT_CHAINS, CoatDynamics, SCABBARD_BONE, coatTurn, createCoatSample } from "../coat-dynamics.ts";
import { RIG_BONES, type RigBone } from "../assets.ts";

export type RigOptions = {
  /** Height to scale the model to, in world units. */
  height: number;
  castShadow?: boolean;
  /** Give the instance its own materials so hurt flashes and fades do not leak to others. */
  tintable?: boolean;
  /** Coat tails and sword swing on springs (false on the lite tier: they pose to their targets). Used only if the model has the bones. */
  simulateCoat?: boolean;
  /** A cool fresnel rim on the body, so the hero reads against a dark set (0 for none). */
  rim?: number;
  /** Scale the clips' hip travel to this body's own legs: the cast's bodies are not the mannequin's height. */
  fitLegs?: boolean;
};

type CoatBones = {
  dyn: CoatDynamics;
  chains: [THREE.Bone, THREE.Bone][];
  rest: THREE.Quaternion[][];
  scabbard: THREE.Bone | null;
  scabbardRest: THREE.Quaternion;
};

type BoneSet = Record<RigBone, THREE.Bone>;
const BONE_NAMES = RIG_BONES;

/**
 * Fades are dithered (alpha hash), not blended, so a faded body still sorts
 * and shadows as a solid one. The hash is on from the start: switching it on
 * at the first fade would compile a new shader for every material mid-play
 * (measured: a 0.67 s stall at the first hit). At full opacity it discards
 * nothing; the character textures carry no alpha of their own.
 */
function hashFade(m: THREE.Material) {
  if (m.alphaHash) return;
  m.alphaHash = true;
  m.needsUpdate = true;
}

// Scratch objects shared by every rig: the update is single-threaded and never re-entrant.
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _qr = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(1, 1, 1);
const _qa = new THREE.Quaternion();
const _qt = new THREE.Quaternion();
const _g = new THREE.Vector3();
const _v = new THREE.Vector3();
const _turn = [0, 0, 0, 1];
const _sample = createCoatSample();
const _lum = new THREE.Color();

/**
 * A fresnel rim added to a material's emission: `uniforms.rimColour` (linear)
 * times (1 - N.V)^3. One program for every rimmed material.
 */
function addRim(m: THREE.MeshStandardMaterial, uniforms: { rimColour: { value: THREE.Color } }) {
  m.onBeforeCompile = shader => {
    shader.uniforms.rimColour = uniforms.rimColour;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 rimColour;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n  float rimF = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);\n  totalEmissiveRadiance += rimColour * rimF * rimF * rimF * (0.35 + 0.65 * diffuseColor.rgb);",
      );
  };
  m.customProgramCacheKey = () => "farshore-rim";
  m.needsUpdate = true;
}

export class CharacterRig {
  /** Place this in the world: position, yaw (rotation.y) and visibility are the game's. */
  readonly root = new THREE.Group();
  /** Leans and pitches inside `root` so the feet stay put. */
  private body = new THREE.Group();
  readonly model: THREE.Object3D;
  readonly machine: MotionMachine;
  readonly input: MotionInput = createMotionInput();
  readonly bones: BoneSet;
  readonly materials: THREE.MeshStandardMaterial[] = [];
  private owned: THREE.Material[];
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private additive = new Map<string, THREE.AnimationAction>();
  private coat: CoatBones | null = null;
  /** The head's lead into a lane change, and the landing's give (seconds since touchdown, or -1). */
  private headLead = 0;
  private lastLand = 0;
  private landT = -1;
  private lastRoot = new THREE.Vector3();
  private rootPrimed = false;
  private rimUniforms = { rimColour: { value: new THREE.Color(0, 0, 0) } };
  /** Materials' own emission (the Wayglass glows), kept under the fill. */
  private ownEmissive = new Map<THREE.Material, THREE.Color>();
  private scale: number;
  /**
   * The body's true world velocity, when the game knows it better than the
   * root's movement does (the cave moves the world, not the runner). Leave
   * `velocityGiven` false to have the coat read the root's own movement.
   */
  readonly velocity = new THREE.Vector3();
  velocityGiven = false;
  /** World positions of the feet as of the last update. */
  readonly feet = { left: new THREE.Vector3(), right: new THREE.Vector3() };
  /** Footfalls of the last update (bit 1 left, bit 2 right) and their strength. */
  footfalls = 0;
  footfallIntensity = 0;
  private disposed = false;
  /** Materials `setTint` may change: this instance's own copies, and adopted props. */
  private tintable: THREE.MeshStandardMaterial[] = [];
  private base = new Map<THREE.Material, THREE.Color>();
  private fillColour = new THREE.Color(1, 1, 1);
  private fillIntensity = 0;
  private flash: THREE.Color | null = null;
  private flashStrength = 0;
  /** Bones the procedural layer rotates, and their sampled pose (see `applyPose`). */
  private touched: THREE.Bone[];
  private sampled: Float32Array;
  /** The hips' rest in the clips and in this body, and its leg length against the mannequin's (`fitLegs`). */
  private hips: { source: THREE.Vector3; rest: THREE.Vector3; scale: number } | null = null;

  constructor(source: GLTF, library: MotionLibrary, profile: MotionProfile, options: RigOptions) {
    const { model, owned } = instantiate(source, { tintable: options.tintable, castShadow: options.castShadow });
    this.model = model;
    this.owned = owned;
    model.traverse(child => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial && !this.materials.includes(m as THREE.MeshStandardMaterial)) this.materials.push(m as THREE.MeshStandardMaterial);
      }
    });
    const bones = {} as BoneSet;
    for (const [key, name] of Object.entries(BONE_NAMES)) {
      const bone = model.getObjectByName(name) as THREE.Bone | undefined;
      if (!bone) throw new Error(`character is missing bone ${name}`);
      bones[key as keyof BoneSet] = bone;
    }
    this.bones = bones;
    for (const m of this.materials) {
      if (!owned.includes(m)) continue;
      this.tintable.push(m);
      // The fill lights the texture itself, through the material's own colour
      // (dark hair is a light texture tinted dark), so a face stays a face.
      this.base.set(m, m.color.clone());
      // A material that glows on its own (the Wayglass) keeps that glow under the fill; its glow map stays its own.
      if (m.emissive.r + m.emissive.g + m.emissive.b > 0.001) this.ownEmissive.set(m, m.emissive.clone());
      if (m.map && !m.emissiveMap) m.emissiveMap = m.map;
      hashFade(m);
      if (options.rim) addRim(m, this.rimUniforms);
    }
    this.touched = [bones.pelvis, bones.spine1, bones.spine2, bones.spine3, bones.neck, bones.head, bones.armL, bones.armR, bones.foreL, bones.foreR];
    this.sampled = new Float32Array(this.touched.length * 4 + 3);

    if (options.fitLegs && library.hips) this.hips = { source: library.hips.rest, rest: bones.pelvis.position.clone(), scale: hipHeight(model) / library.hips.height };

    // Scale to the requested height from the bind pose's bounds.
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const natural = Math.max(0.5, box.max.y - box.min.y);
    this.scale = options.height / natural;
    this.body.scale.setScalar(this.scale);
    this.body.add(model);
    this.root.add(this.body);

    // The clips this profile uses, from the shared library.
    this.machine = new MotionMachine(profile, library.table);
    this.mixer = new THREE.AnimationMixer(model);
    for (const [name, clip] of library.clips) {
      const action = this.mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.timeScale = 0;
      action.weight = 0;
      action.play();
      this.actions.set(name, action);
    }
    for (const { clip, ref } of this.machine.additiveClips()) {
      const base = library.clips.get(clip);
      if (!base) continue;
      const action = this.mixer.clipAction(additiveClip(base, ref));
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.timeScale = 0;
      action.weight = 0;
      action.play();
      this.additive.set(clip, action);
    }

    this.touched.forEach((bone, i) => bone.quaternion.toArray(this.sampled, i * 4));
    bones.pelvis.position.toArray(this.sampled, this.touched.length * 4);
    // Settle into the idle pose before anything attaches to the skeleton.
    this.input.dt = 0;
    this.applyPose(this.machine.update(this.input));
    model.updateMatrixWorld(true);
    const chainBones = COAT_CHAINS.map(id => COAT_BONES[id].map(name => model.getObjectByName(name) as THREE.Bone | undefined));
    if (chainBones.every(c => c[0] && c[1])) {
      const chains = chainBones as [THREE.Bone, THREE.Bone][];
      const scabbard = (model.getObjectByName(SCABBARD_BONE) as THREE.Bone | undefined) ?? null;
      this.coat = {
        dyn: new CoatDynamics(options.simulateCoat ?? true),
        chains,
        rest: chains.map(c => c.map(b => b.quaternion.clone())),
        scabbard,
        scabbardRest: scabbard ? scabbard.quaternion.clone() : new THREE.Quaternion(),
      };
    }
    if (options.rim) this.setRim(new THREE.Color(0x9fb8ff), options.rim);
  }

  get pose(): MotionPose {
    return this.machine.pose;
  }

  /** Model-space height multiplier: world units per model metre. */
  get unit() {
    return this.scale;
  }

  /** Attach an object to a bone so it follows it, keeping its current world placement. */
  attach(bone: keyof BoneSet, object: THREE.Object3D) {
    this.root.updateMatrixWorld(true);
    this.bones[bone].attach(object);
  }

  update(): MotionPose {
    if (this.disposed) return this.machine.pose;
    const pose = this.machine.update(this.input);
    this.applyPose(pose);
    this.root.updateMatrixWorld(true);
    this.procedural(pose);
    this.model.updateMatrixWorld(true);
    this.swingCoat(pose);
    this.bones.ballL.getWorldPosition(this.feet.left);
    this.bones.ballR.getWorldPosition(this.feet.right);
    this.footfalls = pose.footfalls;
    this.footfallIntensity = pose.footfallIntensity;
    return pose;
  }

  private applyPose(pose: MotionPose) {
    // three's PropertyMixer only writes a bone when its mixed value changed
    // since the last update, so a near-constant track would keep last frame's
    // procedural offset and the offsets would pile up. Put back the sampled
    // pose first; the mixer then overwrites whatever did change.
    const sampled = this.sampled;
    this.touched.forEach((bone, i) => bone.quaternion.fromArray(sampled, i * 4));
    this.bones.pelvis.position.fromArray(sampled, this.touched.length * 4);
    for (const layer of pose.layers) {
      const a = this.actions.get(layer.clip);
      if (!a) continue;
      a.weight = layer.weight;
      if (layer.weight > 0) a.time = Math.min(layer.time, a.getClip().duration - 1e-4);
    }
    for (const layer of pose.additive) {
      const a = this.additive.get(layer.clip);
      if (!a) continue;
      a.weight = layer.weight;
      a.time = Math.min(layer.time, a.getClip().duration - 1e-4);
    }
    this.mixer.update(0);
    this.touched.forEach((bone, i) => bone.quaternion.toArray(sampled, i * 4));
    this.bones.pelvis.position.toArray(sampled, this.touched.length * 4);
    if (this.hips) this.bones.pelvis.position.sub(this.hips.source).multiplyScalar(this.hips.scale).add(this.hips.rest);
  }

  /** After `update`: hold an arm where the scene needs it (a lamp carried ahead). Directions are in the world; `amount` 0-1. */
  hold(side: "L" | "R", upper: THREE.Vector3, fore: THREE.Vector3, amount: number) {
    const b = this.bones, [arm, lower, hand] = side === "L" ? [b.armL, b.foreL, b.handL] : [b.armR, b.foreR, b.handR];
    this.aim(arm, lower, upper, amount);
    this.aim(lower, hand, fore, amount);
  }

  /** After `update`: turn the head by `yaw` and `pitch` radians, shared with the neck. */
  look(yaw: number, pitch: number) {
    const b = this.bones;
    this.root.getWorldQuaternion(_qr);
    _side.set(1, 0, 0).applyQuaternion(_qr);
    this.turn(b.neck, UP, yaw * 0.4);
    this.turn(b.head, UP, yaw * 0.6);
    this.turn(b.neck, _side, pitch * 0.4);
    this.turn(b.head, _side, pitch * 0.6);
  }

  /** Rotate a bone about an axis given in world space, by `angle`. Needs fresh world matrices on its parent. */
  private turn(bone: THREE.Bone, axisWorld: THREE.Vector3, angle: number) {
    if (Math.abs(angle) < 1e-5 || !bone.parent) return;
    bone.parent.getWorldQuaternion(_qp);
    _axis.copy(axisWorld).applyQuaternion(_q.copy(_qp).invert()).normalize();
    _q2.setFromAxisAngle(_axis, angle);
    bone.quaternion.premultiply(_q2);
    bone.updateMatrixWorld(true);
  }

  /** Swing a bone so the direction to `child` moves toward `dirWorld` by `amount` (0-1). */
  private aim(bone: THREE.Bone, child: THREE.Object3D, dirWorld: THREE.Vector3, amount: number) {
    if (amount < 1e-3 || !bone.parent) return;
    bone.getWorldPosition(_a);
    child.getWorldPosition(_b).sub(_a).normalize();
    this.swing(bone, _b, _a.copy(dirWorld).normalize(), amount);
  }

  /** Rotate a bone by the world rotation taking unit vector `from` toward `to`, scaled by `amount`. */
  private swing(bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3, amount: number) {
    _q.setFromUnitVectors(from, to);
    _q2.identity().slerp(_q, amount);
    // A world-space delta, expressed in the bone's parent space.
    bone.parent!.getWorldQuaternion(_qp);
    _q.copy(_qp).invert().multiply(_q2).multiply(_qp);
    bone.quaternion.premultiply(_q);
    bone.updateMatrixWorld(true);
  }

  /** The coat tails and sword: gravity, wind, lurch and footfalls into the added bones. */
  private swingCoat(pose: MotionPose) {
    const coat = this.coat;
    const root = this.root;
    root.getWorldPosition(_a);
    const dt = this.input.frozen ? 0 : this.input.dt;
    if (!coat) {
      this.lastRoot.copy(_a);
      return;
    }
    // His velocity in his own frame (x his left, y up, z ahead).
    if (this.velocityGiven) _v.copy(this.velocity);
    else if (this.rootPrimed && dt > 0) _v.subVectors(_a, this.lastRoot).divideScalar(dt);
    else _v.set(0, 0, 0);
    this.lastRoot.copy(_a);
    this.rootPrimed = true;
    root.getWorldQuaternion(_qr);
    _v.applyQuaternion(_qa.copy(_qr).invert());
    // Gravity in the coat's rest frame: the pelvis' world turn times the bones' rest turn.
    const first = coat.chains[0][0];
    first.parent!.getWorldQuaternion(_qp);
    _qt.copy(_qp).multiply(coat.rest[0][0]).invert();
    _g.set(0, -1, 0).applyQuaternion(_qt);
    const s = _sample;
    s.dt = dt;
    s.forward = Math.max(this.input.speed, _v.z);
    s.lateral = _v.x;
    s.vertical = _v.y;
    s.slide = this.input.slide;
    s.gx = _g.x;
    s.gy = _g.y;
    s.gz = _g.z;
    s.footfall = pose.footfalls ? pose.footfallIntensity : 0;
    coat.dyn.update(s);
    const o = coat.dyn.out;
    coat.chains.forEach(([b1, b2], k) => {
      coatTurn(o.pitch1[k], o.roll1[k], _turn);
      b1.quaternion.copy(coat.rest[k][0]).multiply(_q.fromArray(_turn));
      coatTurn(o.pitch2[k], o.roll2[k], _turn);
      b2.quaternion.copy(coat.rest[k][1]).multiply(_q.fromArray(_turn));
      b1.updateMatrixWorld(true);
    });
    if (coat.scabbard) {
      coatTurn(o.scabbardPitch, o.scabbardRoll, _turn);
      coat.scabbard.quaternion.copy(coat.scabbardRest).multiply(_q.fromArray(_turn));
      coat.scabbard.updateMatrixWorld(true);
    }
  }

  private procedural(pose: MotionPose) {
    const b = this.bones;
    // Bank into a lane change: a roll of the whole body about the feet.
    this.body.rotation.set(0, 0, -pose.lean);
    this.body.updateMatrixWorld(true);
    this.root.getWorldQuaternion(_qr);
    _side.set(1, 0, 0).applyQuaternion(_qr);
    _fwd.set(0, 0, 1).applyQuaternion(_qr);
    // Forward (or, for a hit, backward) pitch bends through the spine so the legs keep their stride.
    if (Math.abs(pose.pitch) > 1e-4) {
      this.turn(b.spine1, _side, pose.pitch * 0.5);
      this.turn(b.spine2, _side, pose.pitch * 0.3);
      this.turn(b.spine3, _side, pose.pitch * 0.2);
    }
    // Touchdown: the knees take it and the chest folds a little, then springs back (on top of the landing clip).
    const dt = this.input.frozen ? 0 : this.input.dt;
    if (this.input.landStamp > this.lastLand) {
      this.lastLand = this.input.landStamp;
      this.landT = 0;
    }
    let give = 0;
    if (this.landT >= 0) {
      this.landT += dt;
      give = this.landT < 0.07 ? this.landT / 0.07 : Math.exp(-(this.landT - 0.07) / 0.11);
      if (this.landT > 0.7) this.landT = -1;
      this.turn(b.spine1, _side, give * 0.09);
      this.turn(b.spine2, _side, give * 0.05);
    }
    // A heavy hit buckles the body down.
    const drop = pose.drop + give * 0.035;
    if (drop > 1e-3 && b.pelvis.parent) {
      b.pelvis.getWorldPosition(_a);
      _a.y -= drop * this.scale;
      b.pelvis.parent.worldToLocal(_a);
      b.pelvis.position.copy(_a);
      b.pelvis.updateMatrixWorld(true);
    }
    // Hips turn into a sideways move, shoulders counter-rotate.
    if (Math.abs(pose.twist) > 1e-4) {
      this.turn(b.pelvis, UP, pose.twist * 0.8);
      this.turn(b.spine2, UP, -pose.twist * 1.1);
    }
    // Arms raised in triumph: upper arms up and out, forearms straight up.
    if (pose.cheer > 0.01) {
      const lift = (out: number, dir: THREE.Vector3) => dir.copy(UP).addScaledVector(_side, out).addScaledVector(_fwd, 0.12);
      this.aim(b.armL, b.foreL, lift(0.32, _dir), pose.cheer * 0.95);
      this.aim(b.foreL, b.handL, lift(0.06, _dir), pose.cheer * 0.9);
      this.aim(b.armR, b.foreR, lift(-0.32, _dir), pose.cheer * 0.95);
      this.aim(b.foreR, b.handR, lift(-0.06, _dir), pose.cheer * 0.9);
    }
    // Steady the head against the bounce of the stride: pull the neck-to-head line toward upright.
    if (pose.steady > 0) {
      b.neck.getWorldPosition(_a);
      b.head.getWorldPosition(_b).sub(_a).normalize();
      this.swing(b.head, _b, UP, pose.steady * 0.45);
    }
    // A searching sweep, shared between neck and head; and the head leads a lane change, looking where he goes.
    const lead = Math.max(-0.26, Math.min(0.26, this.input.lateral * 0.022));
    this.headLead += (lead - this.headLead) * (1 - Math.exp(-dt / 0.06));
    const yaw = pose.headYaw + this.headLead;
    if (Math.abs(yaw) > 1e-3) {
      this.turn(b.neck, UP, yaw * 0.4);
      this.turn(b.head, UP, yaw * 0.6);
    }
  }

  /** Tint a prop's material with the body (it fades with him while he is invulnerable). `base` is its fill colour. */
  adopt(material: THREE.MeshStandardMaterial, base = 0xffffff) {
    if (this.tintable.includes(material)) return;
    this.tintable.push(material);
    this.base.set(material, new THREE.Color(base));
    hashFade(material);
  }

  /**
   * Self-light the textures a little, tinted by the scene's mood: a hero must
   * read against a dark set the way the painted card did. Owned materials
   * light their own texture; adopted props their base colour.
   */
  setFill(colour: THREE.Color, intensity: number) {
    this.fillColour.copy(colour);
    this.fillIntensity = intensity;
    this.applyEmissive();
  }

  /**
   * Like `setFill`, but most of the scene's tint drained out first: a warm cave
   * still warms him, without turning an indigo coat brown. `keep` is how much
   * of the tint's colour survives (0: neutral grey of the same brightness).
   */
  setNeutralFill(colour: THREE.Color, intensity: number, keep = 0.35) {
    const l = colour.r * 0.3 + colour.g * 0.59 + colour.b * 0.11;
    _lum.setRGB(l, l, l).lerp(colour, keep);
    this.setFill(_lum, intensity);
  }

  /** The fresnel rim's colour and strength (needs `rim` at construction). */
  setRim(colour: THREE.Color, strength: number) {
    this.rimUniforms.rimColour.value.copy(colour).multiplyScalar(strength);
  }

  /** A retry: forget stamps and let the cloth settle afresh. */
  reset() {
    this.machine.reset();
    this.coat?.dyn.reset();
    this.rootPrimed = false;
    this.headLead = 0;
    this.lastLand = 0;
    this.landT = -1;
  }

  private applyEmissive() {
    for (const m of this.tintable) {
      const base = this.base.get(m);
      m.emissive.copy(base ?? WHITE).multiply(this.fillColour).multiplyScalar(this.fillIntensity);
      const own = this.ownEmissive.get(m);
      if (own) m.emissive.add(own);
      if (this.flash && this.flashStrength > 0.001) m.emissive.lerp(this.flash, Math.min(1, this.flashStrength));
      m.emissiveIntensity = 1;
    }
  }

  /** Flash or fade the body and its adopted props (needs `tintable`). */
  setTint(emissive: THREE.Color | null, strength: number, opacity = 1) {
    this.flash = emissive;
    this.flashStrength = strength;
    this.applyEmissive();
    for (const m of this.tintable) m.opacity = opacity;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    for (const m of this.owned) m.dispose();
    this.root.removeFromParent();
  }
}
