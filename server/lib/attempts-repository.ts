import type { Db } from "mongodb";
import { RECENT_KEEP, recentAttemptSchema, type RecentAttempt } from "../../src/lib/arcade/attempt-history.ts";
import { trials } from "../../src/lib/arcade/arcade.ts";
import type { TrialId } from "../../src/lib/arcade/arcade.ts";

/**
 * A player's last five rounds of every trial, in MongoDB's `recentAttempts`
 * collection: one readable document per round, keyed by the player
 * (`user:<account id>` or `guest:<cookie id>`) and the round's own id, so a
 * repeated save is harmless and two devices cannot conflict. After each save
 * only the newest five per trial remain. Guests' rounds expire after a year
 * and a month without play; an account's are kept.
 */
export type AttemptRow = RecentAttempt & { playerId: string; savedAt: Date; expiresAt?: Date };
export const GUEST_KEEP_DAYS = 400;

export interface AttemptsRepository {
  load(): Promise<RecentAttempt[]>;
  save(attempts: RecentAttempt[]): Promise<number>;
  clear(trial?: TrialId): Promise<void>;
  limit(): Promise<boolean>;
}

export function attemptsRepository(db: Db, playerId: string, limit: () => Promise<boolean>, now = () => new Date()): AttemptsRepository {
  const rows = db.collection<AttemptRow>("recentAttempts");
  const guest = playerId.startsWith("guest:");
  return {
    limit,
    async load() {
      const found = await Promise.all(trials.map(({ id: trial }) => rows.find({ playerId, trial }, { projection: { _id: 0, playerId: 0, savedAt: 0, expiresAt: 0 } }).sort({ at: -1, id: -1 }).limit(RECENT_KEEP).toArray()));
      return found.flat().flatMap(r => { const ok = recentAttemptSchema.safeParse(r); return ok.success ? [ok.data as RecentAttempt] : []; });
    },
    async save(attempts) {
      if (!attempts.length) return 0;
      const at = now(), expiresAt = guest ? new Date(at.getTime() + GUEST_KEEP_DAYS * 86_400_000) : undefined;
      const result = await rows.bulkWrite(attempts.map(a => ({
        updateOne: {
          filter: { playerId, id: a.id },
          update: { $setOnInsert: { ...a, playerId, savedAt: at }, ...(expiresAt ? { $set: { expiresAt } } : {}) },
          upsert: true,
        },
      })), { ordered: false });
      // A guest's other rounds stay as long as the newest.
      if (expiresAt) await rows.updateMany({ playerId }, { $set: { expiresAt } });
      for (const trial of new Set(attempts.map(a => a.trial))) {
        const [edge] = await rows.find({ playerId, trial }).sort({ at: -1, id: -1 }).skip(RECENT_KEEP - 1).limit(1).project<Pick<AttemptRow, "at" | "id">>({ _id: 0, at: 1, id: 1 }).toArray();
        // Another device may add a newer round after the cutoff was read.
        if (edge) await rows.deleteMany({ playerId, trial, $or: [{ at: { $lt: edge.at } }, { at: edge.at, id: { $lt: edge.id } }] });
      }
      return result.upsertedCount;
    },
    async clear(trial) { await rows.deleteMany(trial ? { playerId, trial } : { playerId }); },
  };
}
