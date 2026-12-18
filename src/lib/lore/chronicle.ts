// What each island reveals once its Veilstone is won. The voyage after a trial
// shows the line as the stone lights in the ship's prow, so the story moves
// forward between islands even when the trials are played out of order.
// Names come from the registry (names.ts), never typed here.

import type { TrialId } from "../arcade/arcade.ts";
import { FIGURES, HERO, WORLD } from "./names.ts";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The revelation each island leaves, in story order. */
export const REVELATIONS: Record<TrialId, string> = {
  lotus: "The sleepers of Somnar were laid down facing the sea, so that they would never hear it.",
  cyclops: `${FIGURES.giant} was not born a monster. ${cap(WORLD.keepers)} chained it in the dark to guard the stone.`,
  aeolus: "From above, the beacons of the Reaches draw a ward across the water. It is a lock, not a channel.",
  circe: `"The world was not broken," said ${FIGURES.alchemist}. "It was locked."`,
  sirens: `${cap(FIGURES.choir)} sang ${HERO.first}'s name, and the name of ${WORLD.homeland}.`,
  scylla: `Past the strait, a lighthouse burns beyond ${WORLD.veil}. It is ${WORLD.homeland}'s.`,
  calypso: "One hull in the drift was his father's. He had hunted the stones too.",
  bow: `Eight stones burn in the prow, and ${WORLD.veil} is parting.`,
};
