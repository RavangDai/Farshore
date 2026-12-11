// The Forgotten Shore as the Prologue's stage. The same island, terrain and
// buildings as the open world (nothing rebuilt, nothing deleted), with the
// open world's own goals taken off it: no passage to Ithaca (the story
// leaves by the ship's boat), no relic, beacon, lamp or token to collect
// (those are the open world's objective), and no opening film (the campaign
// plays its own). Its lore stays: the wreck, the shrine stone, the
// inscription and the carvings can still be read.

import type { RegionDefinition } from "../../world/types.ts";
import { regionModule, type RegionModule } from "../../world/regions/index.ts";
import { FORGOTTEN_SHORE } from "../../world/regions/forgotten-shore/region.ts";
import { prologueFactory, type CampaignContext } from "./controller.ts";

const OPEN_WORLD_ONLY = new Set(["travel", "collect", "light", "survey"]);

export function prologueRegion(ctx: CampaignContext): RegionModule {
  const base = regionModule(FORGOTTEN_SHORE.id);
  const definition: RegionDefinition = {
    ...FORGOTTEN_SHORE,
    interactables: FORGOTTEN_SHORE.interactables.filter(i => !OPEN_WORLD_ONLY.has(i.kind)),
    // The campaign's objectives come from its director; the region's own never completes here.
    objective: { ...FORGOTTEN_SHORE.objective, steps: [{ id: "prologue", label: "The Prologue", when: { flag: "campaign.never" } }] },
    opening: undefined,
  };
  return { definition, textureSets: base.textureSets, build: base.build, models: base.models, controller: prologueFactory(ctx) };
}
