import type { Db } from "mongodb";
import { z } from "zod/v3";
import { ENTRY_KINDS, parseEntry, type EntryKind, type MemoryEntry } from "../../src/lib/delphi/memory.ts";
import type { OnlinePlayer } from "../../src/lib/online/online.ts";
import { checkWriteRequest, json, readJson } from "../lib/http.ts";

/**
 * A signed-in player's Oracle memory. One small document per entry, written
 * once and never edited, so a repeated save is harmless and two devices cannot
 * conflict. Every query names the player's own id; the body is kept as text, so
 * nothing in it can be read as a database operator.
 */
type Row = { userId: string; kind: EntryKind; id: string; at: number; body: string };
export const KEEP: Record<EntryKind, number> = { attempt: 160, turn: 120, prophecy: 80, verdict: 80, voyage: 24 };

export interface MemoryRepository {
  load(): Promise<MemoryEntry[]>;
  append(entries: MemoryEntry[]): Promise<number>;
  forget(what: "conversation" | "everything"): Promise<void>;
  limit(): Promise<boolean>;
}

export function memoryRepository(db: Db, userId: string, limit: () => Promise<boolean>): MemoryRepository {
  const rows = db.collection<Row>("oracleMemory");
  return {
    limit,
    async load() {
      const kinds = await Promise.all(ENTRY_KINDS.map(kind => rows.find({ userId, kind }).sort({ at: -1 }).limit(KEEP[kind]).toArray()));
      return kinds.flat().flatMap(r => { try { return [{ kind: r.kind, id: r.id, at: r.at, body: JSON.parse(r.body) as unknown }]; } catch { return []; } }).sort((a, b) => a.at - b.at);
    },
    async append(entries) {
      if (!entries.length) return 0;
      const result = await rows.bulkWrite(entries.map(e => ({ updateOne: { filter: { userId, kind: e.kind, id: e.id }, update: { $setOnInsert: { userId, kind: e.kind, id: e.id, at: e.at, body: JSON.stringify(e.body) } }, upsert: true } })), { ordered: false });
      // The oldest fall away once a kind is past its keep.
      for (const kind of new Set(entries.map(e => e.kind))) {
        const edge = await rows.find({ userId, kind }).sort({ at: -1 }).skip(KEEP[kind]).limit(1).toArray();
        if (edge[0]) await rows.deleteMany({ userId, kind, at: { $lte: edge[0].at } });
      }
      return result.upsertedCount;
    },
    async forget(what) { await rows.deleteMany(what === "everything" ? { userId } : { userId, kind: "turn" }); },
  };
}

const entry = z.object({ kind: z.enum(ENTRY_KINDS), id: z.string().min(3).max(80), at: z.number().finite().min(0), body: z.unknown() }).strict();
const append = z.object({ entries: z.array(entry).min(1).max(25) }).strict();
const forget = z.object({ what: z.enum(["conversation", "everything"]) }).strict();

export function createMemoryApi(repository: MemoryRepository, player: OnlinePlayer | null) {
  return async (request: Request): Promise<Response> => {
    if (!player) return json({ error: "Sign in to keep the Oracle's memory with your account." }, 401);
    if (!["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Method not allowed." }, 405, { Allow: "GET, POST, DELETE" });
    if (request.method !== "GET") { const invalid = checkWriteRequest(request); if (invalid) return invalid; }
    try {
      if (!await repository.limit()) return json({ error: "Too many requests. Your memories are kept on this device; they will be saved in a minute." }, 429, { "Retry-After": "60" });
      if (request.method === "GET") return json({ entries: await repository.load() });
      let body: unknown;
      try { body = await readJson(request, 24_000); }
      catch (error) { return json({ error: error instanceof Error && error.message === "large_body" ? "This request is too large." : "An Oracle memory is required." }, error instanceof Error && error.message === "large_body" ? 413 : 400); }
      if (request.method === "DELETE") {
        const parsed = forget.safeParse(body);
        if (!parsed.success) return json({ error: "Choose what the Oracle should forget." }, 400);
        await repository.forget(parsed.data.what);
        return json({ ok: true });
      }
      const parsed = append.safeParse(body);
      if (!parsed.success) return json({ error: "That memory is not one the Oracle keeps." }, 400);
      const entries: MemoryEntry[] = [];
      for (const e of parsed.data.entries) {
        const checked = parseEntry(e.kind, e.body);
        if (!checked) return json({ error: "That memory is not one the Oracle keeps." }, 400);
        entries.push({ kind: e.kind, id: e.id, at: e.at, body: checked });
      }
      return json({ saved: await repository.append(entries) });
    } catch { return json({ error: "The Oracle's memory could not be saved to your account. It is kept on this device." }, 503); }
  };
}
