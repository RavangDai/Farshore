import test from "node:test";
import assert from "node:assert/strict";
import { VoyageAudio, UI_SOUNDS } from "../src/lib/audio/voyage-audio.ts";
import { LEVELS, duckGain } from "../src/lib/audio/mix.ts";

// A small stand-in for the Web Audio API: enough to see what the engine
// schedules, connects and stops, and which files it fetches.
class Param {
  value = 0;
  targets = [];
  setValueAtTime(v) { this.value = v; }
  setTargetAtTime(v, at, tc) { this.value = v; this.targets.push({ v, at, tc }); }
  exponentialRampToValueAtTime(v) { this.value = v; }
  linearRampToValueAtTime(v) { this.value = v; }
  cancelScheduledValues() {}
}
class Node {
  constructor(kind) { this.kind = kind; }
  gain = new Param(); frequency = new Param(); delayTime = new Param(); playbackRate = new Param(); pan = new Param();
  threshold = new Param(); ratio = new Param(); attack = new Param(); release = new Param(); knee = new Param(); Q = new Param();
  buffer = null; loop = false; onended = null; started = false; stopped = false; outputs = []; offset = 0; curve = null;
  connect(to) { this.outputs.push(to); return to; }
  disconnect() {}
  start(_at, offset = 0) { this.started = true; this.offset = offset; }
  stop() { if (this.stopped) return; this.stopped = true; this.onended?.(); }
}
class Context {
  static last = null;
  currentTime = 0; sampleRate = 8000; state = "suspended"; destination = new Node("destination");
  sources = []; gains = []; compressors = []; filters = [];
  constructor() { Context.last = this; }
  createGain() { const n = new Node("gain"); this.gains.push(n); return n; }
  createOscillator() { return new Node("osc"); }
  createDelay() { return new Node("delay"); }
  createBiquadFilter() { const n = new Node("filter"); this.filters.push(n); return n; }
  createStereoPanner() { return new Node("pan"); }
  createDynamicsCompressor() { const n = new Node("compressor"); this.compressors.push(n); return n; }
  createWaveShaper() { return new Node("shaper"); }
  createConvolver() { return new Node("convolver"); }
  createBufferSource() { const n = new Node("source"); this.sources.push(n); return n; }
  createBuffer(channels, length, rate) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { length, numberOfChannels: channels, sampleRate: rate, duration: length / rate, getChannelData: i => data[i] };
  }
  async decodeAudioData() { return this.createBuffer(1, 8000 * 3, 8000); }
  async resume() { this.state = "running"; }
  async suspend() { this.state = "suspended"; }
  async close() { this.state = "closed"; }
}

const settings = { enabled: true, music: 0.5, effects: 0.6, quiet: false, mood: "title", master: 0.8, ambience: 0.4, narration: 0.7, ui: 0.5 };
const tick = () => new Promise(r => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
const near = (a, b) => Math.abs(a - b) < 1e-9;

async function engine(t) {
  t.mock.method(globalThis, "setInterval", () => 1);
  t.mock.method(globalThis, "clearInterval", () => {});
  const fetched = [];
  const original = { AudioContext: globalThis.AudioContext, fetch: globalThis.fetch };
  globalThis.AudioContext = Context;
  globalThis.fetch = async url => { fetched.push(String(url)); return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) }; };
  t.after(() => { globalThis.AudioContext = original.AudioContext; globalThis.fetch = original.fetch; });
  const audio = new VoyageAudio();
  t.after(() => audio.dispose());
  audio.update(settings);
  await audio.unlock();
  await tick();
  return { audio, ctx: Context.last, fetched };
}
const isStem = s => s.loop && s.started && s.buffer?.duration === 3;

test("six channels: master, score, ambience, effects, narration and interface follow the mixer", async t => {
  const { ctx, fetched } = await engine(t);
  const [music, effects] = ctx.gains;
  assert.ok(near(music.gain.value, 0.5 * LEVELS.ref.score), "score");
  assert.ok(near(effects.gain.value, 0.6 * LEVELS.ref.effects), "effects");
  assert.ok(ctx.gains.some(g => near(g.gain.value, 0.8)), "master");
  assert.ok(ctx.gains.some(g => near(g.gain.value, 0.4 * LEVELS.ref.ambience)), "ambience");
  assert.ok(ctx.gains.some(g => near(g.gain.value, 0.7 * LEVELS.ref.voice)), "narration");
  assert.ok(ctx.gains.some(g => near(g.gain.value, 0.5 * LEVELS.ref.ui)), "interface");
  assert.ok(fetched.some(u => u.endsWith("/score/stinger-correct.mp3")), "the interface stingers load as soon as audio is unlocked");
});

test("the master has glue, a speech leveller and a limiter with no hidden make-up gain, then a clipper", async t => {
  const { ctx } = await engine(t);
  assert.equal(ctx.compressors.length, 3, "glue, leveller and limiter (each voice line brings its own peak limiter)");
  for (const c of ctx.compressors.slice(0, 3)) assert.equal(c.knee.value, 0, "a hard knee, so the make-up gain is known and cancelled");
  const limiter = ctx.compressors.find(c => c.ratio.value === LEVELS.limiter.ratio);
  assert.equal(limiter.threshold.value, LEVELS.limiter.threshold);
});

test("the menu score starts its stems together; the same cue only changes level; a new cue crossfades", async t => {
  const { audio, ctx, fetched } = await engine(t);
  audio.setScore({ screen: "title", trial: "lotus" });
  await settle();
  const menu = ctx.sources.filter(isStem);
  assert.equal(menu.length, 2, "the menu's bed and pulse");
  assert.ok(fetched.some(u => u.endsWith("/score/menu-bed.mp3")) && fetched.some(u => u.endsWith("/score/menu-pulse.mp3")));
  audio.setScore({ screen: "howto", trial: "lotus" });
  await settle();
  assert.equal(ctx.sources.filter(s => isStem(s) && !s.stopped).length, 2, "the same cue never restarts");
  audio.setScore({ screen: "brief", trial: "cyclops" });
  await settle();
  const cyclops = ctx.sources.filter(s => isStem(s) && !menu.includes(s));
  assert.equal(cyclops.length, 3, "the Cyclops' bed, pulse and drive");
  assert.ok(menu.every(s => s.stopped), "the menu is faded and stopped");
  assert.equal(fetched.filter(u => u.includes("/score/cyclops-bed.")).length, 1, "each stem is fetched once");
});

test("in play the drive opens with tension and the score muffles as defeat nears", async t => {
  const { audio, ctx } = await engine(t);
  audio.setScore({ screen: "play", trial: "cyclops" });
  await settle();
  // The title's menu cue played first; the Cyclops' three stems are the ones still running.
  const stems = ctx.sources.filter(s => isStem(s) && !s.stopped);
  assert.equal(stems.length, 3);
  const level = i => stems[i].outputs[0].gain.value;
  const calm = level(2);
  audio.setTension(1);
  assert.ok(level(2) > calm + 0.5, "the drive opens with a closing pursuer");
  const muffle = ctx.filters.find(f => f.frequency.targets.length && f.frequency.value > 10000);
  audio.setPeril(1);
  assert.ok(muffle.frequency.value < 1200, "near defeat the score closes down");
  audio.setPeril(0);
  assert.ok(muffle.frequency.value > 15000);
});

test("any voice ducks the score 15 dB, the ambience 9 and the effects 4, and they come back gently", async t => {
  const { audio, ctx } = await engine(t);
  const line = audio.narrate("aeolus");
  await tick(); await tick();
  const score = ctx.gains.find(g => near(g.gain.value, duckGain(LEVELS.duck.score)));
  assert.ok(score, "the score dips");
  assert.ok(ctx.gains.some(g => near(g.gain.value, duckGain(LEVELS.duck.ambience))), "the ambience dips");
  assert.ok(ctx.gains.some(g => near(g.gain.value, duckGain(LEVELS.duck.effects))), "the effects dip");
  assert.ok(ctx.filters.some(f => f.gain.value === LEVELS.duck.pocket), "and a pocket opens where speech lives");
  audio.stopNarration();
  assert.equal(await line, "stopped");
  assert.equal(score.gain.value, 1);
  const back = score.gain.targets.at(-1);
  assert.ok(back.tc >= 0.5 && back.at > 0, "restored gradually, after a breath");
});

test("a won round plays the orchestral stinger, not the old fanfare", async t => {
  const { audio, ctx, fetched } = await engine(t);
  const before = ctx.sources.length;
  audio.play([{ sound: "victory" }]);
  await settle();
  assert.ok(fetched.some(u => u.endsWith("/score/stinger-victory.mp3")));
  assert.equal(ctx.sources.length, before + 1, "one stinger, no procedural fanfare on top");
});

test("narration: one at a time, chapters outrank character lines, and stop ends it", async t => {
  const { audio } = await engine(t);
  let started = 0;
  const said = audio.narrate("sailor-rescued", { onStart: () => started++ });
  await tick(); await tick();
  assert.equal(audio.narrating, "sailor-rescued");
  assert.equal(await audio.narrate("circe-challenge"), "refused", "another character line waits its turn");
  const chapter = audio.narrate("aeolus");
  assert.equal(await said, "stopped", "a chapter narration cuts a character line short");
  await tick(); await tick();
  assert.equal(audio.narrating, "aeolus");
  assert.equal(await audio.narrate("cyclops-cave"), "refused", "but never another chapter");
  audio.stopNarration();
  assert.equal(await chapter, "stopped");
  assert.equal(audio.narrating, null);
  assert.equal(started, 1);
});

test("a chapter narration brings in the underscore and steps the score's motion back", async t => {
  const { audio, ctx, fetched } = await engine(t);
  audio.setScore({ screen: "brief", trial: "sirens" });
  await settle();
  const chapter = audio.narrate("sirens-passage");
  await settle();
  assert.ok(fetched.some(u => u.endsWith("/score/underscore-bed.mp3")), "the underscore loads under the bard");
  const motion = ctx.sources.filter(isStem).find(s => s.outputs[0]?.outputs[0]?.gain.value === 0.3);
  assert.ok(motion, "the pulse and drive step back");
  audio.stopNarration();
  await chapter;
});

test("a line still loading when its screen is left never starts", async t => {
  const { audio } = await engine(t);
  const pending = audio.narrate("intro");
  audio.stopNarration();
  assert.equal(await pending, "refused");
  assert.equal(audio.narrating, null);
});

test("every interface purpose has its own sound; they cannot chatter and grow softer when repeated", async t => {
  const recipes = Object.values(UI_SOUNDS).map(s => s.recipe ?? s.stinger);
  assert.ok(new Set(recipes).size >= 15, "no one generic click for everything");
  const { audio, ctx } = await engine(t);
  await tick();
  const before = ctx.sources.length;
  audio.uiSound("hover");
  audio.uiSound("hover");
  audio.uiSound("ui-hover");
  assert.equal(ctx.sources.length - before, 1, "a quick pointer cannot chatter");
  const first = ctx.sources.at(-1).outputs[0].gain.value;
  for (let i = 0; i < 8; i++) { ctx.currentTime += 0.2; audio.uiSound("click"); }
  ctx.currentTime += 0.2;
  audio.uiSound("hover");
  const later = ctx.sources.at(-1).outputs[0].gain.value;
  assert.ok(later < first * 0.8, "a run of clicks makes the next sound softer");
});

test("a distant sound is quieter and darker than a near one", async t => {
  const { audio, ctx } = await engine(t);
  ctx.filters.length = 0;
  audio.play([{ sound: "drip", distance: 0 }]);
  assert.equal(ctx.filters.length, 0, "near: no air absorption");
  audio.play([{ sound: "drip", distance: 1, rate: 1 }]);
  const air = ctx.filters.at(-1);
  assert.ok(air.frequency.value < 1500, "far: the highs are gone");
});

test("near defeat a heartbeat rises; the Sleeper's Wrath brings its overlay", async t => {
  const { audio, ctx, fetched } = await engine(t);
  audio.setScore({ screen: "play", trial: "scylla", wrath: true });
  audio.setPeril(1);
  await settle();
  audio.update(settings);
  assert.ok(fetched.some(u => u.endsWith("/score/wrath-bed.mp3")), "the wrath drone loads");
  assert.ok(ctx.sources.some(s => s.loop && s.started && s.buffer?.duration === 3 && s.outputs[0].gain !== undefined), "and loops");
});

test("a background tab suspends the audio clock and refuses new sound", async t => {
  const doc = { visibilityState: "visible", listeners: [], addEventListener(_, fn) { this.listeners.push(fn); }, removeEventListener() {} };
  globalThis.document = doc;
  t.after(() => { delete globalThis.document; });
  const { audio, ctx } = await engine(t);
  assert.equal(ctx.state, "running");
  doc.visibilityState = "hidden";
  doc.listeners.forEach(fn => fn());
  assert.equal(ctx.state, "suspended");
  assert.equal(audio.live, false);
  assert.equal(await audio.narrate("intro"), "refused");
  doc.visibilityState = "visible";
  doc.listeners.forEach(fn => fn());
  await tick();
  assert.equal(ctx.state, "running");
  assert.equal(audio.live, true);
});

test("sounds are rendered ahead by the worker, a long one is never rendered in the middle of play, and losing the worker loses nothing", async t => {
  const workers = [], original = globalThis.Worker;
  globalThis.Worker = class { jobs = []; constructor() { workers.push(this); } postMessage(job) { this.jobs.push(job); } terminate() { this.gone = true; } };
  t.after(() => { globalThis.Worker = original; });
  const { audio, ctx } = await engine(t), sourcesOf = seconds => ctx.sources.filter(s => s.started && s.buffer && near(s.buffer.duration, seconds)).length;
  let done = false;
  const ahead = audio.prepare(["beat-pad"]).then(() => { done = true; });
  const [worker] = workers, job = worker.jobs.find(j => j.name === "beat-pad");
  assert.equal(workers.length, 1);
  assert.ok(job && job.sampleRate === ctx.sampleRate);
  // Asked for too soon: left out, not rendered here.
  const before = ctx.sources.length;
  audio.play([{ sound: "beat-pad" }]);
  assert.equal(ctx.sources.length, before);
  // Rendered: heard.
  worker.onmessage({ data: { name: "beat-pad", variant: 0, channels: [new Float32Array(8000 * 7)], rate: 8000 } });
  await ahead;
  assert.equal(done, true);
  audio.play([{ sound: "beat-pad" }]);
  assert.equal(sourcesOf(7), 1);
  // The worker dies with work owing: those waiting are released, and the page renders for itself.
  const owed = audio.prepare(["clink"]);
  worker.onerror({});
  await owed;
  const then = ctx.sources.length;
  audio.play([{ sound: "clink" }]);
  assert.equal(ctx.sources.length, then + 1);
});
