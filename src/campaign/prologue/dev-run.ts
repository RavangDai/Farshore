// Development and the browser checks: reach a stage of the Prologue the way a
// player does, by feeding the CampaignDirector the events play produces, in
// order (the same rules, no shortcut through them). Used by /journey?stage=
// in development only; such a run is never saved.

import type { CampaignDirector } from "../director.ts";
import type { CampaignEvent } from "../events.ts";

export const PROLOGUE_EVENTS: readonly CampaignEvent[] = [
  { type: "cinematic.ended", cinematic: "against-the-tide", skipped: false },
  { type: "cinematic.ended", cinematic: "awakening", skipped: false },
  { type: "zone.entered", zone: "wreckage" },
  { type: "crew.found", crew: "polites" },
  { type: "zone.entered", zone: "past-the-mast" },
  { type: "item.collected", item: "xiphos" },
  { type: "item.collected", item: "aspis" },
  { type: "interacted", id: "prologue.crate" },
  { type: "zone.entered", zone: "grove-edge" },
  { type: "encounter.won", encounter: "grove-ambush" },
  { type: "crew.rescued", crew: "elpenor" },
  { type: "zone.entered", zone: "temple-steps" },
  { type: "encounter.won", encounter: "warden-of-the-shore" },
  { type: "crew.rescued", crew: "eurylochus" },
];

/** Dispatch the run until the director stands at `stage` (false if the run never reaches it). */
export function runToStage(director: CampaignDirector, stage: string) {
  for (const e of PROLOGUE_EVENTS) {
    if (director.state.stage === stage) return true;
    director.dispatch(e);
  }
  return director.state.stage === stage;
}
