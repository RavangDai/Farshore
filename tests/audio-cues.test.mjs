import test from "node:test";
import assert from "node:assert/strict";
import { standardPlan } from "../src/lib/arcade/arcade.ts";
import { createGame, gameAction, tickGame } from "../src/lib/arcade/arcade-runtime.ts";
import { scenes } from "../src/lib/audio/ambience.ts";
import { RHYTHM_LOOKAHEAD, audioFrame, encounterSounds, laneRate } from "../src/lib/audio/cues.ts";
import { songEnd } from "../src/lib/encounters/sirens-rhythm.ts";
import { sounds } from "../src/lib/audio/sounds.ts";

const game = (id, originalCave = false) => createGame(id, "normal", standardPlan(id), false, 7, originalCave);
const heard = (prev, next) => audioFrame(prev, next).cues.map(c => c.sound);
/** Ticks an engine, collecting every sound heard along the way. */
function play(state, ms, act = s => s) {
  const all = [];
  let s = state;
  for (let t = 0; t < ms && !s.done; t += 50) {
    const next = tickGame(act(s), 50);
    all.push(...audioFrame(s, next).cues);
    s = next;
  }
  return { state: s, cues: all, names: all.map(c => c.sound) };
}

test("an unchanged state makes no sound, and every frame names a real scene and real sounds", () => {
  for (const [id, original] of [["cyclops", false], ["cyclops", true], ["lotus"], ["aeolus"], ["circe"], ["sirens"], ["scylla"], ["calypso"], ["bow"]]) {
    const s = game(id, original), frame = audioFrame(s, s);
    assert.deepEqual(frame.cues, [], id);
    assert.ok(scenes[frame.scene], `${id} scene ${frame.scene}`);
    const { cues } = play(s, 20000);
    for (const cue of cues) assert.ok(sounds[cue.sound], `${id} cue ${cue.sound}`);
  }
});

test("the cave runner sounds its jumps, slides and lane changes, panned to the runner", () => {
  const s = game("cyclops");
  assert.ok(heard(s, gameAction(s, { type: "jump" })).includes("jump"));
  assert.ok(heard(s, gameAction(s, { type: "slide" })).includes("slide"));
  const right = audioFrame(s, gameAction(s, { type: "move", dx: 1 })).cues.find(c => c.sound === "swish");
  const left = audioFrame(s, gameAction(s, { type: "move", dx: -1 })).cues.find(c => c.sound === "swish");
  assert.ok(right.pan > 0 && left.pan < 0);
  const landing = play(gameAction(s, { type: "jump" }), 1000).names;
  assert.ok(landing.includes("land"), "a jump comes down");
});

test("the cave's giant winds up, throws and lands boulders, and a runner who never moves is hit", () => {
  const { names, state } = play(game("cyclops"), 60000);
  for (const sound of ["windup", "throw", "crash", "hit", "pass-by"]) assert.ok(names.includes(sound), sound);
  assert.equal(state.done, true);
  assert.ok(names.includes("defeat"));
});

test("coins rise in pitch with the combo, and sheep are a rescue", () => {
  const s = game("cyclops");
  const coin = audioFrame(s, { ...s, coinsTaken: 1, combo: 4 }).cues.find(c => c.sound === "coin");
  assert.ok(Math.abs(coin.rate - 2 ** (4 / 12)) < 1e-9);
  assert.ok(heard(s, { ...s, sheepSaved: 1 }).includes("rescue"));
});

test("the chase drives the giant's footfalls and the runner's own steps", () => {
  const s = game("cyclops"), calm = audioFrame(null, s).loops;
  const close = audioFrame(null, { ...s, cyclops: { ...s.cyclops, gap: 12 } }).loops;
  assert.ok(close.giant > calm.giant);
  assert.ok(close.giant <= 1 && calm.giant >= 0);
  const running = audioFrame(null, { ...s, speed: 24 }).loops;
  assert.ok(running.run > 0.5);
  assert.equal(audioFrame(null, { ...s, speed: 24, jump: 300 }).loops.run, 0, "no footsteps in the air");
  assert.equal(audioFrame(null, { ...s, zone: "collapse" }).scene, "collapse");
});

test("the glasshouse is heard: his running and her steps, the work, the glass, and each scare", () => {
  const s = game("circe"), work = done => ({ kind: "free", index: 0, done, need: 1000, way: null });
  assert.ok(heard(s, { ...s, hero: { ...s.hero, running: true, speed: 4.7 }, noise: { ...s.noise, n: s.noise.n + 1, x: s.hero.x, z: s.hero.z } }).includes("step-stone"), "a running step");
  assert.ok(heard(s, { ...s, her: { ...s.her, x: s.hero.x + 2, z: s.hero.z, steps: s.her.steps + 1 } }).includes("her-step"), "hers, close by");
  assert.ok(heard({ ...s, work: work(0.19) }, { ...s, work: work(0.21) }).some(n => n.startsWith("glass-")), "the glass giving way");
  assert.ok(heard(s, { ...s, freed: 1, crew: s.crew.map((c, i) => ({ ...c, free: i === 0, freedAt: i ? -1 : s.elapsed })) }).includes("shatter"), "and going");
  for (const kind of ["turn", "window", "pane", "lean", "caught"]) assert.ok(heard(s, { ...s, scare: { n: 1, kind, at: s.elapsed, x: s.hero.x + 1, z: s.hero.z, spot: 0 } }).length > 0, kind);
});

test("the passage keeps its beat on the audio clock, each beat once and ahead of time, and the lyre answers every strike at its lane's pitch", () => {
  const strike = s => {
    for (const n of [...s.chart]) if (!n.result && n.at <= s.clock + 25) s = gameAction(s, { type: "note", lane: n.lane, at: n.at });
    return s;
  };
  const { state, cues } = play(game("sirens"), 16000, strike);
  const beats = cues.filter(c => c.sound === "beat-drum" || c.sound === "beat-tick");
  let expected = 0;
  for (let k = 0; state.songStart + k * state.beat <= state.clock + RHYTHM_LOOKAHEAD && state.songStart + k * state.beat < songEnd(state); k++) expected++;
  assert.equal(beats.length, expected, "every beat scheduled exactly once");
  assert.ok(beats.every(c => c.delay >= 0 && c.delay <= (RHYTHM_LOOKAHEAD + 60) / 1000), "and only a little ahead of time");
  assert.ok(cues.some(c => c.sound === "beat-pad"), "a sung chord under the verse");
  const lyres = cues.filter(c => c.sound === "lyre");
  assert.equal(lyres.length, state.perfects + state.goods, "one lyre note per struck note");
  assert.ok(cues.some(c => c.sound === "perfect-chime"), "a perfect strike chimes");
  const sung = cues.filter(c => c.sound === "siren-note");
  assert.ok(sung.length > 0 && sung.every(c => [0, 1, 2, 3].some(lane => Math.abs(c.rate - laneRate(lane)) < 1e-9)), "the Sirens sing each note at its lane's pitch");
  // One strike, heard on its own.
  let s = game("sirens");
  const due = s => s.chart.find(n => n.section > 0 && !n.result && n.at - s.clock <= 25);
  while (!due(s)) s = tickGame(strike(s), 25);
  const n = due(s);
  const answered = audioFrame(s, gameAction(s, { type: "note", lane: n.lane, at: n.at })).cues.find(c => c.sound === "lyre");
  assert.equal(answered.rate, laneRate(n.lane));
  assert.ok(Math.abs(laneRate(3) - 2 ** (10 / 12)) < 1e-9, "the strings are C, E flat, G and B flat");
  // A note left to pass sounds a dull miss.
  let missed = s;
  for (let i = 0; i < 20 && missed.misses === s.misses; i++) {
    const next = tickGame(missed, 25);
    if (next.misses > missed.misses) assert.ok(heard(missed, next).includes("note-miss"));
    missed = next;
  }
  assert.ok(missed.misses > s.misses);
});

test("Scylla hisses as a head rears, the strike swishes as it lunges, a parry clangs, a perfect one rings, and a struck hull cracks", () => {
  const { names } = play(game("scylla"), 5000);
  assert.ok(names.includes("hiss") && names.includes("strike"), "the first practice strike is heard");
  const s = game("scylla");
  const judged = grade => ({ ...s, judged: 1, judge: { seq: 1, attack: 1, head: 0, lane: 0, grade, at: 0 } });
  assert.ok(heard(s, judged("blocked")).includes("clang"));
  assert.ok(heard(s, judged("perfect")).includes("ting"), "a perfect parry rings");
  assert.deepEqual(heard(s, judged("hit")), ["hull-crack", "splash"]);
  // The oars are heard at each catch of the stroke, never on a clock of their own.
  assert.equal(audioFrame(null, { ...s, rowing: true }).loops.row, 0);
  assert.ok(heard(s, { ...s, rowing: true, strokes: s.strokes + 1 }).includes("oar"), "a catch is heard");
  assert.ok(!heard(s, { ...s, rowing: true }).includes("oar"), "holding Row between catches is silent");
  assert.ok(audioFrame(null, { ...s, pull: 2.4, surging: true }).loops.whirlpool > audioFrame(null, { ...s, pull: 0.4 }).loops.whirlpool, "Charybdis roars louder as she pulls harder");
});

test("the bow creaks as it is drawn, and each arrow rings once per axe it threads before it strikes home", () => {
  const s = game("bow");
  assert.deepEqual(heard(s, gameAction(s, { type: "aim", field: "aim", value: 4 })), [], "moving the sight is silent");
  const nocked = gameAction(s, { type: "draw", held: true });
  assert.ok(heard(s, nocked).includes("bow-draw"));
  // Wind 40 carries a straight shot out of the line part-way down the hall.
  for (const wind of [0, 40]) {
    const drawn = play({ ...nocked, wind }, 1000).state, shot = gameAction(drawn, { type: "draw", held: false });
    const cues = audioFrame(drawn, shot).cues, rings = shot.shots[shot.shots.length - 1];
    assert.deepEqual(cues.slice(0, 2).map(c => c.sound), ["bow-release", "arrow"]);
    const tings = cues.filter(c => c.sound === "ting"), thunk = cues.filter(c => c.sound === "thunk");
    assert.equal(tings.length, Math.min(12, rings), `wind ${wind}`);
    assert.ok(tings.every((c, i) => !i || c.delay > tings[i - 1].delay), "rings follow one another");
    assert.equal(thunk.length, 1);
    assert.ok(thunk[0].delay > (tings.at(-1)?.delay ?? 0), "the arrow strikes after the last axe it passes");
  }
});

test("lotus, aeolus, calypso and the original cave each have their sounds", () => {
  const lotus = game("lotus");
  const step = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => gameAction(lotus, { type: "move", dx, dy })).find(n => n !== lotus);
  assert.ok(heard(lotus, step).includes("step-grass"));
  const aeolus = game("aeolus");
  assert.ok(heard(aeolus, gameAction(aeolus, { type: "sail", held: true })).includes("flap"), "the sail fills with a flap of canvas");
  assert.ok(heard(aeolus, { ...aeolus, windCount: 1 }).includes("costly"), "Aeolus drawing breath for a crosswind is heard");
  assert.ok(audioFrame(null, { ...aeolus, gust: 32 }).loops.gust === 1);
  const raft = game("calypso");
  assert.ok(heard(raft, gameAction(raft, { type: "move", dx: 0, dy: -1 })).includes("hop"));
  assert.ok(heard(raft, { ...raft, hits: 1 }).includes("splash-big"));
  const grid = game("cyclops", true);
  const moved = [[1, 0], [0, -1], [-1, 0], [0, 1]].map(([dx, dy]) => gameAction(grid, { type: "move", dx, dy })).find(n => n.player.x !== grid.player.x || n.player.y !== grid.player.y);
  assert.ok(heard(grid, moved).includes("step-stone"));
});

test("a round ends with a victory or a defeat, once", () => {
  const s = game("lotus");
  assert.deepEqual(heard(s, { ...s, done: true, won: true }), ["victory"]);
  assert.deepEqual(heard(s, { ...s, done: true, won: false }), ["defeat"]);
  const over = { ...s, done: true, won: true };
  assert.deepEqual(heard(over, over), []);
});

test("every sound an encounter makes is rendered while its briefing is read", () => {
  const presses = { lotus: [{ type: "move", dx: 1, dy: 0 }, { type: "move", dx: 0, dy: -1 }], aeolus: [{ type: "sail", held: true }, { type: "steer", dir: -1 }, { type: "sail", held: false }, { type: "steer", dir: 1 }], calypso: [{ type: "move", dx: 0, dy: -1 }], cyclops: [{ type: "jump" }, { type: "move", dx: 1 }, { type: "slide" }], circe: [{ type: "walk", x: 0, z: -1, run: true }, { type: "use" }, { type: "walk", x: 1, z: 0, run: true }], scylla: [{ type: "row", held: true }], bow: [{ type: "draw", held: true }, { type: "draw", held: false }], sirens: [{ type: "note", lane: 1 }] };
  for (const id of Object.keys(encounterSounds)) {
    let step = 0;
    const { cues } = play(game(id), 30000, s => (++step % 9 === 0 ? gameAction(s, presses[id][step % presses[id].length]) : s));
    const frame = audioFrame(null, game(id)), scene = scenes[frame.scene];
    const prepared = new Set([...encounterSounds[id], ...scene.beds.map(b => b.sound), ...scene.shots.map(s => s.sound)]);
    for (const cue of cues) assert.ok(prepared.has(cue.sound), `${id} plays ${cue.sound} without preparing it`);
  }
});
