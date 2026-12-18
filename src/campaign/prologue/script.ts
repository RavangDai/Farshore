// What is said in the prologue. Speakers: Kael, Tobin, Pell, Harrow and the
// Thornwarden (the line ids keep the crew's internal ids: polites = Tobin,
// elpenor = Pell, eurylochus = Harrow).
// `seconds` is how long the subtitle stays.

import { HERO } from "../../lib/lore/names.ts";
export type Line = { speaker: string | null; text: string; seconds: number };

const L = (speaker: string | null, text: string, seconds = 3.6): Line => ({ speaker, text, seconds });

export const LINES = {
  // The storm (the opening film).
  stormCry1: L("Harrow", "Captain! The sea is turning on us!"),
  stormCry2: L("Tobin", "Reef the sail! Get it down before the mast goes!"),
  stormCry3: L("Pell", "I can't see the land, I can't see anything!"),
  helm: L(HERO.first, "Keep her bow into the waves. Hold, all of you. Hold!", 4.2),
  heldWell: L("Harrow", "She answers you, captain. But the rocks!", 3.2),
  heldPoorly: L("Harrow", "She won't answer the oar! Rocks ahead!", 3.2),
  impact: L("Tobin", `${HERO.first}!`, 1.8),
  // The awakening.
  wake1: L(HERO.first, "The Veil. We were so close. Close enough to see the light beyond it.", 4.6),
  wake2: L(HERO.first, "And now the sea has thrown us somewhere else.", 3.4),
  // The beach.
  wreckage: L(HERO.first, "Her keel split along its length. If the hull came ashore, so might the men.", 4.2),
  politesCall: L("Tobin", "Captain! Over here, by the old fire!", 3.4),
  politesCall2: L("Tobin", "Here! Behind you!", 2.6),
  politesFound1: L("Tobin", "I thought the sea had taken you too. My leg is hurt, but it will hold me.", 4.4),
  politesFound2: L("Tobin", "The others went inland while I lay here. Their tracks go up past the mast.", 4.2),
  beam: L("Tobin", "The mast came down across the path. Over it, my friend. I'll follow.", 3.8),
  crate: L("Tobin", "That crate held your arms. If the blade survived, take it. This island is not empty.", 4.6),
  armed: L(HERO.first, "A blade, and a buckler. The sea left me something.", 3.2),
  footprints: L("Tobin", "Footprints, three men, maybe four. Running.", 3.2),
  elpenorCall: L("Pell", "Help! Somebody, help me!", 2.8),
  ambush: L(HERO.first, "Pell! Get behind me!", 2.4),
  ambushWon: L("Tobin", "They fight like men in a dream. What are they?", 3.4),
  elpenor1: L("Pell", "Captain, you're alive! They came out of the trees, silent. They took Harrow.", 4.6),
  elpenor2: L("Pell", "They dragged him up the road, toward the ruins. Follow the petals.", 4.0),
  petals: L("Pell", "Dreambloom petals. They smell of honey and sleep.", 3.4),
  temple: L("Tobin", "The ruins. Someone is waiting on the steps.", 3.2),
  warden1: L("The Thornwarden", "You wake on our shore, and already you reach for the blade.", 4.2),
  warden2: L("The Thornwarden", "Your man will sleep, as all who come here sleep. Lay down the sword and sleep beside him.", 5.0),
  warden3: L(HERO.first, "I have a home to reach. Let him go.", 3.0),
  wardenPhase: L(null, "The Thornwarden calls to the trees. Something answers.", 3.4),
  wardenDown: L("The Thornwarden", "The flowers... will have you... in the end.", 3.6),
  eurylochus1: L("Harrow", `${HERO.first}. They meant to feed me their flowers. I would have forgotten my own name.`, 4.6),
  eurylochus2: L("Harrow", "The others are not here. They went over the water, west, to an island thick with those flowers.", 4.8),
  regroup: L("Harrow", "The ship's boat lies on the beach. Whole enough to cross. We follow them.", 4.2),
  boatWait: L(null, "Your crew must be with you before you launch the boat.", 3.0),
  // Leaving.
  depart1: L("Tobin", "Four of us out of a full crew. Find the rest, then the Veil.", 3.8),
  depart2: L(HERO.first, "Then we row. Every one of them comes home, or none of us does.", 4.2),
  // Defeat.
  fallen: L(null, "You have fallen.", 2.4),
} as const;

export type LineId = keyof typeof LINES;

/** Short calls while fighting or following (picked at random, rate-limited). */
export const BARKS = {
  crewHurt: ["Careful, captain!", "Behind you!", "Watch the left!"],
  enemyHit: ["Ah!", "Hnh!"],
  follow: ["Right behind you.", "Lead on.", "We're with you."],
} as const;
