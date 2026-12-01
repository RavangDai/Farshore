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

export type Stage = 1 | 2 | 3;
/** A tuning's value in stages 1-3. */
export type ByStage = readonly [number, number, number];
/** One row per difficulty: Easy, Medium, Hard. */
export type ByTier = readonly [ByStage, ByStage, ByStage];

const tierIndex = (d: Difficulty) => (d === "easy" ? 0 : d === "normal" ? 1 : 2);
/** A tuning's value for this difficulty and stage. */
export const tuned = (table: ByTier, d: Difficulty, stage: Stage) => table[tierIndex(d)][stage - 1];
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

export const LOTUS = {
  /** Between guardian steps, ms. */
  guardStepMs: [[1050, 950, 860], [780, 700, 630], [600, 545, 495]] as ByTier,
  /** How near (tiles) a guardian must be to give chase; 0 means it only patrols. */
  chaseRange: [[0, 4, 5], [7, 7, 8], [7, 8, 9]] as ByTier,
};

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
  windPush: [[0, 0, 8], [22, 26, 30], [22, 28, 34]] as ByTier,
};

export const CIRCE = {
  /** Time to place your potion before it drops by itself, ms. */
  yourDropMs: [[8000, 7400, 6800], [6200, 5600, 5000], [4600, 4100, 3600]] as ByTier,
  /** Between Circe's potions, ms. */
  herDropMs: [[6500, 6200, 5800], [5400, 5000, 4600], [4400, 4100, 3800]] as ByTier,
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
    announce: ["The guardians quicken. They have seen the ship.", "The last sailor. The guardians hunt in earnest."],
    tunings: [
      { key: "guardStepMs", label: "Guardian step", unit: "ms", harder: "lower", table: LOTUS.guardStepMs, note: "Time between a guardian's steps: lower is faster." },
      { key: "chaseRange", label: "Chase range", unit: "tiles", harder: "higher", table: LOTUS.chaseRange, note: "How near you must come before a guardian gives chase. 0: it only patrols." },
    ],
  },
  cyclops: {
    trial: "cyclops",
    driver: "Distance to daylight",
    stages: ["The narrow passage", "The collapsing hall", "The run to daylight"],
    announce: ["The hall is collapsing. Polyphemus throws faster.", "Daylight ahead. He throws everything he has."],
    tunings: [
      { key: "throwEveryMs", label: "Between attacks", unit: "ms", harder: "lower", table: CAVE.throwEveryMs, note: "Polyphemus' pause between attacks. Every attack keeps its full warning." },
      { key: "spacingM", label: "Hazard spacing", unit: "m", harder: "lower", table: CAVE.spacingM, note: "Metres between hazard waves. Spacing is in metres, so a faster run keeps the same reaction distance." },
    ],
  },
  aeolus: {
    trial: "aeolus",
    driver: "Time at sea",
    stages: ["Light airs", "A rising gale", "The storm"],
    announce: ["The gale rises. The gates narrow.", "The storm. Hold your course through the last gates."],
    tunings: [
      { key: "gapPx", label: "Gate opening", unit: "px", harder: "lower", table: AEOLUS.gapPx, note: "Clear water in each gate. The ship needs 30 px." },
      { key: "speed", label: "Gate speed", unit: "px/s", harder: "higher", table: AEOLUS.speed, note: "How fast the gates come on." },
      { key: "gateEveryMs", label: "Between gates", unit: "ms", harder: "lower", table: AEOLUS.gateEveryMs, note: "Time between one gate and the next." },
      { key: "swingPx", label: "Opening swing", unit: "px", harder: "higher", table: AEOLUS.swingPx, note: "How far openings swing from the middle; no gate moves more than 54 px from the last." },
      { key: "windPush", label: "Wind", unit: "", harder: "higher", table: AEOLUS.windPush, note: "The steady wind's push on the sail." },
    ],
  },
  circe: {
    trial: "circe",
    driver: "Time on the clock",
    stages: ["The first brew", "The thickening spell", "The final curse"],
    announce: ["The spell thickens. Potions fall faster.", "The final curse. Circe brews as fast as she can."],
    tunings: [
      { key: "yourDropMs", label: "Your time to place", unit: "ms", harder: "lower", table: CIRCE.yourDropMs, note: "How long you have to place a potion before it drops where it is." },
      { key: "herDropMs", label: "Circe's pace", unit: "ms", harder: "lower", table: CIRCE.herDropMs, note: "Time between Circe's potions." },
    ],
  },
  sirens: {
    trial: "sirens",
    driver: "Verses of the song",
    stages: ["The opening verses", "The middle verses", "The last verses"],
    announce: ["The song swells. Listen for the off-beats.", "The last verses. The Sirens sing their hardest."],
    tunings: [
      { key: "pickups", label: "Off-beat pickups", unit: "", harder: "higher", table: SIRENS.pickups, note: "1: extra notes on the off-beat before a strong beat." },
      { key: "runs", label: "Eighth-note runs", unit: "", harder: "higher", table: SIRENS.runs, note: "0: none. 1: every other bar. 2: every bar." },
      { key: "chordChance", label: "Chords", unit: "", harder: "higher", table: SIRENS.chordChance, note: "The chance a chord slot is sung as two strings at once." },
      { key: "missTemptation", label: "Temptation per miss", unit: "%", harder: "higher", table: SIRENS.missTemptation, note: "How much a missed note fills the Temptation gauge." },
    ],
  },
  scylla: {
    trial: "scylla",
    driver: "Escape from the strait",
    stages: ["Phase 1: single strikes", "Phase 2: faster heads", "Phase 3: all six heads"],
    announce: ["Scylla strikes faster, from every side.", "All six heads. Charybdis roars."],
    tunings: [
      { key: "warnMs", label: "Warning before a strike", unit: "ms", harder: "lower", table: SCYLLA_VIEW.warnMs, note: "The rear and glow before a head strikes." },
      { key: "restMs", label: "Rest between attacks", unit: "ms", harder: "lower", table: SCYLLA_VIEW.restMs, note: "From one attack's impact to the next warning." },
      { key: "pull", label: "Charybdis' pull", unit: "×", harder: "higher", table: SCYLLA_VIEW.pull, note: "The strength of the current toward her eye." },
    ],
  },
  calypso: {
    trial: "calypso",
    driver: "Crossings made",
    stages: ["Crossings 1-2", "Crossings 3-4", "The last crossing"],
    announce: ["The current strengthens. Time your hops.", "The storm breaks over the last crossing."],
    tunings: [
      { key: "current", label: "Current speed", unit: "tiles/s", harder: "higher", table: CALYPSO.current, note: "How fast the timbers drift." },
      { key: "stormEveryMs", label: "Between strikes", unit: "ms", harder: "lower", table: CALYPSO.stormEveryMs, note: "Time between lightning strikes. A strike is only thrown when a safe hop is verified." },
      { key: "warningMs", label: "Strike warning", unit: "ms", harder: "lower", table: CALYPSO.warningMs, note: "How long the marked timber glows before the bolt." },
    ],
  },
  bow: {
    trial: "bow",
    driver: "Arrows loosed",
    stages: ["Arrows 1-2", "Arrows 3-4", "The last arrow"],
    announce: ["The draught rises through the hall.", "The last arrow. The hall holds its breath."],
    tunings: [
      { key: "windRange", label: "Widest draught", unit: "", harder: "higher", table: BOW_RAMP.windRange, note: "How strong the draught across the hall can be, either way." },
      { key: "rivalError", label: "Antinous' aim error", unit: "× opening", harder: "lower", table: BOW_RAMP.rivalError, note: "How far his hand can stray, as a share of an axe's opening: lower is steadier." },
    ],
  },
};

/** How much harder a tuning is in stage 3 than in stage 1, as a signed share (0.2 = 20% harder). */
export function climb(t: Tuning, d: Difficulty): number {
  const [a, , c] = t.table[tierIndex(d)];
  if (a === c) return 0;
  if (a === 0) return 1;
  return t.harder === "lower" ? (a - c) / a : (c - a) / a;
}
