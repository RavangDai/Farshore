// Combat moves as data. Times are in clip seconds (the farshore-combat.glb
// library); `rate` speeds a clip up. Strike windows come from measuring the
// sword hand's speed through each clip (a one-off measuring script): the window
// brackets the fast part of the swing, so damage lands when the blade does.
//
//   sword_a  0.43 s, hand peaks at 0.25 s     sword_b  0.53 s, peak 0.27 s
//   sword_c  2.00 s, peak 0.65 s (long wind)  sword_heavy 1.53 s, peak 0.38 s
//   sword_dash 1.57 s, peak 0.33 s            hook 0.47 s, peak 0.25 s

export type MoveDef = {
  id: string;
  clip: string;
  rate: number;
  /** The part of the clip the move plays (clip seconds). */
  from: number;
  to: number;
  /** The strike window (clip seconds): damage is applied once per target inside it. */
  active: readonly [number, number];
  /** From this clip time a queued attack chains into the next move. */
  comboFrom: number;
  damage: number;
  /** Stamina spent (0-1 of the bar). */
  stamina: number;
  /** Reach from the attacker's chest (m) and the arc it sweeps (degrees, centred ahead). */
  reach: number;
  arc: number;
  /** Metres the attacker steps forward over the wind-up and strike. */
  lunge: number;
  /** Heavy: staggers harder (knockback) and breaks a weak guard. */
  heavy?: boolean;
  /** Cannot be blocked: dodge it. */
  unblockable?: boolean;
};

export const PLAYER_CHAIN: readonly MoveDef[] = [
  { id: "slash-1", clip: "sword_a", rate: 1, from: 0.02, to: 0.43, active: [0.16, 0.3], comboFrom: 0.2, damage: 22, stamina: 0.07, reach: 2.15, arc: 120, lunge: 0.55 },
  { id: "slash-2", clip: "sword_b", rate: 1, from: 0.04, to: 0.53, active: [0.19, 0.33], comboFrom: 0.24, damage: 24, stamina: 0.08, reach: 2.15, arc: 120, lunge: 0.55 },
  { id: "slash-3", clip: "sword_c", rate: 1.3, from: 0.32, to: 1.15, active: [0.57, 0.74], comboFrom: 99, damage: 36, stamina: 0.12, reach: 2.45, arc: 170, lunge: 1.1, heavy: true },
];

/** The roll: in-place clip, the body is moved by the controller. */
export const DODGE = { clip: "roll", rate: 2.05, from: 0, to: 1.12, seconds: 0.55, iframes: [0.03, 0.36] as const, speed: 7.6, endSpeed: 1.8, stamina: 0.2, cooldown: 0.18 };

/** The shield: raised, held, lowered (clip seconds of sword_block). */
export const GUARD = { clip: "sword_block", raise: [0, 0.3] as const, hold: 0.34, lower: [0.62, 1.2] as const, raiseSeconds: 0.12, parrySeconds: 0.2, arc: 150, costPerDamage: 0.012, moveSpeed: 2 };

export const HURT = { light: { clip: "hit_chest", seconds: 0.36 }, heavy: { clip: "knockback", seconds: 0.72 }, guardBreak: { clip: "shield_break", seconds: 0.8 }, invulnerable: 0.45 };

export type EnemyMoveId = "slash" | "cut" | "heavy" | "lunge" | "sweep";

/** Enemy attacks (the Lotus scouts and the Warden of the Shore). */
export const ENEMY_MOVES: Record<EnemyMoveId, MoveDef> = {
  slash: { id: "slash", clip: "sword_a", rate: 0.9, from: 0.02, to: 0.43, active: [0.17, 0.3], comboFrom: 99, damage: 12, stamina: 0, reach: 2.0, arc: 100, lunge: 0.5 },
  cut: { id: "cut", clip: "sword_b", rate: 0.9, from: 0.04, to: 0.53, active: [0.2, 0.33], comboFrom: 99, damage: 13, stamina: 0, reach: 2.0, arc: 110, lunge: 0.5 },
  heavy: { id: "heavy", clip: "sword_heavy", rate: 0.95, from: 0.05, to: 0.95, active: [0.32, 0.46], comboFrom: 99, damage: 22, stamina: 0, reach: 2.3, arc: 120, lunge: 0.8, heavy: true },
  lunge: { id: "lunge", clip: "sword_dash", rate: 1, from: 0.05, to: 0.9, active: [0.22, 0.42], comboFrom: 99, damage: 17, stamina: 0, reach: 2.2, arc: 70, lunge: 4.2 },
  /** The Warden's spinning sweep: glows before it comes, cannot be blocked. */
  sweep: { id: "sweep", clip: "sword_c", rate: 1.05, from: 0.3, to: 1.2, active: [0.58, 0.76], comboFrom: 99, damage: 26, stamina: 0, reach: 3.1, arc: 300, lunge: 0.6, heavy: true, unblockable: true },
};

/** Real seconds from a move's start to a clip time. */
export const moveSeconds = (m: Pick<MoveDef, "from" | "rate">, clipTime: number) => Math.max(0, (clipTime - m.from) / m.rate);
