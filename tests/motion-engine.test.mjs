import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Gait,
  clipTimeAt,
  blendWeights,
  blendedStride,
  MotionMachine,
  CAVE_RUNNER,
  LOTUS_HERO,
  LOTUS_CREW,
  LOTUS_WARDEN,
  createMotionInput,
  wardenActivity,
  updateWarden,
  createWardenTrack,
  errandFromLabel,
  ACTIVITY_STYLE,
  Trail,
  Pace,
  CameraMotion,
  springTo,
  spring,
  angleDelta,
} from "../src/engine/animation/index.ts";

// Clip table shaped like the built library's (durations and travel from asset-manifest.json).
const loop = (duration, metresPerCycle = 0) => ({ duration, metresPerCycle, leftPlant: 0, rightPlant: 0.5, loop: true });
const once = duration => ({ duration, metresPerCycle: 0, leftPlant: 0, rightPlant: 0, loop: false });
const CLIPS = {
  idle: loop(2.5),
  walk: loop(1.333, 1.346),
  jog: loop(0.933, 5.177),
  sprint: loop(0.667, 5.694),
  jump_start: once(1.333),
  jump_air: loop(2.5),
  jump_land: once(1.267),
  slide_start: once(0.833),
  slide: loop(2),
  slide_exit: once(0.5),
  stumble: once(0.333),
  flinch: once(0.433),
  knockback: once(0.833),
  death: once(2.4),
  pick_up: once(0.833),
  dazed: loop(1.333),
  lantern: loop(2.5),
  cast_idle: loop(2.1),
  sit: loop(1.667),
};

const frames = (machine, input, seconds, each) => {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) {
    input.dt = 1 / 60;
    const pose = machine.update(input);
    each?.(pose, i);
  }
  return machine.pose;
};

test("gait phase advances by distance over stride, two footfalls per cycle", () => {
  const g = new Gait({ maxCadence: 10, minSpeed: 0.05 });
  let left = 0;
  let right = 0;
  // 3 m/s with a 1.5 m cycle is 2 cycles a second: just over 4 s is 8 cycles.
  for (let i = 0; i < 242; i++) {
    const f = g.advance(3, 1.5, 1 / 60);
    if (f & 1) left++;
    if (f & 2) right++;
  }
  assert.equal(left, 8);
  assert.equal(right, 8);
  assert.ok(Math.abs(g.cadence - 2) < 1e-9);
});

test("gait cadence is monotonic in speed and capped", () => {
  const g = new Gait({ maxCadence: 2.4, minSpeed: 0.05 });
  let last = -1;
  for (let v = 0; v <= 40; v += 0.5) {
    const c = g.cadenceFor(v, 5.5);
    assert.ok(c >= last, `cadence fell at ${v}`);
    assert.ok(c <= 2.4 + 1e-9);
    last = c;
  }
  assert.equal(g.cadenceFor(0, 5), 0);
});

test("a standing body does not advance the gait", () => {
  const g = new Gait({ maxCadence: 2.4, minSpeed: 0.05 });
  g.phase = 0.3;
  assert.equal(g.advance(0, 5, 1 / 60), 0);
  assert.equal(g.phase, 0.3);
});

test("clip time wraps the phase and honours each clip's plant offset", () => {
  assert.equal(clipTimeAt(0, 2, 0), 0);
  assert.equal(clipTimeAt(0.5, 2, 0), 1);
  assert.ok(Math.abs(clipTimeAt(0.9, 1, 0.25) - 0.15) < 1e-9);
});

test("blend weights sum to one and pick neighbours", () => {
  const points = [{ clip: "", speed: 0 }, { clip: "walk", speed: 1 }, { clip: "jog", speed: 5.5 }, { clip: "sprint", speed: 8.5 }];
  const w = [];
  for (const v of [0, 0.4, 1, 3, 5.5, 7, 8.5, 20]) {
    blendWeights(points, v, w);
    assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-9, `sum at ${v}`);
  }
  blendWeights(points, 7, w);
  assert.deepEqual(w.map(x => +x.toFixed(2)), [0, 0, 0.5, 0.5]);
  assert.ok(Math.abs(blendedStride(points, w, c => CLIPS[c]?.metresPerCycle ?? 0, 1) - (5.177 + 5.694) / 2) < 1e-9);
});

test("locomotion clips stay locked to the gait phase (no foot skating)", () => {
  const m = new MotionMachine(LOTUS_HERO, CLIPS);
  const input = createMotionInput();
  input.speed = 7;
  frames(m, input, 1.5);
  const jog = m.pose.layers.find(l => l.clip === "jog");
  const sprint = m.pose.layers.find(l => l.clip === "sprint");
  assert.ok(Math.abs(jog.time / CLIPS.jog.duration - m.pose.phase) < 1e-6);
  assert.ok(Math.abs(sprint.time / CLIPS.sprint.duration - m.pose.phase) < 1e-6);
  // Cadence equals the body's speed over the blended cycle length: exactly the authored foot speed.
  const stride = (CLIPS.jog.metresPerCycle * 0.5 + CLIPS.sprint.metresPerCycle * 0.5);
  assert.ok(Math.abs(m.pose.cadence - Math.min(2.4, 7 / stride)) < 0.05);
});

test("pose weights always sum to one", () => {
  const m = new MotionMachine(CAVE_RUNNER, CLIPS);
  const input = createMotionInput();
  input.speed = 20;
  frames(m, input, 2, pose => {
    const sum = pose.layers.reduce((n, l) => n + l.weight, 0);
    assert.ok(Math.abs(sum - 1) < 1e-6, `sum ${sum}`);
  });
});

test("cave runner: run -> jump stages -> land -> run", () => {
  const m = new MotionMachine(CAVE_RUNNER, CLIPS);
  const input = createMotionInput();
  input.speed = 18;
  frames(m, input, 0.5);
  assert.ok(["run", "sprint"].includes(m.pose.state));
  const seen = [];
  // The engine's 700 ms jump, as progress 0-1.
  for (let i = 0; i <= 42; i++) {
    input.air = i / 42;
    input.dt = 1 / 60;
    seen.push(m.update(input).state);
  }
  assert.equal(seen[0], "jump");
  assert.ok(seen.includes("fall"), "falls after the apex");
  assert.ok(seen.indexOf("fall") > seen.lastIndexOf("jump"));
  input.air = -1;
  input.landStamp = 700;
  input.dt = 1 / 60;
  assert.equal(m.update(input).state, "land");
  frames(m, input, 0.4);
  assert.ok(["run", "sprint"].includes(m.pose.state));
});

test("cave runner: the jump's takeoff crouch plays inside the engine window", () => {
  const m = new MotionMachine(CAVE_RUNNER, CLIPS);
  const input = createMotionInput();
  input.speed = 18;
  frames(m, input, 0.3);
  input.air = 0;
  input.dt = 1 / 60;
  m.update(input);
  const start = m.pose.layers.find(l => l.clip === "jump_start");
  assert.ok(start.time < 0.05, "starts in the crouch");
  input.air = 0.1;
  m.update(input);
  assert.ok(Math.abs(start.time - 0.2) < 1e-6, "springs off by a tenth of the jump");
});

test("cave runner: slide, then recover to a run", () => {
  const m = new MotionMachine(CAVE_RUNNER, CLIPS);
  const input = createMotionInput();
  input.speed = 18;
  frames(m, input, 0.3);
  const seen = new Set();
  for (let i = 0; i <= 36; i++) {
    input.slide = i / 36;
    input.dt = 1 / 60;
    seen.add(m.update(input).state);
  }
  assert.deepEqual([...seen], ["slide"]);
  input.slide = -1;
  frames(m, input, 0.4);
  assert.ok(["run", "sprint"].includes(m.pose.state));
});

test("cave runner: each hit gets its reaction and the legs keep running", () => {
  const expected = { trip: "stumble", beam: "knockback", block: "knockback", boulder: "knockback" };
  for (const [kind, state] of Object.entries(expected)) {
    const m = new MotionMachine(CAVE_RUNNER, CLIPS);
    const input = createMotionInput();
    input.speed = 18;
    frames(m, input, 0.3);
    input.hitStamp = 1234;
    input.hitKind = kind;
    input.dt = 1 / 60;
    m.update(input);
    frames(m, input, 0.08);
    assert.equal(m.pose.state, state, kind);
    const layer = m.pose.additive.find(a => a.clip === CAVE_RUNNER.reactions[kind].clip);
    assert.ok(layer.weight > 0.5, `${kind} additive weight`);
    // Running clips still carry the body.
    assert.ok(m.weightOf("jog") + m.weightOf("sprint") > 0.95, `${kind} keeps running`);
    frames(m, input, 1.2);
    assert.ok(["run", "sprint"].includes(m.pose.state), `${kind} recovers`);
  }
});

test("cave runner: hit-stop freezes the pose", () => {
  const m = new MotionMachine(CAVE_RUNNER, CLIPS);
  const input = createMotionInput();
  input.speed = 18;
  frames(m, input, 0.3);
  const before = m.pose.phase;
  input.frozen = true;
  frames(m, input, 0.2);
  assert.equal(m.pose.phase, before);
});

test("cave runner: death and victory are terminal", () => {
  const m = new MotionMachine(CAVE_RUNNER, CLIPS);
  const input = createMotionInput();
  input.speed = 18;
  frames(m, input, 0.3);
  input.terminal = "death";
  input.speed = 0;
  frames(m, input, 3);
  assert.equal(m.pose.state, "death");
  assert.ok(m.weightOf("death") > 0.99);
  const v = new MotionMachine(CAVE_RUNNER, CLIPS);
  const vi = createMotionInput();
  vi.terminal = "victory";
  frames(v, vi, 1.5);
  assert.equal(v.pose.state, "victory");
  assert.ok(v.pose.cheer > 0.95);
});

test("states a profile does not list are never activated", () => {
  // The Lotus hero cannot jump, slide or crouch, whatever the input says.
  const m = new MotionMachine(LOTUS_HERO, CLIPS);
  const input = createMotionInput();
  input.speed = 4;
  input.air = 0.3;
  input.slide = 0.3;
  input.lateral = 5;
  const seen = new Set();
  frames(m, input, 1, pose => seen.add(pose.state));
  for (const s of seen) assert.ok(LOTUS_HERO.states.includes(s), s);
  assert.ok(!seen.has("jump") && !seen.has("slide") && !seen.has("strafe"));
});

test("lane changes read as a strafe with a lean toward the new lane", () => {
  const m = new MotionMachine(CAVE_RUNNER, CLIPS);
  const input = createMotionInput();
  input.speed = 18;
  frames(m, input, 0.3);
  input.lateral = 6;
  frames(m, input, 0.15);
  assert.equal(m.pose.state, "strafe");
  assert.ok(m.pose.lean > 0.1, `lean ${m.pose.lean}`);
  input.lateral = 0;
  frames(m, input, 0.5);
  assert.ok(Math.abs(m.pose.lean) < 0.02);
});

test("footfalls fire only while walking on the ground", () => {
  const m = new MotionMachine(CAVE_RUNNER, CLIPS);
  const input = createMotionInput();
  input.speed = 18;
  let falls = 0;
  frames(m, input, 2, p => (falls += (p.footfalls & 1 ? 1 : 0) + (p.footfalls & 2 ? 1 : 0)));
  assert.ok(falls >= 4, `ran ${falls} steps`);
  let air = 0;
  input.air = 0.5;
  frames(m, input, 0.5, p => (air += p.footfalls));
  assert.equal(air, 0);
});

test("the lotus hero is thrown down when caught and plays the pick-up on a rescue", () => {
  const m = new MotionMachine(LOTUS_HERO, CLIPS);
  const input = createMotionInput();
  input.speed = 9;
  frames(m, input, 0.3);
  input.interactStamp = 1;
  input.dt = 1 / 60;
  m.update(input);
  frames(m, input, 0.1);
  assert.equal(m.pose.state, "interact");
  assert.ok(m.pose.additive.find(a => a.clip === "pick_up").weight > 0.5);
  input.hitStamp = 1;
  input.hitKind = "caught";
  input.speed = 0;
  frames(m, input, 0.2);
  assert.equal(m.pose.state, "knockback");
  assert.ok(m.weightOf("knockback") > 0.9);
});

test("warden activity follows the real AI errand", () => {
  const rows = [
    ["patrol", null, 5, true, "patrolling"],
    ["patrol", null, 5, false, "idle"],
    ["pursuit", "patrol", 0, true, "chasing"],
    ["intercept", "patrol", 0, true, "chasing"],
    ["search", "pursuit", 0.5, true, "searching"],
    ["search", "pursuit", 0.5, false, "investigating"],
    ["guard", "patrol", 1, false, "guarding"],
    ["patrol", "search", 0.5, true, "returning"],
    ["patrol", "search", 2, true, "patrolling"],
  ];
  for (const [mode, prev, t, moving, want] of rows) assert.equal(wardenActivity(mode, prev, t, moving), want, `${mode} after ${prev}`);
  assert.equal(errandFromLabel("Pursuit"), "pursuit");
  assert.equal(errandFromLabel("Intercept"), "intercept");
  assert.equal(errandFromLabel("Patrol"), "patrol");
});

test("a warden startles once when it starts chasing and styles its body by activity", () => {
  const track = createWardenTrack();
  const input = createMotionInput();
  updateWarden(track, "patrol", true, 0.1, input);
  assert.equal(track.alerts, 0);
  updateWarden(track, "pursuit", true, 0.1, input);
  updateWarden(track, "intercept", true, 0.1, input);
  assert.equal(track.alerts, 1, "pursuit -> intercept is the same chase");
  assert.equal(input.urgency, ACTIVITY_STYLE.chasing.urgency);
  updateWarden(track, "search", false, 0.1, input);
  assert.equal(track.activity, "investigating");
  assert.equal(input.idleClip, "lantern");
  assert.ok(input.scan > 0.5);
  updateWarden(track, "patrol", true, 0.1, input);
  assert.equal(track.activity, "returning");
});

test("warden machine reports the startle without leaving locomotion", () => {
  const m = new MotionMachine(LOTUS_WARDEN, CLIPS);
  const input = createMotionInput();
  input.speed = 2;
  frames(m, input, 0.3);
  input.hitStamp = 1;
  input.hitKind = "alert";
  frames(m, input, 0.1);
  assert.ok(["walk", "run"].includes(m.pose.state));
  assert.ok(m.pose.additive.find(a => a.clip === "flinch").weight > 0.3);
});

test("the trail follower walks the leader's path, never the shortcut", () => {
  const t = new Trail(64, 0.05);
  // Leader goes 2 east then 2 north (an L round a wall corner).
  for (let x = 0; x <= 2.0001; x += 0.1) t.push(x, 0);
  for (let z = 0.1; z <= 2.0001; z += 0.1) t.push(2, z);
  const p = { x: 0, z: 0 };
  t.sample(1, p);
  assert.ok(Math.abs(p.x - 2) < 1e-4 && Math.abs(p.z - 1) < 1e-4, `on the north leg: ${p.x},${p.z}`);
  t.sample(3, p);
  assert.ok(Math.abs(p.x - 1) < 1e-4 && Math.abs(p.z) < 1e-4, `round the corner: ${p.x},${p.z}`);
  // Every sampled point lies on one of the two legs.
  for (let back = 0; back <= 4; back += 0.05) {
    t.sample(back, p);
    assert.ok(Math.abs(p.z) < 1e-4 || Math.abs(p.x - 2) < 1e-4, `off the path at ${back}`);
  }
  t.sample(99, p);
  assert.ok(Math.abs(p.x) < 1e-4 && Math.abs(p.z) < 1e-4, "clamps to the oldest point");
});

test("camera motion is silent in reduced motion and with shake off", () => {
  for (const [still, shake] of [[true, 1], [false, 0]]) {
    const c = new CameraMotion();
    let max = 0;
    for (let i = 0; i < 120; i++) {
      const o = c.update({ dt: 1 / 60, phase: (i / 30) % 1, stride: 1, speed: 1, landStamp: i > 60 ? 1 : 0, hitStamp: i > 90 ? 1 : 0, heavy: true, still, shake });
      max = Math.max(max, Math.abs(o.x), Math.abs(o.y), Math.abs(o.roll), Math.abs(o.pitch), still ? Math.abs(o.fov) : 0);
    }
    assert.equal(max, 0, `still=${still} shake=${shake}`);
  }
});

test("camera bob is synced to footfalls: lowest as each foot plants", () => {
  const c = new CameraMotion();
  const at = phase => c.update({ dt: 0, phase, stride: 1, speed: 0.5, landStamp: 0, hitStamp: 0, heavy: false, still: false, shake: 1 }).y;
  assert.ok(at(0) < at(0.25));
  assert.ok(at(0.5) < at(0.75));
  assert.ok(Math.abs(at(0) - at(0.5)) < 1e-9);
});

test("springs settle without overshoot and the angle spring turns the short way", () => {
  const s = spring(0);
  let max = 0;
  for (let i = 0; i < 600; i++) max = Math.max(max, springTo(s, 1, 0.1, 1 / 60));
  assert.ok(max <= 1 + 1e-6);
  assert.ok(Math.abs(s.value - 1) < 1e-3);
  assert.ok(Math.abs(angleDelta(3, -3) - (2 * Math.PI - 6)) < 1e-9);
});

test("the crew profile follows at any speed the hero can reach", () => {
  const m = new MotionMachine(LOTUS_CREW, CLIPS);
  const input = createMotionInput();
  for (const v of [0, 1, 4, 9, 12]) {
    input.speed = v;
    frames(m, input, 0.6);
    assert.ok(LOTUS_CREW.states.includes(m.pose.state));
  }
});

test("pace holds a stop-start mover at its true average speed, then lets go", () => {
  // A warden: glides a tile in 0.22 s, waits out the rest of a 0.6 s step, again and again.
  const pace = new Pace();
  const dt = 1 / 60;
  const speeds = [];
  for (let frame = 0; frame < 60 * 6; frame++) {
    const t = (frame * dt) % 0.6;
    pace.push(t < 0.22 ? dt / 0.22 : 0, dt);
    if (frame > 60 * 2) speeds.push(pace.speed(0.6));
  }
  const true_ = 1 / 0.6;
  for (const v of speeds) assert.ok(Math.abs(v - true_) < 0.12, `steady near ${true_.toFixed(2)} tiles/s, got ${v.toFixed(2)}`);
  // It stops: within one window the pace falls to nothing.
  for (let frame = 0; frame < 45; frame++) pace.push(0, dt);
  assert.equal(pace.speed(0.6), 0);
  pace.push(0.5, 0.05);
  pace.reset();
  assert.equal(pace.speed(0.6), 0);
});
