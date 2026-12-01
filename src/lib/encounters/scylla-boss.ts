// Scylla & Charybdis: a naval boss encounter.
//
// Scylla's six heads strike from the cliffs along three lanes: high, middle
// and low, two heads to a lane. Odysseus' shield guards one lane at a time.
// Holding Row pulls the ship away from Charybdis but lowers the shield;
// releasing it raises the shield again. A strike that meets the raised shield
// in its lane is blocked; one raised within the last moments before impact is
// a perfect parry, worth bonus points and a surge of escape. A strike that
// finds no shield damages the hull.
//
// Escape progress is the ship's position in the strait, measured from
// Charybdis' eye (`strait-physics.ts`). The water runs toward her eye, faster
// the nearer it is, so a ship at rest drifts in and drifts faster as it goes.
// Rowing pushes the ship through the water once a stroke; drag fades its
// momentum after the oars stop. Blocks and perfect parries kick the ship on, a
// strike knocks it back. The passage is won at 100%; it is lost when the hull
// takes five strikes or the ship reaches the eye.
//
// The encounter opens with two practice strikes (move the shield; row between
// strikes) and then runs three phases, set by escape progress: slow single
// strikes with long warnings, faster alternating strikes, then combinations
// with a stronger undertow. Scylla's phase planner (`ai/scylla.ts`) chooses
// how each phase attacks, from the player's record, at the start of the phase;
// strikes within a phase follow that plan's rules. Every strike is warned
// before it flies, and strikes in a combination are spaced far enough apart
// to move the shield between them.

import type { Difficulty, OpponentPlan } from "../arcade/arcade.ts";
import { acceptChoice, settle, type ChoiceAction, type PendingDecision } from "../arcade/decisions.ts";
import { newRuntime, type AIRuntime } from "../ai/types.ts";
import { newPlayerModel, observeDwell, observeReaction, observeResolution, type PlayerModel } from "../ai/player-model.ts";
import { closePhase, commitScylla, evaluateScylla, guardName, scyllaMenu, scyllaPolicy, type ScyllaEvaluation, type ScyllaStrategy, type ScyllaView } from "../ai/scylla.ts";
import { STRAIT, catchStroke, escapeAt, liftOars, stepHull, type HullBody } from "./strait-physics.ts";

type Base = {
  id: "scylla";
  difficulty: Difficulty;
  /** Adaptive pressure from the player's last five rounds, 0-1 (arcade/adaptive.ts). */
  adapt?: number;
  plan: OpponentPlan;
  practice: boolean;
  seed: number;
  elapsed: number;
  done: boolean;
  won: boolean;
  feedback: string;
  rivalLine: string;
  score: number;
  rivalScore: number;
  hits: number;
  successes: number;
  misses: number;
  combo: number;
  bestCombo: number;
};

export type Attack = {
  id: number;
  head: number;
  lane: number;
  /** The warning begins: the head rears and its mouth glows. */
  warnAt: number;
  /** The head strikes and the bolt leaves its mouth. */
  launchAt: number;
  /** The bolt reaches the shield line. */
  hitAt: number;
  phase: number;
  /** Strikes warned together share a group. */
  group: number;
  result: "" | "blocked" | "perfect" | "hit";
  /** When the shield was first ready in this lane during the warning, for the reaction measure. */
  readyAt: number;
};

export type StraitJudge = { seq: number; attack: number; head: number; lane: number; grade: "perfect" | "blocked" | "hit"; at: number };

export type StraitMind = {
  ai: AIRuntime;
  model: PlayerModel;
  composition: ScyllaEvaluation | null;
  decision: PendingDecision | null;
  modelDecisions: boolean;
  strategy: (ScyllaStrategy & { decisionId: string }) | null;
};

export type StraitState = Base & {
  /** ms since play began. */
  clock: number;
  /** 0 practice strikes, then phases 1-3. */
  phase: number;
  /** ms left of the pause between phases, while Scylla gathers. */
  lull: number;
  /** The phase the lull leads into. */
  nextPhase: number;
  /** Which tutorial step is showing (1: move the shield, 2: row between strikes), 0 after. */
  tutorial: number;
  /** The shield's lane: 0 high, 1 middle, 2 low. */
  guard: number;
  /** When the shield last became ready in its lane (moved there, or Row released). */
  guardSince: number;
  rowing: boolean;
  /** 0-100: the passage, always the ship's position over the strait's length. */
  escape: number;
  maxEscape: number;
  /** Charybdis' current at the ship, in escape % per second toward her eye. */
  pull: number;
  /** How hard Charybdis draws now (1 is phase 2 on Normal). */
  strength: number;
  surging: boolean;
  /** The last kick a judgement gave the ship (m/s), for the view. */
  kick: { seq: number; dv: number };
  attacks: Attack[];
  nextId: number;
  group: number;
  /** When the next attack is warned. */
  schedule: number;
  /** Lane sequencing for the current plan. */
  laneCount: [number, number, number];
  ladder: number;
  flip: number;
  headFlip: [number, number, number];
  recent: number[];
  perfects: number;
  blocks: number;
  laneHits: [number, number, number];
  laneBlocks: [number, number, number];
  /** Strikes landed and judged within the current phase, for the plan's outcome. */
  phaseLanded: number;
  phaseJudged: number;
  warnedMs: number;
  warnedRowMs: number;
  judge: StraitJudge | null;
  judged: number;
} & HullBody & StraitMind;

export const HULL = 5;
export const LANES = 3;

/** How the strait plays on each difficulty. */
export function straitTuning(difficulty: Difficulty, practice = false, adapt = 0) {
  const tier = ["easy", "normal", "hard"].indexOf(difficulty);
  // Adaptive pressure (the player's last five rounds) shortens warnings and rests by up to 15% and
  // strengthens the pull by up to 12%, never under 650 ms of warning or 520 ms of rest. Practice ignores it.
  const a = practice ? 0 : Math.max(0, Math.min(1, adapt));
  const sooner = (v: number, floor: number) => Math.round(Math.max(Math.min(v, floor), v * (1 - 0.15 * a)));
  return {
    tier,
    startEscape: (STRAIT.start / STRAIT.length) * 100,
    phaseAt: [0, 0, 50, 75],
    /** Warning (rear and glow) before the strike, by phase 1-3. */
    warn: [[1750, 1350, 1150], [1450, 1150, 950], [1200, 950, 800]][tier].map(v => sooner(v, 650)),
    /** The bolt's flight from the mouth to the shield line. */
    flight: [700, 600, 520][tier],
    /** From one attack's impact to the next warning, by phase 1-3. */
    gap: [[1500, 1150, 950], [1250, 950, 800], [1050, 780, 650]][tier].map(v => sooner(v, 520)),
    /** Between impacts within a combination. */
    spacing: [700, 560, 460][tier],
    /** How recently the shield must have been raised in the lane for a perfect parry. */
    perfectMs: [320, 260, 200][tier],
    /** Charybdis' strength by phase 1-3 (it scales the whole current), and during the practice strikes. */
    pull: [0.85, 1, 1.2].map(p => p * [0.85, 1, 1.15][tier] * (practice ? 0.75 : 1) * (1 + 0.12 * a)),
    practicePull: 0.65,
    /** Charybdis draws harder while a strike is warned, under the surge plan. */
    surge: 1.7,
    /** The crew's strength at the oars. */
    power: [1, 1, 0.95][tier] * (practice ? 1.35 : 1),
    /** During the practice strikes the ship stays between these (m): Charybdis cannot take it, nor can it row clear. */
    practiceFloor: 16,
    practiceCeiling: 72,
    /** Extra rest Scylla takes after a perfect parry on the last strike of an attack (ms). */
    reel: 350,
    lull: 2400,
  };
}

function roll(s: { seed: number }) {
  s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0;
  return s.seed / 4294967296;
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Tutorial strikes: first high while the shield waits in the middle; then low, with time to row first. */
const TUTORIAL = [
  { at: 1200, lane: 0, head: 0, warn: 2600, flight: 900 },
  { lane: 2, head: 4, warn: 3400, flight: 900, after: 1000 },
];
const TUTORIAL_TAIL = 1300;

export function newStrait(base: Base, options: { modelDecisions?: boolean }): StraitState {
  const t = straitTuning(base.difficulty, base.practice, base.adapt);
  const s: StraitState = {
    ...base,
    id: "scylla",
    clock: 0,
    phase: 0,
    lull: 0,
    nextPhase: 1,
    tutorial: 1,
    guard: 1,
    guardSince: 0,
    rowing: false,
    pos: STRAIT.start,
    vel: 0,
    stroke: -1,
    strokes: 0,
    accel: 0,
    push: 0,
    flow: 0,
    escape: escapeAt(STRAIT.start),
    maxEscape: escapeAt(STRAIT.start),
    pull: 0,
    strength: t.practicePull,
    surging: false,
    kick: { seq: 0, dv: 0 },
    attacks: [],
    nextId: 1,
    group: 0,
    schedule: 0,
    laneCount: [0, 0, 0],
    ladder: 0,
    flip: 0,
    headFlip: [0, 0, 0],
    recent: [],
    perfects: 0,
    blocks: 0,
    laneHits: [0, 0, 0],
    laneBlocks: [0, 0, 0],
    phaseLanded: 0,
    phaseJudged: 0,
    warnedMs: 0,
    warnedRowMs: 0,
    judge: null,
    judged: 0,
    feedback: "Move the shield to block.",
    rivalLine: "Six heads. One ship.",
    ai: newRuntime("scylla", "Scylla", scyllaPolicy(base.difficulty, base.plan.source === "ai").algorithm),
    model: newPlayerModel(3, 1),
    composition: null,
    decision: null,
    modelDecisions: !!options.modelDecisions,
    strategy: null,
  };
  const first = TUTORIAL[0];
  s.attacks.push({ id: s.nextId++, head: first.head, lane: first.lane, warnAt: first.at!, launchAt: first.at! + first.warn, hitAt: first.at! + first.warn + first.flight, phase: 0, group: ++s.group, result: "", readyAt: -1 });
  // The first phase's plan is weighed while the practice strikes play.
  openPhaseMenu(s, 1);
  return s;
}

// ---------------------------------------------------------------------------
// The phase plan
// ---------------------------------------------------------------------------

const view = (s: StraitState, phase: number): ScyllaView => ({
  at: s.clock,
  phase,
  laneHits: s.laneHits,
  laneBlocks: s.laneBlocks,
  perfects: s.perfects,
  hull: HULL - s.hits,
  escape: s.escape,
  warnedMs: s.warnedMs,
  warnedRowMs: s.warnedRowMs,
});

function openPhaseMenu(s: StraitState, phase: number) {
  const evaluation = evaluateScylla(s.model, view(s, phase), s.difficulty, s.plan.source === "ai", s.plan.planId, s.strategy?.id ?? null);
  const menu = scyllaMenu(evaluation, `scylla-${phase}`, s.clock);
  s.composition = evaluation;
  s.decision = menu ? { menu, choice: null, failed: null } : null;
}

/** Begin a phase with its plan: the model's pick if one has arrived, the planner's own otherwise. */
function beginPhase(s: StraitState, phase: number) {
  if (!s.composition || s.composition.phase !== phase) openPhaseMenu(s, phase);
  const evaluation = s.composition!;
  let line = "";
  if (s.decision) {
    const { option, chooser, reason, line: spoken } = settle(s.decision, s.modelDecisions);
    line = spoken;
    s.strategy = commitScylla(s.ai, evaluation, s.clock, { optionId: option.id, chooser, ...(chooser.by === "model" ? { reason, summary: spoken || reason } : {}) });
  } else s.strategy = commitScylla(s.ai, evaluation, s.clock);
  s.composition = null;
  s.decision = null;
  s.phase = phase;
  s.phaseLanded = 0;
  s.phaseJudged = 0;
  s.laneCount = [0, 0, 0];
  s.ladder = 0;
  s.flip = 0;
  s.schedule = s.clock + (phase === 1 ? 900 : 600);
  s.rivalLine = line || (phase === 1 ? "Scylla strikes!" : phase === 2 ? "The heads strike faster, from every side." : "All six heads at once. Charybdis roars.");
  s.feedback = phase === 1 ? "Row between strikes. Release Space to raise the shield." : phase === 2 ? `Phase 2: ${s.strategy.label.toLowerCase()}.` : `Phase 3: ${s.strategy.label.toLowerCase()}.`;
}

/** The lane for the next strike, by the plan's order; never three in a row on one lane. */
function nextLane(s: StraitState, exclude = -1): number {
  const plan = s.strategy!;
  const blocked = (l: number) => l === exclude || (s.recent.length >= 2 && s.recent.at(-1) === l && s.recent.at(-2) === l);
  let lane = -1;
  if (plan.order === "ladder") {
    const ladder = [0, 1, 2, 1];
    for (let k = 0; k < 4 && (lane < 0 || blocked(lane)); k++) lane = ladder[s.ladder++ % 4];
  } else if (plan.order === "alternate") {
    const outer = [0, 2];
    lane = outer[s.flip++ % 2];
    if (blocked(lane)) lane = outer[s.flip++ % 2];
    // Now and then the middle, at its small share.
    if (plan.weights[1] > 0 && roll(s) < plan.weights[1] && !blocked(1)) lane = 1;
  }
  if (lane < 0 || blocked(lane)) {
    // The lane furthest behind its share; ties broken by the seeded roll.
    const total = s.laneCount[0] + s.laneCount[1] + s.laneCount[2] + 1;
    let best = -1, bestDeficit = -Infinity;
    for (const l of [0, 1, 2]) {
      if (blocked(l)) continue;
      const deficit = plan.weights[l] * total - s.laneCount[l] + roll(s) * 0.01;
      if (deficit > bestDeficit) { bestDeficit = deficit; best = l; }
    }
    lane = best < 0 ? (exclude === 1 ? 0 : 1) : best;
  }
  s.laneCount[lane]++;
  s.recent = [...s.recent.slice(-3), lane];
  return lane;
}

/** Warn the next attack: a single strike, or a combination by the plan's rhythm. */
function spawnGroup(s: StraitState) {
  const t = straitTuning(s.difficulty, s.practice, s.adapt);
  const plan = s.strategy!;
  const phase = s.phase;
  s.group++;
  const combo = plan.comboEvery > 0 && s.group % plan.comboEvery === 0 ? Math.max(1, plan.comboSize) : 1;
  const warn = t.warn[phase - 1];
  let last = -1, lastHit = 0;
  for (let i = 0; i < combo; i++) {
    const lane = nextLane(s, last);
    const head = lane * 2 + (s.headFlip[lane]++ % 2);
    const warnAt = s.clock + i * t.spacing;
    const launchAt = warnAt + warn;
    const hitAt = launchAt + t.flight;
    s.attacks.push({ id: s.nextId++, head, lane, warnAt, launchAt, hitAt, phase, group: s.group, result: "", readyAt: -1 });
    s.ai.stats.attacks++;
    last = lane;
    lastHit = hitAt;
  }
  s.ai.state = "attacking";
  s.schedule = lastHit + t.gap[phase - 1];
  if (combo > 1) s.rivalLine = `${combo} heads strike together!`;
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export type StraitAction = { type: "guard"; lane: number } | { type: "guard-step"; dir: number } | { type: "row"; held: boolean };

function setGuard(s: StraitState, lane: number) {
  lane = clamp(Math.round(lane), 0, LANES - 1);
  if (lane === s.guard) return;
  s.guard = lane;
  s.guardSince = s.clock;
}

export function straitAction(state: StraitState, action: StraitAction | ChoiceAction): StraitState {
  if (state.done) return state;
  const s = structuredClone(state);
  if (action.type === "choose" || action.type === "choose-failed") {
    s.decision = acceptChoice(s.decision, action);
    return s;
  }
  if (action.type === "guard" && Number.isFinite(action.lane)) setGuard(s, action.lane);
  else if (action.type === "guard-step" && Number.isFinite(action.dir) && action.dir) setGuard(s, s.guard + Math.sign(action.dir));
  else if (action.type === "row") {
    if (action.held === s.rowing) return state;
    s.rowing = action.held;
    if (action.held) catchStroke(s);
    else {
      liftOars(s);
      // Lifting the oars raises the shield again, in whatever lane it waits.
      s.guardSince = s.clock;
    }
  } else return state;
  return s;
}

// ---------------------------------------------------------------------------
// The clock
// ---------------------------------------------------------------------------

function judge(s: StraitState, a: Attack) {
  const t = straitTuning(s.difficulty, s.practice, s.adapt);
  const ready = !s.rowing && s.guard === a.lane;
  const perfect = ready && a.hitAt - s.guardSince <= t.perfectMs;
  a.result = ready ? (perfect ? "perfect" : "blocked") : "hit";
  s.judged++;
  s.judge = { seq: s.judged, attack: a.id, head: a.head, lane: a.lane, grade: a.result, at: s.clock };
  const practice = a.phase === 0;
  if (ready) {
    s.combo++;
    s.bestCombo = Math.max(s.bestCombo, s.combo);
    if (!practice) {
      s.successes++;
      s.blocks++;
      s.laneBlocks[a.lane]++;
      if (perfect) {
        s.perfects++;
        s.score += 250 + Math.min(100, s.combo * 10);
      } else s.score += 100 + Math.min(50, s.combo * 5);
    }
    // The parried strike drives the ship on; a perfect parry hardest.
    kick(s, perfect ? STRAIT.perfectKick : STRAIT.blockKick);
    // A head parried perfectly on the last strike of its attack reels, and Scylla rests a little longer.
    if (perfect && s.phase >= 1 && !s.attacks.some(o => o !== a && !o.result && o.group === a.group)) s.schedule = Math.max(s.schedule, s.clock) + t.reel;
    s.feedback = perfect ? "Perfect parry! The head reels back and the ship surges ahead." : practice ? "Blocked. That is how it is done." : "Blocked.";
  } else {
    s.combo = 0;
    if (!practice) {
      s.hits++;
      s.misses++;
      s.laneHits[a.lane]++;
      kick(s, STRAIT.hitKick);
      s.ai.stats.attacksLanded++;
      s.phaseLanded++;
    }
    s.feedback = practice
      ? s.rowing ? "The shield is down while you row. Release Space before the strike." : `Move the shield to the ${guardName(a.lane)} lane, where the warning glows.`
      : s.rowing ? "Struck while rowing! Release Space to raise the shield." : `The ${guardName(a.lane)} strike broke through.`;
  }
  if (!practice) {
    s.phaseJudged++;
    observeResolution(s.model, a.lane, ready);
  }
  if (a.readyAt >= 0 && !practice) observeReaction(s.model, a.readyAt - a.warnAt);
}

function kick(s: StraitState, dv: number) {
  s.vel += dv;
  s.kick = { seq: s.kick.seq + 1, dv };
}

function finish(s: StraitState, won: boolean, feedback: string) {
  s.done = true;
  s.won = won;
  s.feedback = feedback;
  s.rowing = false;
  if (s.strategy) closePhase(s.ai, s.clock, s.strategy.decisionId, s.phaseLanded, s.phaseJudged);
}

export function straitTick(state: StraitState, delta: number): StraitState {
  if (state.done || !Number.isFinite(delta) || delta <= 0) return state;
  const s = structuredClone(state);
  const dt = Math.min(100, delta);
  const t = straitTuning(s.difficulty, s.practice, s.adapt);
  s.elapsed += dt;
  s.clock += dt;

  // Warnings in progress: the habit measures and Charybdis' surge.
  const warned = s.attacks.filter(a => !a.result && s.clock >= a.warnAt && s.clock < a.launchAt);
  s.surging = !!s.strategy?.surge && s.phase >= 1 && warned.length > 0;
  if (warned.length && s.phase >= 1) {
    s.warnedMs += dt;
    if (s.rowing) s.warnedRowMs += dt;
  }
  for (const a of s.attacks) if (!a.result && a.readyAt < 0 && s.clock >= a.warnAt && !s.rowing && s.guard === a.lane) a.readyAt = s.clock;

  // Charybdis and the oars: the ship moves, and escape is where it is.
  s.strength = (s.phase >= 1 ? t.pull[s.phase - 1] : t.practicePull) * (s.surging ? t.surge : 1);
  stepHull(s, dt / 1000, s.rowing, s.strength, t.power);
  if (s.phase === 0 && s.pos < t.practiceFloor) {
    s.pos = t.practiceFloor;
    s.vel = Math.max(0, s.vel);
  } else if (s.phase === 0 && s.pos > t.practiceCeiling) {
    s.pos = t.practiceCeiling;
    s.vel = Math.min(0, s.vel);
  }
  s.pos = Math.min(STRAIT.length, Math.max(0, s.pos));
  s.escape = escapeAt(s.pos);
  s.pull = (-s.flow / STRAIT.length) * 100;
  s.maxEscape = Math.max(s.maxEscape, s.escape);
  if (s.phase >= 1) observeDwell(s.model, s.guard, dt);

  // Strikes reach the shield line.
  for (const a of s.attacks) if (!a.result && s.clock >= a.hitAt) judge(s, a);
  s.attacks = s.attacks.filter(a => !a.result || s.clock - a.hitAt < 1200);

  // The practice strikes, then the first phase.
  if (s.phase === 0) {
    const pending = s.attacks.filter(a => !a.result).length;
    const resolved = s.attacks.filter(a => a.phase === 0 && a.result).length;
    if (s.tutorial === 1 && !pending && resolved >= 1) {
      const second = TUTORIAL[1];
      const at = s.clock + second.after!;
      s.attacks.push({ id: s.nextId++, head: second.head, lane: second.lane, warnAt: at, launchAt: at + second.warn, hitAt: at + second.warn + second.flight, phase: 0, group: ++s.group, result: "", readyAt: -1 });
      s.tutorial = 2;
      s.feedback = "Row between strikes: hold Space to row, release it to block.";
    } else if (s.tutorial === 2 && !pending) {
      s.tutorial = 0;
      s.lull = TUTORIAL_TAIL;
      s.nextPhase = 1;
    }
  }

  // Between phases: Scylla gathers, and the next phase's plan is chosen.
  if (s.lull > 0) {
    s.lull -= dt;
    if (s.lull <= 0) {
      s.lull = 0;
      beginPhase(s, s.nextPhase);
    }
  } else if (s.phase >= 1 && s.phase < 3 && s.maxEscape >= t.phaseAt[s.phase + 1] && !s.attacks.some(a => !a.result)) {
    if (s.strategy) closePhase(s.ai, s.clock, s.strategy.decisionId, s.phaseLanded, s.phaseJudged);
    s.lull = t.lull;
    s.nextPhase = s.phase + 1;
    s.ai.state = "adapting";
    s.feedback = `Scylla gathers her heads for phase ${s.nextPhase}. Row!`;
    openPhaseMenu(s, s.nextPhase);
  } else if (s.phase >= 1 && s.clock >= s.schedule && !(s.phase < 3 && s.maxEscape >= t.phaseAt[s.phase + 1])) {
    spawnGroup(s);
  }

  if (s.hits >= HULL) finish(s, false, "Five strikes breach the hull. Raise the shield into the glowing lane before each strike.");
  else if (s.pos <= 0 && s.phase >= 1) finish(s, false, "Charybdis drags the ship into her maw. Row between strikes.");
  else if (s.escape >= 100) finish(s, true, "The ship slips beyond the six heads and the whirlpool.");
  return s;
}

/** Strikes being warned, in flight, or just resolved, for the view. */
export const liveAttacks = (s: StraitState) => s.attacks;

export function straitStatus(s: StraitState) {
  return `Escape ${Math.round(s.escape)}% · Hull ${HULL - s.hits}/${HULL}${s.phase ? ` · Phase ${s.phase}` : " · Practice"}`;
}
