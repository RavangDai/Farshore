// The people of Ithaca: who they are, what they wear (a character model from
// the asset manifest), where they belong, and their day as a loop of stops.
// Data only. The NPC manager turns these into walkers on the navigation mesh.
//
// Six named townspeople the story needs (Nestor, Thalia, Doros, Kallista,
// Leon, Andros), two more merchants (Phaedra, Kastor), and seventeen
// townsfolk: stallholders, guards, shipwrights, sailors, trainees, a couple
// at the tavern, an old man on the stoa bench, wanderers.

import type { RoutineStop } from "../../../systems/npc/npc-brain.ts";
import { QUAY_Y, AGORA_Y, TEMPLE_Y } from "./region.ts";

export type NpcKind = "named" | "merchant" | "citizen";

export type NpcDef = {
  id: string;
  name: string;
  role: string;
  kind: NpcKind;
  /** Character model (manifest id). */
  model: string;
  routine: readonly RoutineStop[];
  /** Before the first conversation, a named person waits here (where the story sends you). */
  firstMeet?: RoutineStop;
  /** Dialogue profile id (named people and merchants). */
  talk?: string;
  /** Walk clip and pace (m/s). */
  walk?: "walk" | "walk_formal" | "walk_carry";
  speed?: number;
  /** What a townsperson says when greeted (cycled). */
  barks?: readonly string[];
  /** The prompt's verb. */
  verb?: string;
  /** Voice for the optional spoken lines: pitch and rate for the browser's speech. */
  voice?: { pitch: number; rate: number; female: boolean };
};

const stay = (a: number, b: number) => [a, b] as const;

/** Extra places people walk between (x, z, facing): the builder's spots cover workplaces. */
export const WALK_SPOTS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  // x, y (approximate, snapped to the navigation mesh), z, yaw
  "quay-west": [-48, QUAY_Y, -90, Math.PI],
  "quay-cargo": [-22, QUAY_Y, -90.5, 0],
  "quay-mid": [6, QUAY_Y, -90, Math.PI],
  "quay-east": [38, QUAY_Y, -89, Math.PI / 2],
  "stair-foot": [-6, QUAY_Y, -86, 0],
  "agora-south": [-6, AGORA_Y, -71, 0],
  "agora-north": [-2, AGORA_Y, -45, Math.PI],
  "agora-west": [-24, AGORA_Y, -58, Math.PI / 2],
  "agora-east": [12, AGORA_Y, -58, -Math.PI / 2],
  "fountain-south": [-6, AGORA_Y, -69.5, 0],
  "lane-west": [-40, 7, -47, -Math.PI / 2],
  "west-low": [-58, 7, -46, 0],
  "west-mid": [-55, 10.5, -21, Math.PI],
  "west-high": [-50, 14, 2, Math.PI],
  "north-row": [-6, 9.5, -22, 0],
  "temple-top": [5, TEMPLE_Y, 21.5, 0],
  "temple-steps": [3, TEMPLE_Y, 24, 0],
  "tavern-door": [-52, 2, -79, 0],
  "yard-west": [44, 1.6, -78, Math.PI / 2],
  "training-gate": [40, 9, -36, Math.PI / 2],
  "leon-hurdle": [54.5, 9, -41.2, 0],
};

export const PEOPLE: readonly NpcDef[] = [
  // ------------------------------------------------------------- named
  {
    id: "doros", name: "Doros", role: "Fisherman", kind: "named", model: "character.doros", talk: "doros", verb: "Speak with",
    firstMeet: { spot: "doros-mole", activity: "kneel_work", stay: stay(30, 50) },
    routine: [
      { spot: "doros-mole", activity: "kneel_work", stay: stay(40, 70) },
      { spot: "doros-mend", activity: "kneel_work", stay: stay(30, 45) },
      { spot: "doros-cast", activity: "throw", stay: stay(20, 30) },
      { spot: "doros-pier", activity: "fold_arms", stay: stay(20, 30) },
    ],
    voice: { pitch: 0.8, rate: 0.95, female: false },
  },
  {
    id: "thalia", name: "Thalia", role: "Merchant", kind: "named", model: "character.thalia", talk: "thalia", verb: "Speak with",
    routine: [
      { spot: "stall-thalia", activity: "interact", stay: stay(25, 40) },
      { spot: "stall-thalia", activity: "fold_arms", stay: stay(15, 25) },
      { spot: "stall-thalia", activity: "talk", stay: stay(10, 15) },
    ],
    voice: { pitch: 1.15, rate: 1.02, female: true },
  },
  {
    id: "nestor", name: "Nestor", role: "Shipwright", kind: "named", model: "character.nestor", talk: "nestor", verb: "Speak with",
    firstMeet: { spot: "nestor-slip", activity: "fold_arms", stay: stay(40, 60) },
    routine: [
      { spot: "nestor-slip", activity: "fold_arms", stay: stay(30, 45) },
      { spot: "workbench-52", activity: "interact", stay: stay(20, 30) },
      { spot: "nestor-ship", activity: "idle", stay: stay(25, 35) },
    ],
    walk: "walk_formal",
    speed: 1.2,
    voice: { pitch: 0.7, rate: 0.9, female: false },
  },
  {
    id: "kallista", name: "Kallista", role: "Priestess of Athena", kind: "named", model: "character.kallista", talk: "kallista", verb: "Speak with",
    routine: [
      { spot: "kallista", activity: "idle", stay: stay(30, 45) },
      { spot: "kallista-brazier-w", activity: "interact", stay: stay(8, 12) },
      { spot: "kallista-brazier-e", activity: "interact", stay: stay(8, 12) },
    ],
    walk: "walk_formal",
    speed: 1.1,
    voice: { pitch: 1.05, rate: 0.92, female: true },
  },
  {
    id: "leon", name: "Leon", role: "Training master", kind: "named", model: "character.leon", talk: "leon", verb: "Speak with",
    routine: [
      { spot: "leon", activity: "fold_arms", stay: stay(25, 35) },
      { spot: "leon-hurdle", activity: "call", stay: stay(10, 15) },
    ],
    voice: { pitch: 0.9, rate: 1.05, female: false },
  },
  {
    id: "andros", name: "Andros", role: "Innkeeper", kind: "named", model: "character.andros", talk: "andros", verb: "Speak with",
    routine: [
      { spot: "andros-counter", activity: "interact", stay: stay(20, 30) },
      { spot: "tavern-hearth", activity: "idle", stay: stay(8, 14) },
      { spot: "andros-counter", activity: "fold_arms", stay: stay(20, 30) },
    ],
    voice: { pitch: 1.0, rate: 1.08, female: false },
  },
  // ------------------------------------------------------------- merchants
  {
    id: "phaedra", name: "Phaedra", role: "Herbalist", kind: "merchant", model: "character.citizen-c-lod1", talk: "phaedra", verb: "Trade with",
    routine: [
      { spot: "stall-phaedra", activity: "interact", stay: stay(20, 30) },
      { spot: "stall-phaedra", activity: "idle", stay: stay(15, 25) },
    ],
    voice: { pitch: 1.2, rate: 1, female: true },
  },
  {
    id: "kastor", name: "Kastor", role: "Chandler", kind: "merchant", model: "character.citizen-a-lod1", talk: "kastor", verb: "Trade with",
    routine: [
      { spot: "stall-kastor", activity: "fold_arms", stay: stay(20, 30) },
      { spot: "stall-kastor", activity: "interact", stay: stay(15, 20) },
    ],
    voice: { pitch: 0.85, rate: 1.05, female: false },
  },
  // ------------------------------------------------------------- townsfolk
  {
    id: "fishmonger", name: "Fishmonger", role: "Fish stall", kind: "citizen", model: "character.citizen-b-lod1",
    routine: [{ spot: "stall-fish", activity: "interact", stay: stay(20, 30) }, { spot: "stall-fish", activity: "call", stay: stay(8, 12) }],
    barks: ["Fresh from the night boats!", "Bream, mullet, octopus! Still arguing with each other.", "Ask Doros where he caught these. He'll lie."],
  },
  {
    id: "potter", name: "Potter", role: "Pottery stall", kind: "citizen", model: "character.citizen-d-lod1",
    routine: [{ spot: "stall-pottery", activity: "interact", stay: stay(20, 30) }, { spot: "stall-pottery", activity: "idle", stay: stay(15, 20) }],
    barks: ["Painted this morning. Mind the glaze.", "An amphora for the voyage? It'll outlive you."],
  },
  {
    id: "fruiterer", name: "Fruit seller", role: "Fruit stall", kind: "citizen", model: "character.citizen-c-lod1",
    routine: [{ spot: "stall-fruit", activity: "interact", stay: stay(20, 30) }, { spot: "stall-fruit", activity: "fold_arms", stay: stay(15, 20) }],
    barks: ["Pomegranates from the south slope!", "Lemons. For the sailors' gums."],
  },
  {
    id: "guard-quay", name: "Harbour guard", role: "Guard", kind: "citizen", model: "character.guard-lod1", walk: "walk_formal", speed: 1.15,
    routine: [{ spot: "guard-harbour", activity: "shield", stay: stay(18, 26) }, { spot: "quay-east", activity: "shield", stay: stay(14, 20) }, { spot: "quay-west", activity: "shield", stay: stay(14, 20) }],
    barks: ["Keep to the quay, stranger. The water's deep off the edge.", "Cargo for Scheria stays where it is. Orders."],
  },
  {
    id: "guard-agora", name: "Agora guard", role: "Guard", kind: "citizen", model: "character.guard-lod1", walk: "walk_formal", speed: 1.15,
    routine: [{ spot: "guard-agora", activity: "shield", stay: stay(20, 30) }, { spot: "agora-west", activity: "shield", stay: stay(14, 18) }, { spot: "agora-south", activity: "shield", stay: stay(14, 18) }],
    barks: ["No trouble in the agora.", "Thalia's stall is the red awning. Everyone asks."],
  },
  {
    id: "shipwright-a", name: "Shipwright", role: "Shipyard", kind: "citizen", model: "character.sailor-lod1",
    routine: [{ spot: "shipwright-a", activity: "chop", stay: stay(30, 45) }, { spot: "workbench-57", activity: "interact", stay: stay(15, 25) }],
    barks: ["Watch the adze.", "Nestor checks every joint twice. Then once more."],
  },
  {
    id: "shipwright-b", name: "Caulker", role: "Shipyard", kind: "citizen", model: "character.citizen-b-lod1",
    routine: [{ spot: "shipwright-b", activity: "kneel_work", stay: stay(30, 45) }, { spot: "yard-west", activity: "idle", stay: stay(10, 14) }],
    barks: ["Pitch, then more pitch. A dry hull is a happy hull."],
  },
  {
    id: "deckhand", name: "Deckhand", role: "Your crew", kind: "citizen", model: "character.sailor-lod1",
    routine: [{ spot: "ship-crew-a", activity: "rail", stay: stay(40, 60) }, { spot: "ship-crew-b", activity: "idle", stay: stay(20, 30) }],
    barks: ["She's patched, captain. Mostly.", "Say the word and we'll scrub the deck again. Please don't."],
  },
  {
    id: "porter", name: "Porter", role: "Dock worker", kind: "citizen", model: "character.sailor-lod1", walk: "walk_carry", speed: 1.0,
    routine: [{ spot: "quay-cargo", activity: "idle", stay: stay(6, 10) }, { spot: "quay-mid", activity: "pick_up", stay: stay(6, 10) }, { spot: "quay-east", activity: "idle", stay: stay(6, 10) }],
    barks: ["Make way! Heavy!", "Three more crates and I'm drinking at the Sailor."],
  },
  {
    id: "waterer", name: "Gardener", role: "Resident", kind: "citizen", model: "character.citizen-d-lod1",
    routine: [{ spot: "waterer", activity: "water", stay: stay(20, 30) }, { spot: "watering-pots", activity: "harvest", stay: stay(15, 25) }],
    barks: ["The basil drinks more than my husband.", "Mind the pots, love."],
  },
  {
    id: "drinker-a", name: "Old sailor", role: "Tavern regular", kind: "citizen", model: "character.citizen-a-lod1",
    routine: [{ spot: "tavern-seat-0-w", activity: "sit_talk", stay: stay(60, 120) }],
    barks: ["I sailed with the twelve, you know. Well. I sailed near them.", "Buy a man a cup and he'll tell you about the sirens."],
  },
  {
    id: "drinker-b", name: "Net-maker", role: "Tavern regular", kind: "citizen", model: "character.citizen-c-lod1",
    routine: [{ spot: "tavern-seat-0-e", activity: "sit", stay: stay(60, 120) }],
    barks: ["Don't believe a word of his.", "Andros waters the wine. Everyone knows."],
  },
  {
    id: "elder", name: "Elder", role: "Resident", kind: "citizen", model: "character.citizen-b-lod1", walk: "walk_formal", speed: 0.8,
    routine: [{ spot: "stoa-bench-1", activity: "sit", stay: stay(50, 80) }, { spot: "fountain-bench-2", activity: "sit", stay: stay(40, 60) }],
    barks: ["In my day the mural had a happy ending. We painted it in.", "Sit, sit. The stone's warm."],
  },
  {
    id: "wanderer-a", name: "Townsman", role: "Resident", kind: "citizen", model: "character.citizen-a-lod1", walk: "walk_formal",
    routine: [{ spot: "agora-north", activity: "idle", stay: stay(8, 14) }, { spot: "stair-foot", activity: "idle", stay: stay(6, 10) }, { spot: "quay-cargo", activity: "fold_arms", stay: stay(8, 12) }, { spot: "lane-west", activity: "idle", stay: stay(6, 10) }, { spot: "west-low", activity: "talk", stay: stay(8, 12) }],
    barks: ["Fair winds.", "Have you seen the new ship at the Long Pier? Old hull, new hopes."],
  },
  {
    id: "wanderer-b", name: "Townswoman", role: "Resident", kind: "citizen", model: "character.citizen-c-lod1",
    routine: [{ spot: "temple-steps", activity: "idle", stay: stay(10, 16) }, { spot: "north-row", activity: "idle", stay: stay(6, 10) }, { spot: "agora-east", activity: "talk", stay: stay(8, 12) }, { spot: "fountain-south", activity: "idle", stay: stay(8, 12) }],
    barks: ["Kallista's fire never goes out. Not once in forty years.", "The figs are good this year."],
  },
  {
    id: "worshipper", name: "Worshipper", role: "Temple", kind: "citizen", model: "character.citizen-d-lod1",
    routine: [{ spot: "worshipper", activity: "interact", stay: stay(20, 30) }, { spot: "temple-top", activity: "idle", stay: stay(12, 18) }],
    barks: ["Quietly, please. She's listening."],
  },
  {
    id: "trainee-a", name: "Trainee", role: "Training grounds", kind: "citizen", model: "character.guard-lod1",
    routine: [{ spot: "trainee-a", activity: "jab", stay: stay(20, 30) }, { spot: "training-gate", activity: "idle", stay: stay(8, 12) }],
    barks: ["Leon says I punch like a fisherman's wife. I've met her. That's a compliment."],
  },
  {
    id: "trainee-b", name: "Trainee", role: "Training grounds", kind: "citizen", model: "character.sailor-lod1",
    routine: [{ spot: "trainee-b", activity: "throw", stay: stay(20, 30) }],
    barks: ["Don't stand there. I'm aiming at the target. Mostly."],
  },
];

/** Every character model the town needs (downloaded with the region). */
export const PEOPLE_ASSETS = [...new Set(PEOPLE.map(p => p.model)), "animations.ithaca-motion"] as const;
