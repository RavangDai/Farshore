import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { PROW, VOYAGE_BEATS, VOYAGE_DURATION, VOYAGE_LAYOUT, VOYAGE_SHIP, VOYAGE_SHOTS, VOYAGE_WEATHER, WORDS, lightningAt, routeWeather, sunDirection, voyageActionTime, voyageCaptions, voyageCues, voyageDuration, voyageNarration, voyageRoute, voyageShot, voyageTimelineTime, wordsLight, wordsReach, crossingScript } from "../src/lib/story/voyage.ts";
import { FARSHORE, deckHeightAt, halfWidthAt } from "../src/systems/ship/farshore-layout.ts";
import { kaelAt, rowerSeat } from "../src/lib/story/voyage-deck.ts";
import { crossingDirection } from "../src/lib/story/crossing-direction.ts";
import { typeset } from "../src/lib/story/cinema.ts";
import { crossingLines } from "../src/lib/story/crossing.ts";
import { GALE_WAVES, WAVES, seaState } from "../src/engine/voyage/ocean/gerstner.ts";
import { VOYAGE_CHARACTERS } from "../src/lib/story/voyage-assets.ts";
import { REVELATIONS } from "../src/lib/lore/chronicle.ts";
import { ISLAND_MARKS, STONE_COLOURS, STORY_ORDER, shipMarks } from "../src/systems/ship/voyage-marks.ts";
import { SAILS, STORY_SAIL } from "../src/systems/ship/ship.ts";
import { swell, swellPeak } from "../src/engine/world/environment/swell.ts";
import { trials } from "../src/lib/arcade/arcade.ts";
import { TRIAL_LOOKS } from "../src/lib/cinema/scenes.ts";
import { soundNames } from "../src/lib/audio/sounds.ts";

const root = path.resolve(import.meta.dirname, "..");
const ids = trials.map(t => t.id);
const samples = to => Array.from({ length: Math.round(voyageDuration(to) / 0.02) + 1 }, (_, i) => Math.min(voyageDuration(to), i * 0.02));

// ---------------------------------------------------------------- cameras --
// The film works on deck (the lantern close-up, over Kael's shoulder, down the gangway), so the cameras are
// checked against the ship's real solids, every route, every frame: the hull below the deck, the bulwark,
// the mast, the sail's cloth, Kael and the rowers; off her side, the route's own sea.

const routes = STORY_ORDER.slice(1).map(to => voyageRoute(to));
const SAIL = FARSHORE.sail, MAST = FARSHORE.mast;
// The letterboxed frame (2.0 : 1 inside the bars) and its half-angles for a vertical fov.
const halfAngles = fov => { const v = (fov / 2) * 0.88; return [Math.atan(Math.tan(v) * 2.0), v]; };
function inFrame(cam, point, margin = 0.92) {
  const f = norm(sub(cam.target, cam.pos)), r = norm([f[2], 0, -f[0]]), u = cross(f, r);
  const d = sub(point, cam.pos), z = dot(d, f);
  if (z <= 0) return false;
  const [h, v] = halfAngles(cam.fov);
  return Math.abs(Math.atan2(dot(d, r), z)) < h * margin && Math.abs(Math.atan2(dot(d, u), z)) < v * margin;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Distance from p to the segment a-b. */
function segDist(p, a, b) {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return Math.hypot(...sub(p, [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]));
}
/** The sea's typical crest for a storm level: 1.5 x the summed waves' RMS height. */
const crest = (storm, waves) => { const s = seaState(storm, 1, waves); let e = 0; for (const a of s.a) e += a * a / 2; return 1.5 * Math.sqrt(e); };

test("every camera stays out of the hull, the bulwark, the mast, the sail, Kael and the rowers, and above the route's sea", () => {
  for (const r of routes) {
    const storm = routeWeather(r.to).storm;
    for (const t of samples(r.to)) {
      const cam = voyageShot(t, true, r).camera, [x, y, z] = cam.pos;
      const at = `${r.to} t=${t.toFixed(2)} (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`;
      const half = Math.abs(z) < FARSHORE.length / 2 ? halfWidthAt(z, Math.min(y, FARSHORE.deck)) : 0;
      const aboard = half > 0 && Math.abs(x) < half;
      if (aboard) {
        assert.ok(y > deckHeightAt(x, z) + 0.9, `below head height on deck at ${at}`);
        if (y < deckHeightAt(x, z) + FARSHORE.bulwark + 0.1) assert.ok(half - Math.abs(x) > 0.25, `in the bulwark at ${at}`);
      } else {
        assert.ok(y > crest(storm, r.to === "aeolus" ? GALE_WAVES : WAVES) + 0.35, `the route's sea washes the lens at ${at}`);
      }
      if (y < FARSHORE.deck + MAST.height) assert.ok(Math.hypot(x, z - MAST.z) > MAST.radius + 0.25, `in the mast at ${at}`);
      // The cloth hangs from the yard and bellies forward up to ~0.9 m.
      const inCloth = z > SAIL.z - 0.3 && z < SAIL.z + 1.2 && Math.abs(x) < SAIL.halfTop + 0.3 && y > FARSHORE.deck + SAIL.foot - 0.3 && y < FARSHORE.deck + SAIL.top + 0.3;
      assert.ok(!inCloth, `in the sail at ${at}`);
      const k = kaelAt(voyageActionTime(t, r.to), r.side);
      assert.ok(segDist(cam.pos, [k.x, k.y + 0.2, k.z], [k.x, k.y + 1.62, k.z]) > 0.42, `inside Kael at ${at}`);
      for (const side of [-1, 1]) for (let i = 0; i < FARSHORE.oars.count; i++) {
        const seat = rowerSeat(i, side), head = [seat[0], seat[1] + 0.85, seat[2]];
        assert.ok(Math.hypot(...sub(cam.pos, head)) > 0.45, `in a rower's head at ${at}`);
      }
    }
  }
});

test("the close shot holds Kael's face and the lantern with its stone ring as the stone catches", () => {
  // The foot of the lantern's glass, where the flame burns (its tall cage may run off the top of the frame).
  const lantern = [FARSHORE.lantern.x, FARSHORE.lantern.y + 0.05, FARSHORE.lantern.z];
  const ring = [FARSHORE.lantern.x, FARSHORE.lantern.y - FARSHORE.stoneRing.drop, FARSHORE.lantern.z];
  for (const r of routes) {
    // In film time: a scripted crossing slows the action round the beat, not the shot.
    const ignite = voyageTimelineTime(r.to, VOYAGE_BEATS.ignite);
    for (const t of [ignite - 0.4, ignite, ignite + 1]) {
      const cam = voyageShot(t, true, r).camera;
      for (const [name, p] of [["his face", PROW.face], ["the lantern", lantern], ["the ring", ring]]) assert.ok(inFrame(cam, p), `${r.to} t=${t}: ${name} is off frame`);
      // Shot from port: from starboard the lantern would stand between the camera and his face.
      assert.ok(cam.pos[0] < PROW.face[0], `${r.to}: the close shot is not on his port side`);
    }
  }
});

test("the Wayglass routes frame the glass clear of Kael and the lantern while the needle turns", () => {
  const head = [PROW.face[0], PROW.face[1] + 0.02, PROW.face[2] - 0.1];
  for (const r of routes) {
    const { action } = crossingDirection(r.to);
    if (action !== "medallion" && action !== "survey") continue;
    for (let t = VOYAGE_BEATS.needle[0] - 0.4; t <= VOYAGE_BEATS.needle[1]; t += 0.1) {
      const cam = voyageShot(t, true, r).camera;
      assert.ok(inFrame(cam, PROW.wayglass, 0.8), `${r.to} t=${t.toFixed(1)}: the glass is off frame`);
      assert.ok(segDist(head, cam.pos, PROW.wayglass) > 0.13, `${r.to} t=${t.toFixed(1)}: his head is in front of the glass`);
      const lantern = [FARSHORE.lantern.x, FARSHORE.lantern.y + 0.2, FARSHORE.lantern.z];
      assert.ok(segDist(lantern, cam.pos, PROW.wayglass) > 0.3, `${r.to} t=${t.toFixed(1)}: the lantern is in front of the glass`);
    }
  }
});

test("the reveal never looks through the sail, and the island ahead is in frame when its title comes up", () => {
  for (const r of routes) {
    for (const t of samples(r.to).filter(t => t >= (crossingScript(r.to)?.shots.at(-1).from ?? VOYAGE_SHOTS[4].from))) {
      const { pos, target } = voyageShot(t, true, r).camera;
      for (const plane of [SAIL.z, SAIL.z + 0.9]) {
        const u = (plane - pos[2]) / (target[2] - pos[2]);
        if (!(u > 0 && u < 1)) continue;
        const x = pos[0] + (target[0] - pos[0]) * u, y = pos[1] + (target[1] - pos[1]) * u;
        const clear = Math.abs(x) > SAIL.halfTop + 0.3 || y < FARSHORE.deck + SAIL.foot - 0.1 || y > FARSHORE.deck + SAIL.top + 0.3;
        assert.ok(clear, `${r.to} t=${t.toFixed(2)}: the sail blocks the view (x=${x.toFixed(2)}, y=${y.toFixed(2)})`);
      }
    }
    for (const t of [VOYAGE_BEATS.reveal + 0.3, VOYAGE_BEATS.fade[0]].map(t => voyageTimelineTime(r.to, t))) {
      const shot = voyageShot(t, true, r), cam = shot.camera;
      const island = [r.toIsland[0], 20, r.toIsland[1] - shot.shipZ];
      assert.ok(inFrame(cam, island), `${r.to} t=${t}: the island ahead is off frame`);
    }
  }
});

test("each route films its own way: the side, the variants, and seven different skies in story order", () => {
  const skies = routes.map(r => routeWeather(r.to).label);
  assert.deepEqual(skies, ["Violet dusk", "Cold Gale front", "Clear windy daylight", "Crimson sunset", "Moonlit mist", "Driftwreck Crossing moonlight", "Green-white supernatural storm"]);
  assert.ok(new Set(routes.map(r => `${r.side}${r.variant}`)).size >= 5, "the routes repeat each other's framing");
  assert.equal(new Set(routes.map(r => crossingDirection(r.to).action)).size, routes.length);
  assert.ok(routeWeather("aeolus").storm > 0.65);
  assert.ok(routeWeather("calypso").stars && routeWeather("calypso").mist > 0.75);
});

test("the beats: the stone catches only when it was won, the needle swings once, the film fades out at the end", () => {
  let needle = 0;
  for (const t of samples("cyclops")) {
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

test("the words of every crossing stay up long enough to read, and take turns", () => {
  for (let n = 1; n < STORY_ORDER.length; n++) {
    const from = STORY_ORDER[n - 1], to = STORY_ORDER[n];
    const captions = voyageCaptions({ id: from, number: n, title: "Astern" }, { number: n + 1, title: "Ahead", kind: "Kind" }, n, to);
    const story = captions.find(c => c.story), told = voyageNarration(to);
    // Subtitles for grown readers run at about 20 characters a second.
    const pace = (text, a, b) => text.length / (b - a);
    assert.ok(pace(crossingLines[to], ...told) <= 21, `${to}: the narrator, ${pace(crossingLines[to], ...told).toFixed(1)} a second`);
    assert.ok(pace(story.line, story.from, story.to) <= 21, `${to}: the stone, ${pace(story.line, story.from, story.to).toFixed(1)} a second`);
    for (const c of captions) assert.ok(c.to <= told[0] || c.from >= told[1], `${to}: "${c.eyebrow}" over the narrator`);
    // Only the island ahead is a title.
    assert.deepEqual(captions.map(c => !c.chapter && !c.story), [false, false, true]);
  }
});

test("the words come up and go on the film's clock, and the last ones stay for its fade", () => {
  const [from, to, end] = [3, 7, 18];
  assert.equal(wordsLight(from, from, to, end), 0);
  assert.equal(wordsLight(5, from, to, end), 1);
  assert.equal(wordsLight(to, from, to, end), 0);
  assert.equal(wordsLight(to + 0.1, from, to, end), 0);
  assert.equal(wordsLight(from - 0.1, from, to, end), 0);
  assert.equal(wordsLight(end, 15, end, end), 1);
  for (let t = from; t < to; t += 1 / 60) assert.ok(Math.abs(wordsLight(t + 1 / 60, from, to, end) - wordsLight(t, from, to, end)) < 0.08, `jumps at ${t}`);
  assert.equal(wordsReach(from, from), 0);
  assert.equal(wordsReach(from + WORDS.reach, from), 1);
});

test("the film sets its words with real quotation marks", () => {
  assert.equal(typeset(`"The world was not broken," said Kael's crew. "It was locked."`), "\u201cThe world was not broken,\u201d said Kael\u2019s crew. \u201cIt was locked.\u201d");
  for (const id of ids) assert.doesNotMatch(typeset(REVELATIONS[id] + crossingLines[id]), /["']/);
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
        assert.ok(cues[i].t >= 0 && cues[i].t < voyageDuration(id));
        if (i) assert.ok(cues[i].t >= cues[i - 1].t);
      }
      assert.equal(cues.some(c => c.sound === "relic"), stone);
      // A crossing sails under the sky of the island it leaves.
      assert.equal(cues.some(c => c.sound === "thunder"), !!routeWeather(id).lightning);
      assert.equal(cues.some(c => c.sound === "rain"), routeWeather(id).rain > 0);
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

// The voyage's code must never pull in the physics engine, the navigation mesh or an open-world asset:
// the arcade edition ships none of them. It loads its own files (the ship's and the islands' textures,
// the cargo and rock scans) and the rigged characters the arcade keeps, through the glTF loader only.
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

test("the voyage loads no physics engine, no navigation mesh and no open-world asset, only its own files", () => {
  const start = path.join(root, "src/engine/voyage/voyage-scene.ts");
  const seen = new Set(), packages = new Set(), queue = [start];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const m of source.matchAll(/["'`](\/assets\/[^"'`$]*)/g)) {
      assert.match(m[1], /^\/assets\/(voyage|characters|animations)(\/|$)/, `${path.relative(root, file)} names ${m[1]}`);
    }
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
  for (const p of packages) assert.doesNotMatch(p, /havok|recast|physics/i, `the voyage imports ${p}`);
  for (const p of packages) if (/loaders/.test(p)) assert.match(p, /glTF/, `the voyage imports ${p}`);
  assert.ok(files.includes("src/engine/ships/farshore-ship.ts"), "the voyage sails the code-built Farshore");
  // Every character it loads stays in the arcade image (the Dockerfile's keep-list).
  const docker = readFileSync(path.join(root, "Dockerfile"), "utf8");
  const kept = [...docker.matchAll(/! -name (\S+)/g)].map(m => m[1]);
  for (const url of VOYAGE_CHARACTERS) assert.ok(kept.includes(path.basename(url)), `${url} is dropped from the arcade image`);
  assert.doesNotMatch(docker, /rm -rf[^\n]*voyage/, "the arcade image drops the voyage's files");
});

test("the arcade loads the voyage only on demand", () => {
  const film = readFileSync(path.join(root, "src/components/menu/voyage-film.tsx"), "utf8");
  assert.ok(!valueImports(film).some(s => s.includes("engine/voyage")), "voyage-film imports the scene statically");
  assert.match(film, /import\("\.\.\/\.\.\/engine\/voyage\/voyage-scene"\)/);
  const app = readFileSync(path.join(root, "src/ArcadeApp.tsx"), "utf8");
  assert.ok(!valueImports(app).some(s => s.includes("engine/")), "ArcadeApp imports engine code statically");
});
