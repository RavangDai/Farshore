import test from "node:test";
import assert from "node:assert/strict";
import { createGame, tickGame, aiRuntimeOf, isCave, gameAction } from "../src/lib/arcade/arcade-runtime.ts";
import { adaptivePlan } from "../src/lib/arcade/arcade.ts";
import { DECISION_LIMIT, commitDecision, newRuntime } from "../src/lib/ai/types.ts";
import { LabRecorder, TRACE_DECISIONS, actionDistribution, forecastHits, forecastTotals } from "../src/lib/ai/lab-trace.ts";
import { addLabRun, addLatency, clearLabRuns, emptyLabStore, percentiles, readLabStore, writeLabStore, LAB_RUN_LIMIT } from "../src/lib/ai/lab-store.ts";

/** Plays the real cave engine, dodging a lane now and then, and feeds every step to the recorder. */
function playCave(difficulty = "hard", ms = 60000) {
  let s = createGame("cyclops", difficulty, adaptivePlan("cyclops"), false, 20250);
  const rec = new LabRecorder({ id: 1, trial: "cyclops", difficulty, seed: 20250, startedAt: 1000 });
  let t = 0;
  while (t < ms && !s.done) {
    s = tickGame(s, 32);
    t += 32;
    if (t % 1600 < 32 && isCave(s)) s = gameAction(s, { type: "move", dx: s.lane === 2 ? -2 : 1 });
    rec.observe({ elapsed: s.elapsed, score: s.score, runtime: aiRuntimeOf(s), lane: isCave(s) ? { index: s.lane, labels: ["Left", "Centre", "Right"], title: "Lane" } : undefined });
  }
  return { s, rec };
}

test("the lab keeps every decision the rival made, not only the engine's last few", () => {
  const ai = newRuntime("polyphemus", "Polyphemus", "Lane tracking");
  const rec = new LabRecorder({ id: 1, trial: "cyclops", difficulty: "hard", seed: 1 });
  for (let i = 0; i < 40; i++) {
    const d = commitDecision(ai, i * 500, { algorithm: "Lane tracking", state: "attacking", observations: [], memory: [], candidates: [{ action: `boulder:${i % 3}`, score: 10 + i, chosen: true }, { action: "boulder:x", score: 1 }], selectedAction: `Throw boulder at lane ${i % 3}`, selectedCandidate: `boulder:${i % 3}`, reason: "test" });
    rec.observe({ elapsed: i * 500, score: i, runtime: structuredClone(ai) });
    if (i > 0) { ai.decisions.at(-2).outcome = "dodged"; }
    void d;
  }
  rec.observe({ elapsed: 20000, score: 40, runtime: ai });
  assert.equal(ai.decisions.length, DECISION_LIMIT, "the engine itself keeps only the newest few");
  assert.equal(rec.trace.decisions.length, 40, "the lab keeps all forty");
  assert.equal(new Set(rec.trace.decisions.map(d => d.id)).size, 40, "no decision twice");
  assert.ok(rec.trace.decisions.at(-2).outcome === "dodged", "an outcome that arrives later updates its row");
  assert.ok(rec.trace.decisions.every(d => d.candidates.filter(c => c.chosen).length === 1));
});

test("on the real cave engine, every committed decision is recorded once, in order", () => {
  const { s, rec } = playCave("easy", 40000);
  const trace = rec.trace, runtime = aiRuntimeOf(s);
  assert.ok(runtime.stats.decisions > 0);
  assert.equal(trace.decisions.length, runtime.stats.decisions, "one row per decision the engine committed");
  assert.equal(new Set(trace.decisions.map(d => d.id)).size, trace.decisions.length);
  assert.ok(trace.decisions.every((d, i) => i === 0 || d.at >= trace.decisions[i - 1].at), "in game-time order");
  assert.equal(trace.algorithm, runtime.algorithm);
});

test("lane time adds up to the time played, and samples follow the score", () => {
  const { s, rec } = playCave("normal", 20000);
  const heat = rec.trace.heat;
  assert.equal(heat.kind, "lanes");
  const total = heat.values.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - s.elapsed) <= 200, `lane time ${total} vs elapsed ${s.elapsed}`);
  assert.ok(heat.values.filter(v => v > 0).length >= 2, "the player moved between lanes");
  assert.ok(rec.trace.samples.length > 10);
  assert.ok(rec.trace.samples.every((x, i) => i === 0 || x.t > rec.trace.samples[i - 1].t));
});

test("finish records the result, and missed notes replace lane time where given", () => {
  const rec = new LabRecorder({ id: 2, trial: "sirens", difficulty: "easy", seed: 1 });
  rec.observe({ elapsed: 1000, score: 10, runtime: null });
  const t = rec.finish({ won: false, elapsed: 42000, score: 900, misses: { labels: ["Red", "Blue", "Green", "Gold"], values: [0, 3, 1, 0], title: "Missed notes" } });
  assert.equal(t.won, false);
  assert.equal(t.elapsed, 42000);
  assert.deepEqual(t.heat, { kind: "lanes", labels: ["Red", "Blue", "Green", "Gold"], values: [0, 3, 1, 0], unit: "misses", title: "Missed notes" });
  assert.equal(t.decisions.length, 0, "no runtime, no invented decisions");
});

test("a grid board counts steps onto cells, not frames", () => {
  const rec = new LabRecorder({ id: 3, trial: "lotus", difficulty: "easy", seed: 1 });
  for (let i = 0; i < 10; i++) rec.observe({ elapsed: i * 16, score: 0, runtime: null, cell: { x: 1, y: 1, w: 4, h: 3, title: "Garden" } });
  rec.observe({ elapsed: 200, score: 0, runtime: null, cell: { x: 2, y: 1, w: 4, h: 3, title: "Garden" } });
  assert.equal(rec.trace.heat.values[1 * 4 + 1], 1);
  assert.equal(rec.trace.heat.values[1 * 4 + 2], 1);
});

test("distribution and forecast tallies read only recorded rows", () => {
  const rows = [{ action: "Throw boulder at Left lane" }, { action: "Throw boulder at Left lane" }, { action: "Throw boulder at Right lane", outcome: "correct" }, { action: "Hold", outcome: "wrong" }];
  assert.deepEqual(actionDistribution(rows)[0], { action: "Throw boulder at Left lane", count: 2 });
  assert.deepEqual(forecastHits(rows), { right: 1, total: 2 });
  assert.equal(forecastHits([{ action: "x", outcome: "hit" }]), null);
  // The engine's own forecast counts win over judging rows, and runs add up.
  assert.deepEqual(forecastTotals([{ decisions: [], forecast: { right: 3, total: 5 } }, { decisions: rows }]), { right: 4, total: 7 });
  assert.equal(forecastTotals([{ decisions: [] }]), null);
});

test("the store keeps a bounded history, survives bad data, and measures latency honestly", () => {
  let store = emptyLabStore();
  for (let i = 0; i < LAB_RUN_LIMIT + 5; i++) store = addLabRun(store, { id: i, trial: "cyclops", difficulty: "easy", elapsedMs: 1000 * i }, { id: i, trial: "cyclops", decisions: [], samples: [] });
  assert.equal(store.runs.length, LAB_RUN_LIMIT);
  assert.equal(store.runs[0].id, 5, "the oldest runs go first");
  store = addLatency(store, "commentary", [{ at: 1, ms: 300 }, { at: 2, ms: -5 }, { at: 3, ms: 900 }]);
  assert.equal(store.latency.commentary.length, 2, "a negative time is not a measurement");
  assert.deepEqual(percentiles([300, 900, 600]), { median: 600, p95: 900, n: 3 });
  assert.equal(percentiles([]), null);
  const mem = new Map();
  writeLabStore(store, { setItem: (k, v) => mem.set(k, v) });
  const back = readLabStore({ getItem: k => mem.get(k) ?? null });
  assert.equal(back.runs.length, LAB_RUN_LIMIT);
  assert.deepEqual(readLabStore({ getItem: () => "{not json" }), emptyLabStore());
  assert.deepEqual(readLabStore({ getItem: () => JSON.stringify({ runs: [{ nope: 1 }], latency: { oracle: [{ at: 1, ms: "fast" }] } }) }), emptyLabStore());
  assert.equal(clearLabRuns(store, "cyclops").runs.length, 0);
});
