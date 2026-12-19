// The Glass Conservatory's five brews on the M3 flask: each recolours the
// liquid to its own hue (near the glow it throws), the glass, cork and brass
// stay exactly as painted, and no two brews can be mistaken for each other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import sharp from "sharp";
import { LIQUID_MEAN, POTION_LOOKS, liquidWeight, tintLiquid } from "../src/lib/render/potion-tint.ts";

const root = join(import.meta.dirname, "..");
const { data: flask } = await sharp(join(root, "public/assets/farshore/objects/potion.webp")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

const hue = ([r, g, b]) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 1e-6) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const hexRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
/** Mean colour of the pixels that are surely liquid in the untinted flask. */
const liquidMean = data => {
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (flask[i + 3] < 200 || liquidWeight(flask[i], flask[i + 1], flask[i + 2], flask[i + 3]) < 1) continue;
    for (let k = 0; k < 3; k++) sum[k] += data[i + k];
    n++;
  }
  return sum.map(v => v / n);
};
const brews = Object.fromEntries(Object.entries(POTION_LOOKS).map(([tile, look]) => [tile, tintLiquid(Uint8Array.from(flask), look.liquid)]));

test("the flask's liquid is a large, clearly blue part of the sprite (what the tint keys on)", () => {
  let opaque = 0, liquid = 0;
  for (let i = 0; i < flask.length; i += 4) {
    if (flask[i + 3] < 200) continue;
    opaque++;
    if (liquidWeight(flask[i], flask[i + 1], flask[i + 2], flask[i + 3]) >= 1) liquid++;
  }
  assert.ok(liquid / opaque > 0.25, `liquid is ${((liquid / opaque) * 100).toFixed(1)} % of the flask`);
  const mean = liquidMean(flask);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(mean[k] - LIQUID_MEAN[k]) < 12, `measured liquid ${mean.map(Math.round)} matches LIQUID_MEAN ${LIQUID_MEAN}`);
});

test("each brew's liquid takes its own colour, near the glow it throws", () => {
  for (const [tile, look] of Object.entries(POTION_LOOKS)) {
    const mean = liquidMean(brews[tile]);
    if (look.mark === "curse") {
      assert.ok(Math.max(...mean) < 90, `the curse is dark (${mean.map(Math.round)})`);
      continue;
    }
    assert.ok(hueGap(hue(mean), hue(look.liquid)) < 8, `brew ${tile}: liquid hue ${hue(mean).toFixed(0)} vs ${hue(look.liquid).toFixed(0)}`);
    assert.ok(hueGap(hue(mean), hue(hexRgb(look.glow))) < 30, `brew ${tile}: liquid hue ${hue(mean).toFixed(0)} near its glow ${look.glow}`);
  }
});

test("the glass, cork and brass are never touched", () => {
  for (const data of Object.values(brews)) {
    for (let i = 0; i < flask.length; i += 4) {
      if (liquidWeight(flask[i], flask[i + 1], flask[i + 2], flask[i + 3]) > 0) continue;
      if (data[i] !== flask[i] || data[i + 1] !== flask[i + 1] || data[i + 2] !== flask[i + 2] || data[i + 3] !== flask[i + 3]) assert.fail(`pixel ${i / 4} changed outside the liquid`);
    }
  }
});

test("no two brews look alike, and none looks like the untinted flask", () => {
  const means = Object.entries(brews).map(([tile, data]) => [tile, liquidMean(data)]);
  means.push(["blue", liquidMean(flask)]);
  for (let a = 0; a < means.length; a++) {
    for (let b = a + 1; b < means.length; b++) {
      const d = Math.hypot(...means[a][1].map((v, k) => v - means[b][1][k]));
      assert.ok(d > 70, `${means[a][0]} and ${means[b][0]} differ by ${d.toFixed(0)}`);
    }
  }
});
