// Round records: what the telemetry writes and the round memory keeps. Every
// number here was measured in a real round; nothing is estimated.

import type { Difficulty, TrialId } from "../arcade/arcade.ts";

/** How a round was played. Only voyage rounds feed the averages. */
export type TrialMode = "voyage" | "practice" | "lab" | "race" | "hunt";
export type AttemptOutcome = "won" | "lost" | "drawn" | "abandoned";

/** One thing that went wrong, in words the game can stand behind, and where it happened. */
export type Setback = { at: number; cause: string; where?: string };
export type TrialEventKind = "start" | "milestone" | "setback" | "rival" | "decision" | "end";
export type TrialEvent = { at: number; kind: TrialEventKind; text: string };

/** One recorded round. `metrics` are the numbers; `labels` are the words that go with them. */
export type TrialAttempt = {
  id: string;
  trial: TrialId;
  mode: TrialMode;
  /** When the round ended (epoch ms). 0 for rounds carried over from an older save, whose date was never kept. */
  at: number;
  /** The voyage it belongs to. */
  voyage: string;
  difficulty: Difficulty;
  outcome: AttemptOutcome;
  seconds: number;
  score: number;
  /** The engine's own closing words: how it was won, or what ended it. */
  reason: string;
  metrics: Record<string, number>;
  labels: Record<string, string>;
  setbacks: Setback[];
  events: TrialEvent[];
  /** The rival's tactic, as the game chose it, and what it did. */
  rival: { tactic: string; did: string };
  /** What made this round stand out, worked out when it was recorded. */
  notables: string[];
  /** Carried over from the save's own last-two-attempts record rather than watched live. */
  imported?: boolean;
};

export type Voyage = { id: string; at: number };

/** Every round recorded for one player. */
export type MemoryData = {
  v: 1;
  voyages: Voyage[];
  attempts: TrialAttempt[];
  /** The save's own last rounds have been carried over once. */
  imported: boolean;
  /** Entry ids an account has not confirmed saving yet. */
  unsynced: string[];
};

export const MEMORY_LIMITS = { attempts: 160, voyages: 24, setbacks: 12, events: 16 };
