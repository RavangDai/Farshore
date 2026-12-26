// "How to play" for each trial: the goal, each control (with the id the
// demonstration player reports when it uses it, so the card can light it),
// how to win and what to watch for. The narrated film (tutorial.ts) plays
// before every round of a trial.

import type { TrialId } from "./arcade.ts";
import { ITEMS, RIVAL } from "../lore/names.ts";

export type HowToControl = { id: string; keys: string[]; does: string };
export type HowTo = { goal: string; controls: HowToControl[]; win: string; watch: string };

export const HOW_TO: Record<TrialId, HowTo> = {
  lotus: {
    goal: "Find your sailors in the Hushbloom Garden and lead each one back to the ship.",
    controls: [{ id: "move", keys: ["W", "A", "S", "D"], does: "Walk the paths, one tile a step (or the arrow keys)" }],
    win: "Bring three sailors aboard before the storm closes in.",
    watch: "A guardian that reaches you sends you back to the ship and costs a life. Wakeroot keeps you safe for 14 seconds.",
  },
  cyclops: {
    goal: "Run from Gorrath through the collapsing cave to daylight.",
    controls: [
      { id: "lane", keys: ["A", "D"], does: "Change lane, away from pillars and his boulders" },
      { id: "jump", keys: ["W", "Space"], does: "Jump crates, rocks, fire and cracks" },
      { id: "slide", keys: ["S"], does: "Slide under beams" },
    ],
    win: "Reach daylight.",
    watch: "Each hazard shows what it needs. His target ring follows you while he winds up; when it turns red he has locked on: leave that lane. Three hits ends the run.",
  },
  aeolus: {
    goal: "Sail Saevra's channel to the harbour, through every gate between the golden buoys.",
    controls: [
      { id: "steer", keys: ["←", "→"], does: "Steer left or right across the channel (or A and D)" },
      { id: "sail", keys: ["Space"], does: "Hold for full sail: faster, but every wind pushes harder" },
    ],
    win: "Reach the harbour.",
    watch: "Golden gusts speed you on and score; Saevra's purple crosswinds shove you toward the rocks, so let go of Space and steer against them. Touching rock costs a hull point; three ends the voyage.",
  },
  circe: {
    goal: `Steal glowing ${ITEMS.ward}, carry it to three crewmates turned to glass, and get out the door.`,
    controls: [
      { id: "move", keys: ["W", "A", "S", "D"], does: "Creep: silent, and low beds hide you (or the arrow keys)" },
      { id: "run", keys: ["Shift"], does: "Hold to run: fast, but she hears it" },
      { id: "use", keys: ["Space"], does: `Take ${ITEMS.ward}, free a crewmate, or hide in a fern` },
    ],
    win: "Free all three and reach the door.",
    watch: "Her lamp tells you what she knows. Violet: nothing. Amber: she is coming to look. Red: run, get out of sight and hide in a fern. When lightning is coming, get something tall between you. This trial has flashes and sudden scares; Reduced motion in Settings softens them.",
  },
  sirens: {
    goal: "Play the Choir's song back on the Wayharp to resist it.",
    controls: [
      { id: "string-0", keys: ["A"], does: "Red string" },
      { id: "string-1", keys: ["S"], does: "Blue string" },
      { id: "string-2", keys: ["D"], does: "Green string" },
      { id: "string-3", keys: ["F"], does: "Gold string" },
    ],
    win: "Finish the song. Strike each note as it reaches the golden line.",
    watch: "Every missed note fills the Lure gauge; at 100% the Choir takes the ship.",
  },
  scylla: {
    goal: "Row clear of the Gullet's pull while Vhorrak's tendrils strike at the ship.",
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
    goal: "Shoot your arrows through the twelve bronze rings, against Corvane.",
    controls: [
      { id: "aim", keys: ["Mouse", "Arrows"], does: "Aim; lean into the draught shown on the gauge" },
      { id: "draw", keys: ["Hold Space"], does: "Draw the bow to full (or hold the mouse button)" },
      { id: "loose", keys: ["Release"], does: "Let go to shoot" },
    ],
    win: "Beat Corvane's total after five arrows each. He wins ties.",
    watch: "The draught carries your arrow sideways. A full draw held too long starts to tremble.",
  },
};

/** The garden's two exhibitions against Corvane, which have their own narrated film too. */
export type Exhibition = "race" | "hunt";

/** The exhibitions' controls, as HOW_TO gives a trial's. */
export const EXHIBITION_CONTROLS: Record<Exhibition, HowToControl[]> = {
  race: [{ id: "move", keys: ["W", "A", "S", "D"], does: "Walk the paths, one tile a step (or the arrow keys)" }],
  hunt: [
    { id: "chase", keys: ["W", "A", "S", "D"], does: "Step the hunter you are driving (or the arrow keys)" },
    { id: "swap", keys: ["Tab"], does: "Take over your other hunter (or 1, 2 and 3)" },
    { id: "third", keys: ["Space"], does: `Summon or dismiss the third hunter; while it is out, ${RIVAL.first} can vault a hedge` },
  ],
};
