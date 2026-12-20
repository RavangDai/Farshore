import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAP_DETAIL, TITLE_DETAIL, chartGeometry, inside, polyAt, routeCurves, routePoint, routeStops, sampleRoute, shipMotion, squashAt } from "../src/lib/cinema/detail-layers.ts";
import { CHECKPOINTS, MAP_ART, ROUTE, ROUTE_PATH } from "../src/lib/cinema/map-layout.ts";
import { ENVIRONMENTS } from "../src/lib/cinema/art.ts";

const W = MAP_ART.width, H = MAP_ART.height;
const px = ([x, y]) => [(x / 100) * W, (y / 100) * H];

test("the chart draws the same route as route.svg", () => {
  const svg = readFileSync(new URL("../public/art/cinematic/map/route.svg", import.meta.url), "utf8");
  const paths = [...svg.matchAll(/\sd="([^"]+)"/g)].map(m => m[1].replace(/\s+/g, " ").trim());
  assert.equal(paths.length, 2);
  for (const d of paths) assert.equal(d, ROUTE_PATH);
});

test("the sampled route runs island to island in voyage order", () => {
  assert.equal(routeCurves(ROUTE_PATH).length, 13);
  const r = sampleRoute();
  assert.deepEqual([r.x[0], r.y[0]], [196, 370]);
  assert.deepEqual([Math.round(r.x.at(-1)), Math.round(r.y.at(-1))], [296, 661]);
  for (let i = 1; i < r.s.length; i++) assert.ok(r.s[i] >= r.s[i - 1]);
  const stops = routeStops(r);
  assert.equal(stops.length, ROUTE.length);
  stops.forEach((s, i) => {
    if (i) assert.ok(s > stops[i - 1], `${ROUTE[i]} comes after ${ROUTE[i - 1]}`);
    const [x, y] = routePoint(r, s), [mx, my] = px([CHECKPOINTS[ROUTE[i]].x, CHECKPOINTS[ROUTE[i]].y]);
    assert.ok(Math.hypot(x - mx, y - my) < 70, `${ROUTE[i]}: route passes ${Math.round(Math.hypot(x - mx, y - my))} px from its marker`);
  });
});

test("the title's ship rides the swell whole, the rock stays still and the lantern light falls on open water", () => {
  const D = TITLE_DETAIL;
  for (const [x, y] of D.lanterns) assert.ok(inside(D.ship, x, y), `lantern at ${x}, ${y}`);
  for (const g of ENVIRONMENTS.home.fx.glows.slice(0, 4)) assert.ok(inside(D.ship, g.x, g.y), `painted glow at ${g.x}, ${g.y}`);
  assert.ok(inside(D.ship, ...D.pivot) && inside(D.ship, D.bow[0] + 1, D.bow[1] - 1));
  assert.ok(inside(D.rock[0], ...D.lighthouse.lamp), "the lighthouse never sways");
  for (const { area: [x0, y0, x1, y1] } of D.reflections) {
    const x = (x0 + x1) / 2, y = (y0 + y1) / 2;
    assert.ok(y > D.horizon && !inside(D.ship, x, y) && D.rock.every(r => !inside(r, x, y)), `reflection at ${x}, ${y} is on the water`);
  }
  const m = shipMotion(1.2);
  assert.ok(Math.abs(m.bob) <= 1.4 && Math.abs(m.roll) < 0.004, "the ship moves a pixel or two, never enough to tear its outline");
});

test("lightning falls inside the painted storm wall, left of the sail", () => {
  const v = TITLE_DETAIL.veil, sailLeft = Math.min(...TITLE_DETAIL.sail.map(p => p[0]));
  assert.ok(v.x[0] >= v.top[0][0] && v.x[1] < sailLeft - 2);
  for (let x = v.x[0]; x <= v.x[1]; x += 1) assert.ok(polyAt(v.top, x) + 2 < v.base - 5, `wall too thin at ${x}`);
  assert.ok(v.base <= TITLE_DETAIL.horizon);
  for (const p of v.pools) assert.ok(p.x - p.span >= v.top[0][0] && p.x + p.span <= sailLeft);
});

test("detail positions are percentages of the painting", () => {
  const inRange = (v, lo, hi, what) => assert.ok(v >= lo && v <= hi, `${what} = ${v}`);
  for (const [name, fogs] of [["title", TITLE_DETAIL.fogs], ["map", MAP_DETAIL.fogs]]) for (const f of fogs) {
    assert.ok(f.area[0] < f.area[2] && f.area[1] < f.area[3], `${name} fog area`);
    f.area.forEach(v => inRange(v, -10, 110, `${name} fog`));
    for (const [p, a] of f.fade) { inRange(p, 0, 1, `${name} fade stop`); inRange(a, 0, 1, `${name} fade opacity`); }
  }
  for (const [x, y] of [...TITLE_DETAIL.lanterns, ...TITLE_DETAIL.ship, ...MAP_DETAIL.buoys]) { inRange(x, 0, 100, "x"); inRange(y, 0, 100, "y"); }
  for (const f of MAP_DETAIL.falls) assert.ok(f.y[0] < f.y[1]);
  const w = MAP_DETAIL.whirlpool;
  assert.ok(w.x - w.rx > 0 && w.x + w.rx < 100);
  assert.ok(w.bands.every((b, i) => !i || b.period > w.bands[i - 1].period), "the inner water turns fastest");
});

test("the chart's sea plane fits the painting: the whirlpool's flattening at its eye", () => {
  const w = MAP_DETAIL.whirlpool;
  assert.ok(Math.abs(squashAt((w.y / 100) * H) - w.squash) < 0.03);
});

test("the chart is drawn the same every time, and its soundings stay in open water", () => {
  const a = chartGeometry(), b = chartGeometry();
  assert.deepEqual(a, b);
  assert.equal(a.rhumbs.match(/M/g).length, 32);
  assert.ok(a.soundings.length >= 15 && a.soundings.length <= 90, `${a.soundings.length} soundings`);
  const route = sampleRoute(), markers = ROUTE.map(id => px([CHECKPOINTS[id].x, CHECKPOINTS[id].y]));
  for (const s of a.soundings) {
    assert.ok(s.y >= H * 0.16, "below the Veil");
    for (const h of a.holes) assert.ok(((s.x - h.x) / h.rx) ** 2 + ((s.y - h.y) / h.ry) ** 2 >= 1, `sounding ${s.depth} at ${s.x}, ${s.y} is on an island`);
    for (const [mx, my] of markers) assert.ok(Math.hypot(mx - s.x, my - s.y) >= 75, "clear of the markers");
    let near = Infinity;
    for (let i = 0; i < route.x.length; i++) near = Math.min(near, Math.hypot(route.x[i] - s.x, route.y[i] - s.y));
    assert.ok(near >= 34, "clear of the route");
    assert.ok(s.depth >= 2 && s.depth <= 64);
  }
});
