import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { createGame } from "../src/lib/arcade/arcade-runtime.ts";
import { adaptivePlan, trials } from "../src/lib/arcade/arcade.ts";
import { demoStep, demoWant, newDemoMemory } from "../src/lib/arcade/demo-bots.ts";
import { HOW_TO } from "../src/lib/arcade/how-to.ts";
import { ALL_TUTORIAL_BEATS, FILM, TUTORIAL, VERB, keyLabel, keyMatches, readingMs, shotFor, shownControls, teaches } from "../src/lib/arcade/tutorial.ts";

/** Plays the real engine with the demonstration player, as the "How to play" film does. */
function demo(id, difficulty, ms = 20000) {
  let s = createGame(id, difficulty, adaptivePlan(id), false, 4242);
  const mem = newDemoMemory(), used = new Set(), presses = [];
  for (let t = 0; t < ms && !s.done; t += 32) {
    const r = demoStep(s, mem, 32);
    s = r.state;
    if (r.control) { used.add(r.control); presses.push(r); }
  }
  return { s, used, presses };
}

test("every trial has its controls: each with its keys and what it does, and how to win", () => {
  assert.deepEqual(Object.keys(HOW_TO).sort(), trials.map(t => t.id).sort());
  for (const [id, h] of Object.entries(HOW_TO)) {
    assert.ok(h.goal && h.win && h.watch, id);
    assert.ok(h.controls.length >= 1 && h.controls.every(c => c.keys.length && c.does), id);
    assert.equal(new Set(h.controls.map(c => c.id)).size, h.controls.length, `${id} control ids are distinct`);
    for (const c of h.controls) assert.ok(VERB[c.id], `${id}: "${c.id}" has a word under its keys`);
  }
});

for (const id of trials.map(t => t.id)) {
  test(`the ${id} demonstration plays well and presses only the keys the film shows`, () => {
    for (const difficulty of ["easy", "normal", "hard"]) {
      const { s, used, presses } = demo(id, difficulty);
      const controls = new Map(HOW_TO[id].controls.map(c => [c.id, c]));
      assert.ok(used.size > 0, `${id} ${difficulty}: the demonstration presses something`);
      for (const c of used) assert.ok(controls.has(c), `${id} ${difficulty}: "${c}" is one of the trial's controls`);
      for (const p of presses) if (p.key !== null) assert.ok(controls.get(p.control).keys.includes(p.key), `${id} ${difficulty}: "${p.key}" is one of ${p.control}'s keys`);
      assert.ok(!(s.done && !s.won), `${id} ${difficulty}: the demonstration does not lose in its first 20 s (${s.feedback})`);
      assert.ok(s.score > 0, `${id} ${difficulty}: it scores`);
    }
  });
}

test("every trial has a narrated How to play that teaches its controls and hands over with 'Your turn.'", () => {
  assert.deepEqual(Object.keys(TUTORIAL).sort(), trials.map(t => t.id).sort());
  const ids = Object.values(TUTORIAL).flat().map(b => b.id);
  assert.equal(new Set(ids).size, ids.length, "line ids are distinct");
  for (const [id, beats] of Object.entries(TUTORIAL)) {
    assert.ok(beats.length >= 3 && beats.length <= 6, `${id}: a short film`);
    assert.ok(beats.every(b => b.id.startsWith(`${id}-`)), `${id}: its lines are named for it`);
    assert.match(beats.at(-1).text, /Your turn\.$/, `${id}: the last line hands over`);
    const known = new Set(HOW_TO[id].controls.map(c => c.id));
    const taught = beats.filter(b => b.control);
    assert.ok(taught.length >= 1, `${id}: at least one line teaches a control`);
    for (const b of taught) {
      assert.ok(b.control === "strings" ? id === "sirens" : known.has(b.control), `${id}: "${b.control}" is a control of this trial`);
      assert.ok(shownControls(b, HOW_TO[id].controls).length >= 1, `${id}: ${b.id} shows its keys`);
    }
    // The demonstration shows what each line teaches (the film waits for it).
    const used = demo(id, "normal", 30000).used;
    for (const b of taught) assert.ok([...used].some(c => teaches(b, c)), `${id}: the demonstration shows ${b.control} within 30 s`);
  }
});

test("asked by the narration, the demonstration shows a move soon, and safely", () => {
  // The moves a line describes that need no particular hazard to show: the film asks for them as their line begins.
  const cases = [["cyclops", "slide"], ["cyclops", "jump"], ["cyclops", "lane"], ["calypso", "side"]];
  for (const [id, control] of cases) for (const difficulty of ["easy", "normal", "hard"]) for (const seed of [9001, 9137, 9420, 9777, 9999]) {
    let s = createGame(id, difficulty, adaptivePlan(id), false, seed);
    const mem = newDemoMemory();
    for (let t = 0; t < 3200; t += 32) s = demoStep(s, mem, 32).state;
    demoWant(mem, control);
    let shownAt = null, hits = 0;
    for (let t = 0; t < 8000 && !s.done; t += 32) {
      const r = demoStep(s, mem, 32);
      // Hits are counted from the shown move on: what the demonstration met before it is not the move's doing.
      if (shownAt === null && r.control === control) { shownAt = t; hits = r.state.hits; }
      s = r.state;
      if (shownAt !== null && t > shownAt + 1500) break;
    }
    assert.ok(shownAt !== null && shownAt < 6000, `${id} ${difficulty} seed ${seed}: ${control} shown within the line's wait (${shownAt} ms)`);
    // At most as many: a sheep can give a life back meanwhile.
    assert.ok(s.hits <= hits, `${id} ${difficulty} seed ${seed}: showing ${control} costs no hit in the next 1.5 s`);
    assert.equal(mem.want, null, "a shown request is cleared");
  }
});

test("a line that names a letter key tells the voice how to say it", () => {
  for (const b of Object.values(TUTORIAL).flat()) {
    if (/\b[ASDFW]\b/.test(b.text)) {
      assert.ok(b.spoken, `${b.id} spells its letters for the voice`);
      assert.doesNotMatch(b.spoken, /\b[ASDF]\b|\bAy\b/, `${b.id}: no bare letter, and A is "Eigh" (the voice reads "Ay" as "I")`);
    }
  }
});

test("every narrated line has its recorded audio, and no recording is left over", () => {
  const dir = new URL("../public/audio/farshore/tutorial/", import.meta.url);
  // The trials' lines and the Rescue Race's and Lotus Hunt's.
  const ids = ALL_TUTORIAL_BEATS().map(b => b.id);
  assert.equal(new Set(ids).size, ids.length, "line ids are distinct across every film");
  for (const id of ids) for (const ext of ["ogg", "mp3"]) assert.ok(existsSync(new URL(`${id}.${ext}`, dir)), `${id}.${ext}`);
  const files = readdirSync(dir).map(f => f.replace(/\.(ogg|mp3)$/, ""));
  for (const f of new Set(files)) assert.ok(ids.includes(f), `${f} belongs to a line`);
});

test("a key the player presses finds its keycap", () => {
  assert.equal(keyLabel(" "), "Space");
  assert.equal(keyLabel("ArrowLeft"), "←");
  assert.equal(keyLabel("ArrowUp"), "↑");
  assert.ok(keyMatches("Arrows", "←") && keyMatches("↑", "↑") && !keyMatches("↓", "↑"), "an arrow lights its own cap, or the bow's Arrows cap");
  assert.equal(keyLabel("a"), "A");
  assert.equal(keyLabel("Tab"), "Tab", "the Lotus Hunt teaches Tab");
  assert.equal(keyLabel("Enter"), null);
  assert.equal(keyLabel("Shift"), null);
  assert.ok(keyMatches("Hold Space", "Space"));
  assert.ok(keyMatches("W", "W"));
  assert.ok(!keyMatches("Release", "Space"));
  const sirens = TUTORIAL.sirens.find(b => b.control === "strings");
  assert.deepEqual(shownControls(sirens, HOW_TO.sirens.controls).map(c => c.id), ["string-0", "string-1", "string-2", "string-3"]);
  assert.ok(teaches(sirens, "string-2") && !teaches(sirens, "row"));
  assert.ok(readingMs("Three hits, and the giant has you. Your turn.") > 3000, "a silent line stays up long enough to read");
});

test("the camera never shows the frame's edge, moves in for each taught move, and is back on the trial's own frame for 'Your turn'", () => {
  for (const [id, beats] of Object.entries(TUTORIAL)) {
    for (let beat = -1; beat < beats.length; beat++) {
      const { s, x, y } = shotFor(beat, beats);
      assert.ok(s >= 1 && s <= 1.1, `${id} ${beat}: a gentle scale (${s})`);
      // Scaled about (50%, 46%), the frame has (s - 1) * 50% to spare on each side, 46% above and 54% below.
      assert.ok(Math.abs(x) <= (s - 1) * 50 + 1e-9, `${id} ${beat}: x ${x} within ${(s - 1) * 50}`);
      assert.ok(y <= (s - 1) * 46 + 1e-9 && -y <= (s - 1) * 54 + 1e-9, `${id} ${beat}: y ${y} within the frame`);
      if (beat >= 0 && beat < beats.length - 1 && beats[beat].control) assert.ok(s >= 1.04 && s > shotFor(0, beats).s, `${id} ${beat}: in closer on a taught move than on the opening line`);
    }
    assert.deepEqual(shotFor(beats.length - 1, beats), { s: 1, x: 0, y: 0 }, `${id}: the last line is on the trial's own frame`);
    assert.ok(shotFor(-1, beats).s > shotFor(0, beats).s, `${id}: the reveal eases out from the title's close shot`);
    // One line to the next, the camera crosses to the other side, so every line is a new shot.
    for (let i = 1; i < beats.length - 1; i++) assert.ok(Math.sign(shotFor(i, beats).x) !== Math.sign(shotFor(i - 1, beats).x), `${id}: line ${i} is shot from the other side`);
  }
});

test("the film opens on its title, parts before the bard's first line, and a skip is quicker than the ending", () => {
  for (const t of [FILM.full, FILM.still]) {
    assert.ok(t.part > 0 && t.first >= t.part, "the bars part before (or as) the first line begins");
    assert.ok(t.cut <= t.out, "a skip cuts to black no slower than the bars leave");
    assert.ok(t.finale + t.out <= 2500, "'Your turn' and the bars leaving take under 2.5 s");
  }
  assert.ok(FILM.full.first <= 3000, "the title holds three seconds at most before the bard speaks");
  assert.ok(FILM.still.part < FILM.full.part && FILM.still.cut === 0, "reduced motion shortens the opening and cuts at once");
});
