/** The two prologue slides. */
import { HERO, WORLD } from "../lore/names.ts";
export const prologue = [
  { chapter: `Prologue · ${WORLD.sea}`, lines: ["The world was broken.", "The Veil still holds."], text: `You are ${HERO.name}, captain of ${HERO.ship}. The night the world split, your homeland, ${WORLD.homeland}, vanished behind ${WORLD.veil}. Your compass, ${WORLD.compass}, points to the eight ${WORLD.stones} that hold it.`, next: "The journey ahead", detail: "Continue" },
  { chapter: "The voyage begins", lines: ["Eight stones stand", "between you and home."], text: "Rescue your crew from the Hushbloom Garden, outrun a giant, ride the gale, break Vessaline's glass, answer the Choir, survive the strait, cross the Veilstorm, and win the rite of twelve rings.", next: "The Hushbloom Garden", detail: "First briefing" },
];
