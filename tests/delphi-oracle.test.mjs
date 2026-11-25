import test from "node:test";
import assert from "node:assert/strict";
import { assistTrial, finishAttempt, newArcade } from "../src/lib/arcade/arcade.ts";
import { changesSince, counselFor, evidenceFor, hardestTrial, notablesOf, profileFor } from "../src/lib/delphi/analysis.ts";
import { analyse, asksForProphecy, buildOracleContext, focusFor, suggestions, trialNamed } from "../src/lib/delphi/context.ts";
import { conditionsFor, judge, settleAll, verdictFor } from "../src/lib/delphi/prophecy.ts";
import { OracleMemory, emptyMemory, importedAttempts, mergeEntries, memoryKeyFor, readMemory } from "../src/lib/delphi/memory.ts";

const DAY = 86400000, NOW = 1800000000000;
let seq = 0;
/** A recorded round, as the telemetry would write it. */
const attempt = (over = {}) => ({
  id: `a-${++seq}`, trial: "cyclops", mode: "voyage", at: NOW - DAY + seq * 1000, voyage: "v-1", difficulty: "normal", outcome: "lost", seconds: 40, score: 900, reason: "Polyphemus closes his hand around the dark.",
  setbacks: [], events: [], rival: { tactic: "Lane pursuit", did: "" }, notables: [], ...over,
  metrics: { won: over.outcome === "won" ? 1 : 0, seconds: over.seconds ?? 40, score: over.score ?? 900, laneLeft: 68, laneMiddle: 20, laneRight: 12, laneTop: 68, hitsTaken: 3, progress: 62, ...over.metrics },
  labels: { favouriteLane: "left", endedBy: "falling rubble", ...over.labels },
});
const rubble = [{ at: 12, cause: "falling rubble", where: "the left lane of the narrow passage" }, { at: 25, cause: "falling rubble", where: "the left lane of the collapsing hall" }, { at: 39, cause: "an overhead beam", where: "the left lane of the collapsing hall" }];
const started = () => ({ ...newArcade(), started: true });
const summary = (won, over = {}) => ({ won, source: "ai", hits: 3, successes: 8, early: 0, late: 0, misses: 0, laneMs: [27000, 8000, 5000], score: 900, timeMs: 40000, difficulty: "normal", ...over });
const memoryWith = (attempts, over = {}) => ({ ...emptyMemory(NOW - 10 * DAY), attempts, imported: true, ...over });

test("a profile is arithmetic over the recorded rounds", () => {
  let save = started();
  for (let i = 0; i < 3; i++) save = finishAttempt(save, "cyclops", summary(false));
  const rounds = [attempt({ seconds: 38, setbacks: rubble }), attempt({ seconds: 42, setbacks: rubble }), attempt({ seconds: 46, metrics: { laneLeft: 70, laneTop: 70 } })];
  const p = profileFor("cyclops", save, rounds);
  assert.equal(p.attempts, 3);
  assert.equal(p.losses, 3);
  assert.equal(p.averageLossSeconds, 42);
  assert.equal(p.losingRun, 3);
  assert.deepEqual(p.habit, { name: "left", share: Math.round((68 * 38 + 68 * 42 + 70 * 46) / 126) });
  assert.deepEqual(p.cause, { name: "falling rubble", count: 4, of: 6 });
  assert.equal(p.bestSeconds, null, "no victory, no best time");
  const texts = evidenceFor(p).map(e => e.text);
  assert.ok(texts.includes("3 failed attempts"));
  assert.ok(texts.includes("69% left-lane usage"));
  assert.ok(texts.includes("Average survival when defeated: 42 seconds"));
  assert.ok(texts.includes("4 of 6 setbacks: falling rubble"));
});

test("an unplayed trial has no evidence and no figures", () => {
  const p = profileFor("circe", started(), []);
  assert.deepEqual(evidenceFor(p), []);
  assert.equal(p.averageSeconds, null);
  assert.equal(p.habit, null);
  assert.deepEqual(p.means, {});
});

test("practice, lab, race and abandoned rounds never enter the averages", () => {
  const p = profileFor("cyclops", started(), [attempt({ seconds: 40 }), attempt({ mode: "practice", seconds: 5 }), attempt({ mode: "lab", seconds: 5 }), attempt({ outcome: "abandoned", seconds: 5 })]);
  assert.equal(p.watched, 1);
  assert.equal(p.averageSeconds, 40);
  assert.equal(p.practice, 1);
  assert.equal(p.abandoned, 1);
});

test("improvement is only claimed against real earlier rounds", () => {
  const before = [attempt({ at: NOW - 5 * DAY, seconds: 40 }), attempt({ at: NOW - 4 * DAY, seconds: 40 })], after = attempt({ at: NOW - DAY, seconds: 75, outcome: "won", metrics: { hitsTaken: 1, laneTop: 44, progress: 100 } });
  assert.deepEqual(changesSince("cyclops", before, NOW - 2 * DAY), [], "nothing new, nothing claimed");
  assert.deepEqual(changesSince("cyclops", [attempt({ at: NOW })], NOW - DAY), [], "a first round has nothing to compare with");
  const changes = changesSince("cyclops", [...before, after], NOW - 2 * DAY);
  assert.ok(changes.some(c => c.better && /cleared, after 2 earlier failures/.test(c.text)));
  assert.ok(changes.some(c => c.better && /last round 75 seconds and cleared, earlier defeats averaged 40 seconds/.test(c.text)));
  assert.ok(changes.some(c => c.better && /hits taken now 1, before 3/.test(c.text)));
  const worse = changesSince("cyclops", [...before, attempt({ at: NOW - DAY, seconds: 12 })], NOW - 2 * DAY);
  assert.ok(worse.some(c => !c.better && /12 seconds/.test(c.text)));
});

test("notable rounds: a first victory, the end of a losing run, a best score", () => {
  const losses = [attempt(), attempt(), attempt()];
  const won = attempt({ outcome: "won", score: 2000 });
  assert.deepEqual(notablesOf(won, losses), ["First victory at Cyclops' Cave", "Ended a run of 3 defeats at Cyclops' Cave", "Best score yet at Cyclops' Cave: 2000"]);
  assert.deepEqual(notablesOf(attempt({ mode: "practice", outcome: "won" }), losses), []);
  assert.ok(notablesOf(attempt(), losses.slice(0, 2)).includes("3 defeats in a row at Cyclops' Cave"));
});

test("questions find the trial they are about, from the words or from the record", () => {
  assert.equal(trialNamed("How can I defeat the Cyclops?"), "cyclops");
  assert.equal(trialNamed("why does Antinous keep winning"), "bow");
  assert.equal(trialNamed("Who are you?"), null);
  let save = finishAttempt(started(), "lotus", summary(true));
  save = finishAttempt(save, "cyclops", summary(false));
  const m = memoryWith([attempt({ trial: "lotus", outcome: "won", at: NOW - 3 * DAY }), attempt({ at: NOW - DAY })]);
  const a = analyse(save, m, NOW);
  assert.equal(focusFor("question", "Why did I lose?", a, []), "cyclops");
  assert.equal(focusFor("question", "What awaits me on the next island?", a, []), "cyclops");
  assert.equal(focusFor("question", "What are my greatest weaknesses?", a, []), "cyclops");
  assert.equal(focusFor("question", "Tell me of Apollo and the laurel tree in the olden days of myth", a, []), null);
  assert.equal(focusFor("greeting", "", a, []), "cyclops");
  assert.equal(focusFor("question", "What has changed since my last voyage?", a, []), "cyclops");
  assert.equal(focusFor("question", "And how do I avoid it?", a, [{ trial: "lotus", role: "oracle" }]), "lotus");
  assert.ok(asksForProphecy("Give me a prophecy."));
  assert.ok(!asksForProphecy("What was my last prophecy?"));
  assert.ok(!asksForProphecy("How can I defeat the Cyclops?"));
});

test("the context holds only what was recorded, and says when nothing was", () => {
  const empty = buildOracleContext({ kind: "question", question: "What are my weaknesses?", save: started(), memory: memoryWith([]), player: { name: null, signedIn: false }, now: NOW });
  assert.equal(empty.focus, null);
  assert.deepEqual(empty.request.context.evidence, []);
  assert.ok(empty.request.context.voyage.some(l => /No round has been recorded/.test(l)));
  assert.ok(empty.request.context.memory.some(l => /first visit/.test(l)));
  let save = started();
  for (let i = 0; i < 2; i++) save = finishAttempt(save, "cyclops", summary(false));
  const m = memoryWith([attempt({ setbacks: rubble }), attempt({ setbacks: rubble })], { visits: [{ at: NOW - 3 * DAY }] });
  const full = buildOracleContext({ kind: "question", question: "How can I defeat the Cyclops?", save, memory: m, player: { name: "Nikos", signedIn: true }, now: NOW });
  assert.equal(full.focus, "cyclops");
  const c = full.request.context;
  assert.equal(c.player.name, "Nikos");
  assert.ok(c.focus.facts.includes("2 failed attempts"));
  assert.ok(c.focus.facts.some(f => /68% left-lane usage/.test(f)));
  assert.equal(c.trials.length, 8, "every trial is one line, the same for every question");
  assert.equal(c.trials.filter(l => /never attempted/.test(l)).length, 7);
  assert.ok(c.voyage.some(l => /Most costly trial so far: Cyclops' Cave, 2 recorded defeats/.test(l)));
  assert.ok(c.focus.counsel[0].startsWith("Spend less time in the left lane"));
  assert.deepEqual(c.attempted, ["cyclops"]);
  assert.ok(JSON.stringify(full.request).length < 12000, "a request stays small");
  assert.ok(!JSON.stringify(full.request).includes("@"), "no address or account detail is sent");
});

test("rounds kept only by an older save are carried over once, and described as such", () => {
  let save = finishAttempt(started(), "cyclops", summary(false));
  const old = importedAttempts(save, "v-1");
  assert.equal(old.length, 1);
  assert.equal(old[0].metrics.laneLeft, 68);
  assert.equal(old[0].at, 0);
  assert.equal(old[0].metrics.reactionMs, undefined);
  const { request } = buildOracleContext({ kind: "greeting", save, memory: memoryWith(old), player: { name: null, signedIn: false }, now: NOW });
  assert.ok(request.context.voyage.some(l => /kept only the result, time and score of 1 earlier round/.test(l)));
});

test("suggested questions always have something behind them", () => {
  assert.ok(!suggestions(analyse(started(), memoryWith([]), NOW)).some(q => /lose|weakness/.test(q)));
  const s = suggestions(analyse(finishAttempt(started(), "cyclops", summary(false)), memoryWith([attempt()]), NOW));
  assert.ok(s.includes("Why did I lose at Cyclops' Cave?"));
});

// ------------------------------------------------------------------ prophecies
const prophecy = (condition, over = {}) => ({ id: "p-1", at: NOW, trial: "cyclops", title: "The Giant's Patience", text: "The path you trust may become the path that betrays you.", advice: "Vary your movements.", evidence: ["68% left-lane usage"], condition, model: "m", ...over });
const strikes = { id: "habit-strikes", text: "Hold the left lane...", premise: { metric: "laneLeft", op: "gte", value: 50 }, outcome: { metric: "hitsTaken", op: "gte", value: 2 }, horizon: 3 };

test("a prophecy is judged by fixed rules on later rounds, and by nothing else", () => {
  const p = prophecy(strikes), later = over => attempt({ at: NOW + ++seq, ...over });
  assert.equal(judge(p, []).status, "awaiting");
  assert.equal(judge(p, [attempt({ at: NOW - 1 })]).status, "awaiting", "earlier rounds do not count");
  assert.equal(judge(p, [later({})]).status, "fulfilled");
  assert.match(judge(p, [later({})]).result, /Defeat at Cyclops' Cave: 68% of the run in the left lane; 3 hits taken/);
  assert.equal(judge(p, [later({ metrics: { hitsTaken: 1 } })]).status, "unfulfilled");
  for (const over of [{ mode: "practice" }, { mode: "lab" }, { outcome: "abandoned" }, { trial: "lotus" }]) assert.equal(judge(p, [later(over)]).status, "awaiting", JSON.stringify(over));
  const varied = () => later({ metrics: { laneLeft: 30, hitsTaken: 3 } });
  assert.equal(judge(p, [varied(), varied()]).status, "awaiting");
  assert.equal(judge(p, [varied(), varied(), varied()]).status, "unproven", "its moment never came");
  assert.equal(judge(prophecy(null), [later({})]).status, "unproven");
  // A round that never measured the sign cannot settle it.
  const blind = later({}); delete blind.metrics.hitsTaken;
  assert.equal(judge(p, [blind]).status, "awaiting");
  // The first round that tests it decides, whatever follows.
  assert.equal(judge(p, [later({ metrics: { hitsTaken: 1 } }), later({})]).status, "unfulfilled");
});

test("a settled verdict is kept for good, and settling is repeatable", () => {
  const p = prophecy(strikes), round = attempt({ at: NOW + 5 });
  const settled = settleAll([p], [round], {});
  assert.equal(settled["p-1"].status, "fulfilled");
  assert.deepEqual(settleAll([p], [round], settled), {});
  assert.equal(verdictFor(p, [], settled).status, "fulfilled", "kept even after the round falls out of memory");
  assert.deepEqual(settleAll([prophecy(null)], [round], {}), {}, "an unmeasured prophecy is never settled, only unproven");
});

test("a cause that did not strike is a measured zero, but not in a round that never recorded causes", () => {
  const p = prophecy({ id: "cause-fails", text: "x", outcome: { metric: "hit:falling-rubble", op: "lte", value: 0 }, horizon: 1 });
  assert.equal(judge(p, [attempt({ at: NOW + 1 })]).status, "fulfilled");
  assert.equal(judge(p, [attempt({ at: NOW + 1, metrics: { "hit:falling-rubble": 2 } })]).status, "unfulfilled");
  assert.equal(judge(p, [attempt({ at: NOW + 1, imported: true })]).status, "awaiting");
});

test("the signs on offer come from the player's own figures", () => {
  const rounds = [attempt({ setbacks: rubble }), attempt({ setbacks: rubble })];
  const signs = conditionsFor(profileFor("cyclops", started(), rounds));
  assert.ok(signs.length >= 4 && signs.length <= 6);
  assert.ok(signs.some(s => s.id === "habit-strikes" && s.premise.metric === "laneLeft"));
  assert.ok(signs.some(s => s.id === "cause-returns" && s.outcome.metric === "hit:falling-rubble"));
  assert.equal(new Set(signs.map(s => s.id)).size, signs.length);
  // An unplayed trial offers only the outcome of the first meeting.
  assert.deepEqual(conditionsFor(profileFor("circe", started(), [])).map(s => s.id), ["win", "fall"]);
});

test("counsel is written by the game and answers what really went wrong", () => {
  const p = profileFor("cyclops", started(), [attempt({ setbacks: rubble }), attempt({ setbacks: rubble })]);
  assert.deepEqual(counselFor(p).slice(0, 2), ["Spend less time in the left lane and more in the middle and right.", "Jump the falling rubble, or change lanes before it lands."]);
  for (const id of ["lotus", "cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"]) {
    const none = counselFor(profileFor(id, started(), []));
    assert.ok(none.length >= 2 && none.length <= 4 && none.every(x => x.length <= 160 && x.endsWith(".")), id);
  }
});

test("the costliest trial is the one that has really cost most", () => {
  const rounds = [attempt(), attempt(), attempt({ trial: "lotus" }), attempt({ trial: "lotus", outcome: "won" })];
  assert.equal(hardestTrial(["lotus", "cyclops", "circe"].map(id => profileFor(id, started(), rounds))).trial, "cyclops");
  assert.equal(hardestTrial([profileFor("circe", started(), [])]), null);
});

// ---------------------------------------------------------------------- memory
const store = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k), m }; };
const draft = (over = {}) => { const { id, at, voyage, notables, ...rest } = attempt(over); return rest; };

test("memory is kept per player and read back; another player never sees it", () => {
  const storage = store();
  assert.equal(memoryKeyFor(), "farshore-delphi-v1");
  const guest = new OracleMemory({ key: memoryKeyFor(), storage, now: () => NOW });
  guest.recordAttempt(draft());
  guest.addTurn({ role: "player", kind: "question", text: "Why did I lose?" });
  guest.setPrefs({ speak: false });
  const alice = new OracleMemory({ key: memoryKeyFor("farshore-online:alice"), storage, now: () => NOW });
  assert.equal(alice.snapshot().attempts.length, 0);
  alice.recordAttempt(draft({ trial: "lotus" }));
  const again = new OracleMemory({ key: memoryKeyFor(), storage, now: () => NOW });
  assert.equal(again.snapshot().attempts.length, 1);
  assert.equal(again.snapshot().attempts[0].trial, "cyclops");
  assert.equal(again.snapshot().turns[0].text, "Why did I lose?");
  assert.equal(again.snapshot().prefs.speak, false);
});

test("recording a round settles the prophecy it decides", () => {
  let now = NOW;
  const memory = new OracleMemory({ key: "k", storage: store(), now: () => now });
  memory.saveProphecy(prophecy(strikes));
  memory.saveProphecy(prophecy(strikes));
  assert.equal(memory.snapshot().prophecies.length, 1, "saved once");
  now += 1000;
  const { settled } = memory.recordAttempt(draft());
  assert.equal(settled["p-1"].status, "fulfilled");
  assert.equal(memory.snapshot().verdicts["p-1"].status, "fulfilled");
});

test("broken storage never breaks the Oracle: sound entries are kept, the rest dropped", () => {
  assert.equal(readMemory("{not json").attempts.length, 0);
  assert.equal(readMemory(JSON.stringify({ v: 9 })).turns.length, 0);
  const good = attempt(), m = readMemory(JSON.stringify({ ...emptyMemory(NOW), attempts: [good, { ...good, id: 5 }, { trial: "nowhere" }], turns: [{ id: "t-1", at: 1, role: "player", kind: "question", text: "hi" }, "nonsense"], prefs: { speak: "loud" } }));
  assert.equal(m.attempts.length, 1);
  assert.equal(m.turns.length, 1);
  assert.equal(m.prefs.speak, true);
  const failing = { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); }, removeItem() {} };
  const memory = new OracleMemory({ key: "k", storage: failing, now: () => NOW });
  memory.recordAttempt(draft());
  assert.equal(memory.snapshot().attempts.length, 1);
});

test("merging two devices is a union by id, oldest first, within the limits", () => {
  const a = attempt({ id: "a-x", at: 10 }), b = attempt({ id: "a-y", at: 5 });
  const merged = mergeEntries(memoryWith([a]), [{ kind: "attempt", id: "a-x", at: 10, body: { ...a, score: 1 } }, { kind: "attempt", id: "a-y", at: 5, body: b }, { kind: "attempt", id: "bad", at: 1, body: { junk: true } }]);
  assert.deepEqual(merged.attempts.map(x => x.id), ["a-y", "a-x"]);
  assert.equal(merged.attempts[1].score, a.score, "an entry is never rewritten");
});

test("an account's memory syncs in batches, and nothing is lost while it cannot", async () => {
  const server = new Map();
  let up = false;
  const fetcher = async (url, init = {}) => {
    if (!up) throw new TypeError("offline");
    if (!init.method) return Response.json({ entries: [...server.values()] });
    const body = JSON.parse(init.body);
    assert.ok(init.body.length < 24000);
    for (const e of body.entries) server.set(`${e.kind}:${e.id}`, e);
    return Response.json({ saved: body.entries.length });
  };
  const memory = new OracleMemory({ key: "k", remote: true, storage: store(), fetcher, now: () => NOW });
  for (let i = 0; i < 30; i++) memory.recordAttempt(draft({ id: undefined }));
  await new Promise(r => setTimeout(r, 10));
  assert.equal(memory.sync, "pending");
  assert.equal(memory.snapshot().unsynced.length, 30);
  up = true;
  await memory.connect();
  assert.equal(memory.sync, "saved");
  assert.equal(memory.snapshot().unsynced.length, 0);
  assert.equal([...server.keys()].filter(k => k.startsWith("attempt:")).length, 30);
  // A second device starts empty, and gains everything without adding a voyage of its own.
  const other = new OracleMemory({ key: "k", remote: true, storage: store(), fetcher, now: () => NOW + 1 });
  await other.connect();
  assert.equal(other.snapshot().attempts.length, 30);
  assert.deepEqual(other.snapshot().voyages.map(v => v.id), memory.snapshot().voyages.map(v => v.id));
  memory.dispose(); other.dispose();
});

test("a new voyage begins only once the last one was really played", () => {
  let now = NOW;
  const memory = new OracleMemory({ key: "k", storage: store(), now: () => ++now });
  memory.startVoyage();
  assert.equal(memory.snapshot().voyages.length, 1);
  memory.recordAttempt(draft());
  memory.startVoyage();
  assert.equal(memory.snapshot().voyages.length, 2);
  assert.notEqual(memory.voyage, memory.snapshot().attempts[0].voyage);
});

test("forgetting clears what was asked and nothing else", async () => {
  const memory = new OracleMemory({ key: "k", storage: store(), now: () => NOW });
  memory.recordAttempt(draft());
  memory.addTurn({ role: "oracle", kind: "answer", text: "So." });
  assert.ok(await memory.forget("conversation"));
  assert.equal(memory.snapshot().turns.length, 0);
  assert.equal(memory.snapshot().attempts.length, 1);
  assert.ok(await memory.forget("everything"));
  assert.equal(memory.snapshot().attempts.length, 0);
  assert.equal(memory.snapshot().imported, true, "the old save is not carried over again");
});

test("trials passed with Athena's help are described as such", () => {
  const save = assistTrial(started(), "lotus");
  const { request } = buildOracleContext({ kind: "greeting", save, memory: memoryWith([]), player: { name: null, signedIn: false }, now: NOW });
  const all = request.context.trials.join(" ");
  assert.match(all, /Lotus-Eaters: passed with Athena's help/);
});
