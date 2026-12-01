// npm run db:check — connects to the MongoDB in .env, creates Farshore's indexes, and says
// in plain words what is wrong if it cannot. It never prints the connection string.
import { readLocalEnvironment } from "./local-online-env.mjs";

const env = readLocalEnvironment();
const uri = env.MONGODB_URI?.trim(), name = env.MONGODB_DATABASE?.trim() || "farshore";
const fail = message => { console.error(`✗ ${message}`); process.exit(1); };
if (!uri) fail("MONGODB_URI is not set in .env.");
if (uri.includes("<db_password>") || uri.includes("<password>")) fail("MONGODB_URI still has the <db_password> placeholder: put your database user's password there (URL-encode @ : / ? # [ ] %).");

const { MongoClient } = await import("mongodb");
const { createIndexes } = await import("../server/lib/mongodb.ts");
let host = "the cluster";
try { host = new URL(uri.replace(/^mongodb(\+srv)?:/, "http:")).hostname; } catch { /* keep the generic name */ }
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
try {
  await client.connect();
  const db = client.db(name);
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== "isdbgrid") fail(`Connected to ${host}, but it is not a replica set, which Farshore needs (Atlas clusters are).`);
  await createIndexes(db);
  const rounds = await db.collection("recentAttempts").countDocuments();
  console.log(`✓ Connected to ${host}, database "${name}" (replica set ${hello.setName ?? "sharded"}). Indexes are ready; ${rounds} round${rounds === 1 ? "" : "s"} stored.`);
} catch (error) {
  const text = String(error?.message ?? error);
  if (/auth|bad auth|Authentication failed/i.test(text)) fail("Atlas refused the user name or password. Check the database user under Database Access, and URL-encode special characters in the password.");
  if (/ENOTFOUND|querySrv|ECONNREFUSED/i.test(text)) fail(`Could not find ${host}. Check the cluster address and your internet connection.`);
  if (/Server selection timed out|timed out|ETIMEDOUT|ECONNRESET/i.test(text)) fail("Atlas did not answer. Allow your current IP address under Network Access in Atlas, then try again.");
  fail(`MongoDB said: ${text.replace(uri, "[uri]").slice(0, 300)}`);
} finally {
  await client.close().catch(() => {});
}
