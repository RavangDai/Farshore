// The region registry. An island is a definition (data: terrain, landmarks,
// interactables, objective, checkpoints) plus a builder (code that raises
// its architecture and vegetation on the terrain) plus the texture sets the
// builder needs. The runtime loads whatever region it is given by id, so a
// later island is one more entry here.

import type { RegionDefinition } from "../types.ts";
import type { ControllerFactory } from "../../engine/world/core/region-controller.ts";
import { FORGOTTEN_SHORE } from "./forgotten-shore/region.ts";
import { buildForgottenShore, SHORE_TEXTURE_SETS, type BuildInputs, type RegionBuild } from "./forgotten-shore/build.ts";
import { ITHACA } from "./ithaca/region.ts";
import { buildIthaca, ITHACA_TEXTURE_SETS } from "./ithaca/build.ts";
import { ITHACA_CONTROLLER } from "./ithaca/controller.ts";

export type RegionModule = {
  definition: RegionDefinition;
  /** Texture set names (world manifest `texture.<name>.albedo|normal|arm`). */
  textureSets: readonly string[];
  build: (input: BuildInputs) => RegionBuild;
  /** Extra model packs (world manifest ids) the builder reads from BuildInputs.libraries. */
  models?: readonly string[];
  /** The region's own systems (people, conversations, shops), booted after the hero. */
  controller?: ControllerFactory;
  /** Travel: the regions this one sails to, and which region's completion opens this one. */
  unlockedBy?: string;
};

export const REGIONS: Readonly<Record<string, RegionModule>> = {
  [FORGOTTEN_SHORE.id]: { definition: FORGOTTEN_SHORE, textureSets: SHORE_TEXTURE_SETS, build: buildForgottenShore },
  [ITHACA.id]: { definition: ITHACA, textureSets: ITHACA_TEXTURE_SETS, build: buildIthaca, models: ["model.ithaca-props"], controller: ITHACA_CONTROLLER, unlockedBy: FORGOTTEN_SHORE.id },
};

export const DEFAULT_REGION = FORGOTTEN_SHORE.id;

export function regionModule(id: string): RegionModule {
  const m = REGIONS[id];
  if (!m) throw new Error(`No region "${id}" is registered`);
  return m;
}

export type { BuildInputs, RegionBuild };
