// ThirdPersonCamera: follows the hero over the shoulder.
//
// Two views (V switches): "explore" sits behind and a little above, the hero
// turns to face where he runs; "shoulder" comes in close over the right
// shoulder and the hero faces where the camera looks (strafing, backing up).
// The camera never passes through terrain or architecture: a fan of rays from
// the pivot finds the nearest obstruction and the boom shortens at once, then
// lengthens again slowly. Sprinting widens the field of view (65 to 75
// degrees) unless reduced motion is on, which also removes every sway.

import type { Scene } from "@babylonjs/core/scene";
import { TargetCamera } from "@babylonjs/core/Cameras/targetCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { GROUP, type PhysicsManager } from "../physics/physics-manager.ts";
import type { TerrainField } from "../environment/terrain-field.ts";

export type CameraMode = "explore" | "shoulder";

export const CAMERA = {
  fov: 65,
  sprintFov: 75,
  distance: 4,
  targetHeight: 1.5,
  crouchTargetHeight: 1.05,
  shoulderDistance: 2.3,
  shoulderOffset: 0.55,
  minPitch: -0.95,
  maxPitch: 1.05,
  near: 0.1,
  far: 2400,
} as const;

const DEG = Math.PI / 180;
const _pivot = new Vector3();
const _dir = new Vector3();
const _right = new Vector3();
const _up = new Vector3();
const _want = new Vector3();
const _from = new Vector3();
const _to = new Vector3();
const _look = new Vector3();

const damp = (value: number, target: number, halfLife: number, dt: number) => target + (value - target) * Math.pow(0.5, dt / Math.max(1e-4, halfLife));

export class ThirdPersonCamera {
  readonly camera: TargetCamera;
  /** Yaw: 0 looks along +Z; positive turns toward +X. */
  yaw = 0;
  /** Pitch: positive looks down at the hero from above. */
  pitch = 0.32;
  mode: CameraMode = "explore";
  /** Player's preferred boom length (2.5-6 m, from settings and the wheel). */
  distance: number = CAMERA.distance;
  reducedMotion = false;
  private physics: PhysicsManager;
  private field: TerrainField;
  private waterLevel: number;
  private pivot = new Vector3();
  private boom: number = CAMERA.distance;
  private offset = 0;
  private fov: number = CAMERA.fov * DEG;
  private primed = false;
  private height: number = CAMERA.targetHeight;
  /** Recent hard landing: a small dip of the view. */
  private dip = 0;

  constructor(scene: Scene, physics: PhysicsManager, field: TerrainField, waterLevel: number) {
    this.camera = new TargetCamera("follow-camera", new Vector3(0, 10, -10), scene);
    this.camera.minZ = CAMERA.near;
    this.camera.maxZ = CAMERA.far;
    this.camera.fov = this.fov;
    this.physics = physics;
    this.field = field;
    this.waterLevel = waterLevel;
  }

  look(dx: number, dy: number) {
    this.yaw += dx;
    this.pitch = Math.max(CAMERA.minPitch, Math.min(CAMERA.maxPitch, this.pitch + dy));
  }

  zoom(steps: number) {
    this.distance = Math.max(2.5, Math.min(6, this.distance + steps * 0.4));
  }

  toggleMode() {
    this.mode = this.mode === "explore" ? "shoulder" : "explore";
    return this.mode;
  }

  /** A landing's jolt (0-1). */
  jolt(strength: number) {
    if (!this.reducedMotion) this.dip = Math.max(this.dip, strength);
  }

  /** Forward on the ground plane (for camera-relative movement). */
  forward(out: Vector3) {
    return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  snap() {
    this.primed = false;
  }

  update(dt: number, feet: Vector3, crouched: boolean, sprinting: boolean, speed: number) {
    const shoulder = this.mode === "shoulder";
    this.height = damp(this.height, crouched ? CAMERA.crouchTargetHeight : CAMERA.targetHeight, 0.12, dt);
    _pivot.set(feet.x, feet.y + this.height, feet.z);
    if (!this.primed) {
      this.pivot.copyFrom(_pivot);
      this.boom = shoulder ? CAMERA.shoulderDistance : this.distance;
      this.primed = true;
    }
    // Horizontal follow is tight; vertical lags a little so jumps and steps read as motion.
    const tight = this.reducedMotion ? 0.02 : 0.035;
    this.pivot.x = damp(this.pivot.x, _pivot.x, tight, dt);
    this.pivot.z = damp(this.pivot.z, _pivot.z, tight, dt);
    this.pivot.y = damp(this.pivot.y, _pivot.y, this.reducedMotion ? 0.03 : 0.09, dt);
    this.dip = damp(this.dip, 0, 0.12, dt);
    const pivotY = this.pivot.y - this.dip * 0.18;

    // Boom direction: from the pivot back toward the camera.
    const cp = Math.cos(this.pitch);
    _dir.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    _right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.offset = damp(this.offset, shoulder ? CAMERA.shoulderOffset : 0.18, 0.12, dt);
    const wanted = shoulder ? Math.min(CAMERA.shoulderDistance, this.distance) : this.distance;
    // Pull in a little when looking up from below, so the sky shot keeps the hero in frame.
    const lowAngle = this.pitch < 0 ? 1 + this.pitch * 0.45 : 1;
    const length = wanted * lowAngle;

    // Collision: rays from the pivot (shifted to the shoulder) to the camera and to four points around it.
    _from.set(this.pivot.x + _right.x * this.offset, pivotY, this.pivot.z + _right.z * this.offset);
    let allowed = length;
    _up.set(0, 1, 0);
    const probe = (ox: number, oy: number) => {
      _to.set(_from.x + _dir.x * length + _right.x * ox, _from.y + _dir.y * length + oy, _from.z + _dir.z * length + _right.z * ox);
      const hit = this.physics.raycast(_from, _to, GROUP.terrain | GROUP.solid);
      if (hit) {
        const d = Vector3.Distance(_from, hit.hitPointWorld);
        allowed = Math.min(allowed, Math.max(0.35, d - 0.3));
      }
    };
    probe(0, 0);
    probe(0.25, 0);
    probe(-0.25, 0);
    probe(0, 0.2);
    probe(0, -0.2);
    // Shorten at once, lengthen slowly.
    this.boom = allowed < this.boom ? allowed : damp(this.boom, allowed, 0.35, dt);
    _want.set(_from.x + _dir.x * this.boom, _from.y + _dir.y * this.boom, _from.z + _dir.z * this.boom);
    // Never below the ground or the sea surface.
    const ground = this.field.heightAt(_want.x, _want.z);
    _want.y = Math.max(_want.y, ground + 0.35, this.waterLevel + 0.25);
    this.camera.position.copyFrom(_want);
    // Look past the pivot so the hero sits slightly low in the frame.
    _look.set(_from.x - _dir.x * 6, _from.y - _dir.y * 6 + 0.25, _from.z - _dir.z * 6);
    this.camera.setTarget(_look);

    const sprintFov = !this.reducedMotion && sprinting && speed > 5 ? CAMERA.sprintFov : CAMERA.fov;
    this.fov = damp(this.fov, sprintFov * DEG, sprinting ? 0.35 : 0.25, dt);
    this.camera.fov = this.fov;
  }

  dispose() {
    this.camera.dispose();
  }
}
