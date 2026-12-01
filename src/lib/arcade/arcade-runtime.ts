import { type TrialId, type LegacyTrialId, type Difficulty, type OpponentPlan, type AttemptSummary } from "./arcade.ts";
import { BOW, newMythic, mythicAction, tickMythic, mythicSummary, type BowState, type MythicState, type SongState, type Action, type StraitState } from "../encounters/mythic.ts";
import { stageOfCount, stageOfShare, type Stage } from "../encounters/progression.ts";
import { newAdventure, adventureAction, tickAdventure, adventureSummary, adventureStage, mazePath, type AdventureState, type AdventureAction, type AdventureId } from "../encounters/odyssey-games.ts";
import {
  newCave,
  caveAction,
  caveChoice,
  tickCave,
  caveSummary,
  caveStage,
  type CaveInput,
  type CaveState,
} from "../encounters/cave-runner.ts";
import type { AIRuntime } from "../ai/types.ts";
import type { ChoiceAction, DecisionMenu } from "./decisions.ts";

export type GameState = MythicState | AdventureState | CaveState;
export type GameAction = Action | AdventureAction | CaveInput;

/** The perspective runner, which carries its own explainable AI runtime. */
export const isCave = (s: GameState): s is CaveState => s.id === "cyclops" && "cyclops" in s;
export const isAdventure = (s: GameState): s is AdventureState => "invulnerable" in s && !isCave(s);
/** The contest of the twelve axes, drawn in the 3D hall. */
export const isBow = (s: GameState): s is BowState => s.id === "bow";
export const usesAdventure = (id: TrialId) => ["lotus", "cyclops", "aeolus", "calypso"].includes(id);

export function createGame(
  id: TrialId,
  difficulty: Difficulty,
  plan: OpponentPlan,
  practice: boolean,
  seed: number,
  originalCave = false,
  /** A live round, where a pretrained model makes the rival's in-game decisions. */
  modelDecisions = false,
  /**
   * `adapt`: the player's adaptive pressure, 0-1, from their last five rounds
   * of this trial (adaptive.ts). It moves the stage tables toward harder
   * values within each tuning's fairness limit. Practice ignores it.
   */
  options: { adapt?: number } = {},
): GameState {
  const adapt = practice ? 0 : Math.max(0, Math.min(1, options.adapt ?? 0));
  // The cave is the perspective runner. Its predecessors stay reachable: the
  // original grid-stealth tactics remain playable from the briefing, and the
  // earlier lane engine is still covered by its own regression tests.
  if (id === "cyclops" && !originalCave) return newCave(difficulty, plan, practice, seed, { modelDecisions, adapt });
  return usesAdventure(id) && !(originalCave && id === "cyclops")
    ? newAdventure(id as AdventureId, difficulty, plan, practice, seed, { ramp: true, adapt })
    : newMythic(id as LegacyTrialId, difficulty, plan, practice, seed, { modelDecisions, adapt });
}

export const tickGame = (s: GameState, delta: number): GameState =>
  isCave(s) ? tickCave(s, delta) : isAdventure(s) ? tickAdventure(s, delta) : tickMythic(s, delta);

export function gameAction(s: GameState, action: GameAction): GameState {
  if (isCave(s)) {
    // The cave takes lateral intent, a jump, or a slide. Vertical `move`
    // actions from the shared input layer map onto jump and slide.
    const a = action as AdventureAction | CaveInput | ChoiceAction;
    if (a.type === "choose" || a.type === "choose-failed") return caveChoice(s, a);
    if (a.type === "jump" || a.type === "slide") return caveAction(s, a);
    if (a.type === "move") {
      const move = a as { type: "move"; dx: number; dy?: number };
      if (move.dx) return caveAction(s, { type: "move", dx: move.dx });
      if (move.dy !== undefined && move.dy < 0) return caveAction(s, { type: "jump" });
      if (move.dy !== undefined && move.dy > 0) return caveAction(s, { type: "slide" });
      return s;
    }
    return s;
  }
  return isAdventure(s) ? adventureAction(s, action as AdventureAction) : mythicAction(s, action as Action);
}

export function gameSummary(s: GameState): AttemptSummary {
  if (isCave(s)) return caveSummary(s);
  return isAdventure(s)
    ? adventureSummary(s)
    : { ...mythicSummary(s), won: s.done && s.won, score: s.score, timeMs: Math.round(s.elapsed), difficulty: s.difficulty };
}

/** The AI runtime for engines that expose one, for the inspector to read. */
export const isSong = (s: GameState): s is SongState => s.id === "sirens";
export const isStrait = (s: GameState): s is StraitState => s.id === "scylla";
/**
 * How far into its climb a round is: stage 1, 2 or 3 of the trial's
 * progression (lib/encounters/progression.ts). Practice stays in stage 1.
 */
export function roundStage(s: GameState): Stage {
  if (s.practice) return 1;
  if (isCave(s)) return caveStage(s);
  if (isAdventure(s)) return adventureStage(s);
  if (isStrait(s)) return Math.min(3, Math.max(1, s.phase)) as Stage;
  if (isSong(s)) return s.section >= 1 ? stageOfCount(s.section, s.sections) : 1;
  if (isBow(s)) return stageOfCount(s.turn, BOW.turns);
  if (s.id === "circe") return stageOfShare(s.elapsed / 120000);
  return 1;
}
export const aiRuntimeOf = (s: GameState): AIRuntime | null => (isCave(s) || isBow(s) || isSong(s) || isStrait(s) ? s.ai : null);

/** The menu an engine is waiting on the model to choose from, if any. */
export function pendingMenu(s: GameState): DecisionMenu | null {
  const pending = isBow(s) || isSong(s) || isCave(s) || isStrait(s) ? s.decision : null;
  return pending && !pending.choice && !pending.failed ? pending.menu : null;
}

export function demonstrate(s: GameState): GameState {
  if (!isAdventure(s) || s.id !== "lotus" || s.moveClock > 0) return s;
  const maze = s.layout.maze, target = s.carrying ? s.layout.ship : [...s.sailors].sort((a, b) => mazePath(s.player, a, maze).length - mazePath(s.player, b, maze).length)[0];
  if (!target) return s;
  const step = mazePath(s.player, target, maze)[0];
  if (!step) return s;
  return gameAction(s, { type: "move", dx: step.x - s.player.x, dy: step.y - s.player.y });
}
