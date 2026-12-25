// FARSHORE: Beyond the Veil. The one place player-facing names live.
//
// Internal ids (TrialId values such as "lotus" or "cyclops", save keys, file
// names) stay as they were so saves keep loading; everything a player sees,
// hears or reads takes its name from here.

import type { TrialId } from "../arcade/arcade.ts";

// Working names: docs/BRANDING-AUDIT.md lists every name, where it is used, what
// a change would also need (voice lines, painted art) and the clearance still to
// do. Change a name here and every screen, caption, email and page title follows;
// tests/brand-registry.test.mjs keeps new copies of the names out of the code.

export const GAME = {
  /** The wordmark, in capitals. */
  title: "FARSHORE",
  /** The title in running text (emails, loading screens, buttons). */
  name: "Farshore",
  /** Also the Epilogue's title and the last trial's Continue button. */
  subtitle: "Beyond the Veil",
  full: "FARSHORE: Beyond the Veil",
  tagline: "Eight stones hold the Veil.",
  /** The line under the main menu's wordmark. */
  menuLine: "The long way home",
} as const;

/** A name at the start of a sentence: cap(HERO.ship) is "The Farshore". */
export const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const WORLD = {
  sea: "the Sundered Sea",
  catastrophe: "the Sundering",
  veil: "the Veil",
  stones: "Veilstones",
  stone: "Veilstone",
  compass: "the Wayglass",
  entity: "the Sleeper",
  homeland: "Veyr",
  port: "Saltspire",
  keepers: "the Veilkeepers",
  cult: "the Tidebound",
  captains: "the Free Captains",
} as const;

export const HERO = {
  name: "Kael Veyran",
  first: "Kael",
  title: "Captain Kael Veyran",
  sister: "Isra Veyran",
  ship: "the Farshore",
  shipName: "Farshore",
} as const;

export const RIVAL = { name: "Corvane Hask", first: "Corvane", sprint: "Tidestep", leap: "Vault" } as const;

/** The Prologue's crew, by the ids the campaign uses. */
export const CREW = {
  polites: { name: "Tobin", role: "deckhand" },
  elpenor: { name: "Pell", role: "rigger" },
  eurylochus: { name: "Harrow", role: "first mate" },
} as const;

/** Each trial's island, threat and key objects. `short` is the name used on buttons and in lists. */
export type TrialLore = {
  title: string;
  short: string;
  island: string;
  threat: string;
  /** How the threat is named in a sentence ("Gorrath", "the Thornwardens"). */
  foe: string;
  kind: string;
};

export const TRIAL_LORE: Record<TrialId, TrialLore> = {
  lotus: { title: "The Hushbloom Garden", short: "Hushbloom", island: "Isle of Somnar", threat: "The Thornwardens", foe: "the Thornwardens", kind: "Maze rescue" },
  cyclops: { title: "The Deepshepherd's Hollow", short: "Deepshepherd's Hollow", island: "Isle of Grael", threat: "Gorrath the Deepshepherd", foe: "Gorrath", kind: "Three-lane runner" },
  aeolus: { title: "The Gale Reaches", short: "Gale Reaches", island: "The Gale Reaches", threat: "Saevra the Sky-Ray", foe: "Saevra", kind: "Wind sailing" },
  circe: { title: "The Glass Conservatory", short: "Glass Conservatory", island: "Isle of Vitrine", threat: "Vessaline, the Glass Alchemist", foe: "Vessaline", kind: "Stealth horror" },
  sirens: { title: "The Choir Narrows", short: "Choir Narrows", island: "The Choir Narrows", threat: "The Hollow Choir", foe: "the Hollow Choir", kind: "Rhythm" },
  scylla: { title: "The Gullet Strait", short: "Gullet Strait", island: "The Gullet Strait", threat: "Vhorrak and the Gullet", foe: "Vhorrak", kind: "Naval boss" },
  calypso: { title: "The Driftwreck Crossing", short: "Driftwreck Crossing", island: "The Still Isle", threat: "The Veilstorm", foe: "the Veilstorm", kind: "Raft hopping" },
  bow: { title: "The Hall of Twelve Rings", short: "Hall of Twelve Rings", island: "Saltspire, the Last Harbor", threat: "Corvane Hask", foe: "Corvane", kind: "Twelve-ring archery" },
};

/** Objects and powers inside the trials. */
export const ITEMS = {
  ward: "wakeroot",
  wardCap: "Wakeroot",
  relic: "Warden seal",
  relics: "Warden seals",
  bloom: "dreambloom",
  healer: "mossgoat",
  healers: "mossgoats",
  beacon: "beacon",
  beacons: "Veilkeeper beacons",
  husk: "glass husk",
  husks: "glass husks",
  harp: "the Wayharp",
  lure: "Lure",
  whirlpool: "the Gullet",
  driftwood: "driftwood",
  rings: "twelve rings",
} as const;

/** The other named figures of the eight islands. */
export const FIGURES = {
  keeper: "Liraen",
  alchemist: "Vessaline",
  giant: "Gorrath",
  skyray: "Saevra",
  leviathan: "Vhorrak",
  choir: "the Hollow Choir",
  wardens: "the Thornwardens",
  warden: "Thornwarden",
} as const;

/** How the voice should say the invented names (respellings for a speech engine or a voice actor's script). */
export const PRONUNCIATION: Record<string, string> = {
  Kael: "Kay-el",
  Veyran: "Vay-ran",
  Veyr: "Vair",
  Corvane: "Kor-vane",
  Gorrath: "Gor-rath",
  Saevra: "Say-vra",
  // Not "Vess-a-leen": said that way it is heard as a brand of petroleum jelly.
  Vessaline: "Vess-a-line",
  Vhorrak: "Vor-rak",
  Liraen: "Lee-ray-en",
  Somnar: "Som-nar",
  Grael: "Grail",
  Vitrine: "Vi-treen",
};

/**
 * How the offline voice renderer spells each invented name so the speech
 * engine's phonemizer (eSpeak, en-us and en-gb) says it as PRONUNCIATION
 * describes. Each was checked phoneme by phoneme; names it already says well
 * (Corvane, Gorrath, Veyran, Grael, Hushbloom, Saltspire…) are left out.
 */
export const SPOKEN: Record<string, string> = {
  // "Kayel" runs together into one syllable ("kale").
  Kael: "Kay-el",
  Veyr: "Vair",
  Saevra: "Sayvra",
  Vhorrak: "Vorrak",
  Liraen: "Lee-rayen",
  Somnar: "Sommnar",
  Vitrine: "Vih-treen",
  // Said as one word, the engine swallows "wardens" (THORN-widdens).
  Thornwardens: "Thorn-wardens",
  Thornwarden: "Thorn-warden",
};

const SPOKEN_NAME = new RegExp(`\\b(${Object.keys(SPOKEN).join("|")})\\b`, "g");

/** A line as the voice reads it: every invented name respelled, the rest untouched. */
export const spoken = (text: string) => text.replace(SPOKEN_NAME, name => SPOKEN[name]);

export const trialLore = (id: TrialId) => TRIAL_LORE[id];
