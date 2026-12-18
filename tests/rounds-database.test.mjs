import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import { createIndexes } from "../server/lib/mongodb.ts";
import { progressRepository } from "../server/lib/progress-repository.ts";
import { KEEP, createMemoryApi, memoryRepository } from "../server/rounds-api.ts";

let server, client, db;
before(async () => {
  server = await MongoMemoryReplSet.create({ binary: { downloadDir: ".tmp/mongodb-binaries" }, replSet: { count: 1, storageEngine: "wiredTiger" } });
  client = await new MongoClient(server.getUri()).connect();
  db = client.db("farshore_rounds");
  await createIndexes(db);
});
after(async () => { await client?.close(); await server?.stop(); });

const repo = id => memoryRepository(db, id, async () => true);
const voyage = (id, at) => ({ kind: "voyage", id, at, body: { id, at } });
const round = (id, at, reason = "Escaped the Hollow.") => ({ kind: "attempt", id, at, body: {
  id, trial: "cyclops", mode: "voyage", at, voyage: "v-001", difficulty: "normal", outcome: "won", seconds: 42, score: 900, reason,
  metrics: { hitsTaken: 1 }, labels: { favouriteLane: "middle" }, setbacks: [], events: [], rival: { tactic: "Lane pursuit", did: "Threw 6 boulders" }, notables: [],
} });

test("each player's rounds are their own, and a repeated save adds nothing", async () => {
  const alice = repo("alice"), bob = repo("bob");
  assert.equal(await alice.append([round("a-001", 5), round("a-002", 6)]), 2);
  assert.equal(await alice.append([round("a-002", 6, "rewritten"), round("a-003", 7)]), 1);
  assert.equal(await bob.append([round("a-001", 5, "Bob's own round")]), 1, "the same id under another player is another record");
  const a = await alice.load(), b = await bob.load();
  assert.deepEqual(a.map(e => e.id), ["a-001", "a-002", "a-003"]);
  assert.equal(a[1].body.reason, "Escaped the Hollow.", "what was first written stands");
  assert.equal(b.length, 1);
  assert.equal(b[0].body.reason, "Bob's own round");
  await bob.forget();
  assert.equal((await bob.load()).length, 0);
  assert.equal((await alice.load()).length, 3);
});

test("old entries fall away past the keep, newest first", async () => {
  const dora = repo("dora"), n = KEEP.voyage + 5;
  await dora.append(Array.from({ length: n }, (_, i) => voyage(`v-${String(i).padStart(3, "0")}`, i + 1)));
  const kept = await dora.load();
  assert.equal(kept.length, KEEP.voyage);
  assert.equal(kept.at(-1).id, `v-${String(n - 1).padStart(3, "0")}`);
});

test("the API over the real database: saved, read back, isolated, and nothing in a body is an operator", async () => {
  const player = id => ({ id, displayName: id, email: `${id}@example.test` });
  const write = body => new Request("http://localhost/api/rounds", { method: "POST", headers: { origin: "http://localhost", "content-type": "application/json" }, body: JSON.stringify(body) });
  const read = () => new Request("http://localhost/api/rounds");
  const erin = createMemoryApi(repo("erin"), player("erin")), finn = createMemoryApi(repo("finn"), player("finn"));
  const e = round("a-100", 9, "{ $ne: null }");
  assert.equal((await erin(write({ entries: [e] }))).status, 200);
  assert.equal((await (await erin(read())).json()).entries[0].body.reason, "{ $ne: null }");
  assert.deepEqual((await (await finn(read())).json()).entries, []);
  assert.equal((await erin(write({ entries: [{ ...e, id: "a-101", body: { ...e.body, $set: { userId: "finn" } } }] }))).status, 400);
  assert.equal((await erin(write({ entries: [{ kind: "turn", id: "t-100", at: 9, body: {} }] }))).status, 400, "only rounds and voyages are kept");
  assert.equal((await createMemoryApi(repo("gus"), null)(read())).status, 401, "guests keep their rounds on the device");
});

test("saving progress and the round history each have a request budget; nothing else does", async () => {
  const progress = progressRepository(db, client, "gail");
  for (const bucket of ["progress", "oracle-memory"]) assert.equal(await progress.limit(bucket, 10), true, bucket);
  for (const gone of ["unheard-of", "commentary", "oracle", "delphi", "model"]) assert.throws(() => progress.limit(gone, 10), gone);
});
