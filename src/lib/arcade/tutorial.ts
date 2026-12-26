// The narrated "How to play" for each trial: what the bard says, line by
// line, while the trial plays itself behind letterbox bars. A line that
// teaches a control names it, and the film shows that control's keys as the
// demonstration uses them. The lines are recorded files: rendered offline in
// the narrator's voice (scripts/audio/render-tutorial.mjs, mastered by
// scripts/audio/master_tutorial.py) into public/audio/farshore/tutorial. Change
// a line's words, and render and master it again.

import type { TrialId } from "./arcade.ts";
import type { Exhibition, HowToControl } from "./how-to.ts";
import { FIGURES, RIVAL } from "../lore/names.ts";

export type TutorialBeat = {
  /** The audio file's name, without extension. */
  id: string;
  /** What the bard says, as the subtitle shows it. */
  text: string;
  /** The same words as the voice should read them, where letters need help ("Eigh", which the voice reads as the letter A). */
  spoken?: string;
  /** The control this line teaches (a how-to.ts control id), "strings" for all four harp strings, or none. */
  control: string | null;
};

export const TUTORIAL: Record<TrialId, TutorialBeat[]> = {
  lotus: [
    { id: "lotus-1", text: "Your sailors have wandered into the Hushbloom Garden. Bring them home.", control: null },
    { id: "lotus-2", text: "Walk the paths with W, A, S and D.", spoken: "Walk the paths with Double-you, Eigh, Ess, and Dee.", control: "move" },
    { id: "lotus-3", text: "Find a sailor, and lead them back to the ship.", control: "move" },
    { id: "lotus-4", text: "Keep clear of the Thornwardens. If one catches you, you lose a life.", control: null },
    { id: "lotus-5", text: "Three sailors, before the storm. Your turn.", control: null },
  ],
  cyclops: [
    { id: "cyclops-1", text: `${FIGURES.giant} is close behind. Run for the daylight.`, control: null },
    { id: "cyclops-2", text: "Press A or D to change lanes, away from pillars and his boulders.", spoken: "Press Eigh, or Dee, to change lanes, away from pillars and his boulders.", control: "lane" },
    { id: "cyclops-3", text: "Press W, or Space, to leap the crates and the fire.", spoken: "Press Double-you, or Space, to leap the crates and the fire.", control: "jump" },
    { id: "cyclops-4", text: "Press S to slide beneath the beams.", spoken: "Press Ess to slide beneath the beams.", control: "slide" },
    { id: "cyclops-5", text: "Three hits, and the giant has you. Your turn.", control: null },
  ],
  aeolus: [
    { id: "aeolus-1", text: `${FIGURES.skyray}, the sky-ray, guards these waters with gates of wind and rock.`, control: null },
    { id: "aeolus-2", text: "Steer with the left and right arrows. Ride the golden gust between the buoys.", control: "steer" },
    { id: "aeolus-3", text: "Hold Space for full sail. When her purple crosswind blows, let it go.", control: "sail" },
    { id: "aeolus-4", text: "Strike the rocks three times, and the voyage ends. Your turn.", control: null },
  ],
  circe: [
    { id: "circe-1", text: `${FIGURES.alchemist} has turned three of your crew to glass. Steal them back.`, control: null },
    { id: "circe-2", text: "Creep with W, A, S and D. She cannot hear you, and the low beds hide you.", spoken: "Creep with Double-you, Eigh, Ess, and Dee. She cannot hear you, and the low beds hide you.", control: "move" },
    { id: "circe-3", text: "Press Space to steal the glowing wakeroot, then carry it to a crewmate.", spoken: "Press Space to steal the glowing wake root, then carry it to a crewmate.", control: "use" },
    { id: "circe-4", text: "If her lamp turns red, hold Shift to run, and hide in a fern.", control: "run" },
    { id: "circe-5", text: "And when lightning is coming, get out of her sight. Your turn.", control: null },
  ],
  sirens: [
    { id: "sirens-1", text: "The Hollow Choir is singing. Answer its song, and the spell will not hold.", control: null },
    { id: "sirens-2", text: "Press A for red, S for blue, D for green, and F for gold.", spoken: "Press Eigh for red, Ess for blue, Dee for green, and Eff for gold.", control: "strings" },
    { id: "sirens-3", text: "Strike each note the moment it reaches the golden line.", control: "strings" },
    { id: "sirens-4", text: "Every missed note draws the ship toward the spires. Your turn.", control: null },
  ],
  scylla: [
    { id: "scylla-1", text: `${FIGURES.leviathan} strikes from the cliff. The Gullet pulls from below.`, control: null },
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
    { id: "bow-1", text: "Twelve bronze rings stand in a line. Send your arrow through them all.", control: null },
    { id: "bow-2", text: "Aim with the mouse, and lean into the draught.", control: "aim" },
    { id: "bow-3", text: "Hold Space to draw the bow to full.", control: "draw" },
    { id: "bow-4", text: "Then let go, and the arrow flies.", control: "loose" },
    { id: "bow-5", text: `Beat ${RIVAL.first} after five arrows. Your turn.`, control: null },
  ],
};

/**
 * The Rescue Race and the Warden Hunt: the same narrated film, over a live
 * demonstration against the rival's route search (exhibition-demo.ts).
 */
export const EXHIBITION_TUTORIAL: Record<Exhibition, TutorialBeat[]> = {
  race: [
    { id: "race-1", text: `${RIVAL.first} runs the same garden beside you, on the same clock.`, control: null },
    { id: "race-2", text: "Walk the paths with W, A, S and D, or the arrow keys.", spoken: "Walk the paths with Double-you, Eigh, Ess, and Dee, or the arrow keys.", control: "move" },
    { id: "race-3", text: "Lead each sailor back to your ship, while the Thornwardens hunt you both.", control: "move" },
    { id: "race-4", text: "Caught three times, and you are out of the race.", control: null },
    { id: "race-5", text: `Bring all three sailors aboard before ${RIVAL.first} does. Your turn.`, control: null },
  ],
  hunt: [
    { id: "hunt-1", text: `Now you are the Thornwardens, and ${RIVAL.first} is leading his crew home.`, control: null },
    { id: "hunt-2", text: "Step your hunter with W, A, S and D, or the arrow keys.", spoken: "Step your hunter with Double-you, Eigh, Ess, and Dee, or the arrow keys.", control: "chase" },
    { id: "hunt-3", text: "Press Tab to take over your other hunter, the one nearer to him.", control: "swap" },
    { id: "hunt-4", text: "Press Space to raise a third hunter. While it walks, he can vault a hedge.", control: "third" },
    { id: "hunt-5", text: "He sprints when you close in. Catch him three times before six sailors are home. Your turn.", control: null },
  ],
};

/** Every narrated line, the trials' and the exhibitions'. */
export const ALL_TUTORIAL_BEATS = (): TutorialBeat[] => [...Object.values(TUTORIAL), ...Object.values(EXHIBITION_TUTORIAL)].flat();

/**
 * The film's own timing, in milliseconds. It opens on black: the title holds
 * at the seam of the closed letterbox, then the bars part on the live
 * demonstration and the bard's first line begins. After "Your turn." a title
 * card holds before the bars leave. A skip closes the bars to black first.
 * Reduced motion keeps the order but shortens every part.
 */
export const FILM = {
  full: { part: 2300, first: 2700, finale: 1500, out: 700, cut: 420 },
  still: { part: 900, first: 900, finale: 700, out: 250, cut: 0 },
} as const;

/** The camera on the demonstration: a scale, and an offset in percent of the frame. */
export type Shot = { s: number; x: number; y: number };

/**
 * Where the camera sits for each part of the film. Tight under the title, so
 * the reveal eases out onto the scene; in and lifted above the subtitle bar
 * for a line that teaches a control, from alternate sides; a little wider for
 * a line that sets the scene or warns; and back to the trial's own frame for
 * the last line, so the hand-over to the round is not a jump. An offset never
 * exceeds what the scale has to spare, so the frame's edge is never seen.
 */
export function shotFor(beat: number, beats: TutorialBeat[]): Shot {
  if (beat < 0) return { s: 1.07, x: 0, y: -0.6 };
  if (beat >= beats.length - 1) return { s: 1, x: 0, y: 0 };
  const side = beat % 2 ? 1 : -1;
  return beats[beat].control ? { s: 1.04, x: 0.8 * side, y: -1 } : { s: 1.02, x: 0.4 * side, y: -0.3 };
}

/** How long a line lasts when it cannot be heard (voice off or unavailable): a calm reading pace, so the subtitle can be read. */
export const readingMs = (text: string) => 900 + text.split(/\s+/).length * 330;

/** The word under a line's keys, short enough to read at a glance. */
export const VERB: Record<string, string> = {
  move: "Walk", lane: "Change lane", jump: "Jump", slide: "Slide", steer: "Steer", sail: "Sail", run: "Run", use: "Take",
  "string-0": "Red", "string-1": "Blue", "string-2": "Green", "string-3": "Gold", row: "Row", guard: "Shield",
  hop: "Hop", side: "Step", back: "Back", aim: "Aim", draw: "Draw", loose: "Loose",
  chase: "Chase", swap: "Swap hunter", third: "Third hunter",
};

/** Does a control the demonstration (or the player) just used belong to this line? */
export const teaches = (beat: TutorialBeat, control: string) => beat.control !== null && (beat.control === control || (beat.control === "strings" && control.startsWith("string-")));

/** The controls a line shows as keys: its own, or all four harp strings. */
export const shownControls = (beat: TutorialBeat, controls: HowToControl[]) => (beat.control ? controls.filter(c => teaches(beat, c.id)) : []);

const ARROWS: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };

/** A pressed key as the keycaps name it ("Space", "↑", "W", "Tab"), or null for a key no keycap shows. */
export function keyLabel(key: string): string | null {
  if (key === " ") return "Space";
  if (key === "Tab") return "Tab";
  if (ARROWS[key]) return ARROWS[key];
  return /^[a-z]$/i.test(key) ? key.toUpperCase() : null;
}

/** Is this keycap the key that was pressed? ("Hold Space" is Space; an "Arrows" cap is any arrow.) */
export const keyMatches = (cap: string, label: string) => cap === label || cap.endsWith(` ${label}`) || (cap === "Arrows" && "↑↓←→".includes(label));
