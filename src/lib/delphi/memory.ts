// OracleMemory: everything the Oracle remembers about one player. Kept on this
// device under the player's own key (guests and each account never share one),
// and for a signed-in player also saved to their account. Every entry is
// written once and never edited, so merging two devices is a simple union.

import { z } from "zod/v3";
import { trials, type ArcadeSave, type AttemptSummary, type TrialId } from "../arcade/arcade.ts";
import { notablesOf } from "./analysis.ts";
import { isSettled, settleAll } from "./prophecy.ts";
import type { AttemptDraft } from "./telemetry.ts";
import { MEMORY_LIMITS, defaultOraclePrefs, type MemoryData, type OraclePrefs, type OracleTurn, type Prophecy, type ProphecyVerdict, type TrialAttempt } from "./types.ts";

export const GUEST_MEMORY_KEY = "farshore-delphi-v1";
export const memoryKeyFor = (storageKey?: string) => (storageKey ? `${storageKey}:delphi` : GUEST_MEMORY_KEY);

const TRIAL = z.enum(trials.map(t => t.id) as [TrialId, ...TrialId[]]);
const id = z.string().min(3).max(80), text = (n: number) => z.string().max(n), num = z.number().finite();
const predicate = z.object({ metric: text(60), op: z.enum(["gte", "lte"]), value: num }).strict();
const conditionSchema = z.object({ id: text(40), text: text(200), premise: predicate.optional(), outcome: predicate, horizon: z.number().int().min(1).max(9) }).strict();
export const attemptSchema = z.object({
  id, trial: TRIAL, mode: z.enum(["voyage", "practice", "lab", "race", "hunt"]), at: num.min(0), voyage: text(80), difficulty: z.enum(["easy", "normal", "hard"]),
  outcome: z.enum(["won", "lost", "drawn", "abandoned"]), seconds: num.min(0).max(7200), score: num.min(0).max(10_000_000), reason: text(240),
  metrics: z.record(text(60), num), labels: z.record(text(60), text(240)),
  setbacks: z.array(z.object({ at: num, cause: text(120), where: text(160).optional() }).strict()).max(24),
  events: z.array(z.object({ at: num, kind: z.enum(["start", "milestone", "setback", "rival", "decision", "end"]), text: text(200) }).strict()).max(32),
  rival: z.object({ tactic: text(120), did: text(260) }).strict(), notables: z.array(text(160)).max(8), imported: z.boolean().optional(),
}).strict();
export const turnSchema = z.object({
  id, at: num, role: z.enum(["player", "oracle"]), kind: z.enum(["greeting", "question", "answer", "prophecy"]), text: text(2400),
  trial: TRIAL.optional(), evidence: z.array(text(200)).max(8).optional(), model: text(160).optional(), mock: z.boolean().optional(), withheld: z.number().int().min(0).max(40).optional(),
  sources: z.array(z.object({ title: text(200), ref: text(200), url: text(400), licence: text(80) }).strict()).max(4).optional(),
}).strict();
export const prophecySchema = z.object({
  id, at: num, trial: z.union([TRIAL, z.literal("voyage")]), title: text(80), text: text(320), advice: text(240), evidence: z.array(text(200)).max(8),
  condition: conditionSchema.nullable(), model: text(160), mock: z.boolean().optional(),
}).strict();
const verdictSchema = z.object({ status: z.enum(["awaiting", "fulfilled", "unfulfilled", "unproven"]), result: text(300), attemptId: text(80).optional(), settledAt: num.optional() }).strict();
const voyageSchema = z.object({ id, at: num }).strict(), visitSchema = z.object({ at: num }).strict();
const prefsSchema = z.object({ speak: z.boolean(), introSeen: z.boolean() });

/** What an account keeps. One small record each, saved once. */
export const ENTRY_KINDS = ["attempt", "turn", "prophecy", "verdict", "voyage"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
export type MemoryEntry = { kind: EntryKind; id: string; at: number; body: unknown };
/** The body of an entry, checked; null when it is not one the Oracle wrote. */
export function parseEntry(kind: EntryKind, body: unknown): unknown | null {
  const schema = { attempt: attemptSchema, turn: turnSchema, prophecy: prophecySchema, verdict: verdictSchema, voyage: voyageSchema }[kind];
  const r = schema.safeParse(body);
  return r.success ? r.data : null;
}

export const emptyMemory = (now = Date.now()): MemoryData => ({ v: 1, voyages: [{ id: `v-${now.toString(36)}`, at: now }], attempts: [], turns: [], prophecies: [], verdicts: {}, visits: [], prefs: defaultOraclePrefs(), imported: false, unsynced: [] });

const keepValid = <T>(schema: z.ZodType<T>, list: unknown, max: number): T[] => (Array.isArray(list) ? list : []).flatMap(v => { const r = schema.safeParse(v); return r.success ? [r.data] : []; }).slice(-max);

/** Reads a stored memory, keeping every entry that is sound and dropping any that is not. */
export function readMemory(raw: string | null, now = Date.now()): MemoryData {
  const fresh = emptyMemory(now);
  try {
    const v = JSON.parse(raw || "null");
    if (!v || typeof v !== "object" || v.v !== 1) return fresh;
    const voyages = keepValid(voyageSchema, v.voyages, MEMORY_LIMITS.voyages), prefs = prefsSchema.safeParse(v.prefs);
    const verdicts: MemoryData["verdicts"] = {};
    for (const [key, value] of Object.entries(v.verdicts && typeof v.verdicts === "object" ? v.verdicts : {})) { const r = verdictSchema.safeParse(value); if (r.success) verdicts[key] = r.data as ProphecyVerdict; }
    return {
      v: 1, voyages: voyages.length ? voyages : fresh.voyages,
      attempts: keepValid(attemptSchema, v.attempts, MEMORY_LIMITS.attempts) as TrialAttempt[], turns: keepValid(turnSchema, v.turns, MEMORY_LIMITS.turns) as OracleTurn[],
      prophecies: keepValid(prophecySchema, v.prophecies, MEMORY_LIMITS.prophecies) as Prophecy[], verdicts, visits: keepValid(visitSchema, v.visits, MEMORY_LIMITS.visits),
      prefs: prefs.success ? prefs.data as OraclePrefs : fresh.prefs, imported: v.imported === true, unsynced: Array.isArray(v.unsynced) ? v.unsynced.filter((x: unknown): x is string => typeof x === "string").slice(-400) : [],
    };
  } catch { return fresh; }
}

/** The save's own last two rounds per trial, as recordings with only what the save kept. Their dates were never stored. */
export function importedAttempts(save: ArcadeSave, voyage: string): TrialAttempt[] {
  const out: TrialAttempt[] = [];
  for (const t of trials) save.records[t.id].recent.forEach((r: AttemptSummary, i) => {
    const total = r.laneMs.reduce((a, b) => a + b, 0), pct = (n: number) => Math.round((n / total) * 100), metrics: Record<string, number> = { won: r.won ? 1 : 0 };
    if (r.timeMs !== undefined) metrics.seconds = Math.round(r.timeMs / 1000);
    if (r.score !== undefined) metrics.score = r.score;
    const labels: Record<string, string> = {};
    if (t.id === "cyclops" && total > 0) {
      Object.assign(metrics, { laneLeft: pct(r.laneMs[0]), laneMiddle: pct(r.laneMs[1]), laneRight: pct(r.laneMs[2]), laneTop: pct(Math.max(...r.laneMs)) });
      labels.favouriteLane = ["left", "middle", "right"][r.laneMs.indexOf(Math.max(...r.laneMs))];
    }
    if (["lotus", "cyclops", "aeolus", "scylla", "calypso"].includes(t.id)) metrics.hitsTaken = r.hits;
    if (t.id === "sirens") { metrics.notesMissed = r.misses; if (r.laneMisses) Object.assign(metrics, { missedRed: r.laneMisses[0], missedBlue: r.laneMisses[1], missedGreen: r.laneMisses[2], missedGold: r.laneMisses[3] }); }
    if (metrics.seconds === undefined) return;
    out.push({
      id: `import-${t.id}-${i}`, trial: t.id, mode: "voyage", at: 0, voyage, difficulty: r.difficulty ?? "normal", outcome: r.won ? "won" : "lost",
      seconds: metrics.seconds, score: r.score ?? 0, reason: r.won ? "A victory kept by the voyage save." : "A defeat kept by the voyage save.",
      metrics, labels, setbacks: [], events: [], rival: { tactic: "", did: "" }, notables: [], imported: true,
    });
  });
  return out;
}

/** Joins two memories of the same player: a union by id, in order, within the limits. */
export function mergeEntries(data: MemoryData, entries: MemoryEntry[]): MemoryData {
  const add = <T extends { id: string; at: number }>(list: T[], kind: EntryKind, max: number): T[] => {
    const seen = new Set(list.map(x => x.id));
    const extra = entries.filter(e => e.kind === kind && !seen.has(e.id)).flatMap(e => { const body = parseEntry(kind, e.body) as T | null; return body ? [body] : []; });
    return extra.length ? [...list, ...extra].sort((a, b) => a.at - b.at).slice(-max) : list;
  };
  const verdicts = { ...data.verdicts };
  for (const e of entries) if (e.kind === "verdict" && !verdicts[e.id]) { const body = parseEntry("verdict", e.body) as ProphecyVerdict | null; if (body) verdicts[e.id] = body; }
  return {
    ...data, verdicts, attempts: add(data.attempts, "attempt", MEMORY_LIMITS.attempts), turns: add(data.turns, "turn", MEMORY_LIMITS.turns),
    prophecies: add(data.prophecies, "prophecy", MEMORY_LIMITS.prophecies), voyages: add(data.voyages, "voyage", MEMORY_LIMITS.voyages),
  };
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
export type MemoryOptions = { key: string; remote?: boolean; storage?: Storage | null; fetcher?: Fetcher; now?: () => number; newId?: () => string };
export type SyncState = "device" | "syncing" | "saved" | "pending";

const uuid = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
/** A batch stays well inside the server's request limit. */
const BATCH_BYTES = 15_000;

/**
 * The live store. React reads `data` through `subscribe`/`snapshot`; every
 * change is written to the device at once and, for an account, queued and sent
 * in small batches that may be repeated safely.
 */
export class OracleMemory {
  private data: MemoryData;
  private readonly options: MemoryOptions;
  private readonly storage: Storage | null;
  private listeners = new Set<() => void>();
  private sending = false;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private connected = false;
  sync: SyncState;

  constructor(options: MemoryOptions) {
    this.options = options;
    this.storage = options.storage !== undefined ? options.storage : typeof localStorage === "undefined" ? null : localStorage;
    let raw: string | null = null;
    try { raw = this.storage?.getItem(options.key) ?? null; } catch { /* Storage is optional. */ }
    this.data = readMemory(raw, this.now());
    this.sync = options.remote ? "syncing" : "device";
  }

  private now() { return this.options.now ? this.options.now() : Date.now(); }
  private newId(prefix: string) { return `${prefix}-${(this.options.newId ?? uuid)()}`; }
  snapshot = () => this.data;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };

  private change(next: MemoryData, entries: [EntryKind, string][] = []) {
    const unsynced = this.options.remote && entries.length ? [...next.unsynced, ...entries.map(([k, i]) => `${k}:${i}`)].slice(-400) : next.unsynced;
    this.data = { ...next, unsynced };
    try { this.storage?.setItem(this.options.key, JSON.stringify(this.data)); } catch { /* Kept in this tab. */ }
    for (const l of this.listeners) l();
    if (this.options.remote && entries.length) void this.flush();
  }

  get voyage() { return this.data.voyages[this.data.voyages.length - 1].id; }

  /** Records a finished (or abandoned) round, and settles any prophecy it decides. Returns what it settled. */
  recordAttempt(draft: AttemptDraft): { attempt: TrialAttempt; settled: Record<string, ProphecyVerdict> } {
    const base = { ...draft, id: this.newId("a"), at: this.now(), voyage: this.voyage };
    const attempt: TrialAttempt = { ...base, notables: notablesOf(base, this.data.attempts) };
    const attempts = [...this.data.attempts, attempt].slice(-MEMORY_LIMITS.attempts);
    const settled = settleAll(this.data.prophecies, attempts, this.data.verdicts);
    this.change({ ...this.data, attempts, verdicts: { ...this.data.verdicts, ...settled } }, [["attempt", attempt.id], ...Object.keys(settled).map(i => ["verdict", i] as [EntryKind, string])]);
    return { attempt, settled };
  }

  addTurn(turn: Omit<OracleTurn, "id" | "at">): OracleTurn {
    const full: OracleTurn = { ...turn, id: this.newId("t"), at: this.now() };
    this.change({ ...this.data, turns: [...this.data.turns, full].slice(-MEMORY_LIMITS.turns) }, [["turn", full.id]]);
    return full;
  }

  saveProphecy(p: Prophecy) {
    if (this.data.prophecies.some(x => x.id === p.id)) return;
    this.change({ ...this.data, prophecies: [...this.data.prophecies, p].slice(-MEMORY_LIMITS.prophecies) }, [["prophecy", p.id]]);
  }

  /** Any verdict that can be settled now (after a merge, say) is settled now. */
  settle() {
    const settled = settleAll(this.data.prophecies, this.data.attempts, this.data.verdicts);
    const ids = Object.keys(settled).filter(i => isSettled(settled[i]));
    if (ids.length) this.change({ ...this.data, verdicts: { ...this.data.verdicts, ...settled } }, ids.map(i => ["verdict", i]));
  }

  startVoyage() {
    const last = this.data.voyages[this.data.voyages.length - 1];
    // A voyage no round was ever played in is still the same voyage.
    if (!this.data.attempts.some(a => a.voyage === last.id)) return;
    const voyage = { id: this.newId("v"), at: this.now() };
    this.change({ ...this.data, voyages: [...this.data.voyages, voyage].slice(-MEMORY_LIMITS.voyages) }, [["voyage", voyage.id]]);
  }

  visit() { this.change({ ...this.data, visits: [...this.data.visits, { at: this.now() }].slice(-MEMORY_LIMITS.visits) }); }
  setPrefs(prefs: Partial<OraclePrefs>) { this.change({ ...this.data, prefs: { ...this.data.prefs, ...prefs } }); }

  /** The first time an older save is met, its last rounds are carried over, once. */
  importSave(save: ArcadeSave) {
    if (this.data.imported) return;
    const found = this.data.attempts.length ? [] : importedAttempts(save, this.voyage);
    this.change({ ...this.data, imported: true, attempts: [...found, ...this.data.attempts] }, found.map(a => ["attempt", a.id]));
  }

  /** Forgets every conversation, or everything. An account's copy goes too. */
  async forget(what: "conversation" | "everything"): Promise<boolean> {
    if (this.options.remote) {
      try {
        const r = await this.fetch("/api/delphi/memory", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ what }), signal: AbortSignal.timeout(15_000) });
        if (!r.ok) return false;
      } catch { return false; }
    }
    if (what === "conversation") this.change({ ...this.data, turns: [], visits: [], unsynced: this.data.unsynced.filter(k => !k.startsWith("turn:")) });
    else this.change({ ...emptyMemory(this.now()), imported: true, prefs: this.data.prefs });
    return true;
  }

  // ---------------------------------------------------------------- account
  private fetch(url: string, init?: RequestInit) { return (this.options.fetcher ?? ((i, o) => fetch(i, o)))(url, init); }
  private setSync(state: SyncState) {
    if (this.sync === state) return;
    this.sync = state;
    // A new snapshot, so whoever shows the save state sees it change.
    this.data = { ...this.data };
    for (const l of this.listeners) l();
  }

  /** Brings the account's memory to this device, then sends whatever this device holds that the account does not. */
  async connect(): Promise<boolean> {
    if (!this.options.remote) return false;
    // Development mounts twice; opening again undoes the first close.
    this.disposed = false;
    this.setSync("syncing");
    try {
      const r = await this.fetch("/api/delphi/memory", { signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error("unavailable");
      const body = await r.json() as { entries?: MemoryEntry[] };
      const entries = Array.isArray(body.entries) ? body.entries : [];
      const known = new Set(entries.map(e => `${e.kind}:${e.id}`));
      // A new device starts with a blank voyage of its own; the account's real ones replace it.
      const blank = entries.some(e => e.kind === "voyage") && this.data.voyages.length === 1 && !this.data.attempts.some(a => a.voyage === this.voyage);
      const merged = mergeEntries(blank ? { ...this.data, voyages: [] } : this.data, entries);
      if (!merged.voyages.length) merged.voyages = this.data.voyages;
      this.connected = true;
      this.data = { ...merged, unsynced: this.allKeys(merged).filter(k => !known.has(k)) };
      this.change(this.data);
      this.settle();
      await this.flush();
      return true;
    } catch { this.later(); return false; }
  }

  private allKeys(d: MemoryData) {
    return [...d.voyages.map(x => `voyage:${x.id}`), ...d.attempts.map(x => `attempt:${x.id}`), ...d.turns.map(x => `turn:${x.id}`), ...d.prophecies.map(x => `prophecy:${x.id}`), ...Object.keys(d.verdicts).map(i => `verdict:${i}`)];
  }

  private entryOf(key: string): MemoryEntry | null {
    const at = key.indexOf(":"), kind = key.slice(0, at) as EntryKind, i = key.slice(at + 1), d = this.data;
    if (kind === "verdict") { const v = d.verdicts[i]; return v ? { kind, id: i, at: v.settledAt ?? 0, body: v } : null; }
    const list = { attempt: d.attempts, turn: d.turns, prophecy: d.prophecies, voyage: d.voyages }[kind] as { id: string; at: number }[] | undefined;
    const found = list?.find(x => x.id === i);
    return found ? { kind, id: i, at: found.at, body: found } : null;
  }

  private async flush() {
    if (!this.options.remote || this.sending || this.disposed) return;
    this.sending = true;
    try {
      while (this.data.unsynced.length) {
        this.setSync("syncing");
        const keys: string[] = [], entries: MemoryEntry[] = [];
        let bytes = 0;
        for (const key of this.data.unsynced) {
          const e = this.entryOf(key), size = e ? JSON.stringify(e).length : 0;
          if (entries.length && bytes + size > BATCH_BYTES) break;
          keys.push(key);
          if (e) { entries.push(e); bytes += size; }
          if (entries.length >= 25) break;
        }
        if (entries.length) {
          const r = await this.fetch("/api/delphi/memory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entries }), signal: AbortSignal.timeout(15_000) });
          if (!r.ok) throw new Error("unavailable");
        }
        const done = new Set(keys);
        this.change({ ...this.data, unsynced: this.data.unsynced.filter(k => !done.has(k)) });
      }
      this.setSync("saved");
    } catch { this.later(); } finally { this.sending = false; }
  }

  private later() {
    this.setSync("pending");
    if (this.retry || this.disposed) return;
    this.retry = setTimeout(() => { this.retry = null; void (this.connected ? this.flush() : this.connect()); }, 30_000);
  }

  dispose() { this.disposed = true; if (this.retry) clearTimeout(this.retry); this.retry = null; }
}
