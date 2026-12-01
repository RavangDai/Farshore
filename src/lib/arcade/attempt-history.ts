// The player's last five rounds of every trial: what the adaptive pressure is
// read from (adaptive.ts), what the AI Lab shows, and what MongoDB keeps per
// player (server/attempts-api.ts). Kept on this device too, so play never
// waits on the database. Pure TypeScript, testable with `--experimental-strip-types`.

import { z } from "zod/v3";
import { trials, validSummary, type AttemptSummary, type Difficulty, type TrialId } from "./arcade.ts";

/** How many rounds per trial are kept. */
export const RECENT_KEEP = 5;
export const GUEST_HISTORY_KEY = "farshore-last5-v1";
export const historyKeyFor = (storageKey?: string) => (storageKey ? `${storageKey}:last5` : GUEST_HISTORY_KEY);
export const ATTEMPT_PLAYER_HEADER = "x-farshore-attempt-player";

/** One finished campaign or AI Lab round. Practice, demonstrations, the race and the hunt are not kept. */
export type RecentAttempt = {
  id: string;
  trial: TrialId;
  /** When it ended, ms since 1970. */
  at: number;
  mode: "voyage" | "lab";
  difficulty: Difficulty;
  outcome: "won" | "lost";
  seconds: number;
  score: number;
  hits: number;
  /** The furthest stage reached (progression.ts). */
  stage: 1 | 2 | 3;
  /** The adaptive pressure the round was played under, 0-1. */
  adapt: number;
  /** The arcade's summary of the round, which the rival's tactic is chosen from. */
  summary: AttemptSummary;
  /** The trial's own measurements (lane shares, accuracy, reaction...), at most 12. */
  metrics: Record<string, number>;
  /** What went wrong and where, at most 6. */
  setbacks: { at: number; cause: string; where?: string }[];
  /** How the round ended, in a few words. */
  reason: string;
};
export type AttemptHistory = Record<TrialId, RecentAttempt[]>;

const TRIAL = z.enum(trials.map(t => t.id) as [TrialId, ...TrialId[]]);
const num = z.number().finite();
const summarySchema = z.custom<AttemptSummary>(v => validSummary(v), "an attempt summary");
export const recentAttemptSchema = z.object({
  id: z.string().min(3).max(80),
  trial: TRIAL,
  at: num.min(0),
  mode: z.enum(["voyage", "lab"]),
  difficulty: z.enum(["easy", "normal", "hard"]),
  outcome: z.enum(["won", "lost"]),
  seconds: num.min(0).max(7200),
  score: num.min(0).max(10_000_000),
  hits: z.number().int().min(0).max(100),
  stage: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  adapt: num.min(0).max(1),
  summary: summarySchema,
  metrics: z.record(z.string().max(60), num).refine(m => Object.keys(m).length <= 12, "at most 12 metrics"),
  setbacks: z.array(z.object({ at: num.min(0), cause: z.string().max(120), where: z.string().max(160).optional() }).strict()).max(6),
  reason: z.string().max(240),
}).strict();

export function emptyHistory(): AttemptHistory {
  const h = {} as AttemptHistory;
  for (const t of trials) h[t.id] = [];
  return h;
}

/** Adds rounds, dropping repeats by id and keeping each trial's newest five, oldest first. */
export function addAttempts(history: AttemptHistory, attempts: RecentAttempt[]): AttemptHistory {
  const next = { ...history };
  for (const a of attempts) {
    const list = (next[a.trial] ?? []).filter(x => x.id !== a.id);
    next[a.trial] = [...list, a].sort((x, y) => x.at - y.at || compareIds(x.id, y.id)).slice(-RECENT_KEEP);
  }
  return next;
}

const compareIds = (a: string, b: string) => a === b ? 0 : a < b ? -1 : 1;

/** Everything both copies know, newest five per trial. */
export const mergeHistory = (a: AttemptHistory, b: AttemptHistory) => addAttempts(a, Object.values(b).flat());

/** Reads a stored history, keeping every sound round and dropping the rest. */
export function readHistory(raw: string | null): AttemptHistory {
  try {
    const v = JSON.parse(raw || "null");
    const list: unknown[] = Array.isArray(v?.attempts) ? v.attempts : [];
    return addAttempts(emptyHistory(), list.flatMap(x => { const r = recentAttemptSchema.safeParse(x); return r.success ? [r.data as RecentAttempt] : []; }));
  } catch { return emptyHistory(); }
}
export const writeHistory = (history: AttemptHistory, unsynced: string[]) => JSON.stringify({ v: 1, attempts: Object.values(history).flat(), unsynced });
/** Ids not yet saved to the database, from a stored history. */
export function readUnsynced(raw: string | null): string[] {
  try { const v = JSON.parse(raw || "null"); return Array.isArray(v?.unsynced) ? v.unsynced.filter((x: unknown): x is string => typeof x === "string").slice(-80) : []; } catch { return []; }
}

/** The rounds the rival's tactic is chosen from: the last five, else the save's own last two. */
export const tacticHistory = (history: AttemptHistory, trial: TrialId, fallback: AttemptSummary[]) =>
  history[trial]?.length ? history[trial].map(a => a.summary) : fallback;

/** A finished round as the history keeps it. */
export function recentAttempt(input: {
  id: string; trial: TrialId; at: number; mode: "voyage" | "lab"; difficulty: Difficulty; won: boolean; seconds: number; score: number;
  stage: number; adapt: number; summary: AttemptSummary; metrics?: Record<string, number>; setbacks?: { at: number; cause: string; where?: string }[]; reason?: string;
}): RecentAttempt {
  const metrics: Record<string, number> = {};
  for (const [k, v] of Object.entries(input.metrics ?? {})) {
    if (Object.keys(metrics).length >= 12) break;
    if (typeof v === "number" && Number.isFinite(v)) metrics[k.slice(0, 60)] = Math.round(v * 1000) / 1000;
  }
  return {
    id: input.id.slice(0, 80),
    trial: input.trial,
    at: input.at,
    mode: input.mode,
    difficulty: input.difficulty,
    outcome: input.won ? "won" : "lost",
    seconds: Math.max(0, Math.min(7200, Math.round(input.seconds * 10) / 10)),
    score: Math.max(0, Math.min(10_000_000, Math.round(input.score))),
    hits: Math.max(0, Math.min(100, Math.round(input.summary.hits))),
    stage: (Math.max(1, Math.min(3, Math.round(input.stage))) as 1 | 2 | 3),
    adapt: Math.max(0, Math.min(1, Math.round(input.adapt * 100) / 100)),
    summary: input.summary,
    metrics,
    setbacks: (input.setbacks ?? []).slice(-6).map(b => ({ at: Math.max(0, b.at), cause: b.cause.slice(0, 120), ...(b.where ? { where: b.where.slice(0, 160) } : {}) })),
    reason: (input.reason ?? "").slice(0, 240),
  };
}
