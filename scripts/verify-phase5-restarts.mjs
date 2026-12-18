// Phase 5 restart check: is anything left behind when a fight starts over? The Warden fight
// (/odyssey?stage=warden, a development run that never saves) is restarted from its checkpoint again
// and again, alternately by a fall and by the pause menu's Restart Checkpoint from the boss's second
// phase with its scout awake. After each restart: a forced garbage collection, then the scene's
// resource counts and the JS heap. A leak shows as counts that climb from one restart to the next.
//
//   FARSHORE_PLAYWRIGHT=<path to playwright-core's index.mjs> node scripts/verify-phase5-restarts.mjs
//
// Options: FARSHORE_WORLD_URL (default http://localhost:3000), FARSHORE_EDGE, CYCLES (default 10),
// FARSHORE_PHASE5_OUT (default .tmp/phase5): restarts.json is written there after the browser closes.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const { chromium } = await import(process.env.FARSHORE_PLAYWRIGHT ?? "playwright-core");
const origin = process.env.FARSHORE_WORLD_URL ?? "http://localhost:3000";
const out = path.resolve(process.env.FARSHORE_PHASE5_OUT ?? ".tmp/phase5");
const cycles = +(process.env.CYCLES ?? 10);
const browser = await chromium.launch({
  executablePath: process.env.FARSHORE_EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", "--js-flags=--expose-gc", "--enable-precise-memory-info"],
});
const ctx = await browser.newContext({ viewport: { width: 1366, height: 633 } });
await ctx.route("**/api/attempts**", r => r.fulfill({ status: 200, contentType: "application/json", body: "{\"attempts\":[]}" }));
const page = await ctx.newPage();
const errors = [];
page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 300)); });
page.on("pageerror", e => errors.push(`pageerror: ${e.message.slice(0, 300)}`));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const state = () => page.evaluate(() => { const c = window.__odyssey?.store.get(); return { phase: window.__world?.store?.get()?.phase ?? "none", stage: window.__odyssey?.director.state.stage ?? null, fade: c?.fade ?? null, cin: !!c?.cinematic, boss: c?.boss ? { hp: c.boss.health, phase: c.boss.phase } : null }; }).catch(() => ({ phase: "nav" }));
const waitFor = async (pred, s) => { for (let i = 0; i < s * 10; i++) { const x = await state(); if (pred(x)) return x; await sleep(100); } return null; };
const sample = () => page.evaluate(async () => {
  for (let i = 0; i < 3; i++) { window.gc?.(); await new Promise(r => setTimeout(r, 150)); }
  const s = window.__world.scene;
  return {
    meshes: s.meshes.length, materials: s.materials.length, textures: s.textures.length, skeletons: s.skeletons.length,
    animationGroups: s.animationGroups.length, particleSystems: s.particleSystems.length, transformNodes: s.transformNodes.length,
    beforeRender: s.onBeforeRenderObservable.observers.length, afterRender: s.onAfterRenderObservable.observers.length,
    lights: s.lights.length, heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1),
  };
});

await page.goto(`${origin}/odyssey?stage=warden`, { waitUntil: "domcontentloaded", timeout: 180000 });
await waitFor(x => x.phase === "playing", 240);
await sleep(1500);
for (let i = 0; i < 40 && (await state()).cin; i++) { await page.evaluate(() => window.__odyssey.skipFilm()); await sleep(250); }
let s = await waitFor(x => x.boss && !x.cin && x.fade === 0, 30);
await sleep(2500);
const rows = [{ cycle: 0, how: "start", ...(await sample()) }];
for (let i = 1; i <= cycles; i++) {
  const fall = i % 2 === 1;
  let before = null;
  if (fall) await page.evaluate(() => window.__odyssey.hurtHero(999));
  else {
    // Into the second phase (its scout wakes), then the pause menu's restart path.
    await page.evaluate(() => window.__odyssey.controller.warden.takeHit(300, true, window.__odyssey.controller.time ?? 0));
    await sleep(1500);
    before = await page.evaluate(() => { const c = window.__odyssey.controller; const b = window.__odyssey.store.get().boss; return { hp: b?.health, phase: b?.phase, addAwake: !!c.wardenAdd && !c.wardenAdd.dormant && c.wardenAdd.alive }; });
    await page.evaluate(() => window.__odyssey.controller.restartCheckpoint());
  }
  await waitFor(x => x.fade >= 0.9, 12);
  s = await waitFor(x => x.fade === 0 && x.boss && x.boss.hp === 320, 20);
  await sleep(2500);
  rows.push({ cycle: i, how: fall ? "fall" : "phase-2 restart", before: before ? `${before.hp} hp, phase ${before.phase}, scout ${before.addAwake ? "awake" : "asleep"}` : "", after: s?.boss ? `${s.boss.hp} hp, phase ${s.boss.phase}` : null, ...(await sample()) });
}
console.table(rows);
const first = rows[1], last = rows.at(-1);
const keys = ["meshes", "materials", "textures", "skeletons", "animationGroups", "particleSystems", "transformNodes", "beforeRender", "afterRender", "lights"];
console.log("growth from cycle 1 to cycle", last.cycle, JSON.stringify(Object.fromEntries(keys.map(k => [k, last[k] - first[k]]))), "heap MB", +(last.heapMB - first.heapMB).toFixed(1));
console.log("errors:", errors.length); for (const e of errors.slice(0, 8)) console.log(" ", e);
const growth = Object.fromEntries(keys.map(k => [k, last[k] - first[k]]));
const flat = Object.values(growth).every(v => v === 0);
const phase2 = rows.filter(r => r.how === "phase-2 restart");
const reachedPhase2 = phase2.length > 0 && phase2.every(r => /phase 2, scout awake/.test(r.before));
const reset = rows.slice(1).every(r => r.after === "320 hp, phase 1");
await browser.close();
// Written after the browser closes (a file written inside the project rebuilds the dev server).
await mkdir(out, { recursive: true });
await writeFile(path.join(out, "restarts.json"), JSON.stringify({ when: new Date().toISOString(), origin, cycles, rows, growth, heapGrowthMB: +(last.heapMB - first.heapMB).toFixed(1), errors }, null, 2));
const ok = flat && reachedPhase2 && reset && errors.length === 0;
console.log(`${ok ? "PASS" : "FAIL"}  ${cycles} restarts: scene counts ${flat ? "unchanged" : "grew"}, phase 2 reached ${reachedPhase2}, boss reset ${reset}, ${errors.length} console errors`);
process.exitCode = ok ? 0 : 1;
