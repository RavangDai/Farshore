// M4.5 voyage: whole-film frame times per quality tier, measured in a real browser.
//
// For each tier and route the film plays through the fade and every
// requestAnimationFrame interval is recorded, with the GPU time of each frame
// (EXT_disjoint_timer_query_webgl2), the most draw calls and active triangles in one frame, every stall
// over 100 ms (with the film time it happened at), and every shader effect created during playback
// (there should be none: the scene compiles everything before the film starts).
//
//   npm run dev (or any build serving the game), then:
//   node scripts/measure-voyage-performance.mjs [tiers] [routes]
//     tiers   comma list of low, medium, high, cinematic (default: all four)
//     routes  comma list of destination trial ids (default: cyclops,aeolus,scylla,bow)
//   env:
//     FARSHORE_BASE=<url>           default http://localhost:3000
//     FARSHORE_PLAYWRIGHT=<path to playwright-core index.mjs>  (default: playwright-core)
//     FARSHORE_EDGE=<browser executable>  default: Microsoft Edge on Windows
//     VSYNC=1                       keep the display's frame cap (default: uncapped, to measure headroom)
//     FARSHORE_VIEWPORT=1920x1080    override the default 1366x768 capture
//     OUT=<file>                    default .tmp/m45-review/perf-voyage[-vsync].json
//
// Needs a development build: it drives the film through window.__farshore.voyage and window.farshoreVoyage,
// which production builds do not expose. Each tier gets a fresh page; the routes then play one after another
// in it, as a player's crossings would. A key press first unlocks the audio, as a player's input always has by
// the time a crossing starts: the film's sounds are part of its cost (with the audio locked they never play).
import fs from "node:fs";
import path from "node:path";

const { chromium } = await import(process.env.FARSHORE_PLAYWRIGHT ?? "playwright-core");
const [tierArg = "low,medium,high,cinematic", routeArg = "cyclops,aeolus,scylla,bow"] = process.argv.slice(2);
const BASE = process.env.FARSHORE_BASE ?? "http://localhost:3000";
const VSYNC = !!process.env.VSYNC;
const OUT = process.env.OUT ?? path.resolve(import.meta.dirname, "..", ".tmp", "m45-review", `perf-voyage${VSYNC ? "-vsync" : ""}.json`);
const viewport = (process.env.FARSHORE_VIEWPORT ?? "1366x768").split("x").map(Number);
if (viewport.length !== 2 || viewport.some(size => !Number.isInteger(size) || size <= 0)) throw new Error("Expected a viewport like 1920x1080");
const ORDER = ["lotus", "cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"];

const browser = await chromium.launch({
  executablePath: process.env.FARSHORE_EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", ...(VSYNC ? [] : ["--disable-gpu-vsync", "--disable-frame-rate-limit"])],
});
const out = { when: new Date().toISOString(), base: BASE, vsync: VSYNC, viewport, renderer: null, runs: [] };
fs.mkdirSync(path.dirname(OUT), { recursive: true });

for (const tier of tierArg.split(",")) {
  const context = await browser.newContext({ viewport: { width: viewport[0], height: viewport[1] } });
  // The attempts API needs a database; the film does not.
  await context.route("**/api/attempts**", route => route.fulfill({ status: 200, contentType: "application/json", body: "{\"attempts\":[]}" }));
  await context.addInitScript(t => { window.__farshoreVoyageTier = t; }, tier);
  const page = await context.newPage();
  const warnings = [];
  page.on("console", message => {
    if (message.type() === "warning" || message.type() === "error") warnings.push(message.text());
  });
  page.on("pageerror", error => warnings.push(error.message));
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 240000 });
  await page.waitForFunction(() => !!window.__farshore, null, { timeout: 240000 });
  await page.keyboard.press("Shift");
  out.renderer ??= await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    return gl ? gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : "no WebGL2";
  });
  for (const to of routeArg.split(",")) {
    const i = ORDER.indexOf(to);
    if (i < 1) throw new Error(`No crossing ends at "${to}"`);
    const firstWarning = warnings.length;
    const started = Date.now();
    await page.evaluate(([from, dest, cleared]) => { delete window.farshoreVoyage; window.__farshore.voyage(from, dest, cleared); }, [ORDER[i - 1], to, ORDER.slice(0, i)]);
    await page.waitForFunction(() => !!window.farshoreVoyage, null, { timeout: 45000 }).catch(error => {
      throw new Error(`${tier} / ${to} never entered the 3D voyage. ${warnings.slice(firstWarning).join("\n")}`, { cause: error });
    });
    const readyMs = Date.now() - started;
    const audio = await page.evaluate(() => window.__farshore.audio?.()?.state ?? null);
    const run = await page.evaluate(() => new Promise(resolve => {
      const v = window.farshoreVoyage, world = v.world, scene = world.scene, engine = scene.getEngine(), gl = engine._gl;
      const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
      const gpu = [], pending = [], effectRequests = [];
      let draws = 0, tris = 0, effects = 0;
      const cachedEffectCount = Object.keys(engine._compiledEffects).length;
      const createEffect = engine.createEffect.bind(engine);
      engine.createEffect = (...args) => {
        effects++;
        if (effectRequests.length < 8) {
          const [shader, options] = args;
          effectRequests.push({ time: +v.time().toFixed(3), shader: shader?.vertex ?? shader, defines: options?.defines });
        }
        return createEffect(...args);
      };
      const render = world.render.bind(world);
      world.render = t => {
        let query = null;
        if (ext && pending.length < 4) { query = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, query); }
        const before = engine._drawCalls?.current ?? 0;
        render(t);
        if (query) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(query); }
        for (let k = pending.length - 1; k >= 0; k--) {
          const q = pending[k];
          if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue;
          if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
          gl.deleteQuery(q);
          pending.splice(k, 1);
        }
        draws = Math.max(draws, (engine._drawCalls?.current ?? 0) - before);
        tris = Math.max(tris, Math.round(scene.getActiveIndices() / 3));
      };
      const at = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2); };
      v.seek(0);
      v.hold(false);
      const frames = [], stalls = [];
      let last = 0;
      const tick = now => {
        if (last) {
          frames.push(now - last);
          if (now - last > 100) stalls.push([+v.time().toFixed(2), Math.round(now - last)]);
        }
        last = now;
        if (v.time() < v.duration - 0.2) { requestAnimationFrame(tick); return; }
        world.render = render;
        engine.createEffect = createEffect;
        resolve({
          frames: frames.length,
          fpsMean: +(1000 * frames.length / frames.reduce((a, b) => a + b, 0)).toFixed(1),
          median: at(frames, 0.5), p95: at(frames, 0.95), p99: at(frames, 0.99), max: at(frames, 1),
          over16: frames.filter(x => x > 16.7).length, over33: frames.filter(x => x > 33.4).length,
          gpuMedian: at(gpu, 0.5), gpuP95: at(gpu, 0.95),
          draws, tris, effectsCreated: effects, newPrograms: Object.keys(engine._compiledEffects).length - cachedEffectCount,
          effectRequests, stalls, stats: v.stats?.(),
          heapMB: performance.memory?.usedJSHeapSize ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
        });
      };
      requestAnimationFrame(tick);
    }));
    out.runs.push({ tier, to, readyMs, audio, warnings: warnings.slice(firstWarning), ...run });
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    console.log(`${tier.padEnd(9)} ${to.padEnd(8)} median ${run.median} ms  p95 ${run.p95}  p99 ${run.p99}  max ${run.max}  GPU ${run.gpuMedian}/${run.gpuP95}  draws ${run.draws}  tris ${run.tris}  new programs ${run.newPrograms} (${run.effectsCreated} effect requests)  audio ${audio}  ready ${readyMs} ms  stalls ${JSON.stringify(run.stalls)}`);
    await page.keyboard.press("Escape");
    await page.waitForSelector(".fs-voyage", { state: "detached", timeout: 15000 }).catch(() => {});
  }
  await context.close();
}
console.log(`Wrote ${OUT}`);
await browser.close();
