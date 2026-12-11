// The player's combat state machine: pure rules, no Babylon.
//
//   idle / locomotion -> windup -> attack -> recovery -> (next in the chain | idle)
//   block (held), dodge (a roll with invulnerable frames), hit, defeated
//
// The Babylon side feeds it input once per fixed step and carries out what it
// says: which clip to play, whether the strike window is open, how the body
// may move, and what a blow did. Damage is never per frame: each swing has an
// id, and the hit detection applies a swing to a target once. Blocking needs
// the shield raised, the blow from the front and stamina to absorb it;
// dodging needs stamina and is invulnerable only inside its window.

import { DODGE, GUARD, HURT, PLAYER_CHAIN, type MoveDef } from "./moves.ts";

export type CombatState = "idle" | "locomotion" | "windup" | "attack" | "recovery" | "block" | "dodge" | "hit" | "defeated";

export const COMBAT_STATES: readonly CombatState[] = ["idle", "locomotion", "windup", "attack", "recovery", "block", "dodge", "hit", "defeated"];

export type CombatInput = {
  /** Attack pressed since the last step. */
  attack: boolean;
  /** Shield held. */
  block: boolean;
  /** Dodge pressed since the last step. */
  dodge: boolean;
  /** Wanted movement (world, unit length or zero) and the hero's facing (radians, 0 = +z). */
  dirX: number;
  dirZ: number;
  facing: number;
  /** Stamina left (0-1, the player controller's bar). */
  stamina: number;
};

export type CombatEvent =
  | { type: "attack"; move: MoveDef; index: number; swing: number }
  | { type: "strike-open"; move: MoveDef; swing: number }
  | { type: "strike-close"; swing: number }
  | { type: "dodge"; dirX: number; dirZ: number }
  | { type: "guard"; up: boolean }
  | { type: "blocked"; damage: number; parry: boolean }
  | { type: "guard-broken" }
  | { type: "hurt"; damage: number; heavy: boolean }
  | { type: "dodged" }
  | { type: "defeated" };

export type IncomingHit = { damage: number; /** Where the blow comes from (radians, world yaw from the hero to the attacker). */ fromYaw: number; heavy?: boolean; unblockable?: boolean };
export type HitOutcome = "dodged" | "parried" | "blocked" | "guard-broken" | "hurt" | "defeated" | "ignored";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class PlayerCombat {
  state: CombatState = "idle";
  health: number;
  readonly maxHealth: number;
  /** Seconds in the current state. */
  t = 0;
  move: MoveDef | null = null;
  chain = 0;
  swing = 0;
  /** A strike is live (the hit detection applies `swing` once per target). */
  striking = false;
  private queued = false;
  private sinceChain = 9;
  private dodgeDir = { x: 0, z: 1 };
  private dodgeCooldown = 0;
  private invulnerable = 0;
  private guardT = 0;
  private hurtSeconds = 0;
  /** Stamina spent since the last `takeSpent()` (the controller takes it off its bar). */
  spent = 0;

  takeSpent() {
    const s = this.spent;
    this.spent = 0;
    return s;
  }
  /** Events since the last `take()` (update and receive both add to it). */
  readonly events: CombatEvent[] = [];

  /** The events so far, and clear them. */
  take(): CombatEvent[] {
    return this.events.splice(0);
  }
  /** Damage taken is scaled by this (difficulty). */
  damageScale = 1;

  constructor(maxHealth = 100, health = maxHealth) {
    this.maxHealth = maxHealth;
    this.health = Math.max(1, Math.min(maxHealth, health));
  }

  get busy() {
    return this.state === "windup" || this.state === "attack" || this.state === "recovery" || this.state === "dodge" || this.state === "hit" || this.state === "defeated";
  }

  /** The body may not walk (an attack or a hit roots him; the dodge moves him itself). */
  get rooted() {
    return this.state === "windup" || this.state === "attack" || this.state === "hit" || this.state === "defeated";
  }

  get guarding() {
    return this.state === "block";
  }

  /** Invulnerable frames: the roll's window, and a moment after a hit. */
  get iframes() {
    return (this.state === "dodge" && this.t >= DODGE.iframes[0] && this.t <= DODGE.iframes[1]) || this.invulnerable > 0;
  }

  /** The move's clip time now (for the animation). */
  get clipTime() {
    return this.move ? this.move.from + this.t * this.move.rate : 0;
  }

  /** Speed (m/s) and direction the controller should move the body this step, or null to leave it to the player. */
  motion(): { speed: number; x: number; z: number } | null {
    if (this.state === "dodge") {
      const k = Math.min(1, this.t / DODGE.seconds);
      return { speed: DODGE.speed + (DODGE.endSpeed - DODGE.speed) * k * k, x: this.dodgeDir.x, z: this.dodgeDir.z };
    }
    return null;
  }

  private enter(state: CombatState) {
    if (this.state === "attack" && this.striking) {
      this.striking = false;
      this.events.push({ type: "strike-close", swing: this.swing });
    }
    if (this.state === "block" && state !== "block") this.events.push({ type: "guard", up: false });
    this.state = state;
    this.t = 0;
  }

  private startMove(index: number, stamina: number) {
    const move = PLAYER_CHAIN[index];
    if (stamina < move.stamina * 0.5) return false;
    this.spent += move.stamina;
    this.move = move;
    this.chain = index;
    this.swing++;
    this.queued = false;
    this.enter("windup");
    this.events.push({ type: "attack", move, index, swing: this.swing });
    return true;
  }

  update(dt: number, input: CombatInput) {
    this.facingYaw = input.facing;
    this.t += dt;
    this.sinceChain += dt;
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    if (this.state === "defeated") return this.events;
    if (input.attack && (this.state === "windup" || this.state === "attack" || this.state === "recovery")) this.queued = true;

    // Dodge: from rest, movement, the shield or an attack's recovery.
    const canDodge = (this.state === "idle" || this.state === "locomotion" || this.state === "block" || this.state === "recovery") && this.dodgeCooldown <= 0;
    if (input.dodge && canDodge && input.stamina >= DODGE.stamina * 0.5) {
      const len = Math.hypot(input.dirX, input.dirZ);
      // No direction held: step back, away from what is in front.
      this.dodgeDir = len > 0.1 ? { x: input.dirX / len, z: input.dirZ / len } : { x: -Math.sin(input.facing), z: -Math.cos(input.facing) };
      this.spent += DODGE.stamina;
      this.move = null;
      this.queued = false;
      this.enter("dodge");
      this.events.push({ type: "dodge", dirX: this.dodgeDir.x, dirZ: this.dodgeDir.z });
      return this.events;
    }

    switch (this.state) {
      case "idle":
      case "locomotion": {
        if (input.attack) {
          const next = this.sinceChain < 0.55 ? (this.chain + 1) % PLAYER_CHAIN.length : 0;
          if (this.startMove(next, input.stamina)) break;
        }
        if (input.block && input.stamina > 0.02) {
          this.enter("block");
          this.guardT = 0;
          this.events.push({ type: "guard", up: true });
          break;
        }
        const moving = Math.hypot(input.dirX, input.dirZ) > 0.1;
        if (moving !== (this.state === "locomotion")) this.state = moving ? "locomotion" : "idle";
        break;
      }
      case "windup":
      case "attack": {
        const m = this.move!;
        const ct = this.clipTime;
        if (this.state === "windup" && ct >= m.active[0]) {
          this.state = "attack";
          this.striking = true;
          this.events.push({ type: "strike-open", move: m, swing: this.swing });
        }
        if (this.state === "attack" && ct > m.active[1]) {
          this.striking = false;
          this.events.push({ type: "strike-close", swing: this.swing });
          this.state = "recovery";
        }
        break;
      }
      case "recovery": {
        const m = this.move!;
        const ct = this.clipTime;
        if (this.queued && ct >= m.comboFrom && this.chain < PLAYER_CHAIN.length - 1) {
          this.sinceChain = 0;
          this.startMove(this.chain + 1, input.stamina);
          break;
        }
        // The move's tail, then a short settle in which a new attack restarts the chain.
        if (ct >= m.to) {
          this.sinceChain = 0;
          const last = this.chain;
          this.move = null;
          this.enter("idle");
          this.chain = last;
          if (this.queued && last < PLAYER_CHAIN.length - 1) this.startMove(last + 1, input.stamina);
          this.queued = false;
        }
        break;
      }
      case "block":
        this.guardT += dt;
        if (!input.block || input.stamina <= 0.005) this.enter("idle");
        else if (input.attack) {
          // A strike straight out of the guard.
          this.enter("idle");
          this.startMove(0, input.stamina);
        }
        break;
      case "dodge":
        if (this.t >= DODGE.seconds) {
          this.dodgeCooldown = DODGE.cooldown;
          this.enter("idle");
        }
        break;
      case "hit":
        if (this.t >= this.hurtSeconds) this.enter("idle");
        break;
    }
    return this.events;
  }

  /** A blow arrives. The outcome says what happened; health and state change here. */
  receive(hit: IncomingHit, stamina: number): HitOutcome {
    if (this.state === "defeated") return "ignored";
    if (this.state === "dodge" && this.iframes) {
      this.events.push({ type: "dodged" });
      return "dodged";
    }
    if (this.invulnerable > 0) return "ignored";
    const facing = this.facingYaw;
    const front = Math.abs(wrap(hit.fromYaw - facing)) <= ((GUARD.arc / 2) * Math.PI) / 180;
    if (this.state === "block" && front && !hit.unblockable && this.guardT >= GUARD.raiseSeconds * 0.6) {
      const parry = this.guardT <= GUARD.raiseSeconds + GUARD.parrySeconds;
      const cost = parry ? 0 : hit.damage * GUARD.costPerDamage * (hit.heavy ? 1.5 : 1);
      if (cost <= stamina) {
        this.spent += cost;
        this.events.push({ type: "blocked", damage: hit.damage, parry });
        return parry ? "parried" : "blocked";
      }
      // Not enough left to hold it: the guard breaks and half the blow goes through.
      this.spent += stamina;
      this.applyDamage(hit.damage * 0.5);
      if (this.health <= 0) return this.defeat();
      this.events.push({ type: "guard-broken" });
      this.move = null;
      this.enter("hit");
      this.hurtSeconds = HURT.guardBreak.seconds;
      this.invulnerable = HURT.invulnerable;
      return "guard-broken";
    }
    this.applyDamage(hit.damage);
    if (this.health <= 0) return this.defeat();
    this.events.push({ type: "hurt", damage: hit.damage, heavy: !!hit.heavy });
    this.move = null;
    this.queued = false;
    this.enter("hit");
    this.hurtSeconds = hit.heavy ? HURT.heavy.seconds : HURT.light.seconds;
    this.invulnerable = HURT.invulnerable;
    return "hurt";
  }

  /** The facing the last input reported (the guard's front). */
  facingYaw = 0;

  private applyDamage(d: number) {
    this.health = Math.max(0, this.health - Math.round(d * this.damageScale));
  }

  private defeat(): HitOutcome {
    this.move = null;
    this.enter("defeated");
    this.events.push({ type: "defeated" });
    return "defeated";
  }

  heal(amount: number) {
    if (this.state !== "defeated") this.health = Math.min(this.maxHealth, this.health + amount);
  }

  reset(health = this.maxHealth) {
    this.health = health;
    this.move = null;
    this.chain = 0;
    this.queued = false;
    this.striking = false;
    this.invulnerable = 0;
    this.state = "idle";
    this.t = 0;
  }
}
