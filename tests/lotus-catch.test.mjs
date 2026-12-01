import test from "node:test";
import assert from "node:assert/strict";
import { createGame, tickGame, gameAction } from "../src/lib/arcade/arcade-runtime.ts";
import { gamePlan, standardPlan } from "../src/lib/arcade/arcade.ts";
import { LOTUS, LOTUS_TRAINED, tuned } from "../src/lib/encounters/progression.ts";
import { RESPAWN_MS, lotusBodyOn, lotusGlideMs, lotusGuardStepMs, lotusWardenCount, newAdventure, pathDistances } from "../src/lib/encounters/odyssey-games.ts";

const campaign = (difficulty = "hard", plan = gamePlan("lotus", []).plan) => createGame("lotus", difficulty, plan, false, 4200);
/** Puts every warden but the listed ones out of the way, far along the top corridor. */
function stage(s, wardens) {
  s.guardians = wardens.map(p => ({ ...p }));
  s.lastGuardians = s.guardians.map(p => ({ ...p }));
  s.wardenModes = s.guardians.map(() => "patrol");
  s.memory = s.guardians.map(() => 0);
  s.pickups = [];
  s.guardClock = 0;
  return s;
}
const run = (s, ms) => { for (let t = 0; t < ms && !s.done; t += 10) s = tickGame(s, 10); return s; };

test("a warden standing beside a still Odysseus catches him instead of waiting there", () => {
  for (const plan of ["undertow", "pincer"]) {
    // He just stepped east toward the warden: the old interceptor aimed at the tile ahead of him, its own tile, and froze.
    let s = campaign("hard", { ...gamePlan("lotus", []).plan, planId: plan });
    s = stage(s, [{ x: 1, y: 5 }, { x: 6, y: 1 }]);
    s.player = { x: 5, y: 1 }; s.previous = { x: 4, y: 1 };
    s = run(s, lotusGuardStepMs(s) * 2 + 20);
    assert.equal(s.hits, 1, `${plan}: caught within two warden steps`);
  }
});

test("walking into the tile a warden is just leaving is a catch, as it looks", () => {
  let s = campaign("hard");
  s = stage(s, [{ x: 1, y: 5 }, { x: 7, y: 1 }]);
  // The warden stepped from (6,1) to (7,1) a moment ago and is still drawn over (6,1).
  s.lastGuardians = [{ x: 1, y: 5 }, { x: 6, y: 1 }];
  s.guardClock = lotusGlideMs(s) / 4;
  s.player = { x: 5, y: 1 }; s.previous = { x: 4, y: 1 }; s.moveClock = 0;
  assert.ok(lotusBodyOn(s, { x: 6, y: 1 }));
  s = gameAction(s, { type: "move", dx: 1, dy: 0 });
  assert.equal(s.hits, 1);
  assert.deepEqual(s.player, s.layout.ship, "sent back to the ship");
  // Once the stride is half done, the tile it left is free.
  let late = stage(campaign("hard"), [{ x: 1, y: 5 }, { x: 7, y: 1 }]);
  late.lastGuardians = [{ x: 1, y: 5 }, { x: 6, y: 1 }];
  late.guardClock = lotusGlideMs(late) * 0.6;
  late.player = { x: 5, y: 1 }; late.moveClock = 0;
  late = gameAction(late, { type: "move", dx: 1, dy: 0 });
  assert.equal(late.hits, 0);
});

test("after a catch Odysseus is protected only until his first step off the ship", () => {
  let s = campaign("hard");
  s = stage(s, [{ x: 13, y: 5 }, { x: 6, y: 1 }]);
  s.player = { x: 5, y: 1 }; s.moveClock = 0;
  s = gameAction(s, { type: "move", dx: 1, dy: 0 });
  assert.equal(s.hits, 1, "stepping onto a warden is a catch");
  assert.equal(s.respawn, true);
  assert.ok(s.invulnerable <= RESPAWN_MS);
  s.moveClock = 0;
  s = gameAction(s, { type: "move", dx: 1, dy: 0 });
  assert.equal(s.invulnerable, 0, "the first step off the ship ends the protection");
  assert.equal(s.respawn, false);
});

test("only one warden can share the warded player's tile, and contact catches as soon as moly expires", () => {
  let s = stage(campaign(), [{ x: 5, y: 1 }, { x: 7, y: 1 }, { x: 1, y: 5 }]);
  s.player = { x: 6, y: 1 };
  s.protection = lotusGuardStepMs(s) + 30;
  s = run(s, lotusGuardStepMs(s) + 10);
  assert.equal(s.hits, 0);
  assert.equal(s.guardians.filter(g => g.x === 6 && g.y === 1).length, 1);
  s = run(s, 20);
  assert.equal(s.hits, 1);
  assert.deepEqual(s.player, s.layout.ship);
});

test("wardens sense Odysseus along the paths, not through hedges", () => {
  const s = campaign("hard");
  // (3,3) and (5,3) are two tiles apart across a hedge, but many steps apart on foot.
  const d = pathDistances({ x: 3, y: 3 }, s.layout.maze).get("5,3");
  assert.ok(d > 4, `walking distance ${d}`);
});

test("Hard's garden holds three wardens from the start; Medium gains a third for the last sailor; Easy keeps two", () => {
  assert.equal(campaign("hard").guardians.length, 3);
  const medium = campaign("normal");
  assert.equal(medium.guardians.length, 2);
  medium.rescued = 2;
  assert.equal(lotusWardenCount(medium), 3);
  const next = tickGame(medium, 10);
  assert.equal(next.guardians.length, 3, "the third warden rises");
  const far = pathDistances(next.player, next.layout.maze).get(`${next.guardians[2].x},${next.guardians[2].y}`);
  assert.ok(far >= 6, `and never within six steps of Odysseus (${far})`);
  const easy = campaign("easy");
  easy.rescued = 2;
  assert.equal(lotusWardenCount(easy), 2);
  assert.equal(createGame("lotus", "hard", gamePlan("lotus", []).plan, true, 4200).guardians.length, 2, "practice keeps the garden's two");
});

test("moly lasts less on harder tiers", () => {
  for (const [d, ms] of [["easy", 14000], ["normal", 10000], ["hard", 7000]]) {
    let s = stage(campaign(d), [{ x: 13, y: 9 }, { x: 13, y: 1 }]);
    s.pickups = [{ x: 2, y: 9 }];
    s.player = { x: 1, y: 9 }; s.moveClock = 0;
    s = gameAction(s, { type: "move", dx: 1, dy: 0 });
    assert.equal(s.protection, ms, d);
    assert.equal(s.protection, tuned(LOTUS.molyMs, d, 1));
  }
});

test("adaptive pressure quickens the campaign wardens, and practice ignores it", () => {
  const calm = createGame("lotus", "hard", standardPlan("lotus"), false, 4200);
  const pressed = createGame("lotus", "hard", standardPlan("lotus"), false, 4200, false, false, { adapt: 1 });
  assert.ok(lotusGuardStepMs(pressed) < lotusGuardStepMs(calm));
  assert.ok(lotusGuardStepMs(pressed) >= 230, "Odysseus stays quicker than any warden");
  const practice = createGame("lotus", "hard", standardPlan("lotus"), true, 4200, false, false, { adapt: 1 });
  assert.equal(practice.adapt, undefined);
});

test("the Rescue Race's garden keeps the rules the PPO rival was trained on", () => {
  for (const [i, d] of ["easy", "normal", "hard"].entries()) {
    let s = newAdventure("lotus", d, standardPlan("lotus"), false, 1);
    assert.equal(s.guardians.length, 2);
    assert.equal(lotusGuardStepMs(s), LOTUS_TRAINED.guardStepMs[i]);
    const patrol = s.patrol;
    let ms = 0;
    while (s.patrol === patrol && ms < 3000) { s = tickGame(s, 10); ms += 10; }
    assert.ok(Math.abs(ms - LOTUS_TRAINED.guardStepMs[i]) <= 10, `${d}: ${ms} ms`);
    assert.equal(s.wardenModes, undefined, "no campaign wardens");
  }
  // A body mid-stride is not a catch there: only the same tile is.
  let race = newAdventure("lotus", "hard", standardPlan("lotus"), false, 1);
  race.guardians = [{ x: 7, y: 1 }, { x: 13, y: 9 }];
  race.lastGuardians = [{ x: 6, y: 1 }, { x: 13, y: 9 }];
  race.guardClock = 10; race.player = { x: 5, y: 1 }; race.moveClock = 0;
  race = gameAction(race, { type: "move", dx: 1, dy: 0 });
  assert.equal(race.hits, 0);
});
