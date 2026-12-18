import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import { createIndexes } from "../server/lib/mongodb.ts";
import { progressRepository } from "../server/lib/progress-repository.ts";
import { KEEP, createMemoryApi, memoryRepository } from "../server/delphi/memory-api.ts";

let server, client, db;
before(async () => {
  server = await MongoMemoryReplSet.create({ binary: { downloadDir: ".tmp/mongodb-binaries" }, replSet: { count: 1, storageEngine: "wiredTiger" } });
  client = await new MongoClient(server.getUri()).connect();
  db = client.db("farshore_oracle");
  await createIndexes(db);
});
after(async () => { await client?.close(); await server?.stop(); });

const repo = id => memoryRepository(db, id, async () => true);
const turn = (id, at, text = "Why did I lose?") => ({ kind: "turn", id, at, body: { id, at, role: "player", kind: "question", text } });

test("each player's Oracle memory is their own, and a repeated save adds nothing", async () => {
  const alice = repo("alice"), bob = repo("bob");
  assert.equal(await alice.append([turn("t-001", 5), turn("t-002", 6)]), 2);
  assert.equal(await alice.append([turn("t-002", 6, "rewritten"), turn("t-003", 7)]), 1);
  assert.equal(await bob.append([turn("t-001", 5, "Bob's own question")]), 1, "the same id under another player is another memory");
  const a = await alice.load(), b = await bob.load();
  assert.deepEqual(a.map(e => e.id), ["t-001", "t-002", "t-003"]);
  assert.equal(a[1].body.text, "Why did I lose?", "what was first written stands");
  assert.equal(b.length, 1);
  assert.equal(b[0].body.text, "Bob's own question");
  await bob.forget("everything");
  assert.equal((await bob.load()).length, 0);
  assert.equal((await alice.load()).length, 3);
});

test("forgetting a conversation keeps the rounds and the prophecies", async () => {
  const carol = repo("carol");
  await carol.append([turn("t-1xx", 1), { kind: "voyage", id: "v-1xx", at: 1, body: { id: "v-1xx", at: 1 } }]);
  await carol.forget("conversation");
  assert.deepEqual((await carol.load()).map(e => e.kind), ["voyage"]);
});

test("old entries fall away past the keep, newest first", async () => {
  const dora = repo("dora"), n = KEEP.voyage + 5;
  await dora.append(Array.from({ length: n }, (_, i) => ({ kind: "voyage", id: `v-${String(i).padStart(3, "0")}`, at: i + 1, body: { id: `v-${String(i).padStart(3, "0")}`, at: i + 1 } })));
  const kept = await dora.load();
  assert.equal(kept.length, KEEP.voyage);
  assert.equal(kept.at(-1).id, `v-${String(n - 1).padStart(3, "0")}`);
});

test("the API over the real database: saved, read back, isolated, and nothing in a body is an operator", async () => {
  const player = id => ({ id, displayName: id, email: `${id}@example.test` });
  const write = body => new Request("http://localhost/api/delphi/memory", { method: "POST", headers: { origin: "http://localhost", "content-type": "application/json" }, body: JSON.stringify(body) });
  const read = () => new Request("http://localhost/api/delphi/memory");
  const erin = createMemoryApi(repo("erin"), player("erin")), finn = createMemoryApi(repo("finn"), player("finn"));
  const e = turn("t-100", 9, "{ $ne: null }");
  assert.equal((await erin(write({ entries: [e] }))).status, 200);
  assert.equal((await (await erin(read())).json()).entries[0].body.text, "{ $ne: null }");
  assert.deepEqual((await (await finn(read())).json()).entries, []);
  assert.equal((await erin(write({ entries: [{ ...e, id: "t-101", body: { ...e.body, $set: { userId: "finn" } } }] }))).status, 400);
});

test("Pythia, the Oracle's questions and its memory each have a request budget", async () => {
  const progress = progressRepository(db, client, "gail");
  for (const bucket of ["delphi", "oracle", "oracle-memory"]) assert.equal(await progress.limit(bucket, 10), true, bucket);
  assert.throws(() => progress.limit("unheard-of", 10));
});
