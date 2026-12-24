// The crossing director (src/lib/story/director.ts) and the Gale Reaches script:
// a crossing as data, evaluated as pure functions of film time, so a seek, a
// held frame and the pre-roll draw what the film draws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { actionTime, directKael, directedCamera, filmTime, shotIndex, trackAt } from "../src/lib/story/director.ts";
import { GALE_CROSSING as S } from "../src/lib/story/gale-crossing.ts";
import { VOYAGE_BEATS, crossingScript, voyageDuration, voyageTableaux, voyageCaptions, voyageWarmupTimes } from "../src/lib/story/voyage.ts";
import { kaelAt } from "../src/lib/story/voyage-deck.ts";
import { sounds } from "../src/lib/audio/sounds.ts";

/** A shot's span of film time, [cut in, next cut). */
const span = i => [S.shots[i].from, S.shots[i + 1]?.from ?? S.duration];
const spanOf = id => span(S.shots.findIndex(s => s.id === id));
const within = (t, [from, to]) => t >= from && t < to;

test("the exposure only steps, and only on a cut (a ramp re-marks every material every frame)", () => {
  const keys = S.tracks["light.exposure"];
  for (let i = 1; i < keys.length; i++) {
    const [[a, x], [b, y]] = [keys[i - 1], keys[i]];
    if (x === y) continue;
    assert.ok(b - a <= 0.02 && S.shots.some(s => Math.abs(s.from - b) < 0.02), `exposure changes from ${a} to ${b}`);
  }
});

test("the shots cut in order inside the film, each long enough to read", () => {
  assert.equal(crossingScript("aeolus"), S);
  assert.equal(voyageDuration("aeolus"), S.duration);
  assert.equal(S.shots[0].from, 0);
  assert.equal(new Set(S.shots.map(s => s.id)).size, S.shots.length);
  S.shots.forEach((shot, i) => {
    const [from, to] = span(i);
    assert.ok(to - from >= 1, `${shot.id}: ${(to - from).toFixed(2)} s is too short to read`);
    assert.equal(shotIndex(S, from + 1e-6), i);
    assert.equal(shotIndex(S, to - 1e-6), i);
  });
});

test("the clock runs forward on both sides, and filmTime undoes actionTime", () => {
  assert.deepEqual(S.clock[0], [0, 0]);
  assert.equal(S.clock.at(-1)[0], S.duration);
  for (let i = 1; i < S.clock.length; i++) assert.ok(S.clock[i][0] > S.clock[i - 1][0] && S.clock[i][1] > S.clock[i - 1][1], `clock pair ${i}`);
  for (let t = 0; t <= S.duration; t += 0.1) assert.ok(Math.abs(filmTime(S, actionTime(S, t)) - t) < 1e-9, `${t}`);
});

test("the story's beats land in their shots, and captions and narration take turns", () => {
  assert.ok(within(filmTime(S, VOYAGE_BEATS.ignite), spanOf("medallion")), "the stone catches while Kael holds the compass");
  assert.ok(within(S.captions.reveal[0], spanOf("reveal")), "the destination is named over its reveal");
  const captions = [S.captions.cleared, S.captions.stone, S.captions.reveal];
  captions.reduce((end, [from, to]) => (assert.ok(from >= end && to > from && to <= S.duration), to), 0);
  for (const [from, to] of captions) assert.ok(to <= S.narration[0] || from >= S.narration[1], "narration never talks over a caption");
  assert.ok(S.fade[0] < S.fade[1] && S.fade[1] === S.duration);
});

test("every performance track has ordered keys inside the film and holds its ends", () => {
  for (const [name, keys] of Object.entries(S.tracks)) {
    for (let i = 1; i < keys.length; i++) assert.ok(keys[i][0] > keys[i - 1][0], `${name}: keys out of order`);
    assert.ok(keys[0][0] >= 0 && keys.at(-1)[0] <= S.duration, `${name}: outside the film`);
    assert.equal(trackAt(S, name, -1), keys[0][1], name);
    assert.equal(trackAt(S, name, S.duration + 1), keys.at(-1)[1], name);
    for (const [t, value] of keys) assert.ok(Math.abs(trackAt(S, name, t) - value) < 1e-9, `${name} at ${t}`);
  }
  assert.equal(trackAt(S, "light.key", 5), 0, "a track the script lacks is silent");
});

test("the camera is a pure function of film time and moves smoothly between cuts", () => {
  let previous = null;
  for (let frame = 0; frame <= S.duration * 30; frame++) {
    const t = frame / 30, camera = directedCamera(S, t);
    assert.deepEqual(directedCamera(S, t), camera);
    for (const v of [...camera.pos, ...camera.target, camera.fov, camera.focus]) assert.ok(Number.isFinite(v), `${t}`);
    const [from, to] = camera.shot.fov;
    assert.ok(camera.fov >= Math.min(from, to) - 1e-9 && camera.fov <= Math.max(from, to) + 1e-9, `${camera.shot.id} fov at ${t}`);
    if (previous?.index === camera.index)
      assert.ok(Math.hypot(...camera.pos.map((v, k) => v - previous.pos[k])) < 0.35, `${camera.shot.id} jumps at ${t.toFixed(2)}`);
    previous = camera;
  }
});

test("shots aimed at a person follow where the renderer says they are", () => {
  const t = spanOf("medallion")[0] + 1;
  const plan = directedCamera(S, t), posed = directedCamera(S, t, { "kael-head": [1, 1, 1] });
  assert.notDeepEqual(posed.target, plan.target);
  assert.deepEqual(posed.pos, plan.pos);
});

test("Kael's part keeps the deck script's walk and leaves the lantern to the script", () => {
  for (const t of [0.5, 3, 5, 9.8, 11, 13.3, 16]) {
    const walk = kaelAt(actionTime(S, t), 1), part = directKael(S, t, walk);
    for (const key of ["x", "y", "z", "yaw", "speed", "phase"]) assert.equal(part[key], walk[key], `${key} at ${t}`);
    for (const key of ["reach", "hold", "signal", "inspect"]) assert.equal(part[key], 0, `${key} at ${t}`);
    assert.ok(part.brace >= 0 && part.brace <= 1);
  }
  // The compass in his hand over the stone, both hands to the rail as she plunges.
  const held = directKael(S, 10.5, kaelAt(actionTime(S, 10.5), 1)), plunge = directKael(S, 13.3, kaelAt(actionTime(S, 13.3), 1));
  assert.equal(held.medallion, 1);
  assert.ok(plunge.grip > 0.9 && plunge.brace > 0.9);
});

test("only the reveal clears the bow, and no shot asks for a sound the game lacks", () => {
  assert.deepEqual(S.shots.filter(s => s.clearBow).map(s => s.id), ["reveal"]);
  for (const cue of S.cues) assert.ok(cue.sound in sounds && cue.t >= 0 && cue.t < S.duration, `${cue.sound} at ${cue.t}`);
});

test("the pre-roll draws a frame of every shot, and the still crossing one per caption and the narration", () => {
  const warm = voyageWarmupTimes("aeolus");
  S.shots.forEach((shot, i) => assert.ok(warm.some(t => within(t, span(i))), `${shot.id} is not warmed up`));
  assert.equal(warm.at(-1), 0, "it ends on the first frame");
  const past = { id: "cyclops", number: 2, title: "Cyclops' Cave" }, next = { number: 3, title: "Gale Reaches", kind: "Trial" };
  const plan = voyageTableaux("aeolus", voyageCaptions(past, next, 2, "aeolus"));
  assert.equal(plan.at.length, 4);
  for (const t of plan.at) assert.ok(t >= 0 && t < S.duration);
});
