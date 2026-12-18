// RoundMemory: every round recorded for one player, which the AI Lab charts.
// Kept on this device under the player's own key (guests and each account never
// share one), and for a signed-in player also saved to their account. Every
// entry is written once and never edited, so merging two devices is a simple
// union. The storage keys and the database collection keep their old names so
// existing records still load.

import { z } from "zod/v3";
import { trials, type ArcadeSave, type AttemptSummary, type TrialId } from "../arcade/arcade.ts";
import { notablesOf } from "./notables.ts";
import type { AttemptDraft } from "./telemetry.ts";
import { MEMORY_LIMITS, type MemoryData, type TrialAttempt } from "./types.ts";

export const GUEST_MEMORY_KEY = "farshore-delphi-v1";
export const memoryKeyFor = (storageKey?: string) => (storageKey ? `${storageKey}:delphi` : GUEST_MEMORY_KEY);

const TRIAL = z.enum(trials.map(t => t.id) as [TrialId, ...TrialId[]]);
const id = z.string().min(3).max(80), text = (n: number) => z.string().max(n), num = z.number().finite();
export const attemptSchema = z.object({
  id, trial: TRIAL, mode: z.enum(["voyage", "practice", "lab", "race", "hunt"]), at: num.min(0), voyage: text(80), difficulty: z.enum(["easy", "normal", "hard"]),
  outcome: z.enum(["won", "lost", "drawn", "abandoned"]), seconds: num.min(0).max(7200), score: num.min(0).max(10_000_000), reason: text(240),
  metrics: z.record(text(60), num), labels: z.record(text(60), text(240)),
  setbacks: z.array(z.object({ at: num, cause: text(120), where: text(160).optional() }).strict()).max(24),
  events: z.array(z.object({ at: num, kind: z.enum(["start", "milestone", "setback", "rival", "decision", "end"]), text: text(200) }).strict()).max(32),
  rival: z.object({ tactic: text(120), did: text(260) }).strict(), notables: z.array(text(160)).max(8), imported: z.boolean().optional(),
}).strict();
const voyageSchema = z.object({ id, at: num }).strict();

/** What an account keeps. One small record each, saved once. */
export const ENTRY_KINDS = ["attempt", "voyage"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
export type MemoryEntry = { kind: EntryKind; id: string; at: number; body: unknown };
/** The body of an entry, checked; null when it is not a sound round record. */
export function parseEntry(kind: EntryKind, body: unknown): unknown | null {
  const schema = { attempt: attemptSchema, voyage: voyageSchema }[kind];
  if (!schema) return null;
  const r = schema.safeParse(body);
  return r.success ? r.data : null;
}

export const emptyMemory = (now = Date.now()): MemoryData => ({ v: 1, voyages: [{ id: `v-${now.toString(36)}`, at: now }], attempts: [], imported: false, unsynced: [] });

const keepValid = <T>(schema: z.ZodType<T>, list: unknown, max: number): T[] => (Array.isArray(list) ? list : []).flatMap(v => { const r = schema.safeParse(v); return r.success ? [r.data] : []; }).slice(-max);

/** Reads a stored memory, keeping every entry that is sound and dropping any that is not. */
export function readMemory(raw: string | null, now = Date.now()): MemoryData {
  const fresh = emptyMemory(now);
  try {
    const v = JSON.parse(raw || "null");
    if (!v || typeof v !== "object" || v.v !== 1) return fresh;
    const voyages = keepValid(voyageSchema, v.voyages, MEMORY_LIMITS.voyages);
    return {
      v: 1, voyages: voyages.length ? voyages : fresh.voyages,
      attempts: keepValid(attemptSchema, v.attempts, MEMORY_LIMITS.attempts) as TrialAttempt[],
      imported: v.imported === true,
      // Only round and voyage entries are still sent; older keys of other kinds are dropped.
      unsynced: Array.isArray(v.unsynced) ? v.unsynced.filter((x: unknown): x is string => typeof x === "string" && /^(attempt|voyage):/.test(x)).slice(-400) : [],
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
  return { ...data, attempts: add(data.attempts, "attempt", MEMORY_LIMITS.attempts), voyages: add(data.voyages, "voyage", MEMORY_LIMITS.voyages) };
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
export type MemoryOptions = { key: string; remote?: boolean; storage?: Storage | null; fetcher?: Fetcher; now?: () => number; newId?: () => string };
export type SyncState = "device" | "syncing" | "saved" | "pending";

const uuid = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
/** A batch stays well inside the server's request limit. */
const BATCH_BYTES = 15_000;
/** Where an account's copy of the rounds is kept. */
export const ROUNDS_API = "/api/rounds";

/**
 * The live store. React reads `data` through `subscribe`/`snapshot`; every
 * change is written to the device at once and, for an account, queued and sent
 * in small batches that may be repeated safely.
 */
export class RoundMemory {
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

  /** Records a finished (or abandoned) round. */
  recordAttempt(draft: AttemptDraft): TrialAttempt {
    const base = { ...draft, id: this.newId("a"), at: this.now(), voyage: this.voyage };
    const attempt: TrialAttempt = { ...base, notables: notablesOf(base, this.data.attempts) };
    const attempts = [...this.data.attempts, attempt].slice(-MEMORY_LIMITS.attempts);
    this.change({ ...this.data, attempts }, [["attempt", attempt.id]]);
    return attempt;
  }

  startVoyage() {
    const last = this.data.voyages[this.data.voyages.length - 1];
    // A voyage no round was ever played in is still the same voyage.
    if (!this.data.attempts.some(a => a.voyage === last.id)) return;
    const voyage = { id: this.newId("v"), at: this.now() };
    this.change({ ...this.data, voyages: [...this.data.voyages, voyage].slice(-MEMORY_LIMITS.voyages) }, [["voyage", voyage.id]]);
  }

  /** The first time an older save is met, its last rounds are carried over, once. */
  importSave(save: ArcadeSave) {
    if (this.data.imported) return;
    const found = this.data.attempts.length ? [] : importedAttempts(save, this.voyage);
    this.change({ ...this.data, imported: true, attempts: [...found, ...this.data.attempts] }, found.map(a => ["attempt", a.id]));
  }

  /** Forgets every recorded round. An account's copy goes too. */
  async forget(): Promise<boolean> {
    if (this.options.remote) {
      try {
        const r = await this.fetch(ROUNDS_API, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ what: "everything" }), signal: AbortSignal.timeout(15_000) });
        if (!r.ok) return false;
      } catch { return false; }
    }
    this.change({ ...emptyMemory(this.now()), imported: true });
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
      const r = await this.fetch(ROUNDS_API, { signal: AbortSignal.timeout(15_000) });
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
      await this.flush();
      return true;
    } catch { this.later(); return false; }
  }

  private allKeys(d: MemoryData) {
    return [...d.voyages.map(x => `voyage:${x.id}`), ...d.attempts.map(x => `attempt:${x.id}`)];
  }

  private entryOf(key: string): MemoryEntry | null {
    const at = key.indexOf(":"), kind = key.slice(0, at) as EntryKind, i = key.slice(at + 1), d = this.data;
    const list = { attempt: d.attempts, voyage: d.voyages }[kind] as { id: string; at: number }[] | undefined;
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
          const r = await this.fetch(ROUNDS_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entries }), signal: AbortSignal.timeout(15_000) });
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
