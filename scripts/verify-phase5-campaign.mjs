// Phase 5 acceptance: The Odyssey's Prologue in a real browser (headless Edge,
// the machine's own GPU), against the running dev server.
//
//   FARSHORE_PLAYWRIGHT=<path to playwright-core's index.mjs> node scripts/verify-phase5-campaign.mjs
//
// playwright-core is not a project dependency: install it anywhere
// (`npm i playwright-core` in a scratch folder) and point the variable at it.
// Options: FARSHORE_WORLD_URL (default http://localhost:3000), FARSHORE_EDGE
// (the browser), FARSHORE_PHASE5_OUT (default docs/phase5).
//
// One journey with a fresh profile, from the main menu to the Chapter I title:
// New Journey; the storm film watched through, the helm held with the real
// A and D keys; the awakening; Polites, the fallen mast, the crate (sword and
// shield); a reload and Continue Journey; a story encounter sent to the arcade
// and quit (no false result); the grove ambush (a pause-menu Restart Checkpoint
// mid-fight, then won with the real attack, shield and movement keys);
// Elpenor; the Warden (a defeat back to the checkpoint, then won); Eurylochus;
// the crew walking back to the boat on their own; the departure, journey map,
// chapter title and end card. Then Chapter Select and a replay (the storm
// skipped with two presses, the main journey untouched), the New Journey
// confirmation, frame times on WebGPU and WebGL 2, and console errors.
//
// The dev teleport (development builds only) carries the hero between places;
// everything on arriving is the game's own code (prompts, E, films, fights,
// the director's rules). Every screenshot is written as taken; every number in
// acceptance.json is measured here.

import { copyFile, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const { chromium } = await import(process.env.FARSHORE_PLAYWRIGHT ?? "playwright-core");
const origin = process.env.FARSHORE_WORLD_URL ?? "http://localhost:3000";
const out = path.resolve(process.env.FARSHORE_PHASE5_OUT ?? "docs/phase5");
// Nothing is written inside the project while the browser runs: Tailwind watches the project's
// files, so a screenshot saved under docs/ makes the dev server rebuild mid-play (measured: one file
// write, three rebuilds), and a page that loads during a rebuild can sit unhydrated. The run writes
// to .tmp/ (ignored) and copies to `out` once the browser has closed.
const staging = path.resolve(".tmp/campaign/phase5-staging");
await rm(staging, { recursive: true, force: true });
await mkdir(staging, { recursive: true });
await mkdir(out, { recursive: true });

const results = [];
const facts = {};
const check = (id, ok, detail) => {
  results.push({ id, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}${detail !== undefined ? `  ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};

const browser = await chromium.launch({
  executablePath: process.env.FARSHORE_EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const ctx = await browser.newContext({ viewport: { width: 1366, height: 633 }, reducedMotion: "no-preference" });
// The arcade's attempt log is a server route with a database behind it: not under test here.
await ctx.route("**/api/attempts**", r => r.fulfill({ status: 200, contentType: "application/json", body: "{\"attempts\":[]}" }));
// For a React update loop, the stack at the warning names the component that set state.
await ctx.addInitScript(() => {
  const error = console.error.bind(console);
  console.error = (...args) => {
    const text = args.map(String).join(" ");
    if (text.includes("Maximum update depth")) console.warn(`[depth-stack] ${location.pathname} ${new Error().stack}`);
    error(...args);
  };
});
const page = await ctx.newPage();
const errors = [];
const errorDetail = [];
const depthStacks = [];
const recent = [];
const stalls = [];
const started = Date.now();
/** FARSHORE_PHASE5_UNTIL=D (a section letter): stop after that section (for a quick look at one part). */
const until = process.env.FARSHORE_PHASE5_UNTIL ?? null;
const stopAfter = letter => { if (until === letter) throw Object.assign(new Error(`stopped after ${letter} (FARSHORE_PHASE5_UNTIL)`), { planned: true }); };
// Console errors with where they came from (the page and the source line), for the record.
page.on("console", m => {
  recent.push(`${((Date.now() - started) / 1000).toFixed(1)}s ${m.type()} ${page.url().replace(origin, "")} ${m.text().slice(0, 160)}`);
  if (recent.length > 25) recent.shift();
  if (m.type() === "warning" && m.text().startsWith("[depth-stack]")) depthStacks.push({ after: results.at(-1)?.id ?? null, text: m.text().slice(0, 4000) });
  if (m.type() !== "error") return;
  errors.push(m.text().slice(0, 300));
  const l = m.location();
  errorDetail.push({ page: page.url().replace(origin, ""), source: l?.url ? `${l.url.replace(origin, "")}:${l.lineNumber}` : null, text: m.text().slice(0, 2500) });
});
page.on("pageerror", e => errors.push(`pageerror: ${e.message.slice(0, 300)}`));

// Requests in flight (for the diagnosis when a page does not come up).
const inflight = new Map();
page.on("request", r => inflight.set(r, Date.now()));
page.on("requestfinished", r => inflight.delete(r));
page.on("requestfailed", r => inflight.delete(r));

const sleep = ms => page.waitForTimeout(ms);
const shot = async name => { await page.screenshot({ path: path.join(staging, `${name}.png`) }); };
const od = () => page.evaluate(() => {
  const o = window.__odyssey;
  const w = window.__world?.store?.get();
  if (!o) return { phase: w?.phase ?? "none" };
  const s = o.store.get();
  const c = o.controller;
  return {
    phase: w?.phase, stage: s.stage, chapter: s.chapter, objective: s.objective?.label ?? null, hint: s.objective?.hint ?? null, crew: s.crew,
    tutorial: s.tutorial?.id ?? null, sub: s.subtitle?.text ?? null, film: c.films.id, filmT: c.films.time, cin: s.cinematic, fade: s.fade,
    title: s.title ? `${s.title.numeral} / ${s.title.title}` : null, helm: s.helm, boss: s.boss, ward: s.ward, defeated: s.defeated, save: s.save,
    end: s.chapterEnd, map: s.journeyMap?.progress ?? null, prompt: w?.prompt ?? null, health: s.health, skipArmed: s.skipArmed, notice: s.notice?.text ?? null, armed: s.armed,
    storm: c.storm?.helmOn ? { held: c.storm.held, time: c.storm.helmTime } : null,
  };
});
const waitFor = async (pred, seconds, label) => {
  let s = null;
  for (let i = 0; i < seconds * 10; i++) {
    s = await od().catch(() => ({ phase: "nav" }));
    if (pred(s)) return s;
    await sleep(100);
  }
  console.log(`      (timed out waiting for ${label}: ${JSON.stringify(s)})`);
  return null;
};
const waitPhase = async (want, seconds = 180) => {
  for (let i = 0; i < seconds * 4; i++) {
    const p = await page.evaluate(() => window.__world?.store?.get()?.phase ?? "none").catch(() => "nav");
    if (want.includes(p)) return p;
    await sleep(250);
  }
  return "timeout";
};
/** Read a slot straight from the campaign's IndexedDB (what a reload would find). */
const slot = name => page.evaluate(n => new Promise(resolve => {
  const req = indexedDB.open("farshore-campaign", 1);
  req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains("slots")) req.result.createObjectStore("slots", { keyPath: "slot" }); };
  req.onsuccess = () => {
    const tx = req.result.transaction("slots", "readonly");
    const g = tx.objectStore("slots").get(n);
    g.onsuccess = () => { const v = g.result; req.result.close(); resolve(v ? { chapter: v.chapter, stage: v.stage, crew: v.crew.map(c => `${c.id}:${c.status}`), items: v.items, completed: v.completedChapters, checkpoint: v.checkpoint?.id ?? null, position: v.position, savedAt: v.savedAt } : null); };
    g.onerror = () => resolve(null);
  };
  req.onerror = () => resolve(null);
}), name);
const teleport = (x, z, yaw) => page.evaluate(([x, z, yaw]) => window.__odyssey.teleport(x, z, yaw), [x, z, yaw]);
/** Stand a little way from a point, facing it, and wait for the prompt to name it. */
const approach = async (target, label) => {
  for (const [dx, dz] of [[0, -1.6], [0, 1.6], [1.6, 0], [-1.6, 0], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2], [-1.2, -1.2]]) {
    await teleport(target.x + dx, target.z + dz, Math.atan2(-dx, -dz));
    const s = await waitFor(x => x.prompt?.label?.includes(label), 2.5, `prompt "${label}"`);
    if (s) return s.prompt;
  }
  return null;
};
const crewAt = id => page.evaluate(i => { const p = window.__odyssey.controller.crew.get(i).pos; return { x: p.x, z: p.z }; }, id);
const resources = () => page.evaluate(() => {
  const s = window.__world.scene;
  return { meshes: s.meshes.length, materials: s.materials.length, textures: s.textures.length, skeletons: s.skeletons.length, animationGroups: s.animationGroups.length, particleSystems: s.particleSystems.length, canvases: document.querySelectorAll("canvas").length, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null };
});
const frameSample = n => page.evaluate(count => new Promise(resolve => {
  const d = [];
  let last = performance.now();
  const tick = now => { d.push(now - last); last = now; if (d.length < count) requestAnimationFrame(tick); else resolve(d); };
  requestAnimationFrame(tick);
}), n).then(d => {
  d.sort((a, b) => a - b);
  const pct = q => +d[Math.min(d.length - 1, Math.floor(d.length * q))].toFixed(2);
  return { n: d.length, median_ms: pct(0.5), p95_ms: pct(0.95), p99_ms: pct(0.99), fps_median: +(1000 / pct(0.5)).toFixed(1) };
});
const renderer = () => page.evaluate(() => ({ backend: window.__world.engineResult?.backend ?? null, preset: window.__world.preset ?? null }));

/**
 * Open the main menu. If it is not up in 45 s, record what the page was waiting on (requests in
 * flight over 10 s, the document's state, whether the server still answers from outside the
 * browser), count it as a failed check, and reload once so the rest of the run still happens.
 */
const openMenu = async (url, label) => {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 180000 });
  return waitMenu(label);
};
/** What a page that never came up was doing: did React begin hydrating, which scripts arrived, what the console said. */
const stallState = () => page.evaluate(() => {
  const res = performance.getEntriesByType("resource");
  return {
    url: location.pathname + location.search,
    readyState: document.readyState,
    hydrating: Object.keys(document).some(k => k.startsWith("__reactContainer")) || [...document.querySelectorAll("body *")].slice(0, 40).some(el => Object.keys(el).some(k => k.startsWith("__reactFiber"))),
    next: typeof window.next === "object" ? Object.keys(window.next) : null,
    flight: Array.isArray(self.__next_f) ? self.__next_f.length : null,
    scripts: document.scripts.length,
    resources: res.length,
    last: res.slice(-10).map(r => `${r.name.replace(location.origin, "").slice(0, 110)} ${Math.round(r.duration)}ms ${r.responseStatus ?? ""}`),
    navigations: performance.getEntriesByType("navigation").map(n => `${n.type} ${Math.round(n.duration)}ms`),
  };
}).catch(e => ({ error: String(e) }));

const waitMenu = async label => {
  const t = Date.now();
  if (await page.waitForSelector(".cn-cta-menu", { timeout: 45000 }).then(() => true, () => false)) {
    facts[`menu_${label}_s`] = +((Date.now() - t) / 1000).toFixed(1);
    return true;
  }
  const stuck = [...inflight.entries()].filter(([, t0]) => Date.now() - t0 > 10000).map(([r, t0]) => `${r.method()} ${r.url().replace(origin, "").slice(0, 140)} ${Math.round((Date.now() - t0) / 1000)}s`);
  const doc = await page.evaluate(() => ({ readyState: document.readyState, ssrLoading: !!document.querySelector(".o-loading"), bar: document.querySelector(".o-status, header")?.textContent?.slice(0, 80) ?? null, resources: performance.getEntriesByType("resource").length })).catch(e => ({ error: String(e) }));
  const t1 = Date.now();
  const server = await fetch(`${origin}/api/auth/session`).then(r => `${r.status} in ${Date.now() - t1} ms`, e => `error ${e.message}`);
  const t2 = Date.now();
  const inPage = await page.evaluate(() => { const t0 = performance.now(); return Promise.race([fetch("/api/auth/session").then(r => `${r.status} in ${Math.round(performance.now() - t0)} ms`), new Promise(r => setTimeout(() => r("no answer in 10 s"), 10000))]); }).catch(e => String(e));
  check(`M ${label}: the main menu comes up within 45 s`, false, { stuck, doc, server, inPage, waited_s: +((Date.now() - t) / 1000).toFixed(1), check_s: +((Date.now() - t2) / 1000).toFixed(1) });
  stalls.push({ label, state: await stallState(), console: recent.slice() });
  await shot(`zz-menu-stall-${label}`);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 180000 });
  return page.waitForSelector(".cn-cta-menu", { timeout: 120000 }).then(() => true, () => false);
};

/**
 * After a navigation into /odyssey: wait for play. If it has not started in 90 s, record what the
 * page was waiting on (as for the menu), count a failed check, and reload once.
 */
const bootWait = async label => {
  const t = Date.now();
  let p = await waitPhase(["playing", "error"], 90);
  if (p === "playing") { facts[`boot_${label}_s`] = +((Date.now() - t) / 1000).toFixed(1); return p; }
  const stuck = [...inflight.entries()].filter(([, t0]) => Date.now() - t0 > 10000).map(([r, t0]) => `${r.method()} ${r.url().replace(origin, "").slice(0, 140)} ${Math.round((Date.now() - t0) / 1000)}s`);
  const doc = await page.evaluate(() => ({ url: location.pathname + location.search, readyState: document.readyState, text: document.body.innerText.replace(/\s+/g, " ").slice(0, 160), resources: performance.getEntriesByType("resource").length })).catch(e => ({ error: String(e) }));
  check(`M ${label}: The Odyssey boots within 90 s`, false, { phase: p, stuck, doc });
  stalls.push({ label, state: await stallState(), console: recent.slice() });
  await shot(`zz-boot-stall-${label}`);
  await page.reload({ waitUntil: "domcontentloaded", timeout: 180000 });
  p = await waitPhase(["playing", "error"], 180);
  return p;
};

/** The real keys against the nearest live foe: turn the camera to it, close in (W), shield (K) when it winds up, strike (J). */
async function fight(seconds) {
  const held = new Set();
  const hold = async (k, on) => { if (on && !held.has(k)) { await page.keyboard.down(k); held.add(k); } else if (!on && held.has(k)) { await page.keyboard.up(k); held.delete(k); } };
  const t0 = Date.now();
  let last = null;
  // A fight that is about to wake (after a restart) gets a few seconds.
  for (let i = 0; i < 50; i++) {
    if (await page.evaluate(() => window.__odyssey.controller.hero.foes.some(x => x.alive && !x.dormant))) break;
    await sleep(100);
  }
  while (Date.now() - t0 < seconds * 1000) {
    const s = await page.evaluate(() => {
      const o = window.__odyssey, c = o.controller, f = window.__world.feet, st = o.store.get();
      return { feet: [f.x, f.z], foes: c.hero.foes.filter(x => x.alive && !x.dormant).map(x => ({ x: x.pos.x, z: x.pos.z, state: x.brain.state })), defeated: st.defeated, counts: { ...c.hero.counts }, health: c.hero.core.health, stage: st.stage };
    });
    last = s;
    if (!s.foes.length || s.defeated) break;
    let best = null, bd = 1e9;
    for (const f of s.foes) { const d = Math.hypot(f.x - s.feet[0], f.z - s.feet[1]); if (d < bd) { bd = d; best = f; } }
    const yaw = Math.atan2(best.x - s.feet[0], best.z - s.feet[1]);
    await page.evaluate(y => { const cam = window.__world.cam; cam.yaw += Math.atan2(Math.sin(y - cam.yaw), Math.cos(y - cam.yaw)) * 0.6; }, yaw);
    const threat = s.foes.some(f => (f.state === "prepare" || f.state === "attack") && Math.hypot(f.x - s.feet[0], f.z - s.feet[1]) < 3.4);
    if (threat) { await hold("KeyW", false); await hold("KeyK", true); }
    else {
      await hold("KeyK", false);
      if (bd > 1.9) await hold("KeyW", true);
      else { await hold("KeyW", false); await page.keyboard.press("KeyJ"); }
    }
    await sleep(60);
  }
  for (const k of [...held]) await hold(k, false);
  return last;
}

let s;
try {
  // ------------------------------------------------------------- A: the main menu, a fresh profile
  await page.goto(`${origin}/`, { waitUntil: "domcontentloaded", timeout: 180000 });
  await page.waitForSelector(".cn-cta-menu", { timeout: 120000 });
  await sleep(2500);
  const menu0 = await page.evaluate(() => ({ cta: document.querySelector(".cn-cta-menu")?.textContent ?? null, items: [...document.querySelectorAll(".cn-menu-item")].map(b => b.dataset.menu ?? b.textContent) }));
  check("A1 a fresh profile's main menu offers The Odyssey (no Continue, no New Journey)", /The Odyssey/.test(menu0.cta ?? "") && !/Continue/.test(menu0.cta ?? "") && !menu0.items.some(t => /new-journey|New Journey/.test(t)), menu0);
  check("A2 Arcade Trials and Chapter Select stay on the menu", menu0.items.some(t => /arcade/i.test(t)) && menu0.items.some(t => /chapter/i.test(t)), menu0.items);
  await shot("01-main-menu-fresh");

  // ------------------------------------------------------------- B: New Journey, the opening
  await page.click(".cn-cta-menu");
  await page.waitForSelector(".od-difficulty-option", { timeout: 60000 });
  await sleep(600);
  const options = await page.$$eval(".od-difficulty-option", els => els.map(e => e.textContent));
  check("B1 the cta opens New Journey with three difficulties", options.length === 3, options);
  await shot("02-new-journey");
  await page.click(".od-difficulty-option:nth-child(2)");
  await page.click(".od-begin");
  const t0 = Date.now();
  const bootPhase = await waitPhase(["playing", "error"], 240);
  facts.boot_new_journey_s = +((Date.now() - t0) / 1000).toFixed(1);
  check("B2 the journey boots into play (the storm)", bootPhase === "playing", { phase: bootPhase, seconds: facts.boot_new_journey_s });
  const seen = { titles: new Set(), lines: new Set(), helmFrames: 0, helmMax: 0, helmAt: null };
  const opening = { 3: "03-storm-title", 9.5: "04-storm-sea", 19: "05-storm-bow" };
  const taken = new Set();
  let pressed = null;
  for (let i = 0; i < 1500; i++) {
    s = await od();
    if (s.title) seen.titles.add(s.title);
    if (s.sub) seen.lines.add(s.sub.slice(0, 48));
    if (s.film === "against-the-tide") for (const [t, name] of Object.entries(opening)) if (s.filmT >= +t && !taken.has(name)) { taken.add(name); await shot(name); }
    // The storm's own count (the gauge goes the moment the helm is held, one frame short of the last value).
    if (s.storm) {
      seen.helmMax = Math.max(seen.helmMax, s.storm.held);
      if (seen.helmAt === null && s.storm.held >= 7) seen.helmAt = s.storm.time;
    }
    if (s.helm) {
      seen.helmFrames++;
      if (seen.helmFrames === 20) await shot("06-helm");
      const want = s.helm.balance > 0.08 ? "KeyA" : s.helm.balance < -0.08 ? "KeyD" : null;
      if (want !== pressed) { if (pressed) await page.keyboard.up(pressed); if (want) await page.keyboard.down(want); pressed = want; }
    } else if (pressed) { await page.keyboard.up(pressed); pressed = null; }
    if (s.film === "awakening" && s.filmT > 2.2 && !taken.has("wake")) { taken.add("wake"); await shot("07-awakening"); }
    if (s.stage === "wreckage" && !s.cin && !s.film) break;
    await sleep(100);
  }
  if (pressed) await page.keyboard.up(pressed);
  const films0 = await page.evaluate(() => window.__odyssey.films());
  facts.opening = { titles: [...seen.titles], lines: seen.lines.size, helm_frames: seen.helmFrames, helm_held_s: +seen.helmMax.toFixed(1), helm_done_after_s: seen.helmAt && +seen.helmAt.toFixed(1), films: films0, seconds: +((Date.now() - t0) / 1000).toFixed(1) };
  check("B3 the storm's title cards play (FARSHORE, then Prologue / Against the Tide)", [...seen.titles].some(t => /FARSHORE/i.test(t)) && [...seen.titles].some(t => /Against the Tide/i.test(t)), [...seen.titles]);
  check("B4 the helm is held to its 7 s with the real A/D keys (before the 20 s limit)", seen.helmAt !== null && seen.helmAt < 20, { held: +seen.helmMax.toFixed(2), after_s: seen.helmAt && +seen.helmAt.toFixed(1), frames: seen.helmFrames });
  check("B5 storm and awakening films played through (not skipped)", films0.some(f => f.id === "against-the-tide" && !f.skipped) && films0.some(f => f.id === "awakening" && !f.skipped), films0);
  s = await od();
  check("B6 on the beach: Find the surviving crew", s.stage === "wreckage" && /Find the surviving crew/.test(s.objective ?? ""), { stage: s.stage, objective: s.objective });
  await sleep(1500);
  const saved0 = await slot("main");
  check("B7 the checkpoint is saved (IndexedDB, main slot)", saved0?.stage === "wreckage" && saved0?.checkpoint, saved0);
  await shot("08-beach");
  facts.resources_beach = await resources();
  facts.frames_beach = { ...(await frameSample(1200)), renderer: await renderer() };
  check("B8 frame time sampled on the beach (1,200 frames)", true, facts.frames_beach);

  // ------------------------------------------------------------- C: Polites, the mast, the crate
  await page.evaluate(() => window.__odyssey.zone("wreckage"));
  s = await waitFor(x => x.stage === "voice", 10, "voice");
  check("C1 reaching the wreckage: Polites calls (one objective at a time)", s?.stage === "voice", { stage: s?.stage, objective: s?.objective, hint: s?.hint });
  const p1 = await approach(await crewAt("polites"), "Polites");
  check("C2 the prompt names Polites", !!p1, p1);
  await page.keyboard.press("KeyE");
  s = await waitFor(x => x.stage === "beam", 10, "beam");
  check("C3 E helps Polites up: crew 1 / 3, next Head inland", s?.stage === "beam" && s.crew.rescued === 1, { stage: s?.stage, crew: s?.crew, objective: s?.objective });
  await shot("09-polites");
  await page.evaluate(() => window.__odyssey.zone("past-the-mast"));
  s = await waitFor(x => x.stage === "crate", 10, "crate");
  check("C4 past the fallen mast: Search the wreckage", s?.stage === "crate", { stage: s?.stage, objective: s?.objective });
  const crate = await page.evaluate(() => { const c = window.__odyssey.controller.set.crateAt; return { x: c.x, z: c.z }; });
  const p2 = await approach(crate, "crate");
  check("C5 the prompt names the crate", !!p2, p2);
  await page.keyboard.press("KeyE");
  s = await waitFor(x => x.stage === "footprints" && x.armed, 10, "footprints");
  check("C6 E takes the sword and shield; the footprints lead inland", s?.stage === "footprints" && s.armed, { stage: s?.stage, armed: s?.armed, objective: s?.objective });
  await sleep(2500);
  await shot("10-armed");
  const saved1 = await slot("main");
  check("C7 the journey is saved with the sword and shield", saved1?.items?.includes("xiphos") && saved1.items.includes("aspis"), saved1);

  // ------------------------------------------------------------- D: reload, Continue Journey
  if (!(await openMenu(`${origin}/`, "reload"))) throw new Error("the main menu did not come up after a reload either");
  await sleep(2500);
  const menu1 = await page.evaluate(() => ({ cta: document.querySelector(".cn-cta-menu")?.textContent ?? null, items: [...document.querySelectorAll(".cn-menu-item")].map(b => b.dataset.menu ?? b.textContent) }));
  check("D1 after a reload the menu offers Continue Journey (and New Journey)", /Continue Journey/.test(menu1.cta ?? "") && menu1.items.some(t => /new/i.test(t)), menu1);
  await shot("11-main-menu-continue");
  await page.click(".cn-cta-menu");
  const t1 = Date.now();
  await bootWait("continue");
  facts.boot_continue_s = +((Date.now() - t1) / 1000).toFixed(1);
  s = await waitFor(x => x.stage && !x.cin && x.fade === 0, 20, "resumed");
  const films1 = await page.evaluate(() => window.__odyssey.films());
  check("D2 Continue resumes at the same stage, crew and arms, no film replayed", s?.stage === "footprints" && s.crew.rescued === 1 && s.armed && films1.length === 0, { stage: s?.stage, crew: s?.crew, armed: s?.armed, films: films1, seconds: facts.boot_continue_s });
  const feet1 = await page.evaluate(() => [window.__world.feet.x, window.__world.feet.z]);
  check("D3 the hero stands where the save left him", saved1?.position && Math.hypot(feet1[0] - saved1.position[0], feet1[1] - saved1.position[2]) < 1.5, { feet: feet1.map(v => +v.toFixed(2)), saved: saved1?.position?.map(v => +v.toFixed(2)) });
  stopAfter("D");

  // ------------------------------------------------------------- E: a story encounter sent to the arcade, quit
  const arcadeBefore = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => /arcade|progress|medal|voyage/i.test(k)).map(k => [k, localStorage.getItem(k)])));
  await page.evaluate(() => sessionStorage.setItem("farshore:campaign-encounter", JSON.stringify({ token: "phase5acceptance", chapter: "prologue", encounter: "harness-check", trial: "cyclops", issuedAt: Date.now() })));
  await page.goto(`${origin}/?campaign=phase5acceptance`, { waitUntil: "domcontentloaded", timeout: 180000 });
  const banner = await page.waitForSelector(".cn-campaign-banner", { timeout: 60000 }).then(() => true, () => false);
  await sleep(1500);
  check("E1 the arcade opens the trial as a story encounter (banner)", banner, await page.evaluate(() => document.querySelector(".cn-campaign-banner")?.textContent ?? null));
  await shot("12-story-encounter-brief");
  await page.click(".cn-campaign-banner button");
  await page.waitForURL(/\/odyssey/, { timeout: 60000 });
  await bootWait("back-from-arcade");
  s = await waitFor(x => x.stage && !x.cin && x.fade === 0, 20, "back from the arcade");
  const session = await page.evaluate(() => ({ ticket: sessionStorage.getItem("farshore:campaign-encounter"), result: sessionStorage.getItem("farshore:campaign-encounter-result"), url: location.pathname + location.search }));
  const arcadeAfter = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => /arcade|progress|medal|voyage/i.test(k)).map(k => [k, localStorage.getItem(k)])));
  check("E2 quitting returns to the journey unchanged (ticket consumed, nothing won)", s?.stage === "footprints" && !session.ticket && !session.result && session.url === "/odyssey", { stage: s?.stage, ...session });
  check("E3 the arcade's own progress is untouched by the story encounter", JSON.stringify(arcadeBefore) === JSON.stringify(arcadeAfter), { keys: Object.keys(arcadeAfter) });
  await openMenu(`${origin}/?campaign=forged-token-000`, "forged-token");
  await sleep(1500);
  check("E4 a forged token opens no story encounter", !(await page.$(".cn-campaign-banner")));
  await page.goto(`${origin}/odyssey`, { waitUntil: "domcontentloaded", timeout: 180000 });
  await bootWait("resume-after-arcade");
  await waitFor(x => x.stage && !x.cin && x.fade === 0, 20, "resumed");

  // ------------------------------------------------------------- F: the grove ambush
  await page.evaluate(() => window.__odyssey.zone("grove-edge"));
  s = await waitFor(x => x.stage === "defend" && x.ward, 15, "defend");
  check("F1 at the grove's edge: Defend Elpenor (the ambush wakes)", s?.stage === "defend" && !!s.ward, { stage: s?.stage, objective: s?.objective, ward: s?.ward });
  await sleep(2600);
  await shot("13-ambush");
  await fight(6);
  const hurtFoes = await page.evaluate(() => window.__odyssey.controller.scouts.map(f => Math.round(f.health)));
  await page.keyboard.press("Escape");
  const paused = await waitPhase(["paused"], 10);
  await sleep(500);
  await shot("14-pause-menu");
  check("F2 Escape pauses: Resume Journey, Restart Checkpoint, Return to Main Menu", paused === "paused" && !!(await page.$("text=Restart Checkpoint")) && !!(await page.$("text=Resume Journey")) && !!(await page.$("text=Return to Main Menu")));
  await page.click("[role=tab]:has-text(\"Journey\")");
  await sleep(300);
  check("F3 the pause menu's Journey tab shows the timeline", !!(await page.$(".od-timeline")));
  await page.click("text=Restart Checkpoint");
  await sleep(300);
  await page.click(".ow-confirm >> text=Restart");
  // The restart fades out, puts the checkpoint back, fades in; the fight wakes a moment later.
  const faded = await waitFor(x => x.fade >= 0.9, 5, "restart fade-out");
  s = await waitFor(x => x.phase === "playing" && x.fade === 0 && x.stage === "defend", 20, "restarted");
  const backAt = Date.now();
  let restarted = null;
  for (let i = 0; i < 60; i++) {
    restarted = await page.evaluate(() => ({ foes: window.__odyssey.controller.scouts.map(f => ({ hp: Math.round(f.health), max: f.maxHealth, dormant: f.dormant })), active: window.__odyssey.controller.ambush.active, hero: window.__odyssey.controller.hero.core.health }));
    if (restarted.active && restarted.foes.every(f => !f.dormant)) break;
    await sleep(100);
  }
  facts.restart_fight_wakes_after_s = +((Date.now() - backAt) / 1000).toFixed(1);
  check("F4 Restart Checkpoint mid-fight: the ambush starts over at full strength", !!faded && s?.stage === "defend" && restarted.active && restarted.foes.every(f => f.hp === f.max && !f.dormant) && restarted.hero === 100, { before: hurtFoes, after: restarted, wakes_after_s: facts.restart_fight_wakes_after_s });
  facts.resources_after_restart = await resources();
  const fightStart = Date.now();
  facts.frames_ambush = null;
  const sampler = frameSample(600).then(v => (facts.frames_ambush = { ...v, renderer: "during the ambush, the bot fighting" }));
  const f1 = await fight(150);
  await sampler;
  s = await waitFor(x => x.stage === "elpenor", 15, "elpenor");
  facts.ambush = { seconds: +((Date.now() - fightStart) / 1000).toFixed(1), counts: f1?.counts, hero_health: f1?.health };
  check("F5 the ambush is won with the real keys (J strike, K shield, W move)", s?.stage === "elpenor" && f1?.counts.hits > 0, facts.ambush);
  check("F6 frame time sampled during the fight (600 frames)", !!facts.frames_ambush, facts.frames_ambush);
  await shot("15-ambush-won");

  // ------------------------------------------------------------- G: Elpenor, the ruins, the Warden
  const p3 = await approach(await crewAt("elpenor"), "Elpenor");
  check("G1 the prompt names Elpenor", !!p3, p3);
  await page.keyboard.press("KeyE");
  s = await waitFor(x => x.stage === "ruins", 15, "ruins");
  check("G2 Elpenor rescued: crew 2 / 3, Find Eurylochus", s?.stage === "ruins" && s.crew.rescued === 2, { stage: s?.stage, crew: s?.crew, objective: s?.objective });
  await page.evaluate(() => window.__odyssey.zone("temple-steps"));
  s = await waitFor(x => x.film === "warden-intro", 15, "warden film");
  await sleep(6000);
  await shot("16-warden-intro");
  s = await waitFor(x => x.stage === "warden" && !x.film && !x.cin && x.boss, 30, "warden fight");
  check("G3 the Warden's film, then his fight (boss bar)", !!s?.boss, s?.boss);
  await sleep(1500);
  for (let i = 0; i < 8; i++) { await page.evaluate(() => window.__odyssey.hurtHero(30)); await sleep(450); if ((await od()).defeated) break; }
  s = await waitFor(x => x.defeated, 5, "fallen");
  await shot("17-fallen");
  s = await waitFor(x => !x.defeated && x.fade === 0 && x.boss && x.phase === "playing", 30, "back at the checkpoint");
  const wardenFilms = (await page.evaluate(() => window.__odyssey.films())).filter(f => f.id === "warden-intro").length;
  check("G4 a defeat returns to the checkpoint quickly, boss at full health, no film replayed", s?.boss?.health === s?.boss?.max && s?.health === 100 && wardenFilms === 1, { boss: s?.boss, health: s?.health, warden_films: wardenFilms });
  let won = false;
  facts.warden_attempts = [];
  for (let attempt = 0; attempt < 3 && !won; attempt++) {
    await sleep(2500);
    const t = Date.now();
    const r = await fight(150);
    s = await waitFor(x => x.stage === "eurylochus" || x.defeated, 10, "warden result");
    won = s?.stage === "eurylochus";
    facts.warden_attempts.push({ won, seconds: +((Date.now() - t) / 1000).toFixed(1), counts: r?.counts, hero_health: r?.health });
    if (!won) await waitFor(x => !x.defeated && x.fade === 0 && x.phase === "playing", 30, "retry");
  }
  check("G5 the Warden of the Shore is defeated with the real keys", won, facts.warden_attempts);
  await shot("18-warden-defeated");

  // ------------------------------------------------------------- H: Eurylochus, the boat, the chapter's end
  const p4 = await approach(await crewAt("eurylochus"), "Eurylochus");
  check("H1 the prompt names Eurylochus", !!p4, p4);
  await page.keyboard.press("KeyE");
  s = await waitFor(x => x.film === "lotus-clue" && x.filmT > 3, 20, "clue film");
  await shot("19-lotus-clue");
  s = await waitFor(x => x.stage === "regroup" && !x.film && !x.cin, 30, "regroup");
  check("H2 the lotus clue film, then Return to the beach with your crew (3 / 3)", s?.stage === "regroup" && s.crew.rescued === 3, { stage: s?.stage, crew: s?.crew, objective: s?.objective });
  await page.evaluate(() => { const set = window.__odyssey.controller.set; const b = set.boatAt, c = set.boat.root.position; const dx = b.x - c.x, dz = b.z - c.z, l = Math.hypot(dx, dz); window.__odyssey.teleport(b.x + dx / l * 1.4, b.z + dz / l * 1.4, Math.atan2(-dx, -dz)); });
  s = await waitFor(x => x.prompt?.id === "ships-boat", 5, "boat prompt");
  check("H3 at the boat alone, it waits for the crew", !!s?.prompt?.blocked, s?.prompt);
  await shot("20-boat-waiting");
  const walk = Date.now();
  s = await waitFor(x => x.prompt?.id === "ships-boat" && !x.prompt.blocked, 120, "crew at the boat");
  facts.crew_walk_s = +((Date.now() - walk) / 1000).toFixed(1);
  check("H4 the crew walk back on their own and the boat can launch", !!s, { seconds: facts.crew_walk_s });
  await shot("21-crew-at-boat");
  await page.keyboard.press("KeyE");
  s = await waitFor(x => x.film === "departure" && x.filmT > 5, 20, "departure");
  await shot("22-departure");
  s = await waitFor(x => x.map !== null && x.map > 0.5, 30, "journey map");
  check("H5 the departure film, then the journey map", s?.map > 0.5, { map: s?.map });
  await shot("23-journey-map");
  s = await waitFor(x => x.title && /Flowers of Oblivion/i.test(x.title) && x.map === null, 20, "chapter title");
  check("H6 the title: CHAPTER I / THE FLOWERS OF OBLIVION", !!s, s?.title);
  await sleep(1500);
  await shot("24-chapter-title");
  s = await waitFor(x => !!x.end, 20, "end card");
  check("H7 the chapter's end card (crew 3, Chapter I next)", s?.end?.crew === 3 && /Flowers of Oblivion/.test(s?.end?.next?.title ?? ""), s?.end);
  await sleep(1000);
  await shot("25-chapter-end");
  const saved2 = await slot("main");
  check("H8 the journey is saved at Chapter I with the Prologue complete", saved2?.chapter === "chapter-1" && saved2.completed.includes("prologue"), saved2);
  facts.resources_end = await resources();

  // ------------------------------------------------------------- I: Chapter Select, a replay, New Journey's confirmation
  await page.click("text=Return to the main menu");
  await page.waitForURL(u => new URL(u).pathname === "/", { timeout: 60000 });
  if (!(await waitMenu("end-card"))) throw new Error("the main menu did not come up after the end card");
  await sleep(2500);
  const menu2 = await page.evaluate(() => ({ cta: document.querySelector(".cn-cta-menu")?.textContent ?? null }));
  // Chapter I is not built: the menu names where the journey waits and offers no Continue (nothing to play yet).
  check("I1 the menu names the journey at Chapter I (no Continue while the chapter is unbuilt)", !/Continue Journey/.test(menu2.cta ?? "") && /Chapter I: The Flowers of Oblivion/.test(menu2.cta ?? ""), menu2);
  await page.click(".cn-cta-menu");
  await page.waitForSelector(".od-screen", { timeout: 60000 });
  await sleep(800);
  check("I2 Continue at an unbuilt chapter waits there (saved, Chapter Select offered)", !!(await page.$("text=still being charted")) && !!(await page.$("text=Chapter Select")));
  await shot("26-journey-waits");
  await page.click("text=Chapter Select");
  await page.waitForSelector(".od-chapters", { timeout: 30000 });
  await sleep(600);
  const chapters = await page.$$eval(".od-chapters > li", els => els.map(e => e.dataset.status));
  check("I3 Chapter Select: the Prologue open for replay, Chapters I-VIII and the Epilogue charted later", chapters[0] === "open" && chapters.length === 10 && chapters.slice(1).every(c => c !== "open"), chapters);
  await shot("27-chapter-select");
  await page.click(".od-chapters > li:first-child button");
  await bootWait("replay");
  s = await waitFor(x => x.film === "against-the-tide" && x.filmT > 2, 30, "replay storm");
  await page.keyboard.press("Escape");
  await sleep(250);
  const armed = await od();
  await shot("28-skip-armed");
  await page.keyboard.press("Escape");
  s = await waitFor(x => x.stage === "wreckage" && !x.film && !x.cin, 20, "after the skip");
  const films2 = await page.evaluate(() => window.__odyssey.films());
  check("I4 the storm skips on a second press (the first arms it) and lands on the beach", armed.skipArmed && s?.stage === "wreckage" && films2.some(f => f.id === "against-the-tide" && f.skipped), { armed: armed.skipArmed, stage: s?.stage, films: films2 });
  await sleep(1500);
  const replay = await slot("replay");
  const main3 = await slot("main");
  check("I5 the replay saves to its own slot; the main journey is untouched", replay?.chapter === "prologue" && main3?.chapter === "chapter-1" && main3.savedAt === saved2.savedAt, { replay, main: main3 });
  await page.goto(`${origin}/odyssey?new=1`, { waitUntil: "domcontentloaded", timeout: 180000 });
  await page.waitForSelector(".od-begin", { timeout: 60000 });
  await page.click(".od-begin");
  await sleep(400);
  const confirm = !!(await page.$("text=Keep my journey"));
  await shot("29-new-journey-confirm");
  await page.click("text=Keep my journey");
  await sleep(400);
  const main4 = await slot("main");
  check("I6 New Journey over a journey asks first; keeping it changes nothing", confirm && main4?.savedAt === saved2.savedAt, { confirm, main: main4?.chapter });

  // ------------------------------------------------------------- J: WebGL 2
  await page.goto(`${origin}/odyssey?stage=defend&backend=webgl2`, { waitUntil: "domcontentloaded", timeout: 180000 });
  const gl = await bootWait("webgl2");
  await waitFor(x => x.stage === "defend" && x.fade === 0, 30, "webgl2 defend");
  const glr = await renderer();
  check("J1 the prologue boots on WebGL 2 (a development run, never saved)", gl === "playing" && glr.backend === "webgl2", glr);
  await sleep(2600);
  const gfight = fight(25);
  facts.frames_ambush_webgl2 = { ...(await frameSample(600)), renderer: glr };
  await gfight;
  check("J2 frame time sampled in the ambush on WebGL 2 (600 frames)", true, facts.frames_ambush_webgl2);
  await shot("30-webgl2-ambush");
  const main5 = await slot("main");
  check("J3 the development run left the journey alone", main5?.savedAt === saved2.savedAt, main5?.chapter);
} catch (err) {
  if (err?.planned) console.log(err.message);
  else check("script", false, String(err?.stack ?? err).slice(0, 800));
  await shot("zz-failure").catch(() => {});
} finally {
  facts.console_errors = errors.slice(0, 40);
  facts.console_error_detail = errorDetail.slice(0, 12);
  facts.depth_stacks = depthStacks.slice(0, 6);
  facts.stalls = stalls;
  check("Z1 no console errors", errors.length === 0, errors.slice(0, 5));
  const passed = results.filter(r => r.ok).length;
  await writeFile(path.join(staging, "acceptance.json"), JSON.stringify({ when: new Date().toISOString(), origin, passed, total: results.length, results, facts }, null, 2));
  await browser.close();
  for (const f of await readdir(staging)) await copyFile(path.join(staging, f), path.join(out, f));
  console.log(`\n${passed}/${results.length} passed; ${errors.length} console errors. Written to ${out}`);
}
