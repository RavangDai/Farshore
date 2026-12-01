// The narrated "How to play" for each trial: what the bard says, line by
// line, while the trial plays itself behind letterbox bars. A line that
// teaches a control names it, and the film shows that control's keys as the
// demonstration uses them. The lines are pre-rendered in the bard's Kokoro
// voice (scripts/audio/render-tutorial.mjs, mastered by
// scripts/audio/master_tutorial.py) into public/audio/farshore/tutorial.

import type { TrialId } from "./arcade.ts";
import type { HowToControl } from "./how-to.ts";

export type TutorialBeat = {
  /** The audio file's name, without extension. */
  id: string;
  /** What the bard says, as the subtitle shows it. */
  text: string;
  /** The same words as the voice should read them, where letters need help ("Eigh", which the voice reads as the letter A). */
  spoken?: string;
  /** The control this line teaches (a how-to.ts control id), "strings" for all four lyre strings, or none. */
  control: string | null;
};

export const TUTORIAL: Record<TrialId, TutorialBeat[]> = {
  lotus: [
    { id: "lotus-1", text: "Your sailors have wandered into the lotus garden. Bring them home.", control: null },
    { id: "lotus-2", text: "Walk the paths with W, A, S and D.", spoken: "Walk the paths with Double-you, Eigh, Ess, and Dee.", control: "move" },
    { id: "lotus-3", text: "Find a sailor, and lead them back to the ship.", control: "move" },
    { id: "lotus-4", text: "Keep clear of the guardians. If one catches you, you lose a life.", control: null },
    { id: "lotus-5", text: "Three sailors, before the storm. Your turn.", control: null },
  ],
  cyclops: [
    { id: "cyclops-1", text: "Polyphemus is close behind. Run for the daylight.", control: null },
    { id: "cyclops-2", text: "Press A or D to change lanes, away from pillars and his boulders.", spoken: "Press Eigh, or Dee, to change lanes, away from pillars and his boulders.", control: "lane" },
    { id: "cyclops-3", text: "Press W, or Space, to leap the crates and the fire.", spoken: "Press Double-you, or Space, to leap the crates and the fire.", control: "jump" },
    { id: "cyclops-4", text: "Press S to slide beneath the beams.", spoken: "Press Ess to slide beneath the beams.", control: "slide" },
    { id: "cyclops-5", text: "Three hits, and the giant has you. Your turn.", control: null },
  ],
  aeolus: [
    { id: "aeolus-1", text: "Aeolus guards these waters with gates of wind and rock.", control: null },
    { id: "aeolus-2", text: "Steer with the up and down arrows. Ride the golden gust between the buoys.", control: "steer" },
    { id: "aeolus-3", text: "Hold Space for full sail. When his purple crosswind blows, let it go.", control: "sail" },
    { id: "aeolus-4", text: "Strike the rocks three times, and the voyage ends. Your turn.", control: null },
  ],
  circe: [
    { id: "circe-1", text: "Circe brews against you. Match three potions of one colour to clear them.", control: null },
    { id: "circe-2", text: "Move each potion with A and D.", spoken: "Move each potion with Eigh, and Dee.", control: "column" },
    { id: "circe-3", text: "Turn its colours with W.", spoken: "Turn its colours with Double-you.", control: "rotate" },
    { id: "circe-4", text: "And drop it with Space.", control: "drop" },
    { id: "circe-5", text: "Keep your board clear, and outbrew her. Your turn.", control: null },
  ],
  sirens: [
    { id: "sirens-1", text: "The Sirens are singing. Play their song back, and the spell will not hold.", control: null },
    { id: "sirens-2", text: "Press A for red, S for blue, D for green, and F for gold.", spoken: "Press Eigh for red, Ess for blue, Dee for green, and Eff for gold.", control: "strings" },
    { id: "sirens-3", text: "Strike each note the moment it reaches the golden line.", control: "strings" },
    { id: "sirens-4", text: "Every note you miss draws the ship toward them. Your turn.", control: null },
  ],
  scylla: [
    { id: "scylla-1", text: "Scylla strikes from the cliff. Charybdis pulls from below.", control: null },
    { id: "scylla-2", text: "Hold Space to row, away from the whirlpool.", control: "row" },
    { id: "scylla-3", text: "When a lane glows, raise your shield there with W and S.", spoken: "When a lane glows, raise your shield there, with Double-you and Ess.", control: "guard" },
    { id: "scylla-4", text: "Row between the strikes. Guard during them. Your turn.", control: null },
  ],
  calypso: [
    { id: "calypso-1", text: "The timbers drift on the current. Cross them to the far shore.", control: null },
    { id: "calypso-2", text: "Hop forward with W, or Space.", spoken: "Hop forward with Double-you, or Space.", control: "hop" },
    { id: "calypso-3", text: "Step along your timber with A and D.", spoken: "Step along your timber with Eigh, and Dee.", control: "side" },
    { id: "calypso-4", text: "When a timber glows, lightning is coming. Leave it. Your turn.", control: null },
  ],
  bow: [
    { id: "bow-1", text: "Twelve axe heads stand in a line. Send your arrow through them all.", control: null },
    { id: "bow-2", text: "Aim with the mouse, and lean into the draught.", control: "aim" },
    { id: "bow-3", text: "Hold Space to draw the bow to full.", control: "draw" },
    { id: "bow-4", text: "Then let go, and the arrow flies.", control: "loose" },
    { id: "bow-5", text: "Beat Antinous after five arrows. Your turn.", control: null },
  ],
};

/** How long a line lasts when it cannot be heard (voice off or unavailable): a calm reading pace, so the subtitle can be read. */
export const readingMs = (text: string) => 900 + text.split(/\s+/).length * 330;

/** The word under a line's keys, short enough to read at a glance. */
export const VERB: Record<string, string> = {
  move: "Walk", lane: "Change lane", jump: "Jump", slide: "Slide", steer: "Steer", sail: "Sail", column: "Move", rotate: "Turn", drop: "Drop",
  "string-0": "Red", "string-1": "Blue", "string-2": "Green", "string-3": "Gold", row: "Row", guard: "Shield",
  hop: "Hop", side: "Step", back: "Back", aim: "Aim", draw: "Draw", loose: "Loose",
};

/** Does a control the demonstration (or the player) just used belong to this line? */
export const teaches = (beat: TutorialBeat, control: string) => beat.control !== null && (beat.control === control || (beat.control === "strings" && control.startsWith("string-")));

/** The controls a line shows as keys: its own, or all four lyre strings. */
export const shownControls = (beat: TutorialBeat, controls: HowToControl[]) => (beat.control ? controls.filter(c => teaches(beat, c.id)) : []);

const ARROWS: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };

/** A pressed key as the keycaps name it ("Space", "↑", "W"), or null for a key no keycap shows. */
export function keyLabel(key: string): string | null {
  if (key === " ") return "Space";
  if (ARROWS[key]) return ARROWS[key];
  return /^[a-z]$/i.test(key) ? key.toUpperCase() : null;
}

/** Is this keycap the key that was pressed? ("Hold Space" is Space; an "Arrows" cap is any arrow.) */
export const keyMatches = (cap: string, label: string) => cap === label || cap.endsWith(` ${label}`) || (cap === "Arrows" && "↑↓←→".includes(label));
