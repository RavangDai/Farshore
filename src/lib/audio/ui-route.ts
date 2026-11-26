// Which interface sound a click makes. Pure, so tests/audio-score.test.mjs checks it.

import { UI_SOUNDS, type UiSound } from "./voyage-audio.ts";

/**
 * An element may name its own sound with data-sfx (or data-sfx="none" when
 * what it does has a sound of its own, like an answer that is judged);
 * otherwise going back or closing, choosing a tab or an option, flipping a
 * switch, and an ordinary button each have their own.
 */
export function clickSound(el: Pick<Element, "closest" | "matches">): UiSound | null {
  const named = el.closest("[data-sfx]")?.getAttribute("data-sfx");
  if (named === "none") return null;
  if (named && named in UI_SOUNDS) return named as UiSound;
  if (el.matches('[aria-label="Back"], [aria-label="Close"], [aria-label="Main menu"], [aria-label^="Close"], [aria-label^="Back"]')) return "back";
  if (el.matches("[role=switch], [aria-checked]")) return "toggle";
  if (el.matches("[role=tab], [role=option], [aria-pressed], summary")) return "choose";
  return "click";
}
