// An enemy's mind: a finite-state machine with a little utility scoring for
// which attack to use. Pure rules, no Babylon, deterministic with a seeded
// random (the tests replay it).
//
//   idle -> patrol -> (sees or hears) investigate | detect -> approach
//   approach -> prepare (the telegraph: a visible wind-up) -> attack -> recover
//   recover -> approach | retreat (hurt, or crowding the player) ; lost -> return -> patrol
//   any -> staggered (hit) ; health 0 -> defeated
//
// Fairness is built in: every blow is preceded by `prepare`, at least the
// difficulty's telegraph long; only the enemies holding an attack token may
// wind up, so the player is never hit from three sides at once; and higher
// difficulty sharpens reactions, spacing and choice of attack, never adds
// unavoidable damage.

import { ENEMY_MOVES, type EnemyMoveId } from "./moves.ts";

export type EnemyState = "idle" | "patrol" | "investigate" | "detect" | "approach" | "prepare" | "attack" | "recover" | "retreat" | "return" | "staggered" | "defeated";

export const ENEMY_STATES: readonly EnemyState[] = ["idle", "patrol", "investigate", "detect", "approach", "prepare", "attack", "recover", "retreat", "return", "staggered", "defeated"];

export type Difficulty = "easy" | "normal" | "hard";

export type BrainTuning = {
  sight: number;
  /** Field of view (degrees). */
  fov: number;
  /** Seconds from noticing to committing (the detect beat the player can read). */
  reaction: number;
  /** Telegraph: how long the wind-up glows before a blow. */
  telegraph: number;
  /** Rest after a blow. */
  recover: number;
  /** Seconds between attacks while engaged. */
  cadence: number;
  /** Preferred distance while waiting for a turn to attack. */
  spacing: number;
  /** How far from home before giving up. */
  leash: number;
  /** Chance to back off when hurt below 35%. */
  retreatChance: number;
};

export const TUNING: Record<Difficulty, BrainTuning> = {
  easy: { sight: 13, fov: 110, reaction: 0.75, telegraph: 0.8, recover: 1.25, cadence: 2.1, spacing: 3.6, leash: 24, retreatChance: 0.15 },
  normal: { sight: 15, fov: 120, reaction: 0.55, telegraph: 0.62, recover: 1.0, cadence: 1.6, spacing: 3.2, leash: 26, retreatChance: 0.3 },
  hard: { sight: 18, fov: 135, reaction: 0.35, telegraph: 0.5, recover: 0.8, cadence: 1.15, spacing: 2.9, leash: 30, retreatChance: 0.45 },
};

/** Poise by difficulty: harder foes keep their footing longer (never more damage). */
export const POISE_SCALE: Record<Difficulty, number> = { easy: 0.8, normal: 1, hard: 1.25 };

export type BrainSenses = {
  dt: number;
  /** The enemy's own position and facing. */
  x: number;
  z: number;
  facing: number;
  /** The player: where, whether in line of sight, and whether down. */
  px: number;
  pz: number;
  visible: boolean;
  playerDown: boolean;
  /** The player is winding up or swinging (a careful enemy gives ground). */
  playerAttacking: boolean;
  /** A sound worth checking (a fight nearby), or null. */
  noise: { x: number; z: number } | null;
  /** This enemy may wind up an attack now (the encounter hands out tokens). */
  token: boolean;
  /** 0-1 health. */
  health: number;
  /** Already aware (the encounter woke everyone, or a boss): skip patrol and detection. */
  alerted: boolean;
};

export type BrainCommand = {
  state: EnemyState;
  /** Where to walk (null: stand). */
  goal: { x: number; z: number } | null;
  /** Walking speed (m/s). */
  speed: number;
  /** Face this point (null: face the way of travel). */
  face: { x: number; z: number } | null;
  /** The attack being telegraphed or thrown. */
  move: EnemyMoveId | null;
  /** True on the step an attack starts (wind-up ends, the blow begins). */
  strike: boolean;
  /** True while holding an attack token (the encounter returns it when false). */
  wantsToken: boolean;
};

export type BrainOptions = {
  tuning: BrainTuning;
  home: { x: number; z: number };
  patrol: readonly { x: number; z: number }[];
  /** The attacks this enemy knows, with their base weights. */
  moves: Partial<Record<EnemyMoveId, number>>;
  random: () => number;
  /**
   * Poise: the damage it takes to break this enemy's footing (heavy blows count 1.5 times).
   * A light hit staggers only when poise breaks; it refills after a moment unhit. 0 (the
   * default): every hit that is not mid-swing staggers, as before.
   */
  poise?: number;
  /** Super armour through the wind-up and the swing (a boss): only broken poise staggers it there. */
  armoured?: boolean;
  /** Seconds after a stagger in which it cannot be staggered again (it gets its turn). */
  steady?: number;
};

/** Poise refills this long after the last hit, at half its size a second. */
const POISE_REST = 2.2;

const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class EnemyBrain {
  state: EnemyState = "idle";
  t = 0;
  move: EnemyMoveId | null = null;
  private o: BrainOptions;
  private patrolIndex = 0;
  private lastSeen: { x: number; z: number } | null = null;
  private lostFor = 0;
  private sinceAttack = 9;
  private staggerSeconds = 0;
  /** What is left of its footing (see BrainOptions.poise). */
  poiseLeft = 0;
  private sinceHit = 99;
  /** Steady after a stagger: hits land, none staggers. */
  steadyFor = 0;
  private retreated = false;
  private circle = 1;

  constructor(o: BrainOptions) {
    this.o = o;
    this.circle = o.random() < 0.5 ? -1 : 1;
    this.poiseLeft = o.poise ?? 0;
  }

  private go(state: EnemyState) {
    this.state = state;
    this.t = 0;
  }

  /** A boss phase: a new set of attacks. */
  setMoves(moves: Partial<Record<EnemyMoveId, number>>) {
    this.o.moves = moves;
  }

  /** A blow landed on this enemy. `heavy` staggers longer; an attack in its wind-up is interrupted. */
  /** A blow landed: `damage` wears its poise down. True when it staggered. */
  hurt(heavy: boolean, health: number, damage = 0) {
    if (this.state === "defeated") return false;
    if (health <= 0) {
      this.go("defeated");
      this.move = null;
      return false;
    }
    const max = this.o.poise ?? 0;
    this.sinceHit = 0;
    if (max > 0 && this.steadyFor > 0) return false;
    this.poiseLeft -= damage * (heavy ? 1.5 : 1);
    const broken = max <= 0 || this.poiseLeft <= 0;
    const committed = this.state === "attack" || (!!this.o.armoured && this.state === "prepare");
    // Broken footing staggers, except a light blow into a committed swing (it trades); a heavy blow
    // staggers anything not committed. Otherwise the hit lands and the attack goes on.
    const stagger = committed ? broken && (heavy || max > 0) : broken || heavy;
    if (!stagger) return false;
    this.poiseLeft = max;
    this.staggerSeconds = heavy ? 0.85 : 0.42;
    this.steadyFor = this.staggerSeconds + (this.o.steady ?? 0);
    this.move = null;
    this.go("staggered");
    return true;
  }

  /** A parried blow: a long stagger, the opening a good block earns. */
  parried() {
    if (this.state === "defeated") return;
    this.poiseLeft = this.o.poise ?? 0;
    this.staggerSeconds = 1.1;
    this.steadyFor = this.staggerSeconds + (this.o.steady ?? 0);
    this.move = null;
    this.go("staggered");
  }

  /** Pick an attack by weight, distance and what the player is doing. */
  private choose(d: number, s: BrainSenses): EnemyMoveId {
    const r = this.o.random;
    let total = 0;
    const options: [EnemyMoveId, number][] = [];
    for (const [id, base] of Object.entries(this.o.moves) as [EnemyMoveId, number][]) {
      const m = ENEMY_MOVES[id];
      let w = base;
      // A lunge from too close is wasted; a short cut from too far misses.
      if (id === "lunge") w *= d > 2.6 ? 2 : 0.2;
      else if (d > m.reach + 0.6) w *= 0.3;
      // Against a player who keeps swinging, the heavy blow punishes.
      if (s.playerAttacking && m.heavy) w *= 1.4;
      if (w > 0) {
        options.push([id, w]);
        total += w;
      }
    }
    let pick = r() * total;
    for (const [id, w] of options) {
      pick -= w;
      if (pick <= 0) return id;
    }
    return options[0]?.[0] ?? "slash";
  }

  update(s: BrainSenses): BrainCommand {
    const o = this.o;
    const tn = o.tuning;
    this.t += s.dt;
    this.sinceHit += s.dt;
    this.steadyFor = Math.max(0, this.steadyFor - s.dt);
    const maxPoise = o.poise ?? 0;
    if (this.sinceHit > POISE_REST && this.poiseLeft < maxPoise) this.poiseLeft = Math.min(maxPoise, this.poiseLeft + maxPoise * 0.5 * s.dt);
    this.sinceAttack += s.dt;
    const d = dist(s.x, s.z, s.px, s.pz);
    const toPlayer = Math.atan2(s.px - s.x, s.pz - s.z);
    const inCone = Math.abs(wrap(toPlayer - s.facing)) <= ((tn.fov / 2) * Math.PI) / 180;
    const sees = !s.playerDown && s.visible && d <= tn.sight && (inCone || d < 3 || s.alerted);
    if (sees) {
      this.lastSeen = { x: s.px, z: s.pz };
      this.lostFor = 0;
    } else this.lostFor += s.dt;
    const homeD = dist(s.x, s.z, o.home.x, o.home.z);
    const player = { x: s.px, z: s.pz };
    const cmd: BrainCommand = { state: this.state, goal: null, speed: 0, face: null, move: this.move, strike: false, wantsToken: false };
    const engaged = () => {
      if (s.playerDown) return this.go("return");
      this.go("approach");
    };

    switch (this.state) {
      case "defeated":
        break;
      case "idle":
        if (sees) this.go(s.alerted ? "approach" : "detect");
        else if (s.noise) this.go("investigate");
        else if (this.t > 1.5 && o.patrol.length) this.go("patrol");
        break;
      case "patrol": {
        if (sees) {
          this.go(s.alerted ? "approach" : "detect");
          break;
        }
        if (s.noise) {
          this.go("investigate");
          break;
        }
        const p = o.patrol[this.patrolIndex % o.patrol.length];
        cmd.goal = p;
        cmd.speed = 1.3;
        if (dist(s.x, s.z, p.x, p.z) < 0.8) {
          this.patrolIndex++;
          this.go("idle");
        }
        break;
      }
      case "investigate": {
        if (sees) {
          this.go("detect");
          break;
        }
        const target = s.noise ?? this.lastSeen ?? o.home;
        cmd.goal = target;
        cmd.speed = 2.2;
        if (dist(s.x, s.z, target.x, target.z) < 1.2 || this.t > 8) this.go("return");
        break;
      }
      case "detect":
        // The beat the player can read: he stops, turns, and calls out.
        cmd.face = player;
        if (this.t >= tn.reaction) engaged();
        else if (!sees && this.lostFor > 1.5) this.go("investigate");
        break;
      case "approach": {
        if (s.playerDown) {
          this.go("return");
          break;
        }
        if (homeD > tn.leash || (this.lostFor > 4 && !s.alerted)) {
          this.go("return");
          break;
        }
        const target = sees || s.alerted ? player : this.lastSeen ?? o.home;
        cmd.face = target;
        cmd.wantsToken = true;
        const reach = 1.75;
        if (s.token && this.sinceAttack >= tn.cadence && d <= 3.2) {
          // Close the last gap only with a token, then wind up.
          if (d <= reach + 0.2 || (o.moves.lunge && d > 2.6)) {
            this.move = this.choose(d, s);
            this.go("prepare");
            break;
          }
          cmd.goal = target;
          cmd.speed = 3.2;
        } else if (d > tn.spacing + 0.6) {
          cmd.goal = target;
          cmd.speed = d > 7 ? 3.6 : 2.6;
        } else {
          // Waiting a turn: circle at a respectful distance, backing off if too close.
          const away = d < tn.spacing - 0.5 ? -1 : 0;
          const side = toPlayer + (Math.PI / 2) * this.circle;
          cmd.goal = { x: s.x + Math.sin(side) * 1.5 - Math.sin(toPlayer) * (away ? 1.2 : 0), z: s.z + Math.cos(side) * 1.5 - Math.cos(toPlayer) * (away ? 1.2 : 0) };
          cmd.speed = 1.3;
          if (this.t > 2.5 + o.random() * 2) {
            this.circle *= -1;
            this.t = 0;
          }
        }
        break;
      }
      case "prepare": {
        // The telegraph: facing the player, still, the blade drawn back.
        cmd.face = player;
        cmd.wantsToken = true;
        const tele = tn.telegraph * (this.move === "sweep" ? 1.35 : this.move === "heavy" ? 1.15 : 1);
        if (this.t >= tele) {
          cmd.strike = true;
          this.go("attack");
        }
        break;
      }
      case "attack": {
        cmd.wantsToken = true;
        const m = ENEMY_MOVES[this.move ?? "slash"];
        if (this.t >= (m.to - m.from) / m.rate) {
          this.sinceAttack = 0;
          this.go("recover");
        }
        break;
      }
      case "recover":
        cmd.face = player;
        if (this.t >= tn.recover) {
          this.move = null;
          if (s.health < 0.35 && !this.retreated && o.random() < tn.retreatChance) {
            this.retreated = true;
            this.go("retreat");
          } else engaged();
        }
        break;
      case "retreat": {
        const away = Math.atan2(s.x - s.px, s.z - s.pz);
        cmd.goal = { x: s.x + Math.sin(away) * 3, z: s.z + Math.cos(away) * 3 };
        cmd.speed = 2.4;
        cmd.face = player;
        if (this.t > 1.6 || d > 6) engaged();
        break;
      }
      case "return":
        cmd.goal = o.home;
        cmd.speed = 2.2;
        if (sees && homeD < tn.leash * 0.8 && !s.playerDown) this.go(s.alerted ? "approach" : "detect");
        else if (homeD < 1) this.go(o.patrol.length ? "patrol" : "idle");
        break;
      case "staggered":
        if (this.t >= this.staggerSeconds) engaged();
        break;
    }
    cmd.state = this.state;
    cmd.move = this.move;
    return cmd;
  }
}
