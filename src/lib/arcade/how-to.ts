// "How to play" for each trial: the goal, each control (with the id the
// demonstration player reports when it uses it, so the card can light it),
// how to win and what to watch for. Shown before a trial's first round.

import type { TrialId } from "./arcade.ts";

export type HowToControl = { id: string; keys: string[]; does: string };
export type HowTo = { goal: string; controls: HowToControl[]; win: string; watch: string };

export const HOW_TO: Record<TrialId, HowTo> = {
  lotus: {
    goal: "Find your sailors in the lotus garden and lead each one back to the ship.",
    controls: [{ id: "move", keys: ["W", "A", "S", "D"], does: "Walk the paths, one tile a step (or the arrow keys)" }],
    win: "Bring three sailors aboard before the storm closes in.",
    watch: "A guardian that reaches you sends you back to the ship and costs a life. Moly keeps you safe for 14 seconds.",
  },
  cyclops: {
    goal: "Run from Polyphemus through the collapsing cave to daylight.",
    controls: [
      { id: "lane", keys: ["A", "D"], does: "Change lane, away from pillars and his boulders" },
      { id: "jump", keys: ["W", "Space"], does: "Jump crates, rocks, fire and cracks" },
      { id: "slide", keys: ["S"], does: "Slide under beams" },
    ],
    win: "Reach daylight.",
    watch: "Each hazard shows what it needs. His target ring follows you while he winds up; when it turns red he has locked on: leave that lane. Three hits ends the run.",
  },
  aeolus: {
    goal: "Sail Aeolus's channel to the harbour, through every gate between the golden buoys.",
    controls: [
      { id: "steer", keys: ["↑", "↓"], does: "Steer north or south across the channel (or W and S)" },
      { id: "sail", keys: ["Space"], does: "Hold for full sail: faster, but every wind pushes harder" },
    ],
    win: "Reach the harbour.",
    watch: "Golden gusts speed you on and score; Aeolus's purple crosswinds shove you toward the rocks, so let go of Space and steer against them. Touching rock costs a hull point; three ends the voyage.",
  },
  circe: {
    goal: "Drop potions to match three of a colour and clear them before your board fills.",
    controls: [
      { id: "column", keys: ["A", "D"], does: "Move the falling potion left or right" },
      { id: "rotate", keys: ["W"], does: "Turn its colours" },
      { id: "drop", keys: ["Space"], does: "Drop it now (it drops by itself in time)" },
    ],
    win: "Outscore Circe before the clock runs out, or fill her board.",
    watch: "Matches with moly curse Circe's board. If your board reaches the top, she wins.",
  },
  sirens: {
    goal: "Play the Sirens' song back on the lyre to resist it.",
    controls: [
      { id: "string-0", keys: ["A"], does: "Red string" },
      { id: "string-1", keys: ["S"], does: "Blue string" },
      { id: "string-2", keys: ["D"], does: "Green string" },
      { id: "string-3", keys: ["F"], does: "Gold string" },
    ],
    win: "Finish the song. Strike each note as it reaches the golden line.",
    watch: "Every missed note fills the Temptation gauge; at 100% the Sirens take the ship.",
  },
  scylla: {
    goal: "Row clear of Charybdis' whirlpool while Scylla's heads strike at the ship.",
    controls: [
      { id: "guard", keys: ["W", "S"], does: "Move the shield to the glowing lane before the strike" },
      { id: "row", keys: ["Space"], does: "Hold to row; the shield drops while you row" },
    ],
    win: "Reach 100% escape.",
    watch: "Row between strikes and guard during them. Five hits to the hull, or drifting into the whirlpool, ends it.",
  },
  calypso: {
    goal: "Hop across the drifting timbers to the far shore, five times.",
    controls: [
      { id: "hop", keys: ["W", "Space"], does: "Hop forward onto the next timber" },
      { id: "side", keys: ["A", "D"], does: "Step along your timber" },
      { id: "back", keys: ["S"], does: "Step back a row" },
    ],
    win: "Reach the far shore five times.",
    watch: "Missing a timber costs a life. A glowing timber is about to be struck by lightning: hop off it.",
  },
  bow: {
    goal: "Shoot your arrows through the twelve axe heads, against Antinous.",
    controls: [
      { id: "aim", keys: ["Mouse", "Arrows"], does: "Aim; lean into the draught shown on the gauge" },
      { id: "draw", keys: ["Hold Space"], does: "Draw the bow to full (or hold the mouse button)" },
      { id: "loose", keys: ["Release"], does: "Let go to shoot" },
    ],
    win: "Beat Antinous' total after five arrows each. He wins ties.",
    watch: "The draught carries your arrow sideways. A full draw held too long starts to tremble.",
  },
};

/** Trials whose "How to play" the player has already seen, kept on this device. */
export const HOW_TO_SEEN = "farshore-how-to-v1";
export function howToSeen(id: TrialId, storage: Pick<Storage, "getItem"> | null = typeof localStorage === "undefined" ? null : localStorage): boolean {
  try { const list = JSON.parse(storage?.getItem(HOW_TO_SEEN) ?? "[]"); return Array.isArray(list) && list.includes(id); } catch { return false; }
}
export function markHowToSeen(id: TrialId, storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(HOW_TO_SEEN) ?? "[]");
    const next = Array.isArray(list) ? [...new Set([...list, id])] : [id];
    storage?.setItem(HOW_TO_SEEN, JSON.stringify(next));
  } catch { /* Storage is optional: the card simply shows again next time. */ }
}
