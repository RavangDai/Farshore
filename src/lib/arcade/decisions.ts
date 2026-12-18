// In-game rival decisions: the game proposes, scores and rules.
//
// At a decision point an engine builds a menu of options it has already checked
// are fair, each carrying the real numbers that describe it and the engine's own
// utility. The rival plays the highest-scored option (`settle`), executed with
// the engine's own physics, seeded error and scoring, and the AI Lab's
// inspector shows the whole menu. Everything here is plain data so a whole
// engine state, pending menu included, still survives `structuredClone` on
// every tick.

export type FactValue = string | number;
/** Labelled values, already formatted the way the player would read them. */
export type Facts = Record<string, FactValue>;

export type DecisionOption = {
  /** Short machine id, e.g. "block-6". Unique within its menu. */
  id: string;
  /** What the option is, in the game's words: "Lodge an arrow in ring 6". */
  label: string;
  /** The numbers that describe it, shown in the inspector. */
  features: Facts;
  /** The engine's own utility; the highest is the game's pick. */
  score: number;
};

export type DecisionMenu = {
  /** Deterministic, `<trial>-<seq>`. */
  id: string;
  /** The decision point in words: "Corvane's arrow 3 of 5". */
  point: string;
  facts: Facts;
  options: DecisionOption[];
  /** The option the game itself would choose: the highest engine score. */
  enginePick: string;
  /** Simulation ms when the menu opened. */
  openedAt: number;
};

/** A decision an engine has opened ahead of its moment, played when that moment comes. */
export type PendingDecision = { menu: DecisionMenu };

/** The record of the pick that was executed, kept on the decision for the inspector. */
export type Chooser = {
  by: "game";
  /** The game's own top option, by label. */
  enginePick: string;
  /** The same option's candidate id, where a controller's candidates are named by id rather than label. */
  engineAction?: string;
  note: string;
};

export function enginePickOf(options: DecisionOption[]): string {
  let best = options[0];
  for (const option of options) if (option.score > best.score) best = option;
  return best.id;
}

export function openMenu(id: string, point: string, facts: Facts, options: DecisionOption[], openedAt: number): DecisionMenu {
  return { id, point, facts, options, enginePick: enginePickOf(options), openedAt: Math.round(openedAt) };
}

/** Why the rival played what it did: its own rules scored every option. */
export const GAME_RULES_NOTE = "the rival's rules scored each option and played the best";

/** Settle a pending decision into the option to execute (the highest-scored) and the record of the pick. */
export function settle(pending: PendingDecision): { option: DecisionOption; chooser: Chooser; reason: string } {
  const { menu } = pending;
  const engine = menu.options.find(o => o.id === menu.enginePick) ?? menu.options[0];
  return {
    option: engine,
    reason: `Game's pick: ${engine.label}, the highest-scored option.`,
    chooser: { by: "game", enginePick: engine.label, note: GAME_RULES_NOTE },
  };
}
