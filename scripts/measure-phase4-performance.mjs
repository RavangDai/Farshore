// Phase 4 performance survey: frame times in every district of Ithaca and on the
// Forgotten Shore, on WebGPU and on WebGL 2 (?backend=webgl2).
//
// At each place the hero is stood with the development hook devTeleport, the view
// settles for 3.5 s, then 600 consecutive frames are timed with requestAnimationFrame.
// The scene's own render time (onBeforeRender to onAfterRender, CPU side) and the
// draw calls the engine counts are recorded with them. Writes
// docs/phase4/performance.json. Needs the dev server (the hooks exist only in development).
//
//   FARSHORE_PLAYWRIGHT=<path to playwright-core index.mjs>  (default: playwright-core)
//   FARSHORE_WORLD_URL=http://localhost:3000/open-world  FARSHORE_EDGE=<msedge.exe>
//
// Headless Edge delivers frames on an ~11.1 ms grid, so medians read 11.1 or 22.2 ms:
// the mean frame rate is the steadier figure.

import fs from "node:fs";
import path from "node:path";
const { chromium } = await import(process.env.FARSHORE_PLAYWRIGHT ?? "playwright-core");
const URL0 = process.env.FARSHORE_WORLD_URL ?? "http://localhost:3000/open-world";
const out = path.resolve(process.argv[2] ?? path.join(process.env.FARSHORE_PHASE4_OUT ?? "docs/phase4", "performance.json"));
fs.mkdirSync(path.dirname(out), { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.FARSHORE_EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true });
// A fresh browser profile for each backend: the world saves where the hero stands, so a
// shared profile would boot the second pass wherever the first one ended.
let ctx = null;
async function freshContext() {
  if (ctx) await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 1366, height: 633 } });
  // No account database in the test: attempts are accepted and dropped.
  await ctx.route("**/api/attempts**", r => r.fulfill({ status: 200, contentType: "application/json", body: "{\"attempts\":[]}" }));
}
const results = { when: new Date().toISOString(), viewport: "1366x633", frames_per_place: 600 };
const errors = [];
async function boot(region, backend) {
  const page = await ctx.newPage();
  page.on("console", m => { if (m.type() === "error") errors.push(`${region}: ${m.text()}`); });
  page.on("pageerror", e => errors.push(`${region}: ${e.message}`));
  await page.goto(`${URL0}?region=${region}${backend ? `&backend=${backend}` : ""}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  for (let i = 0; i < 240; i++) { const p = await page.evaluate(() => window.__world?.store?.get()?.phase ?? "none").catch(() => "nav"); if (p === "opening" || p === "playing") break; await page.waitForTimeout(500); }
  await page.evaluate(() => window.__world.skipOpening());
  await page.waitForTimeout(2000);
  return page;
}
async function measure(page, label, at) {
  if (at) await page.evaluate(a => window.__world.devTeleport(a[0], a[1], a[2], a[3]), at);
  await page.waitForTimeout(3500);
  const r = await page.evaluate(() => new Promise(res => {
    const w = window.__world, s = w.scene;
    const cpu = []; let a = 0;
    const o1 = s.onBeforeRenderObservable.add(() => { a = performance.now(); });
    const o2 = s.onAfterRenderObservable.add(() => { cpu.push(performance.now() - a); });
    const d = []; let last = performance.now();
    const tick = now => { d.push(now - last); last = now; if (d.length < 600) requestAnimationFrame(tick); else {
      s.onBeforeRenderObservable.remove(o1); s.onAfterRenderObservable.remove(o2);
      const q = (x, p) => { const v = [...x].sort((m, n) => m - n); return +v[Math.min(v.length - 1, Math.floor(v.length * p))].toFixed(1); };
      res({ frames: d.length, median_ms: q(d, 0.5), p95_ms: q(d, 0.95), p99_ms: q(d, 0.99), fps_mean: +(1000 * d.length / d.reduce((m, n) => m + n, 0)).toFixed(1), render_cpu_median_ms: q(cpu, 0.5), render_cpu_p95_ms: q(cpu, 0.95), draws: w.perf?.drawCalls, active: s.getActiveMeshes().length, backend: w.engineResult?.backend, preset: w.preset, scale: Math.round((w.perf?.scale ?? 1) * 100) / 100 });
    } };
    requestAnimationFrame(tick);
  }));
  results[label] = r;
  console.log(label.padEnd(22), JSON.stringify(r));
}
for (const backend of ["webgpu", "webgl2"]) {
  const tag = backend === "webgpu" ? "WebGPU" : "WebGL2";
  await freshContext();
  let page = await boot("ithaca", backend === "webgl2" ? "webgl2" : null);
  results[`boot_ithaca_${backend}`] = await page.evaluate(() => ({ loadMs: Math.round(window.__world.loadMs), backend: window.__world.engineResult?.backend, renderer: window.__world.engineResult?.renderer }));
  await measure(page, `${tag} harbour (arrival)`, [-8, -112, 0, 4]);
  await measure(page, `${tag} agora`, [-6, -72, 0, 8]);
  await measure(page, `${tag} shipyard`, [55, -80, 0, 8]);
  await measure(page, `${tag} training grounds`, [44, -36, Math.PI / 2, 12]);
  await measure(page, `${tag} residential`, [-56, -22, 0, 12]);
  await measure(page, `${tag} tavern (inside)`, [-52, -71, 0, 2.3]);
  await measure(page, `${tag} temple precinct`, [5, 18, 0, 26]);
  await page.close();
  page = await boot("forgotten-shore", backend === "webgl2" ? "webgl2" : null);
  await measure(page, `${tag} shore (arrival)`, null);
  await page.close();
}
results.console_errors = errors;
fs.writeFileSync(out, JSON.stringify(results, null, 2));
console.log("errors", errors.length, errors.slice(0, 5));
await browser.close();
