// FARSHORE cinematic scene configuration: each environment's copy, accent
// and soundscape in one place. The painted environments themselves (and the
// effects over them) are in ./art.ts; the chrome, the backdrops and the
// ambience all read from here, so a trial's accent and its sound cannot drift
// apart.

import type { SceneName } from "../audio/ambience.ts";
import type { TrialId } from "../arcade/arcade.ts";
import { TRIAL_LORE } from "../lore/names.ts";

/** Interface accent for an environment (buttons, rules, focus). */
export type SceneLook = { accent: string };

export type TrialCopy = {
  numeral: string;
  short: string;
  /** The chapter title, split where a line break reads best. */
  lines: [string, string];
  /** One short objective. Everything longer lives in the optional drawers. */
  objective: string;
  ambience: SceneName;
};

export const TRIAL_COPY: Record<TrialId, TrialCopy> = {
  lotus: { numeral: "I", short: TRIAL_LORE.lotus.short, lines: ["The Hushbloom", "Garden"], objective: "Bring three sailors back to the ship.", ambience: "garden" },
  cyclops: { numeral: "II", short: TRIAL_LORE.cyclops.short, lines: ["The Deepshepherd’s", "Hollow"], objective: "Outrun the waking giant.", ambience: "cave" },
  aeolus: { numeral: "III", short: TRIAL_LORE.aeolus.short, lines: ["The Gale", "Reaches"], objective: "Ride the beacon line through the gale.", ambience: "gale" },
  circe: { numeral: "IV", short: TRIAL_LORE.circe.short, lines: ["The Glass", "Conservatory"], objective: "Steal your crew back from the glass.", ambience: "calm" },
  sirens: { numeral: "V", short: TRIAL_LORE.sirens.short, lines: ["The Choir", "Narrows"], objective: "Answer the song, note for note.", ambience: "calm" },
  scylla: { numeral: "VI", short: TRIAL_LORE.scylla.short, lines: ["The Gullet", "Strait"], objective: "Survive the strait.", ambience: "strait" },
  calypso: { numeral: "VII", short: TRIAL_LORE.calypso.short, lines: ["The Driftwreck", "Crossing"], objective: "Cross the storm on drifting timber.", ambience: "storm" },
  bow: { numeral: "VIII", short: TRIAL_LORE.bow.short, lines: ["The Hall of", "Twelve Rings"], objective: "Send an arrow through twelve rings.", ambience: "hall" },
};

export const TRIAL_LOOKS: Record<TrialId, SceneLook> = {
  lotus: { accent: "#e79ab9" },
  cyclops: { accent: "#e8743a" },
  aeolus: { accent: "#8fc6ea" },
  circe: { accent: "#b48cf0" },
  sirens: { accent: "#8fb2ee" },
  scylla: { accent: "#5fc2bd" },
  calypso: { accent: "#56c7bd" },
  bow: { accent: "#ecc778" },
};

/** The main menu's moonlit coast and the voyage chart. */
export const AEGEAN_LOOK: SceneLook = { accent: "#e4bf79" };

export type WorldSpec =
  | { kind: "aegean"; dim?: boolean }
  | { kind: "map" }
  | { kind: "trial"; id: TrialId; framing: "wide" | "close" | "result"; mood?: "victory" | "defeat" };

/** The roman chapter numeral, e.g. "Trial IV". */
export const chapterOf = (id: TrialId) => `Trial ${TRIAL_COPY[id].numeral}`;
