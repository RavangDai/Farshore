import test from "node:test";
import assert from "node:assert/strict";
import { standardPlan, trials } from "../src/lib/arcade/arcade.ts";
import { createGame, demonstrate, gameAction, tickGame } from "../src/lib/arcade/arcade-runtime.ts";
import { TrialRecorder, huntDraft, raceDraft } from "../src/lib/telemetry/telemetry.ts";
import { attemptSchema } from "../src/lib/telemetry/memory.ts";
import { mazePath } from "../src/lib/encounters/odyssey-games.ts";

const start = (id, difficulty = "normal", seed = 7, practice = false, original = false) => createGame(id, difficulty, standardPlan(id), practice, seed, original);

/** Plays a round under a recorder, with `drive` choosing the actions before each tick. */
function play(id, drive = () => [], { difficulty = "normal", seed = 7, maxMs = 240000, mode = "voyage", original = false } = {}) {
  let s = start(id, difficulty, seed, false, original);
  const rec = new TrialRecorder(s, { mode, tactic: "Patrol" });
  const step = next => { if (next !== s) { rec.observe(s, next); s = next; } };
  for (let t = 0; t < maxMs && !s.done; t += 32) {
    for (const a of drive(s, t)) step(gameAction(s, a));
    if (!s.done) step(tickGame(s, 32));
  }
  return { state: s, draft: rec.finish(s, s.done ? (s.won ? "won" : "lost") : "abandoned") };
}

test("the cave: lane shares, hits and their causes are the engine's own", () => {
  // Standing still in the middle lane is the surest way to be struck.
  const { state, draft } = play("cyclops");
  assert.equal(draft.outcome, "lost");
  assert.equal(draft.metrics.hitsTaken, state.damageTaken);
  assert.equal(draft.metrics.laneMiddle, 100);
  assert.equal(draft.labels.favouriteLane, "middle");
  assert.equal(draft.metrics.laneChanges, 0);
  assert.equal(draft.seconds, Math.round(state.elapsed / 1000));
  assert.equal(draft.setbacks.length, state.damageTaken);
  assert.equal(draft.metrics.boulderHits + draft.metrics.obstacleHits, state.damageTaken);
  assert.ok(draft.setbacks.every(x => x.cause !== "an obstacle"), `every blow has a named cause: ${JSON.stringify(draft.setbacks)}`);
  assert.ok(draft.setbacks.every(x => /the middle lane of/.test(x.where)));
  const named = Object.keys(draft.metrics).filter(k => k.startsWith("hit:"));
  assert.equal(named.reduce((n, k) => n + draft.metrics[k], 0), state.damageTaken);
  assert.equal(draft.events[0].kind, "start");
  assert.equal(draft.events.at(-1).kind, "end");
  assert.equal(draft.reason, state.feedback);
});

test("the cave: moving between lanes, jumping and sliding are counted as played", () => {
  let n = 0;
  const { state, draft } = play("cyclops", (s, t) => (t % 960 === 0 ? [[{ type: "move", dx: n++ % 2 ? 1 : -1 }], [{ type: "jump" }], [{ type: "slide" }]][n % 3] : []), { maxMs: 12000 });
  assert.ok(draft.metrics.laneChanges > 0 && draft.metrics.jumps > 0 && draft.metrics.slides > 0);
  const total = state.laneMs.reduce((a, b) => a + b, 0);
  assert.equal(draft.metrics.laneLeft, Math.round((state.laneMs[0] / total) * 100));
  assert.ok(Math.abs(draft.metrics.laneLeft + draft.metrics.laneMiddle + draft.metrics.laneRight - 100) <= 2);
});

test("lotus: a direct rescue has a full route efficiency, and the route is remembered", () => {
  const { state, draft } = play("lotus", s => { const next = demonstrate(s); if (next === s) return []; return [{ type: "move", dx: next.player.x - s.player.x, dy: next.player.y - s.player.y }]; }, { difficulty: "easy" });
  assert.equal(draft.metrics.sailorsRescued, state.rescued);
  assert.ok(state.rescued >= 1, "the demonstration rescues someone");
  assert.ok(draft.metrics.routeEfficiency >= 90, `shortest paths are efficient: ${draft.metrics.routeEfficiency}`);
  assert.ok(draft.labels.route.length > 0);
  assert.ok(draft.metrics.firstRescue > 0 && draft.metrics.firstRescue <= draft.seconds);
  assert.equal(draft.metrics.hitsTaken, state.damageTaken);
  assert.ok(draft.events.some(e => e.kind === "decision" && /sailor in the/.test(e.text)));
});

test("lotus: wandering lowers the efficiency", () => {
  const s0 = start("lotus", "easy"), rec = new TrialRecorder(s0, { mode: "voyage", tactic: "Patrol" });
  let s = s0;
  const move = (dx, dy) => { const next = gameAction(s, { type: "move", dx, dy }); if (next !== s) { rec.observe(s, next); s = next; } const t = tickGame(s, 100); rec.observe(s, t); s = t; const u = tickGame(s, 100); rec.observe(s, u); s = u; };
  // Out and back along the same corridor before setting off.
  for (let i = 0; i < 4; i++) { move(1, 0); move(1, 0); move(-1, 0); move(-1, 0); }
  const target = s.sailors[0];
  for (let i = 0; i < 60 && !s.carrying && !s.done; i++) { const p = mazePath(s.player, target, s.layout.maze)[0]; move(p.x - s.player.x, p.y - s.player.y); }
  if (s.carrying) { const draft = rec.finish(s, "abandoned"); assert.ok(draft.metrics.routeEfficiency < 75, `${draft.metrics.routeEfficiency}`); assert.ok(draft.metrics.repeatedSteps > 0); }
});

test("every trial records a round: finished or left, with sound data and nothing invented", () => {
  for (const t of trials) {
    const { state, draft } = play(t.id, () => [], { maxMs: 200000 });
    assert.ok(draft, t.id);
    assert.ok(draft.outcome === "lost" || draft.outcome === "won" || draft.outcome === "abandoned", t.id);
    assert.equal(draft.metrics.score, Math.max(0, Math.round(state.score)), t.id);
    for (const [k, v] of Object.entries(draft.metrics)) assert.ok(Number.isFinite(v), `${t.id} ${k} = ${v}`);
    const stored = attemptSchema.safeParse({ ...draft, id: "a-test", at: 1, voyage: "v-test", notables: [] });
    assert.ok(stored.success, `${t.id}: ${stored.error?.message}`);
  }
});

test("a trial only reports the measures it has: no lanes in the maze, no sailors in the cave", () => {
  const cave = play("cyclops", () => [], { maxMs: 20000 }).draft, garden = play("lotus", () => [], { maxMs: 20000 }).draft;
  assert.equal(garden.metrics.laneLeft, undefined);
  assert.equal(cave.metrics.sailorsRescued, undefined);
  // The garden's efficiency is unknown until a leg is finished, not zero.
  assert.equal(garden.metrics.routeEfficiency, undefined);
});

test("the original cave tactics are told apart from the runner", () => {
  const { draft } = play("cyclops", () => [], { original: true, maxMs: 5000 });
  assert.equal(draft.labels.variant, "original tactics");
  assert.equal(draft.metrics.laneLeft, undefined);
});

test("the Sirens, the strait and the hall: misses, strikes and arrows match the engine", () => {
  const song = play("sirens");
  assert.equal(song.draft.metrics.notesMissed, song.state.misses);
  assert.equal(song.draft.metrics.missedRed + song.draft.metrics.missedBlue + song.draft.metrics.missedGreen + song.draft.metrics.missedGold, song.state.laneMisses.reduce((a, b) => a + b, 0));
  const strait = play("scylla");
  assert.equal(strait.draft.metrics.hitsTaken, strait.state.hits);
  assert.equal(strait.draft.metrics.rowing, 0);
  assert.equal(strait.draft.labels.endedBy, strait.state.escape <= 0 ? "the whirlpool" : "five strikes on the hull");
  const bow = play("bow", (s, t) => (s.phase === "player" && !s.drawing ? [{ type: "draw", held: true }] : s.phase === "player" && s.draw >= 1 ? [{ type: "draw", held: false }] : []));
  assert.equal(bow.draft.metrics.arrows, bow.state.shots.length);
  assert.equal(bow.draft.metrics.axes, bow.state.shots.reduce((a, b) => a + b, 0));
  assert.equal(bow.draft.labels.arrows, bow.state.shots.join(", "));
});

test("recording never changes the round, closes once, and drops a round left before it began", () => {
  const a = start("cyclops"), b = structuredClone(a), rec = new TrialRecorder(a, { mode: "voyage", tactic: "x" });
  const next = tickGame(a, 32), copy = structuredClone(next);
  rec.observe(a, next);
  assert.deepEqual(a, b);
  assert.deepEqual(next, copy);
  assert.equal(new TrialRecorder(a, { mode: "voyage", tactic: "x" }).finish(next, "abandoned"), null);
  assert.ok(rec.finish({ ...next, elapsed: 9000 }, "abandoned"));
  assert.equal(rec.finish(next, "abandoned"), null);
});

test("the rescue race and the hunt keep their own results, apart from the voyage", () => {
  const base = play("lotus", () => [], { maxMs: 6000 }).draft;
  const side = (rescued, finishMs) => ({ rescued, finishMs, reachedMs: finishMs, damage: 0, relics: 0, out: false });
  const lost = raceDraft(base, { winner: "ai", reason: "finished", ms: 61000, human: side(1, null), ai: side(3, 61000) }, "The lotus garden");
  assert.equal(lost.mode, "race");
  assert.equal(lost.outcome, "lost");
  assert.equal(lost.metrics.rescueLead, -2);
  assert.equal(lost.metrics.rivalFinishSeconds, 61);
  assert.equal(lost.metrics.finishSeconds, undefined);
  assert.equal(raceDraft(base, { winner: "draw", reason: "timeout", ms: 1000, human: side(0, null), ai: side(0, null) }, "g").outcome, "drawn");
  const hunt = huntDraft({ winner: "hunters", reason: "caught", ms: 45000, rescued: 2, catches: 3, leaps: 1, sprints: 4, thirdMs: 9000 }, "hard", "g");
  assert.equal(hunt.outcome, "won");
  assert.equal(hunt.metrics.sailorsEscaped, 2);
  assert.ok(attemptSchema.safeParse({ ...hunt, id: "a-1", at: 1, voyage: "v-1", notables: [] }).success);
});
