// What is said in the prologue. Original lines (after Homer's story, not his
// words). Speakers: Odysseus, Polites, Elpenor, Eurylochus, the Warden.
// `seconds` is how long the subtitle stays.

export type Line = { speaker: string | null; text: string; seconds: number };

const L = (speaker: string | null, text: string, seconds = 3.6): Line => ({ speaker, text, seconds });

export const LINES = {
  // The storm (the opening film).
  stormCry1: L("Eurylochus", "Captain! The sea is turning on us!"),
  stormCry2: L("Polites", "Reef the sail! Get it down before the mast goes!"),
  stormCry3: L("Elpenor", "Gods, I can't see the land, I can't see anything!"),
  helm: L("Odysseus", "Keep her bow into the waves. Hold, all of you. Hold!", 4.2),
  heldWell: L("Eurylochus", "She answers you, captain. But the rocks!", 3.2),
  heldPoorly: L("Eurylochus", "She won't answer the oar! Rocks ahead!", 3.2),
  impact: L("Polites", "Odysseus!", 1.8),
  // The awakening.
  wake1: L("Odysseus", "Ithaca. We were so close. Close enough to see the smoke of home.", 4.6),
  wake2: L("Odysseus", "And now the sea has thrown us somewhere else.", 3.4),
  // The beach.
  wreckage: L("Odysseus", "Her keel split along its length. If the hull came ashore, so might the men.", 4.2),
  politesCall: L("Polites", "Odysseus! Over here, by the old fire!", 3.4),
  politesCall2: L("Polites", "Here! Behind you!", 2.6),
  politesFound1: L("Polites", "I thought the sea had taken you too. My leg is hurt, but it will hold me.", 4.4),
  politesFound2: L("Polites", "The others went inland while I lay here. Their tracks go up past the mast.", 4.2),
  beam: L("Polites", "The mast came down across the path. Over it, my friend. I'll follow.", 3.8),
  crate: L("Polites", "That crate held your arms. If the bronze survived, take it. This island is not empty.", 4.6),
  armed: L("Odysseus", "Bronze, and a shield. The sea left me something.", 3.2),
  footprints: L("Polites", "Footprints, three men, maybe four. Running.", 3.2),
  elpenorCall: L("Elpenor", "Help! Somebody, help me!", 2.8),
  ambush: L("Odysseus", "Elpenor! Get behind me!", 2.4),
  ambushWon: L("Polites", "They fight like men in a dream. What are they?", 3.4),
  elpenor1: L("Elpenor", "Captain, you're alive! They came out of the trees, silent. They took Eurylochus.", 4.6),
  elpenor2: L("Elpenor", "They dragged him up the road, toward the ruins. Follow the petals.", 4.0),
  petals: L("Elpenor", "Lotus petals. They smell of honey and sleep.", 3.4),
  temple: L("Polites", "The temple. Someone is waiting on the steps.", 3.2),
  warden1: L("The Warden", "You wake on our shore, and already you reach for the bronze.", 4.2),
  warden2: L("The Warden", "Your man will sleep, as all who come here sleep. Lay down the sword and sleep beside him.", 5.0),
  warden3: L("Odysseus", "I have a home to reach. Let him go.", 3.0),
  wardenPhase: L(null, "The Warden calls to the trees. Something answers.", 3.4),
  wardenDown: L("The Warden", "The flowers... will have you... in the end.", 3.6),
  eurylochus1: L("Eurylochus", "Odysseus. They meant to feed me their flowers. I would have forgotten my own name.", 4.6),
  eurylochus2: L("Eurylochus", "The others are not here. They went over the water, west, to an island thick with those flowers.", 4.8),
  regroup: L("Eurylochus", "The ship's boat lies on the beach. Whole enough to cross. We follow them.", 4.2),
  boatWait: L(null, "Your crew must be with you before you launch the boat.", 3.0),
  // Leaving.
  depart1: L("Polites", "Four of us out of a full crew. Find the rest, then home.", 3.8),
  depart2: L("Odysseus", "Then we row. Every one of them comes home, or none of us does.", 4.2),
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
