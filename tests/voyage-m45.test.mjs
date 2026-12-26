// The M4.5 voyage's pure parts: the sea's waves and grid, the ship's lines and the stone ring, Kael's walk
// and the crew's oars, the islands' ground, the quality tiers, the voyage's own files, and the route from
// one island to the next. The browser checks (screenshots, frame times) are in docs/M45-VOYAGE.md.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { GALE_CHOP, GALE_WAVES, WAVES, chopGLSL, floatShip, pitchAt, sampleWaves, seaState, waterHeight, waveGLSL } from "../src/engine/voyage/ocean/gerstner.ts";
import { surfAnchors } from "../src/engine/voyage/ocean/surf.ts";
import { radialGridData } from "../src/engine/voyage/ocean/grid.ts";
import { FARSHORE, deckHeightAt, halfWidthAt, ringTurn, stoneSocket } from "../src/systems/ship/farshore-layout.ts";
import { DRIVE, WALK_LENGTH, catchesBetween, handleAt, kaelAt, kaelSteps, oarAt, rowerLean, rowerSeat, strokePhase } from "../src/lib/story/voyage-deck.ts";
import { GROUND_MEAN, GROUND_SETS, groundTint } from "../src/engine/voyage/islands/ground-tint.ts";
import { PROFILES, heightAt, shoreAt, terrainHeight } from "../src/engine/voyage/islands/shapes.ts";
import { VOYAGE_TIERS, VOYAGE_TIER_ORDER, noteFrameTimes, voyageTier } from "../src/lib/story/voyage-quality.ts";
import { CAST_ROOT, CAST_TEXTURES, GALE_CREW, GALE_HANDS_LOW, GALE_ROWERS_FAR, GALE_DECK, GALE_KAEL, KAEL_FAR, GALE_LAND, GALE_SHORE, GALE_SHORE_SIZE, ISLAND_GROUND, VOYAGE_CHARACTERS, VOYAGE_ROOT, voyageAssetUrls } from "../src/lib/story/voyage-assets.ts";
import { VESSALINE_URL } from "../src/engine/animation/assets.ts";
import { STORY_ORDER } from "../src/systems/ship/voyage-marks.ts";
import { newArcade, nextPendingTrial, trials } from "../src/lib/arcade/arcade.ts";
import { VOYAGE_BEATS, VOYAGE_DURATION, VOYAGE_SHIP, VOYAGE_SHOTS, crossingScript, voyageCaptions, voyageCues, voyageRoute, voyageSounds, voyageTimelineTime, voyageWarmupTimes } from "../src/lib/story/voyage.ts";
import { writeVertices } from "../src/engine/ships/write-vertices.ts";

const root = path.resolve(import.meta.dirname, "..");
const read = rel => readFileSync(path.join(root, rel), "utf8");

// ------------------------------------------------------------------ the sea --

test("the waves: bounded by their summed heights, mirrored routes mirror the sea, and the ship floats on it", () => {
  for (const storm of [0, 0.12, 0.5, 0.92, 1]) {
    const s = seaState(storm), m = seaState(storm, -1);
    const peak = s.a.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(peak - s.height * WAVES.reduce((a, w) => a + w.amp, 0)) < 1e-9);
    for (let i = 0; i < 300; i++) {
      const x = (i * 7.3) % 180 - 90, z = (i * 13.1) % 240 - 120, t = i * 0.173;
      const h = waterHeight(s, x, z, t);
      assert.ok(Math.abs(h) <= peak + 1e-9, `storm ${storm}: ${h} beyond the waves' sum`);
      let originX = x, originZ = z;
      for (let step = 0; step < 3; step++) {
        const [dx, , dz] = sampleWaves(s, originX, originZ, t);
        originX = x - dx;
        originZ = z - dz;
      }
      assert.equal(h, sampleWaves(s, originX, originZ, t)[1]);
      // The mirrored field at (-x, z) is the same water as the plain one at (x, z).
      assert.ok(Math.abs(sampleWaves(m, -x, z, t)[1] - sampleWaves(s, x, z, t)[1]) < 1e-9, "the mirror is not a mirror");
      assert.ok(Math.abs(sampleWaves(m, -x, z, t)[0] + sampleWaves(s, x, z, t)[0]) < 1e-9);
    }
    // Floating: she heaves with the water under her and never pitches or rolls past what a hull could.
    for (let i = 0; i < 60; i++) {
      const f = floatShip(s, 0, i * 3, i * 0.25, FARSHORE.length, FARSHORE.beam);
      assert.ok(Math.abs(f.heave) <= peak && Math.abs(f.pitch) < 0.3 && Math.abs(f.roll) < 0.35, `storm ${storm}: ${JSON.stringify(f)}`);
      assert.equal(pitchAt(s, i * 3, i * 0.25, FARSHORE.length, FARSHORE.beam), f.pitch);
    }
  }
  // A storm is rougher than a calm.
  assert.ok(seaState(0.92).height > 2.5 * seaState(0.12).height);
});

test("the Gale's wind sea runs higher and more broken than the shared swell, and the hull still rides it", () => {
  const storm = 0.78;
  const gale = seaState(storm, 1, GALE_WAVES), calm = seaState(storm);
  const rms = s => Math.sqrt(s.a.reduce((n, a) => n + a * a / 2, 0));
  const steepness = waves => waves.reduce((n, w) => n + w.amp * w.steep, 0) / waves.reduce((n, w) => n + w.amp, 0);
  assert.ok(steepness(GALE_WAVES) > 1.2 * steepness(WAVES), "the wind sea is steeper, its crests sharper");
  assert.ok(rms(gale) > 0.7 * rms(calm), "and it still runs high");
  assert.ok(GALE_WAVES.filter(w => w.length < 16).length >= 3, "short wind waves break the surface");
  assert.equal(new Set(GALE_WAVES.map(w => w.angle)).size, GALE_WAVES.length, "every train runs its own way");
  const peak = gale.a.reduce((a, b) => a + b, 0);
  for (let i = 0; i < 240; i++) {
    const t = i * 0.19, f = floatShip(gale, 0, i * 2.2, t, FARSHORE.length, FARSHORE.beam);
    assert.ok(Math.abs(f.heave) <= peak && Math.abs(f.pitch) < 0.3 && Math.abs(f.roll) < 0.35, JSON.stringify(f));
    assert.ok(Math.abs(waterHeight(gale, i % 60 - 30, i * 1.7, t)) <= peak + 1e-9);
  }
  // Both shaders come from the same table the hull floats on; the Gale's also reports how hard a crest pinches
  // (its foam) and fades the shortest waves out with distance, and its chop only bends the normal.
  const glsl = waveGLSL(GALE_WAVES, true);
  assert.equal((glsl.match(/fsWave\(/g) ?? []).length, GALE_WAVES.length * 1 + 1);
  assert.match(glsl, /float fsPinch\(/);
  assert.ok(!waveGLSL().includes("fsPinch"));
  assert.equal((chopGLSL().match(/\bsin\(|\bcos\(/g) ?? []).length > 0, true);
  assert.ok(GALE_CHOP.every(w => w.length < 8), "the chop is shorter than any wave that moves the ship");
});

test("the surf breaks on the coast that faces her: in the shallows, spaced apart, the spray thrown out to sea", () => {
  const field = new Uint8Array(readFileSync(path.join(root, "public", GALE_SHORE)));
  const route = voyageRoute("aeolus");
  const [x0, z0] = route.toIsland, facing = [0, VOYAGE_SHIP.speed * 8];
  const yaw = Math.atan2(facing[0] - x0, facing[1] - z0), cos = Math.cos(yaw), sin = Math.sin(yaw);
  const depth = (x, z) => {
    const fx = x - x0, fz = z - z0, i = Math.floor(((cos * fx - sin * fz) / 512 + 0.5) * GALE_SHORE_SIZE), j = Math.floor(((sin * fx + cos * fz) / 512 + 0.5) * GALE_SHORE_SIZE);
    return (field[j * GALE_SHORE_SIZE + i] / 255) * 92 - 12;
  };
  const anchors = surfAnchors(field, GALE_SHORE_SIZE, [x0, z0, cos, sin], facing, 12, 31);
  assert.deepEqual(surfAnchors(field, GALE_SHORE_SIZE, [x0, z0, cos, sin], facing, 12, 31), anchors, "the same every time");
  assert.ok(anchors.length >= 8 && anchors.length <= 12, `${anchors.length} places`);
  for (const [n, s] of anchors.entries()) {
    assert.ok(depth(s.x, s.z) > 0 && depth(s.x, s.z) < 6, `place ${n} is not just off the rock: ${depth(s.x, s.z)}`);
    assert.ok(depth(s.x + s.ox * 8, s.z + s.oz * 8) > depth(s.x, s.z), `place ${n} throws its spray inland`);
    assert.ok((s.x - x0) * (facing[0] - x0) + (s.z - z0) * (facing[1] - z0) > 0, `place ${n} is round the back`);
    assert.ok(anchors.every((o, m) => m === n || Math.hypot(o.x - s.x, o.z - s.z) >= 18), "spaced apart");
    assert.ok(s.period > 3 && s.phase >= 0 && s.phase < s.period);
  }
});

test("the sea's grid faces up everywhere (a downward grid is culled and the sea vanishes), and grows toward the horizon", () => {
  for (const tier of VOYAGE_TIER_ORDER) {
    const { segments, rings } = VOYAGE_TIERS[tier].ocean;
    const { positions: P } = radialGridData(segments, rings, 5200, 0.16);
    const last = Math.hypot(P[(1 + (rings - 1) * segments) * 3], P[(1 + (rings - 1) * segments) * 3 + 2]);
    assert.ok(Math.abs(last - 5200) < 1, `${tier}: the sea ends at ${last.toFixed(0)} m, not the horizon's 5200`);
  }
  const { positions: P, indices: I } = radialGridData(64, 40, 5200, 0.16);
  assert.equal(I.length, (64 + 64 * 39 * 2) * 3);
  for (let i = 0; i < I.length; i += 3) {
    const [a, b, c] = [I[i], I[i + 1], I[i + 2]].map(k => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]);
    // Babylon's convention (VertexData.ComputeNormals): the front face's normal is (c - a) x (b - a).
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ny = u[2] * v[0] - u[0] * v[2];
    assert.ok(ny > 0, `triangle ${i / 3} faces down`);
  }
  const ring = j => Math.hypot(P[(1 + j * 64) * 3], P[(1 + j * 64) * 3 + 2]);
  assert.ok(Math.abs(ring(0) - 0.16) < 1e-6 && Math.abs(ring(39) - 5200) / 5200 < 0.05, "the rings miss their first and last radius");
  for (let j = 1; j < 40; j++) assert.ok(ring(j) - ring(j - 1) >= ring(j - 1) - (j > 1 ? ring(j - 2) : 0) - 1e-9, "the rings do not widen outward");
});

// --------------------------------------------------- the ship and her crew --

test("every Veilstone's socket turns to Kael's right hand, within his reach from the prow", () => {
  const P = FARSHORE.prowStand, deck = FARSHORE.foredeck.deck;
  assert.equal(deckHeightAt(P.x, P.z), deck, "he stands on the foredeck");
  // Facing the bow (+z), his right shoulder is to starboard (+x).
  const shoulder = [P.x + 0.18, deck + 1.42, P.z];
  for (let k = 0; k < 8; k++) {
    const s = stoneSocket(k, ringTurn(k));
    const d = Math.hypot(s[0] - shoulder[0], s[1] - shoulder[1], s[2] - shoulder[2]);
    assert.ok(d < 0.6, `stone ${k}: ${d.toFixed(2)} m from his shoulder (an arm and a lean is ~0.6 m)`);
    // Every stone comes to the same place.
    const first = stoneSocket(0, ringTurn(0));
    assert.ok(Math.hypot(s[0] - first[0], s[1] - first[1], s[2] - first[2]) < 1e-9);
    // Unturned, the sockets ring the lantern at its radius, below its foot.
    const u = stoneSocket(k);
    assert.ok(Math.abs(Math.hypot(u[0] - FARSHORE.lantern.x, u[2] - FARSHORE.lantern.z) - FARSHORE.stoneRing.radius) < 1e-9);
    assert.ok(Math.abs(u[1] - (FARSHORE.lantern.y - FARSHORE.stoneRing.drop)) < 1e-9);
  }
});

test("Kael walks the deck: feet on the planks, a walker's speed, arriving at the prow facing the bow, a step per half stride", () => {
  for (const side of [1, -1]) {
    let lastZ = -Infinity;
    for (let t = 0; t <= VOYAGE_DURATION; t += 1 / 30) {
      const k = kaelAt(t, side);
      assert.ok(Math.abs(k.y - deckHeightAt(k.x, k.z)) < 1e-9, `t=${t.toFixed(2)}: his feet leave the deck`);
      assert.ok(Math.abs(k.x) < halfWidthAt(k.z, k.y) - 0.4, `t=${t.toFixed(2)}: in the bulwark`);
      assert.ok(k.speed >= 0 && k.speed < 1.7, `t=${t.toFixed(2)}: ${k.speed.toFixed(2)} m/s`);
      assert.ok(k.z >= lastZ - 1e-9, "he walks back");
      lastZ = k.z;
      for (const v of [k.reach, k.hold, k.brace]) assert.ok(v >= 0 && v <= 1);
      if (k.reach > 0.01 || k.hold > 0.01) assert.ok(k.speed === 0 && Math.abs(k.yaw) < 1e-9, `t=${t.toFixed(2)}: reading while walking or turned`);
    }
    const end = kaelAt(VOYAGE_DURATION, side);
    assert.ok(Math.hypot(end.x - FARSHORE.prowStand.x, end.z - FARSHORE.prowStand.z) < 1e-6, "he does not reach the prow");
  }
  // Footfalls every half cycle of the walk, only while walking.
  const steps = kaelSteps(0, VOYAGE_DURATION);
  assert.ok(Math.abs(steps.length - Math.floor((WALK_LENGTH / 1.346) * 2)) <= 1, `${steps.length} steps for ${WALK_LENGTH.toFixed(1)} m`);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] - steps[i - 1] > 0.25, "two steps too close (a moonwalk)");
});

test("the rowers reach their oars: the handle stays within a seated man's arms and lean all through the stroke", () => {
  for (const side of [1, -1]) {
    for (let k = 0; k < FARSHORE.oars.count; k++) {
      const seat = rowerSeat(k, side);
      assert.ok(Math.abs(seat[0]) < halfWidthAt(seat[2], FARSHORE.deck) - 0.5, `rower ${k} sits in the bulwark`);
      assert.ok(Math.abs(seat[0]) > 0.45, `rower ${k} blocks the gangway`);
      for (let p = 0; p < 1; p += 0.02) {
        const h = handleAt(k, side, oarAt(p)), lean = rowerLean(p);
        // Facing aft (-z), his shoulders lean toward the stern by `lean` from 0.55 m above the bench.
        const shoulders = [seat[0], seat[1] + 0.55 * Math.cos(lean), seat[2] - 0.55 * Math.sin(lean)];
        const d = Math.hypot(h[0] - shoulders[0], h[1] - shoulders[1], h[2] - shoulders[2]);
        assert.ok(d > 0.2 && d < 0.75, `rower ${k} side ${side} phase ${p.toFixed(2)}: the handle is ${d.toFixed(2)} m from his shoulders`);
      }
    }
  }
  // The stroke: the blade is in the water for the drive only; the catches come once a stroke.
  for (let p = 0; p < 1; p += 0.01) if (p > DRIVE + 0.01) assert.equal(oarAt(p).wet, 0);
  const period = 2.6, c = catchesBetween(0, VOYAGE_DURATION, period);
  for (let i = 1; i < c.length; i++) assert.ok(Math.abs(c[i] - c[i - 1] - period) < 1e-9);
  for (const t of c) assert.ok(strokePhase(t, period) < 0.06, "a catch out of phase with the oars");
});

// -------------------------------------------------------------- the islands --

test("the islands' ground: the coast drops away with no flat apron, and the height field matches the mesh's", () => {
  const shapes = [
    { radius: 108, height: 72, seed: 31, profile: PROFILES.plateau(0.9), ragged: 0.34 },
    { radius: 62, height: 150, seed: 51, profile: PROFILES.crag(), ragged: 0.38, roughness: 0.3 },
    { radius: 9, height: 64, seed: 7, profile: PROFILES.spire(), ragged: 0.3 },
  ];
  for (const t of shapes) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, n = (i * 0.37) % 1;
      // Continuous across the shore, under water just beyond it, down to the shelf.
      assert.ok(Math.abs(heightAt(t, 0.99999, a, n) - heightAt(t, 1.00001, a, n)) < 0.05, "a step at the shore");
      assert.ok(heightAt(t, 1.05, a, n) < -5 && heightAt(t, 1.3, a, n) <= -13.99, "the sea floor does not fall away");
      const R = shoreAt(t, a);
      assert.ok(terrainHeight(t, Math.sin(a) * R * 1.1, Math.cos(a) * R * 1.1) < 0, "dry land beyond the shore");
    }
    assert.ok(terrainHeight(t, 0, 0) > t.height * 0.4, "the summit is missing");
  }
  // A carve holds the ground under its limit (the Hollow's tunnel corridor), and nowhere else.
  const cut = { ...shapes[1], carve: (x, z) => (Math.abs(x) < 10 && z > 0 ? -3 : Infinity) };
  for (let z = 4; z < 60; z += 7) assert.ok(terrainHeight(cut, 0, z) <= -3);
  assert.equal(terrainHeight(cut, -30, 20), terrainHeight(shapes[1], -30, 20));
});

test("each ground set's mean albedo is what the tints divide by, re-measured from the files", async () => {
  const lin = c => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  for (const set of GROUND_SETS) {
    const { data, info } = await sharp(path.join(root, `public/assets/voyage/textures/${set}_albedo.webp`)).raw().toBuffer({ resolveWithObject: true });
    const sum = [0, 0, 0];
    for (let i = 0; i < data.length; i += info.channels) for (let c = 0; c < 3; c++) sum[c] += lin(data[i + c]);
    const n = data.length / info.channels;
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(sum[c] / n - GROUND_MEAN[set][c]) < 0.006, `${set}[${c}]: measured ${(sum[c] / n).toFixed(3)}, recorded ${GROUND_MEAN[set][c]}`);
    // A tint of the set's own mean colour leaves it as it is.
    const own = "#" + GROUND_MEAN[set].map(v => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)).toString(16).padStart(2, "0")).join("");
    for (const m of groundTint(set, own)) assert.ok(Math.abs(m - 1) < 0.04, `${set}: ${own} tints to ${m}`);
  }
});

// --------------------------------------------------------- tiers and files --

test("the quality tiers: each spends more than the last, a slow crossing steps down once, and nothing steps up by itself", () => {
  for (let i = 1; i < VOYAGE_TIER_ORDER.length; i++) {
    const a = VOYAGE_TIERS[VOYAGE_TIER_ORDER[i - 1]], b = VOYAGE_TIERS[VOYAGE_TIER_ORDER[i]];
    for (const key of ["dpr", "islands", "shadows", "rowers", "rain", "spray", "probe"]) assert.ok(b[key] >= a[key], `${VOYAGE_TIER_ORDER[i]}.${key}`);
    assert.ok(b.ocean.segments * b.ocean.rings > a.ocean.segments * a.ocean.rings);
  }
  assert.equal(voyageTier("cinematic"), "cinematic");
  assert.equal(voyageTier("balanced"), "medium");
  assert.equal(voyageTier("cinematic", "low"), "low", "a device that stepped down stays down");
  assert.equal(voyageTier("balanced", "high"), "medium", "the stored tier never raises the setting");
  assert.equal(voyageTier("cinematic", "junk"), "cinematic");
  const smooth = Array(120).fill(15), slow = Array(120).fill(24), spiky = [...Array(100).fill(14), ...Array(20).fill(40)];
  assert.equal(noteFrameTimes("high", smooth), "high");
  assert.equal(noteFrameTimes("high", slow), "medium");
  assert.equal(noteFrameTimes("high", spiky), "medium", "the slowest tenth counts");
  assert.equal(noteFrameTimes("low", slow), "low");
  assert.equal(noteFrameTimes("high", Array(30).fill(40)), "high", "too few frames to judge");
});

test("every file a crossing loads exists, is in the manifest with its size and hash, and is CC0 or the game's own", () => {
  const manifest = JSON.parse(read("public/assets/voyage/voyage-manifest.json"));
  const byUrl = new Map(manifest.assets.map(a => [a.url, a]));
  let total = 0;
  for (const a of manifest.assets) {
    assert.equal(a.licence, "CC0-1.0", `${a.url}: ${a.licence}`);
    const bytes = readFileSync(path.join(root, "public", a.url));
    assert.equal(bytes.length, a.bytes, `${a.url}: size`);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), a.sha256, `${a.url}: hash`);
    total += a.bytes;
  }
  assert.ok(total < 4 * 1024 * 1024, `the voyage's own files weigh ${(total / 1048576).toFixed(2)} MiB`);
  const gale = JSON.parse(read("public/assets/voyage/gale-manifest.json")).assets;
  assert.deepEqual(gale.map(a => a.url), [GALE_LAND, GALE_DECK, GALE_SHORE]);
  // Gale's people: the cast's own manifest (scripts/cast/pack.mjs).
  const cast = JSON.parse(read(`public${CAST_ROOT}/cast-manifest.json`)).assets;
  assert.deepEqual(cast.map(a => a.url).sort(), [GALE_KAEL, ...GALE_CREW, ...GALE_ROWERS_FAR, ...GALE_HANDS_LOW, ...CAST_TEXTURES, KAEL_FAR, VESSALINE_URL].sort(), "the crossing's people, Kael for the sea trials, and Vessaline for the glasshouse");
  for (const a of cast) assert.equal(a.licence, "CC0-1.0", `${a.url}: ${a.licence}`);
  for (const a of [...gale, ...cast]) {
    const bytes = readFileSync(path.join(root, "public", a.url));
    assert.equal(bytes.length, a.bytes, `${a.url}: size`);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), a.sha256, `${a.url}: hash`);
    if (a.url === GALE_SHORE) {
      assert.equal(bytes.length, GALE_SHORE_SIZE ** 2, "Gale coastline field size");
      const pixel = metres => Math.floor((metres / 512 + 0.5) * GALE_SHORE_SIZE);
      const at = (x, z) => bytes[pixel(z) * GALE_SHORE_SIZE + pixel(x)];
      assert.ok(at(-95, -7) < 33 && at(64, -36) < 33, "the headlands are inside the baked waterline");
      assert.ok(at(0, 211) > 175, "the navigable approach remains deep water");
    }
  }
  // The headland and deck under 4 MiB; with ten characters and their costumes, what any one tier downloads under 12 MiB.
  assert.ok(gale.reduce((n, a) => n + a.bytes, 0) < 4 * 1024 * 1024, "Gale's own scenery");
  const size = new Map([...gale, ...cast].map(a => [a.url, a.bytes]));
  for (const tier of VOYAGE_TIER_ORDER) {
    const bytes = voyageAssetUrls("cyclops", "aeolus", tier).reduce((n, url) => n + (size.get(url) ?? 0), 0);
    assert.ok(bytes < 12 * 1024 * 1024, `${tier}: Gale-specific files weigh ${(bytes / 1048576).toFixed(2)} MiB`);
  }
  const galeUrls = new Set([...gale, ...cast].map(a => a.url));
  for (let i = 1; i < STORY_ORDER.length; i++) {
    const to = STORY_ORDER[i];
    for (const url of VOYAGE_TIER_ORDER.flatMap(tier => voyageAssetUrls(STORY_ORDER[i - 1], to, tier))) {
      const astern = STORY_ORDER[i - 1] === "aeolus" && (url === GALE_LAND || url === GALE_SHORE);
      if (galeUrls.has(url)) assert.ok(to === "aeolus" || astern, `${url} should load only for Gale`);
      else if (url.startsWith(VOYAGE_ROOT)) assert.ok(byUrl.has(url), `${url} is not in the manifest`);
      else assert.ok(VOYAGE_CHARACTERS.includes(url));
      assert.ok(statSync(path.join(root, "public", url)).isFile(), `${url} is missing`);
    }
  }
  for (const sets of Object.values(ISLAND_GROUND)) for (const s of sets) assert.ok(GROUND_SETS.includes(s), s);
});

// --------------------------------------------------------------- the route --

test("Continue sails to the first trial still to clear, so an island won out of order is passed, and the film numbers both by the story", () => {
  const save = newArcade();
  assert.equal(nextPendingTrial(save.records), "lotus");
  // The Deepshepherd's Hollow won first (trials open in any order), then Hushbloom: the crossing is Hushbloom -> the Gale Reaches.
  save.records.cyclops.cleared = "cleared";
  save.records.lotus.cleared = "cleared";
  assert.equal(nextPendingTrial(save.records), "aeolus");
  const n = id => STORY_ORDER.indexOf(id) + 1;
  const caps = voyageCaptions({ id: "lotus", number: n("lotus"), title: "Hushbloom" }, { number: n("aeolus"), title: "Gale Reaches", kind: "Wind sailing" }, 2);
  assert.equal(caps[0].eyebrow, "Trial 1 cleared");
  assert.equal(caps.at(-1).eyebrow, "Trial 3 of 8");
  for (const t of trials) save.records[t.id].cleared = "assisted";
  assert.equal(nextPendingTrial(save.records), null);
  // The arcade shell asks the helper, so the menu, the preload and the crossing agree.
  const app = read("src/ArcadeApp.tsx");
  assert.match(app, /const nextId = nextPendingTrial\(save\.records\)/);
  assert.match(app, /onContinue=\{\(\) => \(finale \? navigate\("ending"\) : sailTo\(selected, nextTrial!\.id\)\)\}/);
});

// ------------------------------------------------------------ frame costs --

test("animated meshes write straight into their GPU buffers, nothing re-dirties a material every frame, and the foredeck's face looks aft", () => {
  // writeVertices: an updatable buffer is written directly; a static one falls back to updateVerticesData.
  const calls = [];
  const data = new Float32Array([1, 2, 3]);
  const mesh = updatable => ({
    getVertexBuffer: kind => ({ isUpdatable: () => updatable, updateDirectly: (d, offset) => calls.push(["direct", kind, d, offset]) }),
    updateVerticesData: (kind, d, updateExtends, makeItUnique) => calls.push(["update", kind, d, updateExtends, makeItUnique]),
  });
  writeVertices(mesh(true), "position", data);
  writeVertices(mesh(false), "normal", data);
  writeVertices({ getVertexBuffer: () => null, updateVerticesData: (kind) => calls.push(["update", kind]) }, "color", data);
  assert.deepEqual(calls.map(c => c.slice(0, 2)), [["direct", "position"], ["update", "normal"], ["update", "color"]]);
  assert.equal(calls[0][2], data);
  assert.equal(calls[0][3], 0);
  assert.deepEqual(calls[1].slice(3), [false, false]);
  // Every per-frame vertex animation goes through it (updateVerticesData marks the materials' attributes dirty,
  // so their defines were rebuilt every frame), and its buffers are made updatable.
  for (const [file, made] of [["src/engine/ships/sail-cloth.ts", /data\.applyToMesh\(mesh, true\)/], ["src/engine/voyage/ocean/spray.ts", /data\.applyToMesh\(this\.mesh, true\)/], ["src/engine/ships/farshore-ship.ts", /"farshore-sheets", scene, M\.rope, this\.root, false, true\)/], ["src/engine/voyage/islands/sky-ray.ts", /"skyray", scene, skin, null, false, true\)/]]) {
    const src = read(file);
    assert.doesNotMatch(src, /\.updateVerticesData\(/, file);
    assert.match(src, /writeVertices\(/, file);
    assert.match(src, made, file);
  }
  // The lit stone's glow changes in place: assigning emissiveIntensity or albedoColor marks the material dirty.
  const ship = read("src/engine/ships/farshore-ship.ts");
  const setStone = ship.slice(ship.indexOf("  setStoneLight("), ship.indexOf("\n  }\n", ship.indexOf("  setStoneLight(")));
  assert.match(setStone, /scaleToRef\(.*, m\.emissiveColor\);/);
  assert.match(setStone, /scaleToRef\(.*, m\.albedoColor\);/);
  assert.doesNotMatch(setStone, /m\.(emissiveIntensity|albedoColor|emissiveColor)\s*=/);
  // The foredeck's face looks aft (it was built facing the bow, culled from the main deck, and the sea showed through under the foredeck).
  assert.match(ship, /face\(C\.to, FARSHORE\.deck, C\.deck \+ 0\.06, 1\);/);
  assert.match(ship, /face\(F\.from, FARSHORE\.deck, F\.deck \+ 0\.05, -1\);/);
  // Scrolling textures never sit at offset 0 (an identity texture matrix compiles a different shader from the one the film uses).
  assert.match(read("src/engine/voyage/islands/islands.ts"), /tex\.uOffset = -0\.5 - t \* 0\.35;/);
  assert.match(read("src/engine/voyage/voyage-scene.ts"), /this\.veilTexture\.uOffset = 0\.001 \+ t \* 0\.004;/);
});

test("the build pre-rolls every shot and waits for the engine's shaders, then ends at t = 0", () => {
  const scene = read("src/engine/voyage/voyage-scene.ts");
  const start = scene.indexOf("const preRoll =");
  assert.ok(start > 0, "voyage-scene.ts has the pre-roll");
  const body = scene.slice(start, scene.indexOf("this.built = true;", start));
  assert.match(body, /const preRoll = voyageWarmupTimes\(opts.to\);/);
  assert.match(body, /for \(const at of preRoll\)/);
  // A first frame inside every shot, and the beats (ignite, the needle, the reveal's title, the fade).
  for (const route of ["cyclops", "aeolus"]) {
    const times = voyageWarmupTimes(route), script = crossingScript(route);
    // A scripted crossing has its own shots and beats.
    const shots = script
      ? script.shots.map((s, i) => ({ name: s.id, from: s.from, to: script.shots[i + 1]?.from ?? script.duration }))
      : VOYAGE_SHOTS;
    for (const shot of shots) assert.ok(times.some(t => t > shot.from && t < shot.to), `the pre-roll draws a frame inside the ${shot.name} shot`);
    const beats = script
      ? [voyageTimelineTime(route, VOYAGE_BEATS.ignite), ...script.bursts, script.captions.reveal[0], script.fade[0]]
      : [VOYAGE_BEATS.ignite, VOYAGE_BEATS.needle[0], VOYAGE_BEATS.reveal, VOYAGE_BEATS.fade[0]];
    for (const t of beats) assert.ok(times.some(time => Math.abs(time - t) < 0.65), `a pre-roll frame near ${t} s`);
    assert.equal(times.at(-1), 0);
  }
  // It ends on 0, and it waits on the engine, not only the
  // meshes (hot-swapped shaders report ready on the old program while the new one compiles).
  assert.match(body, /engine\.areAllEffectsReady\(\) && scene\.isReady\(\)/);
  assert.match(body, /if \(!this\.scene\) throw new Error\("disposed"\);/);
  assert.match(read("src/engine/voyage/crew.ts"), /swingCoat\(S, this\.coat, s, this\.windCloth \? t : 0\);/);
});

test("the film's sounds are rendered before its first frame: the result screen starts on them and the film waits for the rest", () => {
  // Every cue the film can play is in the set rendered ahead, with or without a new Veilstone.
  for (const to of ["cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"]) {
    for (const hasStone of [true, false]) {
      const ahead = new Set(voyageSounds(to, true));
      for (const cue of voyageCues(to, hasStone)) assert.ok(ahead.has(cue.sound), `${to}: "${cue.sound}" is rendered before the film`);
    }
    assert.equal(new Set(voyageSounds(to)).size, voyageSounds(to).length, "each sound once");
  }
  const film = read("src/components/menu/voyage-film.tsx");
  assert.match(film, /const sounds = live\.current\.onPrepare\?\.\(voyageSounds\(to, hasStone\)\);/);
  assert.match(film, /Promise\.all\(\[world\.ready, sounds\]\)/, "the first frame waits for the sounds");
  const app = read("src/ArcadeApp.tsx");
  assert.match(app, /onPrepare=\{names => audio\.current\?\.prepare\(names\)\}/);
  assert.match(app, /screen === "result" && nextId[^\n]*prepare\(voyageSounds\(nextId\)\)/, "the result screen renders the next crossing's sounds");
  const audio = read("src/lib/audio/voyage-audio.ts");
  assert.match(audio, /prepare\(names: SoundName\[\]\): Promise<void>/);
  // The plucked string's partials run by recurrence, not an exp and a sin per sample (it was the sail's 370 ms).
  const sounds = read("src/lib/audio/sounds.ts");
  const body = sounds.slice(sounds.indexOf("function string("), sounds.indexOf("/** Lyre and harp"));
  assert.doesNotMatch(body, /Math\.exp\(-i \* rate\) \* Math\.sin/);
  assert.match(body, /const next = c \* cur - r2 \* prev;/);
});

test("a slow build is not a stuck one: the film waits while its parts keep finishing", () => {
  const film = read("src/components/menu/voyage-film.tsx"), scene = read("src/engine/voyage/voyage-scene.ts");
  assert.match(film, /const LOAD_STALL = 20000, LOAD_LIMIT = 60000;/);
  assert.match(film, /onProgress: progress/);
  assert.match(film, /Math\.min\(LOAD_STALL, LOAD_LIMIT - \(performance\.now\(\) - started\)\)/);
  assert.ok(scene.split("opts.onProgress?.()").length - 1 >= 5, "the build reports after each of its parts");
});
