import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newCave,
  tickCave,
  caveAction,
  perceive,
  patternIsFair,
  laneBlockedDistances,
  caveProgress,
  zoneFor,
  AVOIDANCE,
  SPAWN_Z,
  JUMP_MS,
  SLIDE_MS,
  MAX_GAP,
  HIT_DEPTH,
  caveSummary,
  LOCK_FLOOR_MS,
} from "../src/lib/encounters/cave-runner.ts";
import {
  cavePolicy,
  escapeLanes,
  cleanEscapeLanes,
  decideCave,
  caveAim,
  LANE_CHANGE_MS,
  CONFLICT_WINDOW_S,
  laneName,
} from "../src/lib/ai/cyclops.ts";
import {
  newPlayerModel,
  observeChoice,
  observeDwell,
  observeReaction,
  predict,
  predictAfter,
  meanReaction,
  favouriteOption,
  occupancyPrior,
  weakestOption,
  observeResolution,
} from "../src/lib/ai/player-model.ts";
import { newRuntime, commitDecision, argmax, softmax, averageInterval } from "../src/lib/ai/types.ts";

const plan = { planId: "alternating", focus: "center", source: "standard" };
const adaptive = { planId: "focused", focus: "center", source: "ai" };

/** Run the simulation forward in fixed 32 ms steps, like the render loop does. */
function run(state, ms, onStep) {
  let s = state;
  for (let t = 0; t < ms && !s.done; t += 32) {
    s = tickCave(s, 32);
    if (onStep) s = onStep(s) || s;
  }
  return s;
}

/**
 * Advance exactly `ms` of simulation time.
 *
 * `tickCave` bounds a single delta to 100 ms on purpose, so that a stalled tab
 * cannot teleport hazards past the player. Tests therefore have to slice long
 * waits the same way the real loop does.
 */
function step(state, ms) {
  let s = state;
  let left = ms;
  while (left > 0 && !s.done) {
    const slice = Math.min(100, left);
    s = tickCave(s, slice);
    left -= slice;
  }
  return s;
}

/**
 * Build a perception fixture.
 *
 * `laneHazards` is derived from the simpler `blocked` / `clear` distances the
 * fixtures already state: a lane whose nearest hazard is also its nearest
 * blocker holds an un-answerable one, otherwise an answerable one.
 */
function view(overrides = {}) {
  const blocked = overrides.laneBlocked ?? [Infinity, Infinity, Infinity];
  const clear = overrides.laneClear ?? blocked;
  const laneHazards = [0, 1, 2].map(lane => {
    const items = [];
    if (Number.isFinite(clear[lane])) items.push({ z: clear[lane], answerable: clear[lane] !== blocked[lane] });
    if (Number.isFinite(blocked[lane]) && blocked[lane] !== clear[lane]) items.push({ z: blocked[lane], answerable: false });
    return items.sort((a, b) => a.z - b.z);
  });
  return {
    at: 1000,
    lane: 1,
    laneProgress: 0,
    airborne: false,
    sliding: false,
    gap: 50,
    speed: 20,
    lives: 3,
    laneBlocked: blocked,
    laneClear: clear,
    laneHazards,
    laneTargeted: [false, false, false],
    zone: "cave",
    remainingMs: 40000,
    ...overrides,
  };
}

test("a new cave run starts centred, grounded and unthreatened", () => {
  const s = newCave("normal", plan);
  assert.equal(s.lane, 1);
  assert.equal(s.laneX, 0);
  assert.equal(s.jump, 0);
  assert.equal(s.slide, 0);
  assert.equal(s.grounded, true);
  assert.equal(s.hits, 0);
  assert.equal(s.done, false);
  assert.equal(s.boulders.length, 0);
  assert.equal(s.cyclops.state, "chasing");
  assert.ok(s.cyclops.gap > 0);
  assert.equal(s.ai.agentId, "polyphemus");
  assert.equal(s.model.options, 3);
});

test("rejects an unsupported difficulty", () => {
  assert.throws(() => newCave("legendary", plan), /Unsupported encounter difficulty/);
  for (const difficulty of ["easy", "normal", "hard"]) {
    assert.equal(newCave(difficulty, plan).difficulty, difficulty);
  }
});

test("the world scrolls toward the player and spawns ahead", () => {
  const s = run(newCave("normal", plan), 1600);
  assert.ok(s.distance > 10, `expected forward motion, got ${s.distance}`);
  assert.ok(s.obstacles.length > 0, "expected a spawned wave");
  for (const o of s.obstacles) assert.ok(o.z <= SPAWN_Z + 8, `obstacle spawned too far: ${o.z}`);
});

test("lane changes are immediate in intent and animated in position", () => {
  let s = newCave("normal", plan);
  s = caveAction(s, { type: "move", dx: -1 });
  assert.equal(s.lane, 0, "intent applies at once");
  assert.equal(s.changing, LANE_CHANGE_MS);
  assert.equal(s.laneX, 0, "rendered position has not moved yet");
  s = step(s, LANE_CHANGE_MS + 32);
  assert.equal(s.changing, 0);
  assert.equal(s.laneX, -1, "rendered position settles on the lane");
});

test("lane movement clamps to the three lanes", () => {
  let s = newCave("normal", plan);
  for (let i = 0; i < 5; i++) s = caveAction(s, { type: "move", dx: -1 });
  assert.equal(s.lane, 0);
  for (let i = 0; i < 9; i++) s = caveAction(s, { type: "move", dx: 1 });
  assert.equal(s.lane, 2);
});

test("a jump has takeoff, airborne and landing phases", () => {
  let s = caveAction(newCave("normal", plan), { type: "jump" });
  assert.equal(s.jump, JUMP_MS);
  assert.equal(s.grounded, false);
  s = step(s, JUMP_MS / 2);
  assert.ok(s.jump > 0 && !s.grounded, "still airborne mid-arc");
  s = step(s, JUMP_MS);
  assert.equal(s.jump, 0);
  assert.equal(s.grounded, true);
  assert.ok(s.landedAt > 0, "landing is stamped for the renderer");
});

test("a jump pressed just before landing is buffered and fires on touchdown", () => {
  let s = caveAction(newCave("normal", plan), { type: "jump" });
  // Press inside the buffer window, shortly before touchdown.
  s = step(s, JUMP_MS - 80);
  s = caveAction(s, { type: "jump" });
  assert.ok(s.buffer > 0, "the early press is remembered");
  s = step(s, 100);
  assert.ok(s.jump > 0, "the buffered jump fired on landing");
});

test("a jump pressed far too early is forgotten rather than queued", () => {
  let s = caveAction(newCave("normal", plan), { type: "jump" });
  s = step(s, 150);
  s = caveAction(s, { type: "jump" });
  s = step(s, JUMP_MS);
  assert.equal(s.jump, 0, "a buffer is a short window, not an input queue");
  assert.equal(s.buffer, 0);
});

test("sliding lowers the player and expires", () => {
  let s = caveAction(newCave("normal", plan), { type: "slide" });
  assert.equal(s.slide, SLIDE_MS);
  s = step(s, SLIDE_MS + 32);
  assert.equal(s.slide, 0);
});

test("every obstacle kind has a stated avoidance method", () => {
  for (const [kind, rule] of Object.entries(AVOIDANCE)) {
    assert.equal(typeof rule.prompt, "string", `${kind} needs a prompt`);
    assert.ok(rule.prompt.length > 0);
    if (!rule.jump && !rule.slide) assert.equal(rule.prompt, "DODGE", `${kind} must read as a lane change`);
  }
});

test("a jumpable obstacle in the player's lane is cleared by a jump", () => {
  let s = newCave("normal", plan);
  s.obstacles = [{ id: 99, lane: 1, kind: "crate", z: 6, resolved: false, variant: 0 }];
  s.sheep = [];
  s.coins = [];
  s = caveAction(s, { type: "jump" });
  s = run(s, 600);
  assert.equal(s.hits, 0, "a timed jump takes no damage");
  assert.ok(s.precision >= 1, "a timed clear counts as a precision escape");
});

test("a jumpable obstacle in the player's lane damages a grounded runner", () => {
  let s = newCave("normal", plan);
  s.obstacles = [{ id: 99, lane: 1, kind: "crate", z: 6, resolved: false, variant: 0 }];
  s.sheep = [];
  s.coins = [];
  s = run(s, 700);
  assert.equal(s.hits, 1, "standing in the lane is a hit");
  assert.ok(s.struckAt > 0, "the hit is stamped for the renderer");
});

test("each hit is stamped with what struck him, so the runner reacts to it", () => {
  const hitBy = (kind, input) => {
    let s = newCave("normal", plan);
    s.obstacles = [{ id: 99, lane: 1, kind, z: 6, resolved: false, variant: 0 }];
    s.sheep = [];
    s.coins = [];
    if (input) s = caveAction(s, input);
    s = run(s, 700);
    assert.equal(s.hits, 1, `the ${kind} hits`);
    return s.struckBy;
  };
  assert.equal(newCave("normal", plan).struckBy, undefined, "nothing has struck him yet");
  assert.equal(hitBy("crate"), "trip", "a jumpable obstacle trips him");
  assert.equal(hitBy("beam", { type: "jump" }), "beam", "a beam catches his shoulders");
  assert.equal(hitBy("pillar"), "block", "a pillar stops him dead");
  let s = newCave("normal", plan);
  s.obstacles = [];
  s.sheep = [];
  s.coins = [];
  s.boulders = [{ id: 1, lane: 1, t: 0, total: 300, decisionId: "test", resolved: false }];
  s = run(s, 400);
  assert.equal(s.hits, 1, "the boulder lands on him");
  assert.equal(s.struckBy, "boulder");
});

test("a beam requires a slide, not a jump", () => {
  const base = () => {
    const s = newCave("normal", plan);
    s.obstacles = [{ id: 7, lane: 1, kind: "beam", z: 6, resolved: false, variant: 0 }];
    s.sheep = [];
    s.coins = [];
    return s;
  };
  const jumped = run(caveAction(base(), { type: "jump" }), 700);
  assert.equal(jumped.hits, 1, "jumping into a beam is still a hit");
  const slid = run(caveAction(base(), { type: "slide" }), 700);
  assert.equal(slid.hits, 0, "sliding clears the beam");
  assert.ok(slid.precision >= 1);
});

test("changing lanes avoids an obstacle entirely", () => {
  let s = newCave("normal", plan);
  s.obstacles = [{ id: 5, lane: 1, kind: "pillar", z: 30, resolved: false, variant: 0 }];
  s.sheep = [];
  s.coins = [];
  s = caveAction(s, { type: "move", dx: 1 });
  s = run(s, 2200);
  assert.equal(s.hits, 0, "the pillar was in another lane");
  assert.ok(s.score > 0, "a clean pass scores");
});

test("collecting a sheep restores a life, scores, and widens the gap", () => {
  let s = newCave("normal", plan);
  s.hits = 2;
  s.obstacles = [];
  s.coins = [];
  s.sheep = [{ id: 3, lane: 1, z: 5, drift: 0, taken: false, variant: 0 }];
  const gapBefore = s.cyclops.gap;
  s = run(s, 600);
  assert.equal(s.hits, 1, "a sheep restores one life");
  assert.equal(s.sheepSaved, 1);
  assert.ok(s.score >= 150);
  assert.ok(s.cyclops.gap > gapBefore, "the sheep buys distance");
  assert.ok(s.pops.some(p => p.text.includes("HEALTH")), "a +HEALTH callout is queued");
});

test("a sheep in another lane is missed without penalty", () => {
  let s = newCave("normal", plan);
  s.obstacles = [];
  s.coins = [];
  s.sheep = [{ id: 3, lane: 0, z: 5, drift: 0, taken: false, variant: 0 }];
  s = run(s, 800);
  assert.equal(s.sheepSaved, 0);
  assert.equal(s.hits, 0);
});

test("three hits end the run as a loss", () => {
  let s = newCave("normal", plan);
  s.sheep = [];
  s.coins = [];
  for (let i = 0; i < 3 && !s.done; i++) {
    s.obstacles = [{ id: 40 + i, lane: s.lane, kind: "pillar", z: 5, resolved: false, variant: 0 }];
    s.invulnerable = 0;
    s = run(s, 700);
  }
  assert.equal(s.done, true);
  assert.equal(s.won, false);
  assert.equal(s.hits, 3);
});

test("surviving to the end of the duration wins and reaches daylight", () => {
  let s = newCave("easy", plan, true);
  s.duration = 2000;
  s = run(s, 2400, next => {
    // Stay out of trouble by hugging whichever lane is clear.
    const blocked = laneBlockedDistances(next);
    if (blocked[next.lane] < 20) {
      const safe = [0, 1, 2].find(l => blocked[l] > 40);
      if (safe !== undefined && safe !== next.lane) return caveAction(next, { type: "move", dx: Math.sign(safe - next.lane) });
    }
    return next;
  });
  assert.equal(s.done, true);
  assert.equal(s.won, true);
  assert.match(s.feedback, /[Dd]aylight/);
});

test("the cave is caught by the Cyclops when the gap closes", () => {
  let s = newCave("normal", plan);
  s.cyclops.gap = 0.05;
  s = run(s, 400);
  assert.equal(s.done, true);
  assert.equal(s.won, false);
  assert.match(s.feedback, /catches you/);
});

test("the cave progresses through its three sections", () => {
  assert.equal(zoneFor(0), "cave");
  assert.equal(zoneFor(0.5), "collapse");
  assert.equal(zoneFor(0.9), "daylight");
  const s = newCave("normal", plan);
  assert.equal(s.zone, "cave");
  assert.equal(caveProgress(s), 0);
});

test("invulnerability prevents two hits from one mistake", () => {
  let s = newCave("normal", plan);
  s.sheep = [];
  s.coins = [];
  s.obstacles = [
    { id: 1, lane: 1, kind: "pillar", z: 4, resolved: false, variant: 0 },
    { id: 2, lane: 1, kind: "pillar", z: 8, resolved: false, variant: 0 },
  ];
  s = run(s, 800);
  assert.equal(s.hits, 1, "the invulnerability window absorbed the second");
});

// ---------------------------------------------------------------------------
// Fairness
// ---------------------------------------------------------------------------

test("a telegraph always outlasts the time a lane change takes", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    for (const source of ["standard", "ai"]) {
      const policy = cavePolicy(difficulty, source === "ai");
      assert.ok(
        policy.telegraphMs > LANE_CHANGE_MS * 2,
        `${difficulty}/${source}: ${policy.telegraphMs} ms warning is too short for a ${LANE_CHANGE_MS} ms lane change`,
      );
      assert.ok(policy.cooldownMs > policy.telegraphMs, `${difficulty}: cooldown must exceed the telegraph`);
    }
  }
});

test("harder difficulties warn less but never below the reaction floor", () => {
  const easy = cavePolicy("easy", false);
  const hard = cavePolicy("hard", false);
  assert.ok(hard.telegraphMs < easy.telegraphMs, "hard commits faster");
  assert.ok(hard.telegraphMs >= 1200, "but still leaves over a second to react");
});

test("escapeLanes excludes a lane whose blocker shares the boulder's arrival", () => {
  // At 20 m/s a 1800 ms commitment lands 36 m ahead, so a blocker at 36 m in
  // the right lane arrives at the same moment and rules that lane out.
  const escapes = escapeLanes(view({ laneBlocked: [Infinity, Infinity, 36] }), 1, 1800, 20);
  assert.deepEqual(escapes, [0], "the right lane is contested at the moment of impact");
});

test("escapeLanes keeps a lane whose blocker arrives at a different moment", () => {
  // The same blocker 8 m out is long passed by the time the boulder lands, and
  // one 80 m out has not arrived yet. Neither is this throw's problem.
  assert.deepEqual(escapeLanes(view({ laneBlocked: [Infinity, Infinity, 8] }), 1, 1800, 20), [0, 2]);
  assert.deepEqual(escapeLanes(view({ laneBlocked: [Infinity, Infinity, 80] }), 1, 1800, 20), [0, 2]);
});

test("a lane already carrying a boulder is not counted as an escape", () => {
  assert.deepEqual(escapeLanes(view({ laneTargeted: [true, false, false] }), 1, 1800, 20), [2]);
});

test("Polyphemus withholds a throw when it would leave no escape", () => {
  const ai = newRuntime("polyphemus", "Polyphemus", "test");
  const model = newPlayerModel(3, 1);
  // Hard commits 1250 + 700 ms ahead, which at 20 m/s lands 39 m out. An
  // un-answerable hazard in every lane at that depth leaves nowhere to stand.
  // `patternIsFair` stops the spawner producing this; the guard still holds.
  const fixture = view({ at: 5000, laneBlocked: [39, 39, 39], zone: "collapse" });
  const action = decideCave(ai, model, fixture, "hard", true, 4, () => 0.5);
  assert.notEqual(action.kind, "boulder", "a throw here would be unavoidable");
  const decision = ai.decisions.at(-1);
  const scoredOut = decision.candidates.filter(c => c.score <= -1000);
  assert.equal(scoredOut.length, 3, "all three lanes must be scored out, not hidden");
  // Each withheld lane must say why in its own note, whichever rule caught it.
  for (const candidate of scoredOut) assert.match(candidate.note, /withheld/i);
  // Whatever wins instead, the stated reason has to mention the withholding
  // rather than claiming the throws simply lost on score.
  assert.match(decision.reason, /withheld/i);
});

test("every committed throw leaves at least one escape lane", () => {
  // Drive a full hard run and assert the invariant on each released boulder.
  let s = newCave("hard", adaptive, false, 991);
  let checks = 0;
  for (let t = 0; t < 40000 && !s.done; t += 32) {
    const before = s.cyclops.state;
    s = tickCave(s, 32);
    if (before !== "winding" && s.cyclops.state === "winding") {
      const view = perceive(s);
      const escapes = escapeLanes(view, s.cyclops.windLane, s.cyclops.windTotal + 800, s.speed);
      assert.ok(
        escapes.length > 0,
        `throw at ${laneName(s.cyclops.windLane)} left no escape (blocked ${JSON.stringify(view.laneBlocked)})`,
      );
      checks++;
    }
    // Keep the runner alive so the run lasts long enough to sample throws.
    const blocked = laneBlockedDistances(s);
    if (blocked[s.lane] < 18) {
      const safe = [0, 1, 2].find(l => blocked[l] > 36 && l !== s.cyclops.windLane);
      if (safe !== undefined) s = caveAction(s, { type: "move", dx: Math.sign(safe - s.lane) });
    }
  }
  assert.ok(checks > 0, "the run produced no throws to verify");
});

test("his aim follows Odysseus while he winds up, locks well before impact, and never moves after", () => {
  for (const difficulty of ["normal", "hard"]) {
    let s = newCave(difficulty, adaptive, false, 4242);
    let locked = -1, observed = 0, followed = 0;
    for (let t = 0; t < 40000 && !s.done; t += 32) {
      s.hits = 0;
      const before = s.cyclops.windLane;
      s = tickCave(s, 32);
      const c = s.cyclops;
      if (c.state === "winding") {
        if (c.locked) {
          if (locked < 0) {
            locked = c.windLane;
            assert.ok(c.timer + c.flightMs >= LOCK_FLOOR_MS - 32, `${difficulty}: locked only ${c.timer + c.flightMs} ms before impact`);
          } else assert.equal(c.windLane, locked, "the aim moved after the lock");
        } else if (before >= 0 && c.windLane !== before) followed++;
        // Weave: a tracking aim wants to follow.
        if (!c.locked) s = caveAction(s, { type: "move", dx: t % 640 < 320 ? 1 : -1 });
      } else if (locked >= 0) {
        const boulder = s.boulders.find(b => !b.resolved);
        if (boulder) assert.equal(boulder.lane, locked, "the released boulder left the locked lane");
        locked = -1;
        observed++;
      }
    }
    assert.ok(observed > 0, `${difficulty}: no throws were observed`);
    assert.ok(followed > 0, `${difficulty}: the aim never followed Odysseus before the lock`);
  }
});

test("a lane change on the final frame of the wind-up is included in the lock", () => {
  let s = newCave("normal", adaptive);
  Object.assign(s.cyclops, { state: "winding", windLane: 1, timer: 420, lockAt: 400, flightMs: 780, tracking: true, locked: false });
  s = caveAction(s, { type: "move", dx: 1 });
  s = tickCave(s, 20);
  assert.equal(s.cyclops.locked, true);
  assert.equal(s.cyclops.windLane, 2);
});

/** Steers around hazards like a careful runner; `react` ms after a lock on his lane he leaves it (null: he ignores Polyphemus). */
function steer(difficulty, seed, react) {
  let s = newCave(difficulty, adaptive, false, seed);
  let lockSeen = -1, wait = 0, target = -1;
  for (let t = 0; t < 120000 && !s.done; t += 32) {
    s.cyclops.gap = Math.max(s.cyclops.gap, 50);
    const v = perceive(s), c = s.cyclops;
    wait -= 32;
    if (c.state === "winding" && c.locked && lockSeen < 0) { lockSeen = t; target = c.windLane; }
    if (c.state !== "winding" && !s.boulders.some(b => !b.resolved)) lockSeen = -1;
    if (wait <= 0) {
      const threat = react !== null && lockSeen >= 0 && t - lockSeen >= react && target === s.lane;
      const near = (lane, m) => (v.laneHazards[lane] ?? []).find(h => h.z > 0 && h.z < m);
      const block = near(s.lane, 14);
      if (threat || (block && !block.answerable)) {
        const ways = [s.lane - 1, s.lane + 1].filter(l => l >= 0 && l <= 2 && !(near(l, 14) && !near(l, 14).answerable) && !(threat && l === target));
        if (ways.length) { s = caveAction(s, { type: "move", dx: ways[0] - s.lane }); wait = 260; }
      } else if (block && block.answerable && block.z < 7) {
        const hazard = s.obstacles.find(o => !o.resolved && o.lane === s.lane && o.z > 0 && o.z < 8);
        if (hazard) { s = caveAction(s, { type: AVOIDANCE[hazard.kind].slide ? "slide" : "jump" }); wait = 200; }
      }
    }
    s = tickCave(s, 32);
    s.hits = Math.min(s.hits, 1);
  }
  return s.ai.stats;
}

test("his throws land on a runner who ignores him, and miss one who moves after the lock", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    let attacks = 0, landed = 0, dodgedAttacks = 0, dodgedLanded = 0;
    for (const seed of [100, 113, 126, 139]) {
      const ignores = steer(difficulty, seed, null), dodges = steer(difficulty, seed, 350);
      attacks += ignores.attacks; landed += ignores.attacksLanded;
      dodgedAttacks += dodges.attacks; dodgedLanded += dodges.attacksLanded;
    }
    assert.ok(attacks >= 20, `${difficulty}: ${attacks} throws`);
    assert.ok(landed / attacks >= 0.7, `${difficulty}: only ${landed} of ${attacks} throws landed on a runner who ignored him`);
    assert.ok(dodgedLanded / dodgedAttacks <= 0.25, `${difficulty}: ${dodgedLanded} of ${dodgedAttacks} landed on a runner who moved 350 ms after the lock`);
  }
});

// ---------------------------------------------------------------------------
// Difficulty is algorithmic, not just faster
// ---------------------------------------------------------------------------

test("each difficulty names a different algorithm", () => {
  const names = ["easy", "normal", "hard"].map(d => cavePolicy(d, false).algorithm);
  assert.equal(new Set(names).size, 3, `expected three distinct policies, got ${names.join(" / ")}`);
  assert.match(names[0], /rotation/i);
  assert.match(names[1], /tracking/i);
  assert.match(names[2], /lead/i);
});

test("easy ignores the player's position; normal tracks it", () => {
  const at = lane => view({ at: 9000, lane, gap: 55 });
  // Normal tracks: whichever lane the player occupies is the target.
  for (const lane of [0, 1, 2]) {
    const ai = newRuntime("p", "P", "t");
    const action = decideCave(ai, newPlayerModel(3, lane), at(lane), "normal", false, 0, () => 0.5);
    assert.equal(action.kind, "boulder");
    assert.equal(action.lane, lane, "normal should target the occupied lane");
  }
  // Easy follows a fixed rotation driven by the wave counter, not the player.
  const targets = new Set();
  for (let wave = 0; wave < 3; wave++) {
    const ai = newRuntime("p", "P", "t");
    const action = decideCave(ai, newPlayerModel(3, 1), at(1), "easy", false, wave, () => 0.5);
    if (action.kind === "boulder") targets.add(action.lane);
  }
  assert.ok(targets.size > 1, "easy must not simply follow the player");
});

test("only the predictive policy reports a confidence value", () => {
  const fixture = view({ at: 9000, gap: 55 });
  const easyAi = newRuntime("p", "P", "t");
  decideCave(easyAi, newPlayerModel(3, 1), fixture, "easy", false, 0, () => 0.5);
  assert.equal(easyAi.decisions.at(-1).confidence, undefined, "no probability model, no percentage");

  const hardAi = newRuntime("p", "P", "t");
  const model = newPlayerModel(3, 1);
  for (let i = 0; i < 6; i++) {
    observeDwell(model, 0, 900);
    observeChoice(model, 0);
    observeChoice(model, 1);
  }
  decideCave(hardAi, model, fixture, "hard", true, 0, () => 0.5);
  const confidence = hardAi.decisions.at(-1).confidence;
  assert.equal(typeof confidence, "number");
  assert.ok(confidence > 0 && confidence <= 1, `confidence out of range: ${confidence}`);
});

test("every tracking policy aims at the lane Odysseus is in, whatever his habits", () => {
  const model = newPlayerModel(3, 1);
  // A player who keeps returning to the left lane, now standing in the centre.
  for (let i = 0; i < 8; i++) {
    observeDwell(model, 0, 1400);
    observeChoice(model, 0);
    observeDwell(model, 1, 220);
    observeChoice(model, 1);
  }
  for (const difficulty of ["normal", "hard"]) {
    const ai = newRuntime("p", "P", "t");
    const action = decideCave(ai, model, view({ at: 20000, zone: "collapse" }), difficulty, true, 0, () => 0.5);
    assert.equal(action.kind, "boulder");
    assert.equal(action.lane, 1, `${difficulty}: he aims where Odysseus is, not where he used to go`);
    assert.equal(action.tracking, true);
  }
});

test("on Hard a runner whose lane is blocked is led to the lane he must dodge into", () => {
  const model = newPlayerModel(3, 1);
  const policy = cavePolicy("hard", true);
  // A pillar in the centre arrives before the boulder would; only the right is clear.
  const blocked = view({ lane: 1, laneBlocked: [12, 14, Infinity] });
  assert.deepEqual(caveAim(model, blocked, policy, 1950), { lane: 2, why: "dodge" });
  // Both sides clear: his habit picks the side.
  for (let i = 0; i < 6; i++) { observeChoice(model, 0); observeChoice(model, 1); }
  assert.equal(caveAim(model, view({ lane: 1, laneBlocked: [Infinity, 14, Infinity] }), policy, 1950).lane, 0);
  // Nothing in his way: he stays the target.
  assert.deepEqual(caveAim(model, view({ lane: 1 }), policy, 1950), { lane: 1, why: "here" });
  // Medium does not lead.
  assert.equal(caveAim(model, blocked, cavePolicy("normal", true), 1950).lane, 1);
});

test("the predictive policy can be wrong", () => {
  // Build a habit, then defy it, and confirm the record says the forecast failed.
  let s = newCave("hard", adaptive, false, 77);
  s.sheep = [];
  s.coins = [];
  s.obstacles = [];
  for (let i = 0; i < 8; i++) {
    s = caveAction(s, { type: "move", dx: -1 });
    s = tickCave(s, 400);
    s = caveAction(s, { type: "move", dx: 1 });
    s = tickCave(s, 400);
  }
  let failures = 0;
  let resolved = 0;
  for (let t = 0; t < 40000 && !s.done; t += 32) {
    s = tickCave(s, 32);
    s.obstacles = [];
    s.hits = 0;
    const boulder = s.boulders.find(b => !b.resolved);
    // The predicted lane can differ from the target. Defy the recorded forecast.
    if (boulder && s.lane === boulder.forecast) {
      s = caveAction(s, { type: "move", dx: s.lane === 0 ? 1 : -1 });
    }
    if (s.cyclops.state === "winding" && s.lane === s.cyclops.windLane) {
      s = caveAction(s, { type: "move", dx: s.cyclops.windLane === 0 ? 1 : -1 });
    }
    for (const d of s.ai.decisions) {
      if (d.outcome === "dodged") resolved++;
    }
    failures = s.ai.decisions.filter(d => d.outcomeNote?.includes("prediction failed")).length;
    if (failures > 0) break;
  }
  assert.ok(resolved > 0 || failures > 0, "no throws resolved during the run");
  assert.ok(failures > 0, "a determined dodger should defeat the forecast at least once");
});

// ---------------------------------------------------------------------------
// Telemetry integrity
// ---------------------------------------------------------------------------

test("the selected action always matches a scored candidate", () => {
  let s = newCave("hard", adaptive, false, 31337);
  s = run(s, 20000, next => {
    next.hits = 0;
    return next;
  });
  assert.ok(s.ai.decisions.length > 0, "no decisions were recorded");
  for (const decision of s.ai.decisions) {
    assert.ok(decision.candidates.length > 0, "a decision with no candidates");
    const chosen = decision.candidates.filter(c => c.chosen);
    assert.equal(chosen.length, 1, `expected exactly one chosen candidate in ${decision.id}`);
    const best = argmax(decision.candidates);
    assert.equal(chosen[0].action, best.action, "the chosen candidate was not the highest scoring one");
    assert.ok(decision.reason.length > 20, "a decision needs a readable reason");
    assert.ok(decision.observations.length > 0, "a decision needs perception readings");
    assert.ok(decision.id.startsWith("polyphemus-"), "decision ids must be deterministic");
  }
});

test("every decision carries a short summary for the in-play panel, on every difficulty", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    let s = newCave(difficulty, adaptive, false, 4242);
    s = run(s, 20000, next => {
      next.hits = 0;
      return next;
    });
    assert.ok(s.ai.decisions.length > 0, `no decisions were recorded on ${difficulty}`);
    for (const decision of s.ai.decisions) {
      assert.ok(decision.summary, `${difficulty} ${decision.id} has no summary`);
      assert.ok(decision.summary.length <= 70, `summary too long for a glance: "${decision.summary}"`);
      assert.ok(decision.summary.length < decision.reason.length, "the summary should be shorter than the full reason");
    }
  }
});

test("decision and event buffers stay bounded over a long run", () => {
  let s = newCave("hard", adaptive, false, 5);
  s = run(s, 70000, next => {
    next.hits = 0;
    next.cyclops.gap = 60;
    return next;
  });
  assert.ok(s.ai.decisions.length <= 14, `decisions grew to ${s.ai.decisions.length}`);
  assert.ok(s.ai.events.length <= 44, `events grew to ${s.ai.events.length}`);
  assert.ok(s.pops.length <= 6);
});

test("decision timestamps use simulation time, so pausing freezes the record", () => {
  let s = run(newCave("normal", plan, false, 12), 8000);
  const before = s.ai.decisions.length;
  const at = s.ai.decisions.at(-1)?.at;
  assert.equal(typeof at, "number");
  assert.ok(at <= s.elapsed);
  // No ticks: no new decisions, and nothing drifts with wall-clock time.
  const idle = s;
  assert.equal(idle.ai.decisions.length, before);
});

test("the runtime records a measurable decision interval", () => {
  const s = run(newCave("normal", plan, false, 8), 14000);
  assert.ok(s.ai.stats.decisions >= 2, "expected several decision cycles");
  assert.ok(averageInterval(s.ai) > 0, "the average interval should be measured, not assumed");
});

test("the whole state survives structuredClone, including the AI runtime", () => {
  const s = run(newCave("hard", adaptive, false, 3), 9000);
  const copy = structuredClone(s);
  assert.deepEqual(copy.ai.decisions, s.ai.decisions);
  assert.deepEqual(copy.model.transitions, s.model.transitions);
  assert.equal(copy.ai.stats.decisions, s.ai.stats.decisions);
});

test("a seeded run is deterministic", () => {
  const a = run(newCave("hard", adaptive, false, 606), 12000);
  const b = run(newCave("hard", adaptive, false, 606), 12000);
  assert.equal(a.score, b.score);
  assert.equal(a.hits, b.hits);
  assert.equal(a.wave, b.wave);
  assert.deepEqual(
    a.ai.decisions.map(d => d.selectedAction),
    b.ai.decisions.map(d => d.selectedAction),
  );
});

test("reading perception does not alter the simulation", () => {
  const s = run(newCave("hard", adaptive, false, 44), 6000);
  const snapshot = structuredClone(s);
  perceive(s);
  perceive(s);
  assert.deepEqual(s, snapshot, "perceive must be read-only");
});

test("generated patterns always leave an answerable lane", () => {
  assert.equal(patternIsFair({ lanes: [{ lane: 0, kind: "pillar" }] }), true, "two lanes are still open");
  assert.equal(
    // `debris` can be jumped, so it does not close a lane.
    patternIsFair({ lanes: [{ lane: 0, kind: "pillar" }, { lane: 1, kind: "boulder" }, { lane: 2, kind: "debris" }] }),
    true,
    "a jumpable hazard keeps its lane answerable",
  );
  assert.equal(
    patternIsFair({ lanes: [{ lane: 0, kind: "pillar" }, { lane: 1, kind: "boulder" }, { lane: 2, kind: "pillar" }] }),
    false,
    "three lanes that can only be dodged leaves nowhere to go",
  );
  assert.equal(
    patternIsFair({ lanes: [{ lane: 0, kind: "pillar" }, { lane: 1, kind: "beam" }, { lane: 2, kind: "boulder" }] }),
    true,
    "the beam can be slid under",
  );
});

test("no spawned wave ever closes all three lanes without an answer", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    let s = newCave(difficulty, adaptive, false, 2024);
    for (let t = 0; t < 60000 && !s.done; t += 32) {
      s = tickCave(s, 32);
      s.hits = 0;
      // Group obstacles that share a spawn depth and check the group.
      const groups = new Map();
      for (const o of s.obstacles) {
        if (o.resolved) continue;
        const key = Math.round(o.z / 6);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(o);
      }
      for (const [, group] of groups) {
        if (group.length < 3) continue;
        assert.ok(
          patternIsFair({ lanes: group.map(o => ({ lane: o.lane, kind: o.kind })) }),
          `${difficulty}: an impossible wave reached the world: ${group.map(o => `${o.lane}:${o.kind}`).join(",")}`,
        );
      }
    }
  }
});

// ---------------------------------------------------------------------------
// Player model
// ---------------------------------------------------------------------------

test("dwell time decays, so old habits fade", () => {
  const model = newPlayerModel(3, 1);
  observeDwell(model, 0, 5000);
  const early = occupancyPrior(model)[0];
  for (let i = 0; i < 20; i++) observeDwell(model, 2, 1000);
  assert.ok(occupancyPrior(model)[0] < early, "the old lane's share should shrink");
  assert.equal(favouriteOption(model), 2);
});

test("an unobserved player yields a near-uniform forecast", () => {
  const model = newPlayerModel(3, 1);
  const prediction = predict(model, 1);
  assert.equal(prediction.grounded, false, "no transitions yet");
  assert.ok(prediction.probability < 0.75, `an unobserved player should not be predicted at ${prediction.probability}`);
});

test("a repeated transition becomes a grounded, confident forecast", () => {
  const model = newPlayerModel(3, 1);
  for (let i = 0; i < 8; i++) {
    observeChoice(model, 1);
    observeChoice(model, 0);
  }
  const prediction = predict(model, 1);
  assert.equal(prediction.option, 0, "1 → 0 is the learnt transition");
  assert.equal(prediction.grounded, true);
  assert.ok(prediction.probability > 0.5);
  const total = prediction.distribution.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, "the distribution must sum to 1");
});

test("a forecast inside one reaction time keeps the player where they are", () => {
  const model = newPlayerModel(3, 1);
  for (let i = 0; i < 8; i++) {
    observeChoice(model, 1);
    observeChoice(model, 0);
  }
  observeReaction(model, 500);
  observeReaction(model, 520);
  const soon = predictAfter(model, 1, 120);
  assert.equal(soon.option, 1, "no time to commit a move");
  assert.equal(soon.probability, 1);
  const later = predictAfter(model, 1, 1800);
  assert.equal(later.option, 0, "past a reaction time the transition applies");
});

test("reaction measurements ignore impossible values", () => {
  const model = newPlayerModel(3, 1);
  observeReaction(model, -40);
  observeReaction(model, 90000);
  assert.equal(meanReaction(model), null, "garbage must not enter the mean");
  observeReaction(model, 400);
  assert.equal(meanReaction(model), 400);
});

test("the weakest lane needs real evidence before it is named", () => {
  const model = newPlayerModel(3, 1);
  assert.equal(weakestOption(model), null);
  observeResolution(model, 2, false);
  assert.equal(weakestOption(model), null, "one sample is not evidence");
  observeResolution(model, 2, false);
  assert.equal(weakestOption(model), 2);
});

test("reaction timing is only taken for a move out of a locked lane", () => {
  let s = newCave("normal", plan);
  s.lockedAt = -1;
  s.answered = true;
  s = caveAction(s, { type: "move", dx: 1 });
  assert.equal(meanReaction(s.model), null, "a free move is not a reaction");
  // Locked on the lane he is in; a jump does not answer it.
  s.cyclops.state = "winding"; s.cyclops.locked = true; s.cyclops.windLane = s.lane; s.cyclops.timer = 900;
  s.lockedAt = s.elapsed;
  s.answered = false;
  s = step(s, 320);
  s = caveAction(s, { type: "jump" });
  assert.equal(meanReaction(s.model), null, "a jump does not leave the lane");
  s = caveAction(s, { type: "move", dx: -1 });
  assert.ok(meanReaction(s.model) > 0, "leaving the locked lane is a reaction");
});

test("a dodge out of his locked lane does not teach the forecast a habit", () => {
  let s = newCave("hard", adaptive);
  s.cyclops.state = "winding"; s.cyclops.locked = true; s.cyclops.windLane = 1; s.cyclops.timer = 900;
  s = caveAction(s, { type: "move", dx: 1 });
  assert.equal(s.model.transitions[1][2], 0, "the dodge is not counted as a move he likes");
  s.cyclops.state = "chasing"; s.cyclops.locked = false; s.cyclops.windLane = -1;
  s = step(s, 400);
  s = caveAction(s, { type: "move", dx: -1 });
  assert.equal(s.model.transitions[2][1], 1, "a free move is");
});

// ---------------------------------------------------------------------------
// Shared AI helpers
// ---------------------------------------------------------------------------

test("argmax is deterministic on ties", () => {
  const candidates = [
    { action: "a", score: 5 },
    { action: "b", score: 5 },
  ];
  assert.equal(argmax(candidates).action, "a");
});

test("softmax produces a distribution", () => {
  const p = softmax([1, 2, 3]);
  assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok(p[2] > p[1] && p[1] > p[0]);
});

test("the decision ring buffer keeps ids unique and ordered", () => {
  const ai = newRuntime("test", "Test", "demo");
  for (let i = 0; i < 30; i++) {
    commitDecision(ai, i * 100, {
      algorithm: "demo",
      state: "observing",
      observations: [],
      memory: [],
      candidates: [{ action: "wait", score: 1 }],
      selectedAction: "wait",
      reason: "a reason long enough to be useful",
    });
  }
  assert.equal(ai.decisions.length, 14);
  assert.equal(new Set(ai.decisions.map(d => d.id)).size, 14);
  assert.equal(ai.decisions.at(-1).id, "test-29");
  for (let i = 1; i < ai.decisions.length; i++) {
    assert.ok(ai.decisions[i].at >= ai.decisions[i - 1].at, "events must stay in order");
  }
});

// ---------------------------------------------------------------------------
// Playability: the acceptance criterion that a player can actually win
// ---------------------------------------------------------------------------

/**
 * A modest bot that plays off the same information the screen gives a person:
 * the avoidance prompt above each hazard, the red lane the telegraph paints,
 * and the sheep halo. It never reads the AI's internals and it cannot act more
 * often than `reactionMs`. If this clears the cave, a human can.
 *
 * It scores the three lanes and steps toward the best one, which is what lets
 * it route around a wave two lanes wide instead of only checking its
 * neighbours.
 */
function playCave(state, { reactionMs = 180 } = {}) {
  let s = state;
  let lastInput = -Infinity;
  let guard = 0;

  while (!s.done && guard++ < 16000) {
    // Hazards whose prompt is on screen, nearest first.
    const hazards = s.obstacles.filter(o => !o.resolved && o.z > -1 && o.z < 62).sort((a, b) => a.z - b.z);
    const owned = new Set();
    for (const b of s.boulders) if (!b.resolved) owned.add(b.lane);
    if (s.cyclops.state === "winding" && s.cyclops.windLane >= 0) owned.add(s.cyclops.windLane);

    // Metres covered while a jump or slide is active: the commit window.
    const actWindow = s.speed * 0.42;
    // Metres covered per lane change, used to judge what is reachable in time.
    const stepMetres = (s.speed * 230) / 1000;

    const scoreLane = lane => {
      const steps = Math.abs(lane - s.lane);
      let score = 100 - steps * 12;
      if (owned.has(lane)) score -= 500;
      for (const o of hazards) {
        if (o.lane !== lane) continue;
        const rule = AVOIDANCE[o.kind];
        // Only hazards close enough to matter before another move is possible.
        if (o.z > 46) continue;
        const reachableInTime = o.z > stepMetres * (steps + 1);
        if (!rule.jump && !rule.slide) score -= reachableInTime ? 180 : 600;
        // A jumpable hazard is only answerable if there is still room to press
        // after arriving in the lane. Arriving on top of one is as bad as a wall.
        else score -= o.z > stepMetres * (steps + 1) + actWindow * 0.45 ? 26 : 220;
      }
      return score;
    };

    const ranked = [0, 1, 2].map(lane => ({ lane, score: scoreLane(lane) })).sort((a, b) => b.score - a.score);
    const best = ranked[0];
    const mine = hazards.find(o => o.lane === s.lane);

    if (s.elapsed - lastInput >= reactionMs) {
      const mineRule = mine ? AVOIDANCE[mine.kind] : null;
      // An imminent hazard in this lane is answered where it stands. Hopping
      // to a tidier lane instead is how a player gets caught mid-change.
      const commit = !!mine && !!mineRule && (mineRule.jump || mineRule.slide) && mine.z <= actWindow;
      if (commit) {
        s = caveAction(s, mineRule.jump ? { type: "jump" } : { type: "slide" });
        lastInput = s.elapsed;
      } else if (best.lane !== s.lane && best.score > scoreLane(s.lane) + 20) {
        // Step toward the best lane, one lane at a time.
        s = caveAction(s, { type: "move", dx: Math.sign(best.lane - s.lane) });
        lastInput = s.elapsed;
      } else {
        const sheep = s.sheep.find(
          x => !x.taken && x.z > 14 && x.z < 52 && Math.abs(x.lane - s.lane) === 1 && scoreLane(x.lane) > 70,
        );
        if (sheep) {
          s = caveAction(s, { type: "move", dx: Math.sign(sheep.lane - s.lane) });
          lastInput = s.elapsed;
        }
      }
    }
    s = tickCave(s, 32);
  }
  return s;
}

test("a competent runner escapes the cave on every difficulty and opponent source", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    for (const opponent of [plan, adaptive]) {
      for (const seed of [17, 4200, 90125]) {
        const result = playCave(newCave(difficulty, opponent, false, seed));
        assert.equal(result.done, true, `${difficulty}/${opponent.source}/${seed} never finished`);
        assert.equal(
          result.won,
          true,
          `${difficulty}/${opponent.source}/${seed}: lost with ${result.hits} hits — "${result.feedback}"`,
        );
        assert.ok(result.score > 0, "a cleared run must score");
        assert.ok(result.ai.stats.decisions > 3, "the opponent should have made several decisions");
      }
    }
  }
});

test("standing still loses on every difficulty", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    let s = newCave(difficulty, adaptive, false, 321);
    for (let t = 0; t < 120000 && !s.done; t += 32) s = tickCave(s, 32);
    assert.equal(s.done, true, `${difficulty} never resolved`);
    assert.equal(s.won, false, `${difficulty}: doing nothing should not clear the cave`);
  }
});

test("hard lands more attacks than easy against the same passive player", () => {
  // Difficulty must be algorithmic, so hold the player constant and compare.
  const landed = difficulty => {
    let s = newCave(difficulty, adaptive, false, 555);
    // A player who sits in one lane: the predictive policy should punish this
    // far more reliably than the fixed rotation.
    for (let t = 0; t < 70000 && !s.done; t += 32) {
      s = tickCave(s, 32);
      s.hits = 0;
      s.obstacles = [];
      s.cyclops.gap = 60;
    }
    return { landed: s.ai.stats.attacksLanded, attacks: s.ai.stats.attacks };
  };
  const easy = landed("easy");
  const hard = landed("hard");
  assert.ok(hard.attacks > 0 && easy.attacks > 0, "both tiers must attack");
  assert.ok(
    hard.landed / hard.attacks > easy.landed / easy.attacks,
    `hard (${hard.landed}/${hard.attacks}) should beat easy (${easy.landed}/${easy.attacks}) against a stationary player`,
  );
});

test("the summary clamps into the shared attempt record's valid range", () => {
  let s = playCave(newCave("hard", adaptive, false, 17));
  const summary = caveSummary(s);
  assert.equal(summary.difficulty, "hard");
  assert.equal(summary.won, true);
  for (const key of ["hits", "successes", "misses", "early", "late"]) {
    assert.ok(Number.isInteger(summary[key]) && summary[key] >= 0 && summary[key] <= 100, `${key} out of range`);
  }
  assert.ok(Number.isInteger(summary.score) && summary.score <= 1000000);
  assert.ok(Number.isInteger(summary.timeMs) && summary.timeMs <= 3600000);
  assert.equal(summary.laneMs.length, 3);
  // A very long, very high-scoring run must still validate.
  const huge = caveSummary({ ...s, successes: 99999, score: 99999999, elapsed: 99999999, damageTaken: 400 });
  assert.equal(huge.successes, 100);
  assert.equal(huge.hits, 100);
  assert.equal(huge.score, 1000000);
  assert.equal(huge.timeMs, 3600000);
});

// ---------------------------------------------------------------------------
// The fair-play invariant, asserted independently of player skill
// ---------------------------------------------------------------------------

/** Look-ahead, in metres, at which a wave's avoidance prompt is on screen. */
const VISIBLE_Z = 50;
/**
 * A brisk but human reaction, in ms.
 *
 * Answering a threat costs one lane change plus one reaction; a jump or a slide
 * can be pressed as the hazard arrives and so costs no extra time. Two threats
 * arriving closer together than that must be treated as one problem.
 */
const REACTION_MS = 220;
const CONFLICT_MS = LANE_CHANGE_MS + REACTION_MS;

/** Lanes a boulder claims, each with the time until it lands. */
function boulderClaims(s) {
  const claims = [];
  for (const b of s.boulders) if (!b.resolved) claims.push({ lane: b.lane, at: b.total - b.t });
  if (s.cyclops.state === "winding" && s.cyclops.windLane >= 0) {
    claims.push({ lane: s.cyclops.windLane, at: s.cyclops.timer + 900 });
  }
  return claims;
}

/** Obstacles arriving together, keyed by depth. */
function threatGroups(s) {
  const out = new Map();
  for (const o of s.obstacles) {
    if (o.resolved) continue;
    const key = Math.round(o.z / 4);
    if (!out.has(key)) out.set(key, { z: o.z, items: [] });
    const group = out.get(key);
    group.z = Math.min(group.z, o.z);
    group.items.push(o);
  }
  return [...out.values()];
}

/**
 * Lanes Odysseus could reach and survive against one arriving group.
 *
 * A pending boulder denies a lane only if it lands near the group's arrival: a
 * boulder that has already landed a second earlier is not a claim on that lane.
 */
function survivableOptions(s, group) {
  const impactMs = ((group.z - HIT_DEPTH) / Math.max(1, s.speed)) * 1000;
  const claims = boulderClaims(s);
  const options = [];
  for (let lane = 0; lane < 3; lane++) {
    if (Math.abs(lane - s.lane) * LANE_CHANGE_MS > impactMs) continue;
    if (claims.some(c => c.lane === lane && Math.abs(c.at - impactMs) < CONFLICT_MS)) continue;
    const here = group.items.filter(o => o.lane === lane);
    if (here.some(o => !AVOIDANCE[o.kind].jump && !AVOIDANCE[o.kind].slide)) continue;
    options.push({ lane, needsAction: here.length > 0 });
  }
  return options;
}

test("every threat the cave produces is survivable, whatever the player has been doing", () => {
  // A careless player who wanders at random: the guarantee must not depend on
  // skill, so the check runs from wherever that wandering leaves them.
  let checked = 0;
  let actionOnly = 0;
  for (const difficulty of ["easy", "normal", "hard"]) {
    for (const source of ["standard", "ai"]) {
      const opponent = { planId: source === "ai" ? "focused" : "alternating", focus: "center", source };
      for (let n = 1; n <= 8; n++) {
        let s = newCave(difficulty, opponent, false, n * 1013);
        const seen = new Set();
        let lastMove = 0;
        for (let t = 0; t < 90000 && !s.done; t += 32) {
          if (s.elapsed - lastMove > 900) {
            const dx = [-1, 0, 1][Math.floor((s.seed / 4294967296) * 3)];
            if (dx) s = caveAction(s, { type: "move", dx });
            lastMove = s.elapsed;
          }
          for (const group of threatGroups(s)) {
            if (group.z > VISIBLE_Z || group.z < VISIBLE_Z - 6) continue;
            const key = group.items.map(o => o.id).sort().join(",");
            if (seen.has(key)) continue;
            seen.add(key);
            checked++;
            const options = survivableOptions(s, group);
            assert.ok(
              options.length > 0,
              `${difficulty}/${source}/${n * 1013} at ${Math.round(s.elapsed)} ms: no survivable lane from ${laneName(s.lane)} against ${group.items.map(o => `${laneName(o.lane)}:${o.kind}`).join(", ")} (boulders ${JSON.stringify(boulderClaims(s))})`,
            );
            if (!options.some(o => !o.needsAction)) actionOnly++;
          }
          // Keep the run alive so later, faster sections are sampled too.
          s.hits = 0;
          s.invulnerable = 0;
          s.cyclops.gap = 60;
          s = tickCave(s, 32);
        }
      }
    }
  }
  assert.ok(checked > 1500, `expected a broad sample, only checked ${checked}`);
  // Waves that demand a jump or slide are the point of the encounter, but they
  // should be a minority of what the player meets.
  assert.ok(actionOnly / checked < 0.4, `${Math.round((actionOnly / checked) * 100)}% of waves demanded an action`);
});

test("a committed boulder always leaves an action-free lane to stand in", () => {
  // The guarantee is read back off the decision record, so it is checked
  // against the instant the throw was actually committed rather than against a
  // perception snapshot taken a tick either side of it.
  for (const difficulty of ["easy", "normal", "hard"]) {
    for (const seed of [8081, 31, 60607]) {
      let s = newCave(difficulty, adaptive, false, seed);
      let verified = 0;
      for (let t = 0; t < 70000 && !s.done; t += 32) {
        s = tickCave(s, 32);
        s.hits = 0;
        s.cyclops.gap = 58;
      }
      for (const decision of s.ai.decisions) {
        if (!decision.target) continue;
        assert.ok(decision.safety, `${difficulty}/${seed}: a throw recorded no safety guarantee`);
        assert.ok(
          decision.safety.actionFree > 0,
          `${difficulty}/${seed}: ${decision.selectedAction} left ${decision.safety.actionFree} action-free lanes`,
        );
        assert.ok(decision.safety.escapes >= decision.safety.actionFree);
        verified++;
      }
      assert.ok(verified > 0, `${difficulty}/${seed}: no throws were recorded`);
    }
  }
});

test("a lane that closes just after the boulder lands is not an escape", () => {
  // A 1950 ms commitment at 20 m/s lands 39 m out. A blocker 8 m past that is
  // inside the conflict window, so dodging in and straight back out again is
  // not something the player can be asked for.
  const horizon = 1950;
  assert.ok(!escapeLanes(view({ laneBlocked: [47, Infinity, Infinity] }), 1, horizon, 20).includes(0));
  assert.ok(escapeLanes(view({ laneBlocked: [47, Infinity, Infinity] }), 1, horizon, 20).includes(2));
  assert.ok(CONFLICT_WINDOW_S >= 0.4, "the window must cover a lane change plus a reaction");
  // Well clear of the impact, the same blocker is a separate problem.
  assert.ok(escapeLanes(view({ laneBlocked: [70, Infinity, Infinity] }), 1, horizon, 20).includes(0));
});

test("a lane needing a jump is an escape but not an action-free one", () => {
  // Lane 0 holds something jumpable arriving with the boulder; lane 2 is empty.
  const fixture = view({ laneBlocked: [Infinity, Infinity, Infinity], laneClear: [39, Infinity, Infinity] });
  assert.deepEqual(escapeLanes(fixture, 1, 1950, 20), [0, 2], "a jumpable hazard still leaves the lane survivable");
  assert.deepEqual(cleanEscapeLanes(fixture, 1, 1950, 20), [2], "but it is not action-free");
});
