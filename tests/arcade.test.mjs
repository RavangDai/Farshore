import test from "node:test";
import assert from "node:assert/strict";
import { assistTrial, clearedCount, finishAttempt, newArcade, readArcade, standardPlan, trials, trialFor, unlocked, validPlan } from "../src/lib/arcade/arcade.ts";

const started = () => ({ ...newArcade(), started: true });
const win = () => ({ won: true, source: "standard", hits: 0, successes: 8, early: 0, late: 0, misses: 0, laneMs: [0, 0, 0], score: 800, timeMs: 30000, difficulty: "easy" });

test("every trial is open in any order once a voyage has started, saves round trip, and failures never remove clears", () => {
  let s = started();
  // No completion chain gates any trial: every one is playable from the start.
  assert.equal(unlocked(s, "lotus"), true); assert.equal(unlocked(s, "cyclops"), true); assert.equal(unlocked(s, "sirens"), true);
  // Finishing a later trial first is a legitimate move, not a no-op.
  s = finishAttempt(s, "bow", win());
  assert.equal(s.records.bow.cleared, "cleared");
  assert.deepEqual(readArcade(JSON.stringify(s)), s, "a save with only a later trial cleared must still round-trip");
  s = assistTrial(s, "lotus"); s = assistTrial(s, "cyclops"); s = assistTrial(s, "aeolus"); s = assistTrial(s, "circe"); s = finishAttempt(s, "sirens", win()); s = assistTrial(s, "scylla"); s = assistTrial(s, "calypso"); s = finishAttempt(s, "bow", win());
  assert.equal(clearedCount(s), 8); assert.deepEqual(readArcade(JSON.stringify(s)), s);
  const failed = { ...win(), won: false };
  s = finishAttempt(s, "sirens", failed);
  assert.equal(s.records.sirens.cleared, "cleared"); assert.equal(s.records.sirens.attempts, 2);
});
test("assisted trials can be replayed and upgraded to cleared", () => {
  let s = assistTrial(assistTrial(started(), "lotus"), "cyclops"); assert.equal(s.records.cyclops.cleared, "assisted");
  s = finishAttempt(s, "cyclops", win()); assert.equal(s.records.cyclops.cleared, "cleared");
  for (let i = 0; i < 5; i++) s = finishAttempt(s, "cyclops", win());
  assert.equal(s.records.cyclops.recent.length, 2); assert.equal(s.records.cyclops.attempts, 6);
});
test("malformed and impossible saves are rejected; out-of-order progress is legitimate", () => {
  assert.equal(readArcade("bad"), null); assert.equal(readArcade("null"), null);
  const s = newArcade(); s.records.bow.cleared = "cleared";
  assert.equal(readArcade(JSON.stringify(s)), null, "progress on an un-started voyage is still invalid");
  // A later trial attempted (or cleared) while an earlier one is still pending
  // is now an intended, legitimate save shape — every trial is open from the
  // start, so there is no "locked encounter" left to skip.
  const s2 = started(); s2.records.sirens.attempts = 1;
  assert.deepEqual(readArcade(JSON.stringify(s2)), s2);
  const s3 = started(); s3.records.cyclops.recent = [{ ...win(), laneMs: [-1, 0, 0] }]; s3.records.cyclops.attempts = 1; assert.equal(readArcade(JSON.stringify(s3)), null, "a genuinely malformed summary is still rejected");
});
test("cross-encounter and extra-field model plans are invalid", () => {
  assert.equal(validPlan("cyclops", { planId: "steady", focus: "left", source: "ai" }), false);
  assert.equal(validPlan("bow", { ...standardPlan("bow"), score: 3 }), false);
});
test("every trial carries its player-facing story, lore, rival quote and fixed game-owned tactics", () => {
  assert.equal(trials.length, 8);
  for (const t of trials) {
    for (const key of ["title", "location", "character", "kind", "objective", "controls", "story", "quote", "success", "lore", "standard", "adaptive"]) assert.ok(typeof t[key] === "string" && t[key].length > 3, `${t.id}.${key}`);
    assert.ok(t.plans.length === 3 && t.focuses.length === 3, t.id);
    assert.equal(validPlan(t.id, standardPlan(t.id)), true, t.id);
  }
  assert.equal(new Set(trials.map(t => t.title)).size, 8, "every trial has its own title");
});
test("saves from the three- and five-trial versions still load", () => {
  const v1 = { version: 1, started: true, records: Object.fromEntries(["cyclops", "sirens", "bow"].map(id => [id, { cleared: "pending", attempts: 0, recent: [] }])) };
  const loaded = readArcade(JSON.stringify(v1));
  assert.ok(loaded); assert.equal(loaded.legacy, true); assert.equal(loaded.records.lotus.cleared, "pending");
  const v2 = { version: 2, started: true, legacy: false, records: Object.fromEntries(["cyclops", "circe", "sirens", "scylla", "bow"].map(id => [id, { cleared: id === "circe" ? "cleared" : "pending", attempts: id === "circe" ? 1 : 0, recent: [] }])) };
  assert.equal(readArcade(JSON.stringify(v2))?.records.circe.cleared, "cleared");
});
