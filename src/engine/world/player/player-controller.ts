// PlayerController: the hero's body in the physics world, on the fixed clock.
//
// A Havok character controller (a 1.8 m capsule, 0.35 m radius) walks the
// terrain and architecture: slopes up to 45 degrees, steps up to 0.32 m. Speeds
// follow the brief (walk 2, run 4.5, sprint 6.5 m/s); the sprint costs stamina.
// A jump is about 1.1 m high, with a 0.15 s input buffer and 0.12 s of coyote
// time, and never doubles. Crouching lowers the capsule to 1.2 m and only
// stands back up where there is headroom. The sea is a soft wall: past wading
// depth the hero is pushed back toward the last safe ground, and if he gets
// deeper or falls below the island he is brought back there.

import type { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { PhysicsCharacterController, CharacterSupportedState, type CharacterSurfaceInfo } from "@babylonjs/core/Physics/v2/characterController";
import { GROUP, GRAVITY, type PhysicsManager } from "../physics/physics-manager.ts";
import type { TerrainField } from "../environment/terrain-field.ts";

export const PLAYER = {
  height: 1.8,
  crouchHeight: 1.2,
  radius: 0.35,
  walk: 2,
  run: 4.5,
  sprint: 6.5,
  crouch: 1.5,
  /** Wading slows the stride. */
  wade: 2.2,
  jumpHeight: 1.1,
  jumpBuffer: 0.15,
  coyote: 0.12,
  maxSlopeDegrees: 45,
  stepHeight: 0.32,
  /** Stamina per second while sprinting, regained per second after a pause. */
  staminaDrain: 0.18,
  staminaRegen: 0.25,
  staminaDelay: 0.6,
  /** A sprint can restart only once stamina is back above this. */
  staminaRestart: 0.25,
  airControl: 0.35,
} as const;

/** What the player asks for this step. Directions are world-space, already camera-relative. */
export type MoveIntent = {
  x: number;
  z: number;
  /** 0-1 stick deflection (keyboard: 0 or 1). */
  magnitude: number;
  sprint: boolean;
  /** Shoulder camera: the hero faces the camera and strafes or backs up at walking pace. */
  strafe: boolean;
  facingYaw: number;
  /** Set by a controller: this exact ground speed (m/s) instead of walk/run/sprint (a roll, a guarded step). */
  speed?: number | null;
};

export type PlayerEvents = {
  onJump?: () => void;
  /** Landed after `airTime` seconds, falling at `speed` m/s. */
  onLand?: (airTime: number, speed: number) => void;
  onWaterPush?: () => void;
  onRecover?: (reason: "sea" | "fall") => void;
};

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);
const _desired = new Vector3();
const _vel = new Vector3();
const _gravity = new Vector3(0, -GRAVITY, 0);
const _fwd = new Vector3();
const _tmp = new Vector3();
const _c = new Vector3();
const _from = new Vector3();
const _to = new Vector3();

export class PlayerController {
  private cc: PhysicsCharacterController;
  private physics: PhysicsManager;
  private field: TerrainField;
  private waterLevel: number;
  private wadeDepth: number;
  private killHeight: number;
  events: PlayerEvents = {};

  /** Feet position at the previous and the current fixed step (render interpolates between them). */
  readonly previous = new Vector3();
  readonly current = new Vector3();
  readonly velocity = new Vector3();
  grounded = true;
  crouched = false;
  sprinting = false;
  stamina = 1;
  exhausted = false;

  /** Food or rest: stamina full again at once. */
  /** Spend stamina on an action (a swing, a roll, a blocked blow): the bar refills after the usual pause. */
  spendStamina(amount: number) {
    if (amount <= 0) return;
    this.stamina = Math.max(0, this.stamina - amount);
    this.sinceSprint = 0;
    if (this.stamina <= 0) this.exhausted = true;
  }

  restoreStamina() {
    this.stamina = 1;
    this.exhausted = false;
  }
  /** Seconds airborne in the current fall or jump (0 on the ground). */
  airTime = 0;
  /** Set on the step a jump starts (the render reads and clears it). */
  jumpStamp = 0;
  landStamp = 0;
  /** Water depth at the feet (0 on dry land). */
  depth = 0;
  /** The last position where the hero stood on dry, walkable ground. */
  readonly safe = new Vector3();
  private sinceSprint = 10;
  private jumpBuffered = 0;
  private coyote = 0;
  private jumping = false;
  private standRequested = false;
  private support: CharacterSurfaceInfo | null = null;
  private height: number = PLAYER.height;
  private lastFallSpeed = 0;
  /** Seconds the sea has been pushing (a recovery follows if it cannot get him out). */
  private seaTime = 0;
  /** Seconds since a teleport during which safe ground is not recorded: the first support checks after
   *  setPosition can still report the old contact, which made a mid-air spot over the sea "safe". */
  private settle = 0;

  constructor(scene: Scene, physics: PhysicsManager, field: TerrainField, spawn: Vector3, options: { waterLevel: number; wadeDepth: number; killHeight: number }) {
    this.physics = physics;
    this.field = field;
    this.waterLevel = options.waterLevel;
    this.wadeDepth = options.wadeDepth;
    this.killHeight = options.killHeight;
    const centre = spawn.add(new Vector3(0, PLAYER.height / 2, 0));
    this.cc = new PhysicsCharacterController(centre, { capsuleHeight: PLAYER.height, capsuleRadius: PLAYER.radius }, scene);
    this.cc.maxSlopeCosine = Math.cos((PLAYER.maxSlopeDegrees * Math.PI) / 180);
    this.cc.maxStepHeight = PLAYER.stepHeight;
    this.cc.keepDistance = 0.04;
    this.cc.maxCharacterSpeedForSolver = 12;
    this.cc.acceleration = 1;
    this.cc.maxAcceleration = 60;
    // The capsule is in the player group: the camera and line-of-sight rays never hit it.
    this.cc.shape.filterMembershipMask = GROUP.player;
    this.cc.shape.filterCollideMask = GROUP.terrain | GROUP.solid | GROUP.prop;
    this.current.copyFrom(spawn);
    this.previous.copyFrom(spawn);
    this.safe.copyFrom(spawn);
  }

  /** Queue a jump (kept for PLAYER.jumpBuffer seconds). */
  jump() {
    this.jumpBuffered = PLAYER.jumpBuffer;
  }

  /** Crouch, or stand if there is headroom (otherwise stand as soon as there is). */
  toggleCrouch() {
    if (!this.crouched) {
      this.setCrouch(true);
      this.standRequested = false;
    } else this.standRequested = true;
  }

  /** Stand up at the next chance (a sprint or a jump while crouched). */
  requestStand() {
    if (this.crouched) this.standRequested = true;
  }

  private setCrouch(on: boolean) {
    this.crouched = on;
    this.height = on ? PLAYER.crouchHeight : PLAYER.height;
    this.cc.setShapeOptions({ capsuleHeight: this.height, capsuleRadius: PLAYER.radius }, true);
    this.cc.shape.filterMembershipMask = GROUP.player;
    this.cc.shape.filterCollideMask = GROUP.terrain | GROUP.solid | GROUP.prop;
  }

  private headroom() {
    _from.copyFrom(this.current);
    _from.y += PLAYER.crouchHeight - 0.05;
    _to.copyFrom(_from);
    _to.y += PLAYER.height - PLAYER.crouchHeight + 0.12;
    return !this.physics.raycast(_from, _to, GROUP.terrain | GROUP.solid | GROUP.prop);
  }

  /** Put the hero down somewhere (a checkpoint, a recovery). */
  teleport(feet: Vector3) {
    this.cc.setPosition(feet.add(new Vector3(0, this.height / 2 + 0.05, 0)));
    this.cc.setVelocity(Vector3.Zero());
    this.current.copyFrom(feet);
    this.previous.copyFrom(feet);
    this.velocity.setAll(0);
    this.airTime = 0;
    this.jumping = false;
    this.seaTime = 0;
    this.settle = 0.5;
  }

  step(dt: number, intent: MoveIntent) {
    this.previous.copyFrom(this.current);
    const support = this.cc.checkSupport(dt, DOWN);
    this.support = support;
    this.settle = Math.max(0, this.settle - dt);
    const wasGrounded = this.grounded;
    this.grounded = support.supportedState === CharacterSupportedState.SUPPORTED;
    if (this.grounded) this.coyote = PLAYER.coyote;
    else this.coyote = Math.max(0, this.coyote - dt);
    this.jumpBuffered = Math.max(0, this.jumpBuffered - dt);

    if (this.crouched && this.standRequested && this.headroom()) {
      this.setCrouch(false);
      this.standRequested = false;
    }

    // Depth of water at the feet.
    const feetY = this.cc.getPosition().y - this.height / 2;
    this.depth = Math.max(0, this.waterLevel - feetY);
    const wading = this.depth > 0.35;

    // Speed for this step.
    const magnitude = Math.min(1, intent.magnitude);
    const moving = magnitude > 0.05;
    let along = 1;
    if (intent.strafe && moving) {
      // Facing the camera: forward runs, sideways and backwards walk.
      along = intent.x * Math.sin(intent.facingYaw) + intent.z * Math.cos(intent.facingYaw);
    }
    const wantsSprint = intent.sprint && moving && !this.crouched && !wading && along > 0.3;
    if (wantsSprint && this.crouched) this.requestStand();
    this.sprinting = wantsSprint && !this.exhausted && this.stamina > 0;
    let speed: number = PLAYER.run;
    if (this.sprinting) speed = PLAYER.sprint;
    else if (this.crouched) speed = PLAYER.crouch;
    else if (intent.strafe && along < 0.5) speed = PLAYER.walk;
    if (wading) speed = Math.min(speed, PLAYER.wade);
    speed *= magnitude <= 0.05 ? 0 : magnitude < 0.55 ? Math.max(PLAYER.walk / PLAYER.run, magnitude) : 1;
    if (magnitude > 0.05 && magnitude < 0.55 && !this.sprinting && !this.crouched) speed = Math.min(speed, PLAYER.walk);
    if (intent.speed !== undefined && intent.speed !== null) {
      speed = intent.speed;
      this.sprinting = false;
    }

    // Stamina.
    if (this.sprinting) {
      this.stamina = Math.max(0, this.stamina - PLAYER.staminaDrain * dt);
      this.sinceSprint = 0;
      if (this.stamina <= 0) this.exhausted = true;
    } else {
      this.sinceSprint += dt;
      if (this.sinceSprint > PLAYER.staminaDelay) this.stamina = Math.min(1, this.stamina + PLAYER.staminaRegen * dt);
      if (this.exhausted && this.stamina >= PLAYER.staminaRestart) this.exhausted = false;
    }

    _desired.set(intent.x, 0, intent.z);
    const len = _desired.length();
    if (len > 1e-4) _desired.scaleInPlace(speed / len);
    else _desired.setAll(0);

    // The sea pushes back toward the last safe ground once he is deeper than wading depth.
    if (this.depth > this.wadeDepth) {
      this.seaTime += dt;
      _tmp.set(this.safe.x - this.current.x, 0, this.safe.z - this.current.z);
      const d = _tmp.length();
      if (d > 1e-3) {
        const push = Math.min(1, (this.depth - this.wadeDepth) / 0.6);
        _tmp.scaleInPlace(1 / d);
        // Remove the seaward part of the input, add a current toward shore.
        const seaward = -(_desired.x * _tmp.x + _desired.z * _tmp.z);
        if (seaward > 0) _desired.addInPlace(_tmp.scale(seaward));
        _desired.addInPlace(_tmp.scale(1.5 + push * 2));
      }
      if (this.seaTime < dt * 1.5) this.events.onWaterPush?.();
      if (this.depth > this.wadeDepth + 0.9 || this.seaTime > 4) {
        this.recover("sea");
        return;
      }
    } else this.seaTime = 0;

    const current = this.cc.getVelocity();
    _fwd.set(Math.sin(intent.facingYaw), 0, Math.cos(intent.facingYaw));
    const canJump = this.jumpBuffered > 0 && (this.grounded || this.coyote > 0) && !this.jumping && this.depth < 0.9;
    if (canJump) {
      if (this.crouched) {
        // A jump from a crouch stands first (if there is room); it does not leave the ground.
        this.requestStand();
        this.jumpBuffered = 0;
      } else {
        this.jumpBuffered = 0;
        this.coyote = 0;
        this.jumping = true;
        const u = Math.sqrt(2 * GRAVITY * PLAYER.jumpHeight);
        _vel.copyFrom(current);
        // Keep the run's horizontal momentum (steered toward the input), replace the vertical.
        _vel.x += (_desired.x - _vel.x) * 0.6;
        _vel.z += (_desired.z - _vel.z) * 0.6;
        _vel.y = u;
        this.cc.setVelocity(_vel);
        this.cc.integrate(dt, support, _gravity);
        this.jumpStamp++;
        this.events.onJump?.();
        this.afterIntegrate(dt, wasGrounded);
        return;
      }
    }

    if (this.grounded && !this.jumping) {
      const out = this.cc.calculateMovement(dt, _fwd, support.averageSurfaceNormal, current, support.averageSurfaceVelocity, _desired, UP);
      out.subtractInPlace(support.averageSurfaceVelocity);
      if (out.dot(UP) > 1e-3) {
        // Moving up a slope: keep the horizontal speed the player asked for.
        const velLen = out.length();
        out.normalizeFromLength(velLen);
        const horizLen = velLen / Math.max(0.3, support.averageSurfaceNormal.dot(UP));
        Vector3.CrossToRef(support.averageSurfaceNormal, out, _c);
        Vector3.CrossToRef(_c, UP, out);
        out.scaleInPlace(horizLen);
      }
      out.addInPlace(support.averageSurfaceVelocity);
      this.cc.setVelocity(out);
    } else {
      // In the air: limited steering, gravity.
      _vel.copyFrom(current);
      const k = Math.min(1, PLAYER.airControl * dt * 6);
      _vel.x += (_desired.x - _vel.x) * k;
      _vel.z += (_desired.z - _vel.z) * k;
      _vel.y -= GRAVITY * dt;
      this.cc.setVelocity(_vel);
    }
    this.cc.integrate(dt, support, _gravity);
    this.afterIntegrate(dt, wasGrounded);
  }

  private afterIntegrate(dt: number, wasGrounded: boolean) {
    const p = this.cc.getPosition();
    this.current.set(p.x, p.y - this.height / 2, p.z);
    const v = this.cc.getVelocity();
    this.velocity.copyFrom(v);
    if (!this.grounded) {
      this.airTime += dt;
      this.lastFallSpeed = Math.max(this.lastFallSpeed, -v.y);
    }
    if (this.jumping && v.y <= 0 && this.grounded) this.jumping = false;
    if (this.grounded && !wasGrounded) {
      if (this.airTime > 0.22) {
        this.landStamp++;
        this.events.onLand?.(this.airTime, this.lastFallSpeed);
      }
      this.airTime = 0;
      this.lastFallSpeed = 0;
      this.jumping = false;
    }
    if (this.grounded) {
      this.airTime = 0;
      // Remember dry, walkable ground well inside the island for recoveries.
      const n = this.support?.averageSurfaceNormal;
      if (this.settle === 0 && this.depth <= 0.05 && n && n.y > 0.8 && this.field.contains(this.current.x, this.current.z)) this.safe.copyFrom(this.current);
    }
    if (this.current.y < this.killHeight) this.recover("fall");
  }

  private recover(reason: "sea" | "fall") {
    this.teleport(this.safe);
    this.events.onRecover?.(reason);
  }

  /** Interpolated feet position for rendering (alpha from the fixed clock). */
  interpolate(alpha: number, out: Vector3) {
    return Vector3.LerpToRef(this.previous, this.current, alpha, out);
  }

  dispose() {
    this.cc.dispose();
  }
}
