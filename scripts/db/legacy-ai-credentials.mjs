// Removes the API keys left behind by the retired AI features (docs/SECURITY-DB-CLEANUP.md).
//
// Until 2026-12-17 a signed-in player could store an OpenAI, Groq or OpenRouter key
// for in-game commentary. app/api/ai-settings wrote one row per player into the
// `aiSettings` collection:
//   { userId, provider, model, encryptedKey, keySuffix, enabled, updatedAt }
// encryptedKey: "v1:<iv base64>:<AES-GCM ciphertext base64>", sealed with
//               FARSHORE_ENCRYPTION_KEY and the user id as associated data
//               (server/lib/secrets.ts; null for local Ollama)
// keySuffix:    the key's last four characters in plain text, shown in Settings
// Both are credential material. Nothing reads them any more (the route, the
// helpers and the encryption code were deleted; recoverable from commit 6850e7a).
//
// This module removes exactly those two fields, and only from rows that match the
// legacy shape. Everything else in the row (provider, model, enabled, updatedAt)
// and every other collection is left as it is. It never returns or prints a
// stored value: callers get counts.

export const LEGACY_COLLECTION = "aiSettings";
export const CREDENTIAL_FIELDS = ["encryptedKey", "keySuffix"];
const PROVIDERS = new Set(["openai", "groq", "openrouter", "ollama"]);
// secrets.ts wrote base64 of a 12-byte IV (16 characters) and refused envelopes
// with an IV part over 32 characters or a ciphertext part over 7000.
const ENVELOPE = /^v1:[A-Za-z0-9+/]{1,32}={0,2}:[A-Za-z0-9+/]{1,7000}={0,2}$/;

/** Why a row is not a recognised legacy row, or null when it is. Never includes the row's values. */
export function legacyProblem(row) {
  if (typeof row.userId !== "string" || !row.userId) return "no user id";
  if (!PROVIDERS.has(row.provider)) return "unknown provider";
  if ("encryptedKey" in row && row.encryptedKey !== null && !(typeof row.encryptedKey === "string" && ENVELOPE.test(row.encryptedKey))) return "encryptedKey is not a v1 envelope";
  if ("keySuffix" in row && row.keySuffix !== null && !(typeof row.keySuffix === "string" && row.keySuffix.length <= 4)) return "keySuffix is not a 4-character suffix";
  return null;
}

const hasCredential = row => CREDENTIAL_FIELDS.some(field => field in row);

/**
 * Counts, and with `apply` removes, the legacy credential fields.
 * Idempotent: a second run finds nothing to remove.
 */
export async function cleanLegacyAiCredentials(db, { apply = false, batch = 500 } = {}) {
  const exists = (await db.listCollections({ name: LEGACY_COLLECTION }, { nameOnly: true }).toArray()).length > 0;
  const report = {
    mode: apply ? "apply" : "dry-run",
    collectionExists: exists,
    rows: 0,
    rowsWithCredentialFields: 0,
    storedKeys: 0,
    storedSuffixes: 0,
    byProvider: {},
    eligible: 0,
    unrecognised: {},
    modified: 0,
    remainingAfter: null,
  };
  if (!exists) return report;
  const rows = db.collection(LEGACY_COLLECTION);
  report.rows = await rows.estimatedDocumentCount();
  const eligible = [];
  // Only the fields needed to judge the shape are read; stored values stay in this loop.
  const cursor = rows.find({ $or: CREDENTIAL_FIELDS.map(field => ({ [field]: { $exists: true } })) }, { projection: { userId: 1, provider: 1, encryptedKey: 1, keySuffix: 1 } });
  for await (const row of cursor) {
    report.rowsWithCredentialFields++;
    if (typeof row.encryptedKey === "string") report.storedKeys++;
    if (typeof row.keySuffix === "string") report.storedSuffixes++;
    const provider = PROVIDERS.has(row.provider) ? row.provider : "other";
    report.byProvider[provider] = (report.byProvider[provider] ?? 0) + 1;
    const problem = legacyProblem(row);
    if (problem) report.unrecognised[problem] = (report.unrecognised[problem] ?? 0) + 1;
    else eligible.push(row._id);
  }
  report.eligible = eligible.length;
  if (!apply) return report;
  for (let i = 0; i < eligible.length; i += batch) {
    const ids = eligible.slice(i, i + batch);
    const result = await rows.updateMany({ _id: { $in: ids } }, { $unset: Object.fromEntries(CREDENTIAL_FIELDS.map(field => [field, ""])) });
    report.modified += result.modifiedCount;
  }
  report.remainingAfter = 0;
  for await (const row of rows.find({ $or: CREDENTIAL_FIELDS.map(field => ({ [field]: { $exists: true } })) }, { projection: { userId: 1, provider: 1, encryptedKey: 1, keySuffix: 1 } })) {
    if (hasCredential(row) && !legacyProblem(row)) report.remainingAfter++;
  }
  return report;
}

/**
 * Read-only counts of other leftovers worth knowing about. Nothing here is changed
 * by this script: none of it is an obsolete credential field.
 */
export async function otherFindings(db) {
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name));
  const findings = {};
  if (names.has("oracleMemory")) {
    // /api/rounds still keeps "attempt" and "voyage" entries here. The Oracle's
    // "turn" (a player's question and the Oracle's answer), "prophecy" and
    // "verdict" entries have had no reader since the Oracle was removed.
    const kinds = await db.collection("oracleMemory").aggregate([{ $group: { _id: "$kind", n: { $sum: 1 } } }]).toArray();
    findings.oracleMemoryByKind = Object.fromEntries(kinds.map(k => [String(k._id), k.n]));
  }
  if (names.has("account")) {
    // Better Auth keeps the OAuth tokens Google returned at sign-in. Farshore
    // calls no Google API, so it never uses them; they are live sign-in data, not
    // leftovers of the AI features.
    const account = db.collection("account");
    const count = field => account.countDocuments({ [field]: { $exists: true, $nin: [null, ""] } });
    findings.oauthTokens = { accessToken: await count("accessToken"), refreshToken: await count("refreshToken"), idToken: await count("idToken") };
  }
  return findings;
}
