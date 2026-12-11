// Combat in the world: the rules (systems/combat) carried out on the hero,
// the enemies and the camera.
//
//   HeroCombat   the player's state machine fed from input each fixed step;
//                it roots, lunges or rolls the body, poses the hero from the
//                combat clips, and applies each swing once per target while
//                the strike window (measured from the clip) is open.
//   Foe          an enemy: an actor, a brain, health, bronze, a telegraph.
//   Encounter    a fight: foes, the attack tokens (never more than one or two
//                swinging at once), a protected crewman, a boss framework.
//
// Feedback is restrained: a swish, a clang or a thud, a burst of sparks, a
// 60 ms hit-stop, a small camera dip (none in reduced motion), the enemy's
// blade brightening while it winds up, a red glow for a blow that cannot be
// blocked.

import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { WorldRuntime } from "../engine/world/core/world-runtime.ts";
import type { MoveIntent } from "../engine/world/player/player-controller.ts";
import { PlayerCombat, type HitOutcome, type IncomingHit } from "../systems/combat/player-combat.ts";
import { DODGE, ENEMY_MOVES, GUARD, HURT, type EnemyMoveId, type MoveDef } from "../systems/combat/moves.ts";
import { EnemyBrain, TUNING, type BrainTuning, type Difficulty, POISE_SCALE } from "../systems/combat/enemy-brain.ts";
import { BossEncounter, type BossDef } from "../systems/combat/boss.ts";
import type { Actor } from "./actors.ts";
import type { CampaignAudio } from "./audio.ts";
import type { CampaignStore } from "./campaign-store.ts";
import type { CombatFx } from "./fx.ts";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const approach = (v: number, target: number, rate: number, dt: number) => (v < target ? Math.min(target, v + rate * dt) : Math.max(target, v - rate * dt));

/** Is `target` inside the reach and arc of a blow from `from` facing `yaw`? */
export function inStrike(from: { x: number; y: number; z: number }, yaw: number, target: { x: number; y: number; z: number }, move: Pick<MoveDef, "reach" | "arc">, radius = 0.35) {
  const dx = target.x - from.x, dz = target.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d > move.reach + radius || Math.abs(target.y - from.y) > 1.6) return false;
  if (d < 0.5) return true;
  return Math.abs(wrap(Math.atan2(dx, dz) - yaw)) <= ((move.arc / 2) * Math.PI) / 180 + Math.atan2(radius, d);
}

export type Shared = { rt: WorldRuntime; audio: CampaignAudio; store: CampaignStore; fx: CombatFx; still: () => boolean };

// ---------------------------------------------------------------- the enemy

export type FoeOptions = {
  actor: Actor;
  name: string;
  health: number;
  moves: Partial<Record<EnemyMoveId, number>>;
  difficulty: Difficulty;
  blade: TransformNode | null;
  home: { x: number; z: number };
  patrol?: { x: number; z: number }[];
  seed: number;
  boss?: BossDef;
  /** Its footing (EnemyBrain poise, before the difficulty's scale) and whether its swings are armoured. */
  poise?: number;
  armoured?: boolean;
  /** Seconds it cannot be staggered again after a stagger. */
  steady?: number;
};

export class Foe {
  readonly actor: Actor;
  readonly name: string;
  readonly brain: EnemyBrain;
  readonly maxHealth: number;
  health: number;
  readonly boss: BossEncounter | null;
  private tuning: BrainTuning;
  private baseTuning: BrainTuning;
  private blade: TransformNode | null;
  private glow: PBRMaterial[] = [];
  /** The target this foe is after (the player, or the crewman it was sent for). */
  target: "player" | "ward" = "player";
  token = false;
  private moveT = 0;
  private windupHold = 0;
  private struck = false;
  private hurtClip: string = HURT.light.clip;
  private deadT = 0;
  private lastState = "";
  private speedScale = 1;
  /** Seconds since the player last hit this foe or it swung (the health bar shows). */
  engagedAt = -99;
  /** Waiting for its fight (or fallen and cleared away): not a target, not counted. */
  dormant = false;
  private lastMove: EnemyMoveId | null = null;

  constructor(o: FoeOptions) {
    this.actor = o.actor;
    this.name = o.name;
    this.maxHealth = o.health;
    this.health = o.health;
    this.baseTuning = TUNING[o.difficulty];
    this.tuning = { ...this.baseTuning };
    let s = o.seed >>> 0 || 1;
    const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    this.brain = new EnemyBrain({ tuning: this.tuning, home: o.home, patrol: o.patrol ?? [], moves: o.moves, random, poise: (o.poise ?? 0) * POISE_SCALE[o.difficulty], armoured: o.armoured, steady: o.steady });
    this.boss = o.boss ? new BossEncounter(o.boss) : null;
    this.blade = o.blade;
    // The blade's own material, so its glow is its own.
    if (o.blade) {
      for (const m of o.blade.getChildMeshes(false) as Mesh[]) {
        if (!m.name.endsWith("-blade") || !m.material) continue;
        const own = (m.material as PBRMaterial).clone(`${m.name}-glow`) as PBRMaterial;
        m.material = own;
        this.glow.push(own);
      }
    }
  }

  get alive() {
    return this.health > 0;
  }

  get pos() {
    return this.actor.pos;
  }

  /** A boss phase changes the brain's moves, telegraphs and pace. */
  setPhase(moves: Partial<Record<EnemyMoveId, number>>, telegraph: number, speed: number) {
    this.brain.setMoves(moves);
    this.tuning.telegraph = this.baseTuning.telegraph * telegraph;
    this.speedScale = speed;
  }

  /** The current move, if swinging. */
  get move(): MoveDef | null {
    return this.brain.move ? ENEMY_MOVES[this.brain.move] : null;
  }

  /** A blow from the player. Returns the damage dealt. */
  takeHit(damage: number, heavy: boolean, now: number) {
    if (!this.alive) return 0;
    let dealt = damage;
    if (this.boss) {
      dealt = this.boss.damage(damage);
      this.health = this.boss.health;
    } else this.health = Math.max(0, this.health - damage);
    this.engagedAt = now;
    // It flinches only when its footing breaks (or the blow is heavy enough): no endless stun-lock.
    const staggered = this.brain.hurt(heavy, this.health / this.maxHealth, dealt);
    if (staggered) this.hurtClip = heavy ? HURT.heavy.clip : HURT.light.clip;
    if (!this.alive) {
      this.actor.stop();
      this.deadT = 0;
    }
    return dealt;
  }

  /** Each frame: senses in, a command out, the body and the blade's glow. */
  update(dt: number, sense: { px: number; pz: number; visible: boolean; playerDown: boolean; playerAttacking: boolean; alerted: boolean }, now: number) {
    const a = this.actor;
    const cmd = this.brain.update({ dt, x: a.pos.x, z: a.pos.z, facing: a.yaw, px: sense.px, pz: sense.pz, visible: sense.visible, playerDown: sense.playerDown, playerAttacking: sense.playerAttacking, noise: null, token: this.token, health: this.health / this.maxHealth, alerted: sense.alerted });
    if (cmd.state !== this.lastState) {
      if (cmd.state === "prepare") {
        this.moveT = 0;
        this.struck = false;
        const m = this.move!;
        this.windupHold = m.from + (m.active[0] - m.from) * 0.55;
      }
      if (cmd.state === "attack") {
        this.moveT = 0;
        this.lastMove = this.brain.move;
      }
      // A boss is winded after its heaviest blows.
      if (cmd.state === "recover" && this.lastMove) this.boss?.moveFinished(this.lastMove);
      this.lastState = cmd.state;
    }
    // Moving.
    if (cmd.state === "attack") {
      // The lunge: a step forward over the blow.
      const m = this.move!;
      const yaw = a.yaw;
      const span = Math.max(0.2, (m.active[1] - this.windupHold) / m.rate);
      if (this.moveT < span) a.walkTo(a.pos.x + Math.sin(yaw) * 1.5, a.pos.y, a.pos.z + Math.cos(yaw) * 1.5, (m.lunge / span) * 1.2);
      else a.stop();
    } else if (cmd.goal && cmd.state !== "prepare" && cmd.state !== "staggered" && cmd.state !== "defeated" && cmd.state !== "recover") a.walkTo(cmd.goal.x, a.pos.y, cmd.goal.z, cmd.speed * this.speedScale);
    else a.stop();
    a.faceYaw = cmd.face ? Math.atan2(cmd.face.x - a.pos.x, cmd.face.z - a.pos.z) : null;
    // The body.
    const rig = a.rig;
    let glow = 0;
    const m = this.move;
    switch (cmd.state) {
      case "prepare": {
        this.moveT += dt;
        const tele = Math.max(0.1, this.tuning.telegraph);
        const k = Math.min(1, this.moveT / tele);
        rig.drive(m!.clip, m!.from + (this.windupHold - m!.from) * k, Math.min(1, this.moveT / 0.15));
        glow = k;
        break;
      }
      case "attack": {
        this.moveT += dt;
        const ct = this.windupHold + this.moveT * m!.rate;
        const tail = m!.to - ct;
        rig.drive(m!.clip, ct, tail < 0.15 ? Math.max(0, tail / 0.15) : 1);
        glow = ct < m!.active[1] ? 1 : 0;
        break;
      }
      case "staggered":
        rig.drive(this.hurtClip, this.brain.t, this.brain.t < 0.6 ? 1 : Math.max(0, 1 - (this.brain.t - 0.6) / 0.2));
        break;
      case "defeated":
        this.deadT += dt;
        rig.drive("death", Math.min(this.deadT, rig.clipDuration("death") - 0.02), 1);
        break;
      default:
        rig.drive(null);
    }
    rig.setStance(this.alive && cmd.state !== "staggered" ? "sword_idle" : null, 0.45, 0.65);
    // The telegraph: the blade warms; red for a blow that cannot be blocked.
    const unblockable = m?.unblockable;
    for (const mat of this.glow) {
      if (glow > 0.01) {
        const c = unblockable ? new Color3(1.6, 0.25, 0.12) : new Color3(1.3, 0.95, 0.55);
        mat.emissiveColor = c.scale(glow * (unblockable ? 1.6 : 0.9));
      } else mat.emissiveColor = Color3.Black();
    }
    if (cmd.state === "attack" && m) this.engagedAt = now;
    return cmd;
  }

  /** True once per swing, inside the strike window: the blow lands (if the target is there). */
  strikeNow(): MoveDef | null {
    if (this.brain.state !== "attack" || this.struck) return null;
    const m = this.move;
    if (!m) return null;
    const ct = this.windupHold + this.moveT * m.rate;
    if (ct < m.active[0] || ct > m.active[1]) return null;
    this.struck = true;
    return m;
  }

  /** The swing ended (for the boss's winded windows). */
  get justRecovered() {
    return this.brain.state === "recover" && this.brain.t < 0.05;
  }

  reset(x: number, y: number, z: number, yaw: number) {
    this.actor.setFixed(false);
    this.actor.setVisible(true);
    this.health = this.maxHealth;
    this.boss?.reset();
    this.brain.state = "idle";
    this.brain.move = null;
    this.token = false;
    this.lastState = "";
    this.actor.rig.drive(null);
    this.actor.teleport(x, y, z, yaw);
  }

  dispose() {
    for (const g of this.glow) g.dispose();
    this.actor.dispose();
  }
}

// ---------------------------------------------------------------- the hero

export class HeroCombat {
  readonly core: PlayerCombat;
  armed = false;
  private s: Shared;
  private attackQueued = false;
  private dodgeQueued = false;
  private hit = new Set<Foe>();
  private freeze = 0;
  private lockedFacing = 0;
  private poseW = 0;
  private stanceW = 0;
  private lastClip: string | null = null;
  /** Counters for tutorials and tests. */
  readonly counts = { attacks: 0, hits: 0, blocks: 0, parries: 0, dodges: 0, dodged: 0, hurt: 0 };
  /** The foes this hero can strike (the encounter's). */
  foes: Foe[] = [];
  /** Things a blow may also hit (none yet). */
  onDefeated: (() => void) | null = null;
  onBlocked: ((by: Foe | null, parry: boolean) => void) | null = null;
  private time = 0;

  constructor(s: Shared, health: number) {
    this.s = s;
    this.core = new PlayerCombat(100, health);
  }

  /** An action pressed: true when combat took it. */
  press(action: string) {
    if (this.core.state === "defeated") return action === "attack" || action === "dodge" || action === "block";
    if (action === "attack") {
      if (!this.armed) return false;
      this.attackQueued = true;
      return true;
    }
    if (action === "dodge") {
      this.dodgeQueued = true;
      return true;
    }
    return action === "block";
  }

  get attacking() {
    const st = this.core.state;
    return st === "windup" || st === "attack";
  }

  /** Each fixed step: the state machine, the body's movement, the hits. */
  steer(intent: MoveIntent, dt: number) {
    const rt = this.s.rt;
    const player = rt.player!;
    const core = this.core;
    intent.speed = null;
    if (this.freeze > 0) this.freeze -= dt;
    const step = this.freeze > 0 ? 0 : dt;
    const blockHeld = this.armed && !!rt.input?.held("block");
    core.update(step, {
      attack: this.attackQueued,
      block: blockHeld,
      dodge: this.dodgeQueued,
      dirX: intent.x * Math.min(1, intent.magnitude),
      dirZ: intent.z * Math.min(1, intent.magnitude),
      facing: rt.facing,
      stamina: player.stamina,
    });
    this.attackQueued = false;
    this.dodgeQueued = false;
    for (const e of core.take()) {
      switch (e.type) {
        case "attack": {
          this.hit.clear();
          this.counts.attacks++;
          // Soft lock: turn toward the nearest foe in front, within reach.
          const target = this.nearestFoe(3.6, 140);
          this.lockedFacing = target ? Math.atan2(target.pos.x - rt.feet.x, target.pos.z - rt.feet.z) : rt.facing;
          break;
        }
        case "strike-open":
          this.s.audio.swish(rt.feet, !!e.move.heavy);
          break;
        case "dodge":
          this.counts.dodges++;
          this.lockedFacing = Math.atan2(e.dirX, e.dirZ);
          this.s.audio.swish(rt.feet, true);
          break;
        default:
          break;
      }
    }
    player.spendStamina(core.takeSpent());
    // The body.
    const st = core.state;
    if (st === "windup" || st === "attack") {
      rt.facing = this.lockedFacing;
      const m = core.move!;
      const span = Math.max(0.1, (m.active[1] - m.from) / m.rate);
      const lunge = core.t < span ? m.lunge / span : 0;
      intent.x = Math.sin(this.lockedFacing);
      intent.z = Math.cos(this.lockedFacing);
      intent.magnitude = lunge > 0 ? 1 : 0;
      intent.speed = lunge;
      intent.sprint = false;
    } else if (st === "dodge") {
      const mo = core.motion()!;
      intent.x = mo.x;
      intent.z = mo.z;
      intent.magnitude = 1;
      intent.speed = mo.speed;
      intent.sprint = false;
      // A roll faces where it goes.
      rt.facing = this.lockedFacing;
    } else if (st === "hit" || st === "defeated") {
      intent.magnitude = 0;
      intent.x = intent.z = 0;
      intent.speed = 0;
    } else if (st === "block") {
      intent.sprint = false;
      if (intent.magnitude > 0.05) intent.speed = GUARD.moveSpeed;
      // The shield faces the nearest threat.
      const t = this.nearestFoe(6, 360);
      if (t) rt.facing = Math.atan2(t.pos.x - rt.feet.x, t.pos.z - rt.feet.z);
    } else if (st === "recovery") {
      intent.sprint = false;
      if (intent.magnitude > 0.05) intent.speed = 1.6;
    }
    // Hits: each swing reaches each foe once, inside the clip's strike window.
    if (core.striking && core.move) {
      const m = core.move;
      for (const f of this.foes) {
        if (!f.alive || f.dormant || this.hit.has(f)) continue;
        if (!inStrike(rt.feet, rt.facing, f.pos, m)) continue;
        this.hit.add(f);
        this.land(f, m);
      }
    }
  }

  private land(f: Foe, m: MoveDef) {
    const rt = this.s.rt;
    const dealt = f.takeHit(m.damage, !!m.heavy, this.time);
    this.counts.hits++;
    const at = new Vector3((rt.feet.x + f.pos.x) / 2, f.pos.y + 1.2, (rt.feet.z + f.pos.z) / 2);
    this.s.fx.spark(at, !!m.heavy);
    this.s.audio.thud(at, m.heavy ? 1.2 : 0.9);
    this.s.audio.play("target-hit", { level: 0.55, at, rate: m.heavy ? 0.85 : 1 });
    // Hit-stop and a small dip of the camera (reduced motion: neither shakes).
    this.freeze = this.s.still() ? 0.03 : m.heavy ? 0.09 : 0.06;
    rt.cam?.jolt(m.heavy ? 0.06 : 0.035);
    if (!f.alive) this.s.fx.puff(f.pos, 1.2);
    void dealt;
  }

  /** The nearest living foe within `range` and `arc` degrees of the facing. */
  nearestFoe(range: number, arc: number) {
    const rt = this.s.rt;
    let best: Foe | null = null;
    let bestD = range;
    for (const f of this.foes) {
      if (!f.alive || f.dormant) continue;
      const dx = f.pos.x - rt.feet.x, dz = f.pos.z - rt.feet.z;
      const d = Math.hypot(dx, dz);
      if (d > bestD) continue;
      if (arc < 360 && Math.abs(wrap(Math.atan2(dx, dz) - rt.facing)) > ((arc / 2) * Math.PI) / 180) continue;
      best = f;
      bestD = d;
    }
    return best;
  }

  /** A blow from a foe (or anything at `from`). */
  receive(hit: Omit<IncomingHit, "fromYaw">, from: { x: number; y: number; z: number }, by: Foe | null): HitOutcome {
    const rt = this.s.rt;
    const player = rt.player!;
    const fromYaw = Math.atan2(from.x - rt.feet.x, from.z - rt.feet.z);
    const outcome = this.core.receive({ ...hit, fromYaw }, player.stamina);
    player.spendStamina(this.core.takeSpent());
    const at = new Vector3(rt.feet.x, rt.feet.y + 1.2, rt.feet.z);
    switch (outcome) {
      case "parried":
        this.counts.parries++;
        this.counts.blocks++;
        this.s.audio.clang(at, 1.2);
        this.s.fx.spark(at.add(new Vector3(Math.sin(fromYaw) * 0.5, 0, Math.cos(fromYaw) * 0.5)), true);
        by?.brain.parried();
        this.onBlocked?.(by, true);
        break;
      case "blocked":
        this.counts.blocks++;
        this.s.audio.clang(at, 0.8);
        this.s.audio.thud(at, 0.6);
        this.s.fx.spark(at.add(new Vector3(Math.sin(fromYaw) * 0.5, 0, Math.cos(fromYaw) * 0.5)));
        rt.cam?.jolt(0.02);
        this.onBlocked?.(by, false);
        break;
      case "dodged":
        this.counts.dodged++;
        break;
      case "guard-broken":
      case "hurt":
        this.counts.hurt++;
        this.heavyHurt = !!hit.heavy || outcome === "guard-broken";
        this.s.audio.play("damage", { level: 0.7 });
        this.s.audio.thud(at, 1);
        rt.cam?.jolt(hit.heavy ? 0.08 : 0.05);
        this.s.store.set({ hurtAt: Date.now() });
        break;
      case "defeated":
        this.s.audio.play("damage", { level: 0.8, rate: 0.8 });
        this.s.store.set({ hurtAt: Date.now() });
        this.onDefeated?.();
        break;
      default:
        break;
    }
    this.s.store.set({ health: this.core.health });
    return outcome;
  }

  /** Each frame: pose the hero from the state. */
  frame(dt: number) {
    this.time += dt;
    const hero = this.s.rt.hero;
    if (!hero) return;
    const core = this.core;
    const st = core.state;
    let clip: string | null = null;
    let time = 0;
    let target = 0;
    if ((st === "windup" || st === "attack" || st === "recovery") && core.move) {
      const m = core.move;
      clip = m.clip;
      time = core.clipTime;
      target = st === "recovery" && m.to - time < 0.16 ? Math.max(0, (m.to - time) / 0.16) : 1;
    } else if (st === "dodge") {
      clip = DODGE.clip;
      time = DODGE.from + core.t * DODGE.rate;
      target = core.t > DODGE.seconds - 0.1 ? Math.max(0, (DODGE.seconds - core.t) / 0.1) : 1;
    } else if (st === "hit") {
      clip = this.heavyHurt ? HURT.heavy.clip : HURT.light.clip;
      time = core.t;
      target = 1;
    } else if (st === "defeated") {
      clip = "death";
      time = Math.min(core.t, hero.clipDuration("death") - 0.02);
      target = 1;
    }
    if (clip !== this.lastClip && clip) this.poseW = Math.min(this.poseW, 0.35);
    this.lastClip = clip ?? this.lastClip;
    this.poseW = clip ? approach(this.poseW, target, 1 / 0.07, dt) : approach(this.poseW, 0, 1 / 0.12, dt);
    hero.setCombatPose(this.poseW > 0.001 ? this.lastClip : null, time, this.poseW);
    // The upper body: the shield raised, or the sword held ready.
    if (st === "block") {
      this.stanceW = approach(this.stanceW, 1, 1 / GUARD.raiseSeconds, dt);
      hero.setStance(GUARD.clip, Math.min(GUARD.hold, (core.t / GUARD.raiseSeconds) * GUARD.hold), this.stanceW);
    } else if (this.armed) {
      this.stanceW = approach(this.stanceW, 0.6, 1 / 0.2, dt);
      hero.setStance("sword_idle", 0.45, this.stanceW);
    } else {
      this.stanceW = approach(this.stanceW, 0, 1 / 0.2, dt);
      hero.setStance(this.stanceW > 0.01 ? "sword_idle" : null, 0.45, this.stanceW);
    }
  }

  private heavyHurt = false;

  reset(health: number) {
    this.core.reset(health);
    this.attackQueued = this.dodgeQueued = false;
    this.freeze = 0;
    this.poseW = 0;
    const hero = this.s.rt.hero;
    hero?.setCombatPose(null);
    this.s.store.set({ health });
  }
}

// ---------------------------------------------------------------- an encounter

export type Ward = { actor: Actor; health: number; max: number; name: string };

export class Encounter {
  readonly id: string;
  readonly foes: Foe[];
  active = false;
  done = false;
  ward: Ward | null;
  private s: Shared;
  private hero: HeroCombat;
  private time = 0;
  /** How many foes may wind up at once. */
  private tokens: number;
  onWon: (() => void) | null = null;
  onWardLost: (() => void) | null = null;
  onFoeStrike: ((f: Foe, m: MoveDef) => void) | null = null;
  /** The ward is hunted until the player comes within this range (then the foes turn on the player). */
  aggroRange = 8;

  constructor(s: Shared, hero: HeroCombat, id: string, foes: Foe[], difficulty: Difficulty, ward: Ward | null = null) {
    this.s = s;
    this.hero = hero;
    this.id = id;
    this.foes = foes;
    this.ward = ward;
    this.tokens = difficulty === "hard" ? 2 : 1;
    if (ward) for (const f of foes) f.target = "ward";
  }

  start() {
    this.active = true;
    this.done = false;
    this.hero.foes = this.foes;
  }

  get alive() {
    return this.foes.filter(f => f.alive);
  }

  update(dt: number) {
    if (!this.active || this.done) return;
    this.time += dt;
    const rt = this.s.rt;
    const feet = rt.feet;
    const down = this.hero.core.state === "defeated";
    // Attack turns (tokens). A boss keeps its own; the others share one (two on hard). A foe already
    // winding up or swinging keeps its turn; the rest are handed out afresh each frame to the nearest
    // who want one (a holder counts a metre nearer, so turns do not flicker between two foes), so a
    // far foe can never sit on the turn while a near one waits.
    const live = this.foes.filter(f => !f.dormant);
    const wanting = live.filter(f => f.alive && (f.brain.state === "approach" || f.brain.state === "prepare" || f.brain.state === "attack"));
    const committed = (f: Foe) => f.token && (f.brain.state === "prepare" || f.brain.state === "attack");
    const tx = (f: Foe) => (f.target === "ward" && this.ward ? this.ward.actor.pos : feet);
    const reach = (f: Foe) => Math.hypot(f.pos.x - tx(f).x, f.pos.z - tx(f).z) - (f.token ? 1 : 0);
    for (const f of this.foes) if (f.boss) f.token = wanting.includes(f);
    const pool = wanting.filter(f => !f.boss);
    const kept = pool.filter(committed);
    const next = pool.filter(f => !committed(f)).sort((a, b) => reach(a) - reach(b)).slice(0, Math.max(0, this.tokens - kept.length));
    for (const f of this.foes) if (!f.boss) f.token = kept.includes(f) || next.includes(f);
    for (const f of live) {
      // A foe sent for the ward turns on the player once he comes close or strikes.
      if (f.target === "ward" && (Math.hypot(f.pos.x - feet.x, f.pos.z - feet.z) < this.aggroRange || f.health < f.maxHealth)) f.target = "player";
      const ward = f.target === "ward" && this.ward ? this.ward.actor.pos : null;
      const tgt = ward ?? feet;
      f.update(dt, { px: tgt.x, pz: tgt.z, visible: true, playerDown: down && !ward, playerAttacking: this.hero.attacking, alerted: true }, this.time);
      const m = f.strikeNow();
      if (!m) continue;
      this.onFoeStrike?.(f, m);
      if (ward && this.ward) {
        if (inStrike(f.pos, f.actor.yaw, ward, m)) {
          this.ward.health = Math.max(0, this.ward.health - Math.round(m.damage * 0.55));
          this.s.audio.thud(ward, 0.8);
          this.ward.actor.rig.playGesture("hit_chest");
          if (this.ward.health <= 0) this.onWardLost?.();
        }
      } else if (inStrike(f.pos, f.actor.yaw, feet, m)) {
        this.hero.receive({ damage: m.damage, heavy: m.heavy, unblockable: m.unblockable }, f.pos, f);
      } else this.s.audio.swish(f.pos, !!m.heavy);
      if (m.unblockable) this.s.audio.play("warning", { level: 0.4, at: f.pos });
    }
    // The health bar of the foe last fought.
    const recent = this.foes.filter(f => this.time - f.engagedAt < 6 && !f.boss).sort((a, b) => b.engagedAt - a.engagedAt)[0];
    this.s.store.set({ foe: recent && recent.alive ? { name: recent.name, health: Math.max(0, Math.round(recent.health)), max: recent.maxHealth } : null });
    if (this.ward) this.s.store.set({ ward: { name: this.ward.name, health: Math.round(this.ward.health), max: this.ward.max } });
    if (live.every(f => !f.alive)) {
      this.done = true;
      this.active = false;
      this.s.store.set({ foe: null });
      this.onWon?.();
    }
  }

  /** Back to the start (a restart from the checkpoint). */
  reset(spots: Map<Foe, { x: number; y: number; z: number; yaw: number }>) {
    this.active = false;
    this.done = false;
    this.time = 0;
    for (const f of this.foes) {
      const p = spots.get(f);
      if (p) f.reset(p.x, p.y, p.z, p.yaw);
      if (this.ward) f.target = "ward";
    }
    if (this.ward) this.ward.health = this.ward.max;
  }
}
