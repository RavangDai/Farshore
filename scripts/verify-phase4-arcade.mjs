// Phase 4 regression: do the eight arcade trials still start and run?
//
// Each trial is started as a practice round through the development hook
// (window.__farshore.play), its how-to film skipped, given a few seconds of
// keyboard input, and photographed twice a second apart: a live round draws
// different frames. Page errors fail the trial. Writes
// .tmp/phase4/19-eight-games.png (a contact sheet) and arcade.json.
//
//   FARSHORE_PLAYWRIGHT=<path to playwright-core index.mjs>  (default: playwright-core)
//   FARSHORE_ARCADE_URL=http://localhost:3000/  FARSHORE_EDGE=<msedge.exe>

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const { chromium } = await import(process.env.FARSHORE_PLAYWRIGHT ?? "playwright-core");
const sharp = (await import("sharp")).default;
const URL0 = process.env.FARSHORE_ARCADE_URL ?? "http://localhost:3000/";
const OUT = path.resolve(process.env.FARSHORE_PHASE4_OUT ?? ".tmp/phase4");
fs.mkdirSync(OUT, { recursive: true });
const TRIALS = ["cyclops", "circe", "sirens", "scylla", "bow", "lotus", "aeolus", "calypso"];
const KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "Space", "KeyA", "KeyD", "KeyW", "Enter"];

const browser = await chromium.launch({ executablePath: process.env.FARSHORE_EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 633 } });
// No account database in the test: attempts are accepted and dropped.
await ctx.route("**/api/attempts**", r => r.fulfill({ status: 200, contentType: "application/json", body: "{\"attempts\":[]}" }));
const results = [];
const shots = [];
for (const trial of TRIALS) {
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(URL0, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForFunction(() => !!window.__farshore, null, { timeout: 120000 });
  await page.evaluate(t => window.__farshore.play(t, true), trial);
  // The how-to film: skip it when it shows.
  for (let i = 0; i < 20; i++) {
    const skip = await page.$(".fs-tut-skip");
    if (skip) { await skip.click().catch(() => {}); break; }
    await page.waitForTimeout(400);
  }
  // A trial that loads 3D characters shows "Preparing the trial" until they are ready.
  let preparedMs = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 90000 && /Preparing the trial/i.test(await page.evaluate(() => document.body.innerText))) await page.waitForTimeout(500);
  preparedMs = Date.now() - t0;
  await page.waitForTimeout(2500);
  for (let i = 0; i < 24; i++) {
    const k = KEYS[i % KEYS.length];
    await page.keyboard.down(k);
    await page.waitForTimeout(120);
    await page.keyboard.up(k);
  }
  const a = await page.screenshot();
  await page.waitForTimeout(1000);
  const b = await page.screenshot();
  const canvases = await page.evaluate(() => [...document.querySelectorAll("canvas")].filter(c => c.width > 0 && c.height > 0).length);
  const hash = buf => createHash("sha1").update(buf).digest("hex");
  const live = hash(a) !== hash(b);
  const ok = errors.length === 0 && canvases > 0 && live;
  results.push({ trial, ok, canvases, live, preparedMs, errors });
  shots.push({ trial, png: b });
  console.log(`${ok ? "PASS" : "FAIL"}  ${trial.padEnd(8)} canvases ${canvases}, frames change: ${live}, prepared in ${(preparedMs / 1000).toFixed(1)} s${errors.length ? `, errors: ${errors.join(" | ")}` : ""}`);
  await page.close();
}
// A 4 x 2 contact sheet with labels.
const W = 683, H = 317;
const tiles = await Promise.all(shots.map(async ({ trial, png }) => ({
  input: await sharp(png).resize(W, H).composite([{ input: Buffer.from(`<svg width="${W}" height="${H}"><rect x="10" y="10" width="${trial.length * 13 + 24}" height="30" rx="6" fill="rgba(0,0,0,0.6)"/><text x="22" y="31" font-family="Arial" font-size="18" fill="#f3e3b5">${trial}</text></svg>`), top: 0, left: 0 }]).png().toBuffer(),
})));
await sharp({ create: { width: W * 4, height: H * 2, channels: 3, background: "#0c0f14" } })
  .composite(tiles.map((t, i) => ({ input: t.input, left: (i % 4) * W, top: Math.floor(i / 4) * H })))
  .png().toFile(path.join(OUT, "19-eight-games.png"));
fs.writeFileSync(path.join(OUT, "arcade.json"), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
const passed = results.filter(r => r.ok).length;
console.log(`\n${passed}/${results.length} trials run. Written to ${OUT}`);
await browser.close();
process.exitCode = passed === results.length ? 0 : 1;
