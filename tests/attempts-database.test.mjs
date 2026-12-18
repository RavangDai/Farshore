import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import { createIndexes } from "../server/lib/mongodb.ts";
import { attemptsRepository } from "../server/lib/attempts-repository.ts";
import { createAttemptsApi, guestCookie, guestIdOf, GUEST_COOKIE } from "../server/attempts-api.ts";
import { consumeLimit } from "../server/lib/rate-limit.ts";
import { recentAttempt } from "../src/lib/arcade/attempt-history.ts";

let server, client, db;
before(async () => {
  server = await MongoMemoryReplSet.create({ binary: { downloadDir: ".tmp/mongodb-binaries" }, replSet: { count: 1, storageEngine: "wiredTiger" } });
  client = await new MongoClient(server.getUri()).connect();
  db = client.db("farshore_attempts");
  await createIndexes(db);
});
after(async () => { await client?.close(); await server?.stop(); });

let clock = 1_750_000_000_000;
const summary = (won, hits) => ({ won, source: "ai", hits, successes: 3, early: 0, late: 0, misses: 0, laneMs: [0, 0, 0], score: 800, timeMs: 30000, difficulty: "hard" });
const round = (trial = "lotus", won = true, hits = 0) => recentAttempt({ id: `r-${(clock += 1000).toString(36)}`, trial, at: clock, mode: "voyage", difficulty: "hard", won, seconds: 31.5, score: 800, stage: 3, adapt: 0.4, summary: summary(won, hits), metrics: { catches: hits, rescued: 3 }, setbacks: hits ? [{ at: 12, cause: "a warden", where: "the east corridor" }] : [], reason: won ? "All three sailors home." : "Caught three times." });
const repo = (playerId, allow = true) => attemptsRepository(db, playerId, async () => allow);
const origin = "http://localhost";
const post = (body, method = "POST") => new Request(origin + "/api/attempts", { method, body: JSON.stringify(body), headers: { origin, "content-type": "application/json" } });

test("each player keeps only the newest five rounds of each trial", async () => {
  const r = repo("user:alpha");
  const lotus = Array.from({ length: 7 }, () => round("lotus"));
  for (const a of lotus) await r.save([a]);
  await r.save([round("cyclops", false, 3)]);
  const kept = await r.load();
  assert.deepEqual(kept.filter(a => a.trial === "lotus").map(a => a.id).sort(), lotus.slice(-5).map(a => a.id).sort());
  assert.equal(kept.filter(a => a.trial === "cyclops").length, 1);
  // Stored as readable documents, with the detail the engine adapts from.
  const doc = await db.collection("recentAttempts").findOne({ playerId: "user:alpha", trial: "cyclops" });
  assert.equal(doc.outcome, "lost");
  assert.equal(doc.metrics.catches, 3);
  assert.equal(doc.setbacks[0].where, "the east corridor");
  assert.equal(doc.expiresAt, undefined, "an account's rounds do not expire");
});

test("saving a round twice is harmless, and players never see each other's rounds", async () => {
  const a = repo("user:bravo"), b = repo("guest:4c1e8d52-7a0b-4b7e-9d0a-2f3c4d5e6f70");
  const one = round("sirens");
  assert.equal(await a.save([one]), 1);
  assert.equal(await a.save([one]), 0);
  assert.equal((await a.load()).length, 1);
  assert.equal((await b.load()).length, 0);
  await b.save([round("sirens")]);
  const doc = await db.collection("recentAttempts").findOne({ playerId: "guest:4c1e8d52-7a0b-4b7e-9d0a-2f3c4d5e6f70" });
  assert.ok(doc.expiresAt > new Date(), "a guest's rounds expire after long disuse");
  await a.clear("sirens");
  assert.equal((await a.load()).length, 0);
  assert.equal((await b.load()).length, 1);
});

test("concurrent devices retain the same newest five when rounds share a timestamp", async () => {
  const playerId = "user:concurrent", r = repo(playerId);
  const rounds = Array.from({ length: 12 }, (_, i) => ({ ...round(), at: 1_750_000_000_000, id: `tie-${String(i).padStart(2, "0")}` }));
  await Promise.all(rounds.map(a => r.save([a])));
  const expected = rounds.slice(-5).map(a => a.id).reverse();
  assert.deepEqual((await r.load()).map(a => a.id), expected);
  assert.equal(await db.collection("recentAttempts").countDocuments({ playerId }), 5);
});

test("the API saves and returns rounds, refuses what the game would not record, and keeps its budget", async () => {
  const api = createAttemptsApi(repo("user:charlie"), "account");
  const loss = round("bow", false, 2);
  loss.metrics["hit:arrow"] = 2;
  const saved = await api(post({ attempts: [round("bow"), loss] }));
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).saved, 2);
  const got = await (await api(new Request(origin + "/api/attempts"))).json();
  assert.equal(got.storage, "mongodb");
  assert.equal(got.attempts.length, 2);
  assert.equal(got.attempts.find(a => a.id === loss.id).metrics["hit:arrow"], 2);
  // Tampered or hostile rounds are refused.
  const bad = round("bow"); bad.adapt = 5;
  assert.equal((await api(post({ attempts: [bad] }))).status, 400);
  const hostile = round("bow"); hostile.metrics = { "$where": 1 };
  assert.equal((await api(post({ attempts: [hostile] }))).status, 400);
  assert.equal((await api(post({ attempts: [round("bow")], extra: 1 }))).status, 400);
  // Writes must come from the game itself.
  const foreign = new Request(origin + "/api/attempts", { method: "POST", body: "{}", headers: { origin: "https://elsewhere.test", "content-type": "application/json" } });
  assert.equal((await api(foreign)).status, 403);
  // Over budget, nothing is read or written.
  assert.equal((await createAttemptsApi(repo("user:charlie", false), "account")(new Request(origin + "/api/attempts"))).status, 429);
  // A fixed clock: the buckets are wall-clock minutes, and a burst across a boundary would split.
  const now = Date.now();
  const budget = Array.from({ length: 4 }, () => consumeLimit(db, "attempts:test", 3, 60, now));
  assert.deepEqual(await Promise.all(budget).then(r => r.filter(Boolean).length), 3);
  // DELETE forgets one trial.
  assert.equal((await api(post({ trial: "bow" }, "DELETE"))).status, 200);
  assert.equal((await (await api(new Request(origin + "/api/attempts"))).json()).attempts.length, 0);
});

test("a guest is known by an httpOnly cookie id that cannot be forged into anything else", () => {
  const id = "4c1e8d52-7a0b-4b7e-9d0a-2f3c4d5e6f70";
  const cookie = guestCookie(id, true);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Path=\/api\/attempts/);
  assert.equal(guestIdOf(new Request(origin, { headers: { cookie: `a=b; ${GUEST_COOKIE}=${id}` } })), id);
  assert.equal(guestIdOf(new Request(origin, { headers: { cookie: `${GUEST_COOKIE}=${id}"; $where=1` } })), null);
  assert.equal(guestIdOf(new Request(origin, { headers: { cookie: `${GUEST_COOKIE}=user:alpha` } })), null);
});
