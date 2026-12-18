// The AI Lab's record of a demonstration run: every decision the rival made,
// a score sample over time, and where the player spent their time. Read from
// the engine's own records while the run plays; nothing here is estimated.
//
// Pure TypeScript so it is testable with `node --experimental-strip-types`.

import type { Difficulty, TrialId } from "../arcade/arcade.ts";
import type { AIDecision, AIRuntime } from "./types.ts";

export type TraceCandidate = { action: string; score: number; chosen: boolean; note?: string };
export type TraceDecision = {
  id: string;
  /** Game time in ms. */
  at: number;
  algorithm: string;
  action: string;
  candidates: TraceCandidate[];
  reason: string;
  readings: { label: string; value: string }[];
  /** Only when a probability model produced one. */
  confidence?: number;
  target?: string;
  outcome?: string;
  outcomeNote?: string;
  /** Set when the decision came from one of the game's checked menus. */
  chooser?: "game";
};
export type TraceSample = { t: number; score: number };
/** Lanes: time (ms) or misses per lane. Grid: visits per cell, row-major. */
export type TraceHeat =
  | { kind: "lanes"; labels: string[]; values: number[]; unit: "ms" | "misses"; title: string }
  | { kind: "grid"; w: number; h: number; values: number[]; title: string };
export type RunTrace = {
  id: number;
  trial: TrialId;
  difficulty: Difficulty;
  seed: number;
  /** Wall-clock start (epoch ms), for the decision table's times. */
  startedAt: number;
  agent: string | null;
  algorithm: string | null;
  decisions: TraceDecision[];
  samples: TraceSample[];
  heat: TraceHeat | null;
  elapsed: number;
  score: number;
  won: boolean | null;
  /** The engine's own count of forecasts it made and how many came true, when it makes any. */
  forecast?: { right: number; total: number };
};

export const TRACE_DECISIONS = 160;
export const TRACE_SAMPLES = 180;
const SAMPLE_EVERY_MS = 500;

export function traceDecision(d: AIDecision): TraceDecision {
  const candidates = d.candidates.slice(0, 8).map(c => ({ action: c.action, score: Math.round(c.score * 10) / 10, chosen: !!c.chosen || (d.selectedCandidate !== undefined && c.action === d.selectedCandidate), ...(c.note ? { note: c.note.slice(0, 120) } : {}) }));
  return {
    id: d.id,
    at: d.at,
    algorithm: d.algorithm,
    action: d.selectedAction,
    candidates,
    reason: d.reason,
    readings: d.observations.slice(0, 4).map(r => ({ label: r.label, value: r.value })),
    ...(typeof d.confidence === "number" ? { confidence: d.confidence } : {}),
    ...(d.target ? { target: d.target } : {}),
    ...(d.outcome ? { outcome: d.outcome } : {}),
    ...(d.outcomeNote ? { outcomeNote: d.outcomeNote } : {}),
    ...(d.chooser ? { chooser: d.chooser.by } : {}),
  };
}

/** What the recorder is shown on each engine step. */
export type LabFrame = {
  elapsed: number;
  score: number;
  runtime: AIRuntime | null;
  /** The lane the player occupies (runner) or guards (strait), with the lane names. */
  lane?: { index: number; labels: string[]; title: string };
  /** The player's cell on a grid board. */
  cell?: { x: number; y: number; w: number; h: number; title: string };
};

/**
 * Collects one run. `observe` is called on every engine step; decisions are
 * kept by id (an outcome that arrives later updates its row), score is
 * sampled every half second of game time, and lane time or cell visits are
 * accumulated for the heatmap.
 */
export class LabRecorder {
  readonly trace: RunTrace;
  private index = new Map<string, number>();
  private lastSample = -Infinity;
  private lastAt = 0;
  private lastCell = -1;

  constructor(meta: { id: number; trial: TrialId; difficulty: Difficulty; seed: number; startedAt?: number }) {
    this.trace = { id: meta.id, trial: meta.trial, difficulty: meta.difficulty, seed: meta.seed, startedAt: meta.startedAt ?? Date.now(), agent: null, algorithm: null, decisions: [], samples: [], heat: null, elapsed: 0, score: 0, won: null };
  }

  observe(f: LabFrame) {
    const t = this.trace, dt = Math.max(0, f.elapsed - this.lastAt);
    this.lastAt = f.elapsed;
    t.elapsed = f.elapsed;
    t.score = f.score;
    if (f.runtime) {
      t.agent = f.runtime.agentName;
      t.algorithm = f.runtime.algorithm;
      for (const d of f.runtime.decisions) {
        const at = this.index.get(d.id);
        if (at === undefined) {
          if (t.decisions.length >= TRACE_DECISIONS) continue;
          this.index.set(d.id, t.decisions.length);
          t.decisions.push(traceDecision(d));
        } else if (d.outcome && !t.decisions[at].outcome) {
          t.decisions[at] = { ...t.decisions[at], outcome: d.outcome, ...(d.outcomeNote ? { outcomeNote: d.outcomeNote } : {}) };
        }
      }
    }
    if (f.elapsed - this.lastSample >= SAMPLE_EVERY_MS && t.samples.length < TRACE_SAMPLES) {
      this.lastSample = f.elapsed;
      t.samples.push({ t: Math.round(f.elapsed), score: Math.round(f.score) });
    }
    if (f.lane && f.lane.index >= 0 && f.lane.index < f.lane.labels.length) {
      if (!t.heat || t.heat.kind !== "lanes") t.heat = { kind: "lanes", labels: f.lane.labels, values: f.lane.labels.map(() => 0), unit: "ms", title: f.lane.title };
      t.heat.values[f.lane.index] += dt;
    }
    if (f.cell && f.cell.w > 0 && f.cell.h > 0) {
      if (!t.heat || t.heat.kind !== "grid") t.heat = { kind: "grid", w: f.cell.w, h: f.cell.h, values: Array(f.cell.w * f.cell.h).fill(0), title: f.cell.title };
      const i = f.cell.y * f.cell.w + f.cell.x;
      // A visit is counted when the player steps onto a cell, not per frame.
      if (i !== this.lastCell && i >= 0 && i < t.heat.values.length) { t.heat.values[i] += 1; this.lastCell = i; }
    }
  }

  /** Closes the run with its result; `misses` replaces the heat with missed notes per lane, where the engine counts them. */
  finish(result: { won: boolean; elapsed: number; score: number; misses?: { labels: string[]; values: number[]; title: string }; forecast?: { right: number; total: number } }) {
    const t = this.trace;
    t.won = result.won;
    if (result.forecast && result.forecast.total > 0) t.forecast = { ...result.forecast };
    t.elapsed = result.elapsed;
    t.score = result.score;
    if (result.misses && result.misses.values.some(v => v > 0)) t.heat = { kind: "lanes", labels: result.misses.labels, values: result.misses.values, unit: "misses", title: result.misses.title };
    if (t.heat?.kind === "lanes" && t.heat.unit === "ms") t.heat.values = t.heat.values.map(v => Math.round(v));
    return t;
  }
}

/** How often each chosen action was played, most frequent first. Actions are grouped by their name before any colon detail. */
export function actionDistribution(decisions: TraceDecision[]): { action: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const d of decisions) {
    const key = d.action.replace(/\s*\(.*\)\s*$/, "").trim() || d.action;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([action, count]) => ({ action, count })).sort((a, b) => b.count - a.count);
}

/** Share of resolved predictions that came true, or null when the rival made none. */
export function forecastHits(decisions: TraceDecision[]): { right: number; total: number } | null {
  const judged = decisions.filter(d => d.outcome === "correct" || d.outcome === "wrong");
  return judged.length ? { right: judged.filter(d => d.outcome === "correct").length, total: judged.length } : null;
}

/** Forecasts over several runs: the engines' own counts where kept, else the rows judged right or wrong. */
export function forecastTotals(traces: RunTrace[]): { right: number; total: number } | null {
  let right = 0, total = 0;
  for (const t of traces) {
    const f = t.forecast ?? forecastHits(t.decisions);
    if (f) { right += f.right; total += f.total; }
  }
  return total ? { right, total } : null;
}
