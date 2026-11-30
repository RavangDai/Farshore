import test from "node:test";
import assert from "node:assert/strict";
import { STRAIT, currentAt, escapeAt, inDrive, oarPush, stepHull } from "../src/lib/encounters/strait-physics.ts";
import { mythicAction, newMythic, tickMythic } from "../src/lib/encounters/mythic.ts";
import { straitTuning } from "../src/lib/encounters/scylla-boss.ts";
import { adaptivePlan } from "../src/lib/arcade/arcade.ts";

const hull = (pos = STRAIT.start, vel = 0) => ({ pos, vel, stroke: -1, strokes: 0, accel: 0, push: 0, flow: 0 });
/** Step a hull for `seconds` in 1/60 s frames, recording each frame. */
function run(h, seconds, rowing, strength = 1, power = 1) {
  const frames = [];
  for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
    stepHull(h, 1 / 60, typeof rowing === "function" ? rowing(t) : rowing, strength, power);
    frames.push({ t, pos: h.pos, vel: h.vel, accel: h.accel, push: h.push, stroke: h.stroke, strokes: h.strokes });
  }
  return frames;
}

test("Charybdis draws the water toward her eye, harder the nearer it is", () => {
  for (let pos = 0; pos < STRAIT.length; pos += 5) {
    assert.ok(currentAt(pos, 1) < 0, "the current always runs toward the eye");
    assert.ok(Math.abs(currentAt(pos, 1)) > Math.abs(currentAt(pos + 5, 1)), `stronger at ${pos} m than at ${pos + 5} m`);
  }
  assert.ok(Math.abs(currentAt(10, 1)) > 2 * Math.abs(currentAt(120, 1)), "near the eye it runs more than twice as fast as out in the strait");
});

test("with the oars at rest the ship drifts toward the eye, and drifts faster as it closes", () => {
  const h = hull(90, currentAt(90, 1));
  const frames = run(h, 30, false);
  assert.ok(frames.find(f => f.t >= 5).pos < 90 - 8, "carried in visibly within five seconds");
  for (let i = 1; i < frames.length; i++) assert.ok(frames[i].pos <= frames[i - 1].pos + 1e-9, "never drifts outward");
  // Speed at about 70 m and about 25 m from the eye.
  const at = m => frames.find(f => f.pos <= m);
  const far = at(70), near = at(25);
  assert.ok(Math.abs(near.vel) > Math.abs(far.vel) * 1.4, `faster near the eye: ${far.vel.toFixed(2)} m/s at 70 m, ${near.vel.toFixed(2)} m/s nearer`);
  // From a standing start the drift builds rather than jumping: the ship has mass.
  const fresh = run(hull(90), 0.5, false);
  assert.ok(Math.abs(fresh[0].vel) < Math.abs(fresh.at(-1).vel) / 4);
});

test("holding Row accelerates the ship away from Charybdis, a surge for every stroke", () => {
  const h = hull(60, currentAt(60, 1));
  const frames = run(h, 6, true);
  assert.ok(frames[0].vel < 0, "the ship starts in the current's grip");
  const away = frames.find(f => f.vel > 0);
  assert.ok(away && away.t < 2, `moving away within ${away?.t.toFixed(2)} s`);
  assert.ok(frames.at(-1).pos > 60 + 8, `rowed out to ${frames.at(-1).pos.toFixed(1)} m`);
  // The oars push only while the blades are in the water, and the ship gains speed only then.
  for (const f of frames) {
    if (f.push > 0) assert.ok(inDrive(f.stroke), "push only in the drive");
    else assert.ok(!inDrive(f.stroke) || f.stroke < 0.02, "no push in the recovery");
  }
  const late = frames.filter(f => f.t > 3);
  const mean = list => list.reduce((a, f) => a + f.accel, 0) / list.length;
  assert.ok(mean(late.filter(f => f.push > STRAIT.push / 2)) > 2, "the heart of the drive drives the ship on");
  assert.ok(late.filter(f => f.push === 0).every(f => f.accel < 0), "between drives the water slows it");
  // One catch a stroke.
  assert.equal(frames.at(-1).strokes, Math.ceil(6 / STRAIT.strokeSeconds));
});

test("releasing Row: the ship coasts on, slows gradually, then the current takes it back", () => {
  const h = hull(80);
  run(h, 6, true);
  const rowingSpeed = h.vel;
  assert.ok(rowingSpeed > 2);
  const frames = run(h, 5, false);
  const at = s => frames.find(f => f.t >= s);
  assert.ok(at(0.3).vel > rowingSpeed * 0.5, `still ${at(0.3).vel.toFixed(2)} m/s after 0.3 s`);
  assert.ok(at(0.6).pos > frames[0].pos, "momentum carries it further out after the oars stop");
  for (let i = 1; i < frames.length; i++) assert.ok(frames[i].vel <= frames[i - 1].vel + 1e-9, "it loses speed steadily, never in a jump");
  assert.ok(frames.at(-1).vel < 0, "then Charybdis pulls it back");
});

test("tapping Row cannot outpace a steady stroke", () => {
  const steady = hull(60), tapped = hull(60);
  run(steady, 10, true);
  run(tapped, 10, t => t % 0.2 < 0.1);
  assert.ok(steady.pos > tapped.pos, `steady ${steady.pos.toFixed(1)} m against tapping ${tapped.pos.toFixed(1)} m`);
});

test("the oar stroke: a swell of push through the drive, none in the recovery", () => {
  assert.equal(oarPush(-1), 0);
  assert.equal(oarPush(0), 0);
  assert.ok(Math.abs(oarPush(STRAIT.drive / 2) - STRAIT.push) < 1e-9);
  assert.equal(oarPush(STRAIT.drive + 0.01), 0);
  assert.equal(oarPush(0.99), 0);
});

test("in the encounter, escape progress is always the ship's position and nothing else", () => {
  let s = newMythic("scylla", "normal", adaptivePlan("scylla"));
  assert.equal(s.escape, escapeAt(s.pos));
  let rowed = 0;
  while (!s.done && s.clock < 200000) {
    const seen = s.attacks.filter(a => !a.result && s.clock >= a.warnAt + 350).sort((a, b) => a.hitAt - b.hitAt)[0];
    if (seen && s.guard !== seen.lane) s = mythicAction(s, { type: "guard", lane: seen.lane });
    const defend = seen && seen.hitAt - s.clock <= 300;
    if (defend === s.rowing) s = mythicAction(s, { type: "row", held: !defend });
    s = tickMythic(s, 33);
    if (s.rowing) rowed++;
    assert.ok(Math.abs(s.escape - (s.pos / STRAIT.length) * 100) < 1e-9, "escape = position / length");
  }
  assert.ok(s.won && rowed > 0);
});

test("a perfect parry kicks the ship on harder than a block; a strike knocks it back toward the eye", () => {
  const tune = straitTuning("normal");
  /** Play to the first phase-1 strike's last moment, guard as told, and return the speed change at impact. */
  function strike(prepare) {
    let s = newMythic("scylla", "normal", adaptivePlan("scylla"));
    while (s.phase < 1) s = tickMythic(s, 50);
    while (!s.attacks.some(a => !a.result && a.phase === 1)) s = tickMythic(s, 20);
    const a = s.attacks.find(x => !x.result && x.phase === 1);
    while (s.clock < a.hitAt - 100) s = tickMythic(prepare(s, a), 10);
    s = prepare(s, a);
    const before = s.vel, seq = s.kick.seq;
    while (!s.attacks.find(x => x.id === a.id)?.result) s = tickMythic(s, 5);
    assert.equal(s.kick.seq, seq + 1);
    return { dv: s.kick.dv, grade: s.attacks.find(x => x.id === a.id).result, before, after: s.vel };
  }
  const guardEarly = (s, a) => (s.guard !== a.lane ? mythicAction(s, { type: "guard", lane: a.lane }) : s);
  // Stand in another lane until the last moments, then step across: a perfect parry.
  const guardLate = (s, a) => {
    const other = (a.lane + 1) % 3;
    if (s.clock < a.hitAt - tune.perfectMs + 80) return s.guard !== other ? mythicAction(s, { type: "guard", lane: other }) : s;
    return s.guard !== a.lane ? mythicAction(s, { type: "guard", lane: a.lane }) : s;
  };
  const elsewhere = (s, a) => (s.guard === a.lane ? mythicAction(s, { type: "guard", lane: (a.lane + 1) % 3 }) : s);
  const block = strike(guardEarly), perfect = strike(guardLate), hit = strike(elsewhere);
  assert.equal(block.grade, "blocked");
  assert.equal(perfect.grade, "perfect");
  assert.equal(hit.grade, "hit");
  assert.ok(perfect.dv > block.dv && block.dv > 0, `perfect +${perfect.dv} m/s, block +${block.dv} m/s`);
  assert.ok(hit.dv < 0);
  assert.ok(perfect.after - perfect.before > block.after - block.before);
});
