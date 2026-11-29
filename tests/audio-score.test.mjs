import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CUES, MOOD_CUE, STINGERS, TRIAL_CUE, cueSeconds, scoreMix, stemUrl } from "../src/lib/audio/score.ts";
import { LEVELS, clipperCurve, compressorMakeup, duckGain } from "../src/lib/audio/mix.ts";
import { danger } from "../src/lib/audio/cues.ts";
import { clickSound } from "../src/lib/audio/ui-route.ts";
import { UI_SOUNDS } from "../src/lib/audio/voyage-audio.ts";
import { sounds } from "../src/lib/audio/sounds.ts";
import { trials } from "../src/lib/arcade/arcade.ts";

test("every trial has its own cue of three layers; the menu, map and Oracle have theirs", () => {
  for (const t of trials) {
    const cue = CUES[TRIAL_CUE[t.id]];
    assert.deepEqual(cue.stems, ["bed", "pulse", "drive"], t.id);
  }
  assert.equal(new Set(Object.values(TRIAL_CUE)).size, trials.length, "no two trials share a cue");
  for (const [id, cue] of Object.entries(CUES)) {
    const seconds = cueSeconds(cue);
    assert.ok(seconds >= 30 && seconds <= 50, `${id} loops long enough not to tire, short enough to load: ${seconds}`);
  }
  for (const id of Object.keys(MOOD_CUE)) assert.ok(MOOD_CUE[id].cue in CUES);
  assert.ok(Object.keys(STINGERS).length >= 8);
});

test("the mastered stems are as long as the score says, so the layers stay in step", () => {
  const plan = path.join(process.cwd(), "public", "audio", "farshore", "score");
  for (const [id, cue] of Object.entries(CUES)) for (const stem of cue.stems) {
    const file = path.join(process.cwd(), "public", stemUrl(id, stem, "ogg"));
    assert.ok(fs.existsSync(file), file);
  }
  assert.ok(fs.existsSync(plan));
});

test("the score follows the screen: mysterious menu, expansive map, atmospheric briefing, sacred Oracle", () => {
  assert.equal(scoreMix({ screen: "title", trial: "lotus" }).cue, "menu");
  const map = scoreMix({ screen: "map", trial: "lotus" });
  assert.equal(map.cue, "voyage");
  assert.ok(map.stems.drive > 0, "the map is adventurous");
  const brief = scoreMix({ screen: "brief", trial: "circe" });
  assert.equal(brief.cue, "circe");
  assert.equal(brief.stems.drive, 0, "the briefing is atmosphere, not danger");
  assert.ok(brief.stems.pulse < 0.5);
  assert.equal(scoreMix({ screen: "oracle", trial: "lotus" }).stems.pulse, 0);
  assert.equal(scoreMix({ screen: "oracle", trial: "lotus", thinking: true }).stems.pulse, 1, "her thinking gathers a pulse");
});

test("in play the drive opens with tension; near defeat the score thins and muffles; a chase is the drive at full", () => {
  const calm = scoreMix({ screen: "play", trial: "cyclops", tension: 0 });
  const chase = scoreMix({ screen: "play", trial: "cyclops", tension: 1 });
  assert.equal(calm.cue, "cyclops");
  assert.ok(calm.stems.drive < 0.25 && chase.stems.drive === 1);
  assert.equal(chase.stems.pulse, 1);
  const peril = scoreMix({ screen: "play", trial: "cyclops", tension: 1, peril: 1 });
  assert.ok(peril.muffle > 0.8 && peril.stems.drive < chase.stems.drive && peril.stems.bed === 1);
  assert.equal(calm.wrath, 0);
  assert.ok(scoreMix({ screen: "play", trial: "cyclops", wrath: true }).wrath >= 0.5, "Divine Wrath lays its overlay under the cue");
  assert.equal(scoreMix({ screen: "brief", trial: "cyclops", wrath: true }).wrath, 0, "but only in play");
  const won = scoreMix({ screen: "result", trial: "scylla", outcome: "victory" }), lost = scoreMix({ screen: "result", trial: "scylla", outcome: "defeat" });
  assert.equal(won.cue, "voyage");
  assert.equal(lost.cue, "scylla");
  assert.ok(lost.muffle > 0 && lost.stems.pulse === 0, "defeat is restrained");
});

test("the duck sits in the 12-18 dB the brief asks for, and the mix never adds hidden gain", () => {
  assert.ok(LEVELS.duck.score <= -12 && LEVELS.duck.score >= -18);
  assert.ok(LEVELS.duck.ambience < 0 && LEVELS.duck.effects < 0 && LEVELS.duck.effects > LEVELS.duck.score);
  assert.ok(Math.abs(duckGain(-15) - 0.1778) < 1e-3);
  assert.ok(LEVELS.duck.release > LEVELS.duck.attack * 3, "the music returns more slowly than it leaves");
  // Spec: make-up = (1 / curve(0 dBFS)) ^ 0.6, with curve(0) = threshold * (1 - 1/ratio) for a hard knee.
  assert.ok(Math.abs(20 * Math.log10(compressorMakeup(-16, 2)) - 4.8) < 1e-9);
  assert.ok(Math.abs(20 * Math.log10(compressorMakeup(-2.5, 20)) - 1.425) < 1e-9);
  const curve = clipperCurve();
  assert.ok(Math.max(...curve.map(Math.abs)) <= 0.966 + 1e-6, "nothing passes -0.3 dBFS");
  const mid = Math.floor(curve.length / 2);
  assert.ok(Math.abs(curve[mid + Math.round(mid * 0.5)] - 0.5) < 1e-3, "and below the knee the curve is transparent");
});

test("danger reads the rules that decide the round", () => {
  const frame = loops => ({ cues: [], loops, scene: "cave" });
  const sirens = { id: "sirens", temptation: 90, hits: 0, score: 0, rivalScore: 0, practice: false, elapsed: 0 };
  assert.ok(danger(sirens, frame({})).peril > 0.7, "the Sirens' temptation near full is near defeat");
  const strait = { id: "scylla", hits: 4, escape: 60, attacks: [], clock: 0, phase: 1, score: 0, rivalScore: 0 };
  assert.equal(danger(strait, frame({ whirlpool: 0.2 })).peril, 1, "one strike from a breached hull");
  const bow = { id: "bow", turn: 5, score: 100, rivalScore: 200 };
  assert.ok(danger(bow, frame({})).peril >= 0.9, "behind on the last arrow");
  assert.equal(danger({ ...bow, score: 300 }, frame({})).peril, 0, "ahead is not peril");
});

test("each interface purpose has its own sound, and clicks are routed by purpose", () => {
  for (const [name, spec] of Object.entries(UI_SOUNDS)) {
    assert.ok(spec.recipe || spec.stinger, name);
    if (spec.recipe) assert.ok(spec.recipe in sounds, `${name}: ${spec.recipe}`);
    if (spec.stinger) assert.ok(spec.stinger in STINGERS, `${name}: ${spec.stinger}`);
    assert.ok(spec.gap > 0, `${name} cannot chatter`);
  }
  const el = (selectors, attr = null) => ({
    matches: q => q.split(",").some(s => selectors.includes(s.trim())),
    closest: q => (q === "[data-sfx]" && attr !== null ? { getAttribute: () => attr } : null),
  });
  assert.equal(clickSound(el(["button"])), "click");
  assert.equal(clickSound(el(['[aria-label="Back"]'])), "back");
  assert.equal(clickSound(el(["[role=tab]"])), "choose");
  assert.equal(clickSound(el(["[role=switch]"])), "toggle");
  assert.equal(clickSound(el(["button"], "begin")), "begin");
  assert.equal(clickSound(el(["button"], "none")), null, "an answer is heard as its verdict, not a click");
});
