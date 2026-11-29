import test from "node:test";
import assert from "node:assert/strict";
import { adaptivePlan, standardPlan } from "../src/lib/arcade/arcade.ts";
import { GAME_RULES_NOTE } from "../src/lib/arcade/decisions.ts";
import { MAX_LANE_SHARE, evaluateScylla, scyllaMenu } from "../src/lib/ai/scylla.ts";
import { newPlayerModel, observeDwell } from "../src/lib/ai/player-model.ts";
import { mythicAction, newMythic, tickMythic } from "../src/lib/encounters/mythic.ts";

const view = (over = {}) => ({ at: 0, phase: 2, laneHits: [0, 0, 0], laneBlocks: [0, 0, 0], perfects: 0, hull: 5, escape: 40, warnedMs: 0, warnedRowMs: 0, ...over });
const ids = e => e.proposals.filter(p => !p.withheld).map(p => p.id);

test("Scylla's planner withholds plans it has no evidence for, and offers the fair floor always", () => {
  const e = evaluateScylla(newPlayerModel(3, 1), view({ phase: 1 }), "normal", true, "patrol", null);
  assert.ok(ids(e).includes("steady") && ids(e).includes("ladder"));
  for (const id of ["weak", "around"]) {
    const p = e.proposals.find(p => p.id === id);
    assert.ok(p.withheld, `${id} needs evidence`);
  }
  assert.ok(!e.proposals.some(p => p.id === "pairs" || p.id === "twins"), "no combinations in the first phase");
  const menu = scyllaMenu(e, "scylla-1", 0);
  assert.ok(menu.options.length >= 2 && menu.options.length <= 4);
  assert.ok(!menu.options.some(o => o.id === "weak" || o.id === "around"), "a withheld plan never reaches the menu");
});

test("a lane the record says you defend worst is leaned on, never past half the strikes", () => {
  const e = evaluateScylla(newPlayerModel(3, 1), view({ laneHits: [4, 0, 1], laneBlocks: [0, 5, 4] }), "normal", true, "pincer", null);
  const weak = e.proposals.find(p => p.id === "weak");
  assert.ok(!weak.withheld);
  assert.equal(e.weakest, 0);
  assert.equal(weak.weights[0], MAX_LANE_SHARE);
  for (const p of e.proposals) for (const w of p.weights) assert.ok(w <= MAX_LANE_SHARE + 1e-9, `${p.id} keeps every lane at or under half`);
  assert.match(String(weak.features.evidence), /4 of 4 high strikes landed/);
  assert.ok(weak.forecast > e.proposals.find(p => p.id === "steady").forecast, "its forecast comes from the record");
});

test("a shield that rests in one lane is struck around", () => {
  const model = newPlayerModel(3, 1);
  for (let i = 0; i < 100; i++) observeDwell(model, 1, 100);
  observeDwell(model, 0, 500);
  const e = evaluateScylla(model, view(), "hard", true, "patrol", null);
  const around = e.proposals.find(p => p.id === "around");
  assert.ok(!around.withheld);
  assert.equal(e.resting, 1);
  assert.ok(around.weights[1] < around.weights[0] && around.weights[1] < around.weights[2]);
});

test("the standard plan keeps to fixed rules: steady or ladder", () => {
  const e = evaluateScylla(newPlayerModel(3, 1), view({ laneHits: [4, 0, 0], laneBlocks: [0, 4, 4] }), "normal", false, "patrol", null);
  assert.deepEqual(ids(e).sort(), ["ladder", "steady"]);
});

test("each phase's plan is committed once, recorded with its candidates, and the game's pick says so", () => {
  let s = newMythic("scylla", "normal", adaptivePlan("scylla"));
  while (!s.done && s.phase < 3) {
    const seen = s.attacks.filter(a => !a.result && s.clock >= a.warnAt + 300).sort((a, b) => a.hitAt - b.hitAt)[0];
    if (seen && s.guard !== seen.lane) s = mythicAction(s, { type: "guard", lane: seen.lane });
    const defend = seen && seen.hitAt - s.clock <= 200;
    if (defend !== !s.rowing) s = mythicAction(s, { type: "row", held: !defend });
    s = tickMythic(s, 33);
  }
  const plans = s.ai.decisions.filter(d => d.selectedCandidate?.startsWith("plan:"));
  assert.equal(plans.length, 3);
  for (const d of plans) {
    assert.ok(d.candidates.length >= 2);
    assert.equal(d.candidates.filter(c => c.chosen).length, 1, "the executed plan is marked");
    assert.equal(d.chooser.by, "game");
    assert.equal(d.chooser.note, GAME_RULES_NOTE, "no model was asked, and the record says the rules chose");
    assert.match(d.reason, /^Phase \d: /);
  }
  assert.ok(plans[0].outcome, "a closed phase records how its plan fared");
});

test("with a model deciding, its pick for the next phase is played if it answers during the lull; play never waits for it", () => {
  let s = newMythic("scylla", "normal", adaptivePlan("scylla"), false, 4200, { modelDecisions: true });
  let ticks = 0;
  // No answer for phase 1: the planner's own pick, on time.
  while (s.phase < 1) { s = tickMythic(s, 50); ticks += 50; }
  assert.equal(s.clock, ticks, "the clock never paused");
  assert.equal(s.ai.decisions.at(-1).chooser.by, "game");
  // Phase 2's menu opens in the lull; the model answers.
  while (!(s.lull > 0 && s.decision)) {
    const seen = s.attacks.filter(a => !a.result && s.clock >= a.warnAt + 300).sort((a, b) => a.hitAt - b.hitAt)[0];
    if (seen && s.guard !== seen.lane) s = mythicAction(s, { type: "guard", lane: seen.lane });
    const defend = seen && seen.hitAt - s.clock <= 200;
    if (defend !== !s.rowing) s = mythicAction(s, { type: "row", held: !defend });
    s = tickMythic(s, 33);
  }
  const menu = s.decision.menu, pick = menu.options.at(-1);
  assert.equal(menu.id, "scylla-2");
  s = mythicAction(s, { type: "choose", choice: { menuId: menu.id, optionId: pick.id, reason: "Make him choose between oar and shield.", line: "Row, little king.", latencyMs: 900, model: "test-model" } });
  while (s.phase < 2) s = tickMythic(s, 33);
  const d = s.ai.decisions.at(-1);
  assert.equal(d.chooser.by, "model");
  assert.equal(d.selectedCandidate, `plan:${pick.id}`);
  assert.equal(s.strategy.id, pick.id);
  assert.match(d.reason, /^Make him choose between oar and shield\. Phase 2: /, "the game's account follows the model's reason");
});

test("a fixed-rules round still plans its phases", () => {
  let s = newMythic("scylla", "easy", standardPlan("scylla"));
  while (s.phase < 1) s = tickMythic(s, 50);
  assert.ok(["steady", "ladder"].includes(s.strategy.id));
});
