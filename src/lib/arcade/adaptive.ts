// Adaptive pressure: how much harder a trial plays for this player, read from
// their last five rounds of it (attempt-history.ts). Pressure is 0-1. At 0 the
// trial plays its stage tables exactly; above 0 every tuning moves toward the
// next difficulty's value (beyond the table on Hard), never past its fairness
// limit (progression.ts `adapted`). Pressure never makes a trial easier than
// the difficulty the player chose: losing only lets it fall back to the table.
// The same history always gives the same pressure, and `reasons` says why.
// Pure TypeScript, testable with `--experimental-strip-types`.

import { PROGRESSION, tuned, type Stage } from "../encounters/progression.ts";
import type { Difficulty, TrialId } from "./arcade.ts";
import type { RecentAttempt } from "./attempt-history.ts";

/** Newest round first: the most recent counts most. */
export const RECENCY = [1, 0.85, 0.7, 0.55, 0.4];
const TIER: Record<Difficulty, number> = { easy: 0, normal: 1, hard: 2 };
const NAME: Record<Difficulty, string> = { easy: "Easy", normal: "Medium", hard: "Hard" };

export type PressureLevel = "table" | "warming" | "pressing" | "relentless";
export type Pressure = {
  /** 0-1: how far toward the next difficulty (beyond, on Hard) every tuning moves. */
  adapt: number;
  level: PressureLevel;
  /** Plain sentences on why. */
  reasons: string[];
  /** The rounds it was read from, newest first, with the score each earned. */
  basis: { id: string; performance: number; weight: number }[];
};

/**
 * How well a round went, 0-1. A clean win is 1; each hit taken costs a
 * little; a loss is worth little, a bit more the further it got.
 */
export function performance(a: Pick<RecentAttempt, "outcome" | "hits" | "stage">): number {
  if (a.outcome === "won") return 0.65 + 0.35 * (1 - Math.min(3, a.hits) / 3);
  return 0.1 + 0.15 * (a.stage - 1);
}

export const levelOf = (adapt: number): PressureLevel => (adapt <= 0 ? "table" : adapt < 0.35 ? "warming" : adapt < 0.7 ? "pressing" : "relentless");
export const LEVEL_LABEL: Record<PressureLevel, string> = { table: "As written", warming: "Warming", pressing: "Pressing", relentless: "Relentless" };

/**
 * The pressure for the next round of `trial` on `difficulty`, from the last
 * five rounds of that trial. Only rounds played on this difficulty or a harder
 * one count: clearing Easy says nothing about Hard. It needs two such rounds
 * before it moves; two losses in a row halve it.
 */
export function pressureFor(trial: TrialId, difficulty: Difficulty, history: RecentAttempt[] = []): Pressure {
  const rounds = history.filter(a => a.trial === trial && TIER[a.difficulty] >= TIER[difficulty]).sort((a, b) => b.at - a.at).slice(0, RECENCY.length);
  const name = NAME[difficulty];
  if (rounds.length < 2) {
    return { adapt: 0, level: "table", basis: rounds.map((a, i) => ({ id: a.id, performance: performance(a), weight: RECENCY[i] })), reasons: [rounds.length ? `One ${name} round so far: the trial plays as written until it has seen two.` : `No ${name} rounds yet: the trial plays as written.`] };
  }
  const basis = rounds.map((a, i) => ({ id: a.id, performance: performance(a), weight: RECENCY[i] }));
  const mean = basis.reduce((n, b) => n + b.performance * b.weight, 0) / basis.reduce((n, b) => n + b.weight, 0);
  let adapt = Math.max(0, Math.min(1, (mean - 0.5) / 0.4));
  const wins = rounds.filter(a => a.outcome === "won").length, hits = rounds.reduce((n, a) => n + a.hits, 0);
  const reasons = [`${wins} of your last ${rounds.length} ${name}${rounds.some(a => a.difficulty !== difficulty) ? " or harder" : ""} rounds won, ${hits} hit${hits === 1 ? "" : "s"} taken in all.`];
  if (rounds[0].outcome === "lost" && rounds[1].outcome === "lost" && adapt > 0) {
    adapt /= 2;
    reasons.push("Two losses in a row halve it.");
  }
  adapt = Math.round(adapt * 100) / 100;
  reasons.push(adapt <= 0 ? "The trial plays as written." : `The trial presses ${Math.round(adapt * 100)}% of the way ${difficulty === "hard" ? "beyond Hard" : `toward ${difficulty === "easy" ? "Medium" : "Hard"}`}, within its fairness limits.`);
  return { adapt, level: levelOf(adapt), reasons, basis };
}

export type PressureChange = { key: string; label: string; unit: string; harder: "lower" | "higher"; table: [number, number, number]; adapted: [number, number, number] };

/** Each tuning of the trial, stage by stage, as written and under `adapt`. */
export function pressureChanges(trial: TrialId, difficulty: Difficulty, adapt: number): PressureChange[] {
  return PROGRESSION[trial].tunings.map(t => ({
    key: t.key,
    label: t.label,
    unit: t.unit,
    harder: t.harder,
    table: ([1, 2, 3] as Stage[]).map(s => tuned(t.table, difficulty, s)) as [number, number, number],
    adapted: ([1, 2, 3] as Stage[]).map(s => tuned(t.table, difficulty, s, adapt)) as [number, number, number],
  }));
}

/** One line for the briefing, naming the tuning that moves most; null at no pressure. */
export function pressureLine(trial: TrialId, difficulty: Difficulty, pressure: Pressure): string | null {
  if (pressure.adapt <= 0) return null;
  const changes = pressureChanges(trial, difficulty, pressure.adapt).map(c => ({ c, share: c.table[0] ? Math.abs(c.adapted[0] - c.table[0]) / Math.abs(c.table[0]) : c.adapted[0] !== c.table[0] ? 1 : 0 }));
  const top = changes.sort((a, b) => b.share - a.share)[0];
  if (!top || top.share === 0) return `The trial remembers you: ${LEVEL_LABEL[pressure.level].toLowerCase()} pressure.`;
  const pct = Math.round(top.share * 100), c = top.c;
  return `The trial remembers you: ${c.label.toLowerCase()} ${c.harder === "lower" ? `${pct}% shorter` : `${pct}% greater`} (${LEVEL_LABEL[pressure.level].toLowerCase()} pressure).`;
}
