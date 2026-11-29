// Scylla's phase planner.
//
// Scylla's six heads strike along three lanes (high, middle, low); Odysseus'
// shield guards one lane at a time and is lowered while he rows. Between the
// boss phases this controller decides how the next phase will attack: which
// lanes to favour, in what order, whether heads strike in combinations, and
// whether Charybdis surges while a strike is warned. It decides once per
// phase, never per strike, and play never waits on it.
//
// Every option is scored from what the game measured of the player:
//   - strikes landed and blocked in each lane (Laplace-smoothed),
//   - where the shield rests (time-weighted, decaying),
//   - how long the shield takes to reach a warned lane,
//   - how much of each warning the player spends rowing.
// Options that need evidence the game does not have yet are withheld, and
// every option keeps the fairness bounds: at most half of a phase's strikes on
// one lane, every strike warned before it flies, and strikes in a combination
// spaced far enough apart to move the shield between them.

import { openMenu, type DecisionMenu, type Facts } from "../arcade/decisions.ts";
import type { PlanId } from "../arcade/arcade.ts";
import { meanReaction, type PlayerModel } from "./player-model.ts";
import { commitDecision, logEvent, pct, recordOutcome, type AIRuntime, type Candidate, type Chooser, type Difficulty, type Reading } from "./types.ts";

export const GUARD_NAMES = ["high", "middle", "low"] as const;
export const guardName = (lane: number) => GUARD_NAMES[lane] ?? "unknown";

export type StrategyId = "steady" | "ladder" | "weak" | "around" | "twins" | "pairs" | "surge";
export type LaneOrder = "deficit" | "ladder" | "alternate";

/** How a phase attacks. */
export type ScyllaStrategy = {
  id: StrategyId;
  label: string;
  /** The share of the phase's strikes aimed at each lane, high to low. */
  weights: [number, number, number];
  order: LaneOrder;
  /** Every `comboEvery`-th attack is a combination of `comboSize` strikes (0: never). */
  comboEvery: number;
  comboSize: number;
  /** Charybdis pulls harder while a strike is being warned. */
  surge: boolean;
};

/** What the planner is shown of the round. */
export type ScyllaView = {
  at: number;
  phase: number;
  laneHits: number[];
  laneBlocks: number[];
  perfects: number;
  hull: number;
  escape: number;
  /** ms of warnings so far, and how many of them the player spent rowing. */
  warnedMs: number;
  warnedRowMs: number;
};

export type ScyllaProposal = ScyllaStrategy & { score: number; withheld?: string; features: Facts; forecast: number };
export type ScyllaEvaluation = {
  phase: number;
  proposals: ScyllaProposal[];
  candidates: Candidate[];
  observations: Reading[];
  memory: Reading[];
  weakest: number | null;
  resting: number | null;
};

/** The most strikes of a phase any one lane may take. */
export const MAX_LANE_SHARE = 0.5;
/** Evidence a lane needs before a plan may lean on it. */
const MIN_JUDGED = 2;
/** ms of shield-resting data before the resting lane counts. */
const MIN_REST_MS = 6000;

export function scyllaPolicy(difficulty: Difficulty, adaptive: boolean) {
  return {
    algorithm: adaptive
      ? "Phase planner: scores each attack plan from your block record per lane, where your shield rests, your reaction to warnings and your rowing"
      : "Phase planner on fixed rules: steady or ladder strikes, combinations in the last phase",
    difficulty,
  };
}

/** Combination size by phase (1-3) and difficulty tier. */
export const comboSizeFor = (phase: number, tier: number) => (phase <= 1 ? 1 : phase === 2 ? 2 : [2, 3, 3][tier]);

const even: [number, number, number] = [1 / 3, 1 / 3, 1 / 3];
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Landing chance per lane from the record so far, Laplace-smoothed. */
export function landingChance(view: Pick<ScyllaView, "laneHits" | "laneBlocks">) {
  return [0, 1, 2].map(l => (view.laneHits[l] + 1) / (view.laneHits[l] + view.laneBlocks[l] + 2));
}

/** Share of the time the shield has rested in each lane, with the total ms observed. */
export function restingShares(model: PlayerModel) {
  const total = model.occupancy.reduce((a, b) => a + b, 0);
  return { total, shares: model.occupancy.map(o => (total > 0 ? o / total : 1 / 3)) };
}

const describeWeights = (w: number[]) => w.map((x, l) => `${guardName(l)} ${Math.round(x * 100)}%`).join(" · ");

/**
 * Score the attack plans Scylla could use in `phase`, from the player's
 * record. Deterministic: the same record always produces the same scores.
 */
export function evaluateScylla(model: PlayerModel, view: ScyllaView, difficulty: Difficulty, adaptive: boolean, planId: PlanId, previous: StrategyId | null): ScyllaEvaluation {
  const tier = ["easy", "normal", "hard"].indexOf(difficulty);
  const phase = Math.max(1, Math.min(3, view.phase));
  const p = landingChance(view);
  const judged = [0, 1, 2].map(l => view.laneHits[l] + view.laneBlocks[l]);
  const totalJudged = judged.reduce((a, b) => a + b, 0);
  const blockRate = totalJudged ? (view.laneBlocks.reduce((a, b) => a + b, 0) / totalJudged) : null;
  const meanP = (p[0] + p[1] + p[2]) / 3;
  const evidenced = [0, 1, 2].filter(l => judged[l] >= MIN_JUDGED);
  const weakest = evidenced.length ? evidenced.reduce((a, b) => (p[b] > p[a] ? b : a)) : null;
  const rest = restingShares(model);
  const resting = rest.total >= MIN_REST_MS ? rest.shares.indexOf(Math.max(...rest.shares)) : null;
  const reaction = meanReaction(model);
  const rowWarned = view.warnedMs > 1500 ? view.warnedRowMs / view.warnedMs : null;
  const comboSize = comboSizeFor(phase, tier);
  const forecastOf = (w: number[]) => w[0] * p[0] + w[1] * p[1] + w[2] * p[2];

  const make = (s: ScyllaStrategy, base: number, extra: Facts, withheld?: string): ScyllaProposal => {
    const weights = s.weights.map(round2) as [number, number, number];
    const forecast = forecastOf(weights);
    let score = base;
    if (previous === s.id) score -= 8;
    // The declared plan leans the scores toward its own idea.
    if (planId === "patrol" && (s.id === "ladder" || s.id === "around" || s.id === "steady")) score += 8;
    if (planId === "pincer" && (s.id === "twins" || s.id === "pairs")) score += 10;
    if (planId === "undertow" && s.surge) score += 12;
    return {
      ...s,
      weights,
      score: Math.round(score * 10) / 10,
      forecast,
      ...(withheld ? { withheld } : {}),
      features: {
        lanes: describeWeights(weights),
        order: s.order === "ladder" ? "high, middle, low, middle, in turn" : s.order === "alternate" ? "alternating between the two outer lanes" : "the lane furthest behind its share next",
        combinations: s.comboEvery ? `${s.comboSize} strikes together, every ${s.comboEvery === 1 ? "attack" : `${s.comboEvery === 2 ? "second" : "third"} attack`}` : "single strikes",
        undertow: s.surge ? "Charybdis surges while a strike is warned" : "Charybdis pulls steadily",
        forecast: totalJudged ? `about ${pct(forecast)} of strikes land, from ${totalJudged} judged` : "no strikes judged yet",
        ...extra,
      },
    };
  };

  // Combinations are part of every plan in the last phase.
  const proposals: ScyllaProposal[] = [];

  proposals.push(make(
    { id: "steady", label: "Even strikes on all three lanes", weights: even, order: "deficit", comboEvery: phase >= 3 ? 2 : 0, comboSize, surge: false },
    38 + (tier === 0 ? 8 : 0),
    { why: "the fairness floor: every lane equally" },
  ));
  proposals.push(make(
    { id: "ladder", label: "A ladder: high, middle, low, middle", weights: even, order: "ladder", comboEvery: phase >= 3 ? 2 : 0, comboSize, surge: false },
    40 - (blockRate !== null ? 10 * blockRate : 0) + (phase === 1 ? 4 : 0),
    { why: blockRate !== null ? `a readable pattern; you have blocked ${pct(blockRate)} so far` : "a readable pattern for a first phase" },
  ));

  if (adaptive) {
    // Lean on the lane the record says you defend worst.
    if (weakest !== null && p[weakest] > meanP + 0.05) {
      const w = [0.25, 0.25, 0.25] as [number, number, number];
      w[weakest] = MAX_LANE_SHARE;
      proposals.push(make(
        { id: "weak", label: `Lean on the ${guardName(weakest)} lane`, weights: w, order: "deficit", comboEvery: phase >= 3 ? 2 : phase === 2 ? 3 : 0, comboSize, surge: false },
        30 + 100 * (forecastOf(w) - meanP) + 2 * judged[weakest],
        { evidence: `${view.laneHits[weakest]} of ${judged[weakest]} ${guardName(weakest)} strikes landed` },
      ));
    } else {
      proposals.push(make(
        { id: "weak", label: "Lean on your weakest lane", weights: even, order: "deficit", comboEvery: 0, comboSize, surge: false },
        0, {}, weakest === null ? `needs ${MIN_JUDGED} judged strikes in a lane` : "no lane stands out yet",
      ));
    }
    // Strike where the shield rarely rests.
    if (resting !== null && rest.shares[resting] >= 0.45) {
      const w = [0.425, 0.425, 0.425] as [number, number, number];
      w[resting] = 0.15;
      proposals.push(make(
        { id: "around", label: `Strike around your ${guardName(resting)} guard`, weights: w, order: "deficit", comboEvery: phase >= 3 ? 2 : 0, comboSize, surge: false },
        30 + 45 * (rest.shares[resting] - 1 / 3) + (phase === 1 ? 4 : 0),
        { evidence: `your shield rested ${guardName(resting)} ${pct(rest.shares[resting])} of the time` },
      ));
    } else {
      proposals.push(make(
        { id: "around", label: "Strike around your resting guard", weights: even, order: "deficit", comboEvery: 0, comboSize, surge: false },
        0, {}, rest.total < MIN_REST_MS ? "needs more time watching your shield" : "your shield moves evenly",
      ));
    }
    if (phase >= 2) {
      // The outer lanes, alternately: the longest shield move, every time.
      const slow = reaction !== null ? Math.max(0, Math.min(20, (reaction - 280) / 12)) : 0;
      proposals.push(make(
        { id: "twins", label: "Twin heads: high and low in turn", weights: [0.45, 0.1, 0.45], order: "alternate", comboEvery: phase >= 3 ? 2 : 0, comboSize, surge: false },
        34 + slow,
        { evidence: reaction !== null ? `your shield reaches a warned lane in about ${Math.round(reaction)} ms` : "reaction not measured yet" },
      ));
      proposals.push(make(
        { id: "pairs", label: `Combinations of ${comboSize}`, weights: even, order: "deficit", comboEvery: phase >= 3 ? 1 : 2, comboSize, surge: false },
        32 + 25 * (1 - (blockRate ?? 0.5)) + (phase >= 3 ? 8 : 0),
        { evidence: blockRate !== null ? `you have blocked ${pct(blockRate)} of strikes` : "no strikes judged yet" },
      ));
    }
    if (phase >= 2 || planId === "undertow") {
      const still = rowWarned !== null ? 1 - rowWarned : 0.5;
      proposals.push(make(
        { id: "surge", label: "Charybdis surges with every warning", weights: even, order: "deficit", comboEvery: phase >= 3 ? 2 : 0, comboSize, surge: true },
        30 + 30 * still,
        { evidence: rowWarned !== null ? `you row through ${pct(rowWarned)} of a warning` : "rowing during warnings not measured yet" },
        tier === 0 && phase === 1 ? "no surges in the first phase on Easy" : undefined,
      ));
    }
  }

  const candidates: Candidate[] = proposals.map(s => ({ action: `plan:${s.id}`, score: s.withheld ? -1 : s.score, note: s.withheld ?? s.label }));
  const observations: Reading[] = [
    { key: "record", label: "Strikes landed / blocked", value: GUARD_NAMES.map((n, l) => `${n} ${view.laneHits[l]}/${view.laneBlocks[l]}`).join(" · ") },
    { key: "rest", label: "Where your shield rests", value: rest.total >= 1000 ? GUARD_NAMES.map((n, l) => `${n} ${pct(rest.shares[l])}`).join(" · ") : "not measured yet" },
    { key: "reaction", label: "Shield to a warned lane", value: reaction !== null ? `${Math.round(reaction)} ms` : "not measured yet" },
    { key: "rowing", label: "Rowing through warnings", value: rowWarned !== null ? pct(rowWarned) : "not measured yet" },
  ];
  const memory: Reading[] = [
    { key: "phase", label: "Phase", value: `${phase} of 3` },
    { key: "hull", label: "Hull", value: `${view.hull} of 5` },
    { key: "escape", label: "Escape", value: `${Math.round(view.escape)}%` },
  ];
  return { phase, proposals, candidates, observations, memory, weakest, resting };
}

/** The plans worth offering for a phase: the best four that are not withheld. */
export function scyllaMenu(evaluation: ScyllaEvaluation, id: string, at: number): DecisionMenu | null {
  const open = evaluation.proposals.filter(p => !p.withheld).sort((a, b) => b.score - a.score).slice(0, 4);
  if (open.length < 1) return null;
  return openMenu(
    id,
    `Scylla's plan for phase ${evaluation.phase}`,
    { phase: evaluation.phase, ...Object.fromEntries(evaluation.observations.map(o => [o.label.toLowerCase(), o.value])) },
    open.map(p => ({ id: p.id, label: p.label, features: p.features, score: p.score })),
    at,
  );
}

export function proposalOf(evaluation: ScyllaEvaluation | null, id: string) {
  return evaluation?.proposals.find(p => p.id === id && !p.withheld) ?? null;
}

/**
 * Commit the plan for a phase: the pick (the model's, or the game's own top
 * option) is recorded with every candidate and the evidence behind it.
 */
export function commitScylla(
  ai: AIRuntime,
  evaluation: ScyllaEvaluation,
  at: number,
  pick?: { optionId: string; chooser: Chooser; reason?: string; summary?: string },
): ScyllaStrategy & { decisionId: string } {
  const open = evaluation.proposals.filter(p => !p.withheld);
  const best = open.reduce((a, b) => (b.score > a.score ? b : a), open[0]);
  const chosen = (pick && open.find(p => p.id === pick.optionId)) || best;
  const evidence = typeof chosen.features.evidence === "string" ? ` (${chosen.features.evidence})` : "";
  const account = `Phase ${evaluation.phase}: ${chosen.label.toLowerCase()}${evidence}. Lanes ${chosen.features.lanes}; ${chosen.features.combinations}; ${chosen.features.undertow}.`;
  const decision = commitDecision(ai, at, {
    algorithm: ai.algorithm,
    state: "preparing",
    observations: evaluation.observations,
    memory: evaluation.memory,
    candidates: evaluation.candidates.map(c => ({ ...c })),
    selectedAction: `Phase ${evaluation.phase}: ${chosen.label}`,
    selectedCandidate: `plan:${chosen.id}`,
    reason: pick?.reason ? `${pick.reason} ${account}` : account,
    summary: pick?.summary ?? `${chosen.label}${evidence}`,
    ...(pick ? { chooser: pick.chooser } : {}),
  });
  logEvent(ai, at, "telegraph", `Phase ${evaluation.phase} plan: ${chosen.label}`, decision.id);
  const { id, label, weights, order, comboEvery, comboSize, surge } = chosen;
  return { id, label, weights: [...weights] as [number, number, number], order, comboEvery, comboSize, surge, decisionId: decision.id };
}

/** Close a phase: how its plan fared against the player. */
export function closePhase(ai: AIRuntime, at: number, decisionId: string, landed: number, total: number) {
  if (!decisionId || total <= 0) return;
  recordOutcome(ai, at, decisionId, landed / total >= 0.34 ? "hit" : "blocked", `${landed} of ${total} strikes landed in this phase`);
}
