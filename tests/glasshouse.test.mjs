// The Glass Conservatory: creep in, steal wakeroot, free three crewmates, get out.
// Its rules are plain functions (src/lib/encounters/glasshouse.ts), so whole
// rounds are played here: by the film's steady player, and by careless ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createGame, gameAction, tickGame } from "../src/lib/arcade/arcade-runtime.ts";
import { adaptivePlan, trialFor } from "../src/lib/arcade/arcade.ts";
import { newSneakMemory, sneak } from "../src/lib/arcade/glasshouse-demo.ts";
import { GLASSHOUSE } from "../src/lib/encounters/progression.ts";
import { BEDS, COLS, CREW_SPOTS, DOOR, FERNS, LENGTH, PLAN, ROWS, RULES, START, WIDTH, cellX, cellZ, errandOf, livesFor, promptOf, route, sightline } from "../src/lib/encounters/glasshouse.ts";

const TIERS = ["easy", "normal", "hard"];
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const game = (difficulty = "normal", planId = "rounds", seed = 7, practice = false) => createGame("circe", difficulty, { ...adaptivePlan("circe"), planId }, practice, seed);
const walk = (x, z, run = false) => ({ type: "walk", x, z, run });
const still = walk(0, 0), use = { type: "use" };
const run = (s, ms, each) => { for (let t = 0; t < ms && !s.done; t += 33) { if (each) s = each(s); s = tickGame(s, 33); } return s; };
/** The round with her out of the way (or wherever `her` puts her) and the storm far off. */
const quiet = (s, over = {}, her = {}) => ({ ...s, dread: 1e9, storm: { ...s.storm, next: 1e9 }, ...over, her: { ...s.her, x: 0, z: -LENGTH / 2 + 2, calm: 1e9, wait: 1e9, path: [], goal: null, ...her } });
const OPEN = PLAN.flatMap((line, r) => [...line].flatMap((c, col) => (c === "." ? [{ x: cellX(col), z: cellZ(r) }] : [])));
const beside = p => OPEN.filter(o => dist(o, p) < RULES.reach).sort((a, b) => dist(a, p) - dist(b, p))[0];

function steady(s, limit = 600000) {
  const mem = newSneakMemory();
  return run(s, limit, s => sneak(s, mem, 33).reduce(gameAction, s));
}
/** Knows the way, and takes no care at all. */
function careless(s, running) {
  let path = [], again = 0, press = 0;
  return run(s, 400000, s => {
    again -= 33; press -= 33;
    const to = errandOf(s), p = promptOf(s);
    if (again <= 0) { again = 260; path = route(s.hero, to); }
    while (path.length > 1 && dist(s.hero, path[0]) < 0.45) path.shift();
    const q = path[0] ?? to, l = dist(s.hero, q) || 1;
    s = gameAction(s, s.work ? still : walk((q.x - s.hero.x) / l, (q.z - s.hero.z) / l, running));
    if (p && (p.kind === "take" || p.kind === "free") && press <= 0) { press = 500; s = gameAction(s, use); }
    return s;
  });
}

test("the glasshouse is a real place: closed walls' worth of squares, and everything in it can be walked to", () => {
  assert.ok(PLAN.every(row => row.length === COLS) && PLAN.length === ROWS);
  assert.ok(FERNS.length >= 6 && BEDS.length >= 4 && CREW_SPOTS.length >= 3);
  for (const goal of [...BEDS, ...CREW_SPOTS, ...FERNS]) {
    const near = beside(goal);
    assert.ok(near, `somewhere to stand by ${goal.x.toFixed(1)}, ${goal.z.toFixed(1)}`);
    const way = route(START, near);
    assert.ok(way.length && dist(way.at(-1), near) < 0.8, `a way to ${near.x.toFixed(1)}, ${near.z.toFixed(1)}`);
  }
  assert.ok(dist(START, DOOR) < 6, "he starts by the door he must leave by");
});

test("a steady player gets everyone out, on every difficulty, however she walks", () => {
  for (const difficulty of TIERS) for (const planId of trialFor("circe").plans) for (const seed of [3, 4200, 991]) {
    const s = steady(game(difficulty, planId, seed));
    assert.equal(s.done, true, `${difficulty} ${planId} ${seed} ends`);
    assert.equal(s.won, true, `${difficulty} ${planId} ${seed} is won`);
    assert.equal(s.freed, 3);
    assert.ok(s.score > 0 && s.elapsed > 30000, `${difficulty} ${planId} ${seed} is no sprint: ${(s.elapsed / 1000).toFixed(0)} s`);
  }
});

test("care is what wins: a careless player often manages Easy, seldom Hard, and sprinting is no answer on Medium", () => {
  const share = (difficulty, running) => { let won = 0; for (let k = 0; k < 24; k++) won += careless(game(difficulty, ["rounds", "guard", "stalk"][k % 3], 50 + k * 7919), running).won; return won / 24; };
  const easy = share("easy", true), normal = share("normal", true), hard = share("hard", true);
  assert.ok(easy >= 0.4, `Easy forgives (${easy})`);
  assert.ok(easy > normal && normal >= hard, `it climbs: ${easy}, ${normal}, ${hard}`);
  assert.ok(hard <= 0.3, `Hard does not (${hard})`);
  assert.ok(normal <= 0.5, `sprinting through Medium mostly fails (${normal})`);
});

test("creeping is silent; one running step brings her to look, and running on while she listens starts the hunt", () => {
  for (const difficulty of TIERS) {
    const at = OPEN.find(o => Math.abs(o.x) < 1.3 && o.z > 0 && o.z < 12), away = OPEN.filter(o => dist(o, at) > 3 && dist(o, at) < 6 && !sightline(o, at, false))[0] ?? OPEN.find(o => dist(o, at) > 4 && dist(o, at) < 6);
    const near = { x: away.x, z: away.z, calm: 0, face: Math.atan2(away.x - at.x, away.z - at.z) };
    const start = quiet(game(difficulty), { hero: { ...START, x: at.x, z: at.z, face: 0, speed: 0, running: false } }, near);
    start.storm = { ...start.storm, rain: 0.35, rainFor: 0, dryFor: 1e9 };
    const crept = run(gameAction(start, walk(0, 1)), 400);
    assert.equal(crept.noise.n, start.noise.n, "no sound from creeping");
    assert.equal(crept.her.mode, "rounds");
    let s = gameAction(start, walk(0, 1, true)), modes = new Set();
    s = run(s, 6000, s => { modes.add(s.her.mode); return gameAction(s, walk(0, Math.floor(s.elapsed / 700) % 2 ? 1 : -1, true)); });
    modes.add(s.her.mode);
    assert.ok(modes.has("listen"), `${difficulty}: she comes to look first`);
    assert.ok(modes.has("hunt") || s.hits > 0, `${difficulty}: then she hunts`);
  }
});

test("Kael always outruns her, on every difficulty and stage", () => {
  for (const row of GLASSHOUSE.hunt) for (const v of row) assert.ok(v < RULES.run, `${v} m/s against ${RULES.run}`);
  for (const [i, row] of GLASSHOUSE.walk.entries()) for (const [k, v] of row.entries()) assert.ok(v < GLASSHOUSE.hunt[i][k]);
});

test("the button works on the move: the key he came with does not spoil the work, a fresh push does", () => {
  const base = game(), bed = BEDS[base.sprigs[0].bed], p = beside(bed), hero = { x: p.x, z: p.z, face: 0, speed: 0, running: false };
  const l = dist(p, bed), into = walk((bed.x - p.x) / l, (bed.z - p.z) / l);
  let s = gameAction(gameAction(quiet(base, { hero }), into), use);
  assert.equal(s.work?.kind, "take");
  assert.equal(run(s, RULES.takeMs + 100).carrying, true, "still holding the key he walked up with");
  s = run(s, 200);
  s = tickGame(gameAction(s, walk(-into.x, -into.z)), 33);
  assert.equal(s.work, null, "turning away gives it up");
  assert.equal(s.carrying, false);
});

test("wakeroot, a crewmate, the door: in that order, and the door stays shut to him until all three are free", () => {
  let s = quiet(game());
  assert.equal(errandOf(s).kind, "sprig");
  const bed = BEDS[s.sprigs[0].bed], spot = CREW_SPOTS[s.crew[0].spot];
  s = { ...s, hero: { ...s.hero, ...beside(spot) } };
  assert.notEqual(promptOf(s)?.kind, "free", "nothing to free him with yet");
  s = { ...s, hero: { ...s.hero, ...beside(bed) } };
  s = run(gameAction(s, use), RULES.takeMs + 100);
  assert.equal(s.carrying, true);
  assert.equal(errandOf(s).kind, "crew");
  s = { ...s, hero: { ...s.hero, ...beside(spot) } };
  s = run(gameAction(s, use), GLASSHOUSE.freeMs[1][2] + 200);
  assert.equal(s.freed, 1);
  assert.equal(s.carrying, false, "one sprig, one crewmate");
  const early = tickGame({ ...s, hero: { ...s.hero, x: DOOR.x, z: DOOR.z } }, 33);
  assert.equal(early.done, false);
  const out = tickGame({ ...s, freed: 3, crew: s.crew.map(c => ({ ...c, free: true, freedAt: 1 })), hero: { ...s.hero, x: DOOR.x, z: DOOR.z } }, 33);
  assert.equal(out.done && out.won, true);
});

test("a fern hides him completely, even with her face in the leaves; one she saw him climb into does not", () => {
  const f = FERNS[2], base = game("hard"), hero = { x: f.x, z: f.z, face: 0, speed: 0, running: false }, by = beside(f);
  const searching = { x: by.x, z: by.z, calm: 0, wait: 0, mode: "search", patience: 9000, fern: -1, tried: [], last: { x: f.x, z: f.z } };
  let s = quiet(base, { hero, hidden: 2, hiddenFor: 3000, rested: true, exposed: false, dread: 0 }, searching), leaned = false;
  s = run(s, 12000, s => { leaned ||= s.scare?.kind === "lean"; return s; });
  assert.equal(leaned, true, "she looks in");
  assert.equal(s.hits, 0, "and sees leaves");
  s = quiet(base, { hero, hidden: 2, hiddenFor: 300, rested: true, exposed: true }, { ...searching, mode: "hunt", lost: 0, last: { x: f.x, z: f.z } });
  assert.ok(run(s, 4000).hits > 0, "she watched him climb in");
});

test("a catch costs a life and the sprig, and puts him back by the door; the last one ends the round; practice never ends", () => {
  for (const difficulty of TIERS) {
    const base = game(difficulty), p = OPEN[20];
    assert.equal(base.lives, livesFor(difficulty));
    const grabbed = lives => quiet(base, { lives, carrying: true, carriedFrom: 0, sprigs: base.sprigs.map((g, i) => ({ ...g, taken: i === 0 })), hero: { x: p.x, z: p.z, face: 0, speed: 0, running: false } }, { x: p.x + 0.6, z: p.z, face: -Math.PI / 2, calm: 0, wait: 0, mode: "hunt", lost: 0, last: { ...p } });
    let s = run(grabbed(2), RULES.caughtMs + 300);
    assert.equal(s.lives, 1);
    assert.equal(s.done, false);
    assert.ok(dist(s.hero, START) < 0.5, "back by the door");
    assert.equal(s.carrying, false);
    assert.equal(s.sprigs[0].taken, false, "the wakeroot is back in its bed");
    assert.ok(s.her.calm > 2000 && dist(s.her, s.hero) > 10, "with a moment to breathe");
    s = run(grabbed(1), RULES.caughtMs + 300);
    assert.equal(s.done && !s.won, true);
  }
  const practice = game("hard", "rounds", 7, true), p = OPEN[20];
  const s = run(quiet(practice, { hero: { x: p.x, z: p.z, face: 0, speed: 0, running: false } }, { x: p.x + 0.6, z: p.z, face: -Math.PI / 2, calm: 0, wait: 0, mode: "hunt", lost: 0, last: { ...p } }), RULES.caughtMs + 300);
  assert.equal(s.lives, practice.lives);
  assert.equal(s.done, false);
});

test("lightning is always announced, and the scares keep their distance from one another", () => {
  for (const difficulty of TIERS) for (const seed of [11, 77]) {
    let s = game(difficulty, "stalk", seed), warned = 0, flashes = 0, last = null;
    const mem = newSneakMemory();
    while (!s.done && s.elapsed < 240000) {
      const before = s;
      s = tickGame(sneak(s, mem, 33).reduce(gameAction, s), 33);
      if (s.storm.phase === "warning" && before.storm.phase === "calm") warned = s.elapsed;
      if (s.storm.phase === "flash" && before.storm.phase !== "flash") { flashes++; assert.equal(before.storm.phase, "warning"); assert.ok(s.elapsed - warned >= RULES.warnMs - 40, "time to get behind something"); }
      if (s.scare && s.scare.n !== before.scare?.n) {
        // Her face in the fern and her hands on him come when they come; what is only there to startle waits its turn.
        if (last && s.scare.kind !== "lean" && s.scare.kind !== "caught") assert.ok(s.elapsed - last.at >= RULES.dreadMs - 100, `${s.scare.kind} ${((s.elapsed - last.at) / 1000).toFixed(1)} s after ${last.kind}`);
        last = s.scare;
        if (s.scare.kind === "window") {
          const d = dist(s.scare, s.hero);
          assert.ok(d > 2 && d < 7.5 && sightline(s.hero, s.scare, false), "at the glass near him, with nothing in the way");
          assert.ok(Math.abs(s.scare.x) > WIDTH / 2 - 0.6 || Math.abs(s.scare.z) > LENGTH / 2 - 0.6, "against a wall");
        }
      }
    }
    assert.ok(flashes > 0);
  }
});

test("rounds repeat exactly from their seed, and no action or tick changes the state it was given", () => {
  const play = () => steady(game("hard", "stalk", 4242), 60000);
  assert.deepEqual(play(), play());
  const s = run(game("normal"), 3000, s => gameAction(s, walk(0, -1))), frozen = structuredClone(s);
  tickGame(s, 33); gameAction(s, walk(1, 0, true)); gameAction(s, use);
  assert.deepEqual(s, frozen);
  assert.equal(gameAction(s, walk(NaN, 0)), s);
});
