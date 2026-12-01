import test from "node:test";
import assert from "node:assert/strict";
import { PROGRESSION, AEOLUS, CALYPSO, CAVE, CIRCE, LOTUS, SIRENS, BOW_RAMP, climb, stageOfCount, stageOfShare, tuned } from "../src/lib/encounters/progression.ts";
import { createGame, tickGame, gameAction } from "../src/lib/arcade/arcade-runtime.ts";
import { adaptivePlan, standardPlan } from "../src/lib/arcade/arcade.ts";
import { adventureStage, newAdventure } from "../src/lib/encounters/odyssey-games.ts";
import { caveStage } from "../src/lib/encounters/cave-runner.ts";
import { chartSection } from "../src/lib/encounters/sirens-rhythm.ts";
import { mythicAction, newMythic, tickMythic } from "../src/lib/encounters/mythic.ts";

const TIERS = ["easy", "normal", "hard"];
/** Larger means harder, whichever way a tuning runs. */
const hardness = (t, v) => (t.harder === "lower" ? -v : v);

test("every trial has three named stages and tunings for all three difficulties", () => {
  assert.deepEqual(Object.keys(PROGRESSION).sort(), ["aeolus", "bow", "calypso", "circe", "cyclops", "lotus", "scylla", "sirens"]);
  for (const p of Object.values(PROGRESSION)) {
    assert.equal(p.stages.length, 3, p.trial);
    assert.equal(p.announce.length, 2, p.trial);
    assert.ok(p.tunings.length >= 2, `${p.trial} tunes at least two things`);
    for (const t of p.tunings) for (const row of t.table) assert.equal(row.length, 3, `${p.trial} ${t.key}`);
  }
});

test("each round only grows harder, stage by stage, on every difficulty", () => {
  for (const p of Object.values(PROGRESSION)) for (const t of p.tunings) for (const [i, d] of TIERS.entries()) {
    const [a, b, c] = t.table[i].map(v => hardness(t, v));
    assert.ok(a <= b && b <= c, `${p.trial} ${t.key} on ${d}: ${t.table[i].join(" → ")}`);
  }
  // And something really changes in every trial.
  for (const p of Object.values(PROGRESSION)) assert.ok(p.tunings.some(t => TIERS.some(d => climb(t, d) !== 0)), `${p.trial} ramps`);
});

test("at every stage, Medium is at least as hard as Easy and Hard at least as hard as Medium", () => {
  for (const p of Object.values(PROGRESSION)) for (const t of p.tunings) for (const stage of [0, 1, 2]) {
    const [e, m, h] = TIERS.map((_, i) => hardness(t, t.table[i][stage]));
    assert.ok(e <= m && m <= h, `${p.trial} ${t.key} stage ${stage + 1}: ${TIERS.map((_, i) => t.table[i][stage]).join(" / ")}`);
  }
});

test("stage 1 is where each difficulty always started", () => {
  const first = table => table.map(row => row[0]);
  assert.deepEqual(first(LOTUS.guardStepMs), [1050, 780, 600]);
  assert.deepEqual(first(LOTUS.chaseRange), [0, 7, 7]);
  assert.deepEqual(first(CAVE.throwEveryMs), [3400, 2750, 2300]);
  assert.deepEqual(first(CAVE.spacingM), [46, 40, 35]);
  assert.deepEqual(first(AEOLUS.gapPx), [200, 175, 155]);
  assert.deepEqual(first(AEOLUS.speed), [135, 150, 165]);
  assert.deepEqual(first(AEOLUS.gateEveryMs), [2900, 2900, 2900]);
  assert.deepEqual(first(CIRCE.yourDropMs), [8000, 6200, 4600]);
  assert.deepEqual(first(CIRCE.herDropMs), [6500, 5400, 4400]);
  assert.deepEqual(first(CALYPSO.current), [0.2, 0.32, 0.44]);
  assert.deepEqual(first(CALYPSO.stormEveryMs), [10000, 8000, 6500]);
  assert.deepEqual(first(BOW_RAMP.windRange), [40, 80, 110]);
  assert.deepEqual(first(SIRENS.missTemptation), [8, 10, 12]);
});

test("the fairness floors hold at the hardest stage", () => {
  assert.ok(Math.min(...AEOLUS.gapPx.flat()) - 30 >= 90, "every wind gate leaves at least 90 px beyond the ship's own reach");
  assert.ok(Math.min(...CALYPSO.warningMs.flat()) >= 1500, "a lightning strike is always warned 1.5 s or more");
  assert.ok(Math.min(...CAVE.spacingM.flat()) >= 28, "hazard waves stay at least 28 m apart");
  assert.ok(Math.max(...BOW_RAMP.windRange.flat()) / 2 * 0.009 / 0.043 < 60, "the strongest draught can still be aimed into with the sight");
});

test("stages split rounds and counts the way the tables are labelled", () => {
  assert.deepEqual([0, 0.3, 0.34, 0.66, 0.67, 0.99].map(stageOfShare), [1, 1, 2, 2, 3, 3]);
  assert.deepEqual([1, 2, 3, 4, 5].map(k => stageOfCount(k, 5)), [1, 1, 2, 2, 3], "crossings and arrows: 1-2, 3-4, the last");
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(k => stageOfCount(k, 7)), [1, 1, 1, 2, 2, 3, 3], "Hard's seven verses");
});

test("Aeolus narrows its gates and speeds them up in the storm", () => {
  for (const d of TIERS) {
    let s = createGame("aeolus", d, standardPlan("aeolus"), false, 1);
    s = { ...s, elapsed: s.duration * 0.8, invulnerable: 1e9, gates: [], spawn: 0 };
    s = tickGame(s, 16);
    assert.equal(adventureStage(s), 3);
    assert.equal(s.gates.at(-1).gap, tuned(AEOLUS.gapPx, d, 3), d);
    assert.equal(s.spawn, tuned(AEOLUS.gateEveryMs, d, 3) - 0, d);
    const x = s.gates.at(-1).x;
    s = tickGame(s, 100);
    assert.ok(Math.abs((x - s.gates.at(-1).x) - tuned(AEOLUS.speed, d, 3) / 10) < 0.01, `${d} gates move at the storm's speed`);
  }
});

test("Calypso's currents quicken at the third and fifth crossings", () => {
  for (const d of TIERS) {
    let s = createGame("calypso", d, standardPlan("calypso"), false, 1);
    const speeds = [Math.abs(s.rows[0].speed)];
    for (let crossing = 1; crossing < 5; crossing++) {
      // Land on the far shore: the next crossing's rows are laid for its stage.
      s = { ...s, row: 7, moveClock: 0, invulnerable: 1e9 };
      s = gameAction(s, { type: "move", dx: 0, dy: -1 });
      speeds.push(Math.abs(s.rows[0].speed));
    }
    assert.deepEqual(speeds.map(v => Math.round(v * 1000) / 1000), [1, 1, 2, 2, 3].map(stage => tuned(CALYPSO.current, d, stage)), d);
    assert.match(s.feedback, /storm breaks/, "the last crossing is announced");
  }
});

test("Lotus guardians step faster for the last sailors, and Easy's begin to chase", () => {
  for (const d of TIERS) for (const rescued of [0, 2]) {
    const s = newAdventure("lotus", d, adaptivePlan("lotus"), false, 1, { ramp: true });
    s.rescued = rescued;
    let ms = 0;
    const patrol = s.patrol;
    let next = s;
    while (next.patrol === patrol && ms < 3000) { next = tickGame(next, 10); ms += 10; }
    assert.ok(Math.abs(ms - tuned(LOTUS.guardStepMs, d, rescued + 1)) < 10, `${d} after ${rescued} sailors: ${ms} ms`);
  }
  // The race and the hunt keep the garden the policy was trained on.
  const race = newAdventure("lotus", "hard", standardPlan("lotus"), false, 1);
  race.rescued = 2;
  assert.equal(adventureStage(race), 1);
});

test("the cave throws more often in each later section", () => {
  for (const d of TIERS) {
    const s = createGame("cyclops", d, adaptivePlan("cyclops"), false, 9);
    assert.equal(caveStage({ ...s, zone: "cave" }), 1);
    assert.equal(caveStage({ ...s, zone: "daylight" }), 3);
    assert.equal(caveStage({ ...s, zone: "daylight", practice: true }), 1, "practice keeps the first section's pace");
    assert.ok(tuned(CAVE.throwEveryMs, d, 3) < tuned(CAVE.throwEveryMs, d, 1));
  }
});

test("Circe brews faster in the final curse", () => {
  for (const d of TIERS) {
    let s = newMythic("circe", d, standardPlan("circe"), false, 3);
    s = { ...s, elapsed: 100000, rivalTimer: 0 };
    let ms = 0;
    const turnBefore = s.rivalScore + s.rivalBoard.filter(Boolean).length;
    while (s.rivalTimer + 50 >= ms && !s.done && ms < 9000) { s = tickMythic(s, 50); ms += 50; if (s.rivalTimer < ms - 60) break; }
    assert.ok(Math.abs(ms - tuned(CIRCE.herDropMs, d, 3)) <= 60, `${d}: Circe dropped after ${ms} ms`);
    void turnBefore;
  }
});

test("the Sirens' last verses carry more notes than their opening ones", () => {
  const melody = Array.from({ length: 8 }, (_, i) => ({ lane: i % 4, rest: false }));
  for (const [d, sections] of [["easy", 5], ["normal", 6], ["hard", 7]]) {
    const count = k => chartSection(melody, k, 0, 500, d, false, 1, () => 0.1, sections).length;
    assert.ok(count(sections) > count(2), `${d}: verse ${sections} has ${count(sections)} notes, verse 2 has ${count(2)}`);
  }
  // Practice keeps the difficulty's own song.
  assert.equal(chartSection(melody, 2, 0, 500, "hard", true, 1, () => 0.1, 2).length, chartSection(melody, 2, 0, 500, "hard", true, 1, () => 0.1).length);
});

test("Ithaca's draught can blow harder at the last arrow, and stays within its stage's range", () => {
  const winds = { 1: [], 3: [] };
  for (let seed = 1; seed <= 60; seed++) {
    let s = newMythic("bow", "hard", standardPlan("bow"), false, seed * 7919);
    for (let guard = 0; !s.done && guard < 400; guard++) {
      if (s.phase === "player") {
        winds[s.turn <= 2 ? 1 : s.turn === 5 ? 3 : 2]?.push(Math.abs(s.wind));
        s = mythicAction(s, { type: "draw", held: true });
        for (let k = 0; k < 20; k++) s = tickMythic(s, 50);
        s = mythicAction(s, { type: "draw", held: false });
      } else s = tickMythic(s, 500);
    }
  }
  assert.ok(Math.max(...winds[1]) <= tuned(BOW_RAMP.windRange, "hard", 1) / 2);
  assert.ok(Math.max(...winds[3]) <= tuned(BOW_RAMP.windRange, "hard", 3) / 2);
  assert.ok(Math.max(...winds[3]) > tuned(BOW_RAMP.windRange, "hard", 1) / 2, "the last arrow can meet a draught no first arrow could");
});
