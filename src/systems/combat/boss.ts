// The boss encounter framework: a confrontation as data plus a small state
// machine, reusable for the Lotus Warden, the Cyclops and the rest.
//
//   dormant -> intro (a film) -> active (phase 1) -> transition -> active (phase 2) ...
//   active -> won (health 0, or survived the clock, or escaped) | failed (the player fell)
//   failed -> reset -> dormant (restart from the checkpoint; the intro is not replayed)
//
// A boss has an arena (leaving it is noticed: the boss leashes back and
// recovers a little, so running away is not a strategy), phases by health
// with their own attack weights, speed and telegraph scale, extra enemies a
// phase can call, and vulnerability windows: after its heaviest blows the
// boss is winded and takes extra damage. Not every confrontation is won by
// damage: `victory` may be "survive" (hold out for a time) or "escape"
// (reach a zone), so the same machine serves a chase or a siege.

import type { EnemyMoveId } from "./moves.ts";

export type BossPhase = {
  id: string;
  /** The phase begins when health falls to this fraction (the first phase: 1). */
  at: number;
  moves: Partial<Record<EnemyMoveId, number>>;
  /** Telegraphs are this much longer (>1) or shorter (<1) than the brain's tuning. */
  telegraph: number;
  speed: number;
  /** Enemies the boss calls in when the phase begins. */
  adds: number;
  /** A line shown on the transition. */
  line?: string;
};

export type BossDef = {
  id: string;
  name: string;
  title: string;
  maxHealth: number;
  arena: { x: number; z: number; radius: number };
  phases: readonly BossPhase[];
  victory: { kind: "defeat" } | { kind: "survive"; seconds: number } | { kind: "escape"; zone: string };
  /** After these moves the boss is winded for `seconds`, taking `multiplier` times the damage. */
  vulnerable: { after: readonly EnemyMoveId[]; seconds: number; multiplier: number };
  /** Damage taken outside a winded window (1: all of it). The openings are where a boss is really hurt. */
  armour?: number;
  intro?: string;
  outro?: string;
};

export type BossState = "dormant" | "intro" | "active" | "transition" | "won" | "failed";

export type BossEvent =
  | { type: "phase"; phase: BossPhase; index: number }
  | { type: "vulnerable"; seconds: number }
  | { type: "leash" }
  | { type: "won"; how: "defeat" | "survive" | "escape" }
  | { type: "failed" };

export class BossEncounter {
  readonly def: BossDef;
  state: BossState = "dormant";
  health: number;
  phaseIndex = 0;
  elapsed = 0;
  vulnerableFor = 0;
  private transitionFor = 0;
  private outside = 0;
  readonly events: BossEvent[] = [];

  constructor(def: BossDef) {
    if (!def.phases.length || def.phases[0].at !== 1) throw new Error(`${def.id}: the first phase must begin at full health`);
    for (let i = 1; i < def.phases.length; i++) if (!(def.phases[i].at < def.phases[i - 1].at)) throw new Error(`${def.id}: phases must begin at falling health`);
    this.def = def;
    this.health = def.maxHealth;
  }

  get phase() {
    return this.def.phases[this.phaseIndex];
  }

  get fraction() {
    return this.health / this.def.maxHealth;
  }

  take() {
    return this.events.splice(0);
  }

  /** Begin: the intro film first (unless it was seen, then straight to the fight). */
  start(withIntro: boolean) {
    if (this.state !== "dormant") return;
    this.state = withIntro && this.def.intro ? "intro" : "active";
    if (this.state === "active") this.events.push({ type: "phase", phase: this.phase, index: 0 });
  }

  introDone() {
    if (this.state !== "intro") return;
    this.state = "active";
    this.events.push({ type: "phase", phase: this.phase, index: 0 });
  }

  /** The boss finished a move: maybe it is winded now. */
  moveFinished(move: EnemyMoveId) {
    if (this.state !== "active") return;
    if (this.def.vulnerable.after.includes(move)) {
      this.vulnerableFor = this.def.vulnerable.seconds;
      this.events.push({ type: "vulnerable", seconds: this.vulnerableFor });
    }
  }

  /** Damage to the boss. Returns what was actually dealt. */
  damage(amount: number) {
    if (this.state !== "active" && this.state !== "transition") return 0;
    let dealt = Math.min(this.health, Math.round(amount * (this.vulnerableFor > 0 ? this.def.vulnerable.multiplier : this.def.armour ?? 1)));
    // A survive or escape fight is never won by damage: it stops one short (after armour and openings).
    if (this.def.victory.kind !== "defeat") dealt = Math.min(dealt, this.health - 1);
    this.health -= dealt;
    if (this.health <= 0 && this.def.victory.kind === "defeat") {
      this.state = "won";
      this.events.push({ type: "won", how: "defeat" });
      return dealt;
    }
    const next = this.def.phases[this.phaseIndex + 1];
    if (next && this.fraction <= next.at) {
      this.phaseIndex++;
      this.state = "transition";
      this.transitionFor = 1.6;
      this.vulnerableFor = 0;
      this.events.push({ type: "phase", phase: next, index: this.phaseIndex });
    }
    return dealt;
  }

  /** Each step. `inArena`: the player is inside its bounds; `zone`: a zone the player just reached. */
  update(dt: number, s: { inArena: boolean; zone?: string | null }) {
    if (this.state !== "active" && this.state !== "transition") return this.events;
    this.elapsed += dt;
    this.vulnerableFor = Math.max(0, this.vulnerableFor - dt);
    if (this.state === "transition") {
      this.transitionFor -= dt;
      if (this.transitionFor <= 0) this.state = "active";
    }
    // Leaving the arena: after a grace the boss resets to its ground and recovers a little.
    if (!s.inArena) {
      this.outside += dt;
      if (this.outside > 4) {
        this.outside = 0;
        this.health = Math.min(this.def.maxHealth, this.health + Math.round(this.def.maxHealth * 0.05));
        this.events.push({ type: "leash" });
      }
    } else this.outside = 0;
    const v = this.def.victory;
    if (v.kind === "survive" && this.elapsed >= v.seconds) {
      this.state = "won";
      this.events.push({ type: "won", how: "survive" });
    } else if (v.kind === "escape" && s.zone === v.zone) {
      this.state = "won";
      this.events.push({ type: "won", how: "escape" });
    }
    return this.events;
  }

  /** The player fell. */
  fail() {
    if (this.state === "won") return;
    this.state = "failed";
    this.events.push({ type: "failed" });
  }

  /** Back to the start of the fight (a restart from the checkpoint). */
  reset() {
    this.state = "dormant";
    this.health = this.def.maxHealth;
    this.phaseIndex = 0;
    this.elapsed = 0;
    this.vulnerableFor = 0;
    this.outside = 0;
    this.events.length = 0;
  }
}

/** The prologue's guardian: the test bed for the framework (the Lotus Warden and the Cyclops follow it). */
export const WARDEN_OF_THE_SHORE: BossDef = {
  id: "warden-of-the-shore",
  name: "The Thornwarden of the Shore",
  title: "Keeper of the Hushbloom Road",
  maxHealth: 320,
  arena: { x: 22, z: 34, radius: 15 },
  phases: [
    { id: "measured", at: 1, moves: { slash: 3, cut: 3, heavy: 2 }, telegraph: 1.1, speed: 1, adds: 0 },
    { id: "unbound", at: 0.5, moves: { slash: 2, cut: 2, heavy: 2, lunge: 2, sweep: 2 }, telegraph: 1, speed: 1.15, adds: 1, line: "The Warden calls to the trees. Something answers." },
  ],
  victory: { kind: "defeat" },
  vulnerable: { after: ["heavy", "sweep"], seconds: 1.4, multiplier: 1.6 },
  armour: 0.55,
  intro: "warden-intro",
};
