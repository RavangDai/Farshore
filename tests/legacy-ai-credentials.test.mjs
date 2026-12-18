import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import { cleanLegacyAiCredentials, legacyProblem } from "../scripts/db/legacy-ai-credentials.mjs";

// The cleanup runs against a throwaway replica set seeded with rows in the shape
// app/api/ai-settings wrote (commit 6850e7a). The CLI is run from an empty
// directory so it cannot read the project's own .env files.

const run = promisify(execFile);
const cli = path.resolve(import.meta.dirname, "../scripts/db/remove-legacy-ai-credentials.mjs");
const SECRET_KEY = "v1:AAAAAAAAAAAAAAAA:c2VhbGVkLWtleS1ieXRlcw==";
const SECRET_SUFFIX = "Zq9x";
let server, client, uri, cwd;

const seed = async db => {
  await db.collection("aiSettings").insertMany([
    { userId: "u-openai", provider: "openai", model: "gpt-test", encryptedKey: SECRET_KEY, keySuffix: SECRET_SUFFIX, enabled: true, updatedAt: "2026-11-01T00:00:00.000Z" },
    { userId: "u-groq", provider: "groq", model: "llama-test", encryptedKey: "v1:BBBBBBBBBBBBBBBB:b3RoZXI=", keySuffix: "Ab12", enabled: false, updatedAt: "2026-11-02T00:00:00.000Z" },
    { userId: "u-ollama", provider: "ollama", model: "llama3.2:3b", encryptedKey: null, keySuffix: null, enabled: true, updatedAt: "2026-11-03T00:00:00.000Z" },
    // Not the legacy shape (a raw key where the envelope belongs): a person must look at it.
    { userId: "u-odd", provider: "openai", model: "gpt-test", encryptedKey: "sk-plain-text-not-an-envelope", keySuffix: "elop", enabled: true, updatedAt: "2026-11-04T00:00:00.000Z" },
  ]);
  await db.collection("campaigns").insertOne({ userId: "u-openai", preferences: { sound: true }, revision: 3 });
  await db.collection("oracleMemory").insertMany([
    { userId: "u-openai", kind: "attempt", id: "a-1", at: 1, body: "{}" },
    { userId: "u-openai", kind: "turn", id: "t-1", at: 2, body: "{}" },
  ]);
};
const snapshot = async db => ({
  ai: await db.collection("aiSettings").find({}, { projection: { _id: 0 } }).sort({ userId: 1 }).toArray(),
  campaigns: await db.collection("campaigns").find({}, { projection: { _id: 0 } }).toArray(),
  memory: await db.collection("oracleMemory").find({}, { projection: { _id: 0 } }).sort({ id: 1 }).toArray(),
});
const cliRun = async (database, ...args) => {
  try {
    const { stdout, stderr } = await run(process.execPath, [cli, ...args], { cwd, env: { ...process.env, MONGODB_URI: uri, MONGODB_DATABASE: database } });
    return { code: 0, out: stdout + stderr };
  } catch (error) {
    return { code: error.code, out: `${error.stdout ?? ""}${error.stderr ?? ""}` };
  }
};

before(async () => {
  server = await MongoMemoryReplSet.create({ binary: { downloadDir: ".tmp/mongodb-binaries" }, replSet: { count: 1, storageEngine: "wiredTiger" } });
  uri = server.getUri();
  client = await new MongoClient(uri).connect();
  cwd = mkdtempSync(path.join(tmpdir(), "farshore-cleanup-"));
});
after(async () => { await client?.close(); await server?.stop(); if (cwd) rmSync(cwd, { recursive: true, force: true }); });

test("only the legacy shape is recognised", () => {
  assert.equal(legacyProblem({ userId: "u", provider: "openai", encryptedKey: SECRET_KEY, keySuffix: "abcd" }), null);
  assert.equal(legacyProblem({ userId: "u", provider: "ollama", encryptedKey: null, keySuffix: null }), null);
  assert.equal(legacyProblem({ userId: "u", provider: "openai", encryptedKey: "sk-raw" }), "encryptedKey is not a v1 envelope");
  assert.equal(legacyProblem({ userId: "u", provider: "anthropic", encryptedKey: SECRET_KEY }), "unknown provider");
  assert.equal(legacyProblem({ provider: "openai", encryptedKey: SECRET_KEY }), "no user id");
  assert.equal(legacyProblem({ userId: "u", provider: "groq", keySuffix: "toolong" }), "keySuffix is not a 4-character suffix");
});

test("a dry run counts and changes nothing", async () => {
  const db = client.db("dry");
  await seed(db);
  const before = await snapshot(db);
  const report = await cleanLegacyAiCredentials(db);
  assert.deepEqual(await snapshot(db), before);
  assert.equal(report.mode, "dry-run");
  assert.equal(report.rows, 4);
  assert.equal(report.rowsWithCredentialFields, 4);
  assert.equal(report.storedKeys, 3);
  assert.equal(report.eligible, 3);
  assert.deepEqual(report.unrecognised, { "encryptedKey is not a v1 envelope": 1 });
  assert.equal(report.modified, 0);
  assert.ok(!JSON.stringify(report).includes(SECRET_KEY) && !JSON.stringify(report).includes(SECRET_SUFFIX), "the report holds no stored value");
});

test("apply removes only the verified credential fields, and a second run finds nothing", async () => {
  const db = client.db("apply");
  await seed(db);
  const before = await snapshot(db);
  const first = await cleanLegacyAiCredentials(db, { apply: true });
  assert.equal(first.modified, 3);
  assert.equal(first.remainingAfter, 0);
  const after = await snapshot(db);
  // The three legacy rows lose encryptedKey and keySuffix and keep everything else.
  for (const row of after.ai.filter(r => r.userId !== "u-odd")) {
    assert.ok(!("encryptedKey" in row) && !("keySuffix" in row), row.userId);
    const old = before.ai.find(r => r.userId === row.userId);
    const { encryptedKey, keySuffix, ...rest } = old;
    assert.deepEqual(row, rest);
  }
  // The unrecognised row and the other collections are untouched.
  assert.deepEqual(after.ai.find(r => r.userId === "u-odd"), before.ai.find(r => r.userId === "u-odd"));
  assert.deepEqual(after.campaigns, before.campaigns);
  assert.deepEqual(after.memory, before.memory);
  const second = await cleanLegacyAiCredentials(db, { apply: true });
  assert.equal(second.eligible, 0);
  assert.equal(second.modified, 0);
  assert.deepEqual(await snapshot(db), after);
});

test("a database without the collection is a no-op", async () => {
  const report = await cleanLegacyAiCredentials(client.db("empty"), { apply: true });
  assert.equal(report.collectionExists, false);
  assert.equal(report.modified, 0);
});

test("the command line is a dry run by default, guards --apply, and prints no secret or connection string", async () => {
  const db = client.db("cli");
  await seed(db);
  const before = await snapshot(db);
  const dry = await cliRun("cli");
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.out, /Dry run \(nothing changed\): 127\.0\.0\.1, database "cli"/);
  assert.match(dry.out, /verified legacy rows to clean: 3/);
  assert.match(dry.out, /1 \(encryptedKey is not a v1 envelope\)/);
  assert.match(dry.out, /oracleMemory entries by kind: (attempt 1, turn 1|turn 1, attempt 1)/);
  assert.deepEqual(await snapshot(db), before);

  const unguarded = await cliRun("cli", "--apply");
  assert.equal(unguarded.code, 2);
  assert.match(unguarded.out, /Refusing to change anything: --apply needs --confirm-host 127\.0\.0\.1/);
  const wrongHost = await cliRun("cli", "--apply", "--confirm-host", "cluster0.example.net");
  assert.equal(wrongHost.code, 2);
  assert.deepEqual(await snapshot(db), before);

  const applied = await cliRun("cli", "--apply", "--confirm-host", "127.0.0.1");
  assert.equal(applied.code, 0, applied.out);
  assert.match(applied.out, /removed encryptedKey and keySuffix from 3 row\(s\); verified legacy credential fields remaining: 0/);
  const again = await cliRun("cli", "--apply", "--confirm-host", "127.0.0.1", "--json");
  assert.equal(JSON.parse(again.out).modified, 0);

  for (const out of [dry.out, unguarded.out, wrongHost.out, applied.out, again.out]) {
    for (const secret of [SECRET_KEY, SECRET_SUFFIX, "sk-plain-text-not-an-envelope", uri]) assert.ok(!out.includes(secret), "no stored value or connection string is printed");
  }
});
