// What the voyage leaves on the Farshore. Every island cleared marks the ship
// in a way the player can see on the next crossing, and its Veilstone lights
// in the prow lantern. Plain data and rules; ship-model.ts draws them.

import type { TrialId } from "../../lib/arcade/arcade.ts";

/** The eight islands in story order (the order of the trial registry; a test keeps them in step). */
export const STORY_ORDER: readonly TrialId[] = ["lotus", "cyclops", "aeolus", "circe", "sirens", "scylla", "calypso", "bow"];

export type ShipMark = "petals" | "scars" | "patches" | "glass" | "coral" | "crackedRail" | "driftwood";

export type ShipMarks = Record<ShipMark, boolean> & {
  /** The Veilstones in the prow lantern, in story order. */
  stones: TrialId[];
};

/** The mark each island leaves (the Hall of Twelve Rings leaves only its stone). */
export const ISLAND_MARKS: Record<TrialId, { mark: ShipMark | null; text: string }> = {
  lotus: { mark: "petals", text: "Dreambloom caught in the rigging and strewn on the deck" },
  cyclops: { mark: "scars", text: "Boulder scars gouged along the hull" },
  aeolus: { mark: "patches", text: "Patches where the gale tore the sail" },
  circe: { mark: "glass", text: "Glass growing from the timbers at the bow" },
  sirens: { mark: "coral", text: "Coral crusting the hull at the waterline" },
  scylla: { mark: "crackedRail", text: "A rail split by a tendril, lashed together with rope" },
  calypso: { mark: "driftwood", text: "Driftwood planks over the hull where the storm stove her in" },
  bow: { mark: null, text: "The eighth stone in the prow" },
};

/** The marks of every island cleared, and their stones in story order. */
export function shipMarks(cleared: Iterable<TrialId>): ShipMarks {
  const done = new Set(cleared);
  const marks: ShipMarks = { petals: false, scars: false, patches: false, glass: false, coral: false, crackedRail: false, driftwood: false, stones: [] };
  for (const id of STORY_ORDER) {
    if (!done.has(id)) continue;
    marks.stones.push(id);
    const mark = ISLAND_MARKS[id].mark;
    if (mark) marks[mark] = true;
  }
  return marks;
}

/** Each Veilstone glows its island's accent colour (the same as the menus' accent for that trial; a test keeps them equal). */
export const STONE_COLOURS: Record<TrialId, string> = {
  lotus: "#e79ab9",
  cyclops: "#e8743a",
  aeolus: "#8fc6ea",
  circe: "#b48cf0",
  sirens: "#8fb2ee",
  scylla: "#5fc2bd",
  calypso: "#56c7bd",
  bow: "#ecc778",
};

/** Where the prow lantern hangs on a ship of this length and deck height (ship-local: +z to the bow, the waterline at y = 0). */
export function lanternPoint(length: number, deck: number): [number, number, number] {
  return [0, deck + 2.05, length / 2 - 0.6];
}
