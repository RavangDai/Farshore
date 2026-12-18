import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { VOYAGE_BEATS, VOYAGE_DURATION, VOYAGE_LAYOUT, VOYAGE_SHIP, VOYAGE_WEATHER, lightningAt, sunDirection, voyageCaptions, voyageCues, voyageShot } from "../src/lib/story/voyage.ts";
import { REVELATIONS } from "../src/lib/lore/chronicle.ts";
import { ISLAND_MARKS, STONE_COLOURS, STORY_ORDER, lanternPoint, shipMarks } from "../src/systems/ship/voyage-marks.ts";
import { SAILS, STORY_SAIL } from "../src/systems/ship/ship.ts";
import { swell, swellPeak } from "../src/engine/world/environment/swell.ts";
import { trials } from "../src/lib/arcade/arcade.ts";
import { TRIAL_LOOKS } from "../src/lib/cinema/scenes.ts";
import { soundNames } from "../src/lib/audio/sounds.ts";

const root = path.resolve(import.meta.dirname, "..");
const ids = trials.map(t => t.id);
const samples = Array.from({ length: Math.round(VOYAGE_DURATION / 0.02) + 1 }, (_, i) => Math.min(VOYAGE_DURATION, i * 0.02));

test("the camera never enters the hull, the mast or the sail, and stays well above the roughest sea", () => {
  const { length: L, beam: B, deck: D } = VOYAGE_SHIP;
  const roughest = Math.max(...Object.values(VOYAGE_WEATHER).map(w => w.storm));
  for (const t of samples) {
    const [x, y, z] = voyageShot(t, true).camera.pos;
    const inHull = Math.abs(x) < B / 2 + 0.6 && z > -L / 2 - 1.5 && z < L / 2 + 1.6 && y < D + 3.2;
    const inSail = Math.abs(x) < B * 1.1 + 0.5 && Math.abs(z - 0.85) < 1.4 && y < D + 9.5;
    assert.ok(!inHull && !inSail, `inside the ship at t=${t.toFixed(2)} (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`);
    assert.ok(y > swellPeak(roughest) + 1.5, `the sea would wash over the lens at t=${t.toFixed(2)}`);
  }
});

test("the reveal looks past the sail on the port side, so the island ahead is never behind the cloth", () => {
  for (const t of samples.filter(t => t >= VOYAGE_BEATS.reveal)) {
    const { pos, target } = voyageShot(t, true).camera;
    // Where the line of sight crosses the sail's plane (z = 0.85), it must be clear of its width.
    const u = (0.85 - pos[2]) / (target[2] - pos[2]);
    if (u <= 0 || u >= 1) continue;
    const x = pos[0] + (target[0] - pos[0]) * u;
    assert.ok(Math.abs(x) > VOYAGE_SHIP.beam * 1.05 + 0.3, `the sail blocks the view at t=${t.toFixed(2)} (x=${x.toFixed(2)})`);
  }
});

test("the close shot frames the prow lantern, where the stone lights", () => {
  const lantern = lanternPoint(VOYAGE_SHIP.length, VOYAGE_SHIP.deck);
  const { target } = voyageShot(VOYAGE_BEATS.ignite, true).camera;
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(target[i] - lantern[i]) < 0.25, `the lantern is off frame on axis ${i}`);
});

test("the beats: the stone catches only when it was won, the needle swings once, the film fades out at the end", () => {
  let needle = 0;
  for (const t of samples) {
    const won = voyageShot(t, true), lost = voyageShot(t, false);
    assert.equal(lost.stone, 0);
    if (t < VOYAGE_BEATS.ignite) assert.equal(won.stone, 0);
    if (t > VOYAGE_BEATS.ignite + 0.6) assert.ok(won.stone > 0.99);
    assert.ok(won.needle >= needle - 1e-9, "the needle never swings back");
    needle = won.needle;
    if (t < VOYAGE_BEATS.fade[0]) assert.equal(won.fade, 0);
    assert.ok(won.shipZ >= 0 && won.shipZ <= VOYAGE_SHIP.speed * VOYAGE_DURATION + 1e-9);
  }
  assert.equal(needle, 1);
  assert.equal(voyageShot(VOYAGE_DURATION, true).fade, 1);
});

test("every route has its weather, and the island ahead still shows through the fog", () => {
  const hex = /^#[0-9a-f]{6}$/i;
  const distance = Math.hypot(VOYAGE_LAYOUT.to[0], VOYAGE_LAYOUT.to[1] - VOYAGE_SHIP.speed * VOYAGE_DURATION);
  const labels = new Set();
  for (const id of ids) {
    const w = VOYAGE_WEATHER[id];
    assert.ok(w, `${id} has weather`);
    labels.add(w.label);
    for (const c of [...w.sky, w.cloudColour, w.haze, w.sun.colour, w.ambient.sky, w.ambient.ground, w.sea, ...(w.lightning ? [w.lightning.colour] : [])]) assert.match(c, hex, `${id}: ${c}`);
    for (const v of [w.clouds, w.storm, w.wind, w.rain]) assert.ok(v >= 0 && v <= 1, `${id}: ${v} is outside 0-1`);
    assert.ok(w.sun.elevation > 0 && w.sun.elevation < 90 && w.sun.intensity > 0, `${id}: the sun`);
    assert.ok(w.exposure >= 0.5 && w.exposure <= 2, `${id}: exposure`);
    assert.ok(Math.exp(-((distance * w.fog) ** 2)) >= 0.2, `${id}: the fog hides the island ahead`);
    if (w.lightning) for (const at of w.lightning.at) assert.ok(at > 0 && at < VOYAGE_DURATION - 0.3, `${id}: a strike at ${at}`);
    const [x, y, z] = sunDirection(w);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-9 && y > 0);
  }
  assert.equal(labels.size, ids.length, "no two routes share their weather");
});

test("lightning flashes twice at each strike and is dark between", () => {
  const storm = VOYAGE_WEATHER.scylla, calm = VOYAGE_WEATHER.lotus;
  assert.equal(lightningAt(calm, 3), 0);
  const at = storm.lightning.at[0];
  assert.ok(lightningAt(storm, at) > 0.99);
  assert.ok(lightningAt(storm, at + 0.14) >= 0.7 - 1e-9);
  assert.ok(lightningAt(storm, at + 1) < 0.01);
  assert.equal(lightningAt(storm, at - 0.01), 0);
});

test("captions: the trial cleared, the stone and its revelation, then the trial ahead, in order and inside the film", () => {
  for (const [i, from] of ids.entries()) {
    const withStone = voyageCaptions({ id: from, number: i + 1, title: trials[i].title }, { number: 1, title: "Next", kind: "Kind" }, 3);
    assert.equal(withStone.length, 3);
    assert.equal(withStone[1].line, REVELATIONS[from]);
    assert.ok(withStone[1].story);
    assert.match(withStone[1].eyebrow, /3 of 8/);
    for (let k = 0; k < withStone.length; k++) {
      const c = withStone[k];
      assert.ok(c.from >= 0 && c.to <= VOYAGE_DURATION && c.from < c.to);
      if (k) assert.ok(c.from >= withStone[k - 1].to, "captions never overlap");
    }
    const without = voyageCaptions({ id: from, number: i + 1, title: trials[i].title }, { number: 1, title: "Next", kind: "Kind" }, 0);
    assert.equal(without.length, 2);
    assert.ok(!without.some(c => c.story));
  }
});

test("every island reveals something, short enough for a caption", () => {
  for (const id of ids) {
    assert.ok(REVELATIONS[id] && REVELATIONS[id].length <= 140, `${id}: ${REVELATIONS[id]}`);
  }
});

test("cues: real sounds, in order, inside the film; the stone rings only when won, and a storm brings thunder", () => {
  for (const id of ids) {
    for (const stone of [true, false]) {
      const cues = voyageCues(id, stone);
      for (let i = 0; i < cues.length; i++) {
        assert.ok(soundNames.includes(cues[i].sound), cues[i].sound);
        assert.ok(cues[i].t >= 0 && cues[i].t < VOYAGE_DURATION);
        if (i) assert.ok(cues[i].t >= cues[i - 1].t);
      }
      assert.equal(cues.some(c => c.sound === "relic"), stone);
      assert.equal(cues.some(c => c.sound === "thunder"), !!VOYAGE_WEATHER[id].lightning);
      assert.equal(cues.some(c => c.sound === "rain"), VOYAGE_WEATHER[id].rain > 0);
    }
  }
});

test("the ship's marks: each island leaves one, the stones go in story order, a fresh voyage has none", () => {
  assert.deepEqual(STORY_ORDER, ids, "story order is the trial registry's order");
  const none = shipMarks([]);
  assert.deepEqual(none.stones, []);
  assert.ok(Object.entries(none).every(([k, v]) => k === "stones" || v === false));
  const all = shipMarks([...ids].reverse());
  assert.deepEqual(all.stones, ids);
  assert.ok(Object.entries(all).every(([k, v]) => k === "stones" || v === true));
  const marks = ids.map(id => ISLAND_MARKS[id].mark).filter(Boolean);
  assert.equal(new Set(marks).size, marks.length, "no two islands leave the same mark");
  const some = shipMarks(["cyclops", "scylla"]);
  assert.ok(some.scars && some.crackedRail && !some.petals && !some.coral);
  assert.deepEqual(some.stones, ["cyclops", "scylla"]);
});

test("each stone glows its trial's accent, and Kael's sail is never sold in the shipyard", () => {
  for (const id of ids) assert.equal(STONE_COLOURS[id].toLowerCase(), TRIAL_LOOKS[id].accent.toLowerCase(), id);
  assert.equal(STORY_SAIL.emblem, "compass");
  assert.ok(Object.values(SAILS).every(s => s.emblem !== "compass"));
});

test("the ship rides the same swell the sea draws, and the Prologue storm shares it", async () => {
  const storm = await import("../src/campaign/prologue/storm.ts").catch(() => null);
  if (storm) assert.equal(storm.swell, swell);
  for (let i = 0; i < 200; i++) {
    const s = (i % 11) / 10;
    assert.ok(Math.abs(swell(i * 3.1, i * -1.7, i * 0.37, s)) <= swellPeak(s) + 1e-9);
  }
});

// The voyage's code must never pull in the physics engine, a model loader or an
// open-world asset: the arcade edition ships none of them.
function valueImports(source) {
  const out = [];
  for (const m of source.matchAll(/^\s*(?:import|export)\s+(?!type\s)([\s\S]*?)\sfrom\s+["']([^"']+)["']/gm)) out.push(m[2]);
  for (const m of source.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) out.push(m[1]);
  return out;
}
function resolve(from, spec) {
  const base = path.resolve(path.dirname(from), spec);
  for (const p of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) if (existsSync(p) && p.match(/\.(ts|tsx)$/)) return p;
  return null;
}

test("the voyage loads no physics engine, no model loader and no open-world asset", () => {
  const start = path.join(root, "src/engine/voyage/voyage-scene.ts");
  const seen = new Set(), packages = new Set(), queue = [start];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /["'`]\/assets\//, `${path.relative(root, file)} names an asset path`);
    for (const spec of valueImports(source)) {
      if (spec.startsWith(".")) {
        const next = resolve(file, spec);
        assert.ok(next, `${path.relative(root, file)} imports ${spec}, which does not resolve`);
        queue.push(next);
      } else packages.add(spec);
    }
  }
  const files = [...seen].map(f => path.relative(root, f).replaceAll("\\", "/"));
  assert.ok(!files.some(f => f.endsWith("physics-manager.ts")), "the physics manager is in the voyage's graph");
  for (const p of packages) assert.doesNotMatch(p, /havok|loaders|recast/i, `the voyage imports ${p}`);
  assert.ok(files.includes("src/world/regions/ithaca/ship-model.ts"), "the voyage sails the shared ship model");
});

test("the arcade loads the voyage only on demand", () => {
  const film = readFileSync(path.join(root, "src/components/menu/voyage-film.tsx"), "utf8");
  assert.ok(!valueImports(film).some(s => s.includes("engine/voyage")), "voyage-film imports the scene statically");
  assert.match(film, /import\("\.\.\/\.\.\/engine\/voyage\/voyage-scene"\)/);
  const app = readFileSync(path.join(root, "src/ArcadeApp.tsx"), "utf8");
  assert.ok(!valueImports(app).some(s => s.includes("engine/")), "ArcadeApp imports engine code statically");
});
