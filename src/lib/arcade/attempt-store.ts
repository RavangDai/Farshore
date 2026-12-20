// The browser's copy of the player's last five rounds of every trial, kept in
// sync with MongoDB through /api/attempts. The device copy is written first,
// so play never waits on the database; rounds not yet saved are retried on the
// next round or visit. With no database (or in no-internet mode) the device
// copy is all there is, and `storage` says so. With no fetcher at all
// (FARSHORE ARCADE, which has no database) nothing is sent or waits to be.

import { ATTEMPT_PLAYER_HEADER, addAttempts, emptyHistory, readHistory, readUnsynced, recentAttemptSchema, writeHistory, type AttemptHistory, type RecentAttempt } from "./attempt-history.ts";
import type { TrialId } from "./arcade.ts";

export type AttemptSnapshot = {
  history: AttemptHistory;
  /** Where the last five live: "mongodb" once the server has confirmed it, else only this device. */
  storage: "mongodb" | "device";
  player: "account" | "guest" | null;
  /** Why the database is not in use, in plain words, when it is not. */
  note: string;
  /** Rounds still waiting to reach the database. */
  pending: number;
};

type Fetch = typeof fetch;
type Store = Pick<Storage, "getItem" | "setItem">;

export class AttemptStore {
  private snap: AttemptSnapshot;
  private unsynced: string[];
  private listeners = new Set<() => void>();
  private operation = Promise.resolve();
  private connecting: Promise<void> | null = null;
  private readonly player: string;
  private readonly key: string;
  private readonly storage: Store | null;
  private readonly fetcher: Fetch | null;

  constructor(key: string, playerId?: string, storage: Store | null = typeof localStorage === "undefined" ? null : localStorage, fetcher: Fetch | null = typeof fetch === "undefined" ? null : fetch.bind(globalThis)) {
    this.key = key;
    this.storage = storage;
    this.fetcher = fetcher;
    let raw: string | null = null;
    try { raw = storage?.getItem(key) ?? null; } catch { raw = null; }
    this.player = playerId ? `user:${playerId}` : "guest";
    const history = readHistory(raw);
    this.unsynced = fetcher ? readUnsynced(raw) : [];
    this.snap = { history, storage: "device", player: null, note: fetcher ? "Kept on this device until MongoDB answers." : "Kept on this device.", pending: this.unsynced.length };
  }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = () => this.snap;

  private set(next: Partial<AttemptSnapshot>) {
    this.snap = { ...this.snap, ...next, pending: this.unsynced.length };
    try { this.storage?.setItem(this.key, writeHistory(this.snap.history, this.unsynced)); } catch { /* Storage is optional. */ }
    for (const l of this.listeners) l();
  }

  private enqueue(task: () => Promise<void>) {
    const next = this.operation.then(task);
    this.operation = next.catch(() => {});
    return next;
  }

  private async request(method: "GET" | "POST" | "DELETE", data?: unknown) {
    const headers: Record<string, string> = { [ATTEMPT_PLAYER_HEADER]: this.player };
    if (data !== undefined) headers["content-type"] = "application/json";
    const response = await this.fetcher!("/api/attempts", {
      method, headers, credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000),
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
    const body = await response.json().catch(() => ({})) as { attempts?: unknown[]; player?: "account" | "guest"; error?: string };
    if (!response.ok) throw new Error(body.error ?? "MongoDB is not answering. Your rounds are on this device.");
    return body;
  }

  /** Reads the database's copy, merges it with this device's, and sends what it lacks. */
  connect() {
    if (!this.fetcher) return Promise.resolve();
    if (this.connecting) return this.connecting;
    this.connecting = this.enqueue(async () => {
      try {
        const body = await this.request("GET");
        if (!Array.isArray(body.attempts)) throw new Error("MongoDB did not return your round history.");
        const remote = body.attempts.flatMap(row => {
          const parsed = recentAttemptSchema.safeParse(row);
          return parsed.success ? [parsed.data] : [];
        });
        const known = new Set(remote.map(a => a.id));
        const pending = new Set(this.unsynced.filter(id => !known.has(id)));
        const local = Object.values(this.snap.history).flat().filter(a => pending.has(a.id));
        this.unsynced = local.map(a => a.id);
        this.set({ history: addAttempts(emptyHistory(), [...remote, ...local]), storage: "mongodb", player: body.player ?? null, note: "" });
        await this.sendPending();
      } catch (error) { this.offline(error); }
    }).finally(() => { this.connecting = null; });
    return this.connecting;
  }

  private offline(error: unknown) {
    this.set({ storage: "device", note: error instanceof Error ? error.message : "MongoDB could not be reached. Your rounds are on this device." });
  }

  /** Keeps a finished round here at once, then saves it to the database. */
  record(attempt: RecentAttempt) {
    if (this.fetcher) this.unsynced = [...this.unsynced.filter(id => id !== attempt.id), attempt.id];
    this.set({ history: addAttempts(this.snap.history, [attempt]) });
    void this.enqueue(() => this.sendPending());
  }

  private async sendPending() {
    if (!this.fetcher) return;
    try {
      while (this.unsynced.length) {
        const pending = new Set(this.unsynced);
        const batch = Object.values(this.snap.history).flat().filter(a => pending.has(a.id)).slice(0, 8);
        if (!batch.length) { this.unsynced = []; this.set({}); return; }
        const body = await this.request("POST", { attempts: batch });
        const sent = new Set(batch.map(a => a.id));
        this.unsynced = this.unsynced.filter(id => !sent.has(id));
        this.set({ storage: "mongodb", player: body.player ?? this.snap.player, note: "" });
      }
    } catch (error) { this.offline(error); }
  }

  /** Forgets one trial's rounds (or all), here and in the database. */
  forget(trial?: TrialId) {
    return this.enqueue(async () => {
      try {
        if (this.fetcher) await this.request("DELETE", trial ? { trial } : {});
      } catch (error) {
        const target = trial ? this.snap.history[trial] : Object.values(this.snap.history).flat();
        const pending = new Set(this.unsynced);
        this.offline(error);
        if (target.some(a => !pending.has(a.id))) return;
      }
      const history = trial ? { ...this.snap.history, [trial]: [] } : emptyHistory();
      const left = new Set(Object.values(history).flat().map(a => a.id));
      this.unsynced = this.unsynced.filter(id => left.has(id));
      this.set({ history });
    });
  }
}
