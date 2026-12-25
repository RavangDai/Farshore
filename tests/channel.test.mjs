import test from "node:test";
import assert from "node:assert/strict";
import { ACROSS, ALONG, COAST_PERIOD, COAST_SLACK, SHORE_MAP, SHORE_X, coastMesh, headlandEdge, headlandMesh, headlandSpan, narrowsOf, seaX, seaZ, shoreDistance, waterlineAt, writeShore } from "../src/engine/trials/channel.ts";
import { FIELD_H, HULL, LOOK_COUNT, REACH, SHIP_X, channelAtShip, gateHeadlands } from "../src/lib/encounters/aeolus-course.ts";
import { FARSHORE } from "../src/systems/ship/farshore-layout.ts";

test("the hull the rules test is the hull that is drawn", () => {
  assert.ok(REACH * ACROSS >= FARSHORE.beam / 2, "she never shows through a rock she has cleared");
  assert.ok(REACH * ACROSS < FARSHORE.beam / 2 + 0.6, "and never strikes water");
  assert.ok(HULL * ALONG < FARSHORE.length / 2);
  assert.equal(seaX(FIELD_H / 2), 0);
  assert.equal(seaZ(SHIP_X, 1000), 1000 * ALONG);
});

test("the waterline drawn beside her is the one the rules strike her on", () => {
  for (let look = 0; look < LOOK_COUNT; look++) for (const distance of [0, 3210]) for (let x = SHIP_X - 230; x <= SHIP_X + 230; x += 23) {
    const gate = { x, center: 180, gap: 160, look };
    const { north, south } = channelAtShip([gate]), n = narrowsOf(gate, distance);
    let left = -1e9, right = 1e9;
    for (const o of [-HULL, -HULL / 2, 0, HULL / 2, HULL]) {
      const [l, r] = waterlineAt(seaZ(SHIP_X + o, distance), [n]);
      left = Math.max(left, l);
      right = Math.min(right, r);
    }
    assert.ok(Math.abs(left - seaX(north)) < 1e-6 && Math.abs(right - seaX(south)) < 1e-6, `look ${look} x ${x}`);
  }
});

test("a gate laid on the sea stays where it was laid as she sails", () => {
  const a = narrowsOf({ x: 900, center: 200, gap: 170, look: 2 }, 500), b = narrowsOf({ x: 640, center: 200, gap: 170, look: 2 }, 760);
  assert.ok(Math.abs(a.z - b.z) < 1e-9);
});

test("no headland's rock breaks the surface past the line the hull is tested on, and it stands right up to it", () => {
  for (let look = 0; look < LOOK_COUNT; look++) for (const h of Object.values(gateHeadlands(look))) {
    const m = headlandMesh(h, 1), side = h.side === "far" ? -1 : 1, [z0, z1] = headlandSpan(h);
    assert.ok(m.positions.every(Number.isFinite) && m.normals.every(Number.isFinite));
    let nearest = 1e9, top = 0;
    for (let i = 0; i < m.positions.length; i += 3) {
      const [x, y, z] = m.positions.slice(i, i + 3);
      top = Math.max(top, y);
      if (y <= 0.05) continue;
      assert.ok(z > z0 - 0.05 && z < z1 + 0.05, "nor past its ends");
      const e = headlandEdge(h, z);
      if (e === null) continue;
      const out = x * side - e * side;
      assert.ok(out > -0.35, `rock ${(-out).toFixed(2)} m out over clear water`);
      nearest = Math.min(nearest, out);
    }
    assert.ok(nearest < 0.9, `the wall starts ${nearest.toFixed(2)} m in`);
    assert.ok(top > 9 && top < 32, `${top.toFixed(1)} m high`);
    // Its faces look out: the average normal of the wall points to the channel.
    let nx = 0;
    for (let i = 0; i < m.positions.length; i += 3) if (m.positions[i + 1] > 1 && m.positions[i + 1] < 5) nx += m.normals[i];
    assert.ok(nx * side < 0, "the wall faces the channel");
    assert.ok(m.normals.reduce((sum, v, i) => sum + (i % 3 === 1 ? v : 0), 0) > 0, "and its top faces the sky");
  }
});

test("the open coast repeats without a seam and keeps behind the line she strikes", () => {
  for (const side of [-1, 1]) {
    const m = coastMesh(side, 1), cols = 96;
    for (let i = 0; i < m.positions.length / 3; i += cols + 1) {
      const a = i * 3, b = (i + cols) * 3;
      assert.ok(Math.abs(m.positions[a] - m.positions[b]) < 1e-6 && Math.abs(m.positions[a + 1] - m.positions[b + 1]) < 1e-6, "its ends meet");
      assert.ok(Math.abs(m.positions[b + 2] - m.positions[a + 2] - COAST_PERIOD) < 1e-6);
      for (let k = 0; k < 3; k++) assert.equal(m.normals[a + k], m.normals[b + k]);
    }
    for (let i = 0; i < m.positions.length; i += 3) if (m.positions[i + 1] > 0.05) assert.ok(m.positions[i] * side > -0.05 && m.positions[i] * side < 80 + COAST_SLACK);
  }
});

test("the shore map gives the distance to the rock, wraps, and can be rewritten a stretch at a time", () => {
  const n = narrowsOf({ x: 700, center: 200, gap: 160, look: 1 }, 0), map = new Uint8Array(SHORE_MAP.cols * SHORE_MAP.rows);
  writeShore(map, [n], 0, SHORE_MAP.length - 1);
  assert.ok(Math.abs(shoreDistance(map, 0, 5) - SHORE_X) > 0 && shoreDistance(map, 0, 5) > 9, "open water in the middle");
  assert.ok(Math.abs(shoreDistance(map, n.left + 4.5, n.z) - 4.5) < 1.2, "four and a half metres off the point");
  assert.ok(shoreDistance(map, n.left - 4.5, n.z) < 0, "under the rock");
  const again = map.slice();
  writeShore(again, [n], n.z - 30, n.z + 30);
  assert.deepEqual(again, map);
  writeShore(again, [], SHORE_MAP.length, SHORE_MAP.length * 2 - 1);
  assert.ok(shoreDistance(again, n.left - 4.5, n.z + SHORE_MAP.length) > 0, "the next length of coast has its own gates");
});
