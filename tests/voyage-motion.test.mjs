// The crossing film's camera feel (src/lib/story/voyage-motion.ts) and the graphics tiers' new budget: pure parts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HANDHELD, SLAM_SAMPLES, SLAM_STEP, THUNDER, bowSlam, cameraFeel, thunderAt, wobble } from "../src/lib/story/voyage-motion.ts";
import { VOYAGE_SHOTS } from "../src/lib/story/voyage.ts";
import { TIER_FRAME_MS, VOYAGE_TIERS, VOYAGE_TIER_ORDER, noteFrameTimes } from "../src/lib/story/voyage-quality.ts";

const feel = () => ({ right: 0, up: 0, forward: 0, yaw: 0, pitch: 0, roll: 0 });

test("the camera feel is a pure function of time: the same frame however it is reached", () => {
  const strikes = [2.2, 8.4];
  for (const t of [0.1, 3.7, 7.05, 12.9]) {
    const a = cameraFeel(t, "hull", { storm: 0.9, strikes, slam: 0.4 }, feel());
    cameraFeel(t + 5, "reveal", { storm: 0, strikes: [], slam: 0 }, feel());
    const b = cameraFeel(t, "hull", { storm: 0.9, strikes, slam: 0.4 }, feel());
    assert.deepEqual(a, b);
  }
});

test("every shot has a handheld drift, smaller on the close-ups than on the wide shots", () => {
  for (const shot of VOYAGE_SHOTS) assert.ok(HANDHELD[shot.name], `${shot.name} has a handheld drift`);
  for (const close of ["lantern", "wayglass"]) for (const wide of ["establishing", "hull", "reveal"]) {
    assert.ok(HANDHELD[close].move < HANDHELD[wide].move / 2, `${close} moves less than ${wide}`);
  }
});

test("the drift stays within its shot's amplitude, and moves", () => {
  for (const shot of VOYAGE_SHOTS) {
    const hand = HANDHELD[shot.name];
    let maxMove = 0, maxTurn = 0, spread = 0, last = null;
    for (let t = 0; t < 16; t += 0.05) {
      const f = cameraFeel(t, shot.name, { storm: 0, strikes: [], slam: 0 }, feel());
      maxMove = Math.max(maxMove, Math.abs(f.right), Math.abs(f.up), Math.abs(f.forward));
      maxTurn = Math.max(maxTurn, Math.abs(f.yaw), Math.abs(f.pitch), Math.abs(f.roll));
      if (last !== null) spread += Math.abs(f.right - last);
      last = f.right;
    }
    assert.ok(maxMove <= hand.move * 1.01, `${shot.name} moves at most ${hand.move} m (${maxMove})`);
    assert.ok(maxTurn <= hand.turn * 1.21, `${shot.name} turns at most ${hand.turn * 1.2} rad (${maxTurn})`);
    assert.ok(spread > 0, `${shot.name} drifts`);
  }
  for (let t = 0; t < 30; t += 0.01) assert.ok(Math.abs(wobble(t, 3)) <= 1);
});

test("the thunder shakes the camera only after a strike, then dies away", () => {
  const strikes = [4];
  assert.equal(thunderAt(strikes, 3.9), 0);
  assert.equal(thunderAt(strikes, 4 + THUNDER.delay - 0.01), 0, "the rumble follows the flash");
  const peak = thunderAt(strikes, 4 + THUNDER.delay + 0.1);
  assert.ok(peak > 0.5, `a rumble after the strike (${peak})`);
  assert.ok(thunderAt(strikes, 4 + THUNDER.delay + 2) < peak / 5, "rolls away");
  const calm = cameraFeel(4.6, "reveal", { storm: 0, strikes: [], slam: 0 }, feel());
  const shaken = cameraFeel(4.6, "reveal", { storm: 0, strikes, slam: 0 }, feel());
  assert.notDeepEqual(calm, shaken);
});

test("the bow's slam: nothing on a steady pitch, a jolt where a fall is stopped", () => {
  assert.equal(SLAM_STEP > 0 && SLAM_SAMPLES >= 3, true);
  assert.equal(bowSlam(new Array(SLAM_SAMPLES).fill(0.05), 0.5), 0, "a steady pitch never slams");
  // Newest first: the bow fell and has just been thrown up again (a trough at 0.5 rad/s², a hard storm's fall).
  const stopped = Array.from({ length: SLAM_SAMPLES }, (_, k) => 0.25 * (k * SLAM_STEP - 0.15) ** 2 - 0.06);
  const slam = bowSlam(stopped, 0.8);
  assert.ok(slam > 0.3 && slam <= 1, `a slam (${slam})`);
  assert.ok(bowSlam(stopped, 0) < slam, "a storm slams harder");
  // A calm sea's biggest fall (0.2 rad/s²) barely registers.
  const calm = Array.from({ length: SLAM_SAMPLES }, (_, k) => 0.1 * (k * SLAM_STEP - 0.15) ** 2);
  assert.ok(bowSlam(calm, 0.05) < 0.05, "a calm sea does not slam");
});

test("the close-ups keep their framing: the jolts there are a third the size", () => {
  const o = { storm: 0, strikes: [], slam: 1 };
  let wide = 0, close = 0;
  for (let t = 0; t < 3; t += 0.013) {
    const a = cameraFeel(t, "hull", o, feel()), c = cameraFeel(t, "hull", { ...o, slam: 0 }, feel());
    const b = cameraFeel(t, "lantern", o, feel()), d = cameraFeel(t, "lantern", { ...o, slam: 0 }, feel());
    wide = Math.max(wide, Math.abs(a.up - c.up));
    close = Math.max(close, Math.abs(b.up - d.up));
  }
  assert.ok(close < wide * 0.4, `${close} < 0.4 × ${wide}`);
});

test("the graphics budget never shrinks from one tier to the next, and the heavy effects are Cinematic's", () => {
  const order = VOYAGE_TIER_ORDER.map(t => VOYAGE_TIERS[t]);
  for (const key of ["surface", "displace", "cascades", "mirror", "clouds", "particles", "foliage"]) {
    for (let i = 1; i < order.length; i++) assert.ok(Number(order[i][key]) >= Number(order[i - 1][key]), `${key} grows with the tier`);
  }
  for (const key of ["ssao", "gi", "godRays", "contactHardening"]) {
    for (const tier of VOYAGE_TIER_ORDER) assert.equal(!!VOYAGE_TIERS[tier][key], tier === "cinematic", `${key} only on Cinematic`);
  }
  assert.equal(VOYAGE_TIERS.cinematic.mirror > 0, true);
  assert.equal(VOYAGE_TIERS.medium.mirror, 0, "Balanced keeps 60 fps: no mirror");
});

test("Cinematic, filmed for 30 fps, steps down only when it misses 30", () => {
  assert.equal(TIER_FRAME_MS.cinematic > 30, true);
  assert.equal(noteFrameTimes("cinematic", new Array(120).fill(30)), "cinematic", "a steady 33 fps holds");
  assert.equal(noteFrameTimes("cinematic", new Array(120).fill(45)), "high", "22 fps steps down");
  assert.equal(noteFrameTimes("medium", new Array(120).fill(30)), "low", "Balanced still wants 50+");
});

test("the voyage scene applies the feel after the aim and keeps the camera above the water", () => {
  const src = readFileSync(new URL("../src/engine/voyage/voyage-scene.ts", import.meta.url), "utf8");
  const feelAt = src.indexOf("cameraFeel(t,");
  const floor = src.indexOf("waterHeight(this.sea, a.x, a.z, time)");
  const aim = src.indexOf("this.camera.setTarget(b)");
  const roll = src.indexOf("this.camera.rotation.z = feel.roll");
  assert.ok(feelAt > 0 && feelAt < floor && floor < aim && aim < roll, "feel, then the water floor, then the aim, then the turns");
});
