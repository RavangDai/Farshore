// The story objective system: one current objective, never a quest log.
//
// An objective has a type, a stable target id and the words the HUD shows.
// `objectiveMet` is the whole rule: a pure function of the objective and one
// gameplay event, so a film ending, a menu or a button can never satisfy one.

import type { CampaignEvent } from "./events.ts";

export type ObjectiveType =
  | "reach"
  | "find-crew"
  | "examine"
  | "collect"
  | "solve"
  | "defeat"
  | "survive"
  | "escape"
  | "protect"
  | "trial"
  | "board";

export const OBJECTIVE_TYPES: readonly ObjectiveType[] = ["reach", "find-crew", "examine", "collect", "solve", "defeat", "survive", "escape", "protect", "trial", "board"];

export type ObjectiveDef = {
  id: string;
  type: ObjectiveType;
  /** What it waits for: a zone, a crewman, an interactable, an item, a puzzle, an encounter, a trial or a vessel. */
  target: string;
  /** "Find the surviving crew" */
  label: string;
  /** A second, quieter line ("Follow the footprints"). */
  hint?: string;
  /** For `board`: how many crewmen must be with you. */
  count?: number;
};

export type ObjectiveView = { id: string; type: ObjectiveType; label: string; hint: string | null };

export function objectiveView(o: ObjectiveDef | null): ObjectiveView | null {
  return o ? { id: o.id, type: o.type, label: o.label, hint: o.hint ?? null } : null;
}

/** Does this event complete this objective? Presentation events never do. */
export function objectiveMet(o: ObjectiveDef, e: CampaignEvent): boolean {
  switch (o.type) {
    case "reach":
      return e.type === "zone.entered" && e.zone === o.target;
    case "escape":
      return (e.type === "zone.entered" && e.zone === o.target) || (e.type === "encounter.escaped" && e.encounter === o.target);
    case "find-crew":
      return (e.type === "crew.found" || e.type === "crew.rescued") && e.crew === o.target;
    case "examine":
      return e.type === "interacted" && e.id === o.target;
    case "collect":
      return e.type === "item.collected" && e.item === o.target;
    case "solve":
      return e.type === "puzzle.solved" && e.puzzle === o.target;
    case "defeat":
    case "protect":
      return e.type === "encounter.won" && e.encounter === o.target;
    case "survive":
      return (e.type === "encounter.survived" || e.type === "encounter.won") && e.encounter === o.target;
    case "trial":
      return e.type === "trial.result" && e.encounter === o.target && e.outcome === "won";
    case "board":
      return e.type === "boarded" && e.vessel === o.target && e.crew >= (o.count ?? 0);
  }
}

/** Does this event fail the objective (a protected crewman lost)? */
export function objectiveFailed(o: ObjectiveDef, e: CampaignEvent, protectedCrew?: string): boolean {
  if (o.type === "protect" && e.type === "crew.lost" && (!protectedCrew || e.crew === protectedCrew)) return true;
  if (o.type === "trial" && e.type === "trial.result" && e.encounter === o.target) return e.outcome !== "won";
  return false;
}
