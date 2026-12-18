import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { LOTUS_CLASSIC } from "../src/lib/encounters/odyssey-games.ts";
import { generateLotusLayout, LOTUS_SHOWCASE } from "../src/lib/encounters/lotus-layouts.ts";
import { newRace, raceTick, aiAwaitingDecision } from "../src/lib/encounters/lotus-race.ts";
import { newHunt, huntTick, huntAwaitingDecision, canStepTo } from "../src/lib/encounters/lotus-hunt.ts";
import { astarAction, TICK_MS } from "../src/lib/ai/lotus-agent.ts";
import { standardPlan } from "../src/lib/arcade/arcade.ts";
import { demoWant, newDemoMemory } from "../src/lib/arcade/demo-bots.ts";
import { hunterDistances, huntDemoDone, huntDemoStep, raceDemoDone, raceDemoStep } from "../src/lib/arcade/exhibition-demo.ts";
import { EXHIBITION_CONTROLS } from "../src/lib/arcade/how-to.ts";
import { EXHIBITION_TUTORIAL, TUTORIAL, VERB, shownControls, teaches, shotFor } from "../src/lib/arcade/tutorial.ts";

// The rival is the guardian-aware route search; here the plain A* rescuer stands in for it, as in lotus-race.test.mjs.
const plan = standardPlan("lotus");
const gardens = [LOTUS_CLASSIC, LOTUS_SHOWCASE, generateLotusLayout(11), generateLotusLayout(402), generateLotusLayout(9177)];

/** The race film's demonstration: your board by the demonstration, the rival's by the stand-in. */
function raceDemo(layout, difficulty, ms = 30000) {
  const r = newRace(layout, difficulty, plan), mem = newDemoMemory(), keys = [];
  for (let t = 0; t < ms && !raceDemoDone(r); t += TICK_MS) {
    const step = raceDemoStep(r, mem);
    if (step.press) keys.push(step.press);
    raceTick(r, step.move, aiAwaitingDecision(r) ? astarAction(r.ai) : null);
  }
  return { r, keys };
}

/**
 * The hunt film's demonstration, the narration asking for each control at `asks` (ms), Odysseus by the stand-in.
 * As in the film, a finished hunt rests a moment and a fresh one begins, still asked for the same control.
 */
function huntDemo(layout, difficulty, asks = {}, ms = 30000, seed = 7) {
  let h = newHunt(layout, difficulty, plan, seed), mem = newDemoMemory(), rest = 0, hunts = 1;
  const presses = [], ends = [];
  for (let t = 0; t < ms; t += TICK_MS) {
    for (const [control, at] of Object.entries(asks)) if (t === at) demoWant(mem, control);
    if (rest > 0) {
      rest -= TICK_MS;
      if (rest <= 0) { const want = mem.want; h = newHunt(layout, difficulty, plan, seed + hunts++); mem = newDemoMemory(); if (want) demoWant(mem, want); }
      continue;
    }
    const step = huntDemoStep(h, mem);
    if (step.press) presses.push({ ...step.press, t });
    huntTick(h, step.move, huntAwaitingDecision(h) ? astarAction(h.board) : null);
    if (huntDemoDone(h)) { ends.push(h); rest = 1600; }
  }
  return { h, presses, ends };
}

test("the race demonstration walks your board well: never caught, and in most gardens the rescue shown", () => {
  let runs = 0, rescues = 0;
  for (const layout of gardens) for (const difficulty of ["easy", "normal", "hard"]) {
    const { r, keys } = raceDemo(layout, difficulty);
    assert.equal(r.human.hits, 0, `${layout.name} ${difficulty}: not caught`);
    assert.ok(keys.length > 20 && keys.every(k => k.control === "move" && "WASD".includes(k.key)), `${layout.name} ${difficulty}: it walks with W, A, S and D`);
    runs++;
    if (r.human.rescued >= 1) rescues++;
  }
  // Safety first: in a garden whose sailors sit behind the wardens' beat it keeps walking clear rather than risk a catch.
  assert.ok(rescues >= runs - 2, `a sailor home within 30 s in ${rescues} of ${runs} races`);
});

test("the hunt demonstration chases Odysseus, swaps and raises the third hunter when asked, by the hunters' own ways", () => {
  for (const layout of gardens) for (const difficulty of ["easy", "normal", "hard"]) {
    const { h, presses } = huntDemo(layout, difficulty, { swap: 9000, third: 15000 });
    // Asked at 9 s and 15 s: shown within the line's wait (1.8 s of patience, then 6 s at most), even across a fresh hunt.
    const used = new Set(presses.map(p => p.control));
    assert.ok(used.has("chase") && used.has("swap") && used.has("third"), `${layout.name} ${difficulty}: it shows every control (${[...used]})`);
    const swap = presses.find(p => p.control === "swap" && p.t >= 9000), third = presses.find(p => p.control === "third");
    assert.ok(swap && swap.t - 9000 <= 7800, `${layout.name} ${difficulty}: Tab within the line's wait (${swap?.t})`);
    assert.ok(third && third.t >= 15000 && third.t - 15000 <= 7800, `${layout.name} ${difficulty}: Space when asked (${third?.t})`);
    assert.ok(presses.filter(p => p.control === "third").every(p => p.t >= 15000), "the third hunter rises only when asked");
    for (const p of presses) assert.equal(p.key, { chase: p.key, swap: "Tab", third: "Space" }[p.control], `${p.control} is pressed with its own key`);
    assert.ok(presses.filter(p => p.control === "chase").every(p => "WASD".includes(p.key)));
    for (const g of h.board.guardians) assert.ok(canStepTo(h, g) || h.board.player.x === g.x, "no hunter stands in the lantern light");
  }
});

test("the hunt demonstration closes on Odysseus: its hunter ends nearer him than it began, on average", () => {
  let gained = 0, runs = 0;
  for (const layout of gardens) for (const seed of [3, 7, 19]) {
    const h = newHunt(layout, "normal", plan, seed), mem = newDemoMemory();
    const before = hunterDistances(h), w = layout.maze[0].length;
    const startAt = (g => before[g.y * w + g.x])(h.board.guardians[h.possessed]);
    for (let t = 0; t < 2500; t += TICK_MS) { const s = huntDemoStep(h, mem); huntTick(h, s.move, huntAwaitingDecision(h) ? astarAction(h.board) : null); }
    const after = hunterDistances(h), g = h.board.guardians[h.possessed];
    gained += startAt - after[g.y * w + g.x];
    runs++;
  }
  assert.ok(gained / runs > 2, `closes about ${(gained / runs).toFixed(1)} steps in 2.5 s`);
});

test("the race and the hunt have a narrated film that teaches their controls, recorded in the bard's voice", () => {
  const trialIds = new Set(Object.values(TUTORIAL).flat().map(b => b.id));
  for (const [id, beats] of Object.entries(EXHIBITION_TUTORIAL)) {
    assert.ok(beats.length >= 3 && beats.length <= 6, `${id}: a short film`);
    assert.ok(beats.every(b => b.id.startsWith(`${id}-`) && !trialIds.has(b.id)), `${id}: its lines are its own`);
    assert.match(beats.at(-1).text, /Your turn\.$/, `${id}: the last line hands over`);
    const controls = EXHIBITION_CONTROLS[id];
    for (const c of controls) {
      assert.ok(VERB[c.id], `${id}: "${c.id}" has a word under its keys`);
      assert.ok(beats.some(b => teaches(b, c.id)), `${id}: a line teaches ${c.id}`);
    }
    for (const b of beats.filter(b => b.control)) assert.ok(shownControls(b, controls).length >= 1, `${b.id} shows its keys`);
    for (const b of beats) {
      if (/\b[ASDFW]\b/.test(b.text)) assert.ok(b.spoken && !/\b[ASDF]\b/.test(b.spoken), `${b.id} spells its letters for the voice`);
      for (const ext of ["ogg", "mp3"]) assert.ok(existsSync(new URL(`../public/audio/farshore/tutorial/${b.id}.${ext}`, import.meta.url)), `${b.id}.${ext}`);
    }
    assert.deepEqual(shotFor(beats.length - 1, beats), { s: 1, x: 0, y: 0 }, `${id}: the last line is on the game's own frame`);
  }
});
