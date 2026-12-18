import test from "node:test";
import assert from "node:assert/strict";
import { GAME_RULES_NOTE, openMenu, settle } from "../src/lib/arcade/decisions.ts";
import { adaptivePlan, standardPlan } from "../src/lib/arcade/arcade.ts";
import { BOW, archeryShot, bestAim, bowPhysics, mythicAction, newMythic, tickMythic } from "../src/lib/encounters/mythic.ts";
import { blockTargets, bowMenu } from "../src/lib/ai/antinous.ts";
import { boardStrategy } from "../src/lib/ai/ithaca.ts";
import { caveAction, newCave, tickCave } from "../src/lib/encounters/cave-runner.ts";
import { doctrineOfPlan, doctrinesFor } from "../src/lib/ai/cyclops.ts";
import { MAX_NOTES, MIN_NOTES, WEAVE_MAX_SHARE, proposalFor } from "../src/lib/ai/sirens.ts";

function advance(s, ms) { for (let elapsed = 0; elapsed < ms && !s.done; elapsed += 50) s = tickMythic(s, Math.min(50, ms - elapsed)); return s; }
function loose(s, aim) {
  if (aim) for (const field of ["aim", "elevation"]) s = mythicAction(s, { type: "aim", field, value: aim[field] });
  s = mythicAction(s, { type: "draw", held: true });
  s = advance(s, 1000);
  return mythicAction(s, { type: "draw", held: false });
}
const menuOf = () => openMenu("bow-1", "Corvane's arrow 1 of 5", { score: "Kael 9, Corvane 0" }, [
  { id: "full", label: "Read the full draught", features: { "expected rings": 9.4 }, score: 9.4 },
  { id: "block-6", label: "Lodge an arrow in ring 6", features: { "expected rings": 5.8 }, score: 7.1 },
], 1000);

test("the game's pick is the highest-scored option, and the record says the rules chose it", () => {
  const pending = { menu: menuOf() };
  assert.equal(pending.menu.enginePick, "full", "the game's own pick is its highest score");
  const settled = settle(pending);
  assert.equal(settled.option.id, "full");
  assert.deepEqual([settled.chooser.by, settled.chooser.enginePick, settled.chooser.note], ["game", "Read the full draught", GAME_RULES_NOTE]);
  assert.match(settled.reason, /Game's pick/);
});

test("Antinous' menus keep their promises on every tier, across many draughts and lines", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    for (let seed = 1; seed <= 40; seed++) {
      let s = newMythic("bow", difficulty, adaptivePlan("bow"), false, seed * 7907);
      const ideal = bestAim(s.wind, 0, difficulty);
      s = loose(s, { ...ideal, aim: ideal.aim + ((seed % 7) - 3) * 0.6 });
      const menu = s.decision.menu, physics = bowPhysics(s);
      assert.ok(menu.options.length >= 2, `${difficulty} ${seed}: a real choice`);
      assert.ok(menu.options.some(o => o.id === "full"), "the wind reader can always read the full draught");
      const blocks = menu.options.filter(o => o.id.startsWith("block-"));
      if (difficulty === "easy") assert.equal(blocks.length, 0, "easy never lodges an arrow");
      assert.ok(blocks.length <= (difficulty === "hard" ? 2 : 1));
      for (const option of blocks) {
        const axe = Number(option.id.slice(6));
        assert.ok(axe >= 2, "at least one axe stays clear before the narrowed one");
        // Replayed through the real flight, the narrowed axe really costs the line.
        assert.ok(archeryShot(s.shot.aim, s.wind, axe, "rival", difficulty).rings < archeryShot(s.shot.aim, s.wind, 0, "rival", difficulty).rings);
        assert.ok(option.features["expected rings"] <= 6, "a block shot's own count is capped");
      }
      const boast = menu.options.find(o => o.id === "boast");
      assert.equal(!!boast, boardStrategy(s.score, s.rivalScore).strategy === "guard", "pride only when he leads comfortably");
      for (const option of menu.options) assert.ok(Number.isFinite(option.features["expected rings"]));
      assert.deepEqual(blockTargets({ ...menuView(s), playerAim: s.shot.aim }, physics).slice(0, blocks.length).map(t => `block-${t.axe}`), blocks.map(b => b.id));
    }
  }
  // No block on the last arrow: there is no next shot for it to narrow.
  let last = newMythic("bow", "hard", adaptivePlan("bow"), false, 31);
  last = { ...last, turn: BOW.turns };
  last = loose(last, bestAim(last.wind, 0, "hard"));
  assert.equal(last.decision.menu.options.some(o => o.id.startsWith("block-")), false);
  // The unsteady suitor cannot read the full draught at all.
  const unsteady = loose(newMythic("bow", "normal", standardPlan("bow")));
  assert.equal(unsteady.decision.menu.options.some(o => o.id === "full"), false);
});
const menuView = s => ({ difficulty: s.difficulty, planId: s.plan.planId, turn: s.turn, score: s.score, rivalScore: s.rivalScore, wind: s.wind, seed: s.seed });

test("menus are measured from a private seed: building one never changes how the contest plays", () => {
  const a = loose(newMythic("bow", "hard", adaptivePlan("bow"), false, 99));
  const view = { ...menuView(a), playerAim: a.shot.aim };
  const first = bowMenu(view, bowPhysics(a), "x", 0), second = bowMenu(view, bowPhysics(a), "x", 0);
  assert.deepEqual(first, second);
  assert.equal(a.seed, loose(newMythic("bow", "hard", adaptivePlan("bow"), false, 99)).seed);
});

test("the rival announces his pick as he lines up, then looses it on time", () => {
  let s = loose(newMythic("bow", "hard", adaptivePlan("bow"), false, 4200));
  const menu = s.decision.menu, pick = menu.options.find(o => o.id === menu.enginePick);
  assert.match(s.rivalLine, pick.id.startsWith("block-") ? new RegExp(`ring ${pick.id.slice(6)}`) : /draught|show/, "his intent is named as soon as the menu opens");
  s = advance(s, BOW.flightMs + BOW.resultMs + BOW.rivalAimMs + 100);
  assert.equal(s.rivalShots.length, 1, "no wait beyond his aim");
  const decision = s.ai.decisions.at(-1);
  assert.equal(decision.selectedCandidate, pick.label);
  assert.equal(decision.chooser.by, "game");
  assert.equal(decision.candidates.find(c => c.chosen).action, pick.label);
  assert.equal(s.ai.stats.gamePicks, 1);
});

test("a block shot is judged by what it really cost the next arrow", () => {
  let s = newMythic("bow", "normal", adaptivePlan("bow"), false, 4200);
  const ideal = bestAim(s.wind, 0, s.difficulty);
  s = loose(s, { ...ideal, aim: ideal.aim + 1.2 });
  const block = s.decision.menu.options.find(o => o.id.startsWith("block-"));
  assert.ok(block);
  s.decision.menu.enginePick = block.id; // make the block shot the top option
  while (s.phase !== "player") s = advance(s, 100);
  s = loose(s, bestAim(s.wind, s.blocked, s.difficulty));
  assert.equal(s.ai.stats.attacks, 1);
  assert.ok(s.ai.events.some(e => e.stage === "learn" && /lodged in ring/.test(e.text)));
});

// ---------------------------------------------------------------------------
// The Sirens.
// ---------------------------------------------------------------------------

/** Strike every note due by now, on time, missing the given lane. */
function strikeDue(s, missLane = -1) {
  for (const n of [...s.chart]) if (!n.result && n.at <= s.clock + 25 && n.lane !== missLane) s = mythicAction(s, { type: "note", lane: n.lane, at: n.at });
  return s;
}

test("every pattern on the Sirens' menu keeps the controller's fairness bounds", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    for (const planId of ["swell", "echo"]) {
      for (let seed = 1; seed <= 4; seed++) {
        let s = newMythic("sirens", difficulty, { ...adaptivePlan("sirens"), planId }, false, seed * 613);
        const seen = new Set();
        while (!s.done) {
          s = tickMythic(strikeDue(s, s.phase === "song" ? seed % 4 : -1), 50);
          const menu = s.decision?.menu;
          if (!menu || seen.has(menu.id)) continue;
          seen.add(menu.id);
          assert.ok(menu.options.length >= 2 && menu.options.length <= 4, `${difficulty} ${planId} ${seed}: ${menu.options.length} options`);
          for (const option of menu.options) {
            const proposal = proposalFor(s.composition, option.id);
            assert.ok(proposal && !proposal.withheld, "a withheld pattern never reaches the menu");
            const asks = proposal.notes.filter(n => !n.rest).length;
            assert.ok(proposal.notes.length >= MIN_NOTES && proposal.notes.length <= MAX_NOTES);
            if (proposal.id === "sing:weave") {
              const weak = s.composition.weakest, onWeak = proposal.notes.filter(n => !n.rest && n.lane === weak).length;
              assert.ok(onWeak <= Math.max(1, Math.floor(asks * WEAVE_MAX_SHARE)), "a weave never puts more than half a pattern on your weakest lane");
            }
          }
        }
        assert.equal(seen.size, Math.min(s.sections, s.section + 1), "one menu per verse, each opened as the verse before it begins");
      }
    }
  }
});

test("the passage never waits: each verse is the controller's top pattern, placed before it can be seen", () => {
  let s = newMythic("sirens", "hard", adaptivePlan("sirens"), false, 4200);
  assert.equal(s.phase, "tutorial");
  assert.equal(s.decision.menu.id, "sirens-1", "the first verse is weighed while the title card and the practice play");
  let ticked = 0;
  while (s.placed < 1) { s = tickMythic(s, 50); ticked += 50; }
  assert.equal(s.clock, ticked, "the song clock never paused");
  assert.equal(s.ai.decisions.at(-1).chooser.by, "game", "the controller's own top pattern");
  assert.ok(s.chart.some(n => n.section === 1), "and its notes are on the chart before they can be seen");
  assert.ok(Math.min(...s.chart.filter(n => n.section === 1).map(n => n.at)) - s.clock >= s.travel, "placed before the first of them appears");
  // Verse 2 is weighed as verse 1 begins.
  while (!s.decision) { s = tickMythic(strikeDue(s), 50); ticked += 50; }
  assert.equal(s.phase, "song");
  assert.equal(s.decision.menu.id, "sirens-2");
  while (s.placed < 2) { s = tickMythic(strikeDue(s), 50); ticked += 50; }
  assert.equal(s.clock, ticked);
  const sung = s.ai.decisions.at(-1);
  assert.equal(sung.chooser.by, "game");
  assert.match(sung.reason, /Section 2 of \d+ plays it at the song's \d+ ms beat/, "the game's account of the verse");
  assert.equal(s.written[2].decisionId, sung.id);
});

// ---------------------------------------------------------------------------
// Polyphemus' section plans.
// ---------------------------------------------------------------------------

const cavePlan = planId => ({ planId, focus: "center", source: "ai" });
/** Run a cave with section plans and an untouchable runner who weaves between lanes; `answer` may make one option of a menu its top pick. */
function runCave(difficulty, planId, seed, answer = () => null) {
  let s = newCave(difficulty, cavePlan(planId), false, seed, { sectionPlans: true });
  const menus = [];
  for (let t = 0; !s.done && t < 120000; t += 50) {
    s.invulnerable = 1e9; s.cyclops.gap = Math.max(s.cyclops.gap, 40);
    s = tickCave(s, 50);
    const menu = s.decision ? s.decision.menu : null;
    if (menu && !menus.some(m => m.id === menu.id)) {
      menus.push(structuredClone(menu));
      const optionId = answer(menu);
      if (optionId) menu.enginePick = optionId;
    }
    if (t % 1700 === 0) s = caveAction(s, { type: "move", dx: ((t / 1700) % 3) - 1 });
  }
  return { s, menus };
}

test("the briefing plan sets the cave's first doctrine, within what the difficulty allows", () => {
  assert.equal(doctrineOfPlan("sweep", "hard"), "cutoff");
  assert.equal(doctrineOfPlan("focused", "hard"), "hunt", "lane pursuit hunts the current lane");
  assert.equal(doctrineOfPlan("sweep", "easy"), "hunt", "easy never forecasts");
  assert.equal(doctrineOfPlan("alternating", "easy"), "rotation");
  assert.equal(doctrineOfPlan("alternating", "hard"), "hunt", "hard has no fixed rotation");
  assert.equal(newCave("hard", cavePlan("sweep"), false, 1, { sectionPlans: true }).doctrine, "cutoff");
  assert.equal(newCave("hard", cavePlan("sweep")).doctrine, null, "without section plans the tier keeps its fixed policy");
});

test("each section is planned from the tier's doctrines, and the pick takes over at the boundary", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    const { s, menus } = runCave(difficulty, "sweep", 4242, menu => (menu.id === "cave-daylight" ? menu.options.at(-1).id : null));
    assert.deepEqual(menus.map(m => m.id), ["cave-collapse", "cave-daylight"], difficulty);
    for (const menu of menus) {
      assert.deepEqual(menu.options.map(o => o.id), doctrinesFor(difficulty), "only the doctrines the difficulty allows");
      assert.ok(menu.openedAt < (menu.id === "cave-collapse" ? 0.4 : 0.78) * s.duration, "planned before the section begins");
    }
    assert.equal(s.plans.length, 2);
    assert.ok(s.plans.every(p => p.by === "game"));
    assert.equal(s.doctrine, doctrinesFor(difficulty).at(-1));
    assert.ok(s.plans.every(p => p.outcome !== "in progress"), "each plan is judged by what it achieved");
  }
});

test("under every doctrine, a committed throw always leaves an action-free escape lane", () => {
  for (const difficulty of ["easy", "normal", "hard"]) {
    for (const doctrine of doctrinesFor(difficulty)) {
      for (let seed = 1; seed <= 4; seed++) {
        const { s } = runCave(difficulty, "sweep", seed * 977, () => doctrine);
        const throws = s.ai.decisions.filter(d => d.selectedCandidate?.startsWith("boulder:"));
        for (const d of throws) assert.ok(d.safety.actionFree >= 1, `${difficulty} ${doctrine} ${seed}`);
        if (doctrine === "press" && throws.some(d => d.candidates.some(c => /weakest lane/.test(c.note ?? "")))) {
          assert.ok(throws.some(d => d.candidates.some(c => /\+24 weakest lane/.test(c.note ?? ""))), "the weak-spot doctrine doubles the weak-lane bonus");
        }
      }
    }
  }
});

