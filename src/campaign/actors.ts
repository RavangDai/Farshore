// The people of the campaign on the island: the crew and the Lotus wardens.
//
// An actor is a skinned character (shared motion library, NpcRig), a crowd
// agent on the region's navigation mesh (so it walks around rocks and other
// people, never through them, and never teleports during play), a physics
// capsule (so the hero cannot walk through it) and, for fighters, steel in
// its hands. The campaign's systems tell an actor where to go and what its
// body does; the actor only carries that out.

import { Vector3, Quaternion, Matrix } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTube } from "@babylonjs/core/Meshes/Builders/tubeBuilder";
import { CreateRibbon } from "@babylonjs/core/Meshes/Builders/ribbonBuilder";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Scene } from "@babylonjs/core/scene";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Node } from "@babylonjs/core/node";
import type { CrowdAgent } from "recast-navigation";
import { NpcRig, type MotionLibrary } from "../systems/npc/npc-rig.ts";
import type { Navigation } from "../systems/npc/navigation.ts";
import type { PhysicsManager } from "../engine/world/physics/physics-manager.ts";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------- weapons

/** Kael's sabre and ship-wheel buckler (matching his model's own), the scouts' and the Thornwarden's arms. */
export type WeaponKind = "sabre" | "buckler" | "kopis" | "warden-blade" | "warden-shield";

function pbr(scene: Scene, name: string, hex: string, roughness: number, metallic: number) {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = Color3.FromHexString(hex).toLinearSpace();
  m.roughness = roughness;
  m.metallic = metallic;
  return m;
}

export class Armoury {
  readonly brass: PBRMaterial;
  readonly steel: PBRMaterial;
  readonly iron: PBRMaterial;
  readonly leather: PBRMaterial;
  readonly wood: PBRMaterial;
  readonly violet: PBRMaterial;
  private scene: Scene;

  constructor(scene: Scene) {
    this.scene = scene;
    this.brass = pbr(scene, "arms-brass", "#b3893f", 0.42, 1);
    this.steel = pbr(scene, "arms-steel", "#9aa0a6", 0.34, 1);
    this.iron = pbr(scene, "arms-iron", "#5d5f63", 0.42, 1);
    this.leather = pbr(scene, "arms-leather", "#3b2618", 0.8, 0);
    this.wood = pbr(scene, "arms-wood", "#6e4e30", 0.75, 0);
    this.violet = pbr(scene, "arms-violet", "#4a2c4e", 0.6, 0);
  }

  /** A weapon, built along +Y from the grip (the blade) or facing +Z (a shield). */
  make(kind: WeaponKind, name: string): TransformNode {
    const s = this.scene;
    const root = new TransformNode(`${name}-${kind}`, s);
    const add = (m: Mesh) => {
      m.parent = root;
      m.isPickable = false;
      m.receiveShadows = true;
      return m;
    };
    if (kind === "sabre") {
      // Kael's sabre: a curved steel blade, a brass disc guard and knuckle bow, a cord-bound grip.
      const grip = add(CreateCylinder(`${name}-grip`, { height: 0.12, diameter: 0.028, tessellation: 8 }, s));
      grip.material = this.leather;
      const guard = add(CreateCylinder(`${name}-guard`, { height: 0.008, diameter: 0.066, tessellation: 14 }, s));
      guard.position.y = 0.066;
      guard.material = this.brass;
      const pommel = add(CreateSphere(`${name}-pommel`, { diameter: 0.036, segments: 6 }, s));
      pommel.position.y = -0.068;
      pommel.material = this.brass;
      const bow = add(CreateTube(`${name}-bow`, { path: [0, 0.25, 0.5, 0.75, 1].map(t => new Vector3(0, 0.066 - 0.134 * t, 0.03 + 0.024 * Math.sin(t * Math.PI))), radius: 0.0045, tessellation: 6 }, s));
      bow.material = this.brass;
      // The blade: a double-sided ribbon from the back (spine) to the edge, curving back toward the point.
      const spine: Vector3[] = [], edge: Vector3[] = [];
      for (let k = 0; k <= 12; k++) {
        const t = k / 12;
        const y = 0.07 + t * 0.68;
        const curve = -0.07 * t * t;
        const width = 0.034 * (1 - Math.pow(t, 6)) + 0.002;
        spine.push(new Vector3(0, y, curve - 0.008));
        edge.push(new Vector3(0, y + (t > 0.9 ? (t - 0.9) * 0.2 : 0), curve - 0.008 + width));
      }
      const blade = add(CreateRibbon(`${name}-blade`, { pathArray: [spine, edge], sideOrientation: Mesh.DOUBLESIDE }, s));
      blade.material = this.steel;
    } else if (kind === "buckler") {
      // The ship-wheel buckler, face toward +Z: a planked disc in a brass rim, a boss, eight turned handles.
      const R = 0.2;
      const face = add(CreateCylinder(`${name}-face`, { height: 0.035, diameter: R * 2, tessellation: 24 }, s));
      face.rotation.x = Math.PI / 2;
      face.material = this.wood;
      const rim = add(CreateTorus(`${name}-rim`, { diameter: R * 2, thickness: 0.026, tessellation: 24 }, s));
      rim.rotation.x = Math.PI / 2;
      rim.material = this.brass;
      const boss = add(CreateSphere(`${name}-boss`, { diameter: 0.09, segments: 8 }, s));
      boss.position.z = 0.02;
      boss.scaling.z = 0.6;
      boss.material = this.brass;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const handle = add(CreateCylinder(`${name}-handle-${k}`, { height: 0.07, diameterTop: 0.016, diameterBottom: 0.026, tessellation: 6 }, s));
        handle.position.set(Math.cos(a) * (R + 0.035), Math.sin(a) * (R + 0.035), 0);
        handle.rotation.z = a - Math.PI / 2;
        handle.material = this.wood;
      }
    } else if (kind === "kopis" || kind === "warden-blade") {
      const long = kind === "warden-blade" ? 0.78 : 0.5;
      const metal = this.iron;
      // Grip, guard, pommel, then the leaf-shaped blade (a four-sided taper, flattened).
      const grip = add(CreateCylinder(`${name}-grip`, { height: 0.15, diameter: 0.034, tessellation: 8 }, s));
      grip.material = this.leather;
      const guard = add(CreateBox(`${name}-guard`, { width: 0.15, height: 0.026, depth: 0.04 }, s));
      guard.position.y = 0.085;
      guard.material = metal;
      const pommel = add(CreateSphere(`${name}-pommel`, { diameter: 0.05, segments: 6 }, s));
      pommel.position.y = -0.085;
      pommel.material = metal;
      const blade = add(CreateCylinder(`${name}-blade`, { height: long, diameterTop: 0.004, diameterBottom: kind === "warden-blade" ? 0.085 : 0.07, tessellation: 4 }, s));
      blade.position.y = 0.1 + long / 2;
      blade.scaling.z = 0.22;
      blade.rotation.y = Math.PI / 4;
      blade.material = metal;
      if (kind === "kopis") {
        // The kopis leans forward: a cutting curve.
        blade.rotation.x = 0.16;
        blade.position.z = 0.04;
      }
    } else {
      // The Thornwarden's round shield, face toward +Z: an iron face and rim, a violet device.
      const big = 0.42;
      const core = add(CreateCylinder(`${name}-core`, { height: 0.05, diameter: big * 2, tessellation: 28 }, s));
      core.rotation.x = Math.PI / 2;
      core.material = this.iron;
      const rim = add(CreateTorus(`${name}-rim`, { diameter: big * 2, thickness: 0.05, tessellation: 28 }, s));
      rim.rotation.x = Math.PI / 2;
      rim.material = this.iron;
      const device = add(CreateCylinder(`${name}-device`, { height: 0.012, diameter: big * 0.9, tessellation: 20 }, s));
      device.rotation.x = Math.PI / 2;
      device.position.z = 0.03;
      device.material = this.violet;
      const boss = add(CreateSphere(`${name}-boss`, { diameter: 0.13, segments: 8 }, s));
      boss.position.z = 0.04;
      boss.scaling.z = 0.5;
      boss.material = this.iron;
    }
    return root;
  }

  dispose() {
    for (const m of [this.brass, this.steel, this.iron, this.leather, this.wood, this.violet]) m.dispose();
  }
}

/** Compute world matrices from the top of `node`'s chain down (a fresh pose). */
function freshen(node: TransformNode) {
  const chain: Node[] = [];
  for (let n: Node | null = node; n; n = n.parent) chain.unshift(n);
  for (const n of chain) (n as TransformNode).computeWorldMatrix?.(true);
}

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();

/**
 * Put a weapon in a hand. The grip frame comes from the hand's own bones (the
 * knuckles of the index and little fingers give the fist's axis, the middle
 * finger the way the hand points), so it fits any rig with those bones and
 * needs no hand-tuned offsets. Blades run along the fist; a shield sits on the
 * forearm, its face away from the back of the hand.
 */
export function grip(weapon: TransformNode, bone: (name: string) => TransformNode | null, side: "r" | "l", kind: "blade" | "shield", flip = 1) {
  const hand = bone(`hand_${side}`);
  const index = bone(`index_01_${side}`);
  const pinky = bone(`pinky_01_${side}`);
  const middle = bone(`middle_01_${side}`);
  const elbow = bone(`lowerarm_${side}`);
  if (!hand || !index || !pinky || !middle || !elbow) return false;
  for (const n of [hand, index, pinky, middle, elbow]) freshen(n);
  const H = hand.getAbsolutePosition().clone();
  const I = index.getAbsolutePosition().clone();
  const P = pinky.getAbsolutePosition().clone();
  const M = middle.getAbsolutePosition().clone();
  const E = elbow.getAbsolutePosition().clone();
  // The fist's axis (little finger to index), the hand's forward (wrist to knuckles).
  I.subtractToRef(P, _a).normalize();
  M.subtractToRef(H, _b).normalize();
  // The palm's normal: across the two.
  Vector3.CrossToRef(_a, _b, _c).normalize();
  let x: Vector3, y: Vector3, z: Vector3, at: Vector3;
  if (kind === "blade") {
    y = _a.clone();
    // The edge leads with the knuckles.
    z = _b.subtract(y.scale(Vector3.Dot(_b, y))).normalize();
    x = Vector3.Cross(y, z).normalize();
    // In the fist: between the knuckles and the wrist, a little into the palm.
    at = H.add(M).scale(0.5).add(_c.scale(0.03 * flip)).add(y.scale(-0.01));
  } else {
    // On the forearm, the face out from the back of the hand.
    z = _c.scale(-flip);
    E.subtractToRef(H, _d).normalize();
    y = _d.subtract(z.scale(Vector3.Dot(_d, z))).normalize();
    x = Vector3.Cross(y, z).normalize();
    at = H.add(E.subtract(H).scale(0.32)).add(z.scale(0.07));
  }
  const m = Matrix.Identity();
  Matrix.FromXYZAxesToRef(x, y, z, m);
  const q = Quaternion.FromRotationMatrix(m);
  weapon.parent = null;
  weapon.position.copyFrom(at);
  weapon.rotationQuaternion = q;
  weapon.scaling.setAll(1);
  weapon.computeWorldMatrix(true);
  weapon.setParent(hand);
  return true;
}

// ---------------------------------------------------------------- actors

export type ActorOptions = {
  id: string;
  name: string;
  container: AssetContainer;
  /** The model belongs to this actor alone (added to the scene) or is copied for it. */
  unique: boolean;
  lib: MotionLibrary;
  at: { x: number; y: number; z: number };
  yaw: number;
  speed: number;
  /** Physics capsule group (the hero is stopped by it). */
  group: number;
};

export class Actor {
  readonly id: string;
  readonly name: string;
  readonly rig: NpcRig;
  readonly pos: Vector3;
  yaw: number;
  /** Measured ground speed (m/s), for the gait. */
  speed = 0;
  /** Where the actor is heading (null: standing). */
  goal: { x: number; y: number; z: number } | null = null;
  /** Face this way when standing (null: keep). */
  faceYaw: number | null = null;
  /** A fixed placement (on a ship, sitting): no navigation, no capsule movement. */
  fixed = false;
  /** Seconds since the actor last moved under its own power (stuck detection). */
  stuck = 0;
  weapons: TransformNode[] = [];
  private nav: Navigation;
  private agent: CrowdAgent | null;
  private mover: ReturnType<PhysicsManager["addMover"]>;
  private maxSpeed: number;
  private lastGoal: { x: number; z: number } | null = null;
  private turnRate = 7;
  disposed = false;

  constructor(scene: Scene, nav: Navigation, physics: PhysicsManager, o: ActorOptions) {
    this.id = o.id;
    this.name = o.name;
    this.nav = nav;
    let roots: Node[];
    let meshes: AbstractMesh[];
    if (o.unique) {
      o.container.addAllToScene();
      roots = o.container.rootNodes.slice();
      meshes = o.container.meshes.slice();
    } else {
      const inst = o.container.instantiateModelsToScene(name => name, false, { doNotInstantiate: true });
      roots = inst.rootNodes;
      meshes = roots.flatMap(r => r.getChildMeshes(false));
    }
    this.rig = new NpcRig(scene, o.id, roots, meshes, o.lib);
    this.pos = new Vector3(o.at.x, o.at.y, o.at.z);
    this.yaw = o.yaw;
    this.maxSpeed = o.speed;
    this.agent = nav.addWalker(o.at, { speed: o.speed, radius: 0.34 });
    this.mover = physics.addMover(o.id, 0.32, 1.7, o.group);
    this.mover.teleport(o.at.x, o.at.y, o.at.z);
    this.rig.place(o.at.x, o.at.y, o.at.z, o.yaw);
    this.rig.update(0, 0);
  }

  get meshes() {
    return this.rig.meshes;
  }

  /** Carry a weapon in a hand (see `grip`). */
  arm(weapon: TransformNode, side: "r" | "l", kind: "blade" | "shield") {
    this.rig.update(0, 0);
    if (grip(weapon, n => this.rig.boneNode(n), side, kind)) this.weapons.push(weapon);
    else weapon.dispose();
  }

  setSpeed(speed: number) {
    this.maxSpeed = speed;
    if (this.agent) this.agent.maxSpeed = speed;
  }

  /** Walk to a point (on the mesh). */
  walkTo(x: number, y: number, z: number, speed = this.maxSpeed) {
    this.goal = { x, y, z };
    this.setSpeed(speed);
    if (!this.agent || this.fixed) return;
    if (this.lastGoal && Math.hypot(this.lastGoal.x - x, this.lastGoal.z - z) < 0.25) return;
    this.lastGoal = { x, z };
    // Onto the mesh first: a goal off it (wet sand, a slot in the shallows) is dropped by the crowd
    // without a word, and the walker would stand there forever. The nearest walkable point instead.
    const on = this.nav.snap({ x, y, z }, 6);
    if (on) this.agent.requestMoveTarget(on);
  }

  stop() {
    this.goal = null;
    this.lastGoal = null;
    this.agent?.resetMoveTarget();
  }

  /** Jump straight to a place (between scenes only: a film's cut, a checkpoint). */
  teleport(x: number, y: number, z: number, yaw = this.yaw) {
    this.stop();
    const snapped = this.fixed ? null : this.nav.snap({ x, y, z }, 2);
    const p = snapped ?? { x, y, z };
    this.pos.set(p.x, p.y, p.z);
    this.yaw = yaw;
    this.agent?.teleport(p);
    this.mover.teleport(p.x, p.y, p.z);
    this.rig.place(p.x, p.y, p.z, yaw);
    this.speed = 0;
  }

  /** Placed by hand each frame (aboard the storm ship, sitting): off the mesh. */
  setFixed(on: boolean) {
    if (this.fixed === on) return;
    this.fixed = on;
    if (on) {
      this.stop();
      this.mover.teleport(0, -50, 0);
    } else {
      this.agent?.teleport(this.nav.snap(this.pos, 3) ?? this.pos);
      this.mover.teleport(this.pos.x, this.pos.y, this.pos.z);
    }
  }

  placeFixed(x: number, y: number, z: number, yaw: number) {
    this.pos.set(x, y, z);
    this.yaw = yaw;
  }

  setVisible(on: boolean) {
    this.rig.setVisible(on);
    for (const w of this.weapons) w.setEnabled(on);
  }

  /** Each frame: follow the crowd agent, turn, place the capsule, pose. */
  update(dt: number, eye: Vector3) {
    if (this.disposed) return;
    if (!this.fixed && this.agent) {
      const a = this.agent.position();
      const moved = Math.hypot(a.x - this.pos.x, a.z - this.pos.z);
      this.speed += (moved / Math.max(1e-3, dt) - this.speed) * Math.min(1, dt * 10);
      this.pos.set(a.x, a.y, a.z);
      const v = this.agent.velocity();
      const vlen = Math.hypot(v.x, v.z);
      let want = this.yaw;
      if (this.faceYaw !== null && vlen < 0.6) want = this.faceYaw;
      else if (vlen > 0.15) want = Math.atan2(v.x, v.z);
      this.yaw = wrap(this.yaw + wrap(want - this.yaw) * Math.min(1, dt * this.turnRate));
      this.mover.place(this.pos.x, this.pos.y, this.pos.z);
      if (this.goal && Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z) > 0.8 && this.speed < 0.08) this.stuck += dt;
      else this.stuck = 0;
    } else {
      this.speed = 0;
      if (this.faceYaw !== null) this.yaw = wrap(this.yaw + wrap(this.faceYaw - this.yaw) * Math.min(1, dt * this.turnRate));
    }
    const d = Math.hypot(eye.x - this.pos.x, eye.z - this.pos.z);
    this.rig.setDetail(d < 14);
    this.rig.place(this.pos.x, this.pos.y, this.pos.z, this.yaw);
    this.rig.update(dt, this.fixed ? 0 : this.speed, d < 40 ? 0 : 1 / 15);
  }

  /** Turn to face a point (standing). */
  faceToward(x: number, z: number) {
    this.faceYaw = Math.atan2(x - this.pos.x, z - this.pos.z);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const w of this.weapons) w.dispose(false, false);
    this.mover.remove();
    if (this.agent) {
      try {
        this.nav.removeWalker(this.agent);
      } catch {
        /* The crowd is going too. */
      }
    }
    this.agent = null;
    this.rig.dispose();
  }
}
