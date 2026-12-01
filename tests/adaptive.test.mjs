import test from "node:test";
import assert from "node:assert/strict";
import { performance, pressureFor, pressureChanges, pressureLine } from "../src/lib/arcade/adaptive.ts";
import { addAttempts, emptyHistory, mergeHistory, readHistory, recentAttempt, recentAttemptSchema, tacticHistory, writeHistory, RECENT_KEEP } from "../src/lib/arcade/attempt-history.ts";
import { gamePlan } from "../src/lib/arcade/arcade.ts";
import { AttemptStore } from "../src/lib/arcade/attempt-store.ts";

const summary = (won, hits = 0) => ({ won, source: "ai", hits, successes: 3, early: 0, late: 0, misses: 0, laneMs: [0, 0, 0], score: 900, timeMs: 30000, difficulty: "hard" });
let clock = 1_700_000_000_000;
const round = (won, hits = 0, difficulty = "hard", trial = "lotus", stage = 3) => recentAttempt({ id: `t-${clock}`, trial, at: clock += 60_000, mode: "voyage", difficulty, won, seconds: 30, score: 900, stage, adapt: 0, summary: { ...summary(won, hits), difficulty } });

test("a round's performance: a clean win is 1, hits cost, a loss is worth little", () => {
  assert.equal(performance({ outcome: "won", hits: 0, stage: 3 }), 1);
  assert.ok(performance({ outcome: "won", hits: 2, stage: 3 }) < 1);
  assert.ok(performance({ outcome: "lost", hits: 3, stage: 3 }) < 0.5);
  assert.ok(performance({ outcome: "lost", hits: 3, stage: 1 }) < performance({ outcome: "lost", hits: 3, stage: 3 }));
});

test("no pressure until two rounds on this difficulty or a harder one", () => {
  assert.equal(pressureFor("lotus", "hard", []).adapt, 0);
  assert.equal(pressureFor("lotus", "hard", [round(true)]).adapt, 0);
  // Clean Easy wins say nothing about Hard.
  assert.equal(pressureFor("lotus", "hard", [round(true, 0, "easy"), round(true, 0, "easy"), round(true, 0, "easy")]).adapt, 0);
  // But Hard wins do raise Easy.
  assert.ok(pressureFor("lotus", "easy", [round(true), round(true)]).adapt > 0);
});

test("clean wins press hardest; losses let it fall back to the table, never below", () => {
  const wins = pressureFor("lotus", "hard", [round(true), round(true), round(true)]);
  assert.equal(wins.adapt, 1);
  assert.equal(wins.level, "relentless");
  const scraped = pressureFor("lotus", "hard", [round(true, 2), round(true, 2), round(true, 2)]);
  assert.ok(scraped.adapt > 0 && scraped.adapt < 1);
  const losing = pressureFor("lotus", "hard", [round(false), round(false), round(false)]);
  assert.equal(losing.adapt, 0, "the table is the floor");
  const mixed = [round(true), round(true), round(true), round(false), round(false)];
  const p = pressureFor("lotus", "hard", mixed);
  assert.ok(p.reasons.some(r => /two losses/i.test(r)), "two losses in a row halve it");
  assert.ok(p.adapt < pressureFor("lotus", "hard", mixed.slice(0, 3)).adapt);
  assert.ok(p.reasons[0].includes("3 of your last 5 Hard rounds won"));
});

test("the same history always gives the same pressure", () => {
  const h = [round(true), round(false), round(true, 1)];
  assert.deepEqual(pressureFor("lotus", "normal", h), pressureFor("lotus", "normal", h));
});

test("pressure changes are reported per tuning and stage, and named in one briefing line", () => {
  const changes = pressureChanges("lotus", "hard", 1);
  const step = changes.find(c => c.key === "guardStepMs");
  assert.ok(step.adapted.every((v, i) => v <= step.table[i]), "wardens only quicken");
  assert.match(pressureLine("lotus", "hard", pressureFor("lotus", "hard", [round(true), round(true)])), /remembers you/);
  assert.equal(pressureLine("lotus", "hard", pressureFor("lotus", "hard", [])), null);
});

test("the history keeps each trial's newest five, drops repeats, and survives a round trip", () => {
  let h = emptyHistory();
  const rounds = Array.from({ length: 7 }, () => round(true));
  h = addAttempts(h, rounds);
  h = addAttempts(h, [rounds[6]]);
  assert.equal(h.lotus.length, RECENT_KEEP);
  assert.deepEqual(h.lotus.map(a => a.id), rounds.slice(-5).map(a => a.id));
  const back = readHistory(writeHistory(h, []));
  assert.deepEqual(back.lotus, h.lotus);
  assert.deepEqual(readHistory("{broken").lotus, []);
  // A tampered round is dropped, not trusted.
  const bad = JSON.parse(writeHistory(h, []));
  bad.attempts[0].adapt = 7;
  assert.equal(readHistory(JSON.stringify(bad)).lotus.length, RECENT_KEEP - 1);
  // Two devices merge into the newest five.
  const other = addAttempts(emptyHistory(), [round(false, 3, "hard", "cyclops")]);
  const merged = mergeHistory(h, other);
  assert.equal(merged.cyclops.length, 1);
  assert.equal(merged.lotus.length, 5);
  for (const a of Object.values(merged).flat()) assert.ok(recentAttemptSchema.safeParse(a).success);
});

test("the rival's tactic reads the last five rounds, falling back to the save's last two", () => {
  const h = addAttempts(emptyHistory(), [round(true), round(false), round(false)]);
  const recent = tacticHistory(h, "lotus", []);
  assert.equal(recent.length, 3);
  assert.match(gamePlan("lotus", recent).reason, /two losses/i);
  assert.equal(tacticHistory(emptyHistory(), "lotus", [summary(true)]).length, 1);
});

test("sync uploads pending rounds after reading MongoDB and respects rounds deleted on another device", async () => {
  const old = round(true), next = round(false, 1);
  let raw = writeHistory(addAttempts(emptyHistory(), [old]), []);
  const local = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
  const order = [], remote = [];
  let finishRead;
  const read = new Promise(resolve => { finishRead = resolve; });
  const fetcher = async (_, options) => {
    assert.equal(options.headers["x-farshore-attempt-player"], "user:player");
    order.push(options.method);
    if (options.method === "GET") {
      await read;
      return Response.json({ attempts: remote, player: "account" });
    }
    remote.push(...JSON.parse(options.body).attempts);
    return Response.json({ saved: 1, player: "account" });
  };
  const store = new AttemptStore("test", "player", local, fetcher);
  const syncing = store.connect();
  store.record(next);
  finishRead();
  await syncing;
  assert.deepEqual(order, ["GET", "POST"]);
  assert.deepEqual(remote, [next]);
  assert.deepEqual(store.snapshot().history.lotus, [next]);
  assert.equal(store.snapshot().pending, 0);
});
