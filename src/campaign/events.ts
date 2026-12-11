// Typed gameplay events: the only way the campaign learns that something
// happened. The Babylon side (the region controller, combat, the crew, the
// storm) emits them; the CampaignDirector decides what they mean.
//
// Presentation events (a cinematic ending, a skip) are kept apart from
// gameplay events on purpose: a stage may advance when its film ends, but a
// chapter is only ever completed by something the player did in the world.

import type { TrialId } from "../lib/arcade/arcade.ts";

export type CrewId = "polites" | "elpenor" | "eurylochus";

export type GameplayEvent =
  /** The hero walked into a named trigger zone. */
  | { type: "zone.entered"; zone: string }
  /** E on an interactable (examined, searched, freed). */
  | { type: "interacted"; id: string }
  | { type: "crew.found"; crew: CrewId }
  | { type: "crew.rescued"; crew: CrewId }
  | { type: "crew.lost"; crew: CrewId }
  | { type: "item.collected"; item: string }
  | { type: "puzzle.solved"; puzzle: string }
  | { type: "enemy.defeated"; enemy: string; encounter: string }
  /** Every enemy of an encounter is down (or its boss is beaten). */
  | { type: "encounter.won"; encounter: string }
  /** An encounter that is endured rather than won (the storm at the helm). */
  | { type: "encounter.survived"; encounter: string }
  | { type: "encounter.escaped"; encounter: string }
  /** An arcade trial played as a campaign encounter came back (CampaignEncounterAdapter). */
  | { type: "trial.result"; trial: TrialId; encounter: string; outcome: "won" | "lost" | "quit" }
  | { type: "player.defeated" }
  /** The departure: the hero boarded a vessel with `crew` crewmen in reach. */
  | { type: "boarded"; vessel: string; crew: number };

export type PresentationEvent = { type: "cinematic.ended"; cinematic: string; skipped: boolean };

export type CampaignEvent = GameplayEvent | PresentationEvent;

/** True for events that come from play (never from a film, a menu or a button). */
export function isGameplay(event: CampaignEvent): event is GameplayEvent {
  return event.type !== "cinematic.ended";
}

/** A minimal typed emitter: `on` returns its own undo. */
export class EventBus<E extends { type: string }> {
  private listeners = new Set<(event: E) => void>();
  on(listener: (event: E) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  emit(event: E) {
    for (const l of [...this.listeners]) l(event);
  }
  clear() {
    this.listeners.clear();
  }
}
