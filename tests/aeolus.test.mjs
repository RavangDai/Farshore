// Island of Aeolus: the 2.5D sailing run. The art it is built from, the shores
// the hull strikes, the helm and the sail, and the three winds.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGame, tickGame, gameAction } from "../src/lib/arcade/arcade-runtime.ts";
import { standardPlan } from "../src/lib/arcade/arcade.ts";
import { AEOLUS_ART, aeolusUrl, trialUrls } from "../src/lib/assets/manifest.ts";
import { SHORE_SHAPES, AEOLUS_SPRITE_SIZES } from "../src/lib/encounters/aeolus-shores.ts";
import { FIELD_H, HULL, LOOK_COUNT, REACH, SHIP_X, channelAtShip, gateHeadlands, gateTips, headlandRect, landEdge, struck, tipOf } from "../src/lib/encounters/aeolus-course.ts";
import { BUOY_CALM, FULL_SAIL, GUST_BOOST, WIND_WARN_MS, crosswindAt, goldenGustAt, nextWindGate } from "../src/lib/encounters/odyssey-games.ts";

const TIERS = ["easy", "normal", "hard"];
const game = (d = "normal", seed = 17) => createGame("aeolus", d, standardPlan("aeolus"), false, seed);
const ai = planId => ({ planId, focus: "balanced", source: "ai" });
/** A calm sea: no gates, no crosswinds due, no steady wind, nothing in the way. */
const calm = s => ({ ...s, gates: [], winds: [], crossClock: 1e9, nextGateAt: 1e9, gust: 0, gustClock: 1e9, invulnerable: 1e9 });
const run = (s, ms, step = 32) => { for (let t = 0; t < ms && !s.done; t += step) s = tickGame(s, step); return s; };
const png = url => {
  const b = readFileSync(new URL(`../public${url}`, import.meta.url));
  assert.equal(b.toString("ascii", 1, 4), "PNG", url);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b[25] };
};

test("the supplied sheets are cut into the eight named files, the sprites with their transparency", () => {
  assert.deepEqual(Object.values(AEOLUS_ART).sort(), ["aeolus.png", "buoy.png", "coastline-01.png", "coastline-02.png", "harbor.png", "island.png", "ocean.webp", "ship.png"]);
  for (const id of ["coastline-01", "coastline-02", "island", "harbor"]) {
    const p = png(aeolusUrl(id));
    assert.deepEqual([p.w, p.h], [SHORE_SHAPES[id].w, SHORE_SHAPES[id].h], `${id} is the size its traced outline was measured at`);
    assert.equal(p.colorType, 6, `${id} keeps its alpha`);
  }
  for (const id of ["ship", "buoy", "aeolus"]) {
    const p = png(aeolusUrl(id));
    assert.deepEqual([p.w, p.h], [AEOLUS_SPRITE_SIZES[id].w, AEOLUS_SPRITE_SIZES[id].h], id);
    assert.equal(p.colorType, 6, `${id} keeps its alpha`);
  }
  const sea = readFileSync(new URL(`../public${aeolusUrl("ocean")}`, import.meta.url));
  assert.equal(sea.toString("ascii", 8, 12), "WEBP");
  const urls = trialUrls("aeolus");
  for (const id of Object.keys(AEOLUS_ART)) assert.ok(urls.includes(aeolusUrl(id)), `the trial preloads ${id}`);
});

test("a headland's tip sits on the gate, and its outline is the piece's traced outline", () => {
  for (let look = 0; look < LOOK_COUNT; look++) {
    const { far, near } = gateHeadlands(look), g = { x: 500, center: 210, gap: 150 }, tips = gateTips(g);
    assert.ok(Math.abs(landEdge(far, tips.far, 0) - tips.far) < 1e-6, `look ${look}: the far tip is the gate's north edge`);
    assert.ok(Math.abs(landEdge(near, tips.near, 0) - tips.near) < 1e-6, `look ${look}: the near tip is its south edge`);
    // Nowhere along a piece does it reach further into the channel than its tip (a few units of rock texture aside).
    for (let dx = -300; dx <= 300; dx += 5) {
      assert.ok(landEdge(far, tips.far, dx) <= tips.far + 12, `look ${look} far at ${dx}`);
      assert.ok(landEdge(near, tips.near, dx) >= tips.near - 12, `look ${look} near at ${dx}`);
    }
    // The sprite's rectangle holds the tip where the outline says it is.
    for (const h of [far, near]) {
      const r = headlandRect(h, g.x, 100), tip = tipOf(h.shore, h.side), shape = SHORE_SHAPES[h.shore];
      const k = (h.width / shape.w) * 1.8;
      assert.ok(Math.abs(r.y + tip.px * k - 100) < 1e-6);
      assert.ok(Math.abs(r.x + (h.flip ? 1 - tip.u : tip.u) * h.width - g.x) < 1e-6);
    }
  }
});

test("the water between two gates is never narrower than the gates themselves", () => {
  let worst = Infinity;
  for (let a = 0; a < LOOK_COUNT; a++) for (let b = 0; b < LOOK_COUNT; b++) for (const shift of [-54, 0, 54]) {
    // The closest two gates ever come (Easy's stage-1 spacing), the narrowest opening, the largest swing.
    const gates = [{ x: 0, center: 200, gap: 120, look: a }, { x: 391, center: 200 + shift, gap: 120, look: b }];
    for (let at = -300; at <= 700; at += 4) {
      const c = channelAtShip(gates.map(g => ({ ...g, x: g.x - at + SHIP_X })));
      worst = Math.min(worst, c.south - c.north);
    }
  }
  assert.ok(worst >= 120 - 4, `the narrowest water is ${worst.toFixed(1)}`);
  assert.ok(worst - 2 * REACH >= 85, "and the hull keeps room to steer through it");
});

test("the helm steers across the channel, and the sail trades speed for the wind's grip", () => {
  let s = calm(game());
  const north = run(gameAction(s, { type: "steer", dir: -1 }), 400);
  assert.ok(north.y < s.y - 40 && north.vy < -150, "the helm puts her over to the north");
  const eased = run(gameAction(north, { type: "steer", dir: 0 }), 600);
  assert.ok(Math.abs(eased.vy) < 30, "amidships, the water's drag steadies her");
  const south = run(gameAction(s, { type: "steer", dir: 1 }), 400);
  assert.ok(south.y > s.y + 40, "and to the south");
  // Speed.
  const half = run(s, 100), full = run(gameAction(s, { type: "sail", held: true }), 100);
  assert.ok(Math.abs(full.speed / half.speed - FULL_SAIL) < 1e-9, "full sail is faster");
  assert.ok(full.distance > half.distance);
  // A crosswind over the ship: the full sail feels all of it, the reefed sail 60%.
  const wind = { x: SHIP_X - 60, len: 200, dir: 1, push: 300, warn: 0, id: 1 };
  const shoved = sail => run({ ...(sail ? gameAction(s, { type: "sail", held: true }) : s), winds: [{ ...wind }] }, 300).vy;
  assert.ok(shoved(true) > 0 && shoved(false) > 0, "it shoves her south");
  assert.ok(Math.abs(shoved(false) / shoved(true) - 0.6) < 0.05, "a reefed sail feels 60% of it");
});

test("a crosswind does nothing while Aeolus draws breath, then shoves the way it blows and slows her", () => {
  const s = calm(game());
  const warned = { ...s, winds: [{ x: SHIP_X - 60, len: 200, dir: -1, push: 300, warn: 400, id: 1 }] };
  assert.equal(crosswindAt(warned), undefined);
  const early = run(warned, 300);
  assert.ok(Math.abs(early.vy) < 1, "no shove during the warning");
  const blowing = run(warned, 900);
  assert.ok(blowing.vy < -20, "a north wind shoves her north");
  assert.ok(crosswindAt(blowing), "and it is over her");
  assert.ok(blowing.speed < s.speed, "its headwind slows her");
});

test("a golden gust is caught once per gate, speeds her on and draws her to its centre line", () => {
  const s = calm(game());
  const gate = { x: SHIP_X + 200, center: 214, gap: 170, passed: false, pickup: "wind", collected: false, look: 0 };
  let g = run({ ...s, gates: [gate] }, 64);
  assert.equal(goldenGustAt(g)?.center, 214);
  assert.equal(g.blessings, 1);
  assert.equal(g.score, 125);
  assert.ok(g.boost > 0 && Math.abs(g.speed / s.speed - GUST_BOOST) < 1e-9, "the gust's speed");
  assert.ok(g.vy > 0, "it draws her toward its centre");
  g = run(g, 300);
  assert.equal(g.blessings, 1, "one blessing per gate");
});

test("the rock on screen is the rock the hull strikes", () => {
  const s = calm(game());
  const gate = { x: SHIP_X, center: 200, gap: 140, passed: false, pickup: "wind", collected: false, look: 0 };
  const tips = gateTips(gate);
  assert.equal(struck(tips.far + REACH + 1, channelAtShip([gate])), null);
  assert.equal(struck(tips.far + REACH - 1, channelAtShip([gate])), "north");
  assert.equal(struck(tips.near - REACH - 1, channelAtShip([gate])), null);
  assert.equal(struck(tips.near - REACH + 1, channelAtShip([gate])), "south");
  // In the engine: a hull pressed onto the far headland takes a hit and is set back into clear water.
  const hit = tickGame({ ...s, invulnerable: 0, y: tips.far + 5, gates: [gate] }, 32);
  assert.equal(hit.hits, 1);
  assert.ok(hit.gates[0].hit);
  assert.equal(struck(hit.y, channelAtShip(hit.gates)), null);
  // The open shores.
  assert.equal(tickGame({ ...s, invulnerable: 0, y: 20 }, 32).hits, 1);
  assert.equal(tickGame({ ...s, invulnerable: 0, y: FIELD_H - 20 }, 32).hits, 1);
  assert.equal(HULL, 48);
});

test("Aeolus never blows a crosswind across a gate's buoys, and always shows it before it blows", () => {
  for (const d of TIERS) for (const plan of [standardPlan("aeolus"), ai("pincer"), ai("undertow")]) {
    let s = createGame("aeolus", d, plan, false, 31), seen = 0;
    for (let t = 0; t < 60000 && !s.done; t += 32) {
      const before = s.windCount;
      const target = nextWindGate(s)?.center ?? 200, err = target - (s.y + s.vy * 0.22);
      s = gameAction(s, { type: "steer", dir: Math.abs(err) < 8 ? 0 : Math.sign(err) });
      s = tickGame(s, 32);
      if (s.windCount > before) {
        seen++;
        const w = s.winds[s.winds.length - 1];
        assert.equal(w.warn, WIND_WARN_MS);
        assert.ok(w.x > SHIP_X + 300, "laid well ahead of the ship");
        for (const g of s.gates) assert.ok(w.x + w.len < g.x - BUOY_CALM || w.x > g.x + BUOY_CALM, `${d} ${plan.planId}: crosswind clear of the buoy line`);
      }
    }
    assert.ok(seen >= 3, `${d} ${plan.planId}: Aeolus sends his winds (${seen})`);
  }
});

test("a voyage ends at the harbour, every scheduled gate behind her; an idle ship is wrecked", () => {
  for (const d of TIERS) {
    let s = game(d, 5);
    while (!s.done) {
      const target = nextWindGate(s)?.center ?? 200, err = target - (s.y + s.vy * 0.22);
      s = gameAction(s, { type: "steer", dir: Math.abs(err) < 8 ? 0 : Math.sign(err) });
      s = gameAction(s, { type: "sail", held: !s.winds.some(w => w.x < SHIP_X + 140 && w.x + w.len > SHIP_X - 60) });
      s = tickGame(s, 32);
    }
    assert.ok(s.won, `${d}: ${s.feedback}`);
    assert.ok(s.distance >= s.course);
    assert.equal(s.gatesPassed, s.gatesTotal);
    assert.ok(s.elapsed < s.duration, `${d}: full sail reaches harbour sooner than the table's pace (${Math.round(s.elapsed)} ms)`);
    const idle = run(game(d, 5), 200000);
    assert.ok(idle.done && !idle.won, `${d}: an idle ship does not make harbour`);
  }
});
