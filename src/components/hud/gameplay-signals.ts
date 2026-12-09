import type { Difficulty } from "../../lib/arcade/arcade";
import { isAdventure, isCave, isSong, isStrait, type GameState } from "../../lib/arcade/arcade-runtime";
import { AVOIDANCE, occupiesLane } from "../../lib/encounters/cave-runner";
import { crosswindAt, type LotusState } from "../../lib/encounters/odyssey-games";
import type { Action } from "../../systems/input/profiles";
import type { HudSignal } from "./contextual-action-prompt";

export function lotusSignal(state: LotusState, difficulty: Difficulty): HudSignal | null {
  if (state.carrying) return { id: "lotus-return", message: "Lead your sailor back to the ship.", priority: 1 };
  if (difficulty === "hard") return null;
  const next = state.sailors.find(sailor => Math.abs(sailor.x - state.player.x) + Math.abs(sailor.y - state.player.y) === 1);
  if (!next) return null;
  const direction: Action = next.x > state.player.x ? "right" : next.x < state.player.x ? "left" : next.y > state.player.y ? "down" : "up";
  return { id: `sailor-${next.x}-${next.y}`, message: "Step onto the sailor’s tile.", actions: [direction], priority: 2 };
}

export function gameplaySignal(state: GameState, difficulty: Difficulty): HudSignal | null {
  if (state.done) return null;
  if (isCave(state)) {
    if (state.jump > 0 || state.slide > 0) {
      return { id: state.jump > 0 ? "motion-jump" : "motion-slide", message: "", priority: 4 };
    }
    if (difficulty === "hard") return null;
    const reach = state.speed * (difficulty === "easy" ? 1.5 : 0.95);
    let nearest = state.obstacles.find(obstacle => !obstacle.resolved && occupiesLane(state, obstacle.lane) && obstacle.z > 0 && obstacle.z < reach);
    if (!nearest) return null;
    for (const obstacle of state.obstacles) {
      if (!obstacle.resolved && occupiesLane(state, obstacle.lane) && obstacle.z > 0 && obstacle.z < nearest.z) nearest = obstacle;
    }
    const rule = AVOIDANCE[nearest.kind];
    const mechanic = rule.jump ? "jump" : rule.slide ? "slide" : "lane";
    const actions: Action[] = rule.jump ? ["jump"] : rule.slide ? ["slide"] : state.lane === 0 ? ["right"] : state.lane === 2 ? ["left"] : ["left", "right"];
    const repeated = state.hazards[mechanic].failed >= 2;
    const message = rule.jump ? repeated ? "Leap as you reach the hazard." : "Leap over the hazard."
      : rule.slide ? repeated ? "Start your slide as the beam approaches." : "Slide beneath the beam." : "Leave this lane.";
    return { id: `cave-${nearest.id}`, message, actions, mechanic, priority: state.wave <= 3 || repeated ? 2 : 3, danger: true };
  }
  if (isAdventure(state) && state.id === "lotus") return lotusSignal(state, difficulty);
  if (isAdventure(state) && state.id === "aeolus" && state.sail && difficulty !== "hard" && crosswindAt(state)) {
    return { id: "crosswind", message: "Ease the sail in the crosswind.", actions: ["sail"], priority: 3 };
  }
  if (isSong(state) && state.phase === "tutorial") {
    return { id: "song-practice", message: "Strike each note on the gold line.", priority: 2 };
  }
  if (isStrait(state) && state.tutorial) {
    return state.tutorial === 1
      ? { id: "shield-practice", message: "Move the shield to the marked lane.", actions: ["up", "down"], priority: 2 }
      : !state.rowing ? { id: "row-practice", message: "Hold to row between strikes.", actions: ["row"], priority: 2 } : null;
  }
  return null;
}
