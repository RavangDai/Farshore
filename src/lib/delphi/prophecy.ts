// Prophecies and their fate. The game writes every measurable condition from
// the player's own record and judges it against later rounds with fixed rules;
// the model only chooses which condition to speak of. Nothing the model says
// can mark a prophecy fulfilled.

import type { TrialId } from "../arcade/arcade.ts";
import { trialName, type TrialProfile } from "./analysis.ts";
import type { Predicate, Prophecy, ProphecyCondition, ProphecyStatus, ProphecyVerdict, TrialAttempt } from "./types.ts";

export const STATUS_LABELS: Record<ProphecyStatus, string> = { awaiting: "Awaiting trial", fulfilled: "Fulfilled", unfulfilled: "Unfulfilled", unproven: "Unproven" };
export const STATUS_NOTES: Record<ProphecyStatus, string> = {
  awaiting: "No round has tested it yet.",
  fulfilled: "A later round met its sign.",
  unfulfilled: "A later round broke its sign.",
  unproven: "It gave no sign the game can measure, or its moment never came.",
};

/** How a metric reads in a sentence: "31% of the run in the left lane". */
const PHRASES: Record<string, (n: number) => string> = {
  laneLeft: n => `${n}% of the run in the left lane`, laneMiddle: n => `${n}% of the run in the middle lane`, laneRight: n => `${n}% of the run in the right lane`,
  laneTop: n => `${n}% of the run in the favoured lane`, hitsTaken: n => `${n} ${n === 1 ? "hit" : "hits"} taken`, seconds: n => `${n} seconds`, won: n => (n ? "cleared" : "not cleared"),
  score: n => `a score of ${n}`, sailorsRescued: n => `${n} of 3 sailors aboard`, routeEfficiency: n => `${n}% route efficiency`, melodies: n => `${n} of 5 melodies`, accuracy: n => `${n}% of notes struck`, bestCombo: n => `a best combo of ${n}`, perfects: n => `${n} perfect ${n === 1 ? "strike" : "strikes"}`,
  notesMissed: n => `${n} ${n === 1 ? "note" : "notes"} missed`, margin: n => `a margin of ${n > 0 ? "+" : ""}${n}`, shoresReached: n => `${n} of 5 shores`, deflected: n => `${n} heads deflected`,
  perfectArrows: n => `${n} perfect ${n === 1 ? "arrow" : "arrows"}`, axes: n => `${n} axes`, bestChain: n => `a best chain of ${n}`, rowing: n => `${n}% of the time rowing`, perfectGates: n => `${n} perfect gates`, progress: n => `${n}% of the way`,
};
const phrase = (metric: string, n: number) => (metric.startsWith("hit:") ? `struck ${n} ${n === 1 ? "time" : "times"} by ${metric.slice(4).replace(/-/g, " ")}` : (PHRASES[metric] ?? (v => `${metric} ${v}`))(n));

export const holds = (p: Predicate, value: number) => (p.op === "gte" ? value >= p.value : value <= p.value);

/** A metric of a round. A cause that never struck is a measured zero, but only where causes are recorded at all. */
function valueOf(a: TrialAttempt, metric: string): number | null {
  const v = a.metrics[metric];
  if (typeof v === "number") return v;
  return metric.startsWith("hit:") && !a.imported ? 0 : null;
}

/** The rounds that may settle a prophecy: later voyage rounds at its trial, played to an end, oldest first. */
export function countedRounds(p: Prophecy, attempts: TrialAttempt[]): TrialAttempt[] {
  return attempts.filter(a => a.mode === "voyage" && (a.outcome === "won" || a.outcome === "lost") && a.at > p.at && (p.trial === "voyage" || a.trial === p.trial)).sort((a, b) => a.at - b.at);
}

/**
 * The fate of a prophecy, from later rounds and nothing else:
 *   - no measurable sign: unproven
 *   - the first counted round where its premise holds settles it, fulfilled or unfulfilled
 *   - a premise unmet for the whole horizon: unproven
 *   - otherwise: awaiting
 * The same rounds always give the same verdict.
 */
export function judge(p: Prophecy, attempts: TrialAttempt[]): ProphecyVerdict {
  const c = p.condition;
  if (!c) return { status: "unproven", result: "It named no sign the game can measure." };
  let passed = 0;
  for (const a of countedRounds(p, attempts)) {
    const out = valueOf(a, c.outcome.metric), pre = c.premise ? valueOf(a, c.premise.metric) : null;
    // A round that never measured the sign cannot count for or against it.
    if (out === null || (c.premise && pre === null)) continue;
    if (c.premise && !holds(c.premise, pre!)) {
      passed++;
      if (passed >= c.horizon) return { status: "unproven", result: `${passed} ${passed === 1 ? "round" : "rounds"} passed without the condition arising.`, attemptId: a.id, settledAt: a.at };
      continue;
    }
    const measured = [c.premise ? phrase(c.premise.metric, pre!) : "", phrase(c.outcome.metric, out)].filter(Boolean).join("; ");
    return { status: holds(c.outcome, out) ? "fulfilled" : "unfulfilled", result: `${a.outcome === "won" ? "Victory" : "Defeat"} at ${trialName(a.trial)}: ${measured}.`, attemptId: a.id, settledAt: a.at };
  }
  return { status: "awaiting", result: "" };
}

/** A settled verdict never changes; an open one is judged again. */
export const verdictFor = (p: Prophecy, attempts: TrialAttempt[], settled: Record<string, ProphecyVerdict>) => settled[p.id] ?? judge(p, attempts);
export const isSettled = (v: ProphecyVerdict) => v.status !== "awaiting" && v.settledAt !== undefined;

const condition = (id: string, text: string, outcome: Predicate, premise?: Predicate): ProphecyCondition => ({ id, text, outcome, ...(premise ? { premise } : {}), horizon: premise ? 3 : 1 });
const gte = (metric: string, value: number): Predicate => ({ metric, op: "gte", value });
const lte = (metric: string, value: number): Predicate => ({ metric, op: "lte", value });

/**
 * The measurable signs the Oracle may attach to a prophecy about a trial,
 * written from this player's own recorded figures. Up to six; the model picks
 * one by id. Trials never recorded offer only the outcome of the first meeting.
 */
export function conditionsFor(p: TrialProfile): ProphecyCondition[] {
  const name = p.name, m = p.means, out: ProphecyCondition[] = [];
  const n = (v: number | undefined | null) => (v === undefined || v === null ? null : Math.round(v));
  if (!p.watched) {
    return [
      condition("win", `You clear ${name} at the next attempt.`, gte("won", 1)),
      condition("fall", `${name} turns you back at the next attempt.`, lte("won", 0)),
    ];
  }
  const loss = p.averageLossSeconds, lost = p.losses > 0 && p.wins === 0;
  if (p.trial === "cyclops" && p.habit) {
    const key = { left: "laneLeft", middle: "laneMiddle", right: "laneRight" }[p.habit.name]!;
    out.push(condition("habit-strikes", `Hold the ${p.habit.name} lane for half your run or more, and you are struck at least twice.`, gte("hitsTaken", 2), gte(key, 50)));
    out.push(condition("vary-endures", `Hold the ${p.habit.name} lane for less than half your run, and you outlast ${loss ?? p.averageSeconds} seconds.`, gte("seconds", (loss ?? p.averageSeconds ?? 0) + 1), lte(key, 49)));
  }
  if (["cyclops", "aeolus", "scylla", "lotus", "calypso"].includes(p.trial) && lost && loss !== null && !out.some(c => c.id === "vary-endures")) out.push(condition("outlast", `Your next round outlasts ${loss} seconds.`, gte("seconds", loss + 1)));
  if (p.cause && p.cause.count > 1) {
    const key = `hit:${p.cause.name.toLowerCase().replace(/^(an?|the) /, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
    out.push(condition("cause-returns", `${p.cause.name.replace(/^./, c => c.toUpperCase())} strikes you again in your next round.`, gte(key, 1)));
    out.push(condition("cause-fails", `${p.cause.name.replace(/^./, c => c.toUpperCase())} does not touch you in your next round.`, lte(key, 0)));
  }
  if (p.trial === "lotus" && n(m.routeEfficiency) !== null) out.push(condition("route", `Your next route is at least ${Math.min(98, n(m.routeEfficiency)! + 8)}% efficient.`, gte("routeEfficiency", Math.min(98, n(m.routeEfficiency)! + 8))));
  if (p.trial === "lotus" && n(m.sailorsRescued) !== null && n(m.sailorsRescued)! < 3) out.push(condition("sailors", `You bring at least ${n(m.sailorsRescued)! + 1} sailors aboard.`, gte("sailorsRescued", n(m.sailorsRescued)! + 1)));
  if (p.trial === "sirens" && n(m.notesMissed)) out.push(condition("notes", `You miss fewer than ${n(m.notesMissed)} notes.`, lte("notesMissed", n(m.notesMissed)! - 1)));
  if ((p.trial === "circe" || p.trial === "bow") && n(m.margin) !== null && n(m.margin)! <= 0) out.push(condition("margin", `You finish ahead of ${p.trial === "circe" ? "Circe" : "Antinous"}.`, gte("margin", 1)));
  if (p.trial === "bow") out.push(condition("perfect", "At least one arrow threads all twelve axes.", gte("perfectArrows", 1)));
  if (p.trial === "calypso" && n(m.shoresReached) !== null && n(m.shoresReached)! < 5) out.push(condition("shores", `You reach at least ${n(m.shoresReached)! + 1} shores.`, gte("shoresReached", n(m.shoresReached)! + 1)));
  if (n(m.hitsTaken) !== null && n(m.hitsTaken)! > 0 && !["sirens", "circe", "bow"].includes(p.trial)) out.push(condition("fewer-hits", `You are struck fewer than ${n(m.hitsTaken)! + (n(m.hitsTaken) === 1 ? 1 : 0)} times.`, lte("hitsTaken", Math.max(0, n(m.hitsTaken)! - (n(m.hitsTaken) === 1 ? 0 : 1)))));
  out.push(condition("win", `You clear ${name} at the next attempt.`, gte("won", 1)));
  if (p.losses > p.wins) out.push(condition("fall", `${name} turns you back at the next attempt.`, lte("won", 0)));
  if (p.wins && p.bestScore !== null) out.push(condition("best", `You pass your best score of ${p.bestScore}.`, gte("score", p.bestScore + 1)));
  return out.slice(0, 6);
}

/** Every open prophecy whose moment has come, with its verdict: for settling, and for telling the player. */
export function settleAll(prophecies: Prophecy[], attempts: TrialAttempt[], settled: Record<string, ProphecyVerdict>): Record<string, ProphecyVerdict> {
  const next: Record<string, ProphecyVerdict> = {};
  for (const p of prophecies) {
    if (settled[p.id]) continue;
    const v = judge(p, attempts);
    if (isSettled(v)) next[p.id] = v;
  }
  return next;
}

/** The trial a new prophecy should concern: one asked for, else the one that costs most, else the next ahead. */
export function prophecyTrial(asked: TrialId | null, hardest: TrialProfile | null, next: TrialId | null, done: boolean): TrialId {
  if (asked) return asked;
  if (hardest && hardest.cleared === "pending") return hardest.trial;
  if (next) return next;
  return hardest?.trial ?? (done ? "bow" : "lotus");
}
