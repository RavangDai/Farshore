// npm run db:legacy-ai-keys            dry run: counts only, changes nothing
// npm run db:legacy-ai-keys -- --apply --confirm-host <host>
//                                      removes the retired AI features' stored API keys
//
// Reads MONGODB_URI and MONGODB_DATABASE the way npm run db:check does (the real
// environment, then .env, .env.local, ...). It never prints the connection string
// or any stored value: only the target's host, the database name and counts.
// --apply refuses to run unless --confirm-host repeats the host the dry run
// printed, so a production cluster is never changed by accident. Take a backup
// first: docs/SECURITY-DB-CLEANUP.md.
import { readLocalEnvironment } from "../local-online-env.mjs";
import { cleanLegacyAiCredentials, otherFindings } from "./legacy-ai-credentials.mjs";

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const apply = flag("--apply"), asJson = flag("--json"), confirmHost = option("--confirm-host");
const known = new Set(["--apply", "--json", "--confirm-host", confirmHost]);
const unknown = args.filter(a => !known.has(a));
if (unknown.length) {
  console.error(`Unknown argument(s): ${unknown.join(" ")}. Use --apply, --confirm-host <host> and --json.`);
  process.exit(2);
}

const env = readLocalEnvironment();
const uri = env.MONGODB_URI?.trim(), name = env.MONGODB_DATABASE?.trim() || "farshore";
if (!uri) { console.error("MONGODB_URI is not set: nothing to check."); process.exit(1); }
let host = "unknown-host";
try { host = new URL(uri.replace(/^mongodb(\+srv)?:/, "http:").split(",")[0]).hostname || host; } catch { /* keep the placeholder */ }
const redact = text => String(text).split(uri).join("[uri]").replace(/mongodb(\+srv)?:\/\/[^\s"']+/g, "[uri]");

if (apply && confirmHost !== host) {
  console.error(`Refusing to change anything: --apply needs --confirm-host ${host} (the target this run would change, database "${name}"). Run without --apply first and read the counts.`);
  process.exit(2);
}

const { MongoClient } = await import("mongodb");
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
try {
  await client.connect();
  const db = client.db(name);
  const result = await cleanLegacyAiCredentials(db, { apply });
  const other = await otherFindings(db);
  if (asJson) {
    console.log(JSON.stringify({ host, database: name, ...result, otherFindings: other }, null, 2));
  } else {
    const lines = [
      `${apply ? "APPLY" : "Dry run (nothing changed)"}: ${host}, database "${name}"`,
      result.collectionExists ? `aiSettings: ${result.rows} row(s); ${result.rowsWithCredentialFields} with credential fields (${result.storedKeys} stored key(s), ${result.storedSuffixes} stored suffix(es))` : "aiSettings: the collection does not exist; nothing to remove.",
    ];
    if (result.collectionExists) {
      lines.push(`  by provider: ${Object.entries(result.byProvider).map(([p, n]) => `${p} ${n}`).join(", ") || "none"}`);
      lines.push(`  verified legacy rows to clean: ${result.eligible}`);
      const odd = Object.entries(result.unrecognised);
      if (odd.length) lines.push(`  left untouched, needs a person to look: ${odd.map(([why, n]) => `${n} (${why})`).join(", ")}`);
      if (apply) lines.push(`  removed encryptedKey and keySuffix from ${result.modified} row(s); verified legacy credential fields remaining: ${result.remainingAfter}`);
      else if (result.eligible) lines.push(`  to remove them: npm run db:legacy-ai-keys -- --apply --confirm-host ${host}`);
    }
    if (other.oracleMemoryByKind) lines.push(`Not changed (read-only): oracleMemory entries by kind: ${Object.entries(other.oracleMemoryByKind).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}`);
    if (other.oauthTokens) lines.push(`Not changed (read-only): Better Auth accounts holding Google tokens: access ${other.oauthTokens.accessToken}, refresh ${other.oauthTokens.refreshToken}, id ${other.oauthTokens.idToken}`);
    console.log(lines.join("\n"));
  }
} catch (error) {
  console.error(`The cleanup stopped: ${redact(error?.message ?? error).slice(0, 300)}`);
  process.exitCode = 1;
} finally {
  await client.close().catch(() => {});
}
