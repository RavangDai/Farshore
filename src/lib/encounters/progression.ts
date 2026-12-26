// How every trial grows harder as it is played, and how each difficulty
// shapes that climb. One table per trial: three named stages, and for each
// difficulty the value a tuning takes in each stage. The engines read these
// tables to play; the AI Lab draws the same tables, so what it shows is what
// the game does. Pure TypeScript, testable with `--experimental-strip-types`.
//
// Stage 1 is where each difficulty has always started. Stages 2 and 3 tighten
// the pressure, gently on Easy and hardest on Hard, and never past a limit
// the trial's fairness rules guarantee (a telegraphed attack keeps its
// warning; a raft strike always leaves a verified safe hop; every wind gate
// stays wider than the ship's reach).

import type { Difficulty, TrialId } from "../arcade/arcade.ts";
import { straitTuning } from "./scylla-boss.ts";
import { HERO } from "../lore/names.ts";

export type Stage = 1 | 2 | 3;
/** A tuning's value in stages 1-3. */
export type ByStage = readonly [number, number, number];
/** One row per difficulty: Easy, Medium, Hard. */
export type ByTier = readonly [ByStage, ByStage, ByStage];

const tierIndex = (d: Difficulty) => (d === "easy" ? 0 : d === "normal" ? 1 : 2);
/**
 * A tuning's value for this difficulty and stage. `adapt` (0-1) is the
 * player's adaptive pressure, read from their last five rounds
 * (arcade/adaptive.ts): 0 plays the table exactly; above 0 the value moves
 * toward the next difficulty's (beyond the table on Hard), never past the
 * tuning's fairness limit and never easier than the table.
 */
export const tuned = (table: ByTier, d: Difficulty, stage: Stage, adapt = 0) => {
  const base = table[tierIndex(d)][stage - 1];
  if (!(adapt > 0)) return base;
  const t = TUNING_OF.get(table);
  return t ? adapted(t, d, stage, adapt) : base;
};
/** Stage from a share of the round, split in thirds. */
export const stageOfShare = (share: number): Stage => (share < 1 / 3 ? 1 : share < 2 / 3 ? 2 : 3);
/** Stage from a count out of a total (crossings, arrows, verses): the first third, the middle, the last. */
export function stageOfCount(index: number, total: number): Stage {
  if (total <= 1) return 1;
  const share = (index - 1) / Math.max(1, total - 1);
  return share < 0.34 ? 1 : share <= 0.75 ? 2 : 3;
}

export type Tuning = {
  key: string;
  label: string;
  unit: string;
  /** Which way is harder: a smaller gap is harder ("lower"), a faster current is harder ("higher"). */
  harder: "lower" | "higher";
  table: ByTier;
  /** A line for the AI Lab on what the number does. */
  note: string;
  /** How far adaptive pressure may push it: the fairness limit (a floor for "lower", a ceiling for "higher"). */
  limit: number;
  /** Whole numbers only (counts, on/off switches). */
  integer?: boolean;
};

export type TrialProgression = {
  trial: TrialId;
  /** What moves the trial from stage to stage, as a player would say it. */
  driver: string;
  stages: readonly [string, string, string];
  /** What the player is told as a stage begins (stages 2 and 3). */
  announce: readonly [string, string];
  tunings: Tuning[];
};

/* ----------------------------------------------------------- the tables */

/**
 * The campaign garden (2026-12-01 rebalance: the player steps every 170 ms, and
 * the old 600 ms Hard wardens could never catch a player who kept moving).
 * The Rescue Race and the Warden Hunt keep `LOTUS_TRAINED`.
 */
export const LOTUS = {
  /** Between warden steps, ms. */
  guardStepMs: [[760, 690, 620], [480, 435, 390], [315, 280, 250]] as ByTier,
  /** How near, in steps along the paths, a warden must be to give chase. */
  chaseRange: [[3, 4, 5], [6, 7, 8], [8, 10, 12]] as ByTier,
  /** Wardens in the garden. */
  wardens: [[2, 2, 2], [2, 2, 3], [3, 3, 3]] as ByTier,
  /** Steps a warden keeps hunting after losing you. */
  memorySteps: [[0, 1, 2], [4, 4, 5], [8, 9, 10]] as ByTier,
  /**
   * How long a moly flower wards you, ms. Short on purpose: a garden takes a
   * direct player 15-20 s, and the old 14/10/7 s ward covered most of it, so
   * the player could walk straight between the wardens (2026-12-02).
   */
  molyMs: [[6000, 5000, 4000], [4000, 3500, 3000], [3000, 2500, 2000]] as ByTier,
};
/** The exhibition garden (the Rescue Race and the Warden Hunt): fixed pace and range. Never ramped. */
export const LOTUS_TRAINED = { guardStepMs: [1050, 780, 600], chaseRange: [0, 7, 7], molyMs: 14000 } as const;

export const CAVE = {
  /** Polyphemus' pause between attacks, ms. */
  throwEveryMs: [[3400, 3100, 2800], [2750, 2420, 2100], [2300, 2000, 1750]] as ByTier,
  /** Metres between hazard waves. */
  spacingM: [[46, 40.5, 38], [40, 35.2, 32], [35, 30.8, 28]] as ByTier,
};

export const AEOLUS = {
  /** The clear water in each gate, px (the ship's reach is 30 px). */
  gapPx: [[200, 190, 180], [175, 162, 150], [155, 142, 130]] as ByTier,
  /** How fast the gates come on, px per second. */
  speed: [[135, 142, 150], [150, 162, 175], [165, 180, 195]] as ByTier,
  /** Between gates, ms. */
  gateEveryMs: [[2900, 2800, 2700], [2900, 2700, 2500], [2900, 2650, 2400]] as ByTier,
  /** How far an opening swings from the middle, px (each gate still moves at most 54 px from the last). */
  swingPx: [[65, 70, 76], [65, 78, 88], [65, 82, 95]] as ByTier,
  /** The steady wind's push. */
  windPush: [[12, 14, 16], [22, 26, 30], [22, 28, 34]] as ByTier,
  /** Between Aeolus's crosswinds, ms (each is shown on the water 1.3 s before it blows). */
  crossEveryMs: [[11000, 9500, 8000], [8500, 7200, 6000], [7000, 5800, 4800]] as ByTier,
  /** How hard a crosswind shoves the ship across the channel, field units/s² (the helm answers with 1000). */
  crossPush: [[150, 170, 190], [210, 240, 270], [250, 290, 330]] as ByTier,
};

/** The Glass Conservatory (glasshouse.ts). Kael sneaks at 2.3 m/s and runs at 4.7. */
export const GLASSHOUSE = {
  /** Vessaline's pace on her rounds, m/s. */
  walk: [[1.35, 1.45, 1.55], [1.6, 1.75, 1.95], [1.85, 2.05, 2.25]] as ByTier,
  /** Her pace when she is after you, m/s: always slower than Kael at a run. */
  hunt: [[3.0, 3.2, 3.4], [3.6, 3.85, 4.05], [4.05, 4.25, 4.4]] as ByTier,
  /** How far her lamp shows you, m. */
  sight: [[7.5, 8, 8.5], [9.5, 10.5, 11.5], [11.5, 12.5, 14]] as ByTier,
  /** How long she needs to be sure of what she sees at middling distance, ms. */
  sureMs: [[1900, 1750, 1600], [1250, 1100, 1000], [850, 760, 680]] as ByTier,
  /** How far your running carries, m (hard rain drowns most of it). */
  hearing: [[7.5, 8, 8.5], [10, 11, 12], [12.5, 14, 15.5]] as ByTier,
  /** How far breaking glass carries, m. */
  crackReach: [[10, 11, 12], [15, 17, 19], [20, 24, 28]] as ByTier,
  /** How long it takes to break a crewmate out, ms. */
  freeMs: [[1700, 1800, 1900], [2300, 2500, 2700], [2900, 3200, 3500]] as ByTier,
  /** How long she searches after losing you, ms. */
  searchMs: [[4000, 4500, 5000], [7000, 8000, 9000], [10000, 11500, 13000]] as ByTier,
  /** Between lightning strikes, ms (each is announced 2.4 s before it shows you). */
  lightningMs: [[32000, 28000, 24000], [23000, 20000, 17000], [17000, 14500, 12000]] as ByTier,
};

export const SIRENS = {
  /** Extra notes on the off-beats before a strong beat: 1 on, 0 off. */
  pickups: [[0, 0, 1], [1, 1, 1], [1, 1, 1]] as ByTier,
  /** Eighth-note runs: 0 none, 1 every other bar, 2 every bar. */
  runs: [[0, 0, 0], [0, 0, 1], [1, 1, 2]] as ByTier,
  /** Two-string chords, as the chance a chord slot is sung. */
  chordChance: [[0, 0, 0], [0, 0, 0.35], [0.5, 0.75, 0.9]] as ByTier,
  /** Temptation a missed note adds. */
  missTemptation: [[8, 8, 9], [10, 10, 11], [12, 12, 13]] as ByTier,
};

export const CALYPSO = {
  /** The currents' speed, tiles per second. */
  current: [[0.2, 0.23, 0.26], [0.32, 0.37, 0.42], [0.44, 0.5, 0.56]] as ByTier,
  /** Between lightning strikes, ms. */
  stormEveryMs: [[10000, 9000, 8000], [8000, 7000, 6000], [6500, 5700, 5000]] as ByTier,
  /** Warning before a strike lands, ms. */
  warningMs: [[2400, 2300, 2200], [2000, 1900, 1800], [1700, 1620, 1550]] as ByTier,
};

export const BOW_RAMP = {
  /** The widest draught, either way. */
  windRange: [[40, 46, 52], [80, 92, 104], [110, 126, 142]] as ByTier,
  /** Antinous' aim error, as a share of an axe's opening. */
  rivalError: [[2.6, 2.6, 2.5], [1.8, 1.7, 1.55], [1.4, 1.25, 1.1]] as ByTier,
};

/** Scylla's own tuning (scylla-boss.ts straitTuning) by phase, read from the engine itself. */
const strait = (pick: (t: ReturnType<typeof straitTuning>) => readonly number[]): ByTier =>
  (["easy", "normal", "hard"] as Difficulty[]).map(d => pick(straitTuning(d)).map(v => Math.round(v * 100) / 100) as unknown as ByStage) as unknown as ByTier;
export const SCYLLA_VIEW = { warnMs: strait(t => t.warn), restMs: strait(t => t.gap), pull: strait(t => t.pull) };

/* ------------------------------------------------- the trials, for the lab */

export const PROGRESSION: Record<TrialId, TrialProgression> = {
  lotus: {
    trial: "lotus",
    driver: "Sailors brought home",
    stages: ["The first sailor", "The second sailor", "The last sailor"],
    announce: ["The wardens quicken. They have seen the ship.", "The last sailor. The wardens hunt in earnest."],
    tunings: [
      { key: "guardStepMs", label: "Warden step", unit: "ms", harder: "lower", table: LOTUS.guardStepMs, note: `Time between a warden's steps: lower is faster. ${HERO.first} steps every 170 ms.`, limit: 230 },
      { key: "chaseRange", label: "Chase range", unit: "steps", harder: "higher", table: LOTUS.chaseRange, note: "How near, walking the paths, you must come before a warden gives chase. Hedges block its senses.", limit: 14, integer: true },
      { key: "wardens", label: "Wardens", unit: "", harder: "higher", table: LOTUS.wardens, note: "Wardens in the garden. A third rises from the far ruins on Medium's last sailor.", limit: 3, integer: true },
      { key: "memorySteps", label: "Chase memory", unit: "steps", harder: "higher", table: LOTUS.memorySteps, note: "How many steps a warden keeps hunting after you slip out of range.", limit: 12, integer: true },
      { key: "molyMs", label: "Wakeroot ward", unit: "ms", harder: "lower", table: LOTUS.molyMs, note: "How long a wakeroot flower keeps the wardens off you: enough to slip past one warden, not to walk through the garden.", limit: 1500 },
    ],
  },
  cyclops: {
    trial: "cyclops",
    driver: "Distance to daylight",
    stages: ["The narrow passage", "The collapsing hall", "The run to daylight"],
    announce: ["The hall is collapsing. Gorrath throws faster.", "Daylight ahead. He throws everything he has."],
    tunings: [
      { key: "throwEveryMs", label: "Between attacks", unit: "ms", harder: "lower", table: CAVE.throwEveryMs, note: "Gorrath's pause between attacks. Every attack keeps its full warning.", limit: 1500 },
      { key: "spacingM", label: "Hazard spacing", unit: "m", harder: "lower", table: CAVE.spacingM, note: "Metres between hazard waves. Spacing is in metres, so a faster run keeps the same reaction distance.", limit: 25 },
    ],
  },
  aeolus: {
    trial: "aeolus",
    driver: "Distance sailed",
    stages: ["Light airs", "A rising gale", "The storm"],
    announce: ["The gale rises. The gates narrow.", "The storm. Hold your course through the last gates."],
    tunings: [
      { key: "gapPx", label: "Gate opening", unit: "px", harder: "lower", table: AEOLUS.gapPx, note: "Clear water between a gate's headlands, where they reach furthest. The hull needs 30.", limit: 120 },
      { key: "speed", label: "Sailing speed", unit: "px/s", harder: "higher", table: AEOLUS.speed, note: "How fast the ship sails at half sail; full sail and golden gusts add to it.", limit: 215 },
      { key: "gateEveryMs", label: "Between gates", unit: "ms", harder: "lower", table: AEOLUS.gateEveryMs, note: "Time between one gate and the next, at half sail.", limit: 2200 },
      { key: "swingPx", label: "Opening swing", unit: "px", harder: "higher", table: AEOLUS.swingPx, note: "How far openings swing from mid-channel; no gate moves more than 54 px from the last.", limit: 105 },
      { key: "windPush", label: "Steady wind", unit: "", harder: "higher", table: AEOLUS.windPush, note: "The blue current's push across the channel.", limit: 40 },
      { key: "crossEveryMs", label: "Between crosswinds", unit: "ms", harder: "lower", table: AEOLUS.crossEveryMs, note: "Time between Saevra's purple crosswinds. Each shimmers on the water 1.3 s before it blows.", limit: 4000 },
      { key: "crossPush", label: "Crosswind force", unit: "", harder: "higher", table: AEOLUS.crossPush, note: "How hard a crosswind shoves the ship; the helm answers with 1000, and a reefed sail feels 60% of it.", limit: 380 },
    ],
  },
  circe: {
    trial: "circe",
    driver: "Crew set free",
    stages: ["The first crewmate", "The second crewmate", "The last, and the door"],
    announce: ["She knows someone is here. She walks faster.", "The last one. Then get to the door."],
    tunings: [
      { key: "walk", label: "Vessaline's walk", unit: "m/s", harder: "higher", table: GLASSHOUSE.walk, note: `Her pace on her rounds. ${HERO.first} sneaks at 2.3 m/s.`, limit: 2.6 },
      { key: "hunt", label: "Vessaline's chase", unit: "m/s", harder: "higher", table: GLASSHOUSE.hunt, note: `Her pace when she is after you. ${HERO.first} runs at 4.7 m/s, so a clear run always gets away.`, limit: 4.5 },
      { key: "sight", label: "Her lamp's reach", unit: "m", harder: "higher", table: GLASSHOUSE.sight, note: "How far ahead of her she can see you. Hedges block it, and so does a bench beside you while you sneak.", limit: 16 },
      { key: "sureMs", label: "Time to be sure", unit: "ms", harder: "lower", table: GLASSHOUSE.sureMs, note: "How long you can be in her sight, at middling distance, before she comes after you. Nearer is quicker.", limit: 600 },
      { key: "hearing", label: "How far running carries", unit: "m", harder: "higher", table: GLASSHOUSE.hearing, note: "Sneaking is silent. Hard rain covers most of the noise of running.", limit: 15 },
      { key: "crackReach", label: "How far breaking glass carries", unit: "m", harder: "higher", table: GLASSHOUSE.crackReach, note: "Freeing a crewmate is loud. If she is within this distance she comes to look.", limit: 32 },
      { key: "freeMs", label: "Time to free a crewmate", unit: "ms", harder: "higher", table: GLASSHOUSE.freeMs, note: "You must stand still beside them until the glass gives.", limit: 4000 },
      { key: "searchMs", label: "How long she searches", unit: "ms", harder: "higher", table: GLASSHOUSE.searchMs, note: "How long she goes from fern to fern after losing you.", limit: 16000 },
      { key: "lightningMs", label: "Between lightning strikes", unit: "ms", harder: "lower", table: GLASSHOUSE.lightningMs, note: "Each strike is announced 2.4 seconds before it shows you to her.", limit: 10000 },
    ],
  },
  sirens: {
    trial: "sirens",
    driver: "Verses of the song",
    stages: ["The opening verses", "The middle verses", "The last verses"],
    announce: ["The song swells. Listen for the off-beats.", "The last verses. The Choir sings its hardest."],
    tunings: [
      { key: "pickups", label: "Off-beat pickups", unit: "", harder: "higher", table: SIRENS.pickups, note: "1: extra notes on the off-beat before a strong beat.", limit: 1, integer: true },
      { key: "runs", label: "Eighth-note runs", unit: "", harder: "higher", table: SIRENS.runs, note: "0: none. 1: every other bar. 2: every bar.", limit: 2, integer: true },
      { key: "chordChance", label: "Chords", unit: "", harder: "higher", table: SIRENS.chordChance, note: "The chance a chord slot is sung as two strings at once.", limit: 0.9 },
      { key: "missTemptation", label: "Temptation per miss", unit: "%", harder: "higher", table: SIRENS.missTemptation, note: "How much a missed note fills the Temptation gauge.", limit: 15 },
    ],
  },
  scylla: {
    trial: "scylla",
    driver: "Escape from the strait",
    stages: ["Phase 1: single strikes", "Phase 2: faster heads", "Phase 3: all six heads"],
    announce: ["Vhorrak strikes faster, from every side.", "All six tendrils. The Gullet roars."],
    tunings: [
      { key: "warnMs", label: "Warning before a strike", unit: "ms", harder: "lower", table: SCYLLA_VIEW.warnMs, note: "The rear and glow before a head strikes.", limit: 650 },
      { key: "restMs", label: "Rest between attacks", unit: "ms", harder: "lower", table: SCYLLA_VIEW.restMs, note: "From one attack's impact to the next warning.", limit: 520 },
      { key: "pull", label: "The Gullet's pull", unit: "×", harder: "higher", table: SCYLLA_VIEW.pull, note: "The strength of the current toward her eye.", limit: 1.6 },
    ],
  },
  calypso: {
    trial: "calypso",
    driver: "Crossings made",
    stages: ["Crossings 1-2", "Crossings 3-4", "The last crossing"],
    announce: ["The current strengthens. Time your hops.", "The storm breaks over the last crossing."],
    tunings: [
      { key: "current", label: "Current speed", unit: "tiles/s", harder: "higher", table: CALYPSO.current, note: "How fast the timbers drift.", limit: 0.62 },
      { key: "stormEveryMs", label: "Between strikes", unit: "ms", harder: "lower", table: CALYPSO.stormEveryMs, note: "Time between lightning strikes. A strike is only thrown when a safe hop is verified.", limit: 4500 },
      { key: "warningMs", label: "Strike warning", unit: "ms", harder: "lower", table: CALYPSO.warningMs, note: "How long the marked timber glows before the bolt.", limit: 1500 },
    ],
  },
  bow: {
    trial: "bow",
    driver: "Arrows loosed",
    stages: ["Arrows 1-2", "Arrows 3-4", "The last arrow"],
    announce: ["The draught rises through the hall.", "The last arrow. The hall holds its breath."],
    tunings: [
      { key: "windRange", label: "Widest draught", unit: "", harder: "higher", table: BOW_RAMP.windRange, note: "How strong the draught across the hall can be, either way.", limit: 160 },
      { key: "rivalError", label: "Corvane's aim error", unit: "× opening", harder: "lower", table: BOW_RAMP.rivalError, note: "How far his hand can stray, as a share of an axe's opening: lower is steadier.", limit: 1.0 },
    ],
  },
};

/** Each table's tuning, so `tuned` can read its direction and fairness limit. */
const TUNING_OF = new Map<ByTier, Tuning>(Object.values(PROGRESSION).flatMap(p => p.tunings.map(t => [t.table, t] as [ByTier, Tuning])));

/** Share of Hard's own stage 1→3 climb that full pressure adds beyond the table. */
export const BEYOND_HARD = 0.6;

/**
 * A tuning under adaptive pressure `adapt` (0-1). Easy and Medium move toward
 * the next difficulty's value at the same stage; Hard moves past its table by
 * up to `BEYOND_HARD` of its own climb. Never past `limit`, never easier than
 * the table.
 */
export function adapted(t: Tuning, d: Difficulty, stage: Stage, adapt: number): number {
  const i = tierIndex(d), row = t.table[i], base = row[stage - 1], a = Math.max(0, Math.min(1, adapt));
  let target = i < 2 ? t.table[i + 1][stage - 1] : base + (row[2] - row[0]) * BEYOND_HARD;
  // A tuning the next difficulty leaves unchanged still climbs by its own ramp.
  if (target === base) target = base + (row[2] - row[0]) * BEYOND_HARD;
  let v = base + (target - base) * a;
  v = t.harder === "lower" ? Math.max(v, Math.min(base, t.limit)) : Math.min(v, Math.max(base, t.limit));
  if (t.integer) v = Math.round(v);
  return Math.round(v * 1000) / 1000;
}

/** How much harder a tuning is in stage 3 than in stage 1, as a signed share (0.2 = 20% harder). */
export function climb(t: Tuning, d: Difficulty): number {
  const [a, , c] = t.table[tierIndex(d)];
  if (a === c) return 0;
  if (a === 0) return 1;
  return t.harder === "lower" ? (a - c) / a : (c - a) / a;
}
