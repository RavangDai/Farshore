import test from "node:test";
import assert from "node:assert/strict";
import { FARSHORE_HULL, FloatingHull, RAFT_HULL } from "../src/engine/trials/buoyancy.ts";
import { GALE_WAVES, seaState, waterHeight } from "../src/engine/voyage/ocean/gerstner.ts";

const flat = () => 0;
const run = (hull, water, seconds, dt = 1 / 60, heel = 0) => {
  for (let t = 0; t < seconds; t += dt) hull.step(dt, typeof water === "function" ? water : flat, heel);
  return hull;
};

test("a hull at rest on flat water stays at rest", () => {
  const h = run(new FloatingHull(FARSHORE_HULL), flat, 5);
  for (const v of [h.heave, h.pitch, h.roll, h.slam]) assert.ok(Math.abs(v) < 1e-9);
});

test("pushed down, she rises past level and settles back", () => {
  const h = new FloatingHull(FARSHORE_HULL);
  h.settle(flat);
  h.heave = -0.8;
  let top = -1;
  for (let t = 0; t < 2.5; t += 1 / 60) top = Math.max(top, h.step(1 / 60, flat).heave);
  assert.ok(top > 0.02, `she bobs above level: ${top}`);
  run(h, flat, 8);
  assert.ok(Math.abs(h.heave) < 0.01, `and settles: ${h.heave}`);
});

test("the wind heels her, the water holds her up, and she comes upright when it drops", () => {
  const h = run(new FloatingHull(FARSHORE_HULL), flat, 9, 1 / 60, 0.12);
  assert.ok(h.roll > 0.08 && h.roll < 0.15, `heeled about as far as asked: ${h.roll}`);
  run(h, flat, 12);
  assert.ok(Math.abs(h.roll) < 0.01, `upright again: ${h.roll}`);
});

test("on a slope of water she lies along it: bow up on rising water, starboard up when starboard is higher", () => {
  const up = run(new FloatingHull(FARSHORE_HULL), (x, z) => z * 0.1, 8);
  assert.ok(up.pitch < -0.08 && up.pitch > -0.12, `bow up is a negative pitch: ${up.pitch}`);
  const list = run(new FloatingHull(FARSHORE_HULL), x => x * 0.1, 10);
  assert.ok(list.roll > 0.08 && list.roll < 0.12, `starboard up is a positive roll: ${list.roll}`);
});

test("she is late on a swell, and never as high as a sharp one", () => {
  const h = new FloatingHull(FARSHORE_HULL);
  let t = 0, peakSea = 0, peakShip = 0, atSea = 0, atShip = 0;
  for (; t < 22; t += 1 / 120) {
    const now = t;
    h.step(1 / 120, () => 0.6 * Math.sin(now * 1.3));
    if (t > 14 && t < 18.8) {
      const sea = 0.6 * Math.sin(now * 1.3);
      if (sea > peakSea) { peakSea = sea; atSea = t; }
      if (h.heave > peakShip) { peakShip = h.heave; atShip = t; }
    }
  }
  assert.ok(atShip > atSea, `her crest comes after the sea's: ${atSea} then ${atShip}`);
  assert.ok(peakShip > 0.4 && peakShip < 1.1, `she rises with it: ${peakShip}`);
});

test("driven through a full gale at speed, neither hull goes over, and the bow slams now and then", () => {
  const sea = seaState(1, 1, GALE_WAVES);
  for (const [spec, speed, most] of [[FARSHORE_HULL, 22, 0.35], [RAFT_HULL, 1, 0.6]]) {
    for (const dt of [1 / 90, 1 / 60, 1 / 25]) {
      const h = new FloatingHull(spec);
      let slams = 0, was = 0, pitch = 0, roll = 0, off = 0, count = 0;
      for (let t = 0; t < 60; t += dt) {
        const at = t;
        h.step(dt, (x, z) => waterHeight(sea, x, z + speed * at, at), 0.06);
        pitch = Math.max(pitch, Math.abs(h.pitch));
        roll = Math.max(roll, Math.abs(h.roll));
        off = Math.max(off, Math.abs(h.heave - waterHeight(sea, 0, speed * at, at)));
        if (h.slam > 0.25 && was <= 0.25) slams++;
        was = h.slam;
        count++;
        assert.ok(Number.isFinite(h.heave + h.pitch + h.roll));
      }
      assert.ok(count > 100);
      assert.ok(pitch < most && roll < most, `pitch ${pitch.toFixed(2)}, roll ${roll.toFixed(2)} at dt ${dt.toFixed(3)}`);
      assert.ok(off < 2.6, `she stays on the water: ${off.toFixed(2)} m`);
      if (spec === FARSHORE_HULL) assert.ok(slams >= 3 && slams < 60, `${slams} slams in a minute at dt ${dt.toFixed(3)}`);
    }
  }
});
