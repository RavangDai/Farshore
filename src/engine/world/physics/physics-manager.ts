// PhysicsManager: one Havok world per open-world scene.
//
// Havok's WebAssembly comes from the site itself (public/assets/world/runtime),
// fetched with the other downloads so it counts toward the loading bar, and is
// handed to the module as bytes. The world is stepped by the runtime's fixed
// 60 Hz clock, never by the renderer, so physics runs at the same rate on a
// 30 Hz and a 144 Hz display.
//
// Static colliders are simplified: terrain chunks are triangle meshes (the same
// grid the player sees), architecture and rocks are boxes and cylinders in one
// compound body per landmark, trunks are cylinders. Collision groups let the
// camera ignore small props and the player.

import HavokPhysics from "@babylonjs/havok";
import type { Scene } from "@babylonjs/core/scene";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Vector3, Quaternion } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import "@babylonjs/core/Physics/joinedPhysicsEngineComponent";
import "@babylonjs/core/Physics/v2/physicsEngineComponent";
import { PhysicsBody } from "@babylonjs/core/Physics/v2/physicsBody";
import { PhysicsShapeMesh, PhysicsShapeContainer, PhysicsShapeBox, PhysicsShapeCylinder, PhysicsShapeCapsule, type PhysicsShape } from "@babylonjs/core/Physics/v2/physicsShape";
import { PhysicsMotionType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { PhysicsRaycastResult } from "@babylonjs/core/Physics/physicsRaycastResult";
import type { PhysicsEngine } from "@babylonjs/core/Physics/v2/physicsEngine";

/** Collision groups (membership bits). */
export const GROUP = {
  terrain: 1,
  /** Architecture, cliffs and big rocks: block the player and the camera. */
  solid: 2,
  /** Trunks, crates, small rocks: block the player, not the camera. */
  prop: 4,
  player: 8,
} as const;

export const GRAVITY = 9.81;

export type ColliderPart =
  | { kind: "box"; centre: Vector3; size: Vector3; yaw?: number; pitch?: number; roll?: number }
  | { kind: "cylinder"; base: Vector3; height: number; radius: number };

const _from = new Vector3();
const _to = new Vector3();

export class PhysicsManager {
  readonly plugin: HavokPlugin;
  private scene: Scene;
  private engine: PhysicsEngine;
  private bodies: PhysicsBody[] = [];
  /** Every static body (the dev tools draw them). */
  get staticBodies(): readonly PhysicsBody[] {
    return this.bodies;
  }
  private shapes: PhysicsShape[] = [];
  private nodes: TransformNode[] = [];
  private hit = new PhysicsRaycastResult();

  private constructor(scene: Scene, plugin: HavokPlugin) {
    this.scene = scene;
    this.plugin = plugin;
    scene.enablePhysics(new Vector3(0, -GRAVITY, 0), plugin);
    this.engine = scene.getPhysicsEngine() as PhysicsEngine;
    // The runtime steps the world itself, on its fixed clock.
    scene.physicsEnabled = false;
  }

  static async create(scene: Scene, wasm: Uint8Array) {
    const binary = wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer;
    const havok = await HavokPhysics({ wasmBinary: binary });
    return new PhysicsManager(scene, new HavokPlugin(false, havok));
  }

  /** One fixed step of the world (dynamic bodies, triggers). The character controller integrates itself. */
  step(dt: number) {
    this.engine._step(dt);
  }

  /** A static triangle-mesh collider for a mesh that never moves (terrain chunks, the cave roof). */
  addStaticMesh(mesh: Mesh, group: number = GROUP.terrain) {
    const shape = new PhysicsShapeMesh(mesh, this.scene);
    shape.filterMembershipMask = group;
    const body = new PhysicsBody(mesh, PhysicsMotionType.STATIC, false, this.scene);
    body.shape = shape;
    this.bodies.push(body);
    this.shapes.push(shape);
    return body;
  }

  /** One static compound body made of simple parts (a landmark's walls, columns and steps). */
  addCompound(name: string, parts: ColliderPart[], group: number = GROUP.solid) {
    if (!parts.length) return null;
    const node = new TransformNode(`collider-${name}`, this.scene);
    const container = new PhysicsShapeContainer(this.scene);
    const q = new Quaternion();
    for (const part of parts) {
      let child: PhysicsShape;
      if (part.kind === "box") {
        child = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), part.size, this.scene);
        Quaternion.RotationYawPitchRollToRef(part.yaw ?? 0, part.pitch ?? 0, part.roll ?? 0, q);
        container.addChild(child, part.centre, q.clone());
      } else {
        child = new PhysicsShapeCylinder(Vector3.Zero(), new Vector3(0, part.height, 0), part.radius, this.scene);
        container.addChild(child, part.base);
      }
      child.filterMembershipMask = group;
      this.shapes.push(child);
    }
    container.filterMembershipMask = group;
    const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, this.scene);
    body.shape = container;
    this.bodies.push(body);
    this.shapes.push(container);
    this.nodes.push(node);
    return body;
  }

  /** Take a compound out of the world (a thing that leaves: the boat pushing off). Its shapes go with the rest at dispose. */
  removeCompound(body: PhysicsBody | null) {
    if (!body || !this.bodies.includes(body)) return;
    this.bodies = this.bodies.filter(b => b !== body);
    body.dispose();
  }

  /**
   * A kinematic upright capsule (a townsperson): moved by `place`, pushes the
   * player's controller like a wall but is never pushed. `remove` takes it out.
   */
  addMover(name: string, radius: number, height: number, group: number = GROUP.prop) {
    const node = new TransformNode(`mover-${name}`, this.scene);
    const shape = new PhysicsShapeCapsule(new Vector3(0, radius, 0), new Vector3(0, Math.max(radius, height - radius), 0), radius, this.scene);
    shape.filterMembershipMask = group;
    const body = new PhysicsBody(node, PhysicsMotionType.ANIMATED, false, this.scene);
    body.shape = shape;
    body.disablePreStep = true;
    const q = Quaternion.Identity();
    const at = new Vector3();
    let removed = false;
    // After a teleport the body follows its node for a couple of calls (no sweep through the player).
    let snapping = 0;
    this.shapes.push(shape);
    this.nodes.push(node);
    this.movers.push(body);
    return {
      place: (x: number, y: number, z: number) => {
        if (removed) return;
        at.set(x, y, z);
        node.position.copyFrom(at);
        if (snapping > 0 && --snapping === 0) body.disablePreStep = true;
        if (snapping === 0) body.setTargetTransform(at, q);
      },
      /** Jump straight there (no sweep): after a teleport. */
      teleport: (x: number, y: number, z: number) => {
        if (removed) return;
        node.position.set(x, y, z);
        node.computeWorldMatrix(true);
        body.disablePreStep = false;
        snapping = 3;
      },
      remove: () => {
        if (removed) return;
        removed = true;
        body.dispose();
        this.movers = this.movers.filter(b => b !== body);
      },
    };
  }
  private movers: PhysicsBody[] = [];

  /**
   * First hit along a segment against the given groups, or null. The returned
   * result is reused by the next call: copy what you keep.
   */
  raycast(from: Vector3, to: Vector3, collideWith: number) {
    _from.copyFrom(from);
    _to.copyFrom(to);
    this.hit.reset(_from, _to);
    this.plugin.raycast(_from, _to, this.hit, { collideWith, membership: ~0 });
    return this.hit.hasHit ? this.hit : null;
  }

  /** Is the straight line between two points free of terrain and solid architecture? */
  clearLine(from: Vector3, to: Vector3) {
    return !this.raycast(from, to, GROUP.terrain | GROUP.solid);
  }

  dispose() {
    for (const b of this.movers) b.dispose();
    this.movers = [];
    for (const b of this.bodies) b.dispose();
    for (const s of this.shapes) s.dispose();
    for (const n of this.nodes) n.dispose();
    this.bodies = [];
    this.shapes = [];
    this.nodes = [];
    this.scene.disablePhysicsEngine();
  }
}
