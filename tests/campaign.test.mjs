// Phase 5, The Odyssey campaign: the rules under the story. The registry and
// its lint, the CampaignDirector's transitions (only gameplay completes a
// chapter; defeat returns to the checkpoint), the crew, the checkpoint save's
// validation and slots, the arcade encounter adapter, and the combat rules
// (the player's state machine, the enemies' brain and the boss framework).
// Browser checks live in scripts/verify-phase5-campaign.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import { CHAPTERS, lintChapters, chapter } from "../src/campaign/chapters.ts";
import { CampaignDirector, freshCampaign, MAX_HEALTH } from "../src/campaign/director.ts";
import { applyCrewEvent, crewSummary, freshCrew, parseCrew } from "../src/campaign/crew.ts";
import { objectiveMet, OBJECTIVE_TYPES } from "../src/campaign/objectives.ts";
import { toSave, parseCampaignSave, canReplay, journeySummary } from "../src/campaign/save.ts";
import { CampaignEncounterAdapter, TICKET_TTL_MS } from "../src/campaign/encounter-adapter.ts";
import { PlayerCombat, COMBAT_STATES } from "../src/systems/combat/player-combat.ts";
import { PLAYER_CHAIN, DODGE, GUARD, ENEMY_MOVES } from "../src/systems/combat/moves.ts";
import { EnemyBrain, TUNING, ENEMY_STATES } from "../src/systems/combat/enemy-brain.ts";
import { BossEncounter, WARDEN_OF_THE_SHORE } from "../src/systems/combat/boss.ts";
import { PROLOGUE_EVENTS } from "../src/campaign/prologue/dev-run.ts";

const memory = () => {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m };
};

/** The events a player's run through the prologue produces, in order. */
const PROLOGUE_RUN = [
  { type: "cinematic.ended", cinematic: "against-the-tide", skipped: false },
  { type: "cinematic.ended", cinematic: "awakening", skipped: false },
  { type: "zone.entered", zone: "wreckage" },
  { type: "crew.found", crew: "polites" },
  { type: "zone.entered", zone: "past-the-mast" },
  { type: "interacted", id: "prologue.crate" },
  { type: "zone.entered", zone: "grove-edge" },
  { type: "encounter.won", encounter: "grove-ambush" },
  { type: "crew.rescued", crew: "elpenor" },
  { type: "zone.entered", zone: "temple-steps" },
  { type: "encounter.won", encounter: "warden-of-the-shore" },
  { type: "crew.rescued", crew: "eurylochus" },
  { type: "boarded", vessel: "ships-boat", crew: 3 },
];

test("the registry: ten chapters in order, only the prologue playable, and the lint is clean", () => {
  assert.deepEqual(lintChapters(), []);
  assert.deepEqual(CHAPTERS.map(c => `${c.numeral}: ${c.title}`), [
    "Prologue: The Shipwreck",
    "Chapter I: The Hushbloom Garden",
    "Chapter II: The Deepshepherd's Hollow",
    "Chapter III: The Gale Reaches",
    "Chapter IV: The Glass Conservatory",
    "Chapter V: The Choir Narrows",
    "Chapter VI: The Gullet Strait",
    "Chapter VII: The Driftwreck Crossing",
    "Chapter VIII: The Hall of Twelve Rings",
    "Epilogue: Beyond the Veil",
  ]);
  // Chapters I to VIII are the eight islands, in trial order.
  assert.deepEqual(CHAPTERS.slice(1, 9).map(c => c.trial), ["lotus", "cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"]);
  assert.deepEqual(CHAPTERS.filter(c => c.status === "playable").map(c => c.id), ["prologue"]);
  assert.equal(chapter("chapter-1").trial, "lotus");
  assert.equal(chapter("chapter-2").trial, "cyclops");
  assert.equal(chapter("chapter-8").region, "ithaca", "Saltspire is the harbor town");
});

test("the lint rejects a chapter that would complete on a film or skip a stage", () => {
  const bad = structuredClone(CHAPTERS.slice(0, 2));
  bad[0].stages = [{ id: "a", objective: null, film: "f", next: "complete" }];
  assert.ok(lintChapters(bad).some(p => /gameplay objective/.test(p)));
  const skip = structuredClone(CHAPTERS.slice(0, 2));
  skip[0].stages[0].next = skip[0].stages[2].id;
  assert.ok(lintChapters(skip).some(p => /next should be/.test(p)));
});

test("every objective type has a rule, and no film event meets any objective", () => {
  for (const type of OBJECTIVE_TYPES) {
    const o = { id: "x", type, target: "t", label: "x", count: 0 };
    assert.equal(objectiveMet(o, { type: "cinematic.ended", cinematic: "t", skipped: false }), false, type);
  }
});

test("the director walks the prologue on gameplay events and completes it only at the boat", () => {
  const d = new CampaignDirector(freshCampaign());
  assert.equal(d.state.stage, "storm");
  let completed = null;
  const seen = [];
  for (const e of PROLOGUE_RUN) {
    const r = d.dispatch(e);
    assert.ok(r.advanced, `${e.type} should advance from ${seen.at(-1) ?? "storm"}`);
    seen.push(d.state.stage);
    if (r.completed) {
      completed = r.completed;
      assert.ok(r.effects.some(x => x.kind === "chapter.complete" && x.next === "chapter-1"));
      assert.ok(r.effects.some(x => x.kind === "title" && x.title === "The Hushbloom Garden"));
      assert.ok(r.effects.some(x => x.kind === "save"));
    }
  }
  assert.equal(completed, "prologue");
  assert.deepEqual(d.state.completedChapters, ["prologue"]);
  assert.equal(d.state.chapter, "chapter-1");
  assert.equal(d.state.stage, null, "Chapter I is not built: the voyage waits");
  assert.equal(d.playable, false);
  assert.equal(crewSummary(d.state.crew).rescued, 3);
  assert.ok(d.log.every((t, i) => i === 0 || d.log[i - 1].to === t.from), "transitions chain without gaps");
});

test("events out of order, films and buttons never move the story", () => {
  const d = new CampaignDirector(freshCampaign());
  d.dispatch(PROLOGUE_RUN[0]);
  d.dispatch(PROLOGUE_RUN[1]);
  assert.equal(d.state.stage, "wreckage");
  for (const e of [{ type: "zone.entered", zone: "grove-edge" }, { type: "boarded", vessel: "ships-boat", crew: 3 }, { type: "cinematic.ended", cinematic: "departure", skipped: true }, { type: "encounter.won", encounter: "warden-of-the-shore" }]) {
    assert.equal(d.dispatch(e).advanced, false, e.type);
  }
  assert.equal(d.state.stage, "wreckage");
  // The facts were still recorded (an encounter won out of turn is remembered, not acted on).
  assert.ok(d.state.encounters.includes("warden-of-the-shore"));
  // Boarding with too few men does not complete the chapter.
  const late = new CampaignDirector(freshCampaign());
  for (const e of PROLOGUE_RUN.slice(0, -1)) late.dispatch(e);
  assert.equal(late.dispatch({ type: "boarded", vessel: "ships-boat", crew: 2 }).completed, null);
});

test("skipping the opening films lands on the first playable checkpoint", () => {
  const d = new CampaignDirector(freshCampaign());
  d.dispatch({ type: "cinematic.ended", cinematic: "against-the-tide", skipped: true });
  const r = d.dispatch({ type: "cinematic.ended", cinematic: "awakening", skipped: true });
  assert.equal(d.state.stage, "wreckage");
  assert.equal(d.state.checkpoint.id, "beach");
  assert.ok(r.effects.some(e => e.kind === "save"));
});

test("defeat returns to the last checkpoint with full health, without replaying a seen film", () => {
  const d = new CampaignDirector(freshCampaign());
  for (const e of PROLOGUE_RUN.slice(0, 10)) d.dispatch(e);
  assert.equal(d.state.stage, "warden");
  assert.equal(d.state.checkpoint.stage, "warden");
  d.dispatch({ type: "cinematic.ended", cinematic: "warden-intro", skipped: false });
  d.state.health = 4;
  assert.deepEqual(d.dispatch({ type: "player.defeated" }).effects, [{ kind: "restart" }]);
  const effects = d.restartFromCheckpoint();
  assert.equal(d.state.stage, "warden");
  assert.equal(d.state.health, MAX_HEALTH);
  assert.ok(!effects.some(e => e.kind === "cinematic"), "the intro is not replayed");
  assert.ok(effects.some(e => e.kind === "encounter" && e.id === "warden-of-the-shore"));
});

test("Restart Checkpoint after progress puts the story back as it was at the checkpoint (no won fight without foes)", () => {
  const d = new CampaignDirector(freshCampaign());
  // Through the crate (the arms taken, as the controller reports them), the ambush and Elpenor's
  // rescue, on to the ruins (the checkpoint is still the grove).
  for (const e of PROLOGUE_RUN.slice(0, 6)) d.dispatch(e);
  d.dispatch({ type: "item.collected", item: "xiphos" });
  for (const e of PROLOGUE_RUN.slice(6, 9)) d.dispatch(e);
  assert.equal(d.state.stage, "ruins");
  assert.equal(d.state.checkpoint.id, "grove");
  assert.ok(d.state.encounters.includes("grove-ambush"));
  d.restartFromCheckpoint();
  assert.equal(d.state.stage, "defend");
  assert.ok(!d.state.encounters.includes("grove-ambush"), "the ambush is to be fought again");
  assert.equal(d.state.crew.find(c => c.id === "elpenor").status, "missing");
  assert.equal(d.state.crew.find(c => c.id === "polites").status, "following", "facts from before the checkpoint stay");
  assert.ok(d.state.items.includes("xiphos"), "the arms taken before the checkpoint stay taken");
  assert.ok(d.state.cinematics.includes("awakening"), "films seen stay seen");
  // And the fight can be won again from there.
  assert.ok(d.dispatch({ type: "encounter.won", encounter: "grove-ambush" }).advanced);
  // The snapshot survives the save.
  const back = parseCampaignSave(JSON.parse(JSON.stringify(toSave(d.state, "main"))), "main");
  assert.deepEqual(back.checkpoint.facts.encounters, []);
  assert.equal(back.checkpoint.facts.crew.find(c => c.id === "polites").status, "following");
});

test("losing the man you protect fails the stage (back to its checkpoint)", () => {
  const d = new CampaignDirector(freshCampaign());
  for (const e of PROLOGUE_RUN.slice(0, 7)) d.dispatch(e);
  assert.equal(d.state.stage, "defend");
  assert.deepEqual(d.dispatch({ type: "crew.lost", crew: "elpenor" }).effects, [{ kind: "restart" }]);
});

test("the crew: found, following, aboard; summaries; stored records cannot fake a rescue", () => {
  let crew = freshCrew();
  assert.deepEqual(crewSummary(crew), { rescued: 0, total: 3, following: 0 });
  crew = applyCrewEvent(crew, { type: "crew.found", crew: "polites" }, "prologue");
  assert.equal(crew.find(c => c.id === "polites").status, "following");
  assert.deepEqual(crew.find(c => c.id === "polites").involvement, ["prologue"]);
  crew = applyCrewEvent(crew, { type: "boarded", vessel: "b", crew: 1 }, "prologue");
  assert.equal(crew.find(c => c.id === "polites").status, "aboard");
  assert.equal(crewSummary(crew).rescued, 1);
  const forged = parseCrew([{ id: "elpenor", status: "following", rescued: false }, { id: "nobody", status: "aboard", rescued: true }]);
  assert.equal(forged.find(c => c.id === "elpenor").status, "missing");
  assert.equal(forged.length, 3);
});

test("the checkpoint save round-trips and refuses what it cannot trust", () => {
  const d = new CampaignDirector(freshCampaign());
  for (const e of PROLOGUE_RUN.slice(0, 5)) d.dispatch(e);
  d.state.position = [1.234, 2, -60.557];
  d.state.health = 61.6;
  const save = toSave(d.state, "main", null, 1000);
  const back = parseCampaignSave(JSON.parse(JSON.stringify(save)), "main");
  assert.equal(back.stage, "crate");
  assert.deepEqual(back.position, [1.23, 2, -60.56]);
  assert.equal(back.health, 62);
  assert.equal(back.crew.find(c => c.id === "polites").rescued, true);
  assert.equal(parseCampaignSave({ ...save, stage: "nowhere" }, "main"), null);
  assert.equal(parseCampaignSave({ ...save, version: 2 }, "main"), null);
  assert.equal(parseCampaignSave(save, "replay"), null, "a main save is not a replay");
  assert.equal(parseCampaignSave({ ...save, chapter: "chapter-2", stage: null, completedChapters: ["prologue"] }, "main"), null, "no skipping chapters");
  assert.equal(parseCampaignSave({ ...save, position: [1e9, 0, 0] }, "main").position, null);
  assert.equal(parseCampaignSave({ ...save, health: -50 }, "main").health, 1);
  assert.equal(parseCampaignSave("{}", "main"), null);
  // The finished prologue: Chapter I awaits, resumable only when it is built.
  const done = new CampaignDirector(freshCampaign());
  for (const e of PROLOGUE_RUN) done.dispatch(e);
  const waiting = parseCampaignSave(JSON.parse(JSON.stringify(toSave(done.state, "main"))), "main");
  assert.equal(waiting.chapter, "chapter-1");
  assert.equal(journeySummary(waiting).resumable, false);
  assert.ok(canReplay(waiting, "prologue"));
  assert.ok(!canReplay(waiting, "chapter-1"));
  assert.ok(!canReplay(null, "prologue"));
  // A replay slot names what it replays.
  const replay = toSave(freshCampaign(), "replay", "prologue");
  assert.equal(parseCampaignSave(replay, "replay").replayOf, "prologue");
  assert.equal(parseCampaignSave({ ...replay, replayOf: null }, "replay"), null);
});

test("the encounter adapter: only the live ticket's own result comes back, once; a quit is not a win", () => {
  let now = 5000;
  const store = memory();
  const a = new CampaignEncounterAdapter(store, () => now, () => "abcdefgh");
  const { ticket, url } = a.issue("chapter-1", "lotus-maze", "lotus");
  assert.equal(url, `/?campaign=${ticket.token}`);
  assert.equal(a.ticket("wrong"), null);
  assert.equal(a.report("wrong", "won"), false);
  assert.ok(a.report(ticket.token, "won", 1200));
  assert.deepEqual(a.collect(ticket.token), { type: "trial.result", trial: "lotus", encounter: "lotus-maze", outcome: "won" });
  assert.equal(a.collect(ticket.token), null, "collected once");
  const second = a.issue("chapter-1", "lotus-maze", "lotus");
  a.report(second.ticket.token, "quit");
  assert.equal(a.collect(second.ticket.token).outcome, "quit");
  const third = a.issue("chapter-1", "lotus-maze", "lotus");
  now += TICKET_TTL_MS + 1;
  assert.equal(a.report(third.ticket.token, "won"), false, "a stale ticket cannot report");
  assert.equal(a.collect(third.ticket.token), null);
  // A result tampered to another trial is ignored.
  now = 5000;
  const fourth = a.issue("chapter-2", "cave-escape", "cyclops");
  a.report(fourth.ticket.token, "won");
  store.setItem("farshore:campaign-encounter-result", JSON.stringify({ ...JSON.parse(store.getItem("farshore:campaign-encounter-result")), trial: "bow" }));
  assert.equal(a.collect(fourth.ticket.token), null);
});

// ---------------------------------------------------------------- combat

const step = (c, input, seconds, dt = 1 / 60) => {
  const out = [];
  for (let t = 0; t < seconds; t += dt) {
    c.update(dt, { attack: false, block: false, dodge: false, dirX: 0, dirZ: 0, facing: 0, stamina: 1, ...input });
    out.push(...c.take());
    input = { ...input, attack: false, dodge: false };
  }
  return out;
};

test("the player's states are the brief's nine", () => {
  assert.deepEqual([...COMBAT_STATES], ["idle", "locomotion", "windup", "attack", "recovery", "block", "dodge", "hit", "defeated"]);
});

test("an attack winds up, strikes inside the clip's measured window, then recovers; one swing id per blow", () => {
  const c = new PlayerCombat();
  const events = step(c, { attack: true }, 0.5);
  const open = events.find(e => e.type === "strike-open");
  const close = events.find(e => e.type === "strike-close");
  assert.ok(open && close);
  assert.equal(events.filter(e => e.type === "attack").length, 1, "mashing does not start a second blow mid-swing");
  assert.equal(open.swing, close.swing);
  // The window sits where the hand is fastest in sword_a (peak 0.25 s).
  const m = PLAYER_CHAIN[0];
  assert.ok(m.active[0] < 0.25 && m.active[1] > 0.25);
});

test("the chain: three blows when the player keeps attacking, then it starts over", () => {
  const c = new PlayerCombat();
  const ids = [];
  for (let i = 0; i < 90 * 3; i++) {
    c.update(1 / 60, { attack: i % 6 === 0, block: false, dodge: false, dirX: 0, dirZ: 0, facing: 0, stamina: 1 });
    for (const e of c.take()) if (e.type === "attack") ids.push(e.move.id);
  }
  assert.deepEqual(ids.slice(0, 3), ["slash-1", "slash-2", "slash-3"]);
});

test("the shield: blocks from the front only, parries early, breaks without stamina; unblockable goes through", () => {
  const c = new PlayerCombat();
  step(c, { block: true }, 0.12);
  assert.equal(c.state, "block");
  assert.equal(c.receive({ damage: 12, fromYaw: 0 }, 1), "parried");
  step(c, { block: true }, 0.5);
  assert.equal(c.receive({ damage: 12, fromYaw: 0.3 }, 1), "blocked");
  assert.equal(c.health, 100);
  assert.ok(c.takeSpent() > 0);
  assert.equal(c.receive({ damage: 12, fromYaw: Math.PI }, 1), "hurt", "a blow from behind is not blocked");
  assert.equal(c.health, 88);
  const d = new PlayerCombat();
  step(d, { block: true }, 0.6);
  assert.equal(d.receive({ damage: 20, fromYaw: 0 }, 0.05), "guard-broken");
  assert.equal(d.health, 90);
  const e = new PlayerCombat();
  step(e, { block: true }, 0.6);
  assert.equal(e.receive({ damage: 26, fromYaw: 0, unblockable: true }, 1), "hurt");
  assert.ok(GUARD.arc < 360);
});

test("the dodge: invulnerable only inside its window, costs stamina, and moves the body", () => {
  const c = new PlayerCombat();
  step(c, { dodge: true, dirX: 1, dirZ: 0 }, DODGE.iframes[0] + 0.05);
  assert.equal(c.state, "dodge");
  assert.ok(c.motion().speed > 5 && c.motion().x === 1);
  assert.equal(c.receive({ damage: 30, fromYaw: 0 }, 1), "dodged");
  assert.equal(c.health, 100);
  step(c, {}, DODGE.iframes[1]);
  assert.equal(c.receive({ damage: 10, fromYaw: 0 }, 1), "hurt");
  // A hit is followed by a moment of grace (no stun-lock), and health reaching zero is final.
  assert.equal(c.receive({ damage: 10, fromYaw: 0 }, 1), "ignored");
  const f = new PlayerCombat(100, 10);
  assert.equal(f.receive({ damage: 50, fromYaw: 0 }, 1), "defeated");
  assert.equal(f.state, "defeated");
  assert.equal(f.receive({ damage: 50, fromYaw: 0 }, 1), "ignored");
  const tired = new PlayerCombat();
  step(tired, { dodge: true, stamina: 0.01 }, 0.1);
  assert.notEqual(tired.state, "dodge", "no stamina, no roll");
});

test("an enemy always telegraphs before it strikes, and only with a token", () => {
  for (const level of ["easy", "normal", "hard"]) {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const b = new EnemyBrain({ tuning: TUNING[level], home: { x: 0, z: 0 }, patrol: [], moves: { slash: 2, heavy: 1 }, random });
    let preparedFor = 0, strikes = 0, earliest = Infinity;
    for (let i = 0; i < 60 * 20; i++) {
      const cmd = b.update({ dt: 1 / 60, x: 0, z: 0, facing: 0, px: 0, pz: 1.6, visible: true, playerDown: false, playerAttacking: false, noise: null, token: i > 60 * 3, health: 1, alerted: false });
      if (cmd.state === "prepare") preparedFor += 1 / 60;
      if (cmd.strike) {
        strikes++;
        earliest = Math.min(earliest, preparedFor);
        assert.ok(i > 60 * 3, "no blow without the token");
        preparedFor = 0;
      }
    }
    assert.ok(strikes >= 2, `${level}: ${strikes} strikes`);
    assert.ok(earliest >= TUNING[level].telegraph - 1e-6, `${level}: telegraph ${earliest}`);
  }
  assert.ok(TUNING.hard.telegraph < TUNING.easy.telegraph && TUNING.hard.reaction < TUNING.easy.reaction);
  assert.equal(ENEMY_STATES.length, 12);
});

test("an enemy notices, gives up past its leash and goes home; a hit staggers it; defeat is final", () => {
  const b = new EnemyBrain({ tuning: TUNING.normal, home: { x: 0, z: 0 }, patrol: [{ x: 3, z: 0 }], moves: { slash: 1 }, random: () => 0.5 });
  const senses = o => ({ dt: 1 / 60, x: 0, z: 0, facing: 0, px: 0, pz: 8, visible: true, playerDown: false, playerAttacking: false, noise: null, token: false, health: 1, alerted: false, ...o });
  b.update(senses({}));
  assert.equal(b.state, "detect");
  for (let i = 0; i < 60; i++) b.update(senses({}));
  assert.equal(b.state, "approach");
  b.update(senses({ x: 40, z: 0 }));
  assert.equal(b.state, "return");
  b.hurt(false, 0.5);
  assert.equal(b.state, "staggered");
  b.hurt(false, 0);
  assert.equal(b.state, "defeated");
  assert.equal(b.update(senses({})).state, "defeated");
});

test("poise: no stun-lock (a light hit staggers only when footing breaks), armoured swings, refill after rest", () => {
  // The player stands within striking reach (1.75 m), so a brain held in place can attack.
  const senses = o => ({ dt: 1 / 60, x: 0, z: 0, facing: 0, px: 0, pz: 1.4, visible: true, playerDown: false, playerAttacking: false, noise: null, token: true, health: 1, alerted: true, ...o });
  // A scout (poise 30): the first light blow (22) lands without a flinch, the second (24) breaks it.
  const scout = new EnemyBrain({ tuning: TUNING.normal, home: { x: 0, z: 0 }, patrol: [], moves: { slash: 1 }, random: () => 0.5, poise: 30 });
  for (let i = 0; i < 90; i++) scout.update(senses({}));
  assert.notEqual(scout.state, "staggered");
  assert.equal(scout.hurt(false, 0.7, 22), false);
  assert.notEqual(scout.state, "staggered");
  assert.equal(scout.hurt(false, 0.4, 24), true);
  assert.equal(scout.state, "staggered");
  assert.equal(scout.poiseLeft, 30, "footing restored after the stagger");
  // Its footing refills after a rest without hits.
  const rested = new EnemyBrain({ tuning: TUNING.normal, home: { x: 0, z: 0 }, patrol: [], moves: { slash: 1 }, random: () => 0.5, poise: 30 });
  rested.hurt(false, 0.8, 22);
  assert.equal(rested.poiseLeft, 8);
  for (let i = 0; i < 60 * 4; i++) rested.update(senses({ px: 0, pz: 30 }));
  assert.equal(rested.poiseLeft, 30);
  // A light blow into a committed swing trades (no flinch) until footing breaks.
  const swing = new EnemyBrain({ tuning: TUNING.normal, home: { x: 0, z: 0 }, patrol: [], moves: { slash: 1 }, random: () => 0.5, poise: 30 });
  let guard = 0;
  while (swing.state !== "attack" && guard++ < 600) swing.update(senses({}));
  assert.equal(swing.state, "attack");
  assert.equal(swing.hurt(false, 0.8, 10), false);
  assert.equal(swing.state, "attack");
  // The Warden (poise 75, armoured): a heavy finisher (36 x 1.5 = 54) during his wind-up does not break him; the next blow does.
  const warden = new EnemyBrain({ tuning: TUNING.normal, home: { x: 0, z: 0 }, patrol: [], moves: { heavy: 1 }, random: () => 0.5, poise: 75, armoured: true });
  guard = 0;
  while (warden.state !== "prepare" && guard++ < 600) warden.update(senses({}));
  assert.equal(warden.state, "prepare");
  assert.equal(warden.hurt(true, 0.9, 36), false);
  assert.equal(warden.state, "prepare");
  assert.equal(warden.hurt(false, 0.85, 22), true);
  // Steady after a stagger (3 s for the Warden): the next chain lands but cannot stun-lock him.
  const steady = new EnemyBrain({ tuning: TUNING.normal, home: { x: 0, z: 0 }, patrol: [], moves: { heavy: 1 }, random: () => 0.5, poise: 75, armoured: true, steady: 3 });
  steady.hurt(false, 0.9, 80);
  assert.equal(steady.state, "staggered");
  assert.ok(Math.abs(steady.steadyFor - (0.42 + 3)) < 1e-9);
  for (let i = 0; i < 60; i++) steady.update(senses({}));
  assert.equal(steady.hurt(true, 0.8, 80), false, "a heavy blow inside the steady window does not stagger");
  for (let i = 0; i < 60 * 3; i++) steady.update(senses({}));
  assert.equal(steady.steadyFor, 0);
  assert.equal(steady.hurt(true, 0.7, 80), true, "after it, broken footing staggers again");
  // A parry always opens him up, and restores his footing for the next exchange.
  const parried = new EnemyBrain({ tuning: TUNING.normal, home: { x: 0, z: 0 }, patrol: [], moves: { heavy: 1 }, random: () => 0.5, poise: 75, armoured: true });
  parried.hurt(false, 0.9, 40);
  parried.parried();
  assert.equal(parried.state, "staggered");
  assert.equal(parried.poiseLeft, 75);
});

test("the boss framework: phases by health, winded windows, leash, survive victories, reset", () => {
  const boss = new BossEncounter(WARDEN_OF_THE_SHORE);
  boss.start(true);
  assert.equal(boss.state, "intro");
  boss.introDone();
  assert.equal(boss.take()[0].type, "phase");
  boss.moveFinished("heavy");
  assert.equal(boss.take()[0].type, "vulnerable");
  assert.equal(boss.damage(20), 32, "winded: 1.6x");
  boss.update(2, { inArena: true });
  assert.equal(boss.damage(250), 138, "outside a winded window his armour takes most of it (0.55x)");
  const ev = boss.take();
  assert.ok(ev.some(e => e.type === "phase" && e.phase.id === "unbound"));
  assert.equal(boss.phase.adds, 1);
  boss.update(5, { inArena: false });
  assert.ok(boss.take().some(e => e.type === "leash"));
  boss.damage(1000);
  assert.equal(boss.state, "won");
  boss.reset();
  assert.equal(boss.state, "dormant");
  assert.equal(boss.health, WARDEN_OF_THE_SHORE.maxHealth);
  const siege = new BossEncounter({ ...WARDEN_OF_THE_SHORE, victory: { kind: "survive", seconds: 10 } });
  siege.start(false);
  siege.damage(10000);
  assert.equal(siege.health, 1, "a survive fight cannot be won by damage");
  siege.update(11, { inArena: true });
  assert.equal(siege.state, "won");
  assert.throws(() => new BossEncounter({ ...WARDEN_OF_THE_SHORE, phases: [{ ...WARDEN_OF_THE_SHORE.phases[1] }] }));
  assert.ok(ENEMY_MOVES.sweep.unblockable);
});

test("the journey saves when Polites joins and when the arms are taken (not only at checkpoints); the checkpoint stays on the beach", () => {
  const d = new CampaignDirector(freshCampaign());
  const saves = e => e.effects.filter(x => x.kind === "save").length;
  d.dispatch({ type: "cinematic.ended", cinematic: "against-the-tide", skipped: false });
  d.dispatch({ type: "cinematic.ended", cinematic: "awakening", skipped: false });
  d.dispatch({ type: "zone.entered", zone: "wreckage" });
  assert.equal(d.state.stage, "voice");
  const found = d.dispatch({ type: "crew.found", crew: "polites" });
  assert.equal(d.state.stage, "beam");
  assert.equal(saves(found), 1, "Polites joining is saved");
  d.dispatch({ type: "zone.entered", zone: "past-the-mast" });
  // The game's order: the arms come out of the crate, then the search counts.
  d.dispatch({ type: "item.collected", item: "xiphos" });
  d.dispatch({ type: "item.collected", item: "aspis" });
  assert.equal(d.state.stage, "crate", "items alone do not finish the search");
  const armed = d.dispatch({ type: "interacted", id: "prologue.crate" });
  assert.equal(d.state.stage, "footprints");
  assert.equal(saves(armed), 1, "taking the sword and shield is saved");
  assert.deepEqual(toSave(d.state, "main").items, ["xiphos", "aspis"], "and the save holds them");
  assert.equal(d.state.checkpoint.id, "beach");
  assert.ok(!found.effects.some(x => x.kind === "checkpoint") && !armed.effects.some(x => x.kind === "checkpoint"));
});

test("every rescue and every won fight is saved the moment it happens, with the man it saved", () => {
  const d = new CampaignDirector(freshCampaign());
  const saves = e => e.effects.filter(x => x.kind === "save").length;
  const crewOf = id => toSave(d.state, "main").crew.find(c => c.id === id)?.status;
  const at = PROLOGUE_EVENTS.findIndex(e => e.type === "zone.entered" && e.zone === "grove-edge");
  for (const e of PROLOGUE_EVENTS.slice(0, at + 1)) d.dispatch(e);
  assert.equal(d.state.stage, "defend");
  const won = d.dispatch({ type: "encounter.won", encounter: "grove-ambush" });
  assert.equal(saves(won), 1, "the ambush won is saved");
  const elpenor = d.dispatch({ type: "crew.rescued", crew: "elpenor" });
  assert.equal(d.state.stage, "ruins");
  assert.equal(saves(elpenor), 1, "Elpenor's rescue is saved");
  assert.notEqual(crewOf("elpenor"), "missing", "and the save holds him");
  d.dispatch({ type: "zone.entered", zone: "temple-steps" });
  const warden = d.dispatch({ type: "encounter.won", encounter: "warden-of-the-shore" });
  assert.equal(saves(warden), 1, "the Warden's fall is saved");
  const eurylochus = d.dispatch({ type: "crew.rescued", crew: "eurylochus" });
  assert.equal(d.state.stage, "regroup");
  assert.equal(saves(eurylochus), 1, "Eurylochus's rescue is saved (with the regroup checkpoint)");
  assert.notEqual(crewOf("eurylochus"), "missing");
});
