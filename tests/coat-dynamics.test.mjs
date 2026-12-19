// Kael's coat tails and sword (src/engine/animation/coat-dynamics.ts): they
// hang plumb at rest, stream back at a run, swing out of a lane change, lift
// in a fall, hold still through a hit-stop, and never leave their range.
import { test } from "node:test";
import assert from "node:assert/strict";
import { COAT_CHAINS, CoatDynamics, coatTurn, createCoatSample } from "../src/engine/animation/coat-dynamics.ts";

const BACK = [COAT_CHAINS.indexOf("bl"), COAT_CHAINS.indexOf("br")];
const FRONT = [COAT_CHAINS.indexOf("fl"), COAT_CHAINS.indexOf("fr")];

/** Run the springs for `seconds` at 60 Hz with the sample `set` gives. */
function settle(dyn, set, seconds = 2) {
  const s = createCoatSample();
  for (let t = 0; t < seconds * 60; t++) {
    Object.assign(s, { dt: 1 / 60, footfall: 0 }, set(t / 60));
    dyn.update(s);
  }
  return dyn.out;
}

test("at rest the tails hang plumb", () => {
  const o = settle(new CoatDynamics(), () => ({ forward: 0 }));
  for (let k = 0; k < 4; k++) {
    assert.ok(Math.abs(o.pitch1[k]) < 0.02, `chain ${COAT_CHAINS[k]} pitch ${o.pitch1[k]}`);
    assert.ok(Math.abs(o.roll1[k]) < 0.02, `chain ${COAT_CHAINS[k]} roll ${o.roll1[k]}`);
  }
});

test("at a run the back tails stream out behind, more than the front", () => {
  const o = settle(new CoatDynamics(), () => ({ forward: 18 }));
  for (const k of BACK) assert.ok(o.pitch1[k] > 0.6, `back pitch ${o.pitch1[k]}`);
  for (const k of FRONT) assert.ok(o.pitch1[k] > 0.1 && o.pitch1[k] < Math.min(...BACK.map(b => o.pitch1[b])), `front pitch ${o.pitch1[k]}`);
});

test("a lane change to his left swings the hem to his right, then it settles", () => {
  const dyn = new CoatDynamics();
  settle(dyn, () => ({ forward: 18 }), 1);
  const o = settle(dyn, () => ({ forward: 18, lateral: 12 }), 0.25);
  for (let k = 0; k < 4; k++) assert.ok(o.roll1[k] < -0.05, `chain ${COAT_CHAINS[k]} roll ${o.roll1[k]}`);
  const after = settle(dyn, () => ({ forward: 18, lateral: 0 }), 2);
  for (let k = 0; k < 4; k++) assert.ok(Math.abs(after.roll1[k]) < 0.2, `chain ${COAT_CHAINS[k]} settles (${after.roll1[k]})`);
});

test("falling lifts the tails; gravity tilted in the pelvis frame keeps them plumb", () => {
  const fall = settle(new CoatDynamics(), () => ({ forward: 10, vertical: -6 }));
  const run = settle(new CoatDynamics(), () => ({ forward: 10 }));
  for (const k of BACK) assert.ok(fall.pitch1[k] > run.pitch1[k], `fall ${fall.pitch1[k]} over run ${run.pitch1[k]}`);
  // Hips pitched forward by 0.3 rad: gravity in their frame points down and forward, the tails swing forward to hang true.
  const lean = settle(new CoatDynamics(), () => ({ forward: 0, gx: 0, gy: -Math.cos(0.3), gz: Math.sin(0.3) }));
  for (const k of BACK) assert.ok(Math.abs(lean.pitch1[k] + 0.3) < 0.05, `back tail hangs plumb (${lean.pitch1[k]})`);
});

test("a hit-stop holds the cloth where it is, and every angle stays in range", () => {
  const dyn = new CoatDynamics();
  const o = settle(dyn, t => ({ forward: 24, lateral: 20 * Math.sin(t * 9), vertical: 8 * Math.cos(t * 5), slide: t % 1 < 0.5 ? (t % 1) * 2 : -1 }), 4);
  const held = Array.from(o.pitch1);
  dyn.update({ ...createCoatSample(), dt: 0, forward: 0, lateral: 30 });
  assert.deepEqual(Array.from(o.pitch1), held);
  for (let k = 0; k < 4; k++) {
    assert.ok(Math.abs(o.pitch1[k]) <= 1.36 && Math.abs(o.roll1[k]) <= 0.61, `chain ${COAT_CHAINS[k]} in range`);
    assert.ok(Number.isFinite(o.pitch2[k]) && Number.isFinite(o.roll2[k]));
  }
  assert.ok(Math.abs(o.scabbardPitch) <= 1 && Math.abs(o.scabbardRoll) <= 0.6);
});

test("the lite tier poses the targets without springs", () => {
  const o = settle(new CoatDynamics(false), () => ({ forward: 18 }), 0.05);
  for (const k of BACK) assert.ok(o.pitch1[k] > 0.6, `back pitch ${o.pitch1[k]} from the first frames`);
});

test("coatTurn is a unit quaternion that swings a hanging tail back for pitch and to his left for roll", () => {
  const q = coatTurn(0.4, 0.2, [0, 0, 0, 0]);
  assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-9);
  // Rotate (0, -1, 0) by q.
  const [x, y, z, w] = q;
  const v = [0, -1, 0];
  const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  const r = [v[0] + w * t[0] + (y * t[2] - z * t[1]), v[1] + w * t[1] + (z * t[0] - x * t[2]), v[2] + w * t[2] + (x * t[1] - y * t[0])];
  assert.ok(r[2] < -0.3, `the hem swings back (z ${r[2]})`);
  assert.ok(r[0] > 0.1, `and to his left (x ${r[0]})`);
});
