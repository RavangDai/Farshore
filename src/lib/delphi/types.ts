// The Oracle of Delphi's shared shapes. Everything the Oracle knows is plain
// data recorded from real rounds: these types are what the telemetry writes,
// what memory keeps, and what the context builder reads. Nothing here holds a
// number the game did not measure.

import type { Difficulty, TrialId } from "../arcade/arcade.ts";

/** How a round was played. Only voyage rounds settle prophecies or feed the averages. */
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

export type PredicateOp = "gte" | "lte";
/** One measurable claim about an attempt's metrics. */
export type Predicate = { metric: string; op: PredicateOp; value: number };
/**
 * What would make a prophecy true. The game writes these from the player's own
 * record and the model picks one by id; the model never writes or judges one.
 */
export type ProphecyCondition = {
  id: string;
  /** The sign in plain words, as printed on the card. */
  text: string;
  /** When set, only a round in which this holds can settle the prophecy. */
  premise?: Predicate;
  outcome: Predicate;
  /** How many counted rounds may pass before an unmet premise leaves it unproven. */
  horizon: number;
};

export type ProphecyTrial = TrialId | "voyage";
export type Prophecy = {
  id: string;
  at: number;
  trial: ProphecyTrial;
  title: string;
  text: string;
  advice: string;
  /** The recorded facts the prophecy was read from, word for word as the game wrote them. */
  evidence: string[];
  condition: ProphecyCondition | null;
  model: string;
  /** Written by the test service, not a model. */
  mock?: boolean;
};

export type ProphecyStatus = "awaiting" | "fulfilled" | "unfulfilled" | "unproven";
export type ProphecyVerdict = {
  status: ProphecyStatus;
  /** What actually happened, in the game's own numbers; empty while awaiting. */
  result: string;
  /** The round that settled it. */
  attemptId?: string;
  settledAt?: number;
};

export type OracleTurnKind = "greeting" | "question" | "answer" | "prophecy";
export type OracleTurn = {
  id: string;
  at: number;
  role: "player" | "oracle";
  kind: OracleTurnKind;
  text: string;
  /** The trial the exchange was about, when there was one. */
  trial?: TrialId;
  /** VISION SOURCE: the recorded facts behind the answer. */
  evidence?: string[];
  model?: string;
  mock?: boolean;
  /** Sentences the game set aside because the record did not support them. */
  withheld?: number;
  /** The scrolls of the Oracle's library an answer about the myth drew on. */
  sources?: ScrollSource[];
};
/** A passage of the Oracle's library, as an answer cites it. */
export type ScrollSource = { title: string; ref: string; url: string; licence: string };

export type OraclePrefs = { speak: boolean; introSeen: boolean };
export const defaultOraclePrefs = (): OraclePrefs => ({ speak: true, introSeen: false });

export type Voyage = { id: string; at: number };
export type OracleVisit = { at: number };

/** Everything the Oracle remembers about one player. */
export type MemoryData = {
  v: 1;
  voyages: Voyage[];
  attempts: TrialAttempt[];
  turns: OracleTurn[];
  prophecies: Prophecy[];
  verdicts: Record<string, ProphecyVerdict>;
  visits: OracleVisit[];
  prefs: OraclePrefs;
  /** The save's own last rounds have been carried over once. */
  imported: boolean;
  /** Entry ids an account has not confirmed saving yet. */
  unsynced: string[];
};

export const MEMORY_LIMITS = { attempts: 160, turns: 120, prophecies: 80, visits: 40, voyages: 24, setbacks: 12, events: 16 };
