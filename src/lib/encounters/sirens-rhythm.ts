// Sirens' Passage: a four-lane rhythm passage.
//
// Notes fall down the lyre's four strings to a golden hit line; the player
// strikes the matching string (A, S, D, F) as each one arrives. The song opens
// with a four-note tutorial, then plays its sections back to back. A miss raises
// the temptation gauge and breaks the combo; the passage is won by reaching the
// end of the song before the gauge fills.
//
// The Sirens' composition controller (`ai/sirens.ts`) writes the song one
// section ahead. As each section begins (and the one before it has closed and
// been learned from) the controller scores the melodies it could sing in the
// next one from what it has measured of the player (missed lanes, complexity,
// the plan's lean) and lays the best out as a menu; a connected model may pick
// from it while the current section plays. When the next section's notes must
// be placed, a couple of beats before they come into view, its pick is used if
// it has arrived and the controller's own top choice otherwise: play never
// waits for the model, and no request is made per note.
//
// Timing: the engine owns the song clock (`clock`, ms). A key press can carry
// the exact song time it happened at (`at`), measured by the view from the
// same clock, so a press is judged at the instant it was made rather than at
// the next simulation step.

import { PROGRESSION, SIRENS, stageOfCount, tuned } from "./progression.ts";
import type { Difficulty, OpponentPlan } from "../arcade/arcade.ts";
import { acceptChoice, settle, type ChoiceAction, type PendingDecision } from "../arcade/decisions.ts";
import { newRuntime, type AIRuntime } from "../ai/types.ts";
import { NOTE_NAMES, commitSirens, evaluateSirens, learnFromEcho, sirensMenu, sirensPolicy, type SirenNote, type SirensEvaluation, type SirensPerception } from "../ai/sirens.ts";
import { newPlayerModel, type PlayerModel } from "../ai/player-model.ts";

export type SongNote = { lane: number; rest: boolean };
/** A note on the chart: the song time it reaches the hit line, and how it was judged. */
export type ChartNote = { id: number; at: number; lane: number; section: number; result: "" | "perfect" | "good" | "miss" };
export type SongJudge = { seq: number; lane: number; grade: "perfect" | "good" | "miss" | "stray"; at: number; offset: number; noteId: number };

type Base = {
  id: "sirens";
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

/**
 * The Sirens' mind: the composition controller's runtime and player model, the
 * melodies it scored for the coming section, and the model's pick from them.
 */
export type SongMind = { ai: AIRuntime; model: PlayerModel; composition: SirensEvaluation | null; decision: PendingDecision | null; modelDecisions: boolean; melodyDecision: string; replyMs: number };

export type SongState = Base & {
  phase: "tutorial" | "song" | "finale";
  /** Song time in ms; 0 when play begins. */
  clock: number;
  /** ms per beat. */
  beat: number;
  /** ms a note is visible before it reaches the line. */
  travel: number;
  /** Timing windows either side of a note, ms. */
  perfectMs: number;
  goodMs: number;
  chart: ChartNote[];
  nextId: number;
  /** 0 during the tutorial, then 1..sections. */
  section: number;
  sections: number;
  /** When the song proper begins (after the tutorial), ms. */
  songStart: number;
  /** The highest section whose notes are on the chart. */
  placed: number;
  /** The melody each placed section was written from, by section. */
  written: Record<number, { notes: SongNote[]; label: string; decisionId: string }>;
  /** The melody of the section now playing, for the inspector. */
  notes: SongNote[];
  temptation: number;
  multiplier: number;
  perfects: number;
  goods: number;
  laneMisses: [number, number, number, number];
  laneHits: [number, number, number, number];
  judge: SongJudge | null;
  judged: number;
  /** Kept for the history code that reads it: the section now playing. */
  round: number;
  /** Tutorial timing errors (ms, + late), for calibrating the player's offset. */
  offsets: number[];
} & SongMind;

/** How the passage plays on each difficulty. */
export function rhythmTuning(difficulty: Difficulty, practice = false) {
  const tier = ["easy", "normal", "hard"].indexOf(difficulty);
  return {
    beat: [600, 500, 420][tier],
    travel: [2300, 1900, 1550][tier],
    perfectMs: [75, 60, 48][tier],
    goodMs: [150, 120, 100][tier],
    sections: practice ? 2 : [5, 6, 7][tier],
    missTemptation: [8, 10, 12][tier],
    strayTemptation: [1, 2, 3][tier],
    /** Notes per beat in a section, before rests: Easy every other beat, Medium every beat, Hard every beat plus runs. */
    density: [0.5, 1, 1][tier],
    runs: tier === 2,
    chords: tier === 2,
    pickups: tier >= 1,
    tier,
  };
}

export const BEATS_PER_SECTION = 16;
export const TUTORIAL_GAP = 1600;
const TUTORIAL_FIRST = 2600;
/** Section k's first beat, ms. */
export const sectionStart = (s: Pick<SongState, "songStart" | "beat">, k: number) => s.songStart + (k - 1) * BEATS_PER_SECTION * s.beat;
export const songEnd = (s: Pick<SongState, "songStart" | "beat" | "sections">) => sectionStart(s, s.sections + 1);
/** Combo to multiplier: one step per ten unbroken hits, up to four. */
export const multiplierFor = (combo: number) => Math.min(4, 1 + Math.floor(combo / 10));
export const PERFECT_POINTS = 150;
export const GOOD_POINTS = 75;
/** Lane pitches against the passage's C minor drone: C, E flat, G, B flat. */
export const LANE_SEMITONES = [0, 3, 7, 10];

function roll(s: { seed: number }) {
  s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0;
  return s.seed / 4294967296;
}

export function newSong(base: Base, options: { modelDecisions?: boolean }): SongState {
  const t = rhythmTuning(base.difficulty, base.practice);
  const songStart = TUTORIAL_FIRST + TUTORIAL_GAP * 3 + 2 * t.beat + 400;
  const s: SongState = {
    ...base,
    id: "sirens",
    phase: "tutorial",
    clock: 0,
    beat: t.beat,
    travel: t.travel,
    perfectMs: t.perfectMs,
    goodMs: t.goodMs,
    chart: [],
    nextId: 1,
    section: 0,
    sections: t.sections,
    songStart,
    placed: 0,
    written: {},
    notes: [],
    temptation: 0,
    multiplier: 1,
    perfects: 0,
    goods: 0,
    laneMisses: [0, 0, 0, 0],
    laneHits: [0, 0, 0, 0],
    judge: null,
    judged: 0,
    round: 0,
    offsets: [],
    feedback: "Press the matching key when a note reaches the golden line.",
    rivalLine: "Come closer. Sing with us.",
    ai: newRuntime("sirens", "The Sirens", sirensPolicy(base.difficulty, base.plan.source === "ai").algorithm),
    model: newPlayerModel(4),
    composition: null,
    decision: null,
    modelDecisions: !!options.modelDecisions,
    melodyDecision: "",
    replyMs: 0,
  };
  // The tutorial: four slow notes, one on each string in order.
  for (let lane = 0; lane < 4; lane++) s.chart.push({ id: s.nextId++, at: TUTORIAL_FIRST + lane * TUTORIAL_GAP, lane, section: 0, result: "" });
  // The first section's melody is chosen while the title card and tutorial play.
  openSectionMenu(s, 1);
  return s;
}

// ---------------------------------------------------------------------------
// The Sirens write the next section
// ---------------------------------------------------------------------------

const view = (s: SongState, section: number): SirensPerception => ({
  at: s.elapsed,
  phase: "rest",
  phaseMs: 0,
  round: section,
  notes: s.notes,
  beatMs: s.beat,
  entered: [],
  lastLane: -1,
  temptation: s.temptation,
  melodiesAnswered: Math.max(0, s.section - 1),
  melodiesNeeded: s.sections,
  laneMisses: s.laneMisses,
  missedNotes: s.misses,
  combo: s.combo,
});

/** Score the melodies the Sirens could sing in `section` and open the model's menu on them. */
function openSectionMenu(s: SongState, section: number) {
  if (section > s.sections) return;
  const evaluation = evaluateSirens(s.ai, s.model, view(s, section), s.difficulty, s.plan.source === "ai", section, () => roll(s));
  // The declared plan leans the scores: the Weak-lane refrain favours the weave, the Trick-note echo the melodies with rests.
  const lean = s.plan.planId === "swell" ? "sing:weave" : s.plan.planId === "echo" ? "sing:syncopated" : "";
  for (const proposal of evaluation.proposals) if (proposal.id === lean && !proposal.withheld) proposal.score += 12;
  for (const candidate of evaluation.candidates) {
    const proposal = evaluation.proposals.find(p => p.id === candidate.action);
    if (proposal) candidate.score = Math.round(proposal.score * 10) / 10;
  }
  const menu = sirensMenu(evaluation, s.model, `sirens-${section}`, s.elapsed);
  s.composition = { ...evaluation, round: section };
  s.decision = menu ? { menu, choice: null, failed: null } : null;
}

/** Lay `notes` out as a section of the chart starting at `start`. */
export function chartSection(notes: SongNote[], section: number, start: number, beat: number, difficulty: Difficulty, practice: boolean, nextId: number, rand: () => number, sections = rhythmTuning(difficulty, practice).sections, adapt = 0): ChartNote[] {
  const t = rhythmTuning(difficulty, practice);
  // The song grows as it goes (progression.ts): later verses add pickups, runs and chords. Practice keeps the difficulty's own.
  const stage = practice ? 1 : stageOfCount(section, sections);
  const pickups = practice ? t.pickups : tuned(SIRENS.pickups, difficulty, stage, adapt) > 0;
  const runs = practice ? (t.runs ? 1 : 0) : tuned(SIRENS.runs, difficulty, stage, adapt);
  const chordChance = practice ? (t.chords ? 0.75 : 0) : tuned(SIRENS.chordChance, difficulty, stage, adapt);
  const out: ChartNote[] = [];
  // Every difficulty opens gently: the first section is played at half density.
  const step = section === 1 ? 2 : 1 / t.density;
  const slots = Math.floor(BEATS_PER_SECTION / step);
  const melody = notes.length ? notes : [{ lane: 0, rest: false }];
  let id = nextId;
  const push = (at: number, lane: number) => {
    // Never two notes in one lane closer than half a beat.
    if (out.some(n => n.lane === lane && Math.abs(n.at - at) < beat / 2 - 1)) return;
    out.push({ id: id++, at: Math.round(at), lane, section, result: "" });
  };
  for (let i = 0; i < slots; i++) {
    const note = melody[i % melody.length];
    // The last beat of a section is left open, as a breath before the next.
    if (note.rest || i === slots - 1) continue;
    const at = start + i * step * beat;
    push(at, note.lane);
    if (section === 1) continue;
    // Medium and Hard: a pickup on the off-beat before every fourth note.
    if (pickups && i % 4 === 3) {
      const next = melody[(i + 1) % melody.length];
      if (!next.rest && next.lane !== note.lane) push(at + beat / 2, (note.lane + 2) % 4 === next.lane ? (note.lane + 1) % 4 : (note.lane + 2) % 4);
    }
    // Hard: a run of eighth notes in the second half of every other bar.
    if (runs >= 1 && i % 8 === 5) push(at + beat / 2, (note.lane + 1) % 4);
    if (runs >= 2 && i % 8 === 1) push(at + beat / 2, (note.lane + 3) % 4);
    // Hard: now and then two strings at once, always two lanes apart.
    if (chordChance > 0 && i % 6 === 2 && rand() < chordChance) push(at, (note.lane + 2) % 4);
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Place the next section: the model's pick if it has arrived, the controller's own otherwise. */
function placeNext(s: SongState) {
  const section = s.placed + 1;
  if (section > s.sections) return;
  if (!s.composition) openSectionMenu(s, section);
  const evaluation = s.composition;
  const start = sectionStart(s, section);
  const lead = Math.max(0, start - s.clock);
  let spoken = "";
  let notes: SongNote[] = [{ lane: 0, rest: false }, { lane: 1, rest: false }, { lane: 2, rest: false }, { lane: 3, rest: false }];
  let label = "staircase";
  let decisionId = "";
  if (evaluation) {
    const pending = s.decision;
    const rhythm = {
      commitMs: lead,
      describe: (chosen: { notes: SirenNote[]; label: string; complexity: number }) => {
        const preview = chartSection(chosen.notes, section, start, s.beat, s.difficulty, s.practice, 0, () => 0.5, s.sections, s.adapt);
        const placed = preview.length;
        const lanes = NOTE_NAMES.map((name, lane) => `${name} ${placed ? Math.round((preview.filter(n => n.lane === lane).length / placed) * 100) : 0}%`).join(", ");
        return {
          sentence: `Section ${section} of ${s.sections} plays it at the song's ${s.beat} ms beat: about ${placed} notes over ${BEATS_PER_SECTION} beats (${lanes}), each visible ${(s.travel / 1000).toFixed(1)} s before it reaches the line.`,
          action: `Write section ${section} as a ${chosen.label} (complexity ${chosen.complexity.toFixed(2)})`,
          telegraph: `Section ${section}: ${chosen.label}, placed ${(lead / 1000).toFixed(1)} s before it begins`,
        };
      },
    };
    const action = pending
      ? (() => {
          const { option, chooser, reason, line } = settle(pending, s.modelDecisions);
          spoken = line;
          return commitSirens(s.ai, s.model, evaluation, view(s, section), { optionId: option.id, chooser, ...(chooser.by === "model" ? { reason, summary: line || reason } : {}) }, rhythm);
        })()
      : commitSirens(s.ai, s.model, evaluation, view(s, section), undefined, rhythm);
    if (action.kind !== "hold") {
      notes = action.notes;
      decisionId = action.decisionId;
      const chosen = evaluation.proposals.find(p => JSON.stringify(p.notes) === JSON.stringify(action.notes));
      if (chosen) label = chosen.label;
    }
  }
  s.composition = null;
  s.decision = null;
  const placed = chartSection(notes, section, start, s.beat, s.difficulty, s.practice, s.nextId, () => roll(s), s.sections, s.adapt);
  s.nextId += placed.length + 1;
  s.chart.push(...placed);
  s.written[section] = { notes, label, decisionId };
  s.placed = section;
  if (spoken) s.rivalLine = spoken;
}

// ---------------------------------------------------------------------------
// Play
// ---------------------------------------------------------------------------

function judge(s: SongState, note: ChartNote | null, lane: number, grade: SongJudge["grade"], at: number, offset: number) {
  s.judged++;
  s.judge = { seq: s.judged, lane, grade, at, offset, noteId: note?.id ?? 0 };
}

/** Strike a string. `at` is the song time of the press, when the view measured it. */
export function songAction(state: SongState, action: { type: "note"; lane: number; at?: number } | ChoiceAction): SongState {
  if (state.done) return state;
  const s = structuredClone(state);
  if (action.type === "choose" || action.type === "choose-failed") {
    s.decision = acceptChoice(s.decision, action);
    return s;
  }
  if (action.type !== "note" || !Number.isInteger(action.lane) || action.lane < 0 || action.lane > 3) return state;
  const t = rhythmTuning(s.difficulty, s.practice);
  const at = Number.isFinite(action.at) ? Math.max(s.clock - 250, Math.min(s.clock + 120, action.at as number)) : s.clock;
  // The tutorial forgives: a wide window, and no temptation for a stray press.
  const tutorial = s.phase === "tutorial";
  const goodMs = tutorial ? 320 : s.goodMs, perfectMs = tutorial ? 110 : s.perfectMs;
  let best: ChartNote | null = null;
  for (const note of s.chart) {
    if (note.result || note.lane !== action.lane) continue;
    const off = at - note.at;
    if (Math.abs(off) > goodMs) continue;
    if (!best || Math.abs(off) < Math.abs(at - best.at)) best = note;
  }
  if (!best) {
    // A press with no note near it: a little temptation, the combo kept.
    if (!tutorial) s.temptation = Math.min(100, s.temptation + t.strayTemptation);
    judge(s, null, action.lane, "stray", at, 0);
    if (s.temptation >= 100) finish(s, false);
    return s;
  }
  const offset = at - best.at;
  const perfect = Math.abs(offset) <= perfectMs;
  best.result = perfect ? "perfect" : "good";
  if (tutorial) s.offsets.push(offset);
  s.combo++;
  s.bestCombo = Math.max(s.bestCombo, s.combo);
  s.multiplier = multiplierFor(s.combo);
  s.score += (perfect ? PERFECT_POINTS : GOOD_POINTS) * s.multiplier;
  s.temptation = Math.max(0, s.temptation - (perfect ? 1.5 : 0.5));
  s.laneHits[best.lane]++;
  if (perfect) s.perfects++;
  else s.goods++;
  judge(s, best, best.lane, perfect ? "perfect" : "good", at, offset);
  s.feedback = tutorial ? (perfect ? "Perfect. That is the rhythm." : "Good. Strike as the note crosses the line.") : perfect ? "Perfect!" : "Good.";
  return s;
}

function finish(s: SongState, won: boolean) {
  s.done = true;
  s.won = won;
  s.phase = "finale";
  s.feedback = won ? "The last note fades behind your ship. The passage is yours." : "Temptation filled the gauge. The ship veers toward the rocks.";
  s.rivalLine = won ? "Gone... the sweetest song, unheard." : "Stay with us. Forever.";
}

/** The section a song time falls in (0 for the tutorial). */
export function sectionAt(s: Pick<SongState, "songStart" | "beat" | "sections">, clock: number) {
  if (clock < s.songStart) return 0;
  return Math.min(s.sections, 1 + Math.floor((clock - s.songStart) / (BEATS_PER_SECTION * s.beat)));
}

/** Learn from a finished section: which lanes were struck and which slipped. */
function closeSection(s: SongState, section: number) {
  const notes = s.chart.filter(n => n.section === section);
  const written = s.written[section];
  if (!notes.length || !written) return;
  const melody: SirenNote[] = notes.map(n => ({ lane: n.lane, rest: false }));
  const entered = notes.map(n => (n.result === "perfect" || n.result === "good" ? n.lane : -1));
  learnFromEcho(s.ai, s.model, s.elapsed, written.decisionId, melody, entered);
  if (notes.every(n => n.result === "perfect" || n.result === "good")) s.successes++;
}

export function songTick(state: SongState, delta: number): SongState {
  if (state.done || !Number.isFinite(delta) || delta <= 0) return state;
  const s = structuredClone(state);
  const dt = Math.min(100, delta);
  const t = rhythmTuning(s.difficulty, s.practice);
  s.elapsed += dt;
  s.clock += dt;
  // Place the next section before its first note can be seen.
  while (s.placed < s.sections && s.clock >= sectionStart(s, s.placed + 1) - s.travel - 2 * s.beat) placeNext(s);
  // Notes that crossed the line unstruck are missed.
  for (const note of s.chart) {
    if (note.result || s.clock <= note.at + (note.section === 0 ? 320 : s.goodMs)) continue;
    note.result = "miss";
    if (note.section === 0) {
      judge(s, note, note.lane, "miss", note.at, 0);
      continue;
    }
    s.misses++;
    s.laneMisses[note.lane]++;
    s.combo = 0;
    s.multiplier = 1;
    s.temptation = Math.min(100, s.temptation + (s.practice ? t.missTemptation : tuned(SIRENS.missTemptation, s.difficulty, stageOfCount(Math.max(1, note.section), s.sections), s.adapt)));
    judge(s, note, note.lane, "miss", note.at, 0);
    s.feedback = "Missed. The song pulls at the ship.";
  }
  // Phase and section.
  const section = sectionAt(s, s.clock);
  if (section !== s.section) {
    if (s.section >= 1) closeSection(s, s.section);
    s.section = section;
    s.round = section;
    // The verse after next is weighed as soon as the last one closes, with everything it showed;
    // the model has until that verse must be placed, most of a verse away.
    if (section >= 1 && s.placed < section + 1) openSectionMenu(s, section + 1);
    if (section >= 1) {
      s.phase = "song";
      s.notes = s.written[section]?.notes ?? [];
      const lift = !s.practice && section > 1 && stageOfCount(section, s.sections) > stageOfCount(section - 1, s.sections) ? ` ${PROGRESSION.sirens.announce[stageOfCount(section, s.sections) - 2]}` : "";
      s.feedback = section === 1 ? "The song begins. Keep the combo going." : `Section ${section} of ${s.sections}.${lift}`;
    }
  }
  // Drop notes long past, so the chart stays small; the section playing keeps
  // all of its notes until it closes, so the Sirens learn from every one.
  s.chart = s.chart.filter(n => !n.result || n.section >= s.section || s.clock - n.at < 1500);
  if (s.temptation >= 100) finish(s, false);
  else if (s.clock >= songEnd(s) && s.chart.every(n => n.result)) {
    closeSection(s, s.sections);
    finish(s, true);
  }
  return s;
}

/** How far through the passage the ship is, 0-1. */
export function passageProgress(s: Pick<SongState, "clock" | "songStart" | "beat" | "sections">) {
  return Math.max(0, Math.min(1, s.clock / songEnd(s)));
}

export function songStatus(s: SongState) {
  return `Passage ${Math.round(passageProgress(s) * 100)}% · Temptation ${Math.round(s.temptation)}% · Combo ${s.combo}`;
}
